"""Real-browser check of Learning Mode (see react_history_flow.py for setup).

python tests/e2e/react_learn_flow.py
E2E_SHOTS=/tmp/shots python tests/e2e/react_learn_flow.py   # also saves screenshots
"""

import os
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = os.environ.get("E2E_URL", "http://localhost:8000/react/")
SHOTS = os.environ.get("E2E_SHOTS")


def number(page, test_id: str) -> float:
    return float(page.get_by_test_id(test_id).inner_text())


def main() -> None:
    errors, failed = [], []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 1000})
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("requestfailed", lambda r: failed.append(r.url))

        page.goto(BASE + "#/learn")
        page.get_by_test_id("learn").wait_for()
        page.get_by_test_id("sample-3").wait_for()
        page.get_by_test_id("sample-3").click()
        page.get_by_test_id("conv-check").wait_for(timeout=20000)
        assert page.get_by_test_id("layer-card").count() == 8
        print("layers shown:", page.get_by_test_id("layer-card").count())
        print("first example:", page.get_by_test_id("conv-check").inner_text())
        assert page.get_by_test_id("conv-check").inner_text().startswith("✓")
        assert number(page, "conv-result") > 0, "the starting example should be a non-trivial (non-zero) activation"
        assert page.get_by_test_id("conv2-maps").locator("canvas").count() == 64

        # Sweep several filters and window positions, with the real keyboard controls.
        checks = 0
        for filt in (0, 7, 15, 23, 31):
            page.get_by_test_id("filter-slider").fill(str(filt))
            grid = page.get_by_test_id("conv-input")
            grid.focus()
            for key in ("ArrowRight", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowUp", "ArrowRight"):
                grid.press(key)
                text = page.get_by_test_id("conv-check").inner_text()
                assert text.startswith("✓"), (filt, key, text)
                assert abs(number(page, "conv-result") - number(page, "conv-model")) < 5e-4
                checks += 1
        print("convolution checks passed across filters/positions:", checks)

        pool = page.get_by_test_id("pool-input")
        pool.focus()
        for key in ("ArrowRight", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"):
            pool.press(key)
            assert page.get_by_test_id("pool-check").inner_text().startswith("✓"), key
        print("pooling checks passed (window moves in steps of 2)")

        # Clamping: the window cannot leave the image.
        grid = page.get_by_test_id("conv-input")
        grid.focus()
        for _ in range(40):
            grid.press("ArrowRight")
            grid.press("ArrowDown")
        pos = page.get_by_test_id("conv-pos").inner_text()
        assert "row 26, column 26" in pos, pos
        assert page.get_by_test_id("conv-check").inner_text().startswith("✓")
        print("window clamps at the edge:", pos)

        if SHOTS:
            Path(SHOTS).mkdir(parents=True, exist_ok=True)
            page.get_by_test_id("filter-slider").fill("12")
            page.screenshot(path=f"{SHOTS}/learn_desktop.png", full_page=True)

        # The verifier must be able to FAIL: corrupt the model's activations in transit.
        def tamper(route):
            response = route.fetch()
            data = response.json()
            data["conv1"]["output"] = [
                [[v * 1.1 + 0.05 for v in row] for row in fmap] for fmap in data["conv1"]["output"]
            ]
            route.fulfill(response=response, json=data)

        page.route("**/v1/explain", tamper)
        page.get_by_test_id("sample-3").click()
        # The result unmounts while loading, so wait for the new verdict to appear and read it null-safely.
        page.wait_for_function(
            "(() => { const e = document.querySelector('[data-testid=conv-check]');"
            " return !!e && e.innerText.startsWith('✗'); })()",
            timeout=20000,
        )
        print("tampered activations are detected:", page.get_by_test_id("conv-check").inner_text())
        page.unroute("**/v1/explain")

        # Uploading a file works too, and a bad file is reported.
        page.get_by_test_id("learn-file").set_input_files({"name": "x.txt", "mimeType": "text/plain", "buffer": b"hi"})
        page.get_by_role("alert").wait_for()
        print("non-image ->", page.get_by_role("alert").inner_text())

        page.set_viewport_size({"width": 390, "height": 844})
        page.get_by_test_id("sample-5").click()
        page.get_by_test_id("conv-check").wait_for(timeout=20000)
        overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
        print("horizontal page overflow at 390px wide:", overflow)
        assert not overflow
        if SHOTS:
            page.screenshot(path=f"{SHOTS}/learn_mobile.png", full_page=True)
        browser.close()

    unexpected = [u for u in failed if "fonts.googleapis.com" not in u and "fonts.gstatic.com" not in u]
    real_errors = [e for e in errors if "Failed to load resource" not in e]
    print("unexpected failed requests:", unexpected, "| real console errors:", real_errors)
    assert not unexpected and not real_errors
    print("LEARN E2E PASS")


if __name__ == "__main__":
    main()
