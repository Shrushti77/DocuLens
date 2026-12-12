# Changes — InsightLense → DocuLens

What was replaced, what was preserved, and why. Every file listed here exists in the delivery.
The upstream project's AI pipeline is **kept**, not rewritten; the frontend, the backend
structure and the engineering quality are new.

---

## 1. Preserved pipeline with targeted additions

| Area | Preserved behaviour / addition |
|---|---|
| Text extraction | LlamaParse Markdown when configured; PyMuPDF (`page.get_text`) fallback only in demo mode |
| Page rendering | PyMuPDF page raster for the vision step |
| Visual detection | `page.get_images()` + `page.get_drawings()` heuristics per page |
| Visual interpretation | Gemini 2.5 Flash with the original caption prompt, results injected as `[VISUAL ANALYSIS OF PAGE n]` |
| Page attribution | Page text + optional visual analysis retain `--- PAGE n ---` markers and page/type metadata |
| Chunking | `RecursiveCharacterTextSplitter(chunk_size=1200, chunk_overlap=400)`, now applied per page/type so citations cannot drift across page boundaries |
| Embeddings | `sentence-transformers/all-MiniLM-L6-v2` |
| Vector store | FAISS vectors under `data/vectorstore`; persisted using a native index plus JSON/checksum manifest (not LangChain pickle files) |
| Keyword store | BM25 over the same chunk set |
| Hybrid retrieval | `EnsembleRetriever(weights=[0.5, 0.5])`, `k=6` |
| Answer model | `ChatGroq(model="openai/gpt-oss-20b", temperature=0.1)` |
| Prompt | the "expert Business and Financial Analyst" system prompt and its rules |
| Context | last 5 conversational turns appended to the prompt |

Other deliberate changes include strict provider-key validation, private/atomic storage,
bounded HTTP request bodies, optional remote Basic auth and per-process conversation clearing.
Credential-gated fallbacks are enabled only when `DOCULENS_DEMO_MODE=true`. See
`docs/ARCHITECTURE.md` §2–3 and the README for the detailed security and data-retention model.

## 2. Bug fixes in the preserved pipeline

1. **Prompt-template injection.** History was interpolated into the `PromptTemplate` string, so a
   question containing `{`/`}` raised a template parse error. History is now passed as
   `partial_variables`; user text can never be parsed as template syntax.
2. **Missing dependency.** `langchain-text-splitters` was imported but absent from
   `requirements.txt`; it is now declared as a direct runtime dependency. `requirements.lock`
   and `requirements-dev.lock` hash-pin the resolved runtime and optional development graphs.

## 3. Backend: from script to modules

| Before | After | Why |
|---|---|---|
| one `app.py` with module-level globals | `backend/{config,request_limits,security,state,documents,rag,comparison,logging_setup,main}.py` | testability, single responsibility |
| `temp_{filename}` written into the CWD | `data/tmp/` + private uniquely named upload files, filename sanitisation, validation and `finally` cleanup | no stray files in the repo, no path traversal |
| no size/page limits | Pre-parser HTTP caps (`MAX_UPLOAD_MB` + multipart allowance, 64 KiB `/ask`), file/page limits, extension and `%PDF-` checks | bound request resource use before provider calls |
| unsafe pickle-based FAISS persistence | Native FAISS index + JSON docstore + SHA-256 manifest; atomic directory replacement | prevent arbitrary object deserialization; old indexes require re-upload |
| permissive persisted files | owner-only data dirs/files on POSIX, symlink checks, atomic writes | reduce exposure and avoid partial writes; storage is not encrypted |
| no remote access guard | loopback default; non-loopback bind requires a 32-character token and HTTP Basic auth; proxy/HTTPS guidance | prevent accidental unauthenticated network exposure |
| unbounded HTTP parsing | single-upload body spool, upload `/ask` caps, mutation-origin checks | limit memory/disk/CSRF risk before route handling |
| unvalidated env | `config.Settings` with typed parsing and capability detection | one place decides demo vs full mode |
| `print()` everywhere | `logging_setup.py` with a filter for configured credentials and recognized key patterns | security requirement |
| state implicit | `state.py` with a task-aware async operation lock, thread-safe progress, bounded histories, 1-hour idle cleanup, private metadata persistence | correctness under concurrent requests |
| endpoints only | same endpoints plus `/api/health`, `/api/document`, `/clear-conversation`, and `/check-session` with document + capabilities + bounded history | live UI data and explicit conversation/document lifecycle |
| CORS `*` | finite development-origin defaults, with `CORS_ORIGINS` for explicit origins; production build is same-origin | no blanket wildcard |
| no SPA serving | FastAPI serves `frontend/dist` and falls back to `index.html` | one command runs the finished app |

Original API surface preserved: `POST /upload-pdf`, `POST /ask`, `POST /reset-session`,
`GET /check-session`; additions include `POST /clear-conversation`, `POST /extract`,
`POST /compare-pdf`, `GET /api/health`, `GET /api/document` and
`GET /api/comparison-document`. Mutations have request-body and browser-origin checks; optional
Basic auth protects all non-OPTIONS routes when configured.

## 4. Frontend: replaced entirely

The original UI was a single chatbot page. The new app is a React 19 + TypeScript + Vite
application with Tailwind v4 tokens, and it is light by default.

New: hash-routed landing, workspace, compare, and extract experiences; a light-by-default
editorial system (warm paper, ink, signal-blue/teal, Instrument Serif + Inter Tight + JetBrains
Mono, self-hosted); a static page-linked evidence preview showing a real excerpt from the sample
report; and a numbered workflow index. The landing preview keeps its static composition. On the workspace
upload stage, a layered PDF illustration responds to drag/hover, and three interactive tool previews
show the different Ask, Extract, and Compare outcomes with reduced-motion support. The workspace
keeps Home, Ask, Extract, and Compare visible before and after upload; Compare and Extract use
separate, focused full-page routes with their own upload-first states. The PDF.js workspace retains
fit-width/fit-page, zoom, page jump, search
with highlights, virtualised pages, and offscreen canvas release; a resizable three-pane layout
with focus mode; a Markdown assistant with inline source IDs, claim/evidence cards, source-page
navigation and quote highlighting; a reviewable structured-extraction table with CSV export and
browser-local reusable field templates; page bookmarks and private notes scoped to the indexed
PDF version; pairwise comparison with page-linked side-by-side viewers, type/text filters, and
repeatable comparisons against the same primary index; and a Markdown research report with
claim-level quotes and browser-local notes. Search tracks the active result and starts a fresh scan
when the query changes. The development proxy covers the current extraction and comparison
endpoints.

Every visible control performs a server action or an explicitly local browser action. There are
no fake percentages, invented citations or simulated document collections; the demo-fallback
answer is labelled in the transcript, status bar and inspector.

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
backend/*.py               9 modules, including comparison and request limits/auth middleware (see §3)
frontend/                  full React app (components, store, hooks, lib, styles, public/fonts)
frontend/vite.config.ts    dev proxy + PDF and Markdown chunks
samples/                   generator + fictional 5-page PDF
tests/test_pipeline.py     32-check offline pipeline assertion suite with deterministic embeddings
tests/test_features.py     citation, extraction, PDF comparison, and feature API regressions
tests/test_hardening.py    HTTP, auth, filesystem, provider and safe-index regression suite
tests/test_runtime_flows.py async route/state serialization and conversation reset coverage
tests/screenshots.py       fail-fast Playwright capture + console/page-error audit (8 groups)
docs/ARCHITECTURE.md       technical rationale, locks, security, data flow, trade-offs
docs/CHANGES.md            this file
docs/TEST-REPORT.md        executed results + what was not tested
docs/screenshots/*.png     36 captures at 1440 / 1366 / 768 / 375
.env.example               every variable, commented, no values
.gitignore                 .env, data/, node_modules, dist, caches
requirements.txt           direct runtime constraints incl. langchain-text-splitters
requirements.lock          hash-locked runtime dependency graph
requirements-dev.txt       optional test/browser/lock-generation constraints
requirements-dev.lock      hash-locked development dependency graph
```

## 7. Files removed

- the original frontend (single-page chat UI and its inline styles),
- the Chrome-extension manifest, background/content scripts and icons — this is a web
  application, not an extension,
- `temp_*` scratch-file handling, unused imports, the hard-coded absolute paths, and the
  embedded author branding.

## 8. Known gaps and verification boundaries

There are no streaming answers; one indexed primary PDF and one conversation are shared by the
process, with no per-user identity/session isolation. The optional comparison PDF is transient
comparison-only and never replaces the primary index. BM25 is rebuilt in memory; OCR is not run
on scanned pages; vision runs once per page. Bookmarks, notes and extraction templates are
browser-local and do not sync across browsers. Collections, shared activity history and entity
knowledge graphs would require backend multi-document/user support and structured entity
extraction; they are not represented as frontend-only simulations. Built-in Basic auth is
process-wide, not multi-user isolation. The provider-backed LlamaParse/Gemini/Groq paths were not exercised. A fresh Playwright desktop
and mobile smoke run did verify the UI against FastAPI with deterministic test embeddings; see
`docs/TEST-REPORT.md` for the exact setup, screenshots, and limits.
