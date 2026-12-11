"""In-process application state.

The original project kept **one** shared document and **one** conversation
history for the whole process. That contract is preserved deliberately: DocuLens
is a single-document, single-operator workspace and never claims otherwise in
the UI. What is improved here:

* a re-entrant lock so concurrent requests cannot corrupt the index,
* explicit document metadata (name, pages, chunks, warnings) for the UI,
* one process-wide conversation history with a bounded size.
"""

from __future__ import annotations

import threading
import time
from collections import deque
from dataclasses import asdict, dataclass, field
from typing import Any

from .config import Settings
from .logging_setup import get_logger

logger = get_logger("doculens.state")


@dataclass
class DocumentInfo:
    name: str
    pages: int
    chunks: int
    visual_pages: list[int] = field(default_factory=list)
    parser: str = "unknown"
    vision_model: str | None = None
    upload_seconds: float = 0.0
    warnings: list[str] = field(default_factory=list)
    indexed_at: float = field(default_factory=time.time)
    pages_detail: list[dict] = field(default_factory=list)

    def to_public(self) -> dict[str, Any]:
        data = asdict(self)
        data["size_warning"] = len(self.warnings) > 0
        return data


class AppState:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.lock = threading.RLock()
        # Separate lock for the progress dict: the ingestion worker thread writes
        # progress while the request handler holds `self.lock`.
        self.progress_lock = threading.Lock()
        self.engine = None  # set during startup (needs embeddings model)
        self.document: DocumentInfo | None = None
        self.history: deque[dict] = deque(maxlen=24)
        self.ask_history: list[dict] = []
        self.last_interaction = time.time()
        self.status = "idle"  # idle | processing | ready | error
        self.progress: dict = {"stage": "starting"}
        self.last_error: str | None = None

    # -- helpers ---------------------------------------------------------
    def touch(self) -> None:
        self.last_interaction = time.time()

    def persist_document_meta(self) -> None:
        """Metadata survives a restart so the workspace can reopen the file."""
        import json

        if not self.document:
            return
        try:
            self.settings.document_meta.write_text(
                json.dumps(self.document.to_public(), indent=2, ensure_ascii=False),
                encoding="utf-8",
            )
        except OSError as exc:  # pragma: no cover - disk issues are non-fatal
            logger.warning("Could not persist document metadata: %s", exc)

    def restore_document_meta(self) -> bool:
        import json

        if not (self.settings.document_pdf.exists() and self.settings.document_meta.exists()):
            return False
        try:
            raw = json.loads(self.settings.document_meta.read_text(encoding="utf-8"))
            self.document = DocumentInfo(
                name=raw.get("name", "document.pdf"),
                pages=int(raw.get("pages", 0)),
                chunks=int(raw.get("chunks", 0)),
                visual_pages=list(raw.get("visual_pages", [])),
                parser=raw.get("parser", "unknown"),
                vision_model=raw.get("vision_model"),
                upload_seconds=float(raw.get("upload_seconds", 0)),
                warnings=list(raw.get("warnings", [])),
                indexed_at=float(raw.get("indexed_at", time.time())),
                pages_detail=list(raw.get("pages_detail", [])),
            )
            return True
        except Exception as exc:  # noqa: BLE001
            logger.warning("Could not restore document metadata: %s", exc)
            return False

    def reset(self) -> None:
        with self.lock:
            if self.engine:
                self.engine.clear()
            self.document = None
            self.history.clear()
            self.ask_history = []
            self.status = "idle"
            self.progress = {"stage": "idle"}
            self.last_error = None
            self.settings.document_pdf.unlink(missing_ok=True)
            self.settings.document_meta.unlink(missing_ok=True)
            self.touch()

    def set_progress(self, payload: dict) -> None:
        with self.progress_lock:
            self.progress = payload

    def get_progress(self) -> dict:
        with self.progress_lock:
            return dict(self.progress)

    def mode(self) -> str:
        return "full" if self.settings.full_pipeline_available else "demo"

    def capabilities(self) -> dict[str, Any]:
        """Honest feature availability, surfaced in the UI."""
        s = self.settings
        return {
            "mode": self.mode(),
            "vision": s.has_vision_key,
            "llamaparse": s.has_parse_key,
            "llm_answers": s.has_answer_key,
            "retrieval": True,
            "demo_fallback": s.demo_mode,
            "models": {
                "vision": s.vision_model,
                "answer": s.answer_model,
                "embeddings": s.embedding_model,
            },
            "retrieval_config": {
                "chunk_size": s.chunk_size,
                "chunk_overlap": s.chunk_overlap,
                "k": s.retrieval_k,
                "weights": {"faiss": s.faiss_weight, "bm25": s.bm25_weight},
            },
        }


state: AppState | None = None


def init_state(settings: Settings, engine) -> AppState:
    global state
    state = AppState(settings)
    state.engine = engine
    return state


def get_state() -> AppState:
    if state is None:  # pragma: no cover - startup guarantees init
        raise RuntimeError("Application state not initialised.")
    return state
