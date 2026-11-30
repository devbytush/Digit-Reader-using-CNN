import { describe, expect, it } from "vitest";
import { atlasLayout, tileAt } from "./atlas";
import { buildStages, describeStage, layoutFor, stopLabels } from "./networkStages";

describe("atlas layout and hit testing", () => {
  const layout = atlasLayout({ count: 6, mapRows: 4, mapCols: 4, cell: 10, cols: 3, gap: 5 });

  it("computes the canvas size", () => {
    expect(layout.width).toBe(3 * 40 + 2 * 5);
    expect(layout.height).toBe(2 * 40 + 1 * 5);
  });

  it("maps a texture point back to the exact map and cell", () => {
    // v runs bottom-to-top: v near 1 is the top row. Top-left cell of map 0:
    expect(tileAt(layout, 0.001, 0.999)).toEqual({ map: 0, row: 0, col: 0 });
    // Map 1 sits one tile pitch (45px) to the right: x = 45 + 25 -> cell col 2, y = 15 -> cell row 1
    expect(tileAt(layout, (45 + 25) / layout.width, 1 - 15 / layout.height)).toEqual({ map: 1, row: 1, col: 2 });
    // Second row, third column = map 5; its last cell
    expect(tileAt(layout, (2 * 45 + 39) / layout.width, 1 - (45 + 39) / layout.height)).toEqual({ map: 5, row: 3, col: 3 });
  });

  it("returns null over the gaps and outside the texture", () => {
    expect(tileAt(layout, 42 / layout.width, 0.5)).toBeNull(); // inside the 5px vertical gap
    expect(tileAt(layout, 0.5, 1 - 42 / layout.height)).toBeNull(); // inside the horizontal gap
    expect(tileAt(layout, -0.1, 0.5)).toBeNull();
    expect(tileAt(layout, 0.5, 1.2)).toBeNull();
  });

  it("returns null for the empty slots of a partly filled last row", () => {
    const partial = atlasLayout({ count: 5, mapRows: 2, mapCols: 2, cell: 10, cols: 3, gap: 4 });
    expect(tileAt(partial, (2 * 24 + 10) / partial.width, 1 - (24 + 10) / partial.height)).toBeNull();
  });

  it("every cell of every map is reachable and round-trips", () => {
    for (let map = 0; map < layout.count; map += 1) {
      for (let row = 0; row < 4; row += 1) {
        for (let col = 0; col < 4; col += 1) {
          const x = (map % 3) * 45 + col * 10 + 5;
          const y = Math.floor(map / 3) * 45 + row * 10 + 5;
          expect(tileAt(layout, x / layout.width, 1 - y / layout.height)).toEqual({ map, row, col });
        }
      }
    }
  });
});

describe("stages from the real payload shape", () => {
  const zeros = (n, r, c) => Array.from({ length: n }, () => Array.from({ length: r }, () => Array(c).fill(0)));
  const data = {
    input: zeros(1, 28, 28)[0],
    conv1: { output: zeros(32, 26, 26) }, pool1: { output: zeros(32, 13, 13) },
    conv2: { output: zeros(64, 11, 11) }, pool2: { output: zeros(64, 5, 5) },
    flatten: { values: Array(1600).fill(0) }, dense: { values: Array(128).fill(0) },
    probabilities: Array(10).fill(0.1),
    layers: Array.from({ length: 8 }, (_, i) => ({ params: i * 10 })),
  };

  it("builds eight stages in network order with matching map counts", () => {
    const stages = buildStages(data);
    expect(stages.map((s) => s.key)).toEqual(["input", "conv1", "pool1", "conv2", "pool2", "flatten", "dense", "output"]);
    expect(stages[1].maps).toHaveLength(32);
    expect(stages[5].maps[0]).toHaveLength(40);
    expect(stages[5].maps[0][0]).toHaveLength(40);
    expect(stages[6].maps[0]).toHaveLength(8);
    expect(stopLabels(stages)).toHaveLength(9);
  });

  it("describes each stage from the model's own layers", () => {
    const stages = buildStages(data);
    expect(describeStage(stages, 1, data).facts).toBe("32 maps · 26×26");
    expect(describeStage(stages, 1, data).params).toBe(0);
    expect(describeStage(stages, 7, data).params).toBe(70); // output uses layer 7, skipping dropout (6)
    expect(describeStage(stages, 3, data).scaled).toBe(true);
    expect(describeStage(stages, 0, data).scaled).toBe(false);
  });

  it("every map stage has a finite, positive layout (regression: a missing count produced NaN panels)", () => {
    for (const stage of buildStages(data).filter((s) => s.kind === "maps")) {
      const layout = layoutFor(stage);
      for (const key of ["width", "height", "rows", "cols", "tileW", "tileH"]) {
        expect(Number.isFinite(layout[key]) && layout[key] > 0, `${stage.key}.${key}`).toBe(true);
      }
      expect(layout.rows * layout.cols).toBeGreaterThanOrEqual(stage.maps.length);
    }
  });
});
