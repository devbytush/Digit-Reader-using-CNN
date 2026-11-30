"""Real-browser check of the React app: draw, read, persist history, reload, clear.

Not collected by pytest (no test_ prefix). Needs the built frontend served by the backend:

    (cd frontend && npm ci && npm run build)
    uvicorn main:app --port 8000 &
    pip install playwright && playwright install chromium
    python tests/e2e/react_history_flow.py
"""

import json
import os

from playwright.sync_api import sync_playwright

URL = os.environ.get("E2E_URL", "http://localhost:8000/react/")
errors, failed = [], []
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, reduced_motion="reduce")
    page = ctx.new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("requestfailed", lambda r: failed.append(r.url))
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    page.wait_for_load_state("networkidle")

    # reduced motion: entrance content must be fully visible immediately
    ops = page.eval_on_selector_all("[data-animate]", "els => els.map(e => getComputedStyle(e).opacity)")
    print("reduced-motion opacities:", ops)
    assert ops and all(float(o) == 1 for o in ops)

    canvas = page.locator("canvas.drawing-canvas")
    canvas.wait_for()
    box = canvas.bounding_box()
    x, y, w, h = box["x"], box["y"], box["width"], box["height"]
    page.mouse.move(x + w * 0.5, y + h * 0.15)
    page.mouse.down()
    for t in range(1, 11):
        page.mouse.move(x + w * 0.5, y + h * (0.15 + 0.07 * t))
    page.mouse.up()
    page.get_by_text("Recent readings").wait_for(timeout=15000)
    print("history entries after drawing:", page.get_by_text("entry").first.inner_text())

    # The "peek" plate must show the model's REAL 28x28 input, not a decoration.
    peek = page.get_by_text("Hold to see the model's 28×28 input")
    peek.wait_for()
    box = peek.bounding_box()
    page.mouse.move(box["x"] + 5, box["y"] + 5)
    page.mouse.down()
    canvas_el = page.get_by_test_id("model-input-canvas")
    canvas_el.wait_for(state="visible")
    stats = canvas_el.evaluate(
        """c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
                  let bright = 0, dark = 0;
                  for (let i = 0; i < d.length; i += 4) { if (d[i] > 200) bright++; else if (d[i] < 20) dark++; }
                  return {bright, dark, total: d.length / 4}; }"""
    )
    print("model-input canvas pixels:", stats)
    assert stats["bright"] > 100 and stats["dark"] > stats["total"] * 0.5  # a bright stroke on a dark field
    cbox = canvas_el.bounding_box()
    page.mouse.move(cbox["x"] + cbox["width"] / 2, cbox["y"] + cbox["height"] / 2)
    page.get_by_text("row ").first.wait_for()
    page.mouse.up()

    stored = json.loads(page.evaluate("localStorage.getItem('digitreader.history.v1')"))
    print("stored:", {k: stored[0][k] for k in ("digit", "confidence", "source")}, "keys:", sorted(stored[0]))
    assert len(stored) == 1 and stored[0]["digit"] == 1
    assert "image" not in json.dumps(stored).lower() and "data:" not in json.dumps(stored)
    assert "model_input" not in json.dumps(stored)

    page.reload()
    page.wait_for_load_state("networkidle")
    page.get_by_text("Recent readings").wait_for(timeout=5000)
    print("after reload, history still shown: True")

    page.get_by_role("button", name="Clear reading history").click()
    page.wait_for_function("document.body.innerText.indexOf('Recent readings') === -1")
    assert page.evaluate("localStorage.getItem('digitreader.history.v1')") in ("[]", None)
    print("after Clear: history gone, storage emptied")
    b.close()
# Google Fonts can be unreachable (offline CI); the font stacks have fallbacks. Anything else failing is a bug.
unexpected = [u for u in failed if "fonts.googleapis.com" not in u and "fonts.gstatic.com" not in u]
real_errors = [e for e in errors if "Failed to load resource" not in e]
print("unexpected failed requests:", unexpected, "| real console errors:", real_errors)
assert not unexpected and not real_errors
print("E2E PASS")
