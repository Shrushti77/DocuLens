"""Upload validation and safe temporary-file handling."""

from __future__ import annotations

import tempfile
import uuid
from pathlib import Path

try:  # PyMuPDF >= 1.24 also exposes the `fitz` alias
    import pymupdf as fitz
except ImportError:  # pragma: no cover
    import fitz  # type: ignore

from .logging_setup import get_logger

logger = get_logger("doculens.security")

PDF_MAGIC = b"%PDF-"
MAX_FILENAME = 120


class UploadError(Exception):
    """Raised for any client-correctable upload problem (HTTP 400/413)."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def sanitize_filename(name: str | None) -> str:
    """Strip directories, control characters and length; never trust the client."""
    base = Path(name or "document.pdf").name
    cleaned = "".join(ch for ch in base if ch.isprintable() and ch not in '\\/:*?"<>|').strip()
    cleaned = cleaned.replace(" ", "_") or "document.pdf"
    if len(cleaned) > MAX_FILENAME:
        stem, _, suffix = cleaned.rpartition(".")
        cleaned = f"{stem[:MAX_FILENAME - len(suffix) - 1]}.{suffix}" if stem else cleaned[:MAX_FILENAME]
    return cleaned


def safe_temp_path(original_name: str) -> Path:
    token = uuid.uuid4().hex
    return Path(tempfile.gettempdir()) / f"doculens_{token}_{sanitize_filename(original_name)}"


def read_upload_to_temp(file_obj, filename: str, max_bytes: int) -> Path:
    """Stream an UploadFile to a private temp file, enforcing a hard size limit."""
    path = safe_temp_path(filename)
    written = 0
    with open(path, "wb") as out:
        while True:
            chunk = file_obj.read(1024 * 256)
            if not chunk:
                break
            written += len(chunk)
            if written > max_bytes:
                out.close()
                path.unlink(missing_ok=True)
                raise UploadError(
                    f"File exceeds the {max_bytes // (1024 * 1024)} MB limit.", status_code=413
                )
            out.write(chunk)
    if written == 0:
        path.unlink(missing_ok=True)
        raise UploadError("The uploaded file is empty.")
    return path


def validate_pdf(path: Path, max_pages: int) -> tuple[int, int]:
    """Check the magic bytes and that PyMuPDF can open the file.

    Returns ``(page_count, size_bytes)``.
    """
    with open(path, "rb") as handle:
        header = handle.read(5)
    if header != PDF_MAGIC:
        raise UploadError("That file is not a valid PDF (missing %PDF- header).")

    size = path.stat().st_size
    if size < 64:
        raise UploadError("That PDF is empty or truncated.")

    try:
        with fitz.open(str(path)) as doc:
            if doc.is_encrypted and not doc.authenticate(""):
                raise UploadError("This PDF is password-protected and cannot be analysed.")
            pages = doc.page_count
            if pages == 0:
                raise UploadError("This PDF contains no pages.")
            if pages > max_pages:
                raise UploadError(
                    f"This PDF has {pages} pages; the limit is {max_pages}. "
                    "Split the document before uploading.",
                    status_code=413,
                )
            # Force a page read so corrupt xref tables fail here, not mid-pipeline.
            _ = doc[0].get_text("text")
    except UploadError:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.warning("PDF validation failed: %s", exc)
        raise UploadError("This PDF could not be read; it may be corrupted.") from exc

    return pages, size
