// API layer for the Digit Reader React frontend

const API_URL = import.meta.env.VITE_API_URL || "";

/** POST an image file/blob to /v1/convert and return the parsed response. */
export async function convertImage(blob, { includeInput = false } = {}) {
  const form = new FormData();
  form.append("file", blob, blob.type === "image/png" ? "digit.png" : "digit.jpg");
  const query = includeInput ? "?include_input=true" : "";
  const res = await fetch(`${API_URL}/v1/convert${query}`, { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(typeof data.detail === "string" ? data.detail : "Recognition failed");
    err.status = res.status;
    throw err;
  }
  return data;
}

/** POST a base64 image string to /v1/convert-base64. */
export async function convertBase64(imageData) {
  const res = await fetch(`${API_URL}/v1/convert-base64`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ image: imageData }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(typeof data.detail === "string" ? data.detail : "Recognition failed");
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Liveness check: returns true if the API is ready. */
export async function checkHealth() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    const res = await fetch(`${API_URL}/ready`, { signal: ctrl.signal });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}

/** Server and model metrics. */
export async function getMetrics() {
  const res = await fetch(`${API_URL}/v1/metrics`);
  if (!res.ok) throw new Error("Failed to fetch metrics");
  return res.json();
}

/** Open a WebSocket for real-time drawing recognition. */
export function createDrawSocket(onResult, onError) {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${location.host}/ws/draw`);
  ws.onmessage = (e) => {
    try {
      const data = JSON.parse(e.data);
      if (data.error) onError?.(data.error);
      else onResult?.(data);
    } catch { /* ignore malformed frames */ }
  };
  ws.onerror = () => onError?.("WebSocket connection error");
  return ws;
}

/** Convert a canvas to a Blob. */
export function canvasToBlob(canvas, type = "image/png", quality = 0.92) {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not encode the image"))),
      type,
      quality,
    ),
  );
}

/** POST an image to /v1/preprocess: every real pipeline stage plus both pipelines' readings. */
export async function preprocessImage(file) {
  const form = new FormData();
  form.append("file", file, file.name || "digit.png");
  const res = await fetch(`${API_URL}/v1/preprocess`, { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(typeof data.detail === "string" ? data.detail : "Could not analyse this image");
    err.status = res.status;
    throw err;
  }
  return data;
}

/** POST an image to /v1/explain: the real input, first-layer weights and every layer's activations. */
export async function explainImage(file) {
  const form = new FormData();
  form.append("file", file, file.name || "digit.png");
  const res = await fetch(`${API_URL}/v1/explain`, { method: "POST", body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(typeof data.detail === "string" ? data.detail : "Could not explain this image");
    err.status = res.status;
    throw err;
  }
  return data;
}

let modelInfoPromise = null;

/** Model description (layers, evaluation, gallery). Fetched once and shared by every view. */
export function getModelInfo() {
  if (!modelInfoPromise) {
    modelInfoPromise = fetch(`${API_URL}/v1/model`)
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null)
      .then((data) => {
        if (!data) modelInfoPromise = null; // allow a retry after a failure
        return data;
      });
  }
  return modelInfoPromise;
}

/** Real MNIST test digits shipped with the model (28x28 uint8, base64), for trying the app. */
export async function loadSamples() {
  const data = await getModelInfo();
  return Array.isArray(data?.gallery) ? data.gallery : [];
}

/** Turn a 28x28 sample into an upscaled PNG File (white digit on black, like the model's input). */
export function sampleToFile(sample) {
  const bytes = Uint8Array.from(atob(sample.image), (ch) => ch.charCodeAt(0));
  const small = document.createElement("canvas");
  small.width = 28;
  small.height = 28;
  const sctx = small.getContext("2d");
  const pixels = sctx.createImageData(28, 28);
  for (let i = 0; i < 784; i += 1) {
    pixels.data.set([bytes[i], bytes[i], bytes[i], 255], i * 4);
  }
  sctx.putImageData(pixels, 0, 0);
  const big = document.createElement("canvas");
  big.width = 280;
  big.height = 280;
  const bctx = big.getContext("2d");
  bctx.imageSmoothingEnabled = false;
  bctx.drawImage(small, 0, 0, 280, 280);
  return new Promise((resolve, reject) =>
    big.toBlob(
      (blob) => (blob ? resolve(new File([blob], `sample-${sample.digit}.png`, { type: "image/png" })) : reject(new Error("encode failed"))),
      "image/png",
    ),
  );
}
