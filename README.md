# DocuLens

**Ask grounded questions about a PDF’s text, tables, charts, and diagrams.**

![Python 3.11 tested](https://img.shields.io/badge/Python-3.11%20tested-3776AB?logo=python&logoColor=white) ![FastAPI](https://img.shields.io/badge/FastAPI-backend-009688?logo=fastapi&logoColor=white) ![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white) ![FAISS + BM25](https://img.shields.io/badge/Retrieval-FAISS%20%2B%20BM25-6B5B95)

> These genuine project screenshots are from an earlier browser run. They are historical illustrations, not verification of the latest UI.

<p align="center"><img src="docs/screenshots/01-landing-hero-1440.png" alt="Historical capture of the DocuLens landing page" width="900"></p>

DocuLens is a single-document PDF workspace. It combines extracted text with optional page-level visual descriptions and hybrid retrieval to return answers alongside source passages.

## Features
- Validate and view PDFs in PDF.js, with page navigation, zoom, and text search.
- Parse text and tables with LlamaParse; use PyMuPDF text extraction as a demo-mode fallback.
- Optionally describe pages containing images or vector drawings with Gemini.
- Retrieve passages using MiniLM embeddings, FAISS, and BM25.
- Generate answers with Groq, show retrieved sources, or return a labelled extractive fallback.
- Bound requests and persist the index using native FAISS and checksummed JSON.

<p align="center"><img src="docs/screenshots/11-answer-1440.png" alt="Historical workspace capture showing a PDF page, retrieved passages, and demo fallback" width="960"><br><sub>PDF viewer and labelled demo fallback — historical capture.</sub></p>

## Technology
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, PDF.js, Three.js
- **Backend:** Python 3.11 (tested), FastAPI, Uvicorn, PyMuPDF
- **AI:** LlamaParse, Gemini 2.5 Flash, Groq `openai/gpt-oss-20b`
- **Retrieval:** LangChain, MiniLM, FAISS CPU, BM25

## Workflow

```mermaid
flowchart LR
  U[PDF] --> P[Parse + optional Gemini vision] --> I[FAISS + BM25] --> R[Retrieve passages] --> A[Groq / labelled fallback]
  Q[Question] --> R
```

## Local setup
**Prerequisites:** Python 3.11 (tested) and Node.js 20.19+ or 22.12+.
```bash
git clone https://github.com/Shrushti77/DocuLens.git && cd DocuLens
python -m venv .venv
# Activate: source .venv/bin/activate (PowerShell: .venv\Scripts\Activate.ps1)
python -m pip install -r requirements.txt && cp .env.example .env
# Add provider keys to .env for the full pipeline; demo mode can run without them.
npm --prefix frontend ci && npm --prefix frontend run build
python run.py
```

**Further reading:** [Architecture](docs/ARCHITECTURE.md) · [Changes](docs/CHANGES.md) · [Test report](docs/TEST-REPORT.md)
