"""In-process application state.

The original project kept **one** shared document and **one** conversation
history for the whole process. That contract is preserved for the primary index:
DocuLens remains a single-document, single-operator workspace. A separate optional
comparison PDF can be retained without changing the primary index. What is improved here:

* an asyncio operation lock so concurrent requests cannot corrupt the index,
* explicit document metadata (name, pages, chunks, warnings) for the UI,
* one process-wide conversation history with a bounded size.
"""

from __future__ import annotations

import asyncio
import os
import tempfile
import threading
import time
from collections import deque
from dataclasses import asdict, dataclass, field
from pathlib import Path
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
        # Route-level serialization must be task-aware: async routes hold this
        # lock across awaits while uploads/answers run in worker threads.
        self.operation_lock = asyncio.Lock()
        # The ingestion worker thread updates progress independently of the event loop.
        self.progress_lock = threading.Lock()
        self.engine = None  # set during startup (needs embeddings model)
        self.document: DocumentInfo | None = None
        self.comparison: dict[str, Any] | None = None
        self.history: deque[dict] = deque(maxlen=24)
        # Persist only a bounded transcript snapshot; the prompt history above
        # is separately capped to the configured context window.
        self.ask_history: deque[dict] = deque(maxlen=100)
        self.turn_counter = 0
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
        path = self.settings.document_meta
        temp_path: Path | None = None
        try:
            path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            if os.name == "posix":
                path.parent.chmod(0o700)
            fd, raw_temp = tempfile.mkstemp(prefix=".document-meta.", dir=path.parent)
            temp_path = Path(raw_temp)
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                handle.write(json.dumps(self.document.to_public(), indent=2, ensure_ascii=False))
                handle.flush()
                os.fsync(handle.fileno())
                if os.name == "posix":
                    os.fchmod(handle.fileno(), 0o600)
            os.replace(temp_path, path)
            if os.name == "posix":
                path.chmod(0o600)
        except OSError as exc:  # pragma: no cover - disk issues are non-fatal
            if temp_path:
                temp_path.unlink(missing_ok=True)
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

    def persist_comparison_meta(self) -> None:
        """Persist the transient second-document comparison beside its PDF."""
        import json

        if not self.comparison:
            return
        path = self.settings.comparison_meta
        temp_path: Path | None = None
        try:
            path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            fd, raw_temp = tempfile.mkstemp(prefix=".comparison-meta.", dir=path.parent)
            temp_path = Path(raw_temp)
            with os.fdopen(fd, "w", encoding="utf-8") as handle:
                json.dump(self.comparison, handle, ensure_ascii=False, separators=(",", ":"))
                handle.flush()
                os.fsync(handle.fileno())
                if os.name == "posix":
                    os.fchmod(handle.fileno(), 0o600)
            os.replace(temp_path, path)
            if os.name == "posix":
                path.chmod(0o600)
        except OSError as exc:  # pragma: no cover - disk issues are non-fatal
            if temp_path:
                temp_path.unlink(missing_ok=True)
            logger.warning("Could not persist comparison metadata: %s", exc)

    def restore_comparison_meta(self) -> bool:
        import json

        if not (self.settings.comparison_pdf.exists() and self.settings.comparison_meta.exists()):
            return False
        try:
            raw = json.loads(self.settings.comparison_meta.read_text(encoding="utf-8"))
            if (
                not isinstance(raw, dict)
                or raw.get("schema_version") != 1
                or not isinstance(raw.get("changes"), list)
                or not isinstance(raw.get("comparison_id"), str)
                or not self.document
                or raw.get("current_name") != self.document.name
                or raw.get("current_indexed_at") != self.document.indexed_at
            ):
                raise ValueError("Invalid comparison metadata.")
            self.comparison = raw
            return True
        except Exception as exc:  # noqa: BLE001
            logger.warning("Could not restore comparison metadata: %s", exc)
            self.clear_comparison()
            return False

    def clear_comparison(self) -> None:
        self.comparison = None
        self.settings.comparison_pdf.unlink(missing_ok=True)
        self.settings.comparison_meta.unlink(missing_ok=True)

    def reset(self) -> None:
        """Clear document/session state; callers must hold ``operation_lock``."""
        if self.engine:
            self.engine.clear()
        self.document = None
        self.clear_comparison()
        self.clear_conversation()
        self.status = "idle"
        self.set_progress({"stage": "idle"})
        self.last_error = None
        self.settings.document_pdf.unlink(missing_ok=True)
        self.settings.document_meta.unlink(missing_ok=True)
        self.touch()

    def clear_conversation(self) -> None:
        """Clear both the LLM prompt history and the API-visible transcript."""
        self.history.clear()
        self.ask_history.clear()
        self.turn_counter = 0

    def next_turn_id(self) -> str:
        self.turn_counter += 1
        return f"turn-{self.turn_counter}"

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
