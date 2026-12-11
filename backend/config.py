"""Runtime configuration for DocuLens.

All values can be overridden with environment variables (see `.env.example`).
Paths are resolved relative to the *project root* so the app behaves the same
on Windows, macOS and Linux regardless of the current working directory.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parent.parent

# Load .env from the project root (also works when started from another cwd).
load_dotenv(PROJECT_ROOT / ".env")


def _bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, "").strip() or default)
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, "").strip() or default)
    except ValueError:
        return default


@dataclass(frozen=True)
class Settings:
    # --- API credentials -------------------------------------------------
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", "").strip())
    groq_api_key: str = field(default_factory=lambda: os.getenv("GROQ_API_KEY", "").strip())
    llama_cloud_api_key: str = field(default_factory=lambda: os.getenv("LLAMA_CLOUD_API_KEY", "").strip())

    # --- Server ----------------------------------------------------------
    host: str = field(default_factory=lambda: os.getenv("HOST", "0.0.0.0"))
    port: int = field(default_factory=lambda: _int("PORT", 8000))
    cors_origins: list[str] = field(
        default_factory=lambda: [
            o.strip() for o in os.getenv("CORS_ORIGINS", "").split(",") if o.strip()
        ]
    )
    log_level: str = field(default_factory=lambda: os.getenv("LOG_LEVEL", "INFO").upper())

    # --- Upload limits ---------------------------------------------------
    max_upload_mb: int = field(default_factory=lambda: _int("MAX_UPLOAD_MB", 50))
    max_pdf_pages: int = field(default_factory=lambda: _int("MAX_PDF_PAGES", 120))

    # --- Retrieval / pipeline (preserved from the original project) ------
    chunk_size: int = field(default_factory=lambda: _int("CHUNK_SIZE", 1200))
    chunk_overlap: int = field(default_factory=lambda: _int("CHUNK_OVERLAP", 400))
    retrieval_k: int = field(default_factory=lambda: _int("RETRIEVAL_K", 6))
    faiss_weight: float = field(default_factory=lambda: _float("FAISS_WEIGHT", 0.5))
    bm25_weight: float = field(default_factory=lambda: _float("BM25_WEIGHT", 0.5))
    embedding_model: str = field(
        default_factory=lambda: os.getenv(
            "EMBEDDING_MODEL", "sentence-transformers/all-MiniLM-L6-v2"
        )
    )
    vision_model: str = field(default_factory=lambda: os.getenv("VISION_MODEL", "gemini-2.5-flash"))
    answer_model: str = field(default_factory=lambda: os.getenv("ANSWER_MODEL", "openai/gpt-oss-20b"))
    answer_temperature: float = field(default_factory=lambda: _float("ANSWER_TEMPERATURE", 0.1))
    history_turns: int = field(default_factory=lambda: _int("HISTORY_TURNS", 5))
    # The original pipeline paused 2.5 s between vision calls to respect
    # Gemini free-tier rate limits. Kept configurable for paid tiers.
    vision_delay_seconds: float = field(default_factory=lambda: _float("VISION_DELAY_SECONDS", 2.5))
    # 1-hour inactivity cleanup of the on-disk index (original behaviour).
    session_timeout_seconds: int = field(
        default_factory=lambda: _int("SESSION_TIMEOUT_SECONDS", 3600)
    )

    # --- Demo / offline mode --------------------------------------------
    # When no API keys are configured, DocuLens can run in *demo mode*:
    # a local, non-LLM answerer so the UI can be explored without paid keys.
    # It is always surfaced explicitly to the user (banner + `mode` in API).
    demo_mode: bool = field(default_factory=lambda: _bool("DOCULENS_DEMO_MODE", True))

    # --- Paths -----------------------------------------------------------
    project_root: Path = field(default=PROJECT_ROOT)
    data_dir: Path = field(default_factory=lambda: Path(os.getenv("DATA_DIR", str(PROJECT_ROOT / "data"))))

    @property
    def vectorstore_dir(self) -> Path:
        return self.data_dir / "vectorstore"

    @property
    def temp_dir(self) -> Path:
        return self.data_dir / "tmp"

    @property
    def document_pdf(self) -> Path:
        """The single document this process is working on (served to the viewer)."""
        return self.data_dir / "document.pdf"

    @property
    def document_meta(self) -> Path:
        return self.data_dir / "document.json"

    @property
    def frontend_dist(self) -> Path:
        return self.project_root / "frontend" / "dist"

    @property
    def has_vision_key(self) -> bool:
        return bool(self.gemini_api_key)

    @property
    def has_parse_key(self) -> bool:
        return bool(self.llama_cloud_api_key)

    @property
    def has_answer_key(self) -> bool:
        return bool(self.groq_api_key)

    @property
    def full_pipeline_available(self) -> bool:
        """True when every external service used by the original pipeline is keyed."""
        return self.has_vision_key and self.has_parse_key and self.has_answer_key

    def ensure_dirs(self) -> None:
        self.vectorstore_dir.parent.mkdir(parents=True, exist_ok=True)
        self.temp_dir.mkdir(parents=True, exist_ok=True)


settings = Settings()
