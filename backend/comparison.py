"""Local, page-attributed text comparison for a pair of PDF documents.

This deliberately uses the PDFs' native text layers only: it never sends the
second file to an external parsing service. Scanned pages without OCR text are
reported as such instead of being presented as a successful empty comparison.
"""

from __future__ import annotations

import difflib
import re
import unicodedata
from pathlib import Path
from typing import Any

try:  # PyMuPDF >= 1.24 exposes the `pymupdf` module name.
    import pymupdf
except ImportError:  # pragma: no cover - older PyMuPDF installs
    import fitz as pymupdf  # type: ignore[no-redef]

MAX_LINES_PER_DOCUMENT = 12_000
MAX_CHANGES = 40
MAX_EXCERPT_CHARS = 1_200


def _normalise_line(value: str) -> str:
    value = unicodedata.normalize("NFKC", value).casefold()
    return re.sub(r"\s+", " ", value).strip()


def _read_lines(path: Path) -> tuple[list[dict[str, Any]], int, bool, list[int]]:
    lines: list[dict[str, Any]] = []
    pages = 0
    truncated = False
    pages_without_text: list[int] = []
    with pymupdf.open(str(path)) as document:
        pages = document.page_count
        for page_number, page in enumerate(document, start=1):
            text = page.get_text("text")
            before_page = len(lines)
            for raw_line in text.splitlines():
                value = re.sub(r"\s+", " ", raw_line).strip()
                normal = _normalise_line(value)
                if len(normal) < 2:
                    continue
                lines.append({"page": page_number, "text": value, "normal": normal})
                if len(lines) >= MAX_LINES_PER_DOCUMENT:
                    truncated = True
                    break
            if len(lines) == before_page:
                pages_without_text.append(page_number)
            if truncated:
                break
    return lines, pages, truncated, pages_without_text


def _excerpt(lines: list[dict[str, Any]]) -> str:
    text = "\n".join(line["text"] for line in lines)
    if len(text) <= MAX_EXCERPT_CHARS:
        return text
    return text[:MAX_EXCERPT_CHARS].rstrip() + " …"


def _pages(lines: list[dict[str, Any]]) -> list[int]:
    return list(dict.fromkeys(int(line["page"]) for line in lines))


def compare_pdf_text(current_path: Path, compare_path: Path) -> dict[str, Any]:
    """Return bounded text changes with citations to page numbers in both PDFs."""
    current_lines, current_pages, current_truncated, current_empty_pages = _read_lines(current_path)
    compare_lines, compare_pages, compare_truncated, compare_empty_pages = _read_lines(compare_path)
    matcher = difflib.SequenceMatcher(
        None,
        [line["normal"] for line in current_lines],
        [line["normal"] for line in compare_lines],
        autojunk=True,
    )

    changes: list[dict[str, Any]] = []
    omitted = 0
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            continue
        left = current_lines[i1:i2]
        right = compare_lines[j1:j2]
        if len(changes) >= MAX_CHANGES:
            omitted += 1
            continue
        changes.append(
            {
                "kind": {"replace": "changed", "delete": "removed", "insert": "added"}[tag],
                "current_pages": _pages(left),
                "comparison_pages": _pages(right),
                "before": _excerpt(left),
                "after": _excerpt(right),
            }
        )

    warnings: list[str] = []
    if current_empty_pages or compare_empty_pages:
        left_pages = ", ".join(map(str, current_empty_pages)) or "none"
        right_pages = ", ".join(map(str, compare_empty_pages)) or "none"
        warnings.append(
            "Pages without extractable text (blank or scanned; OCR is not run) — "
            f"primary: {left_pages}; comparison: {right_pages}."
        )
    if current_truncated or compare_truncated:
        warnings.append("Text comparison was capped at 12,000 lines per document; later content may be omitted.")
    if omitted:
        warnings.append(f"Only the first {MAX_CHANGES} changes are shown; {omitted} additional change blocks were omitted.")
    return {
        "current_pages": current_pages,
        "comparison_pages": compare_pages,
        "changes": changes,
        "change_count": len(changes) + omitted,
        "warnings": warnings,
    }
