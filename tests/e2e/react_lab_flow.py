"""Real-browser check of the Preprocessing Lab (see react_history_flow.py for setup).

python tests/e2e/react_lab_flow.py            # asserts only
E2E_SHOTS=/tmp/shots python tests/e2e/react_lab_flow.py   # also saves screenshots
"""

import base64
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
BASE = os.environ.get("E2E_URL", "http://localhost:8000/react/")
SHOTS = os.environ.get("E2E_SHOTS")


def hard_photo(path: Path) -> int:
    """A real MNIST digit photographed under a shadow gradient with sensor noise."""
    gallery = json.loads((ROOT / "exported_model" / "viz_data.json").read_text(encoding="utf-8"))["gallery"]
    item = gallery[3]
    glyph = np.frombuffer(base64.b64decode(item["image"]), dtype=np.uint8).reshape(28, 28)
    big = np.asarray(Image.fromarray(glyph).resize((220, 220), Image.Resampling.BICUBIC), dtype=np.float32)
    frame = np.zeros((400, 400), dtype=np.float32)
    frame[90:310, 90:310] = big / 255.0
    paper = 225.0
    photo = paper - frame * (paper - 25.0)
    ys, xs = np.mgrid[0:400, 0:400] / 400
    photo = photo * (1 - 0.5 * (xs + ys) / 2) + np.random.default_rng(7).normal(0, 20, photo.shape)
    Image.fromarray(np.clip(photo, 0, 255).astype(np.uint8)).save(path)
    return int(item["digit"])


def main() -> None:
    tmp = Path(os.environ.get("TMPDIR", "/tmp"))
    digit = hard_photo(tmp / "lab_hard.png")
    blank = tmp / "lab_blank.png"
    Image.fromarray(np.full((80, 80), 255, np.uint8)).save(blank)

    errors, failed, requested = [], [], []
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1280, "height": 1000})
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("requestfailed", lambda r: failed.append(r.url))
        page.on("request", lambda r: requested.append(r.url))

        page.goto(BASE)
        page.wait_for_load_state("networkidle")
        assert not any("/Lab-" in u for u in requested), "Lab chunk must not load on the Read view"
        print("Read view did not download the Lab chunk: True")

        page.get_by_role("link", name="Lab").click()
        page.get_by_test_id("lab").wait_for()
        assert any("/Lab-" in u for u in requested)
        assert page.get_by_role("link", name="Lab").get_attribute("aria-current") == "page"
        assert "Preprocessing Lab" in page.title()
        print("Lab chunk loaded on demand, nav marks current page: True")

        page.get_by_test_id("lab-file").set_input_files(str(tmp / "lab_hard.png"))
        page.get_by_test_id("stage-card").first.wait_for(timeout=20000)
        cards = page.get_by_test_id("stage-card")
        assert cards.count() == 8, cards.count()
        broken = page.eval_on_selector_all(
            "[data-testid=stage-card] img", "els => els.filter(i => !i.alt || !i.naturalWidth).length"
        )
        assert broken == 0
        print("stage cards:", cards.count(), "| images without alt text or that fail to decode:", broken)

        robust = page.get_by_test_id("reading-robust")
        original = page.get_by_test_id("reading-original")
        r_digit = robust.get_by_test_id("digit").inner_text()
        o_digit = original.get_by_test_id("digit").inner_text() if original.get_by_test_id("digit").count() else "none"
        print(f"expected {digit}: robust reads {r_digit}, original reads {o_digit}")
        print("comparison:", page.get_by_test_id("comparison").inner_text())
        assert r_digit == str(digit)

        grid = page.get_by_test_id("pixel-grid")
        grid.focus()
        before = page.get_by_test_id("pixel-readout").inner_text()
        grid.press("ArrowRight")
        grid.press("ArrowDown")
        after = page.get_by_test_id("pixel-readout").inner_text()
        assert before != after
        print("keyboard pixel readout:", before, "->", after)

        if SHOTS:
            Path(SHOTS).mkdir(parents=True, exist_ok=True)
            page.screenshot(path=f"{SHOTS}/lab_desktop.png", full_page=True)

        page.get_by_test_id("lab-file").set_input_files(str(blank))
        page.get_by_role("alert").wait_for(timeout=15000)
        print("blank image ->", page.get_by_role("alert").inner_text())

        page.set_viewport_size({"width": 390, "height": 844})
        page.get_by_test_id("lab-file").set_input_files(str(tmp / "lab_hard.png"))
        page.get_by_test_id("stage-card").first.wait_for(timeout=20000)
        overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth")
        print("horizontal page overflow at 390px wide:", overflow)
        assert not overflow
        if SHOTS:
            page.screenshot(path=f"{SHOTS}/lab_mobile.png", full_page=True)
        browser.close()

    unexpected = [u for u in failed if "fonts.googleapis.com" not in u and "fonts.gstatic.com" not in u]
    real_errors = [e for e in errors if "Failed to load resource" not in e]
    print("unexpected failed requests:", unexpected, "| real console errors:", real_errors)
    assert not unexpected and not real_errors
    print("LAB E2E PASS")


if __name__ == "__main__":
    main()
