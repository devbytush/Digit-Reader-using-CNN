// The stages the 3D explorer shows, built from the real /v1/explain payload.
import { atlasLayout } from "./atlas";

const reshape = (values, rows, cols) => Array.from({ length: rows }, (_, r) => values.slice(r * cols, (r + 1) * cols));

/** Index into data.layers for each stage (dropout, layer 6, does nothing at inference and has no stage). */
const LAYER_OF = { conv1: 0, pool1: 1, conv2: 2, pool2: 3, flatten: 4, dense: 5, output: 7 };

export function buildStages(data) {
  const maps = (key, title, short, source, cell, cols, gap, extra = {}) => ({
    key, title, short, kind: "maps", maps: source, cell, cols, gap,
    mapRows: source[0].length, mapCols: source[0][0].length, ...extra,
  });
  return [
    maps("input", "Input", "Input", [data.input], 16, 1, 0, { grayscale: true }),
    maps("conv1", "Convolution 1", "Conv 1", data.conv1.output, 4, 8, 8),
    maps("pool1", "Max pooling 1", "Pool 1", data.pool1.output, 6, 8, 8),
    maps("conv2", "Convolution 2", "Conv 2", data.conv2.output, 8, 8, 8),
    maps("pool2", "Max pooling 2", "Pool 2", data.pool2.output, 14, 8, 8),
    maps("flatten", "Flatten", "Flatten", [reshape(data.flatten.values, 40, 40)], 14, 1, 0),
    maps("dense", "Dense", "Dense", [reshape(data.dense.values, 8, 16)], 36, 1, 0),
    { key: "output", title: "Output", short: "Output", kind: "bars", values: data.probabilities },
  ];
}

const ROLES = {
  input: "Your digit after preprocessing: the exact 28×28 image the network receives.",
  conv1: "32 learned 3×3 filters slide over the image. Each map shows where one filter responds.",
  pool1: "Each 2×2 block keeps only its strongest response, halving every map.",
  conv2: "64 filters look for combinations of the first layer's patterns.",
  pool2: "A second pooling shrinks the maps again, down to 5×5.",
  flatten: "All 64 pooled maps are laid end to end as one list of 1,600 numbers.",
  dense: "128 units each mix all 1,600 numbers into one learned feature.",
  output: "One score per digit. The tallest bar is the network's answer.",
};

/** Text for the info card: real shapes and parameter counts from the model, plus a plain-language role. */
export function describeStage(stages, index, data) {
  const stage = stages[index];
  const layer = data.layers[LAYER_OF[stage.key]];
  let facts;
  if (stage.kind === "bars") facts = "10 probabilities (softmax)";
  else if (stage.key === "input") facts = "1 map · 28×28";
  else if (stage.key === "flatten") facts = "1 list · 1,600 values (shown as 40×40)";
  else if (stage.key === "dense") facts = "128 values (shown as 8×16)";
  else facts = `${stage.maps.length} maps · ${stage.mapRows}×${stage.mapCols}`;
  return {
    title: stage.title,
    facts,
    params: layer ? layer.params : 0,
    role: ROLES[stage.key],
    scaled: stage.kind === "maps" && stage.maps.length > 1,
  };
}

/** Stop 0 is the overview; stops 1..n are the stages. */
export const stopLabels = (stages) => ["Overview", ...stages.map((s) => s.short)];

/** Atlas layout for a "maps" stage. The single place that turns a stage into layout parameters. */
export const layoutFor = (stage) =>
  atlasLayout({ count: stage.maps.length, mapRows: stage.mapRows, mapCols: stage.mapCols, cell: stage.cell, cols: stage.cols, gap: stage.gap });
