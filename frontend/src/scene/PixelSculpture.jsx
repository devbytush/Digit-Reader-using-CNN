import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "../lib/smooth";
import { shade } from "../lib/lab";
import { hasWebGL } from "./webgl";

/** Flat 2D stand-in used when WebGL is unavailable or fails: the same real values, as a heat grid. */
function FlatInput({ values }) {
  const ref = useRef(null);
  useEffect(() => {
    const ctx = ref.current.getContext("2d");
    for (let r = 0; r < 28; r += 1) {
      for (let c = 0; c < 28; c += 1) {
        const v = values ? shade(values[r][c]) : 18 + ((r + c) % 2) * 6;
        ctx.fillStyle = `rgb(${v},${v},${Math.min(255, v + 24)})`;
        ctx.fillRect(c * 8, r * 8, 8, 8);
      }
    }
  }, [values]);
  return <canvas ref={ref} width={224} height={224} className="w-full h-full object-contain" style={{ imageRendering: "pixelated" }} />;
}

/**
 * The 3D glass sculpture of the real 28x28 model input. three.js is loaded lazily (after first paint), the scene
 * pauses when off-screen, honours reduced motion, and falls back to a flat grid without WebGL.
 */
export default function PixelSculpture({ values, className = "" }) {
  const canvasRef = useRef(null);
  const sculptureRef = useRef(null);
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const [status, setStatus] = useState("loading"); // loading | ready | fallback

  useEffect(() => {
    let disposed = false;
    if (!hasWebGL()) {
      setStatus("fallback");
      return undefined;
    }
    import("./sculpture")
      .then((mod) => {
        if (disposed) return;
        sculptureRef.current = mod.createSculpture(canvasRef.current, {
          reducedMotion: prefersReducedMotion(),
          onContextLost: () => setStatus("fallback"),
        });
        sculptureRef.current.setValues(valuesRef.current ?? null);
        setStatus("ready");
      })
      .catch((err) => {
        console.warn("3D scene unavailable, using the flat view.", err);
        if (!disposed) setStatus("fallback");
      });
    return () => {
      disposed = true;
      sculptureRef.current?.dispose();
      sculptureRef.current = null;
    };
  }, []);

  useEffect(() => {
    sculptureRef.current?.setValues(values ?? null);
  }, [values]);

  const real = Boolean(values);
  return (
    <div
      // Callers may position it themselves (e.g. "absolute inset-0"); otherwise it is a relative block.
      className={`${/\b(absolute|fixed|sticky)\b/.test(className) ? "" : "relative"} overflow-hidden ${className}`}
      role="img"
      aria-label={
        real
          ? "A 3D view of the digit as the model received it: taller, brighter columns are stronger pixels."
          : "A decorative 3D preview. Read a digit to see its real model input here."
      }
      data-testid="sculpture"
    >
      {status !== "fallback" && (
        <canvas ref={canvasRef} className={`absolute inset-0 w-full h-full transition-opacity duration-700 ${status === "ready" ? "opacity-100" : "opacity-0"}`} />
      )}
      {status === "fallback" && <FlatInput values={values} />}
      {status === "loading" && <div className="absolute inset-0 animate-pulse-soft bg-paper-dim/30" aria-hidden="true" />}
      <span className="absolute left-3 bottom-3 glass-card !rounded-full px-3 py-1 text-[11px] font-semibold" data-testid="sculpture-label">
        {real ? "Your digit · real 28×28 model input" : "Idle preview · decorative"}
        {status === "fallback" && " · flat view (3D unavailable)"}
      </span>
    </div>
  );
}
