"""Multimodal document ingestion.

This module preserves the original InsightLense pipeline:

1. **Text + tables** — LlamaParse (``result_type="markdown"``).
2. **Visuals** — PyMuPDF detects pages with images or vector drawings, renders
   the page, and Gemini 2.5 Flash describes it (spatial layout, chart values,
   diagram labels, arrows).
3. **Chunking** — per-page text and ``[VISUAL ANALYSIS OF PAGE n]`` blocks are
   split separately with ``RecursiveCharacterTextSplitter(1200, 400)`` and retain
   page/type metadata for evidence attribution.

Two *documented* additions that do not alter the original behaviour when keys
are present:

* If ``LLAMA_CLOUD_API_KEY`` is absent, page text is extracted with PyMuPDF's
  native text layer instead of LlamaParse. The resulting Markdown is weaker for
  complex tables, and this is reported to the client as a pipeline warning.
* If ``GEMINI_API_KEY`` is absent, visual analysis is skipped and the warning is
  reported. Retrieval (FAISS + BM25, 0.5/0.5) is unchanged.
"""

from __future__ import annotations

import io
import time
from dataclasses import dataclass, field
from typing import Callable, Iterable

try:  # PyMuPDF >= 1.24 exposes the `fitz` compatibility alias
    import pymupdf as fitz
except ImportError:  # pragma: no cover
    import fitz  # type: ignore[no-redef]

from langchain_core.documents import Document
from langchain_text_splitters import RecursiveCharacterTextSplitter

from .config import PipelineConfigurationError, Settings
from .logging_setup import get_logger

logger = get_logger("doculens.ingest")

# ---------------------------------------------------------------------------
# Visual analysis prompt — preserved verbatim from the original project.
# ---------------------------------------------------------------------------
VISION_PROMPT = """Analyze this image in detail and describe ALL of the following:

1. LAYOUT & STRUCTURE: Describe the spatial arrangement — what is at the center, what surrounds it, how elements are positioned relative to each other (top, bottom, left, right, inside, outside, overlapping).

2. If it is a DIAGRAM (e.g. lifecycle, model, framework, flowchart):
   - List EVERY labeled element with its exact position in the diagram.
   - Explicitly state what element is at the CENTER of the diagram (if any).
   - Describe what is at the top, bottom, left, right, and middle.
   - Describe the overall shape or structure (circle, triangle, arrow, grid, etc.).

3. If it is a CHART or GRAPH:
   - Extract specific numbers, percentages, and values shown.
   - Describe trends, axis labels, legend meanings, and data series.

4. If it is a TABLE:
   - Summarize key rows and columns with their values.
   - Highlight important comparisons between columns (e.g. different years).

5. CONNECTIONS & ARROWS:
   - Describe every arrow, line, or connector — what it links and its direction.
   - Note whether arrows are single-headed, double-headed, curved, or straight.

6. TEXT LABELS:
   - List all visible text labels exactly as written in the image.

Be extremely specific about positions and relationships. Do not omit any labeled element."""


@dataclass
class PageVisual:
    page: int
    visual: bool = False
    caption: str = ""
    error: str | None = None
    materials: dict[str, int] = field(default_factory=lambda: {"images": 0, "drawings": 0})


@dataclass
class IngestResult:
    documents: list[Document]
    chunk_count: int
    page_count: int
    visual_pages: list[int]
    warnings: list[str]
    parser: str
    vision_model: str | None
    duration_seconds: float
    pages: list[dict] = field(default_factory=list)


ProgressFn = Callable[[dict], None]


def _noop(_: dict) -> None:  # pragma: no cover
    pass


def _vision_client(settings: Settings):
    from google import genai

    return genai.Client(vertexai=False, api_key=settings.gemini_api_key)


def describe_image(client, image_bytes: bytes, settings: Settings) -> str:
    """Send a rendered page to Gemini (same model + prompt as the original)."""
    from google.genai import types

    response = client.models.generate_content(
        model=settings.vision_model,
        contents=[
            types.Part.from_bytes(data=image_bytes, mime_type="image/png"),
            VISION_PROMPT,
        ],
    )
    return (response.text or "").strip()


def _vision_error_kind(exc: Exception) -> str:
    detail = f"{type(exc).__name__} {exc}".lower()
    if any(token in detail for token in ("429", "quota", "resource_exhausted", "rate limit")):
        return "rate_limited"
    if "timeout" in detail or "timed out" in detail:
        return "timeout"
    return "provider_error"


def extract_markdown_pages(pdf_path: str, settings: Settings) -> tuple[list[str], str, list[str]]:
    """Return per-page Markdown, the parser used, and any warnings."""
    warnings: list[str] = []
    if not settings.has_parse_key and not settings.demo_mode:
        raise PipelineConfigurationError(
            "LLAMA_CLOUD_API_KEY is required when DOCULENS_DEMO_MODE=false."
        )
    if settings.has_parse_key:
        try:
            from llama_cloud import LlamaCloud

            client = LlamaCloud(api_key=settings.llama_cloud_api_key)
            with open(pdf_path, "rb") as fh:
                file_obj = client.files.create(file=fh, purpose="parse")

            result = client.parsing.parse(
                file_id=file_obj.id,
                tier="cost_effective",
                version="latest",
                expand=["markdown"],
            )
            raw_pages = result.markdown.pages if result.markdown and result.markdown.pages else []
            if raw_pages and any(p.success for p in raw_pages):
                ordered = sorted(raw_pages, key=lambda p: p.page_number)
                pages = [(p.markdown or "") if p.success else "" for p in ordered]
                return pages, "llamaparse", warnings
            if not settings.demo_mode:
                raise PipelineConfigurationError(
                    "LlamaParse returned no pages and demo fallbacks are disabled."
                )
            warnings.append("LlamaParse returned no pages; fell back to PyMuPDF text extraction.")
        except Exception as exc:  # noqa: BLE001 - surfaced to the client
            if not settings.demo_mode:
                raise PipelineConfigurationError(
                    "LlamaParse failed and PyMuPDF fallback is disabled by strict mode."
                ) from exc
            logger.warning("LlamaParse failed (%s). Falling back to PyMuPDF text.", exc)
            warnings.append("LlamaParse failed; fell back to PyMuPDF text extraction (tables may lose structure).")
    else:
        warnings.append(
            "LLAMA_CLOUD_API_KEY not set — using PyMuPDF text extraction instead of LlamaParse."
        )

    pages: list[str] = []
    with fitz.open(pdf_path) as doc:
        for page in doc:
            pages.append(page.get_text("text"))
    return pages, "pymupdf-text", warnings


def count_pages(pdf_path: str) -> int:
    with fitz.open(pdf_path) as doc:
        return doc.page_count


def ingest_pdf(pdf_path: str, settings: Settings, progress: ProgressFn | None = None) -> IngestResult:
    """Run the full multimodal ingestion pipeline for one PDF."""
    settings.require_full_pipeline()
    progress = progress or _noop
    started = time.time()
    warnings: list[str] = []

    markdown_pages, parser_used, parse_warnings = extract_markdown_pages(pdf_path, settings)
    warnings.extend(parse_warnings)

    vision = _vision_client(settings) if settings.has_vision_key else None
    if vision is None:
        warnings.append(
            "GEMINI_API_KEY not set — visual analysis disabled, charts/figures will not be described."
        )

    page_reports: list[dict] = []
    visual_pages: list[int] = []
    page_sources: list[tuple[int, str, str]] = []

    with fitz.open(pdf_path) as doc:
        total = doc.page_count
        progress({"stage": "pages", "total_pages": total})

        for index in range(total):
            page = doc[index]
            page_num = index + 1
            images = page.get_images(full=True)
            drawings = page.get_drawings()
            has_visuals = len(images) > 0 or len(drawings) > 0
            report = PageVisual(page=page_num, visual=has_visuals, materials={
                "images": len(images), "drawings": len(drawings)
            })

            caption = ""
            if has_visuals:
                visual_pages.append(page_num)
                progress({"stage": "vision", "page": page_num, "total_pages": total})
                if vision is None:
                    report.error = "not_configured"
                else:
                    try:
                        if settings.vision_delay_seconds > 0:
                            time.sleep(settings.vision_delay_seconds)
                        pix = page.get_pixmap(matrix=fitz.Matrix(2, 2))
                        caption = describe_image(vision, pix.tobytes("png"), settings)
                        if not caption:
                            report.error = "empty_response"
                            warnings.append(f"Gemini returned no visual description for page {page_num}.")
                        elif any(token in caption.lower() for token in ("429", "quota", "resource_exhausted")):
                            report.error = "rate_limited"
                            warnings.append(f"Gemini rate limit on page {page_num}; its visual description is unavailable.")
                            caption = ""
                        else:
                            caption = (
                                f"\n\n[VISUAL ANALYSIS OF PAGE {page_num}]\n{caption}\n[END VISUAL ANALYSIS]\n"
                            )
                            report.caption = caption
                    except Exception as exc:  # noqa: BLE001
                        error_kind = _vision_error_kind(exc)
                        logger.warning("Gemini visual analysis failed on page %s (%s).", page_num, error_kind)
                        report.error = error_kind
                        warnings.append(
                            f"Gemini {error_kind.replace('_', ' ')} on page {page_num}; "
                            "its visual description is unavailable."
                        )
                        caption = ""

            text_content = markdown_pages[index] if index < len(markdown_pages) else ""
            page_sources.append((page_num, text_content, caption))
            page_reports.append(
                {
                    "page": report.page,
                    "visual": report.visual,
                    "images": report.materials["images"],
                    "drawings": report.materials["drawings"],
                    "chars": len(text_content),
                    "has_caption": bool(report.caption),
                    "error": report.error,
                }
            )
            progress({"stage": "page_done", "page": page_num, "total_pages": total})

    progress({"stage": "chunking"})
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=settings.chunk_size,
        chunk_overlap=settings.chunk_overlap,
    )
    documents: list[Document] = []
    for page_num, text_content, caption in page_sources:
        # Keep chunks page-bounded. Besides making citations trustworthy, the
        # page metadata survives index persistence and avoids guessing a page
        # from whichever marker happens to fall inside a chunk.
        page_blocks = [
            (f"--- PAGE {page_num} ---\n{text_content.strip()}", False),
        ]
        if caption.strip():
            page_blocks.append((f"--- PAGE {page_num} ---\n{caption.strip()}", True))
        for block, visual in page_blocks:
            if not block.split("\n", 1)[-1].strip():
                continue
            for chunk in splitter.split_text(block):
                documents.append(
                    Document(
                        page_content=chunk,
                        metadata={
                            "source": pdf_path,
                            "chunk_index": len(documents),
                            "page": page_num,
                            "visual": visual,
                        },
                    )
                )

    duration = time.time() - started
    logger.info(
        "Ingested %s pages -> %s chunks in %.1fs (parser=%s, visual_pages=%s)",
        len(page_reports), len(documents), duration, parser_used, visual_pages,
    )
    return IngestResult(
        documents=documents,
        chunk_count=len(documents),
        page_count=len(page_reports),
        visual_pages=visual_pages,
        warnings=warnings,
        parser=parser_used,
        vision_model=settings.vision_model if vision is not None else None,
        duration_seconds=duration,
        pages=page_reports,
    )


def page_texts(pdf_path: str) -> list[str]:
    """Plain text per page — used for document search without any API calls."""
    out: list[str] = []
    with fitz.open(pdf_path) as doc:
        for page in doc:
            out.append(page.get_text("text"))
    return out


def iter_page_labels(pdf_path: str) -> Iterable[str]:
    yield from page_texts(pdf_path)
