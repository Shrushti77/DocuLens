# DocuLens

<p align="center">
  <img src="docs/screenshots/27-landing-desktop-after.png" alt="Current DocuLens landing page with a page-linked evidence preview" width="100%">
</p>

<p align="center"><strong>Make every page searchable. Make every answer traceable.</strong></p>

<p align="center">
  <a href="https://github.com/Shrushti77/DocuLens"><img src="https://img.shields.io/badge/Project-DocuLens-5b5bd6?style=for-the-badge" alt="DocuLens"></a>
  <img src="https://img.shields.io/badge/Python-3.11%20tested-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.11">
  <img src="https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white" alt="React 19">
  <img src="https://img.shields.io/badge/FastAPI-Backend-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI">
</p>

DocuLens is a multimodal PDF intelligence workspace for asking grounded questions about a document—not just its extracted text, but also its tables, charts, and diagrams. It combines document parsing, optional visual analysis, hybrid retrieval, and answer generation in one browser-based workflow.

> **Project scope:** DocuLens is currently designed as a single-document, single-process workspace. It is not a multi-tenant service.

## See it in action

<p align="center">
  <img src="docs/screenshots/26-workspace-full-pipeline.png" alt="DocuLens PDF workspace with question answering and page inspector" width="100%">
  <br><sub>Read a PDF, ask a question, and inspect the retrieved evidence in context.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/36-workspace-upload-desktop.png" alt="Workspace upload page with Ask, Extract, and Compare workflow cards" width="100%">
  <br><sub>Choose a workflow directly from the upload stage.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/30-workspace-desktop-after.png" alt="Updated workspace showing Home, Ask, Extract, Compare, and the sample PDF" width="100%">
</p>

| Compare versions | Extract fields |
|---|---|
| <img src="docs/screenshots/31-comparison-desktop-after.png" alt="Page-linked PDF comparison results" width="100%"> | <img src="docs/screenshots/32-extraction-desktop-after.png" alt="Structured extraction review with evidence quotes" width="100%"> |

## What makes it interesting

- **Beyond plain text:** LlamaParse extracts document text and tables; Gemini can optionally describe pages containing visual content.
- **Hybrid retrieval:** MiniLM embeddings and FAISS semantic search work alongside BM25 keyword retrieval.
- **Ask:** ask free-form questions and inspect retrieved passages with page citations; Groq-generated answers require `GROQ_API_KEY`.
- **Extract:** select fields, review and edit candidate values with evidence quotes, then export approved rows as CSV. Without Groq, extraction falls back to a best-effort text scan.
- **Compare:** compare a second PDF with the primary using searchable text and page references, then export the change list. Scanned/image-only text is not OCRed.
- **Evidence and research:** open citations in the source PDF, bookmark pages, add browser-local notes and field templates, and export a Markdown research report.
- **Useful without every API key:** Demo-mode fallbacks are clearly labelled rather than presented as generated model output.
- **A real PDF workspace:** PDF.js rendering, page navigation, zoom, search, focus mode, and responsive layouts.

## Under the hood

```mermaid
flowchart TD
    A[Primary PDF upload] --> B[Validate and store privately]
    B --> C[Parse text and tables]
    C --> D[Optional page-level vision]
    D --> E[Chunk and embed]
    E --> F[FAISS semantic index]
    E --> G[BM25 keyword index]
    F --> H[Hybrid retrieval]
    G --> H
    Q[Ask a question] --> H
    H --> I[Groq-generated cited answer]
    H --> J[Labelled offline passages]
    H --> K[Extract selected fields]
    K --> L[Review evidence and export CSV]
    A --> N[Text-layer comparison with page references]
    V[Optional second PDF] --> N
```

### Technology

| Layer | Tools |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, PDF.js, Framer Motion |
| API and document processing | Python 3.11, FastAPI, Uvicorn, PyMuPDF |
| Parsing and visual understanding | LlamaParse, Gemini 2.5 Flash |
| Retrieval | Sentence Transformers (MiniLM), FAISS CPU, BM25, LangChain |
| Answer generation | Groq — `openai/gpt-oss-20b` |

## Run locally

**Prerequisites:** Python 3.11 (tested), Node.js 22.13+ (required by the current PDF.js renderer).

```bash
git clone https://github.com/Shrushti77/DocuLens.git
cd DocuLens

python -m venv .venv
# macOS / Linux
source .venv/bin/activate
# Windows PowerShell
# .venv\Scripts\Activate.ps1

python -m pip install -r requirements.lock
cp .env.example .env

npm --prefix frontend ci
npm --prefix frontend run build

python run.py
```

Open the local URL printed by the server. Add provider credentials to `.env` to enable the corresponding hosted capabilities. Keep this file private; never commit API keys.

### Capability modes

DocuLens can run with reduced capabilities when provider credentials are unavailable:

| Missing key | Behaviour |
|---|---|
| `LLAMA_CLOUD_API_KEY` | PyMuPDF text extraction fallback |
| `GEMINI_API_KEY` | Visual analysis is skipped |
| `GROQ_API_KEY` | Ask returns retrieved passages instead of generated answers; Extract falls back to a best-effort text scan |

The interface reports the active mode and warnings. A fallback answer should not be mistaken for a response generated by the hosted language model.

## Design and engineering notes

- FastAPI owns the API and serves the built React frontend from the same process.
- Blocking ingestion and answer-generation work is moved off the async event loop.
- Upload validation checks file signatures and PDF readability, enforces configured size/page limits, and cleans up temporary files.
- The app persists the current document and FAISS index locally so a session can be restored after a reload or server restart.
- The current session model is intentionally single-document and single-process; concurrent ingestion is guarded rather than silently interleaved.

## Repository guide

- [Technical architecture](docs/ARCHITECTURE.md) — module boundaries, concurrency, persistence, security, retrieval and UI design.
- [Change notes](docs/CHANGES.md)
- [Test report](docs/TEST-REPORT.md)

## Current limitations

- One active document/session per running process; no multi-user isolation or account system.
- Visual analysis is page-level, not per-figure cropping; PDF comparison is text-layer based and does not OCR scanned pages.
- Answers are returned as a complete response; streaming generation is not implemented.
- Full multimodal behaviour depends on the configured external provider keys.

## A note on the build

This project is an exploration of how parsing, visual understanding, retrieval, and interface design can come together as a practical research tool. The goal is not just to produce an answer, but to make it easier to inspect the document evidence behind that answer.

---

<p align="center"><strong>DocuLens — read deeper, retrieve smarter, stay grounded.</strong></p>
