import { useCallback, useEffect, useMemo, useState } from "react";
import { explainImage, loadSamples, sampleToFile } from "../api";
import Heatmap from "../components/Heatmap";
import ImageDrop from "../components/ImageDrop";
import { percent, shade } from "../lib/lab";
import { clampCell, convAt, divergingColor, extent, poolAt, sequentialColor, strongestFilter } from "../lib/learn";

const MAX_BYTES = 10 * 1024 * 1024;
const TOLERANCE = 5e-4; // rounding in the transported numbers (see tests/test_explain.py)

const gray = (v) => {
  const s = shade(v);
  return [s, s, s];
};

const ROLES = {
  Conv2D: "Slides small learned filters over the image; each filter responds to one kind of local pattern.",
  MaxPooling2D: "Keeps only the strongest response in every 2×2 block, shrinking the maps.",
  Flatten: "Lays every pooled map end to end as one long list of numbers.",
  Dense: "Mixes all of those numbers together to score what it has seen.",
  Dropout: "Randomly switches units off while training. It does nothing when reading.",
};

function Badge({ children, tone = "real" }) {
  const styles = tone === "real" ? "bg-ink/10 text-ink-deep border-ink/30" : "bg-paper-dim text-ink-deep border-rule";
  return (
    <span className={`text-[10px] font-mono uppercase tracking-wide px-1.5 py-0.5 rounded border ${styles}`}>
      {children}
    </span>
  );
}

function Section({ id, step, title, badges, children }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 border-t border-rule pt-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={id} className="font-display font-bold text-xl">
          {step && <span className="text-stamp mr-2">{step}</span>}
          {title}
        </h2>
        {badges}
      </div>
      {children}
    </section>
  );
}

/** A small read-only map, scaled to its own range so faint maps are still visible. */
function MiniMap({ map, cell, label }) {
  const [lo, hi] = useMemo(() => extent(map), [map]);
  const color = useMemo(() => (v) => sequentialColor(hi > lo ? (v - lo) / (hi - lo) : 0), [lo, hi]);
  return <Heatmap values={map} cell={cell} color={color} label={label} />;
}

function Verdict({ ok, testId, children }) {
  return (
    <p
      data-testid={testId}
      className={`text-sm font-semibold rounded border px-3 py-2 ${
        ok ? "border-ink/30 bg-ink/5 text-ink-deep" : "border-stamp/50 bg-stamp/5 text-stamp-deep"
      }`}
    >
      {ok ? "✓ " : "✗ "}
      {children}
    </p>
  );
}

const fmt = (n, d = 3) => (Object.is(n, -0) ? 0 : n).toFixed(d);

export default function Learn() {
  const [status, setStatus] = useState("idle");
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [samples, setSamples] = useState([]);
  const [filter, setFilter] = useState(0);
  const [pos, setPos] = useState({ row: 0, col: 0 });
  const [poolPos, setPoolPos] = useState({ row: 0, col: 0 });

  useEffect(() => {
    let cancelled = false;
    loadSamples().then((items) => { if (!cancelled) setSamples(items); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const analyse = useCallback(async (file) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("Please choose an image file (PNG, JPEG, WebP)."); setStatus("error"); return; }
    if (file.size > MAX_BYTES) { setError("That image is larger than 10 MB. Please choose a smaller one."); setStatus("error"); return; }
    setStatus("loading");
    setError(null);
    try {
      const result = await explainImage(file);
      // Start on the filter that fires hardest, at its strongest spot: a non-trivial first example.
      const best = strongestFilter(result.conv1.output);
      setFilter(best.filter);
      setPos({ row: best.row, col: best.col });
      setPoolPos({ row: clampCell(Math.floor(best.row / 2), 12), col: clampCell(Math.floor(best.col / 2), 12) });
      setData(result);
      setStatus("done");
    } catch (err) {
      setError(err.message);
      setStatus("error");
    }
  }, []);

  const trySample = useCallback(async (sample) => analyse(await sampleToFile(sample)), [analyse]);

  const moveWindow = useCallback((row, col) => {
    setPos({ row, col });
    // The pooling block that contains this convolution output.
    setPoolPos({ row: clampCell(Math.floor(row / 2), 12), col: clampCell(Math.floor(col / 2), 12) });
  }, []);

  const conv = useMemo(
    () => (data ? convAt(data.input, data.conv1.kernels[filter], data.conv1.bias[filter], pos.row, pos.col) : null),
    [data, filter, pos],
  );
  const convMap = data?.conv1.output[filter];
  const modelConv = data ? convMap[pos.row][pos.col] : 0;
  const convDiff = conv ? Math.abs(conv.out - modelConv) : 0;

  const pooled = useMemo(() => (convMap ? poolAt(convMap, poolPos.row, poolPos.col) : null), [convMap, poolPos]);
  const modelPool = data ? data.pool1.output[filter][poolPos.row][poolPos.col] : 0;

  const kernelMax = data ? Math.max(...data.conv1.kernels.flat(2).map(Math.abs)) : 1;
  const kernelColor = useMemo(() => (v) => divergingColor(v, kernelMax), [kernelMax]);
  const [mapLo, mapHi] = useMemo(() => (convMap ? extent(convMap) : [0, 1]), [convMap]);
  const mapColor = useMemo(() => (v) => sequentialColor(mapHi > mapLo ? (v - mapLo) / (mapHi - mapLo) : 0), [mapLo, mapHi]);
  const pooledMap = data?.pool1.output[filter];
  const [pLo, pHi] = useMemo(() => (pooledMap ? extent(pooledMap) : [0, 1]), [pooledMap]);
  const pooledColor = useMemo(() => (v) => sequentialColor(pHi > pLo ? (v - pLo) / (pHi - pLo) : 0), [pLo, pHi]);

  const flat40 = useMemo(
    () => (data ? Array.from({ length: 40 }, (_, r) => data.flatten.values.slice(r * 40, r * 40 + 40)) : null),
    [data],
  );
  const dense8 = useMemo(
    () => (data ? Array.from({ length: 8 }, (_, r) => data.dense.values.slice(r * 16, r * 16 + 16)) : null),
    [data],
  );
  const predicted = data ? data.probabilities.indexOf(Math.max(...data.probabilities)) : null;

  return (
    <div className="pt-28 sm:pt-32 flex flex-col gap-6" data-testid="learn">
      <div data-reveal>
        <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight">Learning Mode</h1>
        <p className="mt-3 text-muted max-w-2xl text-[15px] leading-relaxed">
          Follow one digit through the real network. Every number here comes from the loaded model: its actual weights,
          run on your actual preprocessed digit. The arithmetic in steps 1 and 2 is redone in your browser and checked
          against what the model itself computed.
        </p>
      </div>

      <div className="glass-panel p-5 sm:p-6 flex flex-col gap-5" data-reveal>
        <ImageDrop id="learn-file" testId="learn-file" onFile={analyse} />
        {samples.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Real MNIST sample digits">
            <span className="text-sm text-muted">Or try a real MNIST test digit:</span>
            {samples.map((s) => (
              <button
                key={s.digit}
                type="button"
                onClick={() => trySample(s)}
                aria-label={`Try a real sample of the digit ${s.digit}`}
                data-testid={`sample-${s.digit}`}
                className="w-9 h-9 rounded border border-rule bg-paper font-display font-bold text-ink hover:border-ink/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {s.digit}
              </button>
            ))}
          </div>
        )}

        <div aria-live="polite">
          {status === "loading" && <p className="text-sm text-muted animate-pulse-soft">Running the network…</p>}
          {status === "error" && <p role="alert" className="text-sm text-stamp-deep font-semibold">{error}</p>}
          {status === "idle" && <p className="text-sm text-muted">Choose a photo or a sample to begin.</p>}
        </div>

        {status === "done" && data && (
          <>
            <Section id="net-h" title="The network" badges={<Badge>real layers</Badge>}>
              <ol className="flex gap-3 overflow-x-auto pb-2 history-scroll" aria-label="Layers in order">
                <li className="flex-none w-[170px] rounded border border-rule bg-paper/60 p-3 text-xs">
                  <div className="font-display font-bold text-sm">Input</div>
                  <div className="font-mono text-muted">28×28×1 · 0 params</div>
                  <p className="mt-1 text-muted">Your digit after preprocessing.</p>
                </li>
                {data.layers.map((layer) => (
                  <li key={layer.name} className="flex-none w-[170px] rounded border border-rule bg-paper/60 p-3 text-xs" data-testid="layer-card">
                    <div className="font-display font-bold text-sm">{layer.type}</div>
                    <div className="font-mono text-muted">
                      {layer.output_shape.join("×")} · {layer.params.toLocaleString()} params
                    </div>
                    <p className="mt-1 text-muted">{ROLES[layer.type]}</p>
                  </li>
                ))}
              </ol>
              <p className="text-xs text-muted">{data.total_params.toLocaleString()} learned parameters in total.</p>
            </Section>

            <Section
              id="conv-h"
              step="1"
              title="Convolution: one filter, one spot"
              badges={<><Badge>real weights</Badge><Badge tone="check">recomputed here, verified</Badge></>}
            >
              <p className="text-sm text-muted max-w-3xl">
                The first layer has 32 filters, each a 3×3 grid of learned weights. To score one spot, multiply the 3×3
                patch of pixels under the window by the filter, add everything up, add the filter's bias, then set any
                negative result to zero (ReLU). Drag on the image, or focus it and use the arrow keys.
              </p>
              <div className="grid grid-cols-1 lg:grid-cols-[auto_auto_1fr] gap-6 items-start">
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Input (28×28)</h3>
                  <Heatmap
                    values={data.input}
                    cell={10}
                    color={gray}
                    highlight={{ row: pos.row, col: pos.col, w: 3, h: 3 }}
                    onPick={moveWindow}
                    label="The 28 by 28 model input. The orange square is the 3 by 3 window being calculated. Use the arrow keys to move it."
                    testId="conv-input"
                  />
                  <p className="text-xs font-mono text-muted" aria-live="polite" data-testid="conv-pos">
                    window top-left: row {pos.row + 1}, column {pos.col + 1}
                  </p>
                </div>

                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Filter</h3>
                  <label className="text-xs text-muted flex flex-col gap-1">
                    Filter {filter + 1} of {data.conv1.kernels.length}
                    <input
                      type="range"
                      min={0}
                      max={data.conv1.kernels.length - 1}
                      value={filter}
                      onChange={(e) => setFilter(Number(e.target.value))}
                      data-testid="filter-slider"
                      className="w-40"
                    />
                  </label>
                  <Heatmap
                    values={data.conv1.kernels[filter]}
                    cell={32}
                    color={kernelColor}
                    label={`Filter ${filter + 1}: a 3 by 3 grid of weights. Blue is positive, red is negative.`}
                  />
                  <p className="text-[11px] text-muted max-w-[96px]">Blue: positive weight. Red: negative.</p>
                </div>

                <div className="flex flex-col gap-3 min-w-0">
                  <h3 className="text-sm font-semibold">The arithmetic</h3>
                  <table className="text-xs font-mono w-full max-w-sm">
                    <thead>
                      <tr className="text-muted text-left">
                        <th className="font-normal pr-3">pixel</th>
                        <th className="font-normal pr-3">× weight</th>
                        <th className="font-normal">= product</th>
                      </tr>
                    </thead>
                    <tbody>
                      {conv.patch.flat().map((x, i) => (
                        <tr key={i}>
                          <td className="pr-3">{fmt(x)}</td>
                          <td className="pr-3">{fmt(data.conv1.kernels[filter][Math.floor(i / 3)][i % 3])}</td>
                          <td>{fmt(conv.products[Math.floor(i / 3)][i % 3], 4)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm font-mono">
                    <dt className="text-muted">sum of products</dt><dd>{fmt(conv.sum, 4)}</dd>
                    <dt className="text-muted">+ bias</dt><dd>{fmt(data.conv1.bias[filter], 4)}</dd>
                    <dt className="text-muted">= before ReLU</dt><dd>{fmt(conv.beforeRelu, 4)}</dd>
                    <dt className="text-muted">after ReLU</dt><dd className="font-bold text-ink-deep" data-testid="conv-result">{fmt(conv.out, 4)}</dd>
                  </dl>
                  <Verdict ok={convDiff < TOLERANCE} testId="conv-check">
                    The model's own activation at this spot is{" "}
                    <span data-testid="conv-model">{fmt(modelConv, 4)}</span>
                    {convDiff < TOLERANCE
                      ? ` (difference ${convDiff.toFixed(5)}). The recomputation matches.`
                      : ` (difference ${convDiff.toFixed(5)}). The recomputation does not match.`}
                  </Verdict>
                </div>
              </div>
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-semibold">What filter {filter + 1} found everywhere (26×26 feature map)</h3>
                <Heatmap
                  values={convMap}
                  cell={10}
                  color={mapColor}
                  highlight={{ row: pos.row, col: pos.col, w: 1, h: 1 }}
                  label={`Feature map for filter ${filter + 1}. Brighter means a stronger match. The orange square is the spot calculated above.`}
                />
                <p className="text-xs text-muted">Scaled to this map's own range for display. Brighter cells are stronger matches.</p>
              </div>
            </Section>

            <Section
              id="pool-h"
              step="2"
              title="Max pooling: keep the strongest response"
              badges={<><Badge>real activations</Badge><Badge tone="check">recomputed here, verified</Badge></>}
            >
              <p className="text-sm text-muted max-w-3xl">
                The feature map is shrunk by splitting it into 2×2 blocks and keeping only the largest value in each.
                That keeps the strongest evidence of a pattern while making its exact position matter less.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-[auto_auto_1fr] gap-6 items-start">
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Feature map (26×26)</h3>
                  <Heatmap
                    values={convMap}
                    cell={10}
                    color={mapColor}
                    step={2}
                    highlight={{ row: 2 * poolPos.row, col: 2 * poolPos.col, w: 2, h: 2 }}
                    onPick={(row, col) => setPoolPos({ row: row / 2, col: col / 2 })}
                    label="Feature map with the 2 by 2 pooling block outlined. Arrow keys move it one block at a time."
                    testId="pool-input"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Pooled (13×13)</h3>
                  <Heatmap
                    values={pooledMap}
                    cell={20}
                    color={pooledColor}
                    highlight={{ row: poolPos.row, col: poolPos.col, w: 1, h: 1 }}
                    label="Pooled feature map. The orange square is the block chosen on the left."
                  />
                </div>
                <div className="flex flex-col gap-3">
                  <h3 className="text-sm font-semibold">The four values</h3>
                  <table className="text-sm font-mono">
                    <tbody>
                      {pooled.window.map((line, r) => (
                        <tr key={r}>
                          {line.map((v, c) => (
                            <td key={c} className={`pr-4 ${v === pooled.out ? "font-bold text-ink-deep" : "text-muted"}`}>{fmt(v, 4)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="text-sm">
                    Largest: <span className="font-mono font-bold text-ink-deep" data-testid="pool-result">{fmt(pooled.out, 4)}</span>
                  </p>
                  <Verdict ok={pooled.out === modelPool} testId="pool-check">
                    The model's own pooled value is {fmt(modelPool, 4)}.{" "}
                    {pooled.out === modelPool ? "The recomputation matches exactly." : "The recomputation does not match."}
                  </Verdict>
                </div>
              </div>
            </Section>

            <Section
              id="deep-h"
              step="3"
              title="The same two ideas, again, then a decision"
              badges={<Badge>real activations</Badge>}
            >
              <p className="text-sm text-muted max-w-3xl">
                A second convolution layer (64 filters) looks for combinations of the first layer's patterns, and a
                second pooling shrinks the result. Each small map below is scaled to its own range for display.
              </p>
              <h3 className="text-sm font-semibold">Second convolution: 64 maps of 11×11</h3>
              <div className="flex flex-wrap gap-1" data-testid="conv2-maps">
                {data.conv2.output.map((m, i) => (
                  <MiniMap key={i} map={m} cell={4} label={`Second convolution, filter ${i + 1}`} />
                ))}
              </div>
              <h3 className="text-sm font-semibold">After the second pooling: 64 maps of 5×5</h3>
              <div className="flex flex-wrap gap-1">
                {data.pool2.output.map((m, i) => (
                  <MiniMap key={i} map={m} cell={8} label={`Second pooling, map ${i + 1}`} />
                ))}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Flatten: 1,600 numbers in one list</h3>
                  <MiniMap map={flat40} cell={5} label="All 1,600 pooled values laid out as a 40 by 40 grid" />
                </div>
                <div className="flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Dense layer: 128 learned combinations</h3>
                  <MiniMap map={dense8} cell={12} label="The 128 outputs of the dense layer as an 8 by 16 grid" />
                </div>
              </div>
              <h3 className="text-sm font-semibold">Final layer: a score for each digit</h3>
              <ul className="grid grid-cols-1 gap-1 max-w-md" aria-label="Probability for each digit" data-testid="final-probs">
                {data.probabilities.map((p, digit) => (
                  <li key={digit} className="flex items-center gap-2 text-[11px] font-mono text-muted">
                    <span className="w-3 text-right">{digit}</span>
                    <span className="flex-1 h-2 rounded bg-paper-dim overflow-hidden" aria-hidden="true">
                      <span className={`block h-full ${digit === predicted ? "bg-ink" : "bg-rule-dim"}`} style={{ width: `${Math.max(p * 100, p > 0 ? 1 : 0)}%` }} />
                    </span>
                    <span className="w-12 text-right">{percent(p)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted">
                The network picks {predicted}. These scores come from a softmax and are the model's confidence, not a
                guarantee that the digit is right. (The dropout layer between the last two does nothing when reading.)
              </p>
            </Section>
          </>
        )}
      </div>
    </div>
  );
}
