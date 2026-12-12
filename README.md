# DocuLens

<p align="center">
  <img src="docs/screenshots/01-landing-hero-1440.png" alt="DocuLens landing page" width="100%">
</p>

<p align="center"><strong>Ask the PDF. Keep the page.</strong></p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-3.11-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.11">
  <img src="https://img.shields.io/badge/React-19-149ECA?style=for-the-badge&logo=react&logoColor=white" alt="React 19">
  <img src="https://img.shields.io/badge/FastAPI-Backend-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI">
  <img src="https://img.shields.io/badge/RAG-Multimodal-5b5bd6?style=for-the-badge" alt="Multimodal RAG">
</p>

DocuLens is a multimodal PDF research workspace built around three focused workflows: **Ask**, **Extract**, and **Compare**. It combines document parsing, optional page-level visual analysis, hybrid retrieval, and page-linked evidence so users can inspect where information came from instead of relying on an answer alone.

## See the current workspace

<p align="center">
  <img src="docs/screenshots/36-workspace-upload-desktop.png" alt="DocuLens workspace upload screen with Ask, Extract and Compare workflows" width="100%">
  <br><sub>Choose a workflow from the upload stage.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/26-workspace-full-pipeline.png" alt="DocuLens document workspace" width="100%">
  <br><sub>Read the PDF, inspect retrieved evidence, and work with page references.</sub>
</p>

## Three ways to work

### 1. Ask a document
Ask questions about an indexed PDF. DocuLens combines semantic and keyword retrieval, then presents an answer with source references that can be opened in the PDF viewer. Groq-generated answers require a configured `GROQ_API_KEY`; without it, the app displays a clearly labelled extractive demo response.

### 2. Extract facts
Choose fields to look for, retrieve candidate passages, and review the resulting values alongside evidence quotes and page references. Rows can be edited before export to CSV. Without Groq, extraction uses a best-effort local text scan; results are candidates for review, not guaranteed exhaustive extraction.

### 3. Compare PDFs
Compare a second PDF against the indexed primary document and inspect text changes with page references and side-by-side navigation. Comparison uses the PDFs' text layers; it does not OCR scanned or image-only pages.

## What powers it

- **Document parsing:** LlamaParse extracts structured text and tables when configured. PyMuPDF provides a local selectable-text fallback.
- **Visual analysis:** Gemini can analyse rendered pages containing charts, figures, and diagrams. This is page-level analysis, not per-figure cropping.
- **Hybrid retrieval:** Sentence Transformer embeddings and FAISS semantic search are combined with BM25 keyword retrieval.
- **Evidence-aware answers:** Retrieved sources are linked to page references; claim-level evidence is checked against retrieved material before it is presented.
- **PDF workspace:** PDF.js rendering, page navigation, zoom, text search with highlights, and responsive document viewing.
- **Research tools:** Structured extraction review, CSV export, PDF comparison, page bookmarks, private notes, and a Markdown research report.
- **Transparent reduced-capability modes:** Missing provider keys are surfaced in the UI; fallback output is not labelled as generated model output.

## Architecture

```mermaid
flowchart TD
    A[PDF upload] --> B[Request limits and PDF validation]
    B --> C[LlamaParse structured extraction]
    C -->|Unavailable or fails| D[PyMuPDF text fallback]
    C --> E[Page text and tables]
    D --> E
    E --> F[Detect pages with visual content]
    F --> G[Optional Gemini page analysis]
    E --> H[Page-aware chunking]
    G --> H
    H --> I[MiniLM embeddings]
    I --> J[FAISS semantic index]
    H --> K[BM25 keyword index]
    Q[User question] --> L[Hybrid retrieval]
    J --> L
    K --> L
    L --> M[Groq answer generation]
    L --> N[Labelled extractive fallback]
    M --> O[Page-linked evidence]
    N --> O
    H --> P[Field-based extraction]
    H --> R[Text-layer PDF comparison]
```

## Technology

| Layer | Tools |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, Zustand |
| UI and document viewing | Framer Motion, PDF.js |
| API | Python 3.11, FastAPI, Uvicorn |
| PDF processing | LlamaParse, PyMuPDF |
| Visual analysis | Gemini 2.5 Flash (optional) |
| Retrieval | Sentence Transformers `all-MiniLM-L6-v2`, FAISS CPU, BM25, LangChain |
| Answer generation | Groq — `openai/gpt-oss-20b` |

## Run locally

**Verified development environment:** Python 3.11.2, Node.js 22.22.3, npm 10.9.8. Node.js 22.13 or newer is required by the current PDF.js dependency.

### 1. Clone the repository

```bash
git clone https://github.com/Shrushti77/DocuLens.git
cd DocuLens
```

### 2. Create the Python environment

```bash
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1

# macOS / Linux
source .venv/bin/activate

python -m pip install -r requirements.lock
```

### 3. Configure provider credentials

Copy `.env.example` to `.env` and add the keys for the providers you intend to use.

```bash
# Windows PowerShell
Copy-Item .env.example .env

# macOS / Linux
cp .env.example .env
```

| Variable | Enables |
|---|---|
| `LLAMA_CLOUD_API_KEY` | Structured PDF parsing |
| `GEMINI_API_KEY` | Page-level visual analysis |
| `GROQ_API_KEY` | LLM-generated answers and enhanced extraction |

Keep `.env` private. Never commit API keys.

### 4. Install and build the frontend

```bash
npm --prefix frontend ci
npm --prefix frontend run build
```

### 5. Start the application

```bash
python run.py
```

Open the local address printed by Uvicorn. FastAPI serves the built frontend and API from the same process.

## Reduced-capability behaviour

DocuLens can run in demo mode without all provider credentials, but the affected workflows have limitations:

| Missing service | Behaviour |
|---|---|
| LlamaParse | PyMuPDF extracts selectable text; table structure may be lost. |
| Gemini | Page-level visual descriptions are skipped. |
| Groq | Ask displays retrieved passages instead of an LLM-generated answer; Extract uses a best-effort local text scan. |

PyMuPDF fallback does not perform OCR. Scanned/image-only PDFs need an OCR-capable parsing service for text extraction. PDF comparison is also text-layer based. The first semantic-indexing run may download the configured sentence-transformer model.

## Tests and verification

The committed test report records verification on Linux with Python 3.11.2 and Node.js 22.22.3. The backend regression suites reported **35 passing feature/runtime/hardening tests** and **32 passing offline pipeline checks**. The frontend typecheck and production build passed, and `npm audit` reported zero vulnerabilities at the time of that run.

The browser smoke tests exercised Ask, Extract, Compare, PDF rendering, page-linked changes, CSV export, and desktop/mobile layouts. For those offline tests, deterministic test-only embeddings were used; they do not measure production MiniLM embedding quality or provider-backed LlamaParse, Gemini, or Groq output quality.

Run the checks from the repository root:

```bash
python -m pytest -q tests/test_features.py tests/test_runtime_flows.py tests/test_hardening.py
python tests/test_pipeline.py
npm --prefix frontend run typecheck
npm --prefix frontend run build
```

See [docs/TEST-REPORT.md](docs/TEST-REPORT.md) for exact test scope, environment, and unverified areas.

## Engineering and security notes

- FastAPI handles upload validation, document processing, Q&A, extraction, comparison, session state, and static frontend delivery.
- Upload and request limits, PDF signature/readability checks, filename sanitisation, private temporary storage, and cleanup are implemented.
- Remote access is guarded; non-loopback binding requires a configured API token, and optional HTTP Basic authentication and origin checks protect requests.
- The FAISS index is persisted with a JSON document store and checksum manifest rather than loading legacy pickle-based indexes.
- Browser-local bookmarks, notes, and reusable extraction templates do not sync across browsers and are not encrypted.
- The backend keeps one primary document and one shared session per running process. It is a single-user prototype, not a multi-tenant service.

## Repository guide

- [Architecture](docs/ARCHITECTURE.md) — module boundaries, security, persistence, data flow, and design trade-offs.
- [Change notes](docs/CHANGES.md) — implementation history and preserved behaviour.
- [Test report](docs/TEST-REPORT.md) — executed checks and known gaps.

---

<p align="center"><strong>DocuLens — every result should lead you back to its source.</strong></p>
