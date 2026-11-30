import { describe, expect, it } from "vitest";
import { clampCell, convAt, divergingColor, extent, poolAt, sequentialColor, strongestFilter } from "./learn";

describe("convAt", () => {
  const input = Array.from({ length: 5 }, (_, r) => Array.from({ length: 5 }, (_, c) => r * 5 + c));
  const identity = [[0, 0, 0], [0, 1, 0], [0, 0, 0]];

  it("an identity kernel copies the centre pixel", () => {
    expect(convAt(input, identity, 0, 1, 1).out).toBe(input[2][2]);
  });

  it("sums the nine products and adds the bias", () => {
    const ones = [[1, 1, 1], [1, 1, 1], [1, 1, 1]];
    const r = convAt(input, ones, 0.5, 0, 0);
    expect(r.sum).toBe(0 + 1 + 2 + 5 + 6 + 7 + 10 + 11 + 12);
    expect(r.beforeRelu).toBe(r.sum + 0.5);
    expect(r.products[1][1]).toBe(6);
  });

  it("ReLU clamps negatives to zero but keeps the pre-activation", () => {
    const negative = [[-1, -1, -1], [-1, -1, -1], [-1, -1, -1]];
    const r = convAt(input, negative, 0, 2, 2);
    expect(r.beforeRelu).toBeLessThan(0);
    expect(r.out).toBe(0);
  });
});

describe("poolAt", () => {
  const map = [[1, 5, 2, 0], [3, 4, 9, 1], [0, 0, 7, 7], [2, 8, 6, 6]];
  it("takes the maximum of each 2x2 block", () => {
    expect(poolAt(map, 0, 0).out).toBe(5);
    expect(poolAt(map, 0, 1).out).toBe(9);
    expect(poolAt(map, 1, 0).out).toBe(8);
    expect(poolAt(map, 1, 1).out).toBe(7);
    expect(poolAt(map, 0, 1).window).toEqual([[2, 0], [9, 1]]);
  });
});

describe("helpers", () => {
  it("finds extent, the strongest filter and its peak", () => {
    expect(extent([[1, -2], [3, 0]])).toEqual([-2, 3]);
    const maps = [[[0, 0], [0, 1]], [[0, 5], [2, 0]]];
    expect(strongestFilter(maps)).toEqual({ filter: 1, total: 7, row: 0, col: 1 });
  });

  it("clamps cells and keeps colours in range", () => {
    expect(clampCell(-3, 25)).toBe(0);
    expect(clampCell(99, 25)).toBe(25);
    for (const t of [-1, 0, 0.5, 1, 7]) {
      expect(sequentialColor(t).every((c) => c >= 0 && c <= 255)).toBe(true);
    }
    expect(divergingColor(-1, 1)).not.toEqual(divergingColor(1, 1));
    expect(divergingColor(0, 1)).toEqual(divergingColor(0, 0));
  });
});
