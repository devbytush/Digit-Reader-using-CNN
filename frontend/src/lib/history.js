// Client-side reading history. Stored in this browser only: no server round trip, and no
// images are kept, only the digit, confidence and small metadata. Everything read back from
// storage is validated, because localStorage can be edited or corrupted.

export const STORAGE_KEY = "digitreader.history.v1";
export const MAX_ENTRIES = 12;

function sanitizeCandidate(c) {
  if (!c || typeof c !== "object") return null;
  const ok =
    Number.isInteger(c.digit) && c.digit >= 0 && c.digit <= 9 &&
    typeof c.probability === "number" && c.probability >= 0 && c.probability <= 1;
  return ok ? { digit: c.digit, probability: c.probability } : null;
}

/** Return a clean reading, or null if the entry is not a valid reading. */
export function sanitizeReading(entry) {
  if (!entry || typeof entry !== "object") return null;
  const { digit, confidence } = entry;
  if (!Number.isInteger(digit) || digit < 0 || digit > 9) return null;
  if (typeof confidence !== "number" || !(confidence >= 0 && confidence <= 1)) return null;
  return {
    id: Number.isFinite(entry.id) ? entry.id : Date.now(),
    digit,
    text: String(digit),
    word: typeof entry.word === "string" ? entry.word.slice(0, 20) : "",
    confidence,
    top_predictions: (Array.isArray(entry.top_predictions) ? entry.top_predictions : [])
      .map(sanitizeCandidate).filter(Boolean).slice(0, 3),
    warnings: (Array.isArray(entry.warnings) ? entry.warnings : [])
      .filter((w) => typeof w === "string").map((w) => w.slice(0, 200)).slice(0, 5),
    source: typeof entry.source === "string" ? entry.source.slice(0, 20) : "",
    ms: Number.isFinite(entry.ms) ? entry.ms : 0,
  };
}

/** localStorage can throw (private mode, blocked cookies), so never assume it exists. */
export function defaultStorage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadHistory(storage = defaultStorage()) {
  if (!storage) return [];
  try {
    const parsed = JSON.parse(storage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeReading).filter(Boolean).slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

export function saveHistory(readings, storage = defaultStorage()) {
  if (!storage) return false;
  try {
    // Sanitize on the way out too: a reading may carry extra fields (like the 28x28 model input)
    // that must never be persisted.
    const clean = readings.map(sanitizeReading).filter(Boolean).slice(0, MAX_ENTRIES);
    storage.setItem(STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false; // quota exceeded or storage disabled: history simply stays in memory
  }
}

export function clearHistory(storage = defaultStorage()) {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    /* nothing to do */
  }
}
