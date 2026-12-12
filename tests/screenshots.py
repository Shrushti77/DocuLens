"""Capture DocuLens screenshots and collect browser console errors.

The suite is split into independent groups, each with its own browser process,
so heavy PDF-canvas captures cannot starve the next group.

Usage:
    python tests/screenshots.py            # all groups
    python tests/screenshots.py desktop    # one group

Requires the server on http://127.0.0.1:8000.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import requests
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "screenshots"
SAMPLE = ROOT / "samples" / "doculens-sample-northwind-report.pdf"
BASE = "http://127.0.0.1:8000"
OUT.mkdir(parents=True, exist_ok=True)

# Canvas painting (PDF.js) needs a rasteriser in headless captures; keep the JS
# heap small for lighter groups. The landing-page evidence preview is HTML/CSS.
CPU_ARGS = ["--no-sandbox", "--disable-dev-shm-usage",
            "--use-gl=angle", "--use-angle=swiftshader",
            "--enable-unsafe-swiftshader", "--js-flags=--max-old-space-size=384"]
CPU_ARGS_SAFE = CPU_ARGS

console_errors: list[dict] = []
page_errors: list[str] = []
failures: list[str] = []


def record_failure(message: str) -> None:
    failures.append(message)
    print(f"  ! {message}")


def shot(page, name: str, full: bool = False, timeout: int = 25_000) -> bool:
    """Screenshot with one retry. A stalled compositor (common while the
    processing animation runs) should not abort the whole capture group."""
    for attempt in (1, 2):
        try:
            page.screenshot(path=OUT / name, full_page=full, timeout=timeout)
            print(f"  · {name}")
            return True
        except Exception as exc:  # noqa: BLE001
            if attempt == 2:
                record_failure(f"screenshot {name} failed ({type(exc).__name__})")
                return False
            page.wait_for_timeout(1500)
    return False


def reset_session() -> None:
    requests.post(f"{BASE}/reset-session", timeout=60)


def ensure_document(page) -> None:
    """Open the workspace. If nothing is indexed yet, upload the sample first."""
    page.goto(f"{BASE}/#workspace", wait_until="domcontentloaded")
    page.wait_for_timeout(1200)
    ready = requests.get(f"{BASE}/check-session", timeout=30).json().get("ready")
    if not ready:
        page.locator('input[type="file"]').wait_for(state="attached", timeout=60_000)
        page.set_input_files('input[type="file"]', str(SAMPLE))
    page.wait_for_selector("text=Index ready", timeout=180_000)
    page.wait_for_timeout(2600)


def settle(page, timeout: int = 60_000) -> None:
    """Wait until every mounted PDF canvas has been painted.

    `data-rendered` is set by the viewer only after PDF.js paints, so this waits
    on the real render rather than on a sleep, which is what produced white
    placeholder pages in earlier captures.
    """
    try:
        # A freshly reloaded tab has not mounted any page yet; the early return
        # below would otherwise pass before a single canvas existed.
        page.wait_for_selector("[data-page]", timeout=timeout)
        page.wait_for_function(
            """() => {
                const pages = [...document.querySelectorAll('[data-page]')];
                if (!pages.length) return true;
                const inView = pages.filter((p) => {
                    const r = p.getBoundingClientRect();
                    return r.bottom > 0 && r.top < window.innerHeight;
                });
                return inView.length > 0 && inView.every((p) => p.dataset.rendered === 'true');
            }""",
            timeout=timeout,
        )
    except Exception as exc:  # noqa: BLE001
        # A missing paint is a real browser-test failure, not just a screenshot note.
        record_failure(f"PDF canvas did not settle ({type(exc).__name__})")
    page.wait_for_timeout(400)


def wire(page) -> None:
    page.set_default_timeout(90_000)
    page.on("console", lambda m: console_errors.append({"type": m.type, "text": m.text[:400]})
            if m.type == "error" else None)
    page.on("pageerror", lambda e: page_errors.append(str(e)[:400]))


# --------------------------------------------------------------------------- groups
def group_landing(p) -> None:
    print("[landing] 1440 · page-linked evidence preview and workflow index")
    browser = p.chromium.launch(args=CPU_ARGS)
    ctx = browser.new_context(
        viewport={"width": 1440, "height": 900}, device_scale_factor=1.25, reduced_motion="reduce"
    )
    page = ctx.new_page()
    wire(page)
    page.goto(BASE, wait_until="domcontentloaded")
    page.locator("h1").wait_for(timeout=30_000)
    page.locator("#workflows").wait_for(timeout=30_000)
    page.wait_for_timeout(4500)
    shot(page, "27-landing-desktop-after.png", full=True)

    page.get_by_role("button", name="Switch to dark theme").click()
    page.wait_for_function("document.documentElement.dataset.theme === 'dark'")
    page.wait_for_timeout(900)
    shot(page, "28-landing-dark-after.png", full=True)
    page.get_by_role("button", name="Switch to light theme").click()
    page.wait_for_function("document.documentElement.dataset.theme === 'light'")

    page.keyboard.press("Control+k")
    page.wait_for_timeout(700)
    shot(page, "04-command-palette.png")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    page.locator("#workflows").scroll_into_view_if_needed()
    shot(page, "02-landing-workflows-1440.png")
    browser.close()


def group_workspace(p) -> None:
    """Phase 1: upload + processing + first answer."""
    print("[workspace] 1440 · upload and answer")
    reset_session()
    browser = p.chromium.launch(args=CPU_ARGS)
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1.25)
    page = ctx.new_page()
    wire(page)

    page.goto(f"{BASE}/#workspace", wait_until="domcontentloaded")
    page.wait_for_timeout(1100)
    shot(page, "07-upload-state-1440.png", timeout=60_000)

    page.set_input_files('input[type="file"]', str(SAMPLE))
    page.wait_for_timeout(1200)
    shot(page, "08-processing-1440.png", timeout=60_000)

    # The index may already be ready by the time we look (a 5-page sample is
    # fast), so accept either state instead of demanding a spinner.
    try:
        page.wait_for_selector("text=Index ready", timeout=45_000)
    except Exception:
        page.wait_for_selector("text=Research assistant", timeout=45_000)
    page.wait_for_timeout(1600)
    settle(page)
    shot(page, "09-workspace-ready-1440.png", timeout=60_000)

    # Ask a question through the real UI
    page.fill("textarea", "What is at the centre of Figure 2?")
    page.keyboard.press("Enter")
    page.wait_for_timeout(700)
    shot(page, "10-answer-pending-1440.png", timeout=60_000)

    browser.close()


def group_answer(p) -> None:
    """The answered-conversation shot, on a warm tab.

    Rasterising a full transcript next to five live PDF canvases is the most
    expensive frame in the suite; running it straight after the upload flow
    (which still holds that flow's state) reliably exceeded the capture budget,
    so it gets a clean reload and its own process.
    """
    print("[answer] 1440 · grounded transcript")
    browser = p.chromium.launch(args=CPU_ARGS)
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
    page = ctx.new_page()
    wire(page)
    page.goto(f"{BASE}/#workspace", wait_until="domcontentloaded")
    page.wait_for_timeout(2500)
    try:
        page.wait_for_selector("text=Index ready", timeout=60_000)
    except Exception:  # noqa: BLE001
        page.wait_for_selector("text=Research assistant", timeout=60_000)
    page.wait_for_timeout(1200)
    settle(page)

    page.fill("textarea", "What is at the centre of Figure 2?")
    page.keyboard.press("Enter")
    page.wait_for_selector("text=retrieved context", timeout=120_000)
    # The Ask button only exists once the request has resolved (Stop replaces it
    # while pending), so this waits for the real end of the answer.
    try:
        page.wait_for_selector('button[aria-label="Send question"]', timeout=120_000)
    except Exception:  # noqa: BLE001
        pass
    page.wait_for_timeout(1200)
    settle(page)
    # Briefly hover the answer so the screenshot shows the copy action.
    try:
        page.locator("text=Retrieved context").first.hover(timeout=4_000)
        page.wait_for_timeout(400)
    except Exception:  # noqa: BLE001
        pass
    shot(page, "11-answer-1440.png", timeout=100_000)
    browser.close()


def group_session(p) -> None:
    """Phase 2: an already-indexed document — inspector tabs and PDF search."""
    print("[session] 1440 · inspector, search")
    browser = p.chromium.launch(args=CPU_ARGS)
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1.25)
    page = ctx.new_page()
    wire(page)

    def step(label, fn):
        """Each interaction is independent: one flaky selector must not cost the
        whole group, and the name of the failing step is reported."""
        try:
            fn()
        except Exception as exc:  # noqa: BLE001
            record_failure(f"step '{label}' failed ({type(exc).__name__})")

    def open_workspace():
        page.goto(f"{BASE}/#workspace", wait_until="domcontentloaded")
        page.wait_for_timeout(1800)
        try:
            page.wait_for_selector("text=Index ready", timeout=45_000)
        except Exception:  # noqa: BLE001
            page.wait_for_selector("text=Research assistant", timeout=45_000)
        page.wait_for_timeout(1200)
        settle(page)

    open_workspace()

    def context_tab():
        page.locator('[role="tab"]', has_text="Context").first.click(timeout=20_000)
        page.wait_for_timeout(900)
        shot(page, "12-context-panel-1440.png")

    def pipeline_tab():
        page.locator('[role="tab"]', has_text="Pipeline").first.click(timeout=20_000)
        page.wait_for_timeout(900)
        shot(page, "13-pipeline-panel-1440.png")

    def document_tab():
        page.locator('[role="tab"]', has_text="Document").first.click(timeout=20_000)
        page.wait_for_timeout(700)

    def pdf_search():
        page.get_by_label("Search document text").click(timeout=20_000)
        page.wait_for_timeout(500)
        page.get_by_label("Search in document").fill("revenue")
        page.get_by_role("button", name="Find", exact=True).click(timeout=20_000)
        page.wait_for_timeout(1200)
        settle(page)
        shot(page, "14-pdf-search-1440.png")

    step("context tab", context_tab)
    step("pipeline tab", pipeline_tab)
    step("document tab", document_tab)
    step("pdf search", pdf_search)
    browser.close()


def group_dialogs(p) -> None:
    """Focus mode + the two header dialogs, on a freshly loaded workspace.

    Kept apart from `session` on purpose: the search overlay and the focus-mode
    transition leave enough compositing work queued that a later screenshot in
    the same tab can stall, and the resulting shot is not worth the wait.
    """
    print("[dialogs] 1440 · focus mode, export, reset")
    browser = p.chromium.launch(args=CPU_ARGS)
    ctx = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1.25)
    page = ctx.new_page()
    wire(page)

    def step(label, fn):
        try:
            fn()
        except Exception as exc:  # noqa: BLE001
            record_failure(f"step '{label}' failed ({type(exc).__name__})")

    def focus_mode():
        page.goto(f"{BASE}/#workspace", wait_until="domcontentloaded")
        page.wait_for_timeout(2000)
        try:
            page.wait_for_selector("text=Index ready", timeout=45_000)
        except Exception:  # noqa: BLE001
            page.wait_for_selector("text=Research assistant", timeout=45_000)
        page.wait_for_timeout(1500)
        settle(page)
        page.keyboard.press("f")
        page.wait_for_timeout(1300)
        shot(page, "15-focus-mode-1440.png")

    def export_dialog():
        page.goto(f"{BASE}/#workspace", wait_until="domcontentloaded")
        page.wait_for_timeout(2600)
        page.get_by_role("button", name="Export", exact=True).click(timeout=20_000)
        page.wait_for_timeout(900)
        shot(page, "16-export-dialog.png")
        page.get_by_role("button", name="Cancel", exact=True).click(timeout=20_000)
        page.wait_for_timeout(600)

    def reset_dialog():
        page.get_by_role("button", name="Reset", exact=True).click(timeout=20_000)
        page.wait_for_timeout(900)
        shot(page, "17-reset-confirm.png")
        page.get_by_role("button", name="Keep working", exact=True).click(timeout=20_000)
        page.wait_for_timeout(600)

    step("focus mode", focus_mode)
    step("export dialog", export_dialog)
    step("reset dialog", reset_dialog)
    browser.close()


def group_laptop(p) -> None:
    print("[laptop] 1366 · workspace layout")
    browser = p.chromium.launch(args=CPU_ARGS)
    ctx = browser.new_context(viewport={"width": 1366, "height": 768}, device_scale_factor=1.25)
    page = ctx.new_page()
    wire(page)
    ensure_document(page)
    page.fill("textarea", "List every table with its key numbers.")
    page.keyboard.press("Enter")
    page.wait_for_timeout(3500)
    settle(page)
    shot(page, "18-workspace-1366.png", timeout=60_000)
    browser.close()


def group_tablet(p) -> None:
    print("[tablet] 768")
    browser = p.chromium.launch(args=CPU_ARGS)
    ctx = browser.new_context(viewport={"width": 768, "height": 1024}, device_scale_factor=1.5)
    page = ctx.new_page()
    wire(page)
    page.goto(BASE, wait_until="domcontentloaded")
    page.wait_for_timeout(3000)
    shot(page, "19-landing-tablet-768.png")
    browser.close()

    browser = p.chromium.launch(args=CPU_ARGS)
    ctx = browser.new_context(viewport={"width": 768, "height": 1024}, device_scale_factor=1.5)
    page = ctx.new_page()
    wire(page)
    page.goto(f"{BASE}/#workspace", wait_until="domcontentloaded")
    page.wait_for_timeout(2500)
    page.fill("textarea", "What is at the centre of Figure 2?")
    page.keyboard.press("Enter")
    page.wait_for_timeout(3500)
    settle(page)
    shot(page, "20-workspace-tablet-768.png", timeout=60_000)
    browser.close()


def group_mobile(p) -> None:
    print("[mobile] 375")
    browser = p.chromium.launch(args=CPU_ARGS)
    ctx = browser.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2,
                              is_mobile=True, has_touch=True)
    page = ctx.new_page()
    wire(page)
    page.goto(BASE, wait_until="domcontentloaded")
    page.wait_for_timeout(3200)
    shot(page, "21-landing-mobile-375.png")
    # A full-page shot of a long, animated landing page is the most expensive
    # capture in the suite: walk it first so lazy sections mount, then give the
    # compositor a real budget instead of the standard 25 s.
    height = page.evaluate("() => document.body.scrollHeight")
    y = 0
    while y < height:
        y += 700
        page.evaluate(f"() => window.scrollTo(0, {y})")
        page.wait_for_timeout(250)
        height = page.evaluate("() => document.body.scrollHeight")
    page.evaluate("() => window.scrollTo(0, 0)")
    page.wait_for_timeout(1200)
    shot(page, "22-landing-mobile-full-375.png", full=True, timeout=90_000)
    browser.close()

    browser = p.chromium.launch(args=CPU_ARGS)
    ctx = browser.new_context(viewport={"width": 375, "height": 812}, device_scale_factor=2,
                              is_mobile=True, has_touch=True)
    page = ctx.new_page()
    wire(page)
    ensure_document(page)
    page.fill("textarea", "Summarise this document in five bullet points.")
    page.keyboard.press("Enter")
    page.wait_for_timeout(4000)
    shot(page, "23-mobile-assistant-375.png")
    page.get_by_role("button", name="Document", exact=True).click()
    page.wait_for_timeout(2600)
    # Start from the top of the document so the shot shows page 1, not wherever
    # the previous interaction left the scroll position.
    page.evaluate(
        "() => document.querySelector('[data-page]')"
        "?.closest('.overflow-y-scroll')?.scrollTo({ top: 0 })"
    )
    page.wait_for_timeout(600)
    settle(page)
    shot(page, "24-mobile-document-375.png")
    page.get_by_role("button", name="Inspector", exact=True).click()
    page.wait_for_timeout(900)
    shot(page, "25-mobile-inspector-375.png")
    browser.close()


GROUPS = {
    "landing": group_landing,
    "workspace": group_workspace,
    "answer": group_answer,
    "session": group_session,
    "dialogs": group_dialogs,
    "laptop": group_laptop,
    "tablet": group_tablet,
    "mobile": group_mobile,
}


def main() -> int:
    selected = sys.argv[1:] or list(GROUPS)
    with sync_playwright() as p:
        for name in selected:
            fn = GROUPS.get(name)
            if not fn:
                record_failure(f"unknown screenshot group: {name}")
                continue
            started = time.time()
            try:
                fn(p)
                print(f"  ✓ {name} in {time.time() - started:.0f}s")
            except Exception as exc:  # noqa: BLE001
                record_failure(f"group '{name}' failed: {type(exc).__name__}: {exc}")

    for error in console_errors:
        failures.append(f"browser console error: {error['text']}")
    for error in page_errors:
        failures.append(f"browser page error: {error}")

    report = {
        "captured_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        "console_errors": console_errors,
        "page_errors": page_errors,
        "failures": failures,
        "files": sorted(f.name for f in OUT.glob("*.png")),
    }
    (OUT / "browser-report.json").write_text(json.dumps(report, indent=2))
    print("\nconsole errors:", len(console_errors), "| page errors:", len(page_errors))
    for err in console_errors[:10]:
        print("  !", err["text"])
    for err in page_errors[:10]:
        print("  !!", err)
    print(f"{len(report['files'])} screenshots in {OUT}")
    if failures:
        print(f"{len(failures)} browser test failure(s)")
        return 1
    print("browser screenshot tests passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
