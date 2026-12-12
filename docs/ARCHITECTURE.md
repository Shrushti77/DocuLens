# DocuLens — Technical Architecture

This document explains *how* DocuLens is built and *why* each decision was made. It is
written for a reviewer reading the repository, not for end users (see `README.md` for that).

---

## 1. System overview

DocuLens is a single-process application: one FastAPI server owns the document pipeline
and also serves the compiled React frontend. There is no separate API host, database or queue.
The process has one indexed primary PDF and shared conversation; an optional comparison PDF is
stored separately and never replaces the primary index.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Browser                                                                      │
│                                                                              │
│  LandingPage (React)                     Workspace (React)                    │
│  ├─ EvidencePreview (source + citation) ├─ PdfViewer(s)     (pdf.js)         │
│  ├─ WorkflowPicker                      ├─ ChatPanel        (react-markdown) │
│  └─ CommandPalette / Toaster             └─ SourcesPanel     (provenance)    │
│  WorkflowRoute (#compare / #extract)                                            │
│  ├─ ComparisonDialog (focused page)                                            │
│  └─ ExtractionDialog (focused page)                                            │
│                                                                              │
│  zustand store ── api.ts (fetch + XHR) ── toasts ── hotkeys ── resizable      │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │  HTTP, same origin
┌───────────────────────────────▼──────────────────────────────────────────────┐
│ FastAPI (backend/)                                                           │
│                                                                              │
│  main.py          routes · worker threads · SPA fallback · static mount       │
│  request_limits.py body bounds · origin checks · optional Basic auth          │
│  security.py      filename · PDF checks · private temp/persisted files        │
│  documents.py     LlamaParse → PyMuPDF → Gemini → page-bounded chunks         │
│  rag.py           FAISS + BM25 · citations · extraction · safe persistence     │
│  comparison.py    local text diff with page references for both PDFs           │
│  state.py         primary doc · comparison meta · progress · bounded history  │
│  config.py        env · private paths · capability/exposure validation        │
└──────────┬─────────────────┬──────────────────┬──────────────────────────────┘
           │                 │                  │
      Llama Cloud        Gemini API          Groq API
      (Markdown)         (vision)            (answers)

Local disk (data/):  vectorstore/  document.pdf/document.json  optional comparison.pdf/comparison.json
```

---

## 2. Backend design

### 2.1 Module boundaries

The original project was a single 342-line `main.py` with module-level globals. It worked,
but it mixed five responsibilities. DocuLens splits them without changing behaviour:

| Module | Responsibility | Why it is separate |
|---|---|---|
| `config.py` | Parse `.env`, resolve paths from `PROJECT_ROOT`, expose `has_*` capability flags | The only place that reads the environment. Paths are `Path` objects resolved from `__file__`, so the app behaves identically from any working directory (a real bug in the original, which wrote `temp_<name>.pdf` to the cwd). |
| `request_limits.py` | Body-size limits, one-upload spool guard, browser-origin checks and optional HTTP Basic auth | Runs before FastAPI multipart parsing and protects the shared single-user workspace at the HTTP boundary. |
| `security.py` | Filename sanitising, private upload copy, PDF validation and atomic private file copy | Upload handling is the attack surface; isolated functions make it testable. |
| `documents.py` | Ingestion. Vision prompt lives here as a module constant; output chunks retain page/type metadata. | Page-bounded chunks make source attribution stable without changing the configured chunk size/overlap. |
| `rag.py` | `RagEngine`: index, retrieve, cited answers, structured extraction, demo fallback, safe FAISS/JSON persistence | Retrieval is stateful but independent of HTTP; answer citations resolve to returned sources and quotes are selected from indexed text. |
| `comparison.py` | Local text diff for the primary and uploaded comparison PDF | Keeps the primary index untouched; changes carry source page numbers from both text layers. |
| `state.py` | `AppState`: one primary session, optional comparison metadata, operation lock, progress, bounded history | Makes the shared primary-document contract explicit while keeping a separate comparison file. |
| `logging_setup.py` | Root logging + `SecretRedactingFilter` | Redacts configured credentials and known provider-key formats in messages and tracebacks. |
| `main.py` | Lifespan, routes, worker-thread orchestration, SPA serving | HTTP controller and application wiring. |

### 2.2 Concurrency model

Uvicorn serves async. The ingestion pipeline is blocking (provider HTTP, PDF parsing,
`time.sleep`), so it runs in worker threads while progress polling and health checks remain
responsive:

```
POST /upload-pdf
  ├─ UploadBodyLimitMiddleware: cap/spool body before multipart parsing
  ├─ reject concurrent upload body with 409
  ├─ operation_lock.acquire()                → 409 if ask/upload is active
  ├─ thread: private temp copy + PDF validation
  ├─ thread: ingest_pdf(...)                 → progress_lock publishes progress
  ├─ thread: FAISS/BM25 replacement + atomic safe index persistence
  ├─ thread: private PDF copy + JSON metadata persistence
  └─ finally: unlink temp, close UploadFile, release operation_lock
```

`/ask`, `/extract` and `/compare-pdf` run their blocking work in worker threads. The
operation lock serializes all three with upload and reset so the primary index/PDF cannot
change mid-request. `/compare-pdf` stores its second PDF separately; `/extract` only returns
bounded rows and never changes the index. `/reset-session` and `/clear-conversation` acquire
the same task-aware `asyncio.Lock`. The ingestion worker updates progress through a separate
`threading.Lock`; sharing the async operation lock with the worker would be incorrect.

### 2.3 Persistence and session lifetime

| Artefact | Path | Lifetime / format |
|---|---|---|
| FAISS vectors | `data/vectorstore/index.faiss` | Native FAISS index; atomically replaced, until reset or idle timeout |
| Document chunks + ID map | `data/vectorstore/documents.json` | JSON docstore, SHA-256 checked against `manifest.json`; no pickle deserialization |
| Primary PDF | `data/document.pdf` | Private atomic copy; until reset or idle timeout |
| Primary metadata | `data/document.json` | Private atomic JSON file; same lifetime as primary PDF |
| Comparison PDF | `data/comparison.pdf` | Optional private second file; removed on primary replacement, reset or idle timeout |
| Comparison metadata | `data/comparison.json` | Bounded page-diff results; validated against the primary document on restore |
| Upload temp | `data/tmp/doculens_*.pdf` | Private uniquely named file; deleted in `finally` |
| Request-body spool | `tempfile.SpooledTemporaryFile` | Bounded request body, closed after parsing or rejection |
| Conversation | Process memory only | Prompt history capped at 24 messages; API transcript at 100 turns; cleared on restart/reset or explicit conversation clear |

Persisting the PDF makes the viewer honest: after a page reload or server restart,
`/api/document` still returns the original file. On startup `RagEngine.load_from_disk()`
verifies the JSON manifest checksums and restores the native index; `AppState.restore_document_meta()`
restores metadata. Older pickle-based indexes are ignored and must be rebuilt by re-uploading
the PDF. Writes use private temporary files/directories and atomic replacement; directory
and file permissions are tightened to owner-only (`0700`/`0600`) on POSIX, but the files
are not encrypted.

The cleanup task checks every 60 seconds and clears an idle session after
`SESSION_TIMEOUT_SECONDS` (default one hour). `POST /clear-conversation` drops prompt and
transcript history without touching the document; `POST /reset-session` removes the document,
metadata, optional comparison PDF/results, index and conversation.

### 2.4 Security posture

| Concern | Mitigation |
|---|---|
| Default network exposure | `HOST=127.0.0.1`; non-loopback binds require `DOCULENS_API_TOKEN` (at least 32 chars) |
| Built-in authentication | Optional HTTP Basic auth on non-OPTIONS routes; username `doculens`, token as password; remote deployments still require HTTPS or a trusted proxy |
| Cross-site mutations | `RequestOriginMiddleware` rejects unexpected `Origin` headers and `Sec-Fetch-Site: cross-site`; set exact `CORS_ORIGINS`, including the public proxy origin even for same-origin UI/API; this is CSRF defense, not authentication |
| Filename traversal | `Path(name).name`, strip `\/:*?"<>|` and control chars, cap at 120 chars |
| Oversized request body | Middleware caps `/upload-pdf` and `/compare-pdf` at `MAX_UPLOAD_MB` plus 1 MiB multipart overhead; `/ask` and `/extract` are capped at 64 KiB; only one PDF upload body is spooled at a time |
| File size | `read_upload_to_temp` independently caps the actual PDF file at `MAX_UPLOAD_MB` |
| PDF validation | `%PDF-` magic bytes, PyMuPDF open + first-page read, encrypted/corrupt inputs → readable 400 |
| Runaway page count | `MAX_PDF_PAGES` (default 120) → 413 |
| Private file storage | Owner-only data directories/files (`0700`/`0600`) on POSIX; uniquely named temp files, atomic writes/replacements and `finally` cleanup; stored data is not encrypted |
| Secret leakage | `.env` git-ignored; `SecretRedactingFilter` masks configured credentials, known provider-key formats and `api_key=` patterns in messages and tracebacks; credentials are not sent to the client |
| CORS | Explicit development origins by default, `allow_credentials=False`; production build is same-origin and mutation requests also pass the Origin/Fetch-Site check |
| Unsafe deserialization | Native FAISS index + checksummed JSON docstore; no pickle loading; legacy pickle indexes are ignored |
| Strict provider mode | `DOCULENS_DEMO_MODE=false` requires all provider keys and returns 503 for missing keys |
| Path traversal via SPA fallback | `candidate.resolve()` must have `dist` as a parent |
| Concurrent shared-state corruption | Task-aware operation lock serializes upload, ask, extraction, comparison, clear and reset; an active operation returns 409 |

### 2.5 Error contract

The original returned HTTP 200 with `{"success": false}` for every failure. DocuLens
returns the correct status **and** keeps the original JSON shape:

| Situation | Status | Body |
|---|---|---|
| Wrong file type / invalid Content-Length | 400 | `{"success": false, "error": "..."}` |
| Missing/invalid configured credentials | 401 | JSON error + `WWW-Authenticate: Basic` |
| Cross-origin browser mutation | 403 | JSON error |
| Too large body/file or too many pages | 413 | same |
| Upload/ask operation already running | 409 | same |
| Undecodable PDF | 400 | same |
| No document for `/ask` | 409 | `{"success": false, "result": "..."}` |
| Missing provider key in strict mode | 503 | JSON error |
| Remote request reaches middleware without an auth token (for example, Uvicorn CLI bind override) | 503 | JSON error |
| Configured non-loopback `HOST` without a valid token | startup fails closed | configuration error in server log |
| Pipeline exception | 500 | `{"success": false, "error": "..."}` |

Existing clients that only read `success` continue to work.

---

## 3. Pipeline preservation

The AI providers and configured model settings are unchanged. `backend/documents.py` keeps
the Gemini prompt as a string constant; `backend/rag.py` keeps the analyst prompt, 5-turn
history window, brace sanitisation, chunk size/overlap, embedding model, retrieval weights,
k and temperature. The chunker now splits page text and visual descriptions separately and
stores page/type metadata so citations can navigate to the correct source page.

With the default `DOCULENS_DEMO_MODE=true`, the application can run without all provider
accounts and reports fallbacks to the client:

1. **No `LLAMA_CLOUD_API_KEY`** → PyMuPDF text extraction instead of LlamaParse Markdown.
2. **No `GEMINI_API_KEY`** → visual analysis skipped.
3. **No `GROQ_API_KEY`** → `_extractive_answer()` returns retrieved passages with an explicit
   demo-mode notice; `mode: "demo"` prevents the UI from presenting it as model output.
4. **Cited answers** → context blocks receive stable `[S#]` IDs. Returned IDs are checked
   against retrieved chunks; each claim/source pair gets an excerpt selected from that indexed
   text. Uncited statements are marked `[Unverified]`; visual-analysis sources are labelled
   as model descriptions, not verbatim quotes.
5. **Structured extraction** → the engine retrieves candidate passages per requested field.
   Groq JSON rows are accepted only when their field/source is allowed and the quote matches
   the indexed passage; without a key, a local text scan returns explicitly non-exhaustive rows.
6. **Comparison** → `/compare-pdf` performs a local text-layer diff and returns page ranges in
   both documents. It does not OCR scanned pages and does not replace the primary FAISS index.

`DOCULENS_DEMO_MODE=false` instead requires all three keys for the full ingestion/answering
pipeline and returns HTTP 503 when any are missing. The safe persistence format (native FAISS
+ JSON/checksum manifest) is another intentional change: old pickle-based indexes are not
loaded and need to be rebuilt by re-uploading the source PDF.

Two genuine bug fixes:

- **History injection.** The original built an f-string containing `{history_str}` and then
  passed `input_variables=["context", "input"]` to `PromptTemplate`. A user question
  containing `{` or `}` was interpolated into the *template* and raised a parse error.
  DocuLens passes history as `partial_variables`, so user text can never be parsed as a
  template.
- **`langchain-text-splitters`** was imported but absent from `requirements.txt`.

---

## 4. Frontend architecture

### 4.1 Layers

```
src/
├── main.tsx              React root
├── App.tsx               route (hash: '' | #workspace), palette, toaster, hotkeys
├── lib/
│   ├── types.ts          mirrors the FastAPI response shapes exactly
│   ├── api.ts            fetch + XHR client, ApiError carries the HTTP status
│   └── cn.ts             class-name joiner (no dependency)
├── store/
│   ├── app.ts            single zustand store: status, capabilities, document, messages
│   └── toasts.ts         transient notifications
├── hooks/
│   ├── useMedia.ts       media queries + reduced-motion preference
│   ├── useKeyboard.ts    declarative hotkey map
│   └── useResizable.tsx  pointer-capture splitter with persistence
└── components/
    ├── landing/  pipeline/  workspace/  chat/  hud/  ui/  brand/
```

**Why zustand.** The workspace needs one snapshot shared by five sibling panels; zustand
gives that without a provider tree and keeps actions next to the state they mutate. Mutating
actions map to server endpoints (`upload`, `ask`, `clear conversation`, `reset`) — there is no local simulation.

**Why the store mirrors the API.** `lib/types.ts` is a transcription of the FastAPI
response models. If the backend adds a field, TypeScript reports every place that needs to
handle it.

Page bookmarks and notes, plus reusable extraction-field templates, are browser-local
`localStorage` preferences. Notes are keyed by document name and the backend's `indexed_at`
version stamp, so re-uploading a document does not silently attach old page notes to its new
index; reset/replacement removes the old annotations. They are not sent to the server, are not
encrypted, and do not sync across browsers. Search and PDF page text
continue to use the loaded PDF.js text layer; there is no duplicate client-side full-text index.

### 4.2 State machine

```
booting ──► idle ──► uploading ──► processing ──► ready
   │                     │              │           │
   └──► error ◄──────────┴──────────────┘           │
                                                     ▼
                                            reset ──► idle
```

`status` drives which of three shells renders: `UploadStage`, `IngestProgress`, or the
three-pane workspace. `capabilities.mode` (`full` | `demo`) is rendered as a pill in the
status bar, a badge on every answer, a warning box under any fallback answer, and a row in
the inspector's pipeline table.

### 4.3 PDF viewer

The most delicate component. Requirements: real rendering, virtualisation, zoom, fit
modes, search, controlled page navigation.

- **Document load** — `pdfjs.getDocument({ url: '/api/document' })`, destroyed on unmount.
- **Virtualisation** — each page owns an `IntersectionObserver` with a 600 px root margin.
  Only nearby pages keep a live canvas; when a page leaves the buffered viewport its render
  task is cancelled and the canvas backing store is released, while an aspect-ratio
  placeholder preserves scroll geometry.
- **Render stability** — three guards, each fixing an observed failure:
  1. `[scrollbar-gutter:stable]` on the scroll container, so a scrollbar appearing cannot
     change the content width and trigger a cascade of re-renders.
  2. The measured container width is rounded and only updated on a ≥2 px change.
  3. A `(width × height @ dpr)` key prevents re-clearing a canvas that is already painted,
     and prevents starting a second render for geometry already in flight. Resizing a
     canvas wipes it; without this guard a reflow loop left pages permanently white.
- **Fit modes** — `fit=width` sizes against measured container width; `fit=page` uses both
  available width and height; `fit=free` uses the discrete zoom steps. The viewer observes
  both container dimensions so fit-page recalculates when the workspace is resized.
- **Search and citations** — joins normalized PDF.js text items so exact phrases can match
  across item boundaries, then maps hits back to positioned highlight boxes. The active result
  is visually distinct; Enter cycles results only when the input still matches the searched
  query, while a changed query starts a new scan. Request tokens discard stale results from
  overlapping searches. Citation page and quote props search only the cited page; visual/scanned
  text can navigate without a text highlight when no text-layer match exists.
- **Controlled page** — a `page` prop scrolls that page into view; user scrolling feeds back
  through `onPageChange` with a flag preventing loops. Keeping the quote as a prop also allows
  citation highlighting to run after the viewer mounts on mobile or after PDF.js finishes loading.

### 4.4 Landing page and focused workflows

The landing page presents DocuLens through a static evidence preview built from HTML and CSS: a
highlighted excerpt from the Northwind sample report is visually linked to its extracted value and
exact page number. The example uses text from page 2 of the five-page sample so the visual represents
a real source-to-result path in the product. It adapts to the light and dark themes without WebGL, a
canvas, or a separately loaded graphics runtime. Decorative tilt and float motion are kept off the
landing page so its design remains unchanged.

Ask opens the document workspace. Before a PDF is loaded, the upload stage shows three compact,
interactive tool previews that explain the different outcomes: Ask retrieves passages and supports
free-form cited questions; Extract returns structured candidate facts for page-level review and CSV
export; Compare reviews changes between two versions. The upload illustration has a small
perspective/drag response and feature cards enter and lift on hover; `prefers-reduced-motion` turns
those effects off. The persistent workspace header exposes Home, Ask, Extract, and Compare before
and after upload. Extract and Compare have separate upload-first routes, not disabled controls hidden
in the command palette. Those features remain available as keyboard commands as well. Compare and
Extract use dedicated hash routes (`#compare` and `#extract`); each expands into a full-page workflow
after indexing without the workspace panels underneath. The primary document stays indexed while one
comparison PDF is held separately. The light paper theme is the default; dark mode remains available
as a user preference.

### 4.5 Design system

Tokens are declared once in `src/styles/globals.css` via Tailwind v4 `@theme`:

| Group | Tokens |
|---|---|
| Paper | `paper-0 #ffffff` → `paper-3 #eceae4` |
| Ink | `ink-0 #0c1015` → `ink-4 #98a0ac` |
| Rules | `rule-1`, `rule-2` |
| Signal (actions, retrieval) | `signal-50 … signal-700`, primary `#1c4fbf` |
| Diagram (vision layer) | `diagram-50 … diagram-600`, `#0d8a84` |
| Status | amber / rose / violet soft-ink pairs |
| Elevation | `shadow-raise`, `shadow-lift`, `shadow-float` |
| Motion | `ease-out-soft`, `ease-in-out-soft` |

Typography: **Instrument Serif** for display (gives a research-publication voice),
**Inter Tight** for UI, **JetBrains Mono** for provenance and measurements (page numbers,
chunk counts, model names). Fonts are self-hosted woff2, loaded from `public/fonts/fonts.css`
— no network request, identical rendering offline, no FOUT from a third-party CDN.

A `prefers-reduced-motion` block at the bottom of `globals.css` collapses every animation
and transition to ~0 ms globally.

### 4.6 Responsive strategy

| Width | Layout |
|---|---|
| ≥ 1024 px | Three panes: PDF · assistant · inspector, with drag splitters (persisted) |
| 768–1023 px | Single pane + bottom tab bar (Document / Assistant / Inspector) |
| < 768 px | Same tab bar, full-height panels, portrait PDF, composer above the safe area |

The PDF's fit mode re-measures on resize, so pages are always readable. No horizontal
overflow at 375 px.

### 4.7 Interaction completeness

The workspace controls are wired to server actions for upload, ask, clear-conversation,
reset, citation navigation/highlighting, structured extraction and comparison. Extraction rows
are editable and export to CSV; saved field templates are local to this browser. Page bookmarks
and private notes can be added, edited, navigated, and removed in the inspector; a research
report can include inline evidence quotes and these local references. Comparison changes can
be filtered by kind or searched by text/page before opening cited pages side by side. Search, tab
switching, focus mode, fullscreen and report export remain available.
The repository's full fail-fast screenshot capture script was not rerun; a separate Playwright
smoke run verified the desktop/mobile flows against the local demo backend. See
`docs/TEST-REPORT.md` for the test-only embedding setup and provider limitations.

---

## 5. Data flow: upload → answer

```
1  user drops report.pdf
2  api.uploadPdf → XHR POST /upload-pdf  (real progress events)
3  middleware: body limit + origin/auth checks; security: sanitize → private temp → PDF/page checks
4  worker thread: ingest_pdf
     4a LlamaParse → per-page Markdown
     4b per page: get_images / get_drawings → render @2× → Gemini → caption block
     4c retain per-page text and optional [VISUAL ANALYSIS OF PAGE n] blocks separately
     4d RecursiveCharacterTextSplitter(1200, 400) per page/type → Documents with page metadata
5  RagEngine.index: FAISS + BM25 → native FAISS index + checksummed JSON, atomically replaced
6  private atomic PDF copy → data/document.pdf; atomic JSON metadata → data/document.json
7  response: {chunks, document{pages, visual_pages, pages_detail, warnings}, capabilities}
8  UI: status ready · viewer loads /api/document · suggestions built from visual_pages
9  user asks "what sits at the centre of Figure 2?"
10 POST /ask → hybrid retrieval once → top chunks receive stable [S#] IDs
11 prompt = analyst template + history(5 turns) + labelled context; ChatGroq(temp 0.1)
12 validate returned source IDs; attach claim, page, exact indexed-text quote (or visual description)
13 response: {result, citations, evidence_status, chunks, elapsed, warnings}
14 UI: inline citation + claim/evidence card; click navigates to the page and highlights text when found
15 POST /extract → per-field retrieval → verified JSON rows or labelled local text-scan candidates
16 POST /compare-pdf → bounded local text diff → page refs for both PDFs and side-by-side inspection
```

---

## 6. Trade-offs and known design limits

| Decision | Cost | Why it is acceptable |
|---|---|---|
| One indexed primary PDF per global session | Cannot isolate multiple users or compare independent workspaces | Preserves the original shared-session contract; an optional second PDF is transient comparison-only and never replaces the primary index |
| Native-text comparison (no OCR) | Image-only changes are not detected | Keeps comparison local and marks pages without text as a limitation |
| Retrieval-scoped extraction | Results may not include every occurrence in a long PDF | Each row is reviewable, editable, page-cited, and quote-validated; local scan mode explicitly warns that results may be incomplete |
| Browser-local bookmarks, notes, and extraction templates | No cross-device sync or shared-session access | Keeps personal working notes out of the single-process backend; annotations are version-bound and can be included in a local report export |
| BM25 rebuilt in memory on startup | A few hundred ms, RAM proportional to the document | One document; avoids a second persistence format |
| No streaming | User waits for the full answer | The Groq call is short; `elapsed` is shown afterwards. SSE is the top future item |
| Vision per page, not per figure | Dense pages yield long captions | Preserves upstream behaviour; per-figure cropping is listed as future work |
| React + Vite instead of static HTML | Requires `npm` to build | The workspace (PDF virtualisation, citations, resizable panes) is not maintainable as vanilla JS; the build is checked in as `frontend/dist` and served by FastAPI |
| Screenshots via headless Chromium | Heavy for CI | Visual documentation artifacts; offline regression coverage is split across the pipeline, hardening and runtime-flow tests and does not require a browser |
