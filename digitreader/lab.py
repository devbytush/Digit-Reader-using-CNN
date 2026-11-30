"""Turn a :class:`PreprocessResult` into the JSON the Preprocessing Lab displays.

Every image here is a real intermediate of the production pipeline (``analyze_gray``), not an
illustration. Only the short descriptions are prose, and they quote the real parameters.
"""

from __future__ import annotations

import base64
from io import BytesIO
from typing import Any

import numpy as np
from PIL import Image

from .preprocessing import PreprocessResult

MAX_DISPLAY_SIDE = 280


def _data_uri(array: np.ndarray, *, crisp: bool) -> tuple[str, int, int]:
    """PNG data URI; large images are downscaled for display only (crisp = nearest-neighbour)."""
    image = Image.fromarray(array)
    longest = max(image.size)
    if longest > MAX_DISPLAY_SIDE:
        scale = MAX_DISPLAY_SIDE / longest
        size = (max(1, round(image.width * scale)), max(1, round(image.height * scale)))
        image = image.resize(size, Image.Resampling.NEAREST if crisp else Image.Resampling.LANCZOS)
    buffer = BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buffer.getvalue()).decode(), image.width, image.height


def _describe(key: str, meta: dict[str, Any]) -> tuple[str, str]:
    if key == "grayscale":
        return "Grayscale upload", "Your upload after EXIF rotation, with transparency flattened onto white."
    if key == "oriented":
        text = (
            "A bright page border was detected, so the image was inverted: MNIST digits are bright on dark."
            if meta["inverted"]
            else "Already bright on dark, so no inversion was needed."
        )
        return "Bright ink on dark", text
    if key == "flattened":
        return (
            "Lighting flattened",
            "Slowly varying brightness is estimated and subtracted so a shadow is not mistaken for ink.",
        )
    if key == "mask":
        smoothing = " after light smoothing" if meta["robust"] else ""
        return (
            "Ink mask",
            f"Pixels above Otsu threshold {meta['otsu_threshold']}{smoothing}. "
            "Used only to locate the digit; it is not given to the model.",
        )
    if key == "glyph":
        stretch = ", rescaled so the brightest stroke pixel is 255" if meta["stretch_contrast"] else ""
        return "Cropped digit", f"The digit cut to its bounding box, keeping original pixel intensities{stretch}."
    if key == "fitted":
        return "Fitted to 20 px", "Resized so the longer side is 20 px (Lanczos), as MNIST digits were prepared."
    if key == "placed":
        return "Placed on 28×28", "Put in the middle of a 28×28 canvas."
    dy, dx = meta["com_shift"]
    return (
        "Model input",
        f"Shifted by ({dy}, {dx}) px so the centre of mass sits at the middle. "
        "This 28×28 image is exactly what the model receives.",
    )


def build_stages(result: PreprocessResult) -> list[dict[str, Any]]:
    stages = []
    for key, array in result.stages.items():
        uri, width, height = _data_uri(array, crisp=key == "mask")
        label, description = _describe(key, result.meta)
        stages.append(
            {
                "key": key,
                "label": label,
                "description": description,
                "width": width,
                "height": height,
                "image": uri,
                "provenance": "pipeline",
            }
        )
    return stages


def tensor_rows(result: PreprocessResult) -> list[list[float]]:
    """The 28x28 model input, rounded for transport."""
    return np.round(result.tensor[0, :, :, 0].astype(np.float64), 4).tolist()
