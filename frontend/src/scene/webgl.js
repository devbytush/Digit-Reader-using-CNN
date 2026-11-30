/** True if this browser can create a WebGL context. Checked before loading any 3D code. */
export function hasWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      (window.WebGL2RenderingContext && canvas.getContext("webgl2")) ||
        (window.WebGLRenderingContext && (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))),
    );
  } catch {
    return false;
  }
}
