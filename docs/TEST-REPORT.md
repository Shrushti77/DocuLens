# Test report — DocuLens redesign and feature verification

Verification of the current worktree on 2026-12-11. No provider credentials or paid API calls
were used. Browser smoke tests used the bundled sample PDF, the real FastAPI routes, and a
**temporary test-only deterministic embedding implementation**; production source and embedding
configuration were not changed for that test.

**Environment:** Linux sandbox, Python 3.11.2, Node.js 22.22.3, npm 10.9.8. Headless browser:
Playwright 1.66.0 + Chromium 158.0.1, installed outside the repository under `/tmp`.

---

## 1. Backend verification

| Check | Command | Result |
|---|---|---|
| Feature, runtime-flow, and hardening regressions | `.venv/bin/python -m pytest -q tests/test_features.py tests/test_runtime_flows.py tests/test_hardening.py` | **35 passed**, 1 LangChain Community deprecation warning |
| Offline pipeline assertions | `.venv/bin/python tests/test_pipeline.py` | **32 passed, 0 failed** |
| Patch whitespace | `git diff --check` | pass |

The feature tests cover source-ID validation and page-exact quotation evidence, statement-level
marking of uncited answer text, visual-source labelling, extraction quote validation,
page-attributed PDF text comparison, scanned/blank-page limitations, the comparison upload-body
cap, citation serialization on `/ask`, and API checks that comparison leaves the primary PDF
unchanged. Hardening tests cover request limits, auth/origin checks, filesystem safety, persistence
and configuration; runtime-flow tests cover operation serialization and conversation state.

The offline pipeline processes the five-page sample, checks hybrid FAISS/BM25 retrieval and
explicit demo-answer labelling, and saves/reloads the native FAISS + JSON/checksum persistence
format. Embeddings are deterministic test fixtures.

## 2. Frontend verification

| Check | Command (run from `frontend/`) | Result |
|---|---|---|
| TypeScript | `npm run typecheck` | pass |
| Production bundle | `npm run build` | pass; Vite transformed **2,363 modules** and emitted the PDF worker, PDF.js, and Markdown chunks |
| npm advisory scan | `npm audit` | **0 vulnerabilities** |
| Renderer package | `npm ls pdfjs-dist --depth=0` | `pdfjs-dist@6.5.438` |

The generated `frontend/dist` directory is ignored by Git. The current preview serves that build
from FastAPI on port 8000; its loopback API remains behind the temporary preview proxy.

## 3. Desktop and mobile browser verification

Playwright exercised the live React UI with the FastAPI endpoints at **1440×960 desktop** and
**390×844 mobile**. The sample document was uploaded and rendered from its real PDF bytes by
PDF.js 6.5.438. The local server used `DOCULENS_DEMO_MODE=1`; provider keys were unset. For this
smoke run only, a temporary out-of-tree server shim supplied deterministic test embeddings so
that upload, retrieval, and persistence could run without downloading the production model. The
backend routes and their validation/comparison/extraction logic were real; LLM, LlamaParse,
Gemini vision, and MiniLM quality were not being simulated or evaluated. The UI correctly marked
answers as offline/demo output.

Verified interactions:

- The light paper theme is the default; dark mode remains available and the selected preference
  persists in browser storage.
- The landing page renders a real Northwind source excerpt linked to its extracted figure and
  page number using HTML/CSS; the preview stays static and needs no WebGL runtime.
- The first workspace view shows a layered PDF upload illustration and three interactive previews
  for Ask, Extract, and Compare. The Ask card opens a PDF chooser; Extract and Compare cards route
  to their focused upload stages. The animation respects `prefers-reduced-motion`.
- The workspace header keeps Home, Ask, Extract, and Compare visible before and after upload. With
  no PDF loaded, Extract and Compare remain active and open their upload-first routes; their command
  palette actions are active too. The Ask smoke question retrieved the sample's €31.4/MWh passage on
  page 2 and showed the missing-`GROQ_API_KEY` warning instead of claiming a generated answer.
- Compare and Extract open dedicated `#compare` and `#extract` pages. With no primary PDF, each
  starts with a focused upload step; after indexing, the route opens its full-page tool without
  the workspace panels underneath.
- Sample upload completes; PDF.js loads and paints the actual five-page PDF. Pairwise comparison
  was exercised against a local test copy with one sentence added on page 2: the UI showed the
  page-linked change and kept the primary document intact.
- Extraction opens as a full-page workflow with editable fields, browser-local templates, and
  CSV review controls. Offline extraction returned **39 candidate rows** from the sample; the browser
  downloaded `doculens-sample-northwind-report-extraction.csv` with the expected evidence columns.
- The new upload showcase and dedicated Extract/Compare upload steps rendered at 390×844 with no
  horizontal overflow. Normal-motion QA observed the upload card move and react to drag-enter;
  reduced-motion QA confirmed the card remained still. The workspace remains accessible from Home,
  and a workflow opened from the workspace returns there with its Back control.
- The port-8000 preview proxy rewrites an HTTPS `.e2b.app` Origin only when it exactly matches
  the incoming preview Host; an unrelated origin still receives HTTP 403 from the backend CSRF
  check.
- The latest desktop/mobile workflow run passed **12 assertions** with **zero page or console
  errors**. Separate earlier UI checks cover cited answers, formula-safe exports, and modal focus
  behavior for report export, replace-document, and reset confirmation.

Current captures include `docs/screenshots/27-landing-desktop-after.png`,
`docs/screenshots/28-landing-dark-after.png`, `docs/screenshots/29-landing-mobile-after.png`,
`docs/screenshots/30-workspace-desktop-after.png`, `docs/screenshots/31-comparison-desktop-after.png`,
`docs/screenshots/32-extraction-desktop-after.png`, `docs/screenshots/33-workspace-mobile-after.png`,
`docs/screenshots/34-compare-upload-desktop.png`, `docs/screenshots/35-extraction-mobile.png`,
and `docs/screenshots/36-workspace-upload-desktop.png`.
The screenshots are UI evidence from the offline demo deployment and do not imply provider answer
quality. The historical landing capture `docs/screenshots/01-landing-hero-1440.png` is the before
image.

## 4. Dependency advisory review

Before remediation, the installed `pdfjs-dist@5.6.205` was within the affected range of
[GHSA-hq66-cqwq-w95j](https://github.com/advisories/GHSA-hq66-cqwq-w95j),
`>=5.6.83, <6.2.108`. The described arbitrary-JavaScript-execution path requires PDF.js scripting
to be enabled and no restrictive `script-src` Content Security Policy. DocuLens uses PDF.js core
for canvas rendering and text extraction; its custom viewer does not enable PDF scripting or
instantiate the viewer scripting manager. That makes the advisory's described path appear
unreachable through this integration, although no CSP was found in the application and the
installed package was still in the affected range.

The dependency is now `pdfjs-dist@6.5.438`, above the first patched release `6.2.108`; `npm audit`
reports zero vulnerabilities. PDF worker loading and actual sample rendering passed in the
browser. This PDF.js release declares Node engine `>=22.13.0 || >=24`; Node 22.22.3 was tested.
The previous README's Node 20 / Node 22.12 minimums are no longer compatible and were updated.
Deployments using those older Node versions must upgrade before adopting this dependency update.

## 5. Still unverified / known limitations

- Provider-backed LlamaParse parsing, Gemini page vision, and Groq answer generation; no API
  credentials were available or used.
- Production MiniLM embeddings and provider/model quality. The browser smoke used deterministic
  test vectors, not the production embedding model.
- Native-device mobile browsers, assistive-technology testing, and a production deployment with
  the FastAPI-served static bundle and deployment CSP.
- OCR of scanned/image-only pages. The comparison flow is text-layer based and reports that OCR
  is not run.
- Image-only chart/diagram understanding without Gemini vision.
