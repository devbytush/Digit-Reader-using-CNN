"""Real-browser check of the glass UI shell: themes, navigation, the 3D network, the no-WebGL fallback, mobile.

python tests/e2e/react_ui_flow.py
E2E_SHOTS=/tmp/shots python tests/e2e/react_ui_flow.py     # also saves screenshots
"""

import os
import re
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("E2E_URL", "http://localhost:8000/react/")
SHOTS = os.environ.get("E2E_SHOTS")
NOISE = ("GL Driver", "ReadPixels", "GPU stall", "Failed to load resource")


def collect(page, errors):
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))


def clean(errors):
    return [e for e in errors if not any(n in e for n in NOISE)]


def wait_sculpture(page):
    page.wait_for_function(
        "document.querySelector('[data-testid=sculpture] canvas')?.dataset.sculpture === 'ready'", timeout=90000
    )


def main() -> None:
    errors = []
    with sync_playwright() as p:
        # ── themes ──
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 900}, color_scheme="dark")
        collect(page, errors)
        page.goto(BASE)
        assert page.evaluate("document.documentElement.dataset.theme") == "dark"
        page.get_by_role("button", name="Switch to light theme").click()
        assert page.evaluate("document.documentElement.dataset.theme") == "light"
        page.reload()
        assert page.evaluate("document.documentElement.dataset.theme") == "light", "theme must persist"
        bg = page.evaluate("getComputedStyle(document.querySelector('.aurora')).backgroundColor")
        print("light theme persisted across reload; page background:", bg)
        page.get_by_role("button", name="Switch to dark theme").click()
        assert page.evaluate("document.documentElement.dataset.theme") == "dark"

        # ── navigation + keyboard access ──
        nav = page.get_by_label("Views")
        for name, hash_ in (("Lab", "#/lab"), ("Network", "#/network"), ("Learn", "#/learn"), ("Studio", "#/")):
            nav.get_by_role("link", name=name, exact=True).click()
            page.wait_for_function("h => window.location.hash === h", arg=hash_)
            expect(nav.get_by_role("link", name=name, exact=True)).to_have_attribute("aria-current", "page")
        print("navigation marks the current page: True")
        page.reload()
        page.keyboard.press("Tab")
        assert page.evaluate("document.activeElement.textContent.trim()") == "Skip to content"
        page.keyboard.press("Enter")
        assert page.evaluate("document.activeElement.id") == "main"
        print("skip link moves focus to main content: True")

        # ── 3D network: stepper, hover value equals the API's activation ──
        explain = {}
        page.on(
            "response",
            lambda r: explain.update(data=r.json()) if r.url.endswith("/v1/explain") and r.status == 200 else None,
        )
        page.goto(BASE + "#/network")
        page.wait_for_function(
            "document.querySelector('[data-testid=network-canvas]')?.dataset.network === 'ready'", timeout=90000
        )
        print("3D quality tier:", page.eval_on_selector("[data-testid=network-canvas]", "c => c.dataset.quality"))
        page.wait_for_timeout(800)
        for stop in (1, 3, 5, 8):
            page.get_by_test_id(f"stop-{stop}").click()
            page.wait_for_function(
                f"document.querySelector('[data-testid=network-canvas]').dataset.active === '{stop}'", timeout=20000
            )
        print("stepper reaches every stage it is asked for: True")
        page.get_by_test_id("stop-2").click()
        page.wait_for_function(
            "document.querySelector('[data-testid=network-canvas]').dataset.active === '2'", timeout=20000
        )
        page.wait_for_timeout(800)
        box = page.get_by_test_id("network-canvas").bounding_box()
        verified = 0
        for fx, fy in ((0.45, 0.5), (0.55, 0.42), (0.35, 0.6), (0.62, 0.55), (0.5, 0.35), (0.4, 0.45)):
            page.mouse.move(box["x"] + box["width"] * fx, box["y"] + box["height"] * fy)
            page.wait_for_timeout(900)
            if page.get_by_test_id("hover-tip").count() == 0:
                continue
            m = re.search(r"map (\d+)/(\d+) · row (\d+), col (\d+)", page.get_by_test_id("hover-tip").inner_text())
            if not m:
                continue
            mp, _, r, c = (int(v) for v in m.groups())
            shown = float(page.get_by_test_id("hover-value").inner_text())
            real = explain["data"]["conv1"]["output"][mp - 1][r - 1][c - 1]
            assert abs(shown - real) < 5e-5, (mp, r, c, shown, real)
            verified += 1
        print("hover tooltips matching the API's real activations:", verified)
        assert verified >= 3
        assert page.get_by_test_id("text-summary").count() == 1
        if SHOTS:
            Path(SHOTS).mkdir(parents=True, exist_ok=True)
            page.screenshot(path=f"{SHOTS}/network_stage2.png")
        browser.close()

        # ── header controls must be fully on screen at phone widths (the page hides overflow, so check boxes) ──
        browser = p.chromium.launch()
        for width in (320, 360, 390):
            small = browser.new_page(viewport={"width": width, "height": 800})
            small.goto(BASE)
            small.wait_for_selector("header nav")
            for sel in ("header nav", "header button[aria-label*=theme]"):
                box = small.eval_on_selector(
                    sel, "e => { const r = e.getBoundingClientRect(); return [r.left, r.right]; }"
                )
                assert box[0] >= 0 and box[1] <= width, (width, sel, box)
            small.close()
        print("header nav and theme toggle fully on screen at 320, 360 and 390 px: True")
        browser.close()

        # ── mobile: no horizontal overflow on any view ──
        browser = p.chromium.launch()
        phone = browser.new_context(
            viewport={"width": 390, "height": 844}, color_scheme="dark", has_touch=True, is_mobile=True
        )
        page = phone.new_page()
        collect(page, errors)
        for route in ("", "#/lab", "#/network", "#/learn"):
            page.goto(BASE + route)
            page.wait_for_load_state("networkidle")
            page.wait_for_timeout(600)
            overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
            print(f"390px wide, route {route or '#/'}: horizontal overflow = {overflow}")
            assert not overflow
            if SHOTS:
                page.screenshot(path=f"{SHOTS}/mobile_{(route or 'studio').strip('#/')}.png")
        browser.close()

        # ── no WebGL: both 3D views fall back to flat renderings of the same real data ──
        browser = p.chromium.launch(args=["--disable-3d-apis", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1280, "height": 900})
        collect(page, errors)
        page.goto(BASE)
        has_gl = page.evaluate(
            "(() => { try { return !!document.createElement('canvas').getContext('webgl2'); }"
            " catch { return false; } })()"
        )
        assert not has_gl, "this launch should have WebGL disabled"
        page.get_by_test_id("sculpture-label").wait_for(timeout=15000)
        assert "flat view" in page.get_by_test_id("sculpture-label").inner_text()
        page.goto(BASE + "#/network")
        page.get_by_test_id("flat-network").wait_for(timeout=60000)
        assert page.get_by_test_id("flat-network").locator("canvas").count() > 8
        print("without WebGL: hero shows a flat view and the network shows flat maps: True")
        browser.close()

    real = clean(errors)
    print("console/page errors:", real)
    assert not real
    print("UI E2E PASS")


if __name__ == "__main__":
    main()
