"""Upload validation and private temporary-file handling."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

try:  # PyMuPDF >= 1.24 also exposes the `fitz` alias
    import pymupdf as fitz
except ImportError:  # pragma: no cover
    import fitz  # type: ignore

from .logging_setup import get_logger

logger = get_logger("doculens.security")

PDF_MAGIC = b"%PDF-"
MAX_FILENAME = 120
COPY_CHUNK_BYTES = 256 * 1024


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


def safe_temp_path(original_name: str, temp_dir: Path | None = None) -> Path:
    """Create a unique mode-0600 temp file; the client filename is not stored."""
    directory = Path(temp_dir) if temp_dir is not None else Path(tempfile.gettempdir())
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, path = tempfile.mkstemp(prefix="doculens_", suffix=".pdf", dir=directory)
    os.close(fd)
    return Path(path)


def read_upload_to_temp(
    file_obj,
    filename: str,
    max_bytes: int,
    temp_dir: Path | None = None,
) -> Path:
    """Copy an UploadFile to an owner-only temp file, enforcing the file-size limit."""
    del filename  # Never expose a user's document name in shared temp paths.
    directory = Path(temp_dir) if temp_dir is not None else Path(tempfile.gettempdir())
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, raw_path = tempfile.mkstemp(prefix="doculens_", suffix=".pdf", dir=directory)
    path = Path(raw_path)
    written = 0
    try:
        with os.fdopen(fd, "wb") as out:
            while True:
                chunk = file_obj.read(COPY_CHUNK_BYTES)
                if not chunk:
                    break
                written += len(chunk)
                if written > max_bytes:
                    raise UploadError(
                        f"File exceeds the {max_bytes // (1024 * 1024)} MB limit.", status_code=413
                    )
                out.write(chunk)
            out.flush()
            if os.name == "posix":
                os.fchmod(out.fileno(), 0o600)
        if written == 0:
            raise UploadError("The uploaded file is empty.")
        return path
    except BaseException:
        path.unlink(missing_ok=True)
        raise


def copy_file_private(source: Path, destination: Path) -> None:
    """Atomically copy a file to a private destination (0600 on POSIX)."""
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, raw_temp = tempfile.mkstemp(prefix=f".{destination.name}.", dir=destination.parent)
    temp_path = Path(raw_temp)
    try:
        with open(source, "rb") as src, os.fdopen(fd, "wb") as dst:
            while chunk := src.read(COPY_CHUNK_BYTES):
                dst.write(chunk)
            dst.flush()
            os.fsync(dst.fileno())
            if os.name == "posix":
                os.fchmod(dst.fileno(), 0o600)
        os.replace(temp_path, destination)
        if os.name == "posix":
            destination.chmod(0o600)
    except BaseException:
        temp_path.unlink(missing_ok=True)
        raise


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
