import { describe, expect, it } from "vitest";
import { chooseTier, createGovernor, rendererName } from "./quality";

const glWith = (name) => ({
  getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }),
  getParameter: () => name,
});

describe("tier selection", () => {
  it("uses the basic tier for software renderers", () => {
    for (const n of ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)", "llvmpipe (LLVM 15)", "Microsoft Basic Render Driver"]) {
      expect(chooseTier(glWith(n))).toBe(2);
    }
  });
  it("uses full quality on a desktop GPU and the mobile tier on touch devices", () => {
    expect(chooseTier(glWith("ANGLE (NVIDIA, GeForce RTX 3060)"))).toBe(0);
    expect(chooseTier(glWith("Apple M2"), { coarsePointer: true })).toBe(1);
  });
  it("copes with browsers that hide the renderer name", () => {
    const hidden = { getExtension: () => null };
    expect(rendererName(hidden)).toBe("");
    expect(chooseTier(hidden)).toBe(0);
    expect(rendererName({ getExtension: () => { throw new Error("blocked"); } })).toBe("");
  });
});

describe("frame governor", () => {
  it("trips once when frames are consistently slow", () => {
    let calls = 0;
    const g = createGovernor({ limitMs: 50, window: 5, warmup: 0, onSlow: () => { calls += 1; } });
    for (let i = 0; i < 20; i += 1) g.sample(120);
    expect(calls).toBe(1);
    expect(g.tripped).toBe(true);
  });
  it("ignores slow warm-up frames (shader compilation) but not slow frames afterwards", () => {
    let calls = 0;
    const g = createGovernor({ limitMs: 50, window: 5, warmup: 3, onSlow: () => { calls += 1; } });
    [4000, 900, 600].forEach((ms) => g.sample(ms));
    for (let i = 0; i < 5; i += 1) g.sample(16);
    expect(calls).toBe(0);
    for (let i = 0; i < 5; i += 1) g.sample(200);
    expect(calls).toBe(1);
  });
  it("stays quiet at a healthy frame rate and rides out an occasional hiccup", () => {
    let calls = 0;
    const g = createGovernor({ limitMs: 50, window: 20, warmup: 0, onSlow: () => { calls += 1; } });
    for (let i = 0; i < 200; i += 1) g.sample(i % 20 === 0 ? 300 : 16); // one 300 ms hiccup per window: avg ~30 ms
    expect(calls).toBe(0);
  });
});
