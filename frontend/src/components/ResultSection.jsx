import { useEffect, useRef, useState } from "react";
import { moveCursor, percent, shade } from "../lib/lab";
import { gsap, prefersReducedMotion } from "../lib/smooth";

const CELLS = 28;
const RING = 2 * Math.PI * 46;

function ConfidenceRing({ value }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    setShown(0);
    const id = requestAnimationFrame(() => setShown(value));
    return () => cancelAnimationFrame(id);
  }, [value]);
  return (
    <div className="relative w-28 h-28 shrink-0" role="img" aria-label={`Confidence ${percent(value)}`}>
      <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90" aria-hidden="true">
        <defs>
          <linearGradient id="conf-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="rgb(var(--ink))" />
            <stop offset="100%" stopColor="rgb(var(--violet))" />
          </linearGradient>
        </defs>
        <circle cx="60" cy="60" r="46" fill="none" stroke="rgb(var(--rule))" strokeWidth="9" />
        <circle
          cx="60" cy="60" r="46" fill="none" stroke="url(#conf-grad)" strokeWidth="9" strokeLinecap="round"
          strokeDasharray={RING} strokeDashoffset={RING * (1 - shown)}
          style={{ transition: "stroke-dashoffset 0.9s cubic-bezier(0.3,0.8,0.2,1)" }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">
        <span className="font-mono font-semibold text-lg leading-none">{percent(value, 1)}<span className="block text-[10px] text-muted font-body mt-1">confidence</span></span>
      </div>
    </div>
  );
}

/** The exact 28x28 image the network received, drawn from the API's own tensor. */
function ModelInput({ values }) {
  const ref = useRef(null);
  const [cursor, setCursor] = useState({ row: 14, col: 14 });

  useEffect(() => {
    const ctx = ref.current.getContext("2d");
    for (let y = 0; y < CELLS; y += 1) {
      for (let x = 0; x < CELLS; x += 1) {
        const v = shade(values[y][x]);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x * 6, y * 6, 6, 6);
      }
    }
    ctx.strokeStyle = "#4DE1FF";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cursor.col * 6 + 0.75, cursor.row * 6 + 0.75, 4.5, 4.5);
  }, [values, cursor]);

  const fromPointer = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setCursor({
      col: Math.min(CELLS - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * CELLS))),
      row: Math.min(CELLS - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * CELLS))),
    });
  };

  return (
    <div className="flex flex-col gap-1.5">
      <canvas
        ref={ref} width={CELLS * 6} height={CELLS * 6} tabIndex={0} role="img"
        aria-label="The 28 by 28 image the model received. Use the arrow keys to read pixel values."
        data-testid="model-input-canvas"
        onPointerMove={fromPointer}
        onKeyDown={(e) => { if (e.key.startsWith("Arrow")) { e.preventDefault(); setCursor((c) => moveCursor(c, e.key)); } }}
        className="w-[168px] h-[168px] rounded-xl border border-rule"
        style={{ imageRendering: "pixelated" }}
      />
      <p className="text-[11px] font-mono text-muted" aria-live="polite" data-testid="model-input-readout">
        row {cursor.row + 1}, col {cursor.col + 1}: {Number(values[cursor.row][cursor.col]).toFixed(3)}
      </p>
    </div>
  );
}

export default function ResultSection({ result, loading, error }) {
  const digitRef = useRef(null);

  useEffect(() => {
    if (!result || !digitRef.current || prefersReducedMotion()) return undefined;
    const tween = gsap.fromTo(
      digitRef.current,
      { scale: 0.7, opacity: 0, y: 14 },
      { scale: 1, opacity: 1, y: 0, duration: 0.65, ease: "back.out(1.7)" },
    );
    return () => tween.kill();
  }, [result?.id]);

  return (
    <section className="glass-panel p-5 sm:p-6 min-h-[420px] flex flex-col" aria-labelledby="result-h" aria-live="polite">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 id="result-h" className="font-display font-bold text-xl tracking-tight">Reading</h2>
        {loading && <span className="text-xs font-semibold text-ink animate-pulse-soft" role="status">Reading…</span>}
      </div>

      {error && (
        <div role="alert" className="rounded-2xl border border-stamp/50 bg-stamp/10 p-4 text-sm">
          <p className="font-semibold text-stamp-deep">Could not read that</p>
          <p className="mt-1 text-on-desk/90">{error}</p>
        </div>
      )}

      {!result && !error && !loading && (
        <div className="flex-1 grid place-items-center text-center px-4">
          <div className="max-w-xs">
            <div className="mx-auto mb-4 grid place-items-center w-14 h-14 rounded-2xl border border-rule bg-paper/40 text-ink" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19l7-7 3 3-7 7-3-3zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
              </svg>
            </div>
            <p className="font-display font-semibold text-lg">Nothing read yet</p>
            <p className="mt-1 text-sm text-muted">
              Draw, snap or upload a digit. The reading appears here with the exact 28×28 image the model saw.
            </p>
          </div>
        </div>
      )}

      {loading && !result && (
        <div className="flex-1 flex flex-col gap-4 animate-pulse-soft" aria-hidden="true">
          <div className="h-28 rounded-2xl bg-paper-dim/60" />
          <div className="h-4 w-2/3 rounded bg-paper-dim/60" />
          <div className="h-4 w-1/2 rounded bg-paper-dim/60" />
        </div>
      )}

      {result && (
        <div className="flex flex-col gap-5" data-testid="result">
          <div className="flex items-center gap-5 flex-wrap">
            <div ref={digitRef} className="min-w-[96px]">
              <div className="font-display font-bold text-[6.5rem] leading-[0.9] gradient-text" data-testid="result-digit">{result.digit}</div>
              <div className="mt-1 text-sm font-semibold capitalize text-muted">{result.word}</div>
            </div>
            <ConfidenceRing value={result.confidence} />
          </div>

          {result.warnings.length > 0 && (
            <ul className="flex flex-col gap-1.5">
              {result.warnings.map((w) => (
                <li key={w} className="rounded-xl border border-amber/40 bg-amber/10 px-3 py-2 text-xs text-amber">{w}</li>
              ))}
            </ul>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-[auto_1fr] gap-5 items-start">
            {result.model_input ? (
              <div>
                <h3 className="text-xs font-semibold text-muted mb-1.5">What the model received · real 28×28 input</h3>
                <ModelInput values={result.model_input} />
              </div>
            ) : (
              <p className="text-xs text-muted max-w-[168px]">Restored from history, so the 28×28 input isn't kept. Read it again to see it.</p>
            )}
            <div>
              <h3 className="text-xs font-semibold text-muted mb-1.5">Top predictions</h3>
              <ul className="flex flex-col gap-1.5" data-testid="top-predictions">
                {result.top_predictions.map((c) => (
                  <li key={c.digit} className="flex items-center gap-2 text-xs font-mono">
                    <span className="w-3 text-right font-semibold">{c.digit}</span>
                    <span className="flex-1 h-2 rounded-full bg-paper-dim/70 overflow-hidden" aria-hidden="true">
                      <span className="block h-full rounded-full bg-gradient-to-r from-ink to-violet confidence-fill" style={{ width: `${Math.max(c.probability * 100, 1)}%` }} />
                    </span>
                    <span className="w-14 text-right text-muted">{percent(c.probability)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 flex flex-wrap gap-2 text-[11px]">
                <span className="rounded-full border border-rule px-2.5 py-1 text-muted">source: {result.source}</span>
                <span className="rounded-full border border-rule px-2.5 py-1 text-muted font-mono">{result.ms} ms round trip</span>
              </p>
            </div>
          </div>
          <p className="text-[11px] text-muted">
            Confidence is the model's score, not a guarantee that the digit is correct.
          </p>
        </div>
      )}
    </section>
  );
}
