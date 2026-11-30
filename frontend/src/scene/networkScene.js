// The 3D network explorer: one glass panel per stage, textured with the REAL activations from /v1/explain.
// Camera flies along a smooth path controlled by scroll progress; hovering a panel reports the exact value under the cursor.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { paintAtlas, tileAt } from "./atlas";
import { buildStages, layoutFor, stopLabels } from "./networkStages";
import { TIERS, chooseTier, createGovernor } from "./quality";

const PX = 1 / 70; // world units per atlas pixel
const YAW = -0.3; // every panel is turned slightly toward the camera path
const FOV = 38;
const GAP = 5;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

function textTexture(text, { size = 56, color = "#E9EEFC", width = 768 } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = size * 1.6;
  const ctx = canvas.getContext("2d");
  ctx.font = `600 ${size}px "Space Grotesk", system-ui, sans-serif`;
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, 8, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, aspect: canvas.width / canvas.height };
}

export function createNetworkScene(canvas, data, { reducedMotion = false, onHover, onPick, onActive, onContextLost } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  const tier = TIERS[chooseTier(renderer.getContext(), { coarsePointer: coarse })];
  canvas.dataset.quality = tier.name;
  // No camera easing for reduced motion, software renderers, or (below) when frames turn out slow.
  let instant = reducedMotion || tier.still;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.dprCap));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  let pmrem = null;
  let envTexture = null;
  if (tier.env) {
    pmrem = new THREE.PMREMGenerator(renderer);
    envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
  }
  const key = new THREE.DirectionalLight(0xffffff, tier.env ? 1.1 : 2.2);
  key.position.set(10, 20, 14);
  scene.add(key);
  if (!tier.env) scene.add(new THREE.HemisphereLight(0xbfd8ff, 0x1a1f44, 1.6));
  const Glass = tier.physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;

  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  const stages = buildStages(data);
  const labels = stopLabels(stages);
  const frames = []; // per stage: { group, atlasMesh, backing, edges, bars, w, h, layout }
  const pickable = [];

  // ── build one panel per stage, laid out along +x ──
  let cursor = 0;
  stages.forEach((stage, i) => {
    const group = new THREE.Group();
    let w;
    let h;
    let layout = null;
    let atlasMesh = null;
    const bars = [];

    if (stage.kind === "maps") {
      layout = layoutFor(stage);
      const c = document.createElement("canvas");
      c.width = layout.width;
      c.height = layout.height;
      stage.ranges = paintAtlas(c.getContext("2d"), layout, stage.maps, { grayscale: stage.grayscale });
      const texture = track(new THREE.CanvasTexture(c));
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.magFilter = THREE.NearestFilter;
      texture.minFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      texture.anisotropy = 4;
      w = layout.width * PX;
      h = layout.height * PX;
      const geo = track(new THREE.PlaneGeometry(w, h));
      const mat = track(new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false }));
      atlasMesh = new THREE.Mesh(geo, mat);
      atlasMesh.position.z = 0.09;
      atlasMesh.userData = { stage: i, layout };
      group.add(atlasMesh);
      pickable.push(atlasMesh);
    } else {
      w = 13;
      h = 8;
      stage.values.forEach((p, digit) => {
        const height = Math.max(0.06, p * 6);
        const geo = track(new RoundedBoxGeometry(0.8, height, 0.8, 2, 0.1));
        const best = p === Math.max(...stage.values);
        const mat = track(new Glass({
          color: best ? 0x4de1ff : 0x7d8fe8, roughness: 0.2, transparent: true, opacity: best ? 0.95 : 0.78,
          emissive: best ? 0x1a7a99 : 0x000000, emissiveIntensity: best ? 0.6 : 0,
          ...(tier.physical ? { clearcoat: 1 } : {}),
        }));
        const bar = new THREE.Mesh(geo, mat);
        bar.position.set((digit - 4.5) * 1.15, -h / 2 + 0.9 + height / 2, 0.3);
        bar.userData = { stage: i, digit, probability: p };
        group.add(bar);
        bars.push(bar);
        pickable.push(bar);
        const { texture, aspect } = textTexture(String(digit), { size: 64, width: 128 });
        track(texture);
        const labelGeo = track(new THREE.PlaneGeometry(0.7 * aspect * 0.8, 0.7));
        const label = new THREE.Mesh(labelGeo, track(new THREE.MeshBasicMaterial({ map: texture, transparent: true, toneMapped: false })));
        label.position.set((digit - 4.5) * 1.15, -h / 2 + 0.35, 0.3);
        group.add(label);
      });
    }

    const backGeoStage = track(new RoundedBoxGeometry(w + 1.2, h + 1.2, 0.16, 2, 0.1));
    const backing = new THREE.Mesh(backGeoStage, track(new THREE.MeshStandardMaterial({
      color: 0x9fb4ff, roughness: 0.1, transparent: true, opacity: 0.1, envMapIntensity: 1.2, depthWrite: false,
    })));
    group.add(backing);
    const edgeGeo = track(new THREE.EdgesGeometry(backGeoStage, 35));
    const edges = new THREE.LineSegments(edgeGeo, track(new THREE.LineBasicMaterial({ color: 0x4de1ff, transparent: true, opacity: 0.55 })));
    group.add(edges);

    const title = textTexture(stage.title, { size: 52 });
    track(title.texture);
    const titleGeo = track(new THREE.PlaneGeometry(1.1 * title.aspect, 1.1));
    const titleMesh = new THREE.Mesh(titleGeo, track(new THREE.MeshBasicMaterial({ map: title.texture, transparent: true, toneMapped: false })));
    titleMesh.position.set(-w / 2 - 0.6 + (1.1 * title.aspect) / 2, h / 2 + 1.5, 0.1);
    titleMesh.scale.setScalar(0.6);
    titleMesh.position.x = -w / 2 - 0.6 + (0.66 * title.aspect) / 2;
    titleMesh.position.y = h / 2 + 1.2;
    group.add(titleMesh);

    const projected = w * Math.cos(YAW);
    group.position.set(cursor + projected / 2, (i % 2 ? -0.8 : 0.8), (i % 2 ? 1.6 : -1.6));
    group.rotation.y = YAW;
    cursor += projected + GAP;
    scene.add(group);
    frames.push({ group, atlasMesh, backing, edges, bars, w, h, layout, title: titleMesh });
  });
  const totalWidth = cursor - GAP;

  // ── decorative flow lines between consecutive stages (structural, not data) ──
  const flowPositions = [];
  let seed = 7;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let i = 0; i < frames.length - 1; i += 1) {
    const a = frames[i];
    const b = frames[i + 1];
    for (let k = 0; k < 28; k += 1) {
      const pa = new THREE.Vector3((rand() - 0.5) * 0.2 + a.w / 2, (rand() - 0.5) * a.h * 0.8, 0.1);
      const pb = new THREE.Vector3(-b.w / 2 - (rand() * 0.2), (rand() - 0.5) * b.h * 0.8, 0.1);
      a.group.localToWorld(pa);
      b.group.localToWorld(pb);
      flowPositions.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
    }
  }
  const flowGeo = track(new THREE.BufferGeometry());
  flowGeo.setAttribute("position", new THREE.Float32BufferAttribute(flowPositions, 3));
  const flowMat = track(new THREE.LineBasicMaterial({ color: 0x9b7bff, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(new THREE.LineSegments(flowGeo, flowMat));

  // ── camera: stop 0 = overview, stops 1..n = one per stage, joined by a smooth curve ──
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 400);
  let posCurve;
  let lookCurve;
  function buildCurves() {
    const tanV = Math.tan((FOV * Math.PI) / 360);
    const center = new THREE.Vector3(totalWidth * 0.4, 0, 0);
    const azimuth = 0.62;
    const reach = (totalWidth * 0.9) / (2 * tanV * Math.max(camera.aspect, 0.4)); // distance that fits the gallery
    const positions = [new THREE.Vector3(center.x - Math.sin(azimuth) * reach, reach * 0.4, Math.cos(azimuth) * reach)];
    const looks = [center.clone()];
    frames.forEach(({ group, w, h }) => {
      const need = Math.max((h / 2 + 1.6) / tanV, (w / 2 + 1.4) / (tanV * camera.aspect));
      const normal = new THREE.Vector3(Math.sin(YAW), 0, Math.cos(YAW));
      const right = new THREE.Vector3(Math.cos(YAW), 0, -Math.sin(YAW));
      positions.push(group.position.clone().addScaledVector(normal, need * 1.18).addScaledVector(right, -w * 0.1).add(new THREE.Vector3(0, h * 0.2, 0)));
      looks.push(group.position.clone().addScaledVector(right, -w * 0.1).add(new THREE.Vector3(0, h * 0.2, 0)));
    });
    posCurve = new THREE.CatmullRomCurve3(positions, false, "centripetal");
    lookCurve = new THREE.CatmullRomCurve3(looks, false, "centripetal");
  }

  // ── state ──
  const lastStop = labels.length - 1;
  let target = 0;
  let current = 0;
  let activeStop = -1;
  let dirty = true;
  const pointer = { x: 0, y: 0, nx: 0, ny: 0, cx: 0, cy: 0, inside: false, moved: false };
  const raycaster = new THREE.Raycaster();
  const look = new THREE.Vector3();
  const tmp = new THREE.Vector3();

  function hover() {
    if (!pointer.inside) { onHover?.(null); return; }
    raycaster.setFromCamera({ x: pointer.nx, y: pointer.ny }, camera);
    const hit = raycaster.intersectObjects(pickable, false)[0];
    if (!hit) { onHover?.(null); return; }
    const { stage: si, layout, digit, probability } = hit.object.userData;
    const stage = stages[si];
    if (stage.kind === "bars") {
      onHover?.({ stage: si, title: stage.title, digit, value: probability, x: pointer.cx, y: pointer.cy });
      return;
    }
    const cell = tileAt(layout, hit.uv.x, hit.uv.y);
    if (!cell) { onHover?.(null); return; }
    onHover?.({
      stage: si, title: stage.title, ...cell, count: stage.maps.length,
      value: stage.maps[cell.map][cell.row][cell.col], range: stage.ranges[cell.map], x: pointer.cx, y: pointer.cy,
    });
  }

  function apply() {
    const s = current * lastStop;
    const overview = clamp01(1 - s);
    posCurve.getPoint(clamp01(current), camera.position);
    lookCurve.getPoint(clamp01(current), look);
    camera.position.add(tmp.set(pointer.x * 0.9, -pointer.y * 0.5, 0));
    camera.lookAt(look);
    frames.forEach((f, i) => {
      const focus = Math.max(overview, 1 - clamp01(Math.abs(s - (i + 1))) * 0.62);
      if (f.atlasMesh) f.atlasMesh.material.opacity = lerp(0.4, 1, focus);
      f.backing.material.opacity = lerp(0.05, 0.12, focus);
      f.title.material.opacity = Math.max(overview, clamp01(Math.abs(s - (i + 1)) - 0.25));
      f.edges.material.opacity = lerp(0.18, 0.7, focus);
      f.bars.forEach((b) => { b.material.opacity = lerp(0.3, b.userData.probability === Math.max(...stages[i].values) ? 0.95 : 0.78, focus); });
    });
    const stop = Math.round(clamp01(current) * lastStop);
    if (stop !== activeStop) { activeStop = stop; onActive?.(stop); }
    canvas.dataset.active = String(stop);
  }

  function resize() {
    const host = canvas.parentElement;
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    buildCurves();
    dirty = true;
  }

  // ── loop: only while something is changing and the canvas is visible ──
  let raf = 0;
  let visible = true;
  let prevAt = 0;
  let chained = false; // true when the previous frame scheduled this one (so the gap is a real frame time)
  const governor = createGovernor({ onSlow: () => { instant = true; canvas.dataset.quality = "throttled"; } });
  function frame(now) {
    raf = 0;
    if (!visible || document.hidden) { chained = false; return; }
    if (chained && !instant) governor.sample(now - prevAt);
    prevAt = now;
    current = instant ? target : lerp(current, target, 0.09);
    if (Math.abs(current - target) < 0.0004) current = target;
    pointer.x = instant ? 0 : lerp(pointer.x, pointer.nx, 0.08);
    pointer.y = instant ? 0 : lerp(pointer.y, pointer.ny, 0.08);
    apply();
    if (pointer.moved) { pointer.moved = false; hover(); }
    renderer.render(scene, camera);
    const settling = current !== target || (!instant && (Math.abs(pointer.x - pointer.nx) > 0.002 || Math.abs(pointer.y - pointer.ny) > 0.002));
    dirty = false;
    if (settling || pointer.moved) raf = requestAnimationFrame(frame);
    chained = raf !== 0;
  }
  const start = () => { dirty = true; if (!raf && visible) raf = requestAnimationFrame(frame); };

  const host = canvas.parentElement;
  const onMove = (e) => {
    const r = canvas.getBoundingClientRect();
    pointer.nx = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.ny = -(((e.clientY - r.top) / r.height) * 2 - 1);
    pointer.cx = e.clientX - r.left;
    pointer.cy = e.clientY - r.top;
    pointer.inside = true;
    pointer.moved = true;
    start();
  };
  const onLeave = (e) => {
    if (e.pointerType === "touch") return; // a tapped value stays visible until the next tap
    pointer.inside = false; pointer.nx = 0; pointer.ny = 0; pointer.moved = true; start();
  };
  let down = null;
  const onDown = (e) => {
    down = { x: e.clientX, y: e.clientY };
    if (e.pointerType === "touch") onMove(e); // no hover on touch screens: a tap reads the cell under the finger
  };
  const onUp = (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) { down = null; return; }
    down = null;
    raycaster.setFromCamera({ x: pointer.nx, y: pointer.ny }, camera);
    const hit = raycaster.intersectObjects(pickable, false)[0];
    if (hit) onPick?.(hit.object.userData.stage + 1);
  };
  host.addEventListener("pointermove", onMove);
  host.addEventListener("pointerleave", onLeave);
  host.addEventListener("pointerdown", onDown);
  host.addEventListener("pointerup", onUp);

  const resizeObserver = new ResizeObserver(() => { resize(); start(); });
  resizeObserver.observe(host);
  const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) start(); }, { threshold: 0.01 });
  observer.observe(canvas);
  const onVisibility = () => { if (!document.hidden) start(); };
  document.addEventListener("visibilitychange", onVisibility);
  const lost = (e) => { e.preventDefault(); onContextLost?.(); };
  canvas.addEventListener("webglcontextlost", lost);

  resize();
  canvas.dataset.network = "ready";
  canvas.dataset.stages = String(stages.length);
  start();

  return {
    stopCount: labels.length,
    setProgress(p) { target = clamp01(p); start(); },
    dispose() {
      cancelAnimationFrame(raf);
      raf = 0;
      observer.disconnect();
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointerdown", onDown);
      host.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("webglcontextlost", lost);
      disposables.forEach((d) => d.dispose?.());
      envTexture?.dispose();
      pmrem?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      delete canvas.dataset.network;
    },
  };
}
