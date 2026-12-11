# Test report — DocuLens

Executed on the delivered build. Everything below was actually run; where a check could not be
run, it is listed under [Not tested](#not-tested) together with the reason.

Environment: Linux container, Python 3.13, Node 22, 2 GB RAM, no API keys configured
(`LLAMA_CLOUD_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY` absent), so the app ran in its
**demo fallback** mode. Chromium was driven headless through Playwright with software
rendering (SwiftShader) for WebGL and canvas painting.

---

## 1. Backend

| # | Check | Command / endpoint | Result |
|---|---|---|---|
| B1 | All eight backend modules import | `import backend.{config,security,state,documents,rag,logging_setup,main}` | pass |
| B2 | Requirements install cleanly from scratch | `pip install -r requirements.txt` | pass (versions in §6) |
| B3 | Server starts, model loads, index restored | `python run.py` | pass — `DocuLens ready \| pipeline=demo`, `Loaded persisted index with 7 chunks` |
| B4 | Liveness | `GET /api/health` | `200 {"ok":true,"status":"ready","mode":"demo","document":true}` |
| B5 | Session snapshot | `GET /check-session` | `200`, `ready:true`, document meta, `capabilities`, `history` |
| B6 | SPA served at root | `GET /` | `200 text/html`, 1 083 bytes (index with hashed asset links) |
| B7 | Deep link (hash route refresh) | `GET /workspace` | `200` — SPA fallback, no 404 |
| B8 | Real PDF bytes for the viewer | `GET /api/document` | `200 application/pdf`, 42 738 bytes, `PDF document, version 1.7, 5 pages` |
| B9 | Document removed after reset | `POST /reset-session` → `GET /api/document` | `200` → `404` (correct: no index, no file) |
| B10 | Wrong extension rejected | `POST /upload-pdf` with `bad.txt` | `400 {"success":false,"error":"Only .pdf files are supported."}` |
| B11 | Fake PDF rejected by magic bytes | `POST /upload-pdf` with `GIF89a…` named `.pdf` | `400 "That file is not a valid PDF (missing %PDF- header)."` |
| B12 | Ask before upload | `POST /ask` | `409 "Please upload a PDF first."` |
| B13 | Missing form field | `POST /ask` with empty body | `422` validation error (FastAPI) |
| B14 | Upload real sample | `POST /upload-pdf` (sample PDF) | `200`, `chunks:7`, `pages:5`, `parser:"pymupdf-text"`, `visual_pages:[1,2,3,4,5]`, `upload_seconds:1.4` |
| B15 | Answer with no key | `POST /ask -F question="What is the revenue of Offshore Wind in 2024?"` | `200`, `mode:"demo"`, `chunks:6`, `elapsed:0.04`, one warning naming `GROQ_API_KEY`; the result quotes the real table row `438.2 / +13.4% / 34.1%` and states that no answer was generated |
| B16 | Secrets not logged | inspected `run.py` stdout during B7–B15 | no key values printed; only presence/absence warnings |
| B17 | No secrets in the bundle | `grep` of `frontend/dist` for `AIza`, `gsk_`, `llx-` | no matches |
| B18 | Safe temp handling | upload path in logs | file written to `data/tmp` inside the data dir, not `temp_<name>` in the CWD |

## 2. Pipeline assertion suite

`python tests/test_pipeline.py` — **29 passed, 0 failed** (≈15 s, no network, temp `DATA_DIR`,
`DOCULENS_DEMO_MODE=true`).

| Group | Checks | Evidence |
|---|---|---|
| Imports & config | modules, capability detection, demo mode | `mode=demo`, vision/LLM reported as unconfigured |
| Upload security | extension, magic bytes, empty file, oversize, sanitised filename | traversal names reduced to a safe basename |
| Ingestion | text extraction, `--- PAGE n ---` markers, page attribution | 5 pages, page markers present |
| Visual detection | image + drawing detection per page | `get_images` 0, `get_drawings` 5/9/20/21/6 → all 5 pages flagged visual |
| Chunking | `RecursiveCharacterTextSplitter(1200, 400)` | 7 chunks, max chunk 1 178 chars, overlap honoured |
| Indexing | FAISS + BM25 built from the same docs | 7 vectors, 7 BM25 docs |
| Hybrid retrieval | ensemble weights 0.5/0.5, `k=6` | table query returns the revenue table (`438.2`); diagram query returns "Fleet Reliability" |
| Answer path | demo fallback is grounded, not invented | quoted passages only + explicit "No answer was generated" notice |
| Persistence | FAISS save → reload → query | "reload from disk — loaded"; "retrieval works after reload" |
| Session | capabilities + bounded history | `mode=demo`, `history maxlen=24` |

## 3. Frontend build

| # | Check | Result |
|---|---|---|
| F1 | `npx tsc -b --noEmit` | clean (0 errors) |
| F2 | `npx vite build` | pass, 16–20 s; largest chunk `three` 1 120 kB (312 kB gzip), PDF.js split separately |
| F3 | Production assets referenced with hashed names and served by FastAPI | pass — root HTML links `/assets/index-*.js` + `/assets/index-*.css`; all requests `200` |
| F4 | Fonts self-hosted | 4 woff2 files under `public/fonts`, served locally, no Google Fonts request at runtime |
| F5 | Dev proxy config present for split dev servers | `vite.config.ts` proxies `/upload-pdf`, `/ask`, `/check-session`, `/reset-session`, `/api` to `127.0.0.1:8000` |

## 4. Browser integration (Playwright)

Captured by `tests/screenshots.py` (7 groups, one browser process each). Final run:
**0 console errors, 0 page errors** across all 25 screenshots
(`docs/screenshots/browser-report.json`).

| # | Interaction | Result |
|---|---|---|
| P1 | Landing loads, 3D hero renders, no WebGL-context warnings | pass (`01`, `02`) |
| P2 | Pipeline diagram stage selection | pass (`03`) |
| P3 | Command palette ⌘K open/close | pass (`04`) |
| P4 | Drag-and-drop / browse upload, validation, live progress | pass (`07`, `08`) — real XHR progress, no invented percentage |
| P5 | Processing → indexed transition, toasts | pass (`08`, `09`) |
| P6 | Ask a question, pending state, resolved answer, page chips | pass (`10`, `11`) |
| P7 | Inspector tabs (Document / Context / Pipeline) | pass (`12`, `13`) |
| P8 | In-document search with highlighted hits | pass (`14`) |
| P9 | Focus reading mode toggle (`F`) | pass (`15`) |
| P10 | Export transcript dialog (Markdown generated in-browser) | pass (`16`) |
| P11 | Reset confirmation + cancel (keeps session) | pass (`17`) |
| P12 | PDF.js canvas actually paints the uploaded file | pass — measured ink coverage on the rendered canvas; page 1 of the sample (title block + abstract) is visible in `11`, `24` |
| P13 | Mobile tabs: Document / Assistant / Inspector | pass (`23`, `24`, `25`) |
| P14 | No horizontal overflow or overlapping chrome at 375 px | pass after fixes recorded in `docs/CHANGES.md` — header collapses to logo + palette, toolbar drops the fit toggle, canvas is width-bound |
| P15 | Reduced-motion path | pass — `prefers-reduced-motion` short-circuits the 3D hero and Framer Motion transitions |
| P16 | Session survives a reload (document already indexed) | pass — `ensure_document()` sees `ready:true` and never re-uploads |

Responsive coverage: **1440 × 900**, **1366 × 768**, **768 × 1024**, **375 × 812** — all captured,
no clipping, no overflow.

## 5. Not tested

| Item | Why |
|---|---|
| LlamaParse extraction | no `LLAMA_CLOUD_API_KEY`; the PyMuPDF text path was exercised instead (the fallback is what produced the fixture) |
| Gemini 2.5 Flash visual captions | no `GEMINI_API_KEY`; visual **detection** was verified, visual **description** was not |
| Groq `openai/gpt-oss-20b` answer generation | no `GROQ_API_KEY`; the grounded demo-answer path was verified instead. The prompt, temperature (0.1) and history wiring are unchanged and unit-checked |
| Any claim about answer *quality* from the LLM | cannot be assessed without credentials |
| Windows execution | commands are documented for PowerShell and are cross-platform Python/npm, but were run on Linux only |
| Multi-user / concurrent uploads | out of scope by design — the app is single-session; not claimed anywhere |
| Large PDFs (100+ pages), OCR-only scans | sample is 5 pages; the virtualised viewer and the configurable page cap (`MAX_PDF_PAGES`, default 120) are implemented but not stress-tested |
| Lighthouse / bundle metrics | not run; no performance scores are claimed |

## 6. Versions used

fastapi 0.166.0 · uvicorn 0.56.0 · google-genai 3.9.0 · llama-parse 0.6.94 · pymupdf 2.2 ·
faiss-cpu 1.16.1 · sentence-transformers 6.3.0 · langchain 1.5.3 · langchain-community 0.4.2 ·
langchain-groq 1.2.1 · langchain-huggingface 1.3.0 · langchain-text-splitters 1.2.0 · torch
2.15.0+cpu · React 19.1 · Vite 7.1 · Tailwind CSS 4 · three / @react-three/fiber / drei ·
framer-motion · pdfjs-dist 5 · Playwright (Chromium headless).
