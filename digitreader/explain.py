"""Real weights and activations for Learning Mode.

Everything returned here comes from the loaded model run on the real preprocessed input. The browser
recomputes a convolution and a pooling step from these numbers and checks them against the model's
own outputs, so the explanation can be verified rather than trusted.
"""

from __future__ import annotations

from typing import Any

import numpy as np

# Layer order Learning Mode understands: Conv -> Pool -> Conv -> Pool -> Flatten -> Dense -> Dropout -> Dense.
_EXPECTED_RANK = [3, 3, 3, 3, 1, 1, 1, 1]


def _maps(array: np.ndarray, decimals: int = 4) -> list[list[list[float]]]:
    """(H, W, C) -> channel-first [C][H][W], rounded for transport."""
    return np.round(np.transpose(array, (2, 0, 1)).astype(np.float64), decimals).tolist()


def _vector(array: np.ndarray, decimals: int = 4) -> list[float]:
    return np.round(array.astype(np.float64), decimals).tolist()


def explanation_payload(
    tensor: np.ndarray,
    outputs: list[np.ndarray],
    conv1_weights: np.ndarray,
    conv1_bias: np.ndarray,
) -> dict[str, Any]:
    """Build the Learning Mode payload. Raises ValueError if the network is not the supported shape."""
    if len(outputs) != len(_EXPECTED_RANK):
        raise ValueError("Learning Mode supports the Conv-Pool-Conv-Pool-Flatten-Dense-Dropout-Dense network only.")
    layers = [np.asarray(o)[0] for o in outputs]
    if [layer.ndim for layer in layers] != _EXPECTED_RANK:
        raise ValueError("Unexpected layer output shapes.")
    conv1, pool1, conv2, pool2, flat, dense, _dropout, probabilities = layers
    if conv1_weights.shape[:3] != (3, 3, 1) or conv1.shape[:2] != (26, 26) or pool1.shape[:2] != (13, 13):
        raise ValueError("Unexpected first-layer geometry.")

    kernels = np.transpose(conv1_weights[:, :, 0, :], (2, 0, 1))  # (filters, 3, 3)
    return {
        "input": np.round(tensor[0, :, :, 0].astype(np.float64), 6).tolist(),
        "conv1": {
            "kernels": np.round(kernels.astype(np.float64), 6).tolist(),
            "bias": _vector(conv1_bias, 6),
            "activation": "relu",
            "output": _maps(conv1),
        },
        "pool1": {"size": 2, "stride": 2, "output": _maps(pool1)},
        "conv2": {"output": _maps(conv2)},
        "pool2": {"output": _maps(pool2)},
        "flatten": {"values": _vector(flat)},
        "dense": {"values": _vector(dense)},
        "probabilities": _vector(probabilities, 6),
    }
