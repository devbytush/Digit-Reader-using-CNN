import { useEffect, useRef } from "react";
import { clampCell } from "../lib/learn";

/**
 * A grid of numbers drawn as coloured cells. Optionally interactive: click/drag to pick a cell, or use the
 * arrow keys. `highlight` outlines a rectangle of cells (the window currently being calculated).
 */
export default function Heatmap({
  values,
  cell = 10,
  color,
  highlight = null,
  onPick = null,
  step = 1,
  label,
  testId,
}) {
  const ref = useRef(null);
  const rows = values.length;
  const cols = values[0].length;

  useEffect(() => {
    const ctx = ref.current.getContext("2d");
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const [R, G, B] = color(values[r][c]);
        ctx.fillStyle = `rgb(${R},${G},${B})`;
        ctx.fillRect(c * cell, r * cell, cell, cell);
      }
    }
    if (highlight) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#FF6A4D";
      ctx.strokeRect(highlight.col * cell + 1, highlight.row * cell + 1, highlight.w * cell - 2, highlight.h * cell - 2);
    }
  }, [values, cell, color, highlight, rows, cols]);

  // The window can only sit on multiples of `step` (a 2x2 pooling window moves in 2s).
  const limitR = Math.floor((rows - (highlight?.h ?? 1)) / step) * step;
  const limitC = Math.floor((cols - (highlight?.w ?? 1)) / step) * step;
  const pick = (event) => {
    if (!onPick) return;
    const box = event.currentTarget.getBoundingClientRect();
    const hw = highlight?.w ?? 1;
    const hh = highlight?.h ?? 1;
    // Centre the window on the pointer so it feels like dragging the filter itself.
    const col = Math.floor(((event.clientX - box.left) / box.width) * cols - (hw - 1) / 2);
    const row = Math.floor(((event.clientY - box.top) / box.height) * rows - (hh - 1) / 2);
    onPick(clampCell(Math.floor(row / step) * step, limitR), clampCell(Math.floor(col / step) * step, limitC));
  };
  const onKeyDown = (event) => {
    if (!onPick || !highlight) return;
    const move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key];
    if (!move) return;
    event.preventDefault();
    onPick(
      clampCell(highlight.row + move[0] * step, limitR),
      clampCell(highlight.col + move[1] * step, limitC),
    );
  };

  return (
    <canvas
      ref={ref}
      width={cols * cell}
      height={rows * cell}
      role="img"
      aria-label={label}
      tabIndex={onPick ? 0 : undefined}
      data-testid={testId}
      onPointerDown={onPick ? (e) => { e.currentTarget.setPointerCapture?.(e.pointerId); pick(e); } : undefined}
      onPointerMove={onPick ? (e) => { if (e.buttons === 1) pick(e); } : undefined}
      onKeyDown={onKeyDown}
      className={`rounded border border-rule max-w-full ${
        onPick ? "cursor-crosshair touch-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" : ""
      }`}
      style={{ imageRendering: "pixelated", width: cols * cell, height: "auto", aspectRatio: `${cols} / ${rows}` }}
    />
  );
}
