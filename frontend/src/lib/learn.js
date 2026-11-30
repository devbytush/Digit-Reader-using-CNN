// Pure maths for Learning Mode. The browser recomputes a convolution and a pooling step from the
// model's real weights and activations; these functions are what get checked against the model.

/** One convolution output: relu(sum(patch * kernel) + bias), keeping every intermediate for display. */
export function convAt(input, kernel, bias, row, col) {
  const patch = [];
  const products = [];
  let sum = 0;
  for (let i = 0; i < 3; i += 1) {
    patch.push([]);
    products.push([]);
    for (let j = 0; j < 3; j += 1) {
      const x = input[row + i][col + j];
      const product = x * kernel[i][j];
      patch[i].push(x);
      products[i].push(product);
      sum += product;
    }
  }
  const beforeRelu = sum + bias;
  return { patch, products, sum, beforeRelu, out: Math.max(0, beforeRelu) };
}

/** One 2x2 max-pool output at pooled position (row, col). */
export function poolAt(map, row, col) {
  const window = [
    [map[2 * row][2 * col], map[2 * row][2 * col + 1]],
    [map[2 * row + 1][2 * col], map[2 * row + 1][2 * col + 1]],
  ];
  return { window, out: Math.max(...window.flat()) };
}

/** [min, max] over a 2D array. */
export function extent(grid) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const row of grid) {
    for (const v of row) {
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  return [lo, hi];
}

/** The filter with the most total activation, and where it fires hardest: a good first example. */
export function strongestFilter(conv1Output) {
  let best = { filter: 0, total: -1, row: 0, col: 0 };
  conv1Output.forEach((map, filter) => {
    let total = 0;
    let peak = -Infinity;
    let at = [0, 0];
    map.forEach((line, r) => line.forEach((v, c) => {
      total += v;
      if (v > peak) { peak = v; at = [r, c]; }
    }));
    if (total > best.total) best = { filter, total, row: at[0], col: at[1] };
  });
  return best;
}

export const clampCell = (n, max) => Math.min(max, Math.max(0, n));

/** Sequential ramp for activations, t in [0, 1]: dark to bright blue. */
export function sequentialColor(t) {
  const u = Math.min(1, Math.max(0, t));
  return [Math.round(16 + 95 * u), Math.round(26 + 114 * u), Math.round(44 + 211 * u)];
}

/** Diverging ramp for weights: negative red, zero near-white, positive blue. */
export function divergingColor(value, maxAbs) {
  const t = maxAbs > 0 ? Math.min(1, Math.abs(value) / maxAbs) : 0;
  const fade = (c) => Math.round(245 + (c - 245) * t);
  return value < 0 ? [fade(213), fade(57), fade(31)] : [fade(33), fade(58), fade(160)];
}
