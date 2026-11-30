import { useCallback, useEffect, useRef, useState } from "react";
import { preprocessImage } from "../api";
import ImageDrop from "../components/ImageDrop";
import { compareReadings, moveCursor, percent, shade } from "../lib/lab";

const MAX_BYTES = 10 * 1024 * 1024;
const CELL = 12; // px per model-input pixel in the grid

const MODE_TITLES = {
  original: "Original pipeline",
  robust: "Robust pipeline",
};

function Badge({ children, tone = "real" }) {
  const styles =
    tone === "real"
      ? "bg-ink/10 text-ink-deep border-ink/30"
      : "bg-paper-dim text-muted border-rule";
  return (
    <span className={`text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded border ${styles}`}>
      {children}
    </span>
  );
}

function StageCard({ stage, index }) {
  const small = stage.width <= 28 && stage.height <= 28;
  // Tiny images are enlarged with crisp pixels so individual model pixels stay visible.
  const style = small
    ? { width: stage.width * 4, height: stage.height * 4, imageRendering: "pixelated" }
    : { maxWidth: "100%", height: "auto" };
  return (
    <li className="flex-none w-[200px] sm:w-[220px] flex flex-col gap-2" data-testid="stage-card">
      <div className="flex items-center justify-between gap-2">
        <span className="font-display font-bold text-sm text-ink">
          {index + 1}. {stage.label}
        </span>
        <Badge>real</Badge>
      </div>
      <div className="h-[160px] rounded border border-rule bg-[#0A1128] flex items-center justify-center overflow-hidden">
        <img
          src={stage.image}
          alt={`${stage.label}. ${stage.description}`}
          width={stage.width}
          height={stage.height}
          style={{ ...style, maxHeight: 156 }}
          className="block object-contain"
        />
      </div>
      <p className="text-xs text-muted leading-snug">{stage.description}</p>
      <span className="text-[11px] font-mono text-muted">
        {stage.width}×{stage.height} px
      </span>
    </li>
  );
}

function PixelGrid({ tensor }) {
  const canvasRef = useRef(null);
  const [cursor, setCursor] = useState({ row: 14, col: 14 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    for (let r = 0; r < 28; r += 1) {
      for (let c = 0; c < 28; c += 1) {
        const v = shade(tensor[r][c]);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(c * CELL, r * CELL, CELL, CELL);
      }
    }
    ctx.strokeStyle = "#FF6A4D";
    ctx.lineWidth = 2;
    ctx.strokeRect(cursor.col * CELL + 1, cursor.row * CELL + 1, CELL - 2, CELL - 2);
  }, [tensor, cursor]);

  const fromPointer = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const col = Math.min(27, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * 28)));
    const row = Math.min(27, Math.max(0, Math.floor(((event.clientY - rect.top) / rect.height) * 28)));
    setCursor({ row, col });
  };

  return (
    <div className="flex flex-col gap-2">
      <canvas
        ref={canvasRef}
        width={28 * CELL}
        height={28 * CELL}
        tabIndex={0}
        role="img"
        aria-label="The 28 by 28 model input as grey pixels. Use the arrow keys to read individual pixel values."
        data-testid="pixel-grid"
        onPointerMove={fromPointer}
        onKeyDown={(e) => {
          if (e.key.startsWith("Arrow")) {
            e.preventDefault();
            setCursor((cur) => moveCursor(cur, e.key));
          }
        }}
        className="w-full max-w-[336px] rounded border border-rule focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ imageRendering: "pixelated", aspectRatio: "1 / 1" }}
      />
      <p className="text-xs font-mono text-ink-deep" aria-live="polite" data-testid="pixel-readout">
        row {cursor.row + 1}, column {cursor.col + 1}: {Number(tensor[cursor.row][cursor.col]).toFixed(3)}
      </p>
    </div>
  );
}

function ReadingCard({ prediction }) {
  const title = MODE_TITLES[prediction.mode];
  return (
    <section
      className="rounded border border-rule bg-paper/60 p-4 flex flex-col gap-3"
      aria-label={title}
      data-testid={`reading-${prediction.mode}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-display font-bold text-ink">{title}</h3>
        {prediction.active && <Badge tone="note">used by the API</Badge>}
      </div>
      {prediction.error ? (
        <p className="text-sm text-stamp-deep">Could not read this image: {prediction.error}</p>
      ) : (
        <>
          <div className="flex items-baseline gap-3">
            <span className="font-display font-extrabold text-5xl text-ink-deep" data-testid="digit">
              {prediction.digit}
            </span>
            <span className="text-sm font-mono text-muted">{percent(prediction.confidence)} confidence</span>
          </div>
          <ul className="grid grid-cols-1 gap-1" aria-label="Probability for each digit">
            {prediction.probabilities.map((p, digit) => (
              <li key={digit} className="flex items-center gap-2 text-[11px] font-mono text-muted">
                <span className="w-3 text-right">{digit}</span>
                <span className="flex-1 h-2 rounded bg-paper-dim overflow-hidden" aria-hidden="true">
                  <span
                    className={`block h-full ${digit === prediction.digit ? "bg-ink" : "bg-rule-dim"}`}
                    style={{ width: `${Math.max(p * 100, p > 0 ? 1 : 0)}%` }}
                  />
                </span>
                <span className="w-12 text-right">{percent(p)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Skeleton() {
  return (
    <div className="flex gap-3 overflow-hidden" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex-none w-[200px] h-[240px] rounded bg-paper-dim/70 animate-pulse-soft" />
      ))}
    </div>
  );
}

export default function Lab() {
  const [status, setStatus] = useState("idle"); // idle | loading | done | error
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const analyse = useCallback(async (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file (PNG, JPEG, WebP).");
      setStatus("error");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("That image is larger than 10 MB. Please choose a smaller one.");
      setStatus("error");
      return;
    }
    setStatus("loading");
    setError(null);
    try {
      setData(await preprocessImage(file));
      setStatus("done");
    } catch (err) {
      setError(err.message);
      setStatus("error");
    }
  }, []);

  const comparison = data ? compareReadings(data.predictions) : null;

  return (
    <div className="pt-28 sm:pt-32 flex flex-col gap-6" data-testid="lab">
      <div data-reveal>
        <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight">Preprocessing Lab</h1>
        <p className="mt-3 text-muted max-w-2xl text-[15px] leading-relaxed">
          See what happens to a photo before the model reads it. Every image below is a real intermediate of the
          pipeline, not an illustration. Your image is analysed on the server and is not stored.
        </p>
      </div>

      <div className="glass-panel p-5 sm:p-6 flex flex-col gap-5" data-reveal>
        <ImageDrop id="lab-file" testId="lab-file" onFile={analyse} />

        <div aria-live="polite">
          {status === "loading" && <Skeleton />}
          {status === "error" && (
            <p role="alert" className="text-sm text-stamp-deep font-semibold">{error}</p>
          )}
          {status === "idle" && (
            <p className="text-sm text-muted">
              Nothing analysed yet. Try a photo with uneven lighting or a dark page to see why preprocessing matters.
            </p>
          )}
        </div>

        {status === "done" && data && (
          <>
            <section aria-labelledby="stages-h" className="flex flex-col gap-3">
              <div>
                <h2 id="stages-h" className="font-display font-bold text-xl">
                  The pipeline, step by step
                </h2>
                <p className="text-xs font-mono text-muted">
                  Showing the {data.shown_mode} pipeline · {data.timings_ms.preprocess} ms to prepare,{" "}
                  {data.timings_ms.inference} ms to read
                </p>
              </div>
              <ol className="flex gap-4 overflow-x-auto pb-2 history-scroll" aria-label="Pipeline stages">
                {data.stages.map((stage, i) => (
                  <StageCard key={stage.key} stage={stage} index={i} />
                ))}
              </ol>
            </section>

            <section aria-labelledby="grid-h" className="grid grid-cols-1 md:grid-cols-[auto_1fr] gap-6 items-start">
              <div className="flex flex-col gap-2">
                <h2 id="grid-h" className="font-display font-bold text-xl flex items-center gap-2">
                  What the model receives <Badge>real</Badge>
                </h2>
                <PixelGrid tensor={data.tensor} />
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm self-center">
                {[
                  ["Image size", `${data.meta.image_size[1]}×${data.meta.image_size[0]} px`],
                  ["Inverted", data.meta.inverted ? "yes (dark ink on a light page)" : "no"],
                  ["Otsu threshold", data.meta.otsu_threshold],
                  ["Digit box", data.meta.bbox.join(", ")],
                  ["Ink share", percent(data.meta.ink_ratio, 2)],
                  ["Centring shift", `${data.meta.com_shift[0]}, ${data.meta.com_shift[1]} px`],
                ].map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-muted">{k}</dt>
                    <dd className="font-mono text-ink-deep">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section aria-labelledby="cmp-h" className="flex flex-col gap-3">
              <h2 id="cmp-h" className="font-display font-bold text-xl">How preprocessing changes the reading</h2>
              <p
                className={`text-sm font-semibold ${comparison.kind === "disagree" ? "text-stamp-deep" : "text-ink-deep"}`}
                data-testid="comparison"
              >
                {comparison.text}
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {data.predictions.map((p) => (
                  <ReadingCard key={p.mode} prediction={p} />
                ))}
              </div>
              <p className="text-xs text-muted">
                Confidence is the model's softmax score. It is not a guarantee that the digit is correct, and two
                pipelines agreeing does not prove it either.
              </p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
