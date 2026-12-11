# Changes — InsightLense → DocuLens

What was replaced, what was preserved, and why. Every file listed here exists in the delivery.
The upstream project's AI pipeline is **kept**, not rewritten; the frontend, the backend
structure and the engineering quality are new.

---

## 1. Preserved from the original (unchanged behaviour)

| Area | Kept exactly |
|---|---|
| Text extraction | LlamaParse Markdown when `LLAMA_CLOUD_API_KEY` is set, PyMuPDF (`page.get_text`) otherwise |
| Page rendering | PyMuPDF page raster for the vision step |
| Visual detection | `page.get_images()` + `page.get_drawings()` heuristics per page |
| Visual interpretation | Gemini 2.5 Flash with the original caption prompt, results injected as `[VISUAL ANALYSIS OF PAGE n]` |
| Combined text | Page text + visual analysis, separated by `--- PAGE n ---` markers |
| Chunking | `RecursiveCharacterTextSplitter(chunk_size=1200, chunk_overlap=400)` |
| Embeddings | `sentence-transformers/all-MiniLM-L6-v2` |
| Vector store | FAISS (persisted under `data/vectorstore`) |
| Keyword store | BM25 over the same chunk set |
| Hybrid retrieval | `EnsembleRetriever(weights=[0.5, 0.5])`, `k=6` |
| Answer model | `ChatGroq(model="openai/gpt-oss-20b", temperature=0.1)` |
| Prompt | the "expert Business and Financial Analyst" system prompt and its rules |
| Context | last 5 conversational turns appended to the prompt |

Deviations are limited to the three credential-gated fallbacks (PyMuPDF text, skipped vision,
extractive answer) and two bug fixes — documented in `docs/ARCHITECTURE.md` §3 and repeated in
the README so nothing is implicit.

## 2. Bug fixes in the preserved pipeline

1. **Prompt-template injection.** History was interpolated into the `PromptTemplate` string, so a
   question containing `{`/`}` raised a template parse error. History is now passed as
   `partial_variables`; user text can never be parsed as template syntax.
2. **Missing dependency.** `langchain-text-splitters` was imported but absent from
   `requirements.txt`. Added (pinned in `requirements.txt`).

## 3. Backend: from script to modules

| Before | After | Why |
|---|---|---|
| one `app.py` with module-level globals | `backend/{config,security,state,documents,rag,logging_setup,main}.py` | testability, single responsibility |
| `temp_{filename}` written into the CWD | `data/tmp/` + `security.safe_temp_pdf()` with sanitised names and cleanup | no stray files in the repo, no path traversal |
| no size/page limits | `MAX_UPLOAD_MB` (50), `MAX_PDF_PAGES` (120), extension **and** `%PDF-` magic-byte checks | reject junk before it costs an API call |
| unvalidated env | `config.Settings` with typed parsing and capability detection | one place decides demo vs full mode |
| `print()` everywhere | `logging_setup.py` with a redaction filter, no key material in logs | security requirement |
| state implicit | `state.py` with an explicit `RLock`, progress stages, 1-hour idle reset, document metadata persistence | correctness under concurrent requests |
| endpoints only | same endpoints **plus** `/api/health`, `/api/document` (streams the stored PDF to the viewer), `/check-session` returning document + capabilities + history | the UI needs real data, not guesses |
| CORS `*` | `CORS_ORIGINS` env, empty by default in production single-origin serving | no blanket wildcard |
| no SPA serving | FastAPI serves `frontend/dist` and falls back to `index.html` | one command runs the finished app |

API surface preserved: `POST /upload-pdf`, `POST /ask`, `POST /reset-session`, `GET /check-session`.

## 4. Frontend: replaced entirely

The original UI was a single chatbot page. The new app is a React 19 + TypeScript + Vite
application with Tailwind v4 tokens, and it is light by default.

New: hash-routed landing page → workspace; an editorial "instrument" design system (paper/ink/
signal-blue/teal, Instrument Serif + Inter Tight + JetBrains Mono, self-hosted); a Three.js +
R3F/Drei hero scene (`DocumentCore`) whose laser, aperture and node lattice visualise
document → parse → retrieve → answer, with reduced-motion and no-WebGL fallbacks; an interactive
six-stage pipeline diagram; a PDF.js workspace with fit-width/fit-page, zoom, page jump, search
with highlights, virtualised pages and a hard repaint watchdog; a resizable three-pane layout with
focus mode; a Markdown assistant with grounding chips; command palette, toasts, tooltips,
skeletons, export dialog and reset confirmation.

Everything visible is wired to the API. There are no fake percentages, no invented citations, no
analytics widgets, and the demo-fallback answer is labelled as such in the transcript, in the
status bar and in the inspector.

## 5. Rebranding

- Name, wordmark, favicon, page title, metadata, doc titles, log namespace (`doculens.*`), env
  prefix (`DOCULENS_DEMO_MODE`), data paths, README and docs are all DocuLens.
- The upstream author's username, avatar, profile and repository URLs are gone from the app and
  the documentation. What remains is the factual attribution paragraph in README §18 plus the
  third-party licence list — required, and it does not claim original authorship of the pipeline.
- The sample document is a fictional report generated by `samples/make_sample_pdf.py`.

## 6. Files added (high level)

```
run.py                     one-command launcher (Python, cross-platform)
backend/*.py               7 modules (see §3)
frontend/                  full React app (components, store, hooks, lib, styles, public/fonts)
frontend/vite.config.ts    dev proxy + manual chunks (three / pdf / react)
samples/                   generator + fictional 5-page PDF
tests/test_pipeline.py     29-check offline assertion suite
tests/screenshots.py       Playwright capture + console-error audit (7 groups)
docs/ARCHITECTURE.md       technical rationale, locks, security, data flow, trade-offs
docs/CHANGES.md            this file
docs/TEST-REPORT.md        executed results + what was not tested
docs/screenshots/*.png     25 captures at 1440 / 1366 / 768 / 375
.env.example               every variable, commented, no values
.gitignore                 .env, data/, node_modules, dist, caches
requirements.txt           pinned runtime stack incl. langchain-text-splitters
requirements-dev.txt       pytest, playwright
```

## 7. Files removed

- the original frontend (single-page chat UI and its inline styles),
- the Chrome-extension manifest, background/content scripts and icons — this is a web
  application, not an extension,
- `temp_*` scratch-file handling, unused imports, the hard-coded absolute paths, and the
  embedded author branding.

## 8. Known gaps (unchanged from the report)

No streaming answers, one document and one conversation per process, BM25 rebuilt in memory,
one vision call per page, no auth, heuristic page attribution. All are listed in README §15 with
the planned work in §16.
