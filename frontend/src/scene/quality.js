// Adaptive 3D quality. Full-quality glass (an image-based-lighting environment plus clear-coat shading) is lovely on a
// GPU but can freeze a page on software renderers and weak phones, so choose a tier from the renderer and
// let a governor back off if frames turn out slow.

export const TIERS = {
  // 0: full glass look
  0: { name: "full", env: true, physical: true, dprCap: 2, fpsCap: 60, still: false },
  // 1: touch devices: keep reflections, skip clear-coat, cap resolution
  1: { name: "mobile", env: true, physical: false, dprCap: 1.5, fpsCap: 60, still: false },
  // 2: software or unknown-slow renderer: no environment map, plain lighting, 1x resolution, no idle animation
  2: { name: "basic", env: false, physical: false, dprCap: 1, fpsCap: 30, still: true },
};

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|mesa offscreen/i;

/** Name of the GPU the browser reports (empty if it hides it). */
export function rendererName(gl) {
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : "";
  } catch {
    return "";
  }
}

export function chooseTier(gl, { coarsePointer = false } = {}) {
  if (SOFTWARE.test(rendererName(gl))) return 2;
  return coarsePointer ? 1 : 0;
}

/**
 * Watches real frame spacing. If the average over `window` frames is slower than `limitMs`, calls onSlow once so the
 * scene can stop animating and draw on demand instead of hogging the main thread. The first `warmup` frames are ignored.
 */
export function createGovernor({ limitMs = 55, window = 24, warmup = 3, onSlow }) {
  let total = 0;
  let count = 0;
  let seen = 0;
  let tripped = false;
  return {
    sample(dtMs) {
      if (tripped) return;
      seen += 1;
      if (seen <= warmup) return; // the first frames include shader compilation, which is slow everywhere
      total += dtMs;
      count += 1;
      if (count >= window) {
        if (total / count > limitMs) {
          tripped = true;
          onSlow?.();
        }
        total = 0;
        count = 0;
      }
    },
    get tripped() { return tripped; },
  };
}
