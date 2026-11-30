import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("../index.css", import.meta.url), "utf8");

/** Parse `--name: r g b;` triplets from one CSS block. */
function tokens(blockStart) {
  const start = css.indexOf(blockStart);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  const out = {};
  for (const m of body.matchAll(/--([a-z0-9-]+):\s*(\d+)\s+(\d+)\s+(\d+)\s*;/g)) out[m[1]] = [+m[2], +m[3], +m[4]];
  return out;
}
const num = (block, name) => Number(new RegExp(`--${name}:\\s*([0-9.]+)`).exec(block)[1]);
const blockOf = (start) => css.slice(css.indexOf("{", css.indexOf(start)) + 1, css.indexOf("}", css.indexOf(start)));

const luminance = ([r, g, b]) => {
  const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (top, under, alpha) => top.map((v, i) => Math.round(v * alpha + under[i] * (1 - alpha)));

const THEMES = {
  dark: { t: tokens(":root {"), block: blockOf(":root {") },
  light: { t: { ...tokens(":root {"), ...tokens(':root[data-theme="light"]') }, block: blockOf(':root[data-theme="light"]') },
};

describe.each(Object.entries(THEMES))("%s theme contrast (WCAG 2.x)", (name, { t, block }) => {
  const glassAlpha = num(block, "glass-a") + 0.1; // strongest part of the glass gradient
  const surfaces = {
    "page background": t.bg,
    "solid paper": t.paper,
    "glass panel over the page": mix(t.paper, t.bg, glassAlpha),
    // Worst case: a bright aurora blob sitting behind a glass panel.
    "glass over aurora glow": mix(t.paper, mix(t.ink, t.bg, 0.4), glassAlpha),
    "glass over violet glow": mix(t.paper, mix(t.violet, t.bg, 0.4), glassAlpha),
  };

  const textPairs = [
    ["body text", "text", 7],
    ["muted text", "muted", 4.5],
    ["accent text", "ink", 4.5],
    ["strong accent text", "ink-deep", 4.5],
    ["error/coral text", "stamp-deep", 4.5],
    ["warning text", "amber", 4.5],
  ];

  for (const [surface, bg] of Object.entries(surfaces)) {
    for (const [label, token, min] of textPairs) {
      it(`${label} on ${surface} is at least ${min}:1`, () => {
        expect(contrast(t[token], bg)).toBeGreaterThanOrEqual(min);
      });
    }
  }

  it("the focus ring (accent) is at least 3:1 against the page (non-text contrast)", () => {
    expect(contrast(t.ink, t.bg)).toBeGreaterThanOrEqual(3);
  });

  it("primary button text meets 4.5:1 on both ends of its gradient", () => {
    const label = name === "dark" ? [4, 16, 28] : [255, 255, 255];
    expect(contrast(label, t.ink)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(label, t.violet)).toBeGreaterThanOrEqual(4.5);
  });
});
