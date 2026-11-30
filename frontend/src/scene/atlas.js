// Pure layout maths for "atlas" textures: many small maps tiled into one canvas.
// Keeping this free of three.js lets us test that a 3D hover point maps back to the exact real activation.
import { extent, sequentialColor } from "../lib/learn";

/** Tile `count` maps of (mapRows x mapCols) cells, `cols` per row, `cell` px per cell and `gap` px between tiles. */
export function atlasLayout({ count, mapRows, mapCols, cell, cols, gap }) {
  const rows = Math.ceil(count / cols);
  const tileW = mapCols * cell;
  const tileH = mapRows * cell;
  const usedCols = Math.min(cols, count);
  return {
    count, mapRows, mapCols, cell, cols: usedCols, rows, gap, tileW, tileH,
    width: usedCols * tileW + (usedCols - 1) * gap,
    height: rows * tileH + (rows - 1) * gap,
  };
}

/**
 * Which map and cell lies under texture coordinate (u, v)? v runs bottom-to-top (three.js), canvas y top-to-bottom.
 * Returns null over a gap or outside the tiles.
 */
export function tileAt(layout, u, v) {
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  const px = u * layout.width;
  const py = (1 - v) * layout.height;
  const pitchX = layout.tileW + layout.gap;
  const pitchY = layout.tileH + layout.gap;
  const col = Math.min(layout.cols - 1, Math.floor(px / pitchX));
  const row = Math.min(layout.rows - 1, Math.floor(py / pitchY));
  const inX = px - col * pitchX;
  const inY = py - row * pitchY;
  if (inX >= layout.tileW || inY >= layout.tileH) return null;
  const map = row * layout.cols + col;
  if (map >= layout.count) return null;
  return {
    map,
    row: Math.min(layout.mapRows - 1, Math.floor(inY / layout.cell)),
    col: Math.min(layout.mapCols - 1, Math.floor(inX / layout.cell)),
  };
}

const gray = (t) => {
  const s = Math.round(Math.min(1, Math.max(0, t)) * 255);
  return [s, s, s];
};

/** Paint every map into a 2D context. Each map is scaled to its own range so faint maps stay visible. */
export function paintAtlas(ctx, layout, maps, { grayscale = false } = {}) {
  const ranges = [];
  maps.forEach((map, index) => {
    const [lo, hi] = extent(map);
    ranges.push([lo, hi]);
    const x0 = (index % layout.cols) * (layout.tileW + layout.gap);
    const y0 = Math.floor(index / layout.cols) * (layout.tileH + layout.gap);
    for (let r = 0; r < layout.mapRows; r += 1) {
      for (let c = 0; c < layout.mapCols; c += 1) {
        const t = hi > lo ? (map[r][c] - lo) / (hi - lo) : 0;
        const [R, G, B] = grayscale ? gray(map[r][c]) : sequentialColor(t);
        ctx.fillStyle = `rgb(${R},${G},${B})`;
        ctx.fillRect(x0 + c * layout.cell, y0 + r * layout.cell, layout.cell, layout.cell);
      }
    }
  });
  return ranges;
}
