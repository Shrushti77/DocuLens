"""Offline test suite for DocuLens — no API keys required.

Run from the project root:
    python tests/test_pipeline.py

Covers: imports, upload validation, filename sanitising, ingestion, chunking,
FAISS + BM25 indexing, hybrid retrieval, the demo answer path, FAISS
persistence, and session reset. Results are printed as PASS/FAIL and the
process exits non-zero on failure.
"""

from __future__ import annotations

import hashlib
import os
import re
import shutil
import sys
import tempfile
import time
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

# Isolate test artefacts from the real runtime data directory.
TEST_DATA = Path(tempfile.mkdtemp(prefix="doculens_test_"))
os.environ["DATA_DIR"] = str(TEST_DATA)
# Never let a developer's .env credentials turn this offline suite into paid API calls.
for _key in ("GEMINI_API_KEY", "GROQ_API_KEY", "LLAMA_CLOUD_API_KEY", "DOCULENS_API_TOKEN"):
    os.environ[_key] = ""
os.environ["DOCULENS_DEMO_MODE"] = "true"
os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
os.environ.setdefault("TOKENIZERS_PARALLELISM", "false")

RESULTS: list[tuple[str, bool, str]] = []


def check(name: str, fn):
    started = time.time()
    try:
        detail = fn() or ""
        RESULTS.append((name, True, f"{detail} ({time.time() - started:.2f}s)"))
        print(f"  PASS  {name} — {detail}")
    except Exception as exc:  # noqa: BLE001
        RESULTS.append((name, False, f"{exc}"))
        print(f"  FAIL  {name} — {exc}")
        traceback.print_exc()


def main() -> int:
    print("\nDocuLens — offline pipeline test suite")
    print(f"data dir: {TEST_DATA}\n")

    # ---------------------------------------------------------------- imports
    print("[1] Imports")
    check("import backend.config", lambda: __import__("backend.config", fromlist=["settings"]))
    check("import backend.security", lambda: __import__("backend.security"))
    check("import backend.documents", lambda: __import__("backend.documents"))
    check("import backend.rag", lambda: __import__("backend.rag"))
    check("import backend.state", lambda: __import__("backend.state"))
    check("import backend.main (FastAPI app)", lambda: _import_app())
    check("langchain-text-splitters present", lambda: _check_splitters())

    # ------------------------------------------------------- sample document
    print("\n[2] Sample document")
    sample = ROOT / "samples" / "doculens-sample-northwind-report.pdf"
    if not sample.exists():
        print("  building sample PDF…")
        import subprocess

        subprocess.run([sys.executable, str(ROOT / "samples" / "make_sample_pdf.py")], check=True)
    check("sample PDF exists", lambda: f"{sample.stat().st_size} bytes")
    check("sample PDF has 5 pages", lambda: _page_count(sample))

    # ---------------------------------------------------------- validation
    print("\n[3] Upload validation")
    check("sanitize_filename strips traversal", lambda: _sanitize("../../etc/pa ss:word?.pdf"))
    check("rejects non-PDF header", lambda: _reject_bad_magic())
    check("rejects page limit", lambda: _reject_page_limit(sample))

    # ---------------------------------------------------------- embeddings
    print("\n[4] Embeddings")
    from backend.config import settings

    settings.ensure_dirs()
    embeddings = check_capture(
        "build deterministic test embeddings (offline)", lambda: _build_test_embeddings()
    )
    if embeddings is None:
        code = _summary()
        shutil.rmtree(TEST_DATA, ignore_errors=True)
        return code

    # ----------------------------------------------------------- ingestion
    print("\n[5] Ingestion")
    from backend.documents import ingest_pdf

    ingest = check_capture("ingest_pdf (demo mode)", lambda: ingest_pdf(str(sample), settings))
    if ingest is None:
        code = _summary()
        shutil.rmtree(TEST_DATA, ignore_errors=True)
        return code
    check("chunks produced", lambda: _expect(ingest.chunk_count > 0, f"{ingest.chunk_count} chunks"))
    check("all 5 pages reported", lambda: _expect(ingest.page_count == 5, f"{ingest.page_count} pages"))
    check("visual pages detected", lambda: _expect(len(ingest.visual_pages) > 0, f"pages {ingest.visual_pages}"))
    check(
        "warnings explain fallbacks",
        lambda: _expect(all(("LLAMA" in w or "GEMINI" in w) for w in ingest.warnings), f"{len(ingest.warnings)} warnings"),
    )
    check(
        "chunk sizes within overlap+size envelope",
        lambda: _expect(
            all(len(d.page_content) <= settings.chunk_size for d in ingest.documents),
            f"max {max(len(d.page_content) for d in ingest.documents)} chars",
        ),
    )

    # --------------------------------------------------------------- RAG
    print("\n[6] Retrieval and answering")
    from backend.config import settings as s2
    from backend.rag import RagEngine

    engine = RagEngine(embeddings, s2)
    check("index (FAISS + BM25)", lambda: _index(engine, ingest.documents))
    check("hybrid retrieve returns k=6", lambda: _expect(len(engine.retrieve("revenue", 6)) == 6, "6 chunks"))
    check(
        "retrieval finds the diagram page",
        lambda: _expect(
            any("Figure 2" in d.page_content or "Operating Model" in d.page_content for d in engine.retrieve("What is at the centre of Figure 2?")),
            "page-4 diagram chunk retrieved",
        ),
    )
    check(
        "retrieval finds the revenue table",
        lambda: _expect(
            any("438.2" in d.page_content for d in engine.retrieve("Offshore Wind revenue 2024")),
            "table chunk with 438.2 retrieved",
        ),
    )
    answer = check_capture("answer() in demo mode", lambda: engine.answer("What is at the centre of Figure 2?", []))
    if answer:
        check(
            "demo answer is labelled, not fabricated",
            lambda: _expect(
                answer.mode == "demo" and "No answer was generated" in answer.answer,
                f"mode={answer.mode}, explicit demo explanation present",
            ),
        )
        check("demo answer quotes the document", lambda: _expect("reliability" in answer.answer.lower(), "quotes Fleet Reliability"))
        check("answer carries provenance chunks", lambda: _expect(len(answer.chunks) > 0, f"{len(answer.chunks)} chunks"))

    # --------------------------------------------------------- persistence
    print("\n[7] FAISS persistence")
    check("vectorstore written to disk", lambda: _expect(Path(settings.vectorstore_dir).exists(), str(settings.vectorstore_dir)))
    engine2 = RagEngine(embeddings, s2)
    check("reload from disk", lambda: _expect(engine2.load_from_disk(), "loaded"))
    check("reloaded index answers", lambda: _expect(len(engine2.retrieve("margin")) > 0, "retrieval works after reload"))

    # ------------------------------------------------------------- session
    print("\n[8] Session state")
    from backend.state import init_state

    state = init_state(settings, engine2)
    check("capabilities report demo mode", lambda: _expect(state.capabilities()["mode"] == "demo", "mode=demo"))
    check("history bounded at 24 entries", lambda: _expect(state.history.maxlen == 24, "maxlen=24"))

    # ------------------------------------------------------------ teardown
    print("\n[done]")
    code = _summary()
    shutil.rmtree(TEST_DATA, ignore_errors=True)
    return code


# --------------------------------------------------------------------- helpers
def _import_app():
    from backend.main import app

    routes = sorted({getattr(r, "path", "") for r in app.routes})
    required = {"/check-session", "/upload-pdf", "/ask", "/clear-conversation", "/reset-session", "/", "/home", "/api/document"}
    missing = required - set(routes)
    if missing:
        raise AssertionError(f"missing routes: {missing}")
    return f"{len(routes)} routes, all original endpoints present"


def _check_splitters():
    from langchain_text_splitters import RecursiveCharacterTextSplitter

    split = RecursiveCharacterTextSplitter(chunk_size=100, chunk_overlap=20)
    return f"{len(split.split_text('word ' * 200))} chunks from 1000 chars"


def _page_count(path: Path):
    import pymupdf

    with pymupdf.open(str(path)) as doc:
        assert doc.page_count == 5
        return "5"


def _sanitize(name: str):
    from backend.security import sanitize_filename

    clean = sanitize_filename(name)
    assert "/" not in clean and "\\" not in clean and ":" not in clean, clean
    return clean


def _reject_bad_magic():
    from backend.security import UploadError, validate_pdf

    bad = TEST_DATA / "notreally.pdf"
    bad.write_bytes(b"NOTAPDF" + b"x" * 200)
    try:
        validate_pdf(bad, 10)
    except UploadError as exc:
        return f"rejected: {exc.message}"
    raise AssertionError("a non-PDF was accepted")


def _reject_page_limit(sample: Path):
    from backend.security import UploadError, validate_pdf

    try:
        validate_pdf(sample, 2)
    except UploadError as exc:
        assert exc.status_code == 413
        return f"rejected: {exc.message}"
    raise AssertionError("page limit not enforced")


def _build_test_embeddings():
    """Hash tokens into a stable vector so FAISS tests need no model download."""
    from langchain_core.embeddings import Embeddings

    class OfflineTestEmbeddings(Embeddings):
        dimensions = 128

        def _embed(self, text: str) -> list[float]:
            vector = [0.0] * self.dimensions
            for token in re.findall(r"[a-z0-9]+", text.lower()):
                digest = hashlib.blake2b(token.encode("utf-8"), digest_size=8).digest()
                bucket = int.from_bytes(digest[:4], "little") % self.dimensions
                sign = 1.0 if digest[4] & 1 else -1.0
                vector[bucket] += sign
            norm = sum(value * value for value in vector) ** 0.5
            return [value / norm for value in vector] if norm else vector

        def embed_documents(self, texts: list[str]) -> list[list[float]]:
            return [self._embed(text) for text in texts]

        def embed_query(self, text: str) -> list[float]:
            return self._embed(text)

    return OfflineTestEmbeddings()


def _index(engine, documents):
    engine.index(documents)
    return f"{len(documents)} chunks indexed"


def _expect(condition: bool, detail: str):
    if not condition:
        raise AssertionError(detail)
    return detail


CAPTURED: dict = {}


def check_capture(name: str, fn):
    started = time.time()
    try:
        value = fn()
        RESULTS.append((name, True, f"{time.time() - started:.2f}s"))
        print(f"  PASS  {name}")
        return value
    except Exception as exc:  # noqa: BLE001
        print(f"  FAIL  {name} — {exc}")
        traceback.print_exc()
        RESULTS.append((name, False, str(exc)))
        return None


def _summary() -> int:
    passed = sum(1 for _, ok, _ in RESULTS if ok)
    failed = len(RESULTS) - passed
    print("\n" + "=" * 66)
    print(f"  {passed} passed, {failed} failed, {len(RESULTS)} checks")
    print("=" * 66)
    for name, ok, detail in RESULTS:
        if not ok:
            print(f"  FAILED: {name} — {detail}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
