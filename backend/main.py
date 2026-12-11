"""DocuLens FastAPI backend.

Endpoints (all preserved from the original project):

    GET  /check-session   -> document/session status (+ capability snapshot)
    POST /upload-pdf      -> multimodal ingestion of one PDF
    POST /ask             -> hybrid-retrieval, document-grounded answer
    POST /reset-session   -> forget the document, index and conversation
    GET  /               -> the DocuLens web app (React build)
    GET  /home            -> JSON liveness message

Documented behavioural notes
----------------------------
* The original returned ``{"success": False}`` with HTTP 200 for user errors.
  DocuLens returns a proper 4xx status **and** the same JSON shape, so old
  clients keep working while new clients can rely on status codes.
* ``/upload-pdf`` runs the blocking pipeline in a worker thread, so the event
  loop stays responsive while a 40-page PDF is being parsed.
* Ingestion is guarded by a lock: a second upload while one is processing gets
  HTTP 409 instead of corrupting the shared FAISS index.
"""

from __future__ import annotations

import shutil
import threading
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .config import settings
from .documents import ingest_pdf
from .logging_setup import configure_logging, get_logger
from .rag import RagEngine, build_embeddings
from .security import UploadError, read_upload_to_temp, sanitize_filename, validate_pdf
from .state import DocumentInfo, get_state, init_state

configure_logging(settings.log_level)
logger = get_logger("doculens.api")

MAX_UPLOAD_BYTES = settings.max_upload_mb * 1024 * 1024


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.ensure_dirs()
    embeddings = build_embeddings(settings)
    engine = RagEngine(embeddings, settings)
    app_state = init_state(settings, engine)
    engine.load_from_disk()
    if engine.ready:
        app_state.restore_document_meta()
    app_state.status = "ready" if engine.ready else "idle"
    logger.info(
        "DocuLens ready | pipeline=%s (vision=%s, llamaparse=%s, llm=%s)",
        app_state.mode(),
        settings.has_vision_key,
        settings.has_parse_key,
        settings.has_answer_key,
    )
    _start_cleanup_thread()
    yield
    logger.info("DocuLens shutting down.")


app = FastAPI(
    title="DocuLens API",
    description="Multimodal document intelligence — text, tables, charts, diagrams.",
    version="2.0.0",
    lifespan=lifespan,
)

# CORS: only the development Vite origins are allowed by default. In production
# the React build is served from this same origin, so CORS is not needed at all.
_default_origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins or _default_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.exception_handler(UploadError)
async def upload_error_handler(_: Request, exc: UploadError):
    return JSONResponse(
        status_code=exc.status_code, content={"success": False, "error": exc.message}
    )


# ---------------------------------------------------------------------------
# Background housekeeping (preserved: 1h idle -> delete index)
# ---------------------------------------------------------------------------
def _start_cleanup_thread() -> None:
    def loop() -> None:
        while True:
            time.sleep(60)
            app_state = get_state()
            idle = time.time() - app_state.last_interaction
            if idle > settings.session_timeout_seconds and app_state.engine and app_state.engine.ready:
                logger.info("Idle for %.0fs — clearing session.", idle)
                try:
                    app_state.reset()
                    if settings.vectorstore_dir.exists():
                        shutil.rmtree(settings.vectorstore_dir, ignore_errors=True)
                except Exception as exc:  # noqa: BLE001
                    logger.warning("Session cleanup failed: %s", exc)

    threading.Thread(target=loop, daemon=True, name="doculens-cleanup").start()


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/check-session")
async def check_session():
    """Session snapshot. ``ready`` keeps its original meaning."""
    app_state = get_state()
    app_state.touch()
    doc = app_state.document.to_public() if app_state.document else None
    return {
        "ready": bool(app_state.engine and app_state.engine.ready),
        "status": app_state.status,
        "document": doc,
        "progress": app_state.get_progress(),
        "capabilities": app_state.capabilities(),
        "history": app_state.ask_history[-20:],
        "server_time": time.time(),
    }


@app.post("/upload-pdf")
async def upload_pdf(file: UploadFile = File(...)):
    app_state = get_state()
    app_state.touch()

    if not app_state.lock.acquire(blocking=False):
        return JSONResponse(
            status_code=409,
            content={"success": False, "error": "A document is already being processed."},
        )

    temp_path: Path | None = None
    app_state.status = "processing"
    app_state.last_error = None
    app_state.progress = {"stage": "receiving"}
    started = time.time()
    display_name = sanitize_filename(file.filename)

    try:
        if not display_name.lower().endswith(".pdf"):
            raise UploadError("Only .pdf files are supported.")

        temp_path = read_upload_to_temp(file.file, display_name, MAX_UPLOAD_BYTES)
        pages, _size = validate_pdf(temp_path, settings.max_pdf_pages)

        logger.info("Ingesting '%s' (%s pages)…", display_name, pages)
        app_state.progress = {"stage": "parsing", "total_pages": pages}

        # Blocking, API-bound work -> worker thread (keeps /check-session alive).
        result: dict = {}

        def run() -> None:
            try:
                result["ingest"] = ingest_pdf(
                    str(temp_path), settings, progress=app_state.set_progress
                )
            except Exception as exc:  # noqa: BLE001
                result["error"] = exc

        worker = threading.Thread(target=run, name="doculens-ingest", daemon=True)
        worker.start()
        while worker.is_alive():
            await _async_sleep(0.25)
        worker.join()

        if "error" in result:
            raise result["error"]

        ingest = result["ingest"]
        app_state.engine.index(ingest.documents)
        app_state.document = DocumentInfo(
            name=display_name,
            pages=ingest.page_count,
            chunks=ingest.chunk_count,
            visual_pages=ingest.visual_pages,
            parser=ingest.parser,
            vision_model=ingest.vision_model,
            upload_seconds=round(time.time() - started, 1),
            warnings=ingest.warnings,
            pages_detail=ingest.pages,
        )
        # Keep the PDF so the viewer can reopen the document after a reload/restart.
        settings.document_pdf.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(temp_path, settings.document_pdf)
        app_state.persist_document_meta()
        app_state.history.clear()
        app_state.ask_history = []
        app_state.status = "ready"
        app_state.progress = {"stage": "ready"}
        logger.info(
            "'%s' ready: %s chunks, %s visual pages, %.1fs",
            display_name, ingest.chunk_count, len(ingest.visual_pages), ingest.duration_seconds,
        )
        return {
            "success": True,
            "chunks": ingest.chunk_count,
            "document": app_state.document.to_public(),
            "capabilities": app_state.capabilities(),
        }

    except UploadError as exc:
        app_state.status = "error"
        app_state.last_error = exc.message
        app_state.progress = {"stage": "error"}
        return JSONResponse(status_code=exc.status_code, content={"success": False, "error": exc.message})
    except Exception as exc:  # noqa: BLE001
        logger.exception("Ingestion failed")
        app_state.status = "error"
        app_state.last_error = str(exc)
        app_state.progress = {"stage": "error"}
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": f"Document processing failed: {exc}"},
        )
    finally:
        if temp_path and temp_path.exists():
            temp_path.unlink(missing_ok=True)
        if file.file and not file.file.closed:
            await file.close()
        app_state.lock.release()


@app.post("/ask")
async def ask(question: str = Form(...)):
    app_state = get_state()
    app_state.touch()

    if not question.strip():
        return JSONResponse(status_code=400, content={"success": False, "result": "Please enter a question."})

    if not (app_state.engine and app_state.engine.ready):
        return JSONResponse(
            status_code=409,
            content={"success": False, "result": "Please upload a PDF first."},
        )

    loop_started = time.time()
    try:
        result = await _run_in_thread(app_state.engine.answer, question, list(app_state.history))
    except Exception as exc:  # noqa: BLE001
        logger.exception("Answer generation failed")
        return JSONResponse(
            status_code=500,
            content={"success": False, "result": f"Answer generation failed: {exc}"},
        )

    app_state.history.append({"role": "user", "content": question})
    app_state.history.append({"role": "ai", "content": result.answer})
    entry = {
        "id": f"turn-{len(app_state.ask_history) + 1}",
        "question": question,
        "answer": result.answer,
        "mode": result.mode,
        "model": result.model,
        "chunks": [
            {
                "index": c.index,
                "page": c.page,
                "visual": c.visual,
                "text": c.text[:1200],
            }
            for c in result.chunks
        ],
        "elapsed": round(time.time() - loop_started, 2),
        "warnings": result.warnings,
    }
    app_state.ask_history.append(entry)

    return {
        "success": True,
        "result": result.answer,
        "mode": result.mode,
        "model": result.model,
        "chunks": entry["chunks"],
        "elapsed": entry["elapsed"],
        "warnings": result.warnings,
    }


@app.post("/reset-session")
async def reset_session():
    app_state = get_state()
    try:
        app_state.reset()
        if settings.vectorstore_dir.exists():
            shutil.rmtree(settings.vectorstore_dir, ignore_errors=True)
        logger.info("Session reset.")
        return {"success": True}
    except Exception as exc:  # noqa: BLE001
        logger.warning("Reset failed: %s", exc)
        return JSONResponse(status_code=500, content={"success": False, "error": str(exc)})


@app.get("/api/document")
async def serve_document():
    """The original upload, served inline so PDF.js can render real pages."""
    app_state = get_state()
    path = settings.document_pdf
    if not path.exists():
        return JSONResponse(status_code=404, content={"error": "No document is loaded."})
    name = app_state.document.name if app_state.document else path.name
    return FileResponse(
        path,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'inline; filename="{name}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.get("/home")
async def home():
    return {"message": "DocuLens multimodal document intelligence API is live.", "version": "2.0.0"}


@app.get("/api/health")
async def health():
    app_state = get_state()
    return {
        "ok": True,
        "status": app_state.status,
        "mode": app_state.mode(),
        "document": bool(app_state.document),
    }


async def _async_sleep(seconds: float) -> None:
    import asyncio

    await asyncio.sleep(seconds)


async def _run_in_thread(fn, *args):
    import asyncio
    import functools

    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(None, functools.partial(fn, *args))


# ---------------------------------------------------------------------------
# Static frontend (served from the Vite build; `/` must return the app)
# ---------------------------------------------------------------------------
FRONTEND_DIST = settings.frontend_dist
if (FRONTEND_DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")


@app.get("/")
async def serve_ui():
    index = FRONTEND_DIST / "index.html"
    if index.exists():
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
    return JSONResponse(
        status_code=503,
        content={
            "error": "Frontend build not found.",
            "fix": "Run `npm install && npm run build` inside the frontend folder, then reload.",
            "api_docs": "/docs",
        },
    )


@app.get("/{full_path:path}")
async def spa_fallback(full_path: str):
    """Serve static files from dist (favicon, manifest) and SPA routes."""
    if full_path.startswith(("api/", "docs", "redoc", "openapi.json")):
        return JSONResponse(status_code=404, content={"error": "Not found"})
    candidate = (FRONTEND_DIST / full_path).resolve()
    if FRONTEND_DIST in candidate.parents and candidate.is_file():
        return FileResponse(candidate)
    index = FRONTEND_DIST / "index.html"
    if index.exists():
        return FileResponse(index)
    return JSONResponse(status_code=404, content={"error": "Not found"})
