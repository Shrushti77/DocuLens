# DocuLens

**Multimodal document intelligence for PDFs — read the page, not just the text.**

DocuLens is a web application that answers questions about information held inside PDF
documents, including the information that ordinary text extraction destroys: **charts,
graphs, diagrams, figures, tables and the spatial relationships between their labels**.

Upload a PDF, get a real page renderer side-by-side with a research assistant. Ask
*"what sits at the centre of Figure 2?"* and DocuLens answers from the visual description
of that page, not from a guess about the surrounding prose.

<p align="center">
  <img src="docs/screenshots/01-landing-hero-1440.png" alt="DocuLens landing page" width="900">
</p>

---

## Table of contents

1. [Problem statement](#1-problem-statement)
2. [What DocuLens does](#2-what-doculens-does)
3. [Technology stack](#3-technology-stack)
4. [Architecture](#4-architecture)
5. [The multimodal pipeline](#5-the-multimodal-pipeline)
6. [The RAG configuration](#6-the-rag-configuration)
7. [Installation (Windows + macOS/Linux)](#7-installation)
8. [Environment configuration](#8-environment-configuration)
9. [Running the application](#9-running-the-application)
10. [Using DocuLens](#10-using-doculens)
11. [API reference](#11-api-reference)
12. [Frontend engineering notes](#12-frontend-engineering-notes)
13. [Screenshots](#13-screenshots)
14. [Testing](#14-testing)
15. [Limitations](#15-limitations)
16. [Future improvements](#16-future-improvements)
17. [Project structure](#17-project-structure)
18. [Attribution & licence](#18-attribution--licence)

---

## 1. Problem statement

A 40-page analyst report typically carries most of its meaning in figures: a revenue chart
with two axes, a lifecycle diagram whose centre label is the whole point, a table where
column order matters. Pipe that file through `pdftotext` and you get the caption and the
footnote but not the chart. Send it to a general chatbot and it will confidently invent
plausible axis values.

The gap is **modality**: text extraction drops pixels, and vision models do not read whole
documents coherently. DocuLens closes it by putting *both* into one retrievable corpus:

- layout-aware Markdown for prose and tables,
- rendered-page descriptions for anything drawn,
- and a hybrid index that retrieves across both at question time.

## 2. What DocuLens does

### Implemented and verified

| Capability | Notes |
|---|---|
| PDF upload (drag-and-drop, browse, sample) | Client-side type/size validation + server-side magic-byte, page-count and encryption checks |
| Real PDF rendering | PDF.js; every page drawn from the actual uploaded file. Zoom 25–400 %, fit-width, fit-page, page jump, fullscreen |
| In-document text search | PDF.js text layer, highlighted match boxes, next/previous match |
| Multimodal ingestion | LlamaParse Markdown + PyMuPDF page render + Gemini 2.5 Flash descriptions |
| Hybrid retrieval | FAISS (MiniLM-L6-v2) + BM25, `EnsembleRetriever` weights `[0.5, 0.5]`, `k=6` |
| Grounded answers | Groq `openai/gpt-oss-20b`, temperature `0.1`, 5-turn history, fixed analyst prompt |
| Provenance | Every answer lists the retrieved chunks with their page numbers; clicking one scrolls the PDF |
| Document inspector | Per-page report: visual or text-only, image/vector counts, char counts, whether a caption was produced |
| Resizable, collapsible workspace | Drag splitters (persisted), focus reading mode, fullscreen, mobile tab navigation |
| Command palette | `⌘K` / `Ctrl+K`, keyboard-navigable, every entry performs a real action |
| Transcript export | Real Markdown export of the conversation that actually happened |
| Session management | Reset clears index, stored PDF and conversation; idle timeout after 1 h |
| Honest degradation | Missing API keys are surfaced in the UI; answers from un-keyed services are labelled as fallback |

### Explicitly **not** implemented

- **Multi-user or multi-document.** The backend holds one document and one conversation
  per process — the same contract as the original project. The UI says "1 doc" on purpose.
- **OCR for image-only scans.** If a page has no text layer and no vector content, only the
  vision pass can describe it, and LlamaParse handles the OCR leg when it is configured.
- **Figure-level cropping.** Vision runs per *page*, not per figure, exactly as before.
- **Citation verification / answer scoring.** No confidence numbers are shown because none
  are computed.
- **Streaming token output.** Answers arrive as one response.

## 3. Technology stack

**Backend**

| Layer | Choice |
|---|---|
| Web framework | FastAPI + Uvicorn |
| Orchestration | LangChain (`langchain`, `langchain-core`, `langchain-classic`) |
| Parsing | LlamaParse (`result_type="markdown"`), PyMuPDF |
| Vision | Google Gemini 2.5 Flash via `google-genai` |
| Embeddings | `sentence-transformers/all-MiniLM-L6-v2` (HuggingFace) |
| Vector store | FAISS (persisted to `data/vectorstore`) |
| Keyword store | BM25 (`rank_bm25` via LangChain `BM25Retriever`) |
| Answer model | Groq `openai/gpt-oss-20b` |

**Frontend**

| Layer | Choice | Why |
|---|---|---|
| Framework | React 19 + TypeScript | — |
| Build | Vite 7 | Fast HMR, clean production output served by FastAPI |
| Styling | Tailwind CSS v4 (CSS-first `@theme`) | Design tokens live in `globals.css`, no config file |
| 3D | Three.js + React Three Fiber + Drei | Hero "document core" scene, `Line` helper for the chunk network |
| Animation | Framer Motion | Layout transitions, orchestrated entrances, reduced-motion aware |
| PDF | `pdfjs-dist` | The only library that renders real pages reliably |
| Markdown | `react-markdown` + `remark-gfm` | Tables, lists, code in answers |
| Icons | `lucide-react` | — |
| State | `zustand` | Small, no provider tree, mirrors the API contract directly |

No library is present for decoration: `three`/`fiber`/`drei` drive the hero scene,
`pdfjs-dist` renders documents, `react-markdown` renders actual model output, `zustand`
holds the single session snapshot.

## 4. Architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│  Browser                                                                 │
│  ┌────────────────────────────────────────────────────────────────────┐  │
│  │ React 19 + TS (Vite build, served by FastAPI at /)                 │  │
│  │  LandingPage ── DocumentCore (R3F)      Workspace                  │  │
│  │                                          ├─ PdfViewer  (pdf.js)    │  │
│  │                                          ├─ ChatPanel  (markdown)  │  │
│  │                                          └─ SourcesPanel (pages)   │  │
│  │  zustand store ── fetch/ XHR ── toasts ── command palette          │  │
│  └───────────────────────────────┬────────────────────────────────────┘  │
└──────────────────────────────────┼───────────────────────────────────────┘
                                   │  same origin, no CORS in production
┌──────────────────────────────────▼───────────────────────────────────────┐
│  FastAPI  (backend/)                                                     │
│   main.py      routes, worker threads, SPA fallback, static assets        │
│   security.py  filename sanitising, size cap, magic bytes, page limit     │
│   documents.py ingestion: LlamaParse → PyMuPDF → Gemini → splitter        │
│   rag.py       FAISS + BM25 hybrid, prompt, ChatGroq, demo fallback       │
│   state.py     single-document session, progress, history, persistence    │
│   config.py    env parsing, portable paths, capability detection          │
└──────┬───────────────────┬───────────────────┬───────────────────────────┘
       │                   │                   │
   Llama Cloud         Gemini API           Groq API
   (Markdown)          (vision)             (answers)

  Local disk:  data/vectorstore (FAISS)   data/document.pdf   data/document.json
```

**Request lifecycle for `/upload-pdf`**

1. `security.sanitize_filename` strips paths and control characters.
2. `read_upload_to_temp` streams to a UUID temp file and aborts past `MAX_UPLOAD_MB`.
3. `validate_pdf` checks the `%PDF-` header, opens with PyMuPDF, rejects encrypted /
   0-page / over-limit files.
4. A non-blocking lock is taken — a concurrent upload gets HTTP 409 instead of corrupting
   the shared index.
5. `documents.ingest_pdf` runs in a worker thread; `/check-session` stays responsive and
   reports real progress (`pages`, `vision` with page number, `chunking`).
6. `RagEngine.index` builds FAISS, saves it, and rebuilds the BM25 retriever.
7. The PDF is copied to `data/document.pdf` and metadata to `data/document.json`, so the
   viewer and the session survive a restart.
8. The temp file is deleted in a `finally` block.

## 5. The multimodal pipeline

Six stages. Stages 1–5 are the original implementation, preserved.

```
PDF
 │
 ├─ 01  LlamaParse  ──────────────►  per-page Markdown (tables keep structure)
 │        result_type="markdown"
 │
 ├─ 02  PyMuPDF per page
 │        get_images(full=True) + get_drawings()
 │        └─ if either is non-empty → render page @ Matrix(2,2)
 │             └─ Gemini 2.5 Flash: layout, chart values, diagram labels,
 │                arrow directions, exact text labels  →  spatial description
 │
 ├─ 03  Combine & chunk
 │        "--- PAGE n ---"  +  text  +  "[VISUAL ANALYSIS OF PAGE n] … [END …]"
 │        RecursiveCharacterTextSplitter(chunk_size=1200, chunk_overlap=400)
 │
 ├─ 04  Embed & index
 │        all-MiniLM-L6-v2  →  FAISS  (+ saved to disk)
 │        BM25Retriever.from_documents(same chunks), k = 6
 │
 ├─ 05  Retrieve
 │        EnsembleRetriever([FAISS, BM25], weights=[0.5, 0.5])  →  top 6
 │
 └─ 06  Answer
          ChatGroq(openai/gpt-oss-20b, temperature=0.1)
          prompt: "expert Business and Financial Analyst" + last 5 turns
          Rules: visual-analysis blocks outrank prose for figure/spatial
                 questions; exact numbers only; read column headers carefully.
```

The vision prompt in `backend/documents.py` is **byte-identical** to the original, as are the
chunk sizes, embedding model, retrieval weights and answer temperature.

### Documented changes to the original

Every change below is a deliberate, reported deviation — none silently alters the
retrieval or reasoning behaviour when the keys are present.

| # | Change | Reason | Effect when keys are configured |
|---|---|---|---|
| 1 | `langchain-text-splitters` declared in `requirements.txt` | `documents.py` imports it; the original list omitted it and installation could fail | none |
| 2 | History is injected as a `partial_variables` rather than an f-string before `PromptTemplate` | A question containing `{` or `}` previously raised a template parse error | none |
| 3 | PyMuPDF text extraction when `LLAMA_CLOUD_API_KEY` is absent | Lets the project run without a Llama Cloud account | n/a (key present → LlamaParse) |
| 4 | Vision skipped when `GEMINI_API_KEY` is absent, with a client-visible warning | Same | none |
| 5 | Extractive fallback when `GROQ_API_KEY` is absent, tagged `mode: "demo"` | Never fabricate answers; make the limitation legible | none |
| 6 | Errors return real HTTP 4xx/5xx **and** the original JSON shape | The original returned 200 with `{"success": false}` | old clients still work |
| 7 | Upload pipeline runs in a worker thread behind a lock | A 40-page ingest used to block the event loop; concurrent uploads could interleave | none |
| 8 | The PDF and metadata persist under `data/` | The viewer must reload the actual file after a page refresh | none |
| 9 | `CORS` limited to the dev origins instead of `*` | `allow_origins=["*"]` with credentials is unsafe | none (same origin) |
| 10 | Braces in model output are sanitised only for history, not for the answer body | Answer text is rendered as Markdown, so `{}` must survive | cosmetic |

## 6. The RAG configuration

| Parameter | Value | Where |
|---|---|---|
| Chunk size / overlap | `1200` / `400` | `CHUNK_SIZE`, `CHUNK_OVERLAP` |
| Embedding model | `sentence-transformers/all-MiniLM-L6-v2` | `EMBEDDING_MODEL` |
| Vector store | FAISS, `data/vectorstore` | — |
| Keyword store | BM25, `k=6` | `RETRIEVAL_K` |
| Ensemble weights | FAISS `0.5`, BM25 `0.5` | `FAISS_WEIGHT`, `BM25_WEIGHT` |
| Answer model | `openai/gpt-oss-20b` | `ANSWER_MODEL` |
| Temperature | `0.1` | `ANSWER_TEMPERATURE` |
| History window | last 5 turns | `HISTORY_TURNS` |
| Vision model | `gemini-2.5-flash` | `VISION_MODEL` |
| Vision spacing | 2.5 s between calls | `VISION_DELAY_SECONDS` |

The live values are exposed by `GET /check-session` under `capabilities.retrieval_config`
and displayed in the app's **Inspector → Pipeline** tab, so the UI can never drift from the
server's real configuration.

## 7. Installation

**Prerequisites**

- Python **3.10 – 3.13**
- Node.js **20 LTS or newer** (only needed to build the frontend)
- ~2 GB disk for `torch` + the embedding model (downloaded once on first start)

### Windows (PowerShell)

```powershell
# 1 — get the code and enter the project
cd DocuLens

# 2 — virtual environment
python -m venv .venv
.\.venv\Scripts\Activate.ps1
#   If PowerShell blocks activation:
#   Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass

# 3 — backend dependencies
python -m pip install --upgrade pip
python -m pip install -r requirements.txt

# 4 — frontend build (skip if frontend/dist already exists)
cd frontend
npm install
npm run build
cd ..

# 5 — configuration
Copy-Item .env.example .env
notepad .env          # paste your three API keys

# 6 — run
python run.py
```

Open <http://127.0.0.1:8000>.

> If `torch` fails to install on Windows, use the CPU wheel explicitly:
> `python -m pip install torch --index-url https://download.pytorch.org/whl/cpu`
> then re-run step 3.

### macOS / Linux

```bash
cd DocuLens
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt

cd frontend && npm install && npm run build && cd ..

cp .env.example .env
$EDITOR .env          # paste your three API keys

python run.py
```

### Frontend development mode (hot reload)

Two terminals:

```powershell
# terminal 1 — API
python run.py

# terminal 2 — UI on :5173, proxied to :8000
cd frontend
npm run dev
```

The Vite proxy forwards `/check-session`, `/upload-pdf`, `/ask`, `/reset-session` and
`/api/*` to `http://127.0.0.1:8000`, so the frontend code uses relative URLs in both modes.

## 8. Environment configuration

Create `.env` in the project root (next to `run.py`). `.env.example` documents every key.

```env
GEMINI_API_KEY=        # Google AI Studio  → vision
GROQ_API_KEY=          # console.groq.com  → answers
LLAMA_CLOUD_API_KEY=   # cloud.llamaindex.ai → parsing
```

**Behavior with partial keys** — the app starts regardless, and tells you what is degraded:

| Keys present | Parsing | Visuals | Answers | Mode |
|---|---|---|---|---|
| all three | LlamaParse | Gemini | Groq | `full` |
| Groq missing | LlamaParse | Gemini | extractive fallback | `demo` |
| Gemini missing | LlamaParse | none | Groq | `demo` |
| none | PyMuPDF text | none | extractive fallback | `demo` |

The active mode is shown in the status bar, in the landing page's *Honest boundaries*
panel, and in `GET /check-session → capabilities.mode`. Secrets are never logged — a
`SecretRedactingFilter` masks anything resembling an API key in stdout.

## 9. Running the application

| Command | What it does |
|---|---|
| `python run.py` | Production-style server: API + built React app on `:8000` |
| `uvicorn backend.main:app --host 0.0.0.0 --port 8000` | Same, without the helper script |
| `uvicorn backend.main:app --reload` | Backend auto-reload during development |
| `npm run dev` (in `frontend/`) | Vite dev server with HMR on `:5173` |
| `npm run build` | Type-check + emit `frontend/dist` |
| `python samples/make_sample_pdf.py` | Regenerate the bundled sample PDF |
| `python tests/test_pipeline.py` | Offline pipeline test (no API keys needed) |
| `python tests/screenshots.py` | Capture screenshots (server must be running) |

URLs: `/` app · `/docs` Swagger · `/redoc` · `/api/health` · `/api/document` (the loaded PDF).

On first start the embedding model is downloaded (~90 MB) and the log shows
`Embedding model ready.` — after that, start-up takes a couple of seconds.

## 10. Using DocuLens

**Landing page** — the hero is a live Three.js scene: three page sheets, a scan band moving
across them, a glass aperture in front and a network of chunk nodes. Hover a node to read
what that layer represents. Below it, the six-stage pipeline diagram is clickable, and the
*Honest boundaries* section lists real constraints.

**Workspace** — reached with **Open workspace** or `⌘K → Open the workspace`.

1. **Load a document.** Drag a PDF onto the drop zone, choose a file, or click
   *Use the sample report* (a five-page fictional report containing text, a table, a chart
   and a labelled diagram). Real byte-level upload progress is shown; after that the
   indicator is explicitly indeterminate, because the vision pass has no server-reported
   percentage.
2. **Read it.** The left pane is the actual PDF. `W` fits width, `P` fits page, `+`/`−`
   zoom, `⌘F` searches the text layer and highlights matches, the arrows step pages.
3. **Ask.** Type in the composer (`Enter` sends, `Shift+Enter` newline, `/` focuses it).
   Answers render as Markdown with tables and lists, show the time taken, and list the
   retrieved chunks as page chips.
4. **Check the evidence.** Click a chip (or use **Inspector → Context**) to see the exact
   retrieved text for each chunk; the PDF scrolls to that page. **Inspector → Document**
   lists every page with its modality and whether a visual description was produced.
5. **Work comfortably.** Drag the splitters to resize the assistant and inspector; the
   widths persist. Press `F` for focus reading, `Shift+F` for fullscreen, `⌘\` to hide the
   inspector.
6. **Export or reset.** *Export* writes a Markdown transcript of the conversation with page
   references. *Reset* deletes the index, the stored PDF and the conversation.

**Keyboard**

| Key | Action |
|---|---|
| `⌘K` / `Ctrl+K` | Command palette |
| `Enter` / `Shift+Enter` | Send / newline in the composer |
| `/` | Focus the composer |
| `F` | Focus reading mode |
| `Shift+F` | Fullscreen |
| `⌘\` | Toggle inspector |
| `⌘⇧E` | Export transcript |
| `⌘F` | Search the PDF (when the viewer has focus) |
| `←` `→` / `+` `−` | Page step / zoom (viewer) |
| `Esc` | Close palette, drawer or dialog |

On mobile the workspace becomes three tabs — **Document**, **Assistant**, **Inspector** —
with the composer pinned above the safe area.

## 11. API reference

Interactive docs at `/docs`. All responses are JSON unless noted.

### `GET /check-session`

Session snapshot. `ready` keeps its original meaning.

```json
{
  "ready": true,
  "status": "ready",
  "document": {
    "name": "report.pdf", "pages": 5, "chunks": 7,
    "visual_pages": [1,2,3,4,5], "parser": "llamaparse",
    "vision_model": "gemini-2.5-flash", "upload_seconds": 41.2,
    "warnings": [], "pages_detail": [
      { "page": 3, "visual": true, "images": 0, "drawings": 20,
        "chars": 759, "has_caption": true, "error": null }
    ]
  },
  "progress": { "stage": "ready" },
  "capabilities": {
    "mode": "full", "vision": true, "llamaparse": true, "llm_answers": true,
    "models": { "vision": "gemini-2.5-flash", "answer": "openai/gpt-oss-20b",
                "embeddings": "sentence-transformers/all-MiniLM-L6-v2" },
    "retrieval_config": { "chunk_size": 1200, "chunk_overlap": 400, "k": 6,
                          "weights": { "faiss": 0.5, "bm25": 0.5 } }
  },
  "history": []
}
```

### `POST /upload-pdf`

`multipart/form-data`, field `file`. Runs the full ingestion.

| Status | Body |
|---|---|
| 200 | `{ "success": true, "chunks": 7, "document": {…}, "capabilities": {…} }` |
| 400 | not a PDF, empty, corrupt, password-protected |
| 409 | another upload is already processing |
| 413 | over `MAX_UPLOAD_MB` or over `MAX_PDF_PAGES` |
| 500 | ingestion failed (message included) |

### `POST /ask`

`application/x-www-form-urlencoded` or multipart, field `question`.

```json
{
  "success": true,
  "result": "Fleet Reliability sits at the centre of Figure 2 …",
  "mode": "llm",
  "model": "openai/gpt-oss-20b",
  "chunks": [{ "index": 0, "page": 4, "visual": true, "text": "--- PAGE 4 ---…" }],
  "elapsed": 2.41,
  "warnings": []
}
```

`mode` is `demo` when `GROQ_API_KEY` is absent; `warnings` then explains it.

Errors: `400` empty question, `409` no document indexed, `500` generation failure.

### `POST /reset-session`

Deletes the FAISS index, `data/document.pdf` and `data/document.json`, clears history.
Returns `{ "success": true }`.

### `GET /api/document`

The stored PDF, `application/pdf`, inline — used by PDF.js. `404` when nothing is loaded.

### `GET /home`

`{ "message": "DocuLens multimodal document intelligence API is live.", "version": "2.0.0" }`

### `GET /api/health`

`{ "ok": true, "status": "ready", "mode": "full", "document": true }`

### `GET /`

The React application; unknown paths fall back to `index.html` (SPA routing). If
`frontend/dist` is missing, `/` returns a plain `503` naming the exact build command to run.

### Example with `curl`

```bash
curl -X POST -F "file=@report.pdf" http://127.0.0.1:8000/upload-pdf
curl -X POST -F "question=What does Figure 1 show?" http://127.0.0.1:8000/ask
curl http://127.0.0.1:8000/check-session
curl -X POST http://127.0.0.1:8000/reset-session
```

## 12. Frontend engineering notes

**Design system.** Warm paper (`#faf9f6`), ink neutrals, one signal blue and one diagram
teal. Display type is *Instrument Serif* (editorial, gives the product a research-tool
voice), interface type is *Inter Tight*, and provenance/measurements are *JetBrains Mono*.
Fonts are self-hosted in `public/fonts` — no external request, and the app renders
identically offline. Tokens are declared once in `src/styles/globals.css` with Tailwind v4's
`@theme`, so every component uses `bg-paper-0`, `text-ink-2`, `border-rule-1`, `shadow-lift`
rather than ad-hoc hex values.

**3D.** `components/three/DocumentCore.tsx` builds the hero from primitives: three
translucent sheets with generated type-lines, a travelling scan band driven by
`clock.elapsedTime`, an aperture (torus + iris blades + transmissive pupil + focus ticks),
five emissive chunk nodes wired with dashed `Line` filaments, and a particle field.
Pointer reactivity is damped with `THREE.MathUtils.damp` rather than set directly, so motion
never snaps. Performance: DPR capped at 1.8 (1.1 in reduced-motion), the canvas unmounts
when scrolled out of view (`IntersectionObserver`), and the whole scene is lazy-loaded in a
separate chunk. If WebGL is unavailable — or the user prefers reduced motion — a hand-drawn
SVG poster renders instead, and the annotation chip says *"Static preview — WebGL off"*.

**PDF viewer.** `PdfViewer.tsx` uses a single `ResizeObserver` on the scroll container and a
per-page `IntersectionObserver` with a 600 px root margin, so only nearby pages hold a
canvas and a destroyed `RenderTask`. Fit modes recompute the effective scale from the
container width; search walks the PDF.js text layer and converts each match's transform
into percentage-positioned highlight boxes, so highlights stay aligned at any zoom.

**State.** `store/app.ts` holds one snapshot — status, capabilities, document, messages — and
mirrors the server contract. Every mutating action (`upload`, `ask`, `reset`) maps 1:1 onto
an endpoint; nothing is simulated. Panel widths and the last document live in
`localStorage` and on the server respectively.

**Honesty as a UI feature.** `mode: "demo"` propagates into a status-bar pill, an amber
badge on each answer, a warnings box, and the inspector's pipeline table. There is no
component that displays a number the backend did not send.

**Accessibility.** Semantic landmarks, `aria-live` on status and toasts, `aria-pressed` /
`aria-selected` on toggles and tabs, `aria-describedby` tooltips, a skip link, visible focus
rings, `role="separator"` splitters operable with `←`/`→`, and a global
`prefers-reduced-motion` rule that disables decorative motion.

**Responsive.** Verified at 1440, 1366, 768 and 375 px. Three panes above 1024 px, a tab
bar below it; no horizontal overflow at any width; the PDF re-fits on resize; the inspector
becomes a full-height tab on phones.

## 13. Screenshots

All captured from the running application with Playwright (see `tests/screenshots.py`).

| File | What it shows |
|---|---|
| `01-landing-hero-1440.png` | Landing hero with the live 3D document core |
| `02-landing-modalities-1440.png` | Modalities section (text · tables · charts · diagrams) |
| `03-pipeline-1440.png` | The six-stage pipeline diagram |
| `04-command-palette.png` | Command palette (⌘K) |
| `05-landing-sample-1440.png` | Bundled sample document section |
| `06-landing-limits-1440.png` | Honest limitations section |
| `07-upload-state-1440.png` | Upload stage — drag-and-drop, validation, browse |
| `08-processing-1440.png` | Real processing feedback (upload progress, live stage) |
| `09-workspace-ready-1440.png` | Three-pane workspace: PDF · assistant · inspector |
| `10-answer-pending-1440.png` | Retrieval / generation in progress, composer locked |
| `11-answer-1440.png` | Grounded answer with retrieved-context chips and copy action |
| `12-context-panel-1440.png` | Inspector → Context: per-page chunk counts |
| `13-pipeline-panel-1440.png` | Inspector → Pipeline: live retrieval configuration |
| `14-pdf-search-1440.png` | In-document search with highlighted matches |
| `15-focus-mode-1440.png` | Focus reading mode (assistant hidden) |
| `16-export-dialog.png` | Export transcript dialog (Markdown, generated in the browser) |
| `17-reset-confirm.png` | Reset confirmation — states exactly what is deleted |
| `18-workspace-1366.png` | 1366 × 768 workspace |
| `19-landing-tablet-768.png` | 768 px landing |
| `20-workspace-tablet-768.png` | 768 px workspace (tabbed layout) |
| `21-landing-mobile-375.png` | 375 px landing |
| `22-landing-mobile-full-375.png` | Full 375 px landing page |
| `23-mobile-assistant-375.png` | Mobile assistant tab |
| `24-mobile-document-375.png` | Mobile document tab (PDF.js render, zoom toolbar) |
| `25-mobile-inspector-375.png` | Mobile inspector tab |

Every capture above was produced by `tests/screenshots.py` from the running production build; the
last run recorded **0 console errors and 0 page errors** (see
`docs/screenshots/browser-report.json`). The demo-fallback answers visible in the shots are what
the app really returns when no API keys are configured — no answer is fabricated for the
screenshots.

## 14. Testing

Run the automated suite (no API keys required):

```powershell
python tests/test_pipeline.py
```

It exercises: module imports, PDF validation (magic bytes, page limit), filename
sanitising, ingestion → chunking, FAISS + BM25 indexing, hybrid retrieval, the demo answer
path, FAISS save/load, and session reset. See `docs/TEST-REPORT.md` for the executed
results, the endpoint checks, the browser console audit and the list of tests that could
**not** be run without live credentials.

## 15. Limitations

1. **One document, one conversation per process.** `state.py` is explicitly single-session;
   the index lives in `data/vectorstore`. Two browsers hitting the same server share it.
2. **In-memory BM25.** Rebuilt on start-up from the FAISS docstore; fine for one document,
   not for a corpus.
3. **Vision is per page.** A page with four figures yields one combined description. Dense
   pages produce long captions, which consume context.
4. **Sequential vision calls.** The 2.5 s spacing (kept from the original for free-tier rate
   limits) means a 40-page visual document takes minutes. Lower `VISION_DELAY_SECONDS` on a
   paid tier.
5. **No OCR fallback beyond the parsers.** A pure scan with LlamaParse unconfigured yields
   almost no text.
6. **External dependency cost.** Every ingest spends Llama Cloud pages and Gemini calls;
   every question spends Groq tokens.
7. **No streaming.** Answers appear when complete; the elapsed time is shown afterwards.
8. **No auth.** Intended for local/single-operator use — do not expose it publicly without
   adding authentication and per-user sessions.
9. **Page attribution is heuristic.** Chunk page numbers come from the `--- PAGE n ---`
   markers in the chunk text; a chunk that straddles two pages reports the first marker.
10. **The sample PDF is fictional.** It exists to demonstrate modalities, not as data.

## 16. Future improvements

Ordered by value, none of them implemented today:

- Per-figure cropping (PyMuPDF image rectangles) so vision describes each figure separately.
- Streaming answers over SSE, with the retrieval step reported before tokens start.
- Page-scoped retrieval ("answer only from pages 4–6") and a page-range filter in the UI.
- Multi-document collections with a per-user session store (Redis) and namespaced indexes.
- Table reconstruction into typed structures instead of Markdown, enabling arithmetic.
- Answer-level citations that highlight the exact span, not just the page.
- OCR fallback (Tesseract) for pages without a text layer.
- Offline/local model profile (Ollama + local vision) for air-gapped use.

## 17. Project structure

```
DocuLens/
├── run.py                     # launcher: python run.py
├── requirements.txt
├── requirements-dev.txt
├── .env.example
├── .gitignore
├── backend/
│   ├── __init__.py
│   ├── main.py                # FastAPI app, routes, SPA serving
│   ├── config.py              # env + portable paths + capability detection
│   ├── documents.py           # multimodal ingestion (vision prompt preserved)
│   ├── rag.py                 # FAISS + BM25 + prompt + answer / demo fallback
│   ├── state.py               # single-document session, progress, persistence
│   ├── security.py            # upload validation, safe temp files
│   └── logging_setup.py       # logging with secret redaction
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.ts         # dev proxy + chunk splitting
│   ├── tsconfig*.json
│   ├── public/
│   │   ├── favicon.svg
│   │   ├── fonts/             # self-hosted woff2 + fonts.css
│   │   └── samples/           # sample PDF served to the browser
│   └── src/
│       ├── main.tsx, App.tsx  # shell, routing, command palette wiring
│       ├── styles/globals.css # design tokens + prose styles
│       ├── lib/               # api client, types, cn
│       ├── hooks/             # media queries, hotkeys, resizable panels
│       ├── store/             # zustand app store, toasts
│       └── components/
│           ├── landing/       # hero, modalities, sample, limits, footer
│           ├── pipeline/      # interactive pipeline diagram
│           ├── three/         # DocumentCore scene + HeroScene wrapper
│           ├── workspace/     # Workspace, PdfViewer, UploadStage, SourcesPanel…
│           ├── chat/          # ChatPanel, Markdown, SourceChip
│           ├── hud/           # StatusBar
│           ├── ui/            # Button, Tooltip, Sheet, Toaster, CommandPalette…
│           └── brand/         # logo and wordmark
├── samples/
│   ├── make_sample_pdf.py
│   └── doculens-sample-northwind-report.pdf
├── tests/
│   ├── test_pipeline.py
│   └── screenshots.py
├── docs/
│   ├── ARCHITECTURE.md
│   ├── TEST-REPORT.md
│   ├── CHANGES.md
│   └── screenshots/           # 25 PNGs, see §13
└── data/                      # created at runtime: FAISS index, stored PDF (git-ignored)
```

## 18. Attribution & licence

DocuLens is a **refactor and redesign of an existing project**, `InsightLense`, whose
original backend established the multimodal ingestion pipeline: LlamaParse Markdown
extraction, PyMuPDF page rendering and drawing detection, Gemini 2.5 Flash visual
description, `RecursiveCharacterTextSplitter(1200, 400)`, `all-MiniLM-L6-v2` embeddings,
FAISS + BM25 with `EnsembleRetriever(weights=[0.5, 0.5])`, and Groq `openai/gpt-oss-20b` at
temperature 0.1 with the "expert Business and Financial Analyst" prompt.

That architecture — including the vision prompt text, the chunk and retrieval parameters
and the prompt rules — is preserved here, and the original implementation remains the
upstream source of the AI pipeline. This project adds: a modular, hardened FastAPI backend
(`config`, `security`, `state`, `documents`, `rag`, `logging`), the React/TypeScript/Vite
frontend with the Three.js hero and PDF.js workspace, the session persistence and document
serving endpoints, the honest capability reporting, and the documentation.

The original project's personal branding, usernames and repository URLs have been removed
from the application and documentation as requested; this does not remove or alter any
copyright or licence terms attached to the upstream code. Third-party components remain
under their own licences: FastAPI (MIT), LangChain (MIT), FAISS (MIT), PyMuPDF (AGPL-3.0 —
review this for commercial distribution), `sentence-transformers` (Apache-2.0), LlamaParse,
Google Gemini and Groq (their respective terms), React, Vite, Three.js (MIT), `pdfjs-dist`
(Apache-2.0), Framer Motion (MIT), Tailwind CSS (MIT), Lucide (ISC).

The bundled sample document is fictional and generated by `samples/make_sample_pdf.py`.
