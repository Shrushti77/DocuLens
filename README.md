# DocuLens

**Ask grounded questions about a PDF’s text, tables, charts, and diagrams.**

![Python 3.11 tested](https://img.shields.io/badge/Python-3.11%20tested-3776AB?logo=python&logoColor=white) ![FastAPI](https://img.shields.io/badge/FastAPI-backend-009688?logo=fastapi&logoColor=white) ![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white) ![FAISS + BM25](https://img.shields.io/badge/Retrieval-FAISS%20%2B%20BM25-6B5B95)

> The landing-page image shows DocuLens’s evidence-first design. The workspace upload image highlights the three available workflows.

<p align="center"><img src="docs/screenshots/27-landing-desktop-after.png" alt="DocuLens landing page showing a highlighted Northwind source excerpt linked to an extracted figure on page two" width="1200"></p>
<p align="center"><img src="docs/screenshots/36-workspace-upload-desktop.png" alt="Workspace upload page with Ask, Extract, and Compare workflow cards" width="1200"></p>
<p align="center"><img src="docs/screenshots/26-workspace-full-pipeline.png" alt="Workspace showing a PDF, question, answer, and page inspector" width="1200"><br><sub>PDF viewer and question answering in demo mode.</sub></p>

DocuLens keeps one indexed primary PDF per session. It combines extracted text with optional page-level visual descriptions and hybrid retrieval. A second PDF can be compared separately without replacing the primary index.

## Features
- View PDFs in PDF.js with page navigation, zoom, and text search.
- **Ask:** ask free-form questions and inspect retrieved passages with page-linked citations; Groq-generated answers require `GROQ_API_KEY`.
- **Extract:** select fields, review and edit candidate values with evidence quotes, then export approved rows as CSV. Without Groq, extraction falls back to a best-effort text scan.
- **Compare:** compare a second PDF against the primary using searchable text and page references. Scanned/image-only text is not OCRed.
- Parse text and tables with LlamaParse; use PyMuPDF text extraction in demo mode.
- Optionally describe visual pages with Gemini when configured.
- Retrieve passages using MiniLM embeddings, FAISS, and BM25.
- Bound requests and persist the index using native FAISS and checksummed JSON.

## Technology
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, PDF.js
- **Backend:** Python 3.11 (tested), FastAPI, Uvicorn, PyMuPDF
- **AI:** LlamaParse, Gemini 2.5 Flash, Groq `openai/gpt-oss-20b`
- **Retrieval:** LangChain, MiniLM, FAISS CPU, BM25

## Workflow

```mermaid
flowchart LR
  U[PDF] --> P[Parse + optional Gemini vision] --> C[Chunk + embed] --> I[FAISS + BM25] --> R[Retrieve passages] --> A[Groq / labelled fallback]
  Q[Question] --> R
```

## Local setup
**Prerequisites:** Python 3.11 (tested) and Node.js 22.13+ (required by the current PDF.js renderer).

```bash
git clone https://github.com/Shrushti77/DocuLens.git && cd DocuLens
python -m venv .venv
# Activate: source .venv/bin/activate (PowerShell: .venv\Scripts\Activate.ps1)
python -m pip install -r requirements.lock && cp .env.example .env
# Add provider keys to .env for the full pipeline; demo mode can run without them.
npm --prefix frontend ci && npm --prefix frontend run build
python run.py
```

**Further reading:** [Architecture](docs/ARCHITECTURE.md) · [Changes](docs/CHANGES.md) · [Test report](docs/TEST-REPORT.md)
