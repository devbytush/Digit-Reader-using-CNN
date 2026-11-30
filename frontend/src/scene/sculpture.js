// A field of 28x28 glass columns whose heights are the model's real input pixels (or a decorative ripple when idle).
// Plain three.js, no React: the React wrapper lazy-loads this module so three never blocks first paint.
import gsap from "gsap";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { TIERS, chooseTier, createGovernor } from "./quality";

const N = 28;
const COUNT = N * N;
const MAX_HEIGHT = 5;
const MIN_HEIGHT = 0.08;

const lerp = (a, b, t) => a + (b - a) * t;

/** Value in [0, 1] -> colour: deep navy, through cyan, to a pale violet-white for the strongest pixels. */
export function colorFor(v, out) {
  const t = Math.min(1, Math.max(0, v));
  if (t < 0.5) {
    const u = t / 0.5;
    return out.setRGB(lerp(0.06, 0.3, u), lerp(0.1, 0.88, u), lerp(0.28, 1.0, u));
  }
  const u = (t - 0.5) / 0.5;
  return out.setRGB(lerp(0.3, 0.8, u), lerp(0.88, 0.72, u), 1.0);
}

export function createSculpture(canvas, { reducedMotion = false, onContextLost } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  const tierId = chooseTier(renderer.getContext(), { coarsePointer: coarse });
  const tier = TIERS[tierId];
  canvas.dataset.quality = tier.name;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.dprCap));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  // Idle animation off for reduced motion, for software renderers, and (below) if frames turn out slow.
  let instant = reducedMotion || tier.still;

  const scene = new THREE.Scene();
  let pmrem = null;
  let envTexture = null;
  if (tier.env) {
    pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    envTexture = pmrem.fromScene(room, 0.04).texture; // soft reflections are what make the columns read as glass
    scene.environment = envTexture;
  }

  const key = new THREE.DirectionalLight(0xffffff, tier.env ? 1.3 : 2.2);
  key.position.set(8, 14, 6);
  scene.add(key);
  if (tier.env) {
    const cyan = new THREE.PointLight(0x4de1ff, 140, 70, 2);
    cyan.position.set(-12, 7, 10);
    const violet = new THREE.PointLight(0x9b7bff, 140, 70, 2);
    violet.position.set(12, 6, -9);
    scene.add(cyan, violet);
  } else {
    scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x1a1f44, 1.6)); // cheap fill instead of reflections
  }

  const geometry = tier.physical ? new RoundedBoxGeometry(0.84, 1, 0.84, 2, 0.12) : new THREE.BoxGeometry(0.84, 1, 0.84);
  const material = tier.physical
    ? new THREE.MeshPhysicalMaterial({
        color: 0xffffff, roughness: 0.14, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.08,
        transparent: true, opacity: 0.9, envMapIntensity: 1.3,
      })
    : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.1, envMapIntensity: 1 });
  const mesh = new THREE.InstancedMesh(geometry, material, COUNT);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(COUNT * 3), 3);
  mesh.frustumCulled = false;
  scene.add(mesh);

  // A faint glass plate under the columns
  const plateGeometry = new THREE.BoxGeometry(N + 1.2, 0.2, N + 1.2);
  const plateMaterial = new THREE.MeshStandardMaterial({
    color: 0x9fb4ff, roughness: 0.2, transparent: true, opacity: 0.12, envMapIntensity: 1, depthWrite: false,
  });
  const plate = new THREE.Mesh(plateGeometry, plateMaterial);
  plate.position.y = -0.12;
  scene.add(plate);

  const FOV = 30;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  let radius = 52; // distance that keeps the whole 28x28 field in frame; recomputed from the aspect ratio

  // ── field state: shown = lerp(idle ripple, lerp(prev, next, blend), mix) ──
  const prev = new Float32Array(COUNT);
  const next = new Float32Array(COUNT);
  const shown = new Float32Array(COUNT);
  const state = { blend: 1, mix: 0 };
  let hasData = false;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let time = 0;
  let dirty = true;

  function writeInstances() {
    for (let r = 0; r < N; r += 1) {
      for (let c = 0; c < N; c += 1) {
        const i = r * N + c;
        const v = shown[i];
        const h = MIN_HEIGHT + v * MAX_HEIGHT;
        dummy.position.set(c - (N - 1) / 2, h / 2, r - (N - 1) / 2);
        dummy.scale.set(1, h, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(i, colorFor(v, color));
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor.needsUpdate = true;
  }

  function computeShown() {
    for (let r = 0; r < N; r += 1) {
      for (let c = 0; c < N; c += 1) {
        const i = r * N + c;
        const dx = c - (N - 1) / 2;
        const dz = r - (N - 1) / 2;
        const dist = Math.hypot(dx, dz);
        // Decorative ripple (only visible while idle): a gentle ring wave
        const ripple = 0.1 + 0.34 * (0.5 + 0.5 * Math.sin(dist * 0.7 - time * 1.6)) * Math.max(0, 1 - dist / 17);
        const data = lerp(prev[i], next[i], state.blend);
        shown[i] = lerp(ripple, data, state.mix);
      }
    }
  }

  /** values: 28x28 array of numbers in [0, 1], or null for the idle preview. */
  function setValues(values) {
    // Freeze what is on screen as the starting point so any transition is continuous.
    for (let i = 0; i < COUNT; i += 1) prev[i] = lerp(prev[i], next[i], state.blend);
    if (values) {
      for (let r = 0; r < N; r += 1) for (let c = 0; c < N; c += 1) next[r * N + c] = values[r][c];
      if (!hasData) prev.set(next); // first data: rise from the ripple, not from stale zeros
    }
    hasData = Boolean(values);
    gsap.killTweensOf(state);
    if (instant) {
      state.blend = 1;
      state.mix = values ? 1 : 0;
    } else {
      state.blend = 0;
      gsap.to(state, { blend: 1, duration: 1.1, ease: "power3.out" });
      gsap.to(state, { mix: values ? 1 : 0, duration: 1.1, ease: "power3.inOut" });
    }
    canvas.dataset.mode = values ? "data" : "idle";
    canvas.dataset.inputSum = values ? values.flat().reduce((a, b) => a + b, 0).toFixed(3) : "";
    dirty = true;
    start();
  }

  // ── camera orbit with pointer parallax ──
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  const host = canvas.parentElement;
  const onPointerMove = (e) => {
    const box = host.getBoundingClientRect();
    pointer.tx = ((e.clientX - box.left) / box.width - 0.5) * 2;
    pointer.ty = ((e.clientY - box.top) / box.height - 0.5) * 2;
    dirty = true;
    start();
  };
  const onPointerLeave = () => { pointer.tx = 0; pointer.ty = 0; dirty = true; start(); };
  host.addEventListener("pointermove", onPointerMove);
  host.addEventListener("pointerleave", onPointerLeave);

  function placeCamera() {
    const sway = instant ? 0 : Math.sin(time * 0.25) * 0.22 + time * (hasData ? 0 : 0.06);
    const theta = 0.5 + sway + pointer.x * 0.5;
    const phi = 0.82 - pointer.y * 0.18;
    camera.position.set(Math.sin(theta) * Math.cos(phi) * radius, Math.sin(phi) * radius, Math.cos(theta) * Math.cos(phi) * radius);
    camera.lookAt(0, 1.2, 0);
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // Half-extent of the field is ~20.5 at its widest (the diagonal); fit that in both dimensions, with a little air.
    const tanHalf = Math.tan((FOV * Math.PI) / 360);
    radius = Math.max(20.5 / tanHalf, 20.5 / (tanHalf * camera.aspect)) * 0.82;
    dirty = true;
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);

  // ── render loop: runs only while visible, and (for reduced motion) only when something changed ──
  let raf = 0;
  let visible = true;
  let last = performance.now();
  let lastDrawn = 0;
  // If frames are consistently slow (weak GPU, busy device), stop animating and only draw when something changes.
  const governor = createGovernor({
    onSlow: () => { instant = true; canvas.dataset.quality = "throttled"; },
  });
  function frame(now) {
    raf = 0;
    if (!visible || document.hidden) return;
    if (now - lastDrawn < 1000 / tier.fpsCap - 2) { raf = requestAnimationFrame(frame); return; }
    const rawDt = now - last;
    if (!instant) governor.sample(rawDt);
    lastDrawn = now;
    const dt = Math.min(0.05, rawDt / 1000);
    last = now;
    if (!instant) time += dt;
    pointer.x = lerp(pointer.x, pointer.tx, instant ? 1 : 0.08);
    pointer.y = lerp(pointer.y, pointer.ty, instant ? 1 : 0.08);

    // A settled digit is static: only the camera moves, so skip rewriting all 784 instances.
    const settled = hasData && state.mix >= 1 && state.blend >= 1;
    if (dirty || (!settled && !instant)) {
      computeShown();
      writeInstances();
    }
    placeCamera();
    renderer.render(scene, camera);
    dirty = false;
    // Reduced-motion, software-rendered and throttled scenes draw on demand (see start()); the rest keep animating.
    if (!instant) raf = requestAnimationFrame(frame);
  }
  function start() {
    if (!raf && visible) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }

  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) start();
  }, { threshold: 0.01 });
  observer.observe(canvas);
  const onVisibility = () => { if (!document.hidden) start(); };
  document.addEventListener("visibilitychange", onVisibility);
  const lost = (e) => { e.preventDefault(); onContextLost?.(); };
  canvas.addEventListener("webglcontextlost", lost);

  resize();
  setValues(null);
  canvas.dataset.sculpture = "ready";

  function dispose() {
    cancelAnimationFrame(raf);
    raf = 0;
    gsap.killTweensOf(state);
    observer.disconnect();
    resizeObserver.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    host.removeEventListener("pointermove", onPointerMove);
    host.removeEventListener("pointerleave", onPointerLeave);
    canvas.removeEventListener("webglcontextlost", lost);
    geometry.dispose();
    material.dispose();
    plateGeometry.dispose();
    plateMaterial.dispose();
    mesh.dispose();
    envTexture?.dispose();
    pmrem?.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    delete canvas.dataset.sculpture;
  }

  return { setValues, dispose };
}
