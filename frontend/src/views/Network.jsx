import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { explainImage, loadSamples, sampleToFile } from "../api";
import Heatmap from "../components/Heatmap";
import ImageDrop from "../components/ImageDrop";
import { extent, sequentialColor } from "../lib/learn";
import { ScrollTrigger, prefersReducedMotion, scrollToY } from "../lib/smooth";
import { buildStages, describeStage, stopLabels } from "../scene/networkStages";
import { hasWebGL } from "../scene/webgl";

const TOP = 88; // px: sits just under the floating header
const SEGMENT_VH = 55; // scroll distance per stage
const MAX_BYTES = 10 * 1024 * 1024;
const STAGE_HEIGHT = "max(460px, calc(100vh - 110px))";

function FlatStage({ stage }) {
  if (stage.kind === "bars") {
    return (
      <ul className="flex flex-col gap-1 text-[11px] font-mono" aria-label="Probability for each digit">
        {stage.values.map((p, d) => (
          <li key={d} className="flex items-center gap-2"><span className="w-3 text-right">{d}</span>
            <span className="flex-1 h-2 rounded-full bg-paper-dim/70 overflow-hidden"><span className="block h-full bg-gradient-to-r from-ink to-violet" style={{ width: `${Math.max(p * 100, 1)}%` }} /></span>
            <span className="w-12 text-right text-muted">{(p * 100).toFixed(1)}%</span></li>
        ))}
      </ul>
    );
  }
  const shown = stage.maps.slice(0, 8);
  return (
    <div className="flex flex-wrap gap-1.5">
      {shown.map((map, i) => {
        const [lo, hi] = extent(map);
        const color = (v) => sequentialColor(hi > lo ? (v - lo) / (hi - lo) : 0);
        const cell = Math.max(2, Math.floor(56 / Math.max(map.length, map[0].length)));
        return <Heatmap key={i} values={map} cell={cell} color={color} label={`${stage.title}, map ${i + 1}`} />;
      })}
      {stage.maps.length > shown.length && <span className="self-center text-xs text-muted">+{stage.maps.length - shown.length} more maps</span>}
    </div>
  );
}

export default function Network() {
  const [status, setStatus] = useState("loading"); // loading | done | error
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [samples, setSamples] = useState([]);
  const [active, setActive] = useState(0);
  const [hover, setHover] = useState(null);
  const [gl, setGl] = useState("loading"); // loading | ready | fallback

  const canvasRef = useRef(null);
  const trackRef = useRef(null);
  const stageRef = useRef(null);
  const sceneRef = useRef(null);
  const progressRef = useRef(0);

  const analyse = useCallback(async (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("Please choose an image file (PNG, JPEG, WebP)."); setStatus("error"); return; }
    if (file.size > MAX_BYTES) { setError("That image is larger than 10 MB. Please choose a smaller one."); setStatus("error"); return; }
    setStatus("loading");
    setError(null);
    try {
      setData(await explainImage(file));
      setStatus("done");
    } catch (err) {
      setError(err.message);
      setStatus("error");
    }
  }, []);

  // Start with a real MNIST test digit so the page is never empty.
  useEffect(() => {
    let live = true;
    loadSamples().then(async (items) => {
      if (!live) return;
      setSamples(items);
      const first = items.find((s) => s.digit === 7) ?? items[0];
      if (first) analyse(await sampleToFile(first));
      else { setError("The API is not reachable, so there is no network to show yet."); setStatus("error"); }
    });
    return () => { live = false; };
  }, [analyse]);

  const stages = useMemo(() => (data ? buildStages(data) : []), [data]);
  const labels = useMemo(() => (data ? stopLabels(stages) : []), [data, stages]);
  const lastStop = Math.max(1, labels.length - 1);

  const goTo = useCallback((stop) => {
    const track = trackRef.current;
    const stage = stageRef.current;
    if (!track || !stage) return;
    const p = Math.min(lastStop, Math.max(0, stop)) / lastStop;
    const trackTop = track.getBoundingClientRect().top + window.scrollY - TOP;
    scrollToY(trackTop + p * (track.offsetHeight - stage.offsetHeight));
  }, [lastStop]);

  // Create (and always dispose) the 3D scene whenever the data changes.
  useEffect(() => {
    if (!data || !canvasRef.current) return undefined;
    if (!hasWebGL()) { setGl("fallback"); return undefined; }
    let disposed = false;
    let scene = null;
    setGl("loading");
    import("../scene/networkScene")
      .then((mod) => {
        if (disposed) return;
        scene = mod.createNetworkScene(canvasRef.current, data, {
          reducedMotion: prefersReducedMotion(),
          onHover: setHover,
          onActive: setActive,
          onPick: (stop) => goTo(stop),
          onContextLost: () => setGl("fallback"),
        });
        sceneRef.current = scene;
        scene.setProgress(progressRef.current);
        setGl("ready");
      })
      .catch((err) => { console.warn("3D network unavailable, using the flat view.", err); if (!disposed) setGl("fallback"); });
    return () => { disposed = true; scene?.dispose(); sceneRef.current = null; setHover(null); };
  }, [data, goTo]);

  // Scroll position -> camera progress. Lenis feeds ScrollTrigger, so this stays in sync with smooth scrolling.
  useEffect(() => {
    if (!data || gl === "fallback" || !trackRef.current) return undefined;
    const st = ScrollTrigger.create({
      trigger: trackRef.current,
      start: `top top+=${TOP}`,
      end: () => `bottom top+=${TOP + (stageRef.current?.offsetHeight ?? 0)}`,
      invalidateOnRefresh: true,
      onUpdate: (self) => { progressRef.current = self.progress; sceneRef.current?.setProgress(self.progress); },
    });
    progressRef.current = st.progress;
    ScrollTrigger.refresh();
    return () => st.kill();
  }, [data, gl]);

  const card = data && active > 0 ? describeStage(stages, active - 1, data) : null;
  const onKeyDown = (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") { e.preventDefault(); goTo(active + 1); }
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") { e.preventDefault(); goTo(active - 1); }
  };

  return (
    <div className="pt-28 sm:pt-32 flex flex-col gap-6" data-testid="network">
      <div data-reveal>
        <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight">The network, in 3D</h1>
        <p className="mt-3 text-muted max-w-2xl text-[15px] leading-relaxed">
          Scroll to fly through the real network, layer by layer. Every panel is painted from the activations this digit
          produced in the loaded model. Hover a panel (or tap it on a touch screen) to read the exact value under your cursor or finger.
        </p>
      </div>

      <div className="glass-panel p-5 flex flex-col gap-3" data-reveal>
        <ImageDrop id="net-file" testId="net-file" onFile={analyse} title="Choose a photo to run through the network" />
        {samples.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Real MNIST sample digits">
            <span className="text-sm text-muted">Or try a real MNIST test digit:</span>
            {samples.map((s) => (
              <button key={s.digit} type="button" data-testid={`net-sample-${s.digit}`} aria-label={`Try a real sample of the digit ${s.digit}`}
                onClick={async () => analyse(await sampleToFile(s))} className="btn !w-9 !h-9 !p-0 font-display">{s.digit}</button>
            ))}
          </div>
        )}
        <div aria-live="polite">
          {status === "loading" && <p className="text-sm text-muted animate-pulse-soft">Running the network…</p>}
          {status === "error" && <p role="alert" className="text-sm text-stamp-deep font-semibold">{error}</p>}
        </div>
      </div>

      {data && gl !== "fallback" && (
        <div ref={trackRef} style={{ height: `calc(${STAGE_HEIGHT} + ${lastStop * SEGMENT_VH}vh)` }} data-testid="track">
          <div ref={stageRef} className="sticky glass-panel overflow-hidden" style={{ top: TOP, height: STAGE_HEIGHT }}
            tabIndex={0} onKeyDown={onKeyDown}
            aria-label="3D network explorer. Use the arrow keys, the buttons, or scroll to move between layers.">
            <canvas ref={canvasRef} data-testid="network-canvas" className={`absolute inset-0 w-full h-full transition-opacity duration-700 ${gl === "ready" ? "opacity-100" : "opacity-0"}`}
              role="img" aria-label="Interactive 3D view of the network. A text summary follows below." />
            {gl === "loading" && <div className="absolute inset-0 grid place-items-center text-sm text-muted animate-pulse-soft" role="status">Building the 3D view…</div>}

            <div className="absolute left-3 top-3 right-3 sm:right-auto sm:w-[320px] glass-card p-4 pointer-events-none" data-testid="stage-card">
              <p className="text-[11px] font-mono text-muted">{active === 0 ? "Overview" : `Stage ${active} of ${lastStop}`}</p>
              <h2 className="font-display font-bold text-lg leading-tight">{card ? card.title : "The whole network, left to right"}</h2>
              {card ? (
                <>
                  <p className="mt-1 text-xs font-mono text-ink">{card.facts}{card.params ? ` · ${card.params.toLocaleString()} params` : ""}</p>
                  <p className="mt-1.5 text-xs text-muted leading-snug">{card.role}</p>
                  {card.scaled && <p className="mt-1.5 text-[11px] text-muted">Each map is scaled to its own range for display.</p>}
                </>
              ) : (
                <p className="mt-1.5 text-xs text-muted leading-snug">Eight stages, each a glass panel painted with real activations. Scroll down to fly in.</p>
              )}
            </div>

            {hover && (
              <div role="tooltip" data-testid="hover-tip" className="absolute z-10 glass-card px-3 py-2 text-xs font-mono pointer-events-none whitespace-nowrap"
                style={{ left: Math.max(8, Math.min(hover.x + 14, (stageRef.current?.clientWidth ?? 600) - 250)), top: Math.max(8, hover.y + 14) }}>
                {hover.digit !== undefined
                  ? <>digit {hover.digit}: {(hover.value * 100).toFixed(2)}%</>
                  : <>{hover.title}{hover.count > 1 ? ` · map ${hover.map + 1}/${hover.count}` : ""} · row {hover.row + 1}, col {hover.col + 1}
                    <br /><span data-testid="hover-value">{hover.value.toFixed(4)}</span> <span className="text-muted">(range {hover.range[0].toFixed(2)} to {hover.range[1].toFixed(2)})</span></>}
              </div>
            )}

            <div className="absolute left-3 right-3 bottom-3 flex items-center gap-2">
              <button type="button" className="btn !p-0 !w-10 !h-10 shrink-0" aria-label="Previous stage" disabled={active === 0} onClick={() => goTo(active - 1)}>←</button>
              <ol className="flex-1 flex gap-1.5 overflow-x-auto history-scroll glass-nav px-2 py-1.5" aria-label="Stages" data-lenis-prevent>
                {labels.map((label, i) => (
                  <li key={label} className="shrink-0">
                    <button type="button" onClick={() => goTo(i)} aria-current={active === i ? "step" : undefined} data-testid={`stop-${i}`}
                      className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors ${active === i ? "bg-gradient-to-r from-ink to-violet text-paper" : "text-muted hover:text-on-desk"}`}>{label}</button>
                  </li>
                ))}
              </ol>
              <button type="button" className="btn !p-0 !w-10 !h-10 shrink-0" aria-label="Next stage" disabled={active === lastStop} onClick={() => goTo(active + 1)}>→</button>
            </div>
            <span className="sr-only" role="status" data-testid="stage-live">{active === 0 ? "Overview" : `Stage ${active}: ${card?.title}`}</span>
          </div>
        </div>
      )}

      {data && gl === "fallback" && (
        <section className="glass-panel p-5 flex flex-col gap-4" aria-labelledby="flat-h" data-testid="flat-network">
          <h2 id="flat-h" className="font-display font-bold text-xl">Network stages (flat view)</h2>
          <p className="text-sm text-muted">3D isn't available on this device, so here are the same real activations as flat maps.</p>
          {stages.map((stage, i) => (
            <div key={stage.key} className="glass-card p-4">
              <h3 className="font-display font-bold">{describeStage(stages, i, data).title} <span className="font-mono text-xs font-normal text-muted">{describeStage(stages, i, data).facts}</span></h3>
              <div className="mt-2"><FlatStage stage={stage} /></div>
            </div>
          ))}
        </section>
      )}

      {data && (
        <details className="glass-card p-5 text-sm" data-testid="text-summary">
          <summary className="cursor-pointer font-display font-bold text-base">Network summary as text</summary>
          <ol className="mt-3 flex flex-col gap-2">
            {stages.map((stage, i) => {
              const d = describeStage(stages, i, data);
              return (<li key={stage.key}><span className="font-semibold">{d.title}</span> <span className="font-mono text-xs text-muted">{d.facts}{d.params ? ` · ${d.params.toLocaleString()} params` : ""}</span><br /><span className="text-muted">{d.role}</span></li>);
            })}
          </ol>
          <p className="mt-3 text-xs text-muted">The dropout layer between the last two layers does nothing when reading. The faint lines between panels are decorative; the panels themselves are real activations.</p>
        </details>
      )}
    </div>
  );
}
