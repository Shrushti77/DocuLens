"""DocuLens FastAPI backend.

Endpoints (all preserved from the original project):

    GET  /check-session   -> document/session status (+ capability snapshot)
    POST /upload-pdf      -> multimodal ingestion of one PDF
    POST /ask             -> hybrid-retrieval, cited document-grounded answer
    POST /extract         -> quote-backed field extraction
    POST /compare-pdf     -> compare a second PDF without replacing the primary
    POST /reset-session   -> forget the document, index and conversation
    GET  /api/comparison-document -> transient comparison PDF for side-by-side viewing
    GET  /                 -> the DocuLens web app (React build)
    GET  /home            -> JSON liveness message

Documented behavioural notes
----------------------------
* The original returned ``{"success": False}`` with HTTP 200 for user errors.
  DocuLens returns a proper 4xx status **and** the same JSON shape, so old
  clients keep working while new clients can rely on status codes.
* Blocking upload, validation, indexing and answer operations run in worker
  threads while the event loop remains available for health and progress calls.
* A task-aware operation lock serializes index reads and writes; a second upload
  receives HTTP 409 instead of racing the shared FAISS state.
"""

from __future__ import annotations

import asyncio
import shutil
import time
import uuid
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from fastapi import FastAPI, File, Form, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .comparison import compare_pdf_text
from .config import PipelineConfigurationError, settings
from .documents import ingest_pdf
from .logging_setup import configure_logging, get_logger
from .rag import RagEngine, build_embeddings
from .request_limits import (
    ApiAuthenticationMiddleware,
    RequestOriginMiddleware,
    UploadBodyLimitMiddleware,
)
from .security import (
    UploadError,
    copy_file_private,
    read_upload_to_temp,
    sanitize_filename,
    validate_pdf,
)
from .state import DocumentInfo, get_state, init_state

configure_logging(settings.log_level)
logger = get_logger("doculens.api")

MAX_UPLOAD_BYTES = settings.max_upload_mb * 1024 * 1024
# Multipart boundaries and headers count toward the HTTP body, while the file
# itself remains capped exactly at MAX_UPLOAD_BYTES in read_upload_to_temp.
MAX_MULTIPART_OVERHEAD_BYTES = 1024 * 1024


async def _cleanup_loop(app_state) -> None:
    while True:
        await asyncio.sleep(60)
        if not (app_state.engine and app_state.engine.ready):
            continue
        # Wait for any upload/answer to finish, then re-check inactivity so a
        # request that arrived while cleanup waited cannot lose its new session.
        async with app_state.operation_lock:
            idle = time.time() - app_state.last_interaction
            if idle <= settings.session_timeout_seconds or not app_state.engine.ready:
                continue
            logger.info("Idle for %.0fs — clearing session.", idle)
            try:
                app_state.reset()
                await asyncio.to_thread(shutil.rmtree, settings.vectorstore_dir, True)
            except Exception as exc:  # noqa: BLE001
                logger.warning("Session cleanup failed: %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.validate_server_exposure()
    settings.ensure_dirs()
    embeddings = build_embeddings(settings)
    engine = RagEngine(embeddings, settings)
    app_state = init_state(settings, engine)
    engine.load_from_disk()
    if engine.ready:
        app_state.restore_document_meta()
        if app_state.document:
            app_state.restore_comparison_meta()
        else:
            app_state.clear_comparison()
    else:
        app_state.clear_comparison()
    app_state.status = "ready" if engine.ready else "idle"
    logger.info(
        "DocuLens ready | pipeline=%s (vision=%s, llamaparse=%s, llm=%s)",
        app_state.mode(),
        settings.has_vision_key,
        settings.has_parse_key,
        settings.has_answer_key,
    )
    cleanup_task = asyncio.create_task(_cleanup_loop(app_state), name="doculens-cleanup")
    try:
        yield
    finally:
        cleanup_task.cancel()
        with suppress(asyncio.CancelledError):
            await cleanup_task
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
_allowed_origins = [origin.rstrip("/") for origin in (settings.cors_origins or _default_origins)]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)
app.add_middleware(
    UploadBodyLimitMiddleware,
    max_body_bytes=MAX_UPLOAD_BYTES + MAX_MULTIPART_OVERHEAD_BYTES,
)
app.add_middleware(ApiAuthenticationMiddleware, api_token=settings.api_token)
app.add_middleware(RequestOriginMiddleware, allowed_origins=_allowed_origins)


@app.exception_handler(PipelineConfigurationError)
async def pipeline_configuration_error_handler(_: Request, exc: PipelineConfigurationError):
    return JSONResponse(status_code=503, content={"success": False, "error": str(exc)})


@app.exception_handler(UploadError)
async def upload_error_handler(_: Request, exc: UploadError):
    return JSONResponse(
        status_code=exc.status_code, content={"success": False, "error": exc.message}
    )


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
        "comparison": app_state.comparison,
        "progress": app_state.get_progress(),
        "capabilities": app_state.capabilities(),
        "history": list(app_state.ask_history)[-20:],
        "server_time": time.time(),
    }


@app.post("/upload-pdf")
async def upload_pdf(file: UploadFile = File(...)):
    app_state = get_state()
    app_state.touch()

    try:
        settings.require_full_pipeline()
    except PipelineConfigurationError as exc:
        await file.close()
        return JSONResponse(status_code=503, content={"success": False, "error": str(exc)})

    # The check and immediate acquire execute without yielding when the lock is
    # free; unlike threading.RLock this is task-aware across subsequent awaits.
    if app_state.operation_lock.locked():
        await file.close()
        return JSONResponse(
            status_code=409,
            content={"success": False, "error": "A document operation is already in progress."},
        )
    await app_state.operation_lock.acquire()

    temp_path: Path | None = None
    app_state.status = "processing"
    app_state.last_error = None
    app_state.set_progress({"stage": "receiving"})
    started = time.time()
    display_name = sanitize_filename(file.filename)

    try:
        if not display_name.lower().endswith(".pdf"):
            raise UploadError("Only .pdf files are supported.")

        # File I/O and PDF parsing are blocking; keep the event loop available
        # for health checks and progress polling.
        temp_path = await asyncio.to_thread(
            read_upload_to_temp,
            file.file,
            display_name,
            MAX_UPLOAD_BYTES,
            settings.temp_dir,
        )
        pages, _size = await asyncio.to_thread(validate_pdf, temp_path, settings.max_pdf_pages)

        logger.info("Ingesting '%s' (%s pages)…", display_name, pages)
        app_state.set_progress({"stage": "parsing", "total_pages": pages})
        ingest = await asyncio.to_thread(
            ingest_pdf, str(temp_path), settings, progress=app_state.set_progress
        )
        await asyncio.to_thread(app_state.engine.index, ingest.documents)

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
        await asyncio.to_thread(copy_file_private, temp_path, settings.document_pdf)
        app_state.clear_comparison()
        await asyncio.to_thread(app_state.persist_document_meta)
        app_state.clear_conversation()
        app_state.status = "ready"
        app_state.set_progress({"stage": "ready"})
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
        app_state.set_progress({"stage": "error"})
        return JSONResponse(status_code=exc.status_code, content={"success": False, "error": exc.message})
    except PipelineConfigurationError as exc:
        app_state.status = "error"
        app_state.last_error = str(exc)
        app_state.set_progress({"stage": "error"})
        return JSONResponse(status_code=503, content={"success": False, "error": str(exc)})
    except Exception as exc:  # noqa: BLE001
        logger.exception("Ingestion failed")
        app_state.status = "error"
        app_state.last_error = str(exc)
        app_state.set_progress({"stage": "error"})
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": "Document processing failed. Check the server log."},
        )
    finally:
        try:
            if temp_path:
                temp_path.unlink(missing_ok=True)
        finally:
            try:
                await file.close()
            finally:
                app_state.operation_lock.release()


@app.post("/compare-pdf")
async def compare_pdf(file: UploadFile = File(...)):
    """Compare a second PDF with the active one without replacing the index."""
    app_state = get_state()
    app_state.touch()
    if not (app_state.engine and app_state.engine.ready and app_state.document):
        await file.close()
        return JSONResponse(
            status_code=409,
            content={"success": False, "error": "Upload a primary PDF before starting a comparison."},
        )
    if app_state.operation_lock.locked():
        await file.close()
        return JSONResponse(
            status_code=409,
            content={"success": False, "error": "A document operation is already in progress."},
        )
    await app_state.operation_lock.acquire()
    temp_path: Path | None = None
    display_name = sanitize_filename(file.filename)
    try:
        if not display_name.lower().endswith(".pdf"):
            raise UploadError("Only .pdf files are supported.")
        temp_path = await asyncio.to_thread(
            read_upload_to_temp,
            file.file,
            display_name,
            MAX_UPLOAD_BYTES,
            settings.temp_dir,
        )
        pages, _size = await asyncio.to_thread(validate_pdf, temp_path, settings.max_pdf_pages)
        result = await asyncio.to_thread(
            compare_pdf_text,
            settings.document_pdf,
            temp_path,
        )
        await asyncio.to_thread(copy_file_private, temp_path, settings.comparison_pdf)
        app_state.comparison = {
            "schema_version": 1,
            "comparison_id": uuid.uuid4().hex,
            "current_name": app_state.document.name,
            "current_indexed_at": app_state.document.indexed_at,
            "comparison_name": display_name,
            "current_pages": result["current_pages"],
            "comparison_pages": pages,
            "changes": result["changes"],
            "change_count": result["change_count"],
            "warnings": result["warnings"],
            "compared_at": time.time(),
        }
        await asyncio.to_thread(app_state.persist_comparison_meta)
        app_state.touch()
        return {"success": True, "comparison": app_state.comparison}
    except UploadError as exc:
        return JSONResponse(status_code=exc.status_code, content={"success": False, "error": exc.message})
    except Exception:  # noqa: BLE001
        logger.exception("PDF comparison failed")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": "PDF comparison failed. Check the server log."},
        )
    finally:
        try:
            if temp_path:
                temp_path.unlink(missing_ok=True)
        finally:
            try:
                await file.close()
            finally:
                app_state.operation_lock.release()


@app.post("/ask")
async def ask(question: str = Form(...)):
    app_state = get_state()
    app_state.touch()

    if not question.strip():
        return JSONResponse(status_code=400, content={"success": False, "result": "Please enter a question."})
    if app_state.operation_lock.locked():
        return JSONResponse(
            status_code=409,
            content={"success": False, "result": "The document is being updated. Please retry."},
        )
    await app_state.operation_lock.acquire()

    loop_started = time.time()
    try:
        settings.require_full_pipeline()
        if not (app_state.engine and app_state.engine.ready):
            return JSONResponse(
                status_code=409,
                content={"success": False, "result": "Please upload a PDF first."},
            )

        result = await asyncio.to_thread(
            app_state.engine.answer, question, list(app_state.history)
        )
        app_state.history.append({"role": "user", "content": question})
        app_state.history.append({"role": "ai", "content": result.answer})
        entry = {
            "id": app_state.next_turn_id(),
            "question": question,
            "answer": result.answer,
            "mode": result.mode,
            "model": result.model,
            "chunks": [
                {
                    "index": c.index,
                    "page": c.page,
                    "visual": c.visual,
                    "source_id": c.source_id,
                    "text": c.text[:1200],
                }
                for c in result.chunks
            ],
            "citations": [
                {
                    "source_id": c.source_id,
                    "page": c.page,
                    "quote": c.quote,
                    "visual": c.visual,
                    "claim": c.claim,
                    "excerpt": c.excerpt,
                }
                for c in result.citations
            ],
            "evidence_status": result.evidence_status,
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
            "citations": entry["citations"],
            "evidence_status": result.evidence_status,
            "elapsed": entry["elapsed"],
            "warnings": result.warnings,
        }
    except PipelineConfigurationError as exc:
        return JSONResponse(status_code=503, content={"success": False, "result": str(exc)})
    except Exception:  # noqa: BLE001
        logger.exception("Answer generation failed")
        return JSONResponse(
            status_code=500,
            content={"success": False, "result": "Answer generation failed. Check the server log."},
        )
    finally:
        app_state.operation_lock.release()


@app.post("/extract")
async def extract(request: Request):
    """Extract a bounded set of fields into reviewable, quote-backed rows."""
    app_state = get_state()
    app_state.touch()
    try:
        payload = await request.json()
    except Exception:  # noqa: BLE001 - malformed body is a client error
        return JSONResponse(status_code=400, content={"success": False, "error": "Request body must be JSON."})
    raw_fields = payload.get("fields") if isinstance(payload, dict) else None
    if not isinstance(raw_fields, list) or not 1 <= len(raw_fields) <= 10:
        return JSONResponse(
            status_code=400,
            content={"success": False, "error": "Provide between one and ten field labels."},
        )
    fields: list[str] = []
    seen: set[str] = set()
    for raw_field in raw_fields:
        if not isinstance(raw_field, str):
            return JSONResponse(status_code=400, content={"success": False, "error": "Field labels must be text."})
        label = raw_field.strip()
        if not label or len(label) > 80:
            return JSONResponse(
                status_code=400,
                content={"success": False, "error": "Field labels must contain 1–80 characters."},
            )
        if label.casefold() not in seen:
            fields.append(label)
            seen.add(label.casefold())
    if not fields:
        return JSONResponse(status_code=400, content={"success": False, "error": "Choose at least one field."})
    if app_state.operation_lock.locked():
        return JSONResponse(
            status_code=409,
            content={"success": False, "error": "The document is being updated. Please retry."},
        )
    await app_state.operation_lock.acquire()
    try:
        if not (app_state.engine and app_state.engine.ready):
            return JSONResponse(
                status_code=409,
                content={"success": False, "error": "Please upload a PDF first."},
            )
        result = await asyncio.to_thread(app_state.engine.extract, fields)
        return {
            "success": True,
            "mode": result.mode,
            "rows": [
                {
                    "field": row.field,
                    "value": row.value,
                    "source_id": row.source_id,
                    "page": row.page,
                    "quote": row.quote,
                    "visual": row.visual,
                }
                for row in result.rows
            ],
            "warnings": result.warnings,
        }
    except Exception:  # noqa: BLE001
        logger.exception("Structured extraction failed")
        return JSONResponse(
            status_code=500,
            content={"success": False, "error": "Extraction failed. Check the server log."},
        )
    finally:
        app_state.operation_lock.release()


@app.post("/clear-conversation")
async def clear_conversation():
    """Clear the server-side prompt history and transcript without resetting the document."""
    app_state = get_state()
    await app_state.operation_lock.acquire()
    try:
        app_state.clear_conversation()
        app_state.touch()
        return {"success": True}
    except Exception as exc:  # noqa: BLE001
        logger.warning("Conversation clear failed: %s", exc)
        return JSONResponse(status_code=500, content={"success": False, "error": "Could not clear conversation."})
    finally:
        app_state.operation_lock.release()


@app.post("/reset-session")
async def reset_session():
    app_state = get_state()
    # Wait for the active upload/answer to finish rather than clearing state
    # while a worker thread is using it.
    await app_state.operation_lock.acquire()
    try:
        app_state.reset()
        await asyncio.to_thread(shutil.rmtree, settings.vectorstore_dir, True)
        logger.info("Session reset.")
        return {"success": True}
    except Exception as exc:  # noqa: BLE001
        logger.warning("Reset failed: %s", exc)
        return JSONResponse(status_code=500, content={"success": False, "error": str(exc)})
    finally:
        app_state.operation_lock.release()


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


@app.get("/api/comparison-document")
async def serve_comparison_document():
    """Serve the transient comparison PDF for the side-by-side viewer."""
    app_state = get_state()
    path = settings.comparison_pdf
    if not app_state.comparison or not path.exists():
        return JSONResponse(status_code=404, content={"error": "No comparison document is loaded."})
    name = app_state.comparison.get("comparison_name", path.name)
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
