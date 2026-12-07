import { graphicsMode } from "@/lib/graphics-setting";
// Shared three.js building blocks for STEMBuild 3D views (3D Hardware Lab, Maker Studio 3D bench).
// Procedural, dimensioned geometry: units are millimetres; y is up.
import * as THREE from "three";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";

// ---------- Material and mesh helpers ----------

export type Mat = THREE.MeshStandardMaterial;
export const mat = (colour: string, o: { metal?: number; rough?: number; emissive?: string; opacity?: number } = {}): Mat => new THREE.MeshStandardMaterial({
  color: colour, metalness: o.metal ?? 0, roughness: o.rough ?? 0.55,
  emissive: o.emissive ?? "#000000", transparent: o.opacity !== undefined && o.opacity < 1, opacity: o.opacity ?? 1,
});
export const GOLD = () => mat("#d4a843", { metal: 0.9, rough: 0.3 });
export const TIN = () => mat("#c8ccd2", { metal: 0.85, rough: 0.35 });
export const BLACK = () => mat("#16181c", { rough: 0.7 });

export function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y + h / 2, z);
  return mesh;
}
export function cyl(r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, axis: "x" | "y" | "z" = "y", seg = 20) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m);
  if (axis === "x") { mesh.rotation.z = Math.PI / 2; mesh.position.set(x, y, z); }
  else if (axis === "z") { mesh.rotation.x = Math.PI / 2; mesh.position.set(x, y, z); }
  else mesh.position.set(x, y + h / 2, z);
  return mesh;
}
/** A thin wire along a smooth path, for leads and cables. */
export function wire(points: [number, number, number][], r: number, m: THREE.Material) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(8, points.length * 6), r, 6, false), m);
}
export function textTexture(lines: string[], w: number, h: number, o: { bg?: string; fg?: string; font?: number; align?: CanvasTextAlign; mono?: boolean } = {}) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  if (o.bg) { g.fillStyle = o.bg; g.fillRect(0, 0, w, h); }
  g.fillStyle = o.fg ?? "#ffffff";
  const size = o.font ?? Math.floor(h / Math.max(1, lines.length) * 0.7);
  g.font = `${o.mono ? "600" : "700"} ${size}px ${o.mono ? "ui-monospace, Menlo, Consolas, monospace" : "system-ui, sans-serif"}`;
  g.textAlign = o.align ?? "center"; g.textBaseline = "middle";
  lines.forEach((line, i) => g.fillText(line, o.align === "left" ? 6 : w / 2, (i + 0.5) * (h / lines.length)));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
/** A label printed on top of a part (chip markings, capacitor codes). */
export function topLabel(text: string, w: number, d: number, y: number, colour = "#d9dde3") {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: textTexture([text], 256, Math.max(32, Math.round(256 * d / w)), { fg: colour }), transparent: true }));
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = y + 0.02;
  return plane;
}


/** Resistor colour-band colours. */
export const BAND: Record<string, string> = { black: "#111", brown: "#6b3b1f", red: "#d0201b", orange: "#f07a12", yellow: "#f2cf1d", green: "#1c9b46", blue: "#1f5fd1", gold: "#c9a227" };

export function boardMesh(width: number, depth: number, thickness: number, colour: string, holes: { x: number; z: number; r: number }[]) {
  const r = 3;
  const s = new THREE.Shape();
  const w = width / 2, d = depth / 2;
  s.moveTo(-w + r, -d); s.lineTo(w - r, -d); s.quadraticCurveTo(w, -d, w, -d + r); s.lineTo(w, d - r); s.quadraticCurveTo(w, d, w - r, d);
  s.lineTo(-w + r, d); s.quadraticCurveTo(-w, d, -w, d - r); s.lineTo(-w, -d + r); s.quadraticCurveTo(-w, -d, -w + r, -d);
  for (const h of holes) { const p = new THREE.Path(); p.absarc(h.x, -h.z, h.r, 0, Math.PI * 2, true); s.holes.push(p); }
  const geo = new THREE.ExtrudeGeometry(s, { depth: thickness, bevelEnabled: false, curveSegments: 16 });
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, mat(colour, { rough: 0.62 }));
  m.receiveShadow = true;
  return m;
}


export function clearGroup(g: THREE.Group) {
  for (const child of [...g.children]) { g.remove(child); disposeTree(child); }
}
export function disposeTree(o: THREE.Object3D) {
  o.traverse((x) => {
    const mesh = x as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) for (const m of ([] as THREE.Material[]).concat(mesh.material)) { (m as THREE.MeshBasicMaterial).map?.dispose(); m.dispose(); }
    if (x instanceof CSS2DObject) x.element.remove();
  });
}

/** Software rendering (SwiftShader, llvmpipe, Microsoft Basic Render) or a two-core machine. */
export function lowPowerGraphics() {
  const mode = graphicsMode();
  if (mode !== "auto") return mode === "light";
  try {
    if ((navigator.hardwareConcurrency ?? 4) <= 2) return true;
    const gl = document.createElement("canvas").getContext("webgl");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    const name = info && gl ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch { return false; }
}

/** WebGL is missing on some old machines and locked-down browsers: the lab says so instead of crashing. */
export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
}

