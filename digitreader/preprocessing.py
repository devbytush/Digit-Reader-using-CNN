"""Photo -> MNIST-style 28x28 tensor.

Pure functions with no web-framework dependency, so they can be unit-tested and
evaluated offline (see ``eval/pipeline_eval.py``). The contract with the model is
documented in ``exported_model/preprocessing_config.json``: float32, shape
(1, 28, 28, 1), values in [0, 1], bright digit on a dark background, digit fitted
to a 20x20 box and centred by centre of mass (the way MNIST was prepared).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from io import BytesIO
from typing import Any

import numpy as np
from PIL import Image, ImageFilter, ImageOps, UnidentifiedImageError

DEFAULT_MAX_IMAGE_PIXELS = 20_000_000
DEFAULT_MIN_INK_RATIO = 0.001


class PreprocessError(Exception):
    """A user-facing image problem. ``status_code`` mirrors the HTTP status the API returns."""

    def __init__(self, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def otsu_threshold(gray: np.ndarray) -> int:
    histogram = np.bincount(gray.ravel(), minlength=256).astype(np.float64)
    probabilities = histogram / gray.size
    weight_bg = np.cumsum(probabilities)
    cumulative_mean = np.cumsum(probabilities * np.arange(256))
    denominator = weight_bg * (1.0 - weight_bg)
    variance = np.zeros(256)
    valid = denominator > 0
    variance[valid] = (
        (cumulative_mean[-1] * weight_bg[valid] - cumulative_mean[valid]) ** 2
        / denominator[valid]
    )
    return int(np.argmax(variance))


def decode_image(contents: bytes, max_pixels: int = DEFAULT_MAX_IMAGE_PIXELS) -> np.ndarray:
    """Bytes -> upright grayscale uint8 array (transparency flattened onto white)."""
    try:
        with Image.open(BytesIO(contents)) as source:
            if source.width * source.height > max_pixels:
                raise PreprocessError(413, "Image is too large. Use an image under 20 megapixels.")
            oriented = ImageOps.exif_transpose(source).convert("RGBA")
    except PreprocessError:
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as exc:
        raise PreprocessError(415, "The upload is not a supported or readable image.") from exc

    background = Image.new("RGBA", oriented.size, (255, 255, 255, 255))
    return np.asarray(Image.alpha_composite(background, oriented).convert("L"), dtype=np.uint8)


def to_light_on_dark(gray: np.ndarray) -> np.ndarray:
    """MNIST is bright strokes on a dark background; invert dark-on-light photos."""
    border = np.concatenate((gray[0, :], gray[-1, :], gray[:, 0], gray[:, -1]))
    return 255 - gray if float(np.median(border)) >= 127 else gray


def column_runs(mask: np.ndarray) -> list[tuple[int, int]]:
    """Horizontal runs of columns containing foreground, split by empty columns."""
    occupied = np.concatenate(([0], mask.any(axis=0).astype(np.int8), [0]))
    edges = np.diff(occupied)
    return list(zip(np.flatnonzero(edges == 1).tolist(), np.flatnonzero(edges == -1).tolist()))


def center_on_canvas(glyph: np.ndarray, *, trace: dict[str, Any] | None = None) -> np.ndarray:
    """Fit into 20x20, place on 28x28, then centre by centre of mass (MNIST style).

    If ``trace`` is given it receives the intermediate ``fitted`` and ``placed`` images and the
    centre-of-mass ``shift``; the returned canvas is identical either way.
    """
    height, width = glyph.shape
    scale = 20.0 / max(height, width)
    resized = Image.fromarray(glyph).resize(
        (max(1, round(width * scale)), max(1, round(height * scale))),
        Image.Resampling.LANCZOS,
    )
    canvas = np.zeros((28, 28), dtype=np.float32)
    top, left = (28 - resized.height) // 2, (28 - resized.width) // 2
    canvas[top : top + resized.height, left : left + resized.width] = np.asarray(
        resized, dtype=np.float32
    )
    if trace is not None:
        trace["fitted"] = np.asarray(resized, dtype=np.uint8)
        trace["placed"] = np.rint(canvas).astype(np.uint8)

    shift_y = shift_x = 0
    total = canvas.sum()
    if total > 0:
        ys, xs = np.indices(canvas.shape)
        shift_y = int(round(13.5 - (ys * canvas).sum() / total))
        shift_x = int(round(13.5 - (xs * canvas).sum() / total))
        canvas = np.roll(canvas, (shift_y, shift_x), axis=(0, 1))
    if trace is not None:
        trace["shift"] = (shift_y, shift_x)
    return canvas / 255.0


def flatten_background(gray: np.ndarray) -> np.ndarray:
    """Remove slowly varying illumination from a light-on-dark image (stroke bright, page dark).

    The page level is estimated on a small copy with a minimum filter wider than any stroke,
    then smoothed and subtracted, so a shadow gradient no longer masquerades as ink.
    """
    height, width = gray.shape
    scale = min(1.0, 128.0 / max(height, width))
    small = Image.fromarray(gray).resize(
        (max(1, round(width * scale)), max(1, round(height * scale))), Image.Resampling.BILINEAR
    )
    window = max(3, round(0.18 * max(small.size)) | 1)  # odd, comfortably wider than a stroke
    page = small.filter(ImageFilter.MinFilter(window)).filter(ImageFilter.GaussianBlur(window / 3))
    page = np.asarray(page.resize((width, height), Image.Resampling.BILINEAR), dtype=np.int16)
    return np.clip(gray.astype(np.int16) - page, 0, 255).astype(np.uint8)


def smooth_for_segmentation(gray: np.ndarray) -> np.ndarray:
    """Light blur (scaled to image size) so isolated noise specks do not become 'ink'."""
    sigma = max(1.0, 0.004 * max(gray.shape))
    return np.asarray(Image.fromarray(gray).filter(ImageFilter.GaussianBlur(sigma)), dtype=np.uint8)


@dataclass
class PreprocessResult:
    """Model input plus every intermediate image, for explanation and debugging."""

    tensor: np.ndarray  # (1, 28, 28, 1) float32, exactly what the model receives
    stages: dict[str, np.ndarray] = field(default_factory=dict)  # uint8 images, in pipeline order
    meta: dict[str, Any] = field(default_factory=dict)


def analyze_gray(
    gray: np.ndarray,
    *,
    min_ink_ratio: float = DEFAULT_MIN_INK_RATIO,
    stretch_contrast: bool = False,
    robust: bool = False,
) -> PreprocessResult:
    """Run the pipeline on an upright grayscale uint8 image and keep every stage.

    ``stretch_contrast`` rescales the stroke so its brightest pixel is 255, as in MNIST. ``robust``
    flattens uneven lighting and smooths noise *only to locate the digit*; the pixels that reach the
    model still come from the original image. Both are off by default here (the original pipeline);
    the API enables them together (see eval/results/pipeline_eval_variants.json).
    """
    stages: dict[str, np.ndarray] = {"grayscale": gray}
    border = np.concatenate((gray[0, :], gray[-1, :], gray[:, 0], gray[:, -1]))
    inverted = float(np.median(border)) >= 127

    oriented = to_light_on_dark(gray)
    stages["oriented"] = oriented
    if robust:
        working = flatten_background(oriented)
        stages["flattened"] = working
        segmentation = smooth_for_segmentation(working)
    else:
        working = segmentation = oriented
    threshold = otsu_threshold(segmentation)
    foreground = segmentation > threshold
    stages["mask"] = foreground.astype(np.uint8) * 255

    runs = column_runs(foreground)
    if not runs:
        raise PreprocessError(422, "No handwritten digit was found. Try a clearer, higher-contrast photo.")

    # Camera shots often contain stray specks/shadows: keep only the run with the most ink.
    left, right = max(runs, key=lambda r: int(foreground[:, r[0] : r[1]].sum()))
    rows = np.flatnonzero(foreground[:, left:right].any(axis=1))
    top, bottom = int(rows[0]), int(rows[-1]) + 1
    mask = foreground[top:bottom, left:right]

    if mask.sum() < foreground.size * min_ink_ratio:
        raise PreprocessError(422, "The digit is too small or faint. Move closer and try again.")

    # Keep original stroke intensity for smoother, MNIST-like edges.
    glyph = np.where(mask, working[top:bottom, left:right], 0).astype(np.uint8)
    if stretch_contrast and glyph.max() > 0:
        glyph = np.rint(glyph.astype(np.float32) * (255.0 / glyph.max())).astype(np.uint8)
    stages["glyph"] = glyph

    trace: dict[str, Any] = {}
    canvas = center_on_canvas(glyph, trace=trace)
    stages["fitted"] = trace["fitted"]
    stages["placed"] = trace["placed"]
    stages["centered"] = np.rint(canvas * 255.0).astype(np.uint8)

    meta = {
        "image_size": [int(gray.shape[0]), int(gray.shape[1])],
        "inverted": bool(inverted),
        "otsu_threshold": int(threshold),
        "bbox": [int(left), int(top), int(right), int(bottom)],
        "ink_ratio": float(mask.sum() / foreground.size),
        "com_shift": [int(trace["shift"][0]), int(trace["shift"][1])],
        "robust": bool(robust),
        "stretch_contrast": bool(stretch_contrast),
    }
    return PreprocessResult(tensor=canvas.reshape(1, 28, 28, 1), stages=stages, meta=meta)


def prepare_from_gray(
    gray: np.ndarray,
    *,
    min_ink_ratio: float = DEFAULT_MIN_INK_RATIO,
    stretch_contrast: bool = False,
    robust: bool = False,
) -> np.ndarray:
    """Upright grayscale uint8 image -> float32 tensor of shape (1, 28, 28, 1)."""
    return analyze_gray(
        gray, min_ink_ratio=min_ink_ratio, stretch_contrast=stretch_contrast, robust=robust
    ).tensor


def prepare_tensor(
    contents: bytes,
    *,
    max_pixels: int = DEFAULT_MAX_IMAGE_PIXELS,
    min_ink_ratio: float = DEFAULT_MIN_INK_RATIO,
    stretch_contrast: bool = False,
    robust: bool = False,
) -> np.ndarray:
    """Encoded image bytes -> model-ready tensor. Raises :class:`PreprocessError`."""
    return prepare_from_gray(
        decode_image(contents, max_pixels),
        min_ink_ratio=min_ink_ratio,
        stretch_contrast=stretch_contrast,
        robust=robust,
    )
