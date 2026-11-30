// Pure helpers for the Preprocessing Lab (kept free of React so they are easy to test).

export const percent = (p, digits = 1) => `${(p * 100).toFixed(digits)}%`;

/** Grey level (0-255) for a model-input value in [0, 1]; out-of-range values are clamped. */
export const shade = (value) => Math.round(Math.min(1, Math.max(0, Number(value) || 0)) * 255);

/** Move a cell cursor on the 28x28 grid, staying inside it. */
export function moveCursor(cursor, key, size = 28) {
  const delta = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[key];
  if (!delta) return cursor;
  const clamp = (n) => Math.min(size - 1, Math.max(0, n));
  return { row: clamp(cursor.row + delta[0]), col: clamp(cursor.col + delta[1]) };
}

/**
 * Plain-language comparison of the two pipelines. Never claims correctness: the model's confidence
 * is a softmax score, and two pipelines agreeing does not prove the digit is right.
 */
export function compareReadings(predictions) {
  const read = predictions.filter((p) => p.digit !== null && p.digit !== undefined);
  if (read.length === 0) return { kind: "none", text: "Neither pipeline could read this image." };
  if (read.length === 1) {
    const [only] = read;
    return { kind: "one", text: `Only the ${only.mode} pipeline could read this image (it saw a ${only.digit}).` };
  }
  const [a, b] = read;
  if (a.digit === b.digit) return { kind: "agree", text: `Both pipelines read a ${a.digit}.` };
  return {
    kind: "disagree",
    text: `The pipelines disagree: ${a.mode} reads ${a.digit}, ${b.mode} reads ${b.digit}. Preprocessing changed the answer.`,
  };
}
