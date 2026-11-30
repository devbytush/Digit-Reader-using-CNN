import numpy as np
import pytest

from digitreader.explain import explanation_payload


def _post(client, data: bytes):
    return client.post("/v1/explain", files={"file": ("d.png", data, "image/png")})


@pytest.fixture(scope="module")
def payload(client, mnist_samples, photo):
    response = _post(client, photo(mnist_samples[5][1]))
    assert response.status_code == 200, response.text
    return response.json()


def test_shapes_match_the_real_architecture(payload):
    assert np.array(payload["input"]).shape == (28, 28)
    assert np.array(payload["conv1"]["kernels"]).shape == (32, 3, 3)
    assert np.array(payload["conv1"]["bias"]).shape == (32,)
    assert np.array(payload["conv1"]["output"]).shape == (32, 26, 26)
    assert np.array(payload["pool1"]["output"]).shape == (32, 13, 13)
    assert np.array(payload["conv2"]["output"]).shape == (64, 11, 11)
    assert np.array(payload["pool2"]["output"]).shape == (64, 5, 5)
    assert len(payload["flatten"]["values"]) == 1600 and len(payload["dense"]["values"]) == 128
    assert len(payload["probabilities"]) == 10
    assert payload["total_params"] == 225034 and len(payload["layers"]) == 8


def test_convolution_recomputed_from_the_payload_matches_the_model(payload):
    """What the browser does: relu(patch . kernel + bias) must equal the model's own conv output."""
    image = np.array(payload["input"])
    kernels, bias = np.array(payload["conv1"]["kernels"]), np.array(payload["conv1"]["bias"])
    model_out = np.array(payload["conv1"]["output"])
    worst = 0.0
    for f in range(32):
        for r in range(26):
            for c in range(26):
                value = max(0.0, float((image[r : r + 3, c : c + 3] * kernels[f]).sum() + bias[f]))
                worst = max(worst, abs(value - model_out[f, r, c]))
    assert worst < 5e-4, worst


def test_max_pooling_recomputed_from_the_payload_is_exact(payload):
    conv1, pool1 = np.array(payload["conv1"]["output"]), np.array(payload["pool1"]["output"])
    recomputed = conv1.reshape(32, 13, 2, 13, 2).max(axis=(2, 4))
    assert np.array_equal(recomputed, pool1)


def test_flatten_is_the_pooled_maps_and_probabilities_agree_with_the_lab(client, payload, mnist_samples, photo):
    pool2 = np.array(payload["pool2"]["output"])  # (64, 5, 5) channel-first
    # Keras flattens (H, W, C), so transpose back before flattening.
    assert np.allclose(pool2.transpose(1, 2, 0).reshape(-1), payload["flatten"]["values"], atol=1e-3)
    lab = client.post("/v1/preprocess", files={"file": ("d.png", photo(mnist_samples[5][1]), "image/png")}).json()
    active = next(p for p in lab["predictions"] if p["active"])
    assert np.allclose(payload["probabilities"], active["probabilities"], atol=1e-4)
    assert lab["tensor"] == payload["input"] or np.allclose(lab["tensor"], payload["input"], atol=1e-4)


def test_errors_match_the_other_endpoints(client):
    assert client.post("/v1/explain", files={"file": ("e.png", b"", "image/png")}).status_code == 400
    assert client.post("/v1/explain", files={"file": ("t.txt", b"hi", "text/plain")}).status_code == 415


def test_unsupported_architecture_is_refused_cleanly():
    with pytest.raises(ValueError):
        explanation_payload(np.zeros((1, 28, 28, 1)), [np.zeros((1, 3))], np.zeros((3, 3, 1, 4)), np.zeros(4))


def test_large_payload_is_gzip_compressed(client, mnist_samples, photo):
    data = photo(mnist_samples[1][1])
    response = client.post(
        "/v1/explain", files={"file": ("d.png", data, "image/png")}, headers={"accept-encoding": "gzip"}
    )
    assert response.headers.get("content-encoding") == "gzip"
    assert len(response.content) > 100_000  # httpx returns the decoded body: the payload really is large
