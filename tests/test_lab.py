import base64
import io

import numpy as np
import pytest
from PIL import Image

from digitreader.lab import build_stages
from digitreader.preprocessing import PreprocessError, analyze_gray, prepare_from_gray

ROBUST = {"robust": True, "stretch_contrast": True}


def _gray(photo_bytes: bytes) -> np.ndarray:
    return np.asarray(Image.open(io.BytesIO(photo_bytes)).convert("L"))


@pytest.mark.parametrize("options", [{}, ROBUST])
def test_analysis_tensor_is_exactly_the_pipeline_tensor(mnist_samples, photo, options):
    """The Lab explains the real pipeline: its tensor must equal what prepare_from_gray returns."""
    for _, glyph in mnist_samples:
        gray = _gray(photo(glyph))
        assert np.array_equal(analyze_gray(gray, **options).tensor, prepare_from_gray(gray, **options))


@pytest.mark.parametrize(
    ("options", "keys"),
    [
        ({}, ["grayscale", "oriented", "mask", "glyph", "fitted", "placed", "centered"]),
        (ROBUST, ["grayscale", "oriented", "flattened", "mask", "glyph", "fitted", "placed", "centered"]),
    ],
)
def test_stage_order_and_shapes(mnist_samples, photo, options, keys):
    result = analyze_gray(_gray(photo(mnist_samples[4][1])), **options)
    assert list(result.stages) == keys
    assert result.stages["placed"].shape == (28, 28) == result.stages["centered"].shape
    assert max(result.stages["fitted"].shape) == 20


def test_centered_stage_is_the_model_input(mnist_samples, photo):
    """The 8-bit 'Model input' image must agree with the float tensor to within quantisation."""
    result = analyze_gray(_gray(photo(mnist_samples[8][1])), **ROBUST)
    assert np.abs(result.stages["centered"] / 255.0 - result.tensor[0, :, :, 0]).max() <= 0.5 / 255 + 1e-6


def test_meta_reports_real_parameters(mnist_samples, photo):
    dark_on_light = analyze_gray(_gray(photo(mnist_samples[1][1], dark_on_light=True)))
    light_on_dark = analyze_gray(_gray(photo(mnist_samples[1][1], dark_on_light=False)))
    assert dark_on_light.meta["inverted"] is True and light_on_dark.meta["inverted"] is False
    left, top, right, bottom = dark_on_light.meta["bbox"]
    assert 0 <= left < right <= dark_on_light.meta["image_size"][1]
    assert 0 <= top < bottom <= dark_on_light.meta["image_size"][0]


def test_blank_image_raises():
    with pytest.raises(PreprocessError):
        analyze_gray(np.full((64, 64), 255, np.uint8))


def test_stage_images_are_valid_pngs_with_alt_ready_labels(mnist_samples, photo):
    for stage in build_stages(analyze_gray(_gray(photo(mnist_samples[0][1])), **ROBUST)):
        assert stage["provenance"] == "pipeline" and stage["label"] and stage["description"]
        png = base64.b64decode(stage["image"].split(",", 1)[1])
        assert Image.open(io.BytesIO(png)).size == (stage["width"], stage["height"])


def test_large_images_are_downscaled_for_display_only(mnist_samples, photo):
    stages = {s["key"]: s for s in build_stages(analyze_gray(_gray(photo(mnist_samples[0][1], size=1200))))}
    assert max(stages["grayscale"]["width"], stages["grayscale"]["height"]) <= 280


# ---- API ---------------------------------------------------------------------------------------


def _upload(client, data: bytes):
    return client.post("/v1/preprocess", files={"file": ("d.png", data, "image/png")})


def test_preprocess_endpoint_matches_convert(client, mnist_samples, photo):
    for digit, glyph in mnist_samples:
        data = photo(glyph)
        body = _upload(client, data).json()
        convert = client.post("/v1/convert", files={"file": ("d.png", data, "image/png")}).json()
        by_mode = {p["mode"]: p for p in body["predictions"]}
        assert by_mode["robust"]["active"] and not by_mode["original"]["active"]
        assert body["shown_mode"] == "robust"
        # The active pipeline in the Lab must give the same answer as the production endpoint.
        assert by_mode["robust"]["digit"] == convert["digit"] == digit
        assert abs(by_mode["robust"]["confidence"] - convert["confidence"]) < 1e-4
        assert abs(sum(by_mode["robust"]["probabilities"]) - 1.0) < 1e-3
        assert len(body["tensor"]) == 28 and len(body["tensor"][0]) == 28


def test_preprocess_reports_timings_and_stage_count(client, mnist_samples, photo):
    body = _upload(client, photo(mnist_samples[2][1])).json()
    assert len(body["stages"]) == 8 and body["stages"][-1]["key"] == "centered"
    assert set(body["timings_ms"]) == {"preprocess", "inference"}


def test_preprocess_errors_match_convert(client):
    assert client.post("/v1/preprocess", files={"file": ("e.png", b"", "image/png")}).status_code == 400
    assert client.post("/v1/preprocess", files={"file": ("t.txt", b"hi", "text/plain")}).status_code == 415
    blank = io.BytesIO()
    Image.fromarray(np.full((64, 64), 255, np.uint8)).save(blank, format="PNG")
    assert _upload(client, blank.getvalue()).status_code == 422


def test_lab_shows_the_working_pipeline_when_the_active_one_fails(client, monkeypatch, mnist_samples, photo):
    """If the production pipeline cannot read an image but the other can, show the one that worked."""
    import main
    from digitreader import preprocessing

    real = preprocessing.analyze_gray

    def flaky(gray, **kwargs):
        if kwargs.get("robust"):
            raise preprocessing.PreprocessError(422, "synthetic failure")
        return real(gray, **kwargs)

    monkeypatch.setattr(main, "analyze_gray", flaky)
    body = _upload(client, photo(mnist_samples[6][1])).json()
    assert body["shown_mode"] == "original"
    robust = next(p for p in body["predictions"] if p["mode"] == "robust")
    assert robust["error"] == "synthetic failure" and robust["digit"] is None
