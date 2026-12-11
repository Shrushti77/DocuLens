# DocuLens — Technical Architecture

This document explains *how* DocuLens is built and *why* each decision was made. It is
written for a reviewer reading the repository, not for end users (see `README.md` for that).

---

## 1. System overview

DocuLens is a single-process application: one FastAPI server owns the document pipeline
and also serves the compiled React frontend. There is no separate API host, no database and
no queue — deliberately, because the product is a single-document research workspace.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Browser                                                                      │
│                                                                              │
│  LandingPage (React)                     Workspace (React)                    │
│  ├─ HeroScene → DocumentCore (R3F)       ├─ StatusBar        (HUD)            │
│  ├─ PipelineDiagram (scroll-driven)      ├─ PdfViewer        (pdf.js)         │
│  └─ CommandPalette / Toaster             ├─ ChatPanel        (react-markdown) │
│                                          └─ SourcesPanel     (provenance)    │
│                                                                              │
│  zustand store ── api.ts (fetch + XHR) ── toasts ── hotkeys ── resizable      │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │  HTTP, same origin
┌───────────────────────────────▼──────────────────────────────────────────────┐
│ FastAPI (backend/)                                                           │
│                                                                              │
│  main.py      routes · worker threads · SPA fallback · static mount          │
│  security.py  filename · magic bytes · page limit · safe temp file           │
│  documents.py LlamaParse → PyMuPDF → Gemini → splitter                       │
│  rag.py       FAISS + BM25 ensemble · prompt · ChatGroq · demo fallback      │
│  state.py     single session: document meta, progress, history, persistence   │
│  config.py    env, portable paths, capability detection                       │
└──────────┬─────────────────┬──────────────────┬──────────────────────────────┘
           │                 │                  │
      Llama Cloud        Gemini API          Groq API
      (Markdown)         (vision)            (answers)

Local disk (data/):  vectorstore/  document.pdf  document.json
```

---

## 2. Backend design

### 2.1 Module boundaries

The original project was a single 342-line `main.py` with module-level globals. It worked,
but it mixed five responsibilities. DocuLens splits them without changing behaviour:

| Module | Responsibility | Why it is separate |
|---|---|---|
| `config.py` | Parse `.env`, resolve paths from `PROJECT_ROOT`, expose `has_*` capability flags | The only place that reads the environment. Paths are `Path` objects resolved from `__file__`, so the app behaves identically from any working directory (a real bug in the original, which wrote `temp_<name>.pdf` to the cwd). |
| `security.py` | Sanitising, streaming upload to a UUID temp file, size ceiling, PDF validation | Upload handling is the attack surface; it deserves isolated, testable functions. |
| `documents.py` | Ingestion. Vision prompt lives here as a module constant. | The pipeline is the intellectual core; keeping it in one readable file makes the preserved behaviour auditable. |
| `rag.py` | `RagEngine`: index, retrieve, answer, demo fallback, embeddings loader | Retrieval is stateful but independent of HTTP. |
| `state.py` | `AppState`: the single session, locks, progress, persistence | Makes the "one document per process" contract explicit instead of implicit globals. |
| `logging_setup.py` | Root logging + `SecretRedactingFilter` | Guarantees a key cannot leak through a log line. |
| `main.py` | Routes only | Thin controller. |

### 2.2 Concurrency model

Uvicorn serves async. The ingestion pipeline is blocking (Llama Cloud HTTP, Gemini HTTP,
`time.sleep`), so it runs in a worker thread:

```
POST /upload-pdf
  ├─ app_state.lock.acquire(blocking=False)   → 409 if another ingest is running
  ├─ await read to temp + validate            (async-safe, chunked)
  ├─ thread: ingest_pdf(...)                  → writes progress via progress_lock
  │     └─ await asyncio.sleep(0.25) loop     → event loop stays free
  ├─ RagEngine.index(...)                     (CPU/IO, ~ms)
  └─ finally: unlink temp, release lock
```

`/ask` also runs in an executor (`loop.run_in_executor`) because the Groq call is
blocking.

**Two locks, not one.** The upload handler holds `state.lock` for the whole request; the
ingestion thread writes progress. If progress used the same lock, the ingest would
deadlock against its own handler. This was found during testing and fixed with a dedicated
`progress_lock`.

### 2.3 Persistence and session lifetime

| Artefact | Path | Lifetime |
|---|---|---|
| FAISS index | `data/vectorstore/` | Until reset or 1 h idle |
| Uploaded PDF | `data/document.pdf` | Same |
| Document metadata | `data/document.json` | Same |
| Temp upload | system temp, UUID name | Deleted in `finally` |

Persisting the PDF is what makes the viewer honest: after a page reload or a server
restart, `/api/document` still returns the real file and PDF.js re-renders it. On startup
`RagEngine.load_from_disk()` restores the index and `AppState.restore_document_meta()`
restores the metadata; the UI then offers "Resume".

A daemon thread checks every 60 s and clears everything after `SESSION_TIMEOUT_SECONDS`
(1 h), preserving the original behaviour.

### 2.4 Security posture

| Concern | Mitigation |
|---|---|
| Filename traversal | `Path(name).name`, strip `\/:*?"<>|` and control chars, cap at 120 chars |
| Oversized upload | Streamed with a running byte count; aborted at `MAX_UPLOAD_MB` with HTTP 413 |
| Non-PDF content | Magic-byte check (`%PDF-`) **then** PyMuPDF open + first-page read |
| Encrypted / corrupt PDF | `doc.is_encrypted` check, exception mapped to a 400 with a readable message |
| Runaway page count | `MAX_PDF_PAGES` (default 120) → 413 |
| Temp-file leakage | UUID names in the OS temp dir; `unlink` in `finally` on every path |
| Secret leakage | `.env` git-ignored; `SecretRedactingFilter` masks `gsk_`, `AIza`, `llx-` and `api_key=` patterns; keys never sent to the client |
| CORS | Dev origins only, `allow_credentials=False`; production is same-origin |
| Path traversal via SPA fallback | `candidate.resolve()` must have `dist` as a parent |
| Concurrent ingest corruption | Non-blocking lock → 409 |

### 2.5 Error contract

The original returned HTTP 200 with `{"success": false}` for every failure. DocuLens
returns the correct status **and** keeps the original JSON shape:

| Situation | Status | Body |
|---|---|---|
| Wrong file type | 400 | `{"success": false, "error": "..."}` |
| Too large / too many pages | 413 | same |
| Ingest already running | 409 | same |
| Undecodable PDF | 400 | same |
| No document for `/ask` | 409 | `{"success": false, "result": "..."}` |
| Pipeline exception | 500 | `{"success": false, "error": "..."}` |

Existing clients that only read `success` continue to work.

---

## 3. Pipeline preservation

The AI architecture is unchanged. `backend/documents.py` keeps the Gemini prompt as a
verbatim string constant; `backend/rag.py` keeps the prompt template, the 5-turn history
window, the brace sanitisation, chunk sizes, embedding model, retrieval weights, k and
temperature.

Three documented deviations make the project runnable without all three accounts, and each
is reported to the client in `document.warnings` and in the UI:

1. **No `LLAMA_CLOUD_API_KEY`** → PyMuPDF text extraction instead of LlamaParse Markdown.
2. **No `GEMINI_API_KEY`** → visual analysis skipped.
3. **No `GROQ_API_KEY`** → `_extractive_answer()` returns the highest-scoring retrieved
   sentences with a bold "offline demo mode" heading and an explicit note. `mode: "demo"`
   flows through every layer so no component can present it as model output.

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
│   ├── useMedia.ts       media queries + useWebGLSupport
│   ├── useKeyboard.ts    declarative hotkey map
│   └── useResizable.tsx  pointer-capture splitter with persistence
└── components/
    ├── landing/  pipeline/  three/  workspace/  chat/  hud/  ui/  brand/
```

**Why zustand.** The workspace needs one snapshot shared by five sibling panels; zustand
gives that without a provider tree and keeps actions next to the state they mutate. Every
action maps 1:1 to an endpoint (`upload`, `ask`, `reset`) — there is no local simulation.

**Why the store mirrors the API.** `lib/types.ts` is a transcription of the FastAPI
response models. If the backend adds a field, TypeScript reports every place that needs to
handle it.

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
  Only nearby pages mount a canvas; each keeps its `RenderTask` so it can be cancelled.
- **Render stability** — three guards, each fixing an observed failure:
  1. `[scrollbar-gutter:stable]` on the scroll container, so a scrollbar appearing cannot
     change the content width and trigger a cascade of re-renders.
  2. The measured container width is rounded and only updated on a ≥2 px change.
  3. A `(width × height @ dpr)` key prevents re-clearing a canvas that is already painted,
     and prevents starting a second render for geometry already in flight. Resizing a
     canvas wipes it; without this guard a reflow loop left pages permanently white.
- **Fit modes** — `fit=width|page` computes the effective scale from the container width;
  `fit=free` uses the zoom steps.
- **Search** — walks `getTextContent()` per page, converts each matching item's transform
  into percentage-positioned highlight boxes (so they stay aligned at any zoom), caps at
  400 matches, and jumps to the first hit.
- **Controlled page** — a `page` prop (set by clicking a citation chip) scrolls that page
  into view; user scrolling feeds back through `onPageChange` with a flag preventing loops.

### 4.4 3D scene

`DocumentCore.tsx` is a single R3F `<Canvas>` composed of primitives, not a loaded model:

| Group | Geometry | Role |
|---|---|---|
| Sheets ×3 | `planeGeometry` + unlit `meshBasicMaterial` + `edgesGeometry` + generated line segments | The document. Unlit so paper stays paper-white regardless of the light rig. |
| Scan band | two planes, `y = 1.36 − t·2.72` | The page-render/vision pass sweeping the page. |
| Aperture | torus ×2, 6 iris planes, a glass disc, 24 focus ticks via drei `Line` | The lens. Reads the page. |
| Chunk nodes ×5 | spheres + dashed `Line` filaments | Chunks and their retrieval paths; hover updates a live annotation card. |
| Particles | 140 `points` | Tokenised text in embedding space. |

Performance and accessibility:

- `dpr` capped at 1.8 (1.1 in reduced motion).
- `flat` (no ACES tone mapping) keeps whites crisp.
- The canvas unmounts when scrolled out of view (`IntersectionObserver` in `HeroScene`).
- Lazy-loaded in its own chunk (`DocumentCore-*.js`, 7 kB) so it never blocks first paint.
- Pointer reactivity uses `THREE.MathUtils.damp`, not direct assignment.
- `useReducedMotion` disables drift, rotation and iris spin.
- `useWebGLSupport` probes a canvas once; without WebGL an SVG poster renders and the
  annotation chip says "Static preview — WebGL off".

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

Every visible control performs a real action — verified by the screenshot pass, which
exercises search, tab switching, focus mode, fullscreen, export and reset confirm, and by
the command palette whose entries are wired to the same handlers.

---

## 5. Data flow: upload → answer

```
1  user drops report.pdf
2  api.uploadPdf → XHR POST /upload-pdf  (real progress events)
3  security: sanitize → stream to temp → magic bytes → PyMuPDF open → page limit
4  worker thread: ingest_pdf
     4a LlamaParse → per-page Markdown
     4b per page: get_images / get_drawings → render @2× → Gemini → caption block
     4c concatenate "--- PAGE n ---" + text + [VISUAL ANALYSIS OF PAGE n]
     4d RecursiveCharacterTextSplitter(1200, 400) → Documents
5  RagEngine.index: FAISS.from_documents → save_local → BM25Retriever(k=6)
6  copy PDF → data/document.pdf, write data/document.json
7  response: {chunks, document{pages, visual_pages, pages_detail, warnings}, capabilities}
8  UI: status ready · viewer loads /api/document · suggestions built from visual_pages
9  user asks "what sits at the centre of Figure 2?"
10 POST /ask → EnsembleRetriever([FAISS, BM25], [0.5, 0.5]) → top 6 documents
11 prompt = analyst template + history(5 turns) + context; ChatGroq(temp 0.1)
12 response: {result, mode, model, chunks[{page, visual, text}], elapsed, warnings}
13 UI: markdown answer + page chips; clicking page 4 scrolls the PDF
```

---

## 6. Trade-offs and known design limits

| Decision | Cost | Why it is acceptable |
|---|---|---|
| Single global session | Cannot serve two users | Matches the original contract; stated in the UI and README |
| BM25 rebuilt in memory on startup | A few hundred ms, RAM proportional to the document | One document; avoids a second persistence format |
| No streaming | User waits for the full answer | The Groq call is short; `elapsed` is shown afterwards. SSE is the top future item |
| Vision per page, not per figure | Dense pages yield long captions | Preserves upstream behaviour; per-figure cropping is listed as future work |
| React + Vite instead of static HTML | Requires `npm` to build | The workspace (3D, PDF virtualisation, resizable panes) is not maintainable as vanilla JS; the build is checked in as `frontend/dist` and served by FastAPI |
| Screenshots via headless Chromium | Heavy for CI | Documentation artefacts only; `tests/test_pipeline.py` is the real regression suite and needs no browser |
