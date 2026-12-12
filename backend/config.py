"""Runtime configuration for DocuLens.

All values can be overridden with environment variables (see `.env.example`).
Paths are resolved relative to the *project root* so the app behaves the same
on Windows, macOS and Linux regardless of the current working directory.
"""

from __future__ import annotations

import ipaddress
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


def is_loopback_host(host: str) -> bool:
    value = host.strip().lower().strip("[]")
    if value == "localhost":
        return True
    try:
        address = ipaddress.ip_address(value)
        mapped = address.ipv4_mapped if isinstance(address, ipaddress.IPv6Address) else None
        return address.is_loopback or bool(mapped and mapped.is_loopback)
    except ValueError:
        return False


@dataclass(frozen=True)
class Settings:
    # --- API credentials -------------------------------------------------
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", "").strip(), repr=False)
    groq_api_key: str = field(default_factory=lambda: os.getenv("GROQ_API_KEY", "").strip(), repr=False)
    llama_cloud_api_key: str = field(default_factory=lambda: os.getenv("LLAMA_CLOUD_API_KEY", "").strip(), repr=False)
    api_token: str = field(default_factory=lambda: os.getenv("DOCULENS_API_TOKEN", "").strip(), repr=False)

    # --- Server ----------------------------------------------------------
    # Local-only by default. Network exposure is an explicit deployment choice.
    host: str = field(default_factory=lambda: os.getenv("HOST", "127.0.0.1"))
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
    def comparison_pdf(self) -> Path:
        return self.data_dir / "comparison.pdf"

    @property
    def comparison_meta(self) -> Path:
        return self.data_dir / "comparison.json"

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
    def loopback_only(self) -> bool:
        return is_loopback_host(self.host)

    def validate_server_exposure(self) -> None:
        """Require a strong HTTP Basic password when binding beyond loopback."""
        if self.api_token and len(self.api_token) < 32:
            raise RuntimeError("DOCULENS_API_TOKEN must be at least 32 characters long.")
        if not self.loopback_only and not self.api_token:
            raise RuntimeError(
                "Non-loopback binding requires DOCULENS_API_TOKEN (at least 32 characters). "
                "For proxy-based deployment, bind DocuLens to loopback and enforce auth at the proxy."
            )

    @property
    def full_pipeline_available(self) -> bool:
        """True when every external service used by the original pipeline is keyed."""
        return self.has_vision_key and self.has_parse_key and self.has_answer_key

    @property
    def missing_pipeline_keys(self) -> list[str]:
        missing: list[str] = []
        if not self.has_parse_key:
            missing.append("LLAMA_CLOUD_API_KEY")
        if not self.has_vision_key:
            missing.append("GEMINI_API_KEY")
        if not self.has_answer_key:
            missing.append("GROQ_API_KEY")
        return missing

    def require_full_pipeline(self) -> None:
        """Raise a clear configuration error when strict mode lacks a provider key."""
        missing = self.missing_pipeline_keys
        if not self.demo_mode and missing:
            raise PipelineConfigurationError(
                "DOCULENS_DEMO_MODE=false requires all provider keys; missing: "
                + ", ".join(missing)
            )

    def ensure_dirs(self) -> None:
        """Create and harden the application data tree before reading any data."""
        directories = (self.data_dir, self.vectorstore_dir, self.temp_dir)
        for path in directories:
            path.mkdir(parents=True, exist_ok=True, mode=0o700)
            if path.is_symlink() or not path.is_dir():
                raise RuntimeError(f"Application data directory is not a real directory: {path}")
            if os.name == "posix":
                # Existing directories may have been created by an older version
                # with permissive umask defaults. Tighten them before use.
                path.chmod(0o700)

        # Do not follow links out of DATA_DIR. Harden persisted user content left
        # behind by older versions before it is loaded or served.
        for path in (self.document_pdf, self.document_meta, self.comparison_pdf, self.comparison_meta):
            if path.is_symlink():
                raise RuntimeError(f"Refusing symlinked application data file: {path}")
            if path.exists():
                if not path.is_file():
                    raise RuntimeError(f"Expected a regular application data file: {path}")
                if os.name == "posix":
                    path.chmod(0o600)

        if self.vectorstore_dir.exists():
            for path in self.vectorstore_dir.iterdir():
                if path.is_symlink():
                    raise RuntimeError(f"Refusing symlinked vectorstore entry: {path}")
                if os.name == "posix":
                    if path.is_dir():
                        path.chmod(0o700)
                    elif path.is_file():
                        path.chmod(0o600)


class PipelineConfigurationError(RuntimeError):
    """A required provider key is missing while strict mode is enabled."""


settings = Settings()
