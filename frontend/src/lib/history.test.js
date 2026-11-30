import { describe, expect, it } from "vitest";
import { MAX_ENTRIES, STORAGE_KEY, clearHistory, loadHistory, sanitizeReading, saveHistory } from "./history";

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  };
}

const reading = (digit, extra = {}) => ({
  id: digit, digit, text: String(digit), word: "x", confidence: 0.9,
  top_predictions: [{ digit, probability: 0.9 }], warnings: [], source: "Drawing", ms: 12, ...extra,
});

describe("history", () => {
  it("round-trips readings", () => {
    const storage = memoryStorage();
    expect(saveHistory([reading(3), reading(7)], storage)).toBe(true);
    expect(loadHistory(storage).map((r) => r.digit)).toEqual([3, 7]);
  });

  it("caps the number of entries", () => {
    const storage = memoryStorage();
    saveHistory(Array.from({ length: 30 }, (_, i) => reading(i % 10, { id: i })), storage);
    expect(loadHistory(storage)).toHaveLength(MAX_ENTRIES);
  });

  it("survives corrupted or hostile storage", () => {
    for (const raw of ["not json", "{}", "null", "123", '[{"digit": 99, "confidence": 0.5}]', '[null, 1, "x"]']) {
      expect(loadHistory(memoryStorage({ [STORAGE_KEY]: raw }))).toEqual([]);
    }
  });

  it("drops invalid entries but keeps valid ones", () => {
    const raw = JSON.stringify([reading(4), { digit: 4, confidence: 7 }, reading(5)]);
    expect(loadHistory(memoryStorage({ [STORAGE_KEY]: raw })).map((r) => r.digit)).toEqual([4, 5]);
  });

  it("strips unknown fields so nothing unexpected is rendered", () => {
    const clean = sanitizeReading({ ...reading(2), image: "data:image/png;base64,AAAA", html: "<b>x</b>" });
    expect(clean).not.toHaveProperty("image");
    expect(clean).not.toHaveProperty("html");
  });

  it("works when storage is unavailable or throws", () => {
    expect(loadHistory(null)).toEqual([]);
    expect(saveHistory([reading(1)], null)).toBe(false);
    const throwing = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("blocked"); } };
    expect(loadHistory(throwing)).toEqual([]);
    expect(saveHistory([reading(1)], throwing)).toBe(false);
    expect(() => clearHistory(throwing)).not.toThrow();
  });

  it("clears", () => {
    const storage = memoryStorage();
    saveHistory([reading(1)], storage);
    clearHistory(storage);
    expect(loadHistory(storage)).toEqual([]);
  });

  it("never persists the 28x28 model input or other extra fields", () => {
    const storage = memoryStorage();
    saveHistory([{ ...reading(6), model_input: [[0.1, 0.2]], image: "data:image/png;base64,AAAA" }], storage);
    const raw = storage.getItem(STORAGE_KEY);
    expect(raw).not.toMatch(/model_input|image|data:/);
    expect(loadHistory(storage)[0].digit).toBe(6);
  });
});
