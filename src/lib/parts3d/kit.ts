// Building blocks for realistic hardware models: physically based materials (tinned copper, gold,
// zinc-plated steel, brass, soldermask, ABS, rubber, acrylic), printed circuit boards with their
// silkscreen drawn onto the top face, pin headers, screw terminals and fasteners.
// Everything is in millimetres, Y up. Models are generic kit parts drawn from their datasheet
// dimensions; they are not manufacturer CAD files and carry no manufacturer logos.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type V3 = [number, number, number];
/** A named place on a part where something connects: a pin, a screw terminal, a solder tab, a hole. */
export type Anchor = { name: string; at: V3; dir: V3; kind: "male" | "female" | "terminal" | "tab" | "lead" | "hole" | "shaft" };
export type PartModel = { group: THREE.Group; anchors: Anchor[]; size: V3; dispose: () => void };

// ---------- materials ----------
const cache = new Map<string, THREE.Material>();
function mat<T extends THREE.Material>(key: string, make: () => T): T {
  let m = cache.get(key) as T | undefined;
  if (!m) { m = make(); cache.set(key, m); }
  return m;
}
export const M = {
  tin: () => mat("tin", () => new THREE.MeshStandardMaterial({ color: 0xd0d3d8, metalness: 1, roughness: 0.28 })),
  gold: () => mat("gold", () => new THREE.MeshStandardMaterial({ color: 0xe0b552, metalness: 1, roughness: 0.22 })),
  steel: () => mat("steel", () => new THREE.MeshStandardMaterial({ color: 0xb9bec6, metalness: 1, roughness: 0.32 })),
  darkSteel: () => mat("darkSteel", () => new THREE.MeshStandardMaterial({ color: 0x5b6068, metalness: 1, roughness: 0.4 })),
  brass: () => mat("brass", () => new THREE.MeshStandardMaterial({ color: 0xc9a14a, metalness: 1, roughness: 0.3 })),
  copper: () => mat("copper", () => new THREE.MeshStandardMaterial({ color: 0xc27a4a, metalness: 1, roughness: 0.3 })),
  aluminium: () => mat("alu", () => new THREE.MeshStandardMaterial({ color: 0xd9dce0, metalness: 1, roughness: 0.38 })),
  anodised: () => mat("anod", () => new THREE.MeshStandardMaterial({ color: 0x1c1d20, metalness: 0.7, roughness: 0.45 })),
  blackPlastic: () => mat("blackPlastic", () => new THREE.MeshPhysicalMaterial({ color: 0x18191b, roughness: 0.55, clearcoat: 0.15 })),
  nylon: () => mat("nylon", () => new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.72 })),
  hole: () => mat("hole", () => new THREE.MeshBasicMaterial({ color: 0x050505 })),
  ic: () => mat("ic", () => new THREE.MeshStandardMaterial({ color: 0x1d1e21, roughness: 0.62 })),
  ceramic: () => mat("ceramic", () => new THREE.MeshStandardMaterial({ color: 0xb08a5e, roughness: 0.6 })),
  rubber: () => mat("rubber", () => new THREE.MeshStandardMaterial({ color: 0x141516, roughness: 0.92 })),
  white: () => mat("whitePlastic", () => new THREE.MeshPhysicalMaterial({ color: 0xf1f1ee, roughness: 0.5, clearcoat: 0.2 })),
  acrylic: () => mat("acrylic", () => new THREE.MeshPhysicalMaterial({ color: 0xe9f2f6, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.38, clearcoat: 1, clearcoatRoughness: 0.05, ior: 1.49, side: THREE.DoubleSide, depthWrite: false })),
  acrylicEdge: () => mat("acrylicEdge", () => new THREE.MeshPhysicalMaterial({ color: 0xbfe0e6, roughness: 0.15, transparent: true, opacity: 0.7, clearcoat: 1 })),
  fr4Edge: () => mat("fr4", () => new THREE.MeshStandardMaterial({ color: 0x9c9a6c, roughness: 0.7 })),
  plastic: (hex: number, rough = 0.5, key = "") => mat(`plastic-${hex}-${rough}${key}`, () => new THREE.MeshPhysicalMaterial({ color: hex, roughness: rough, clearcoat: 0.25, clearcoatRoughness: 0.4 })),
  /** Cable insulation (PVC), slightly glossy. */
  pvc: (hex: number) => mat(`pvc-${hex}`, () => new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.3 })),
  glow: (hex: number) => mat(`glow-${hex}`, () => new THREE.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 1.6, roughness: 0.4 })),
};

// ---------- geometry helpers ----------
export function mesh(geo: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], at: V3 = [0, 0, 0], parent?: THREE.Object3D) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(...at);
  m.castShadow = true; m.receiveShadow = true;
  parent?.add(m);
  return m;
}
export const box = (w: number, h: number, d: number, material: THREE.Material, at: V3 = [0, 0, 0], parent?: THREE.Object3D) => mesh(new THREE.BoxGeometry(w, h, d), material, at, parent);
export const rbox = (w: number, h: number, d: number, r: number, material: THREE.Material, at: V3 = [0, 0, 0], parent?: THREE.Object3D) => mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) * 0.999), material, at, parent);
/** A cylinder standing on Y (centre at `at`). */
export function cyl(r: number, h: number, material: THREE.Material, at: V3 = [0, 0, 0], parent?: THREE.Object3D, seg = 32, rTop = r) {
  return mesh(new THREE.CylinderGeometry(rTop, r, h, seg), material, at, parent);
}
/** Lay an object along +X or +Z instead of +Y. */
export function along<T extends THREE.Object3D>(o: T, axis: "x" | "y" | "z"): T {
  if (axis === "x") o.rotation.z = -Math.PI / 2;
  if (axis === "z") o.rotation.x = Math.PI / 2;
  return o;
}

/** Merge geometries placed at offsets into one (fast to draw). */
export function merged(parts: { geo: THREE.BufferGeometry; at: V3; rot?: V3 }[]): THREE.BufferGeometry {
  const placed = parts.map(({ geo, at, rot }) => {
    const g = geo.clone();
    if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
    g.translate(...at);
    return g.index ? g.toNonIndexed() : g;
  });
  const out = mergeGeometries(placed, false)!;
  placed.forEach((g) => g.dispose());
  return out;
}

// ---------- printed circuit boards ----------
export type Silk = (ctx: CanvasRenderingContext2D, mm: (v: number) => number) => void;
export type BoardSpec = {
  w: number; d: number; t?: number; colour: string; corner?: number;
  holes?: { x: number; y: number; r: number }[];
  /** Draw silkscreen and pads in board millimetres (x right, y towards the back edge). */
  silk?: Silk;
};
const PX = 12;   // texture pixels per millimetre

/** A board lying flat with its top face at y = t. Board coordinates: x from the left edge, y from the front edge (towards -Z). */
export function pcb(spec: BoardSpec, parent: THREE.Object3D): THREE.Mesh {
  const { w, d, t = 1.6, corner = 0.8 } = spec;
  const s = new THREE.Shape();
  s.moveTo(corner, 0); s.lineTo(w - corner, 0); s.quadraticCurveTo(w, 0, w, corner);
  s.lineTo(w, d - corner); s.quadraticCurveTo(w, d, w - corner, d); s.lineTo(corner, d);
  s.quadraticCurveTo(0, d, 0, d - corner); s.lineTo(0, corner); s.quadraticCurveTo(0, 0, corner, 0);
  for (const h of spec.holes ?? []) { const p = new THREE.Path(); p.absarc(h.x, h.y, h.r, 0, Math.PI * 2, true); s.holes.push(p); }
  const geo = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 24 });
  geo.rotateX(-Math.PI / 2);   // shape y → -z, extrusion → +y
  const top = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3, map: boardTexture(spec) });
  const m = mesh(geo, [top, M.fr4Edge()], [0, 0, 0], parent);
  // Plated rings around the mounting holes.
  for (const h of spec.holes ?? []) {
    const ring = mesh(new THREE.RingGeometry(h.r, h.r + 1.1, 32), M.tin(), [h.x, t + 0.02, -h.y], parent);
    ring.rotation.x = -Math.PI / 2;
  }
  return m;
}

function boardTexture(spec: BoardSpec): THREE.Texture {
  if (typeof document === "undefined") return new THREE.Texture();
  const c = document.createElement("canvas");
  c.width = Math.ceil(spec.w * PX); c.height = Math.ceil(spec.d * PX);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = spec.colour; ctx.fillRect(0, 0, c.width, c.height);
  // Faint copper traces under the mask give the surface depth.
  ctx.save(); ctx.globalAlpha = 0.09; ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 0.35 * PX;
  let seed = Math.round(spec.w * 31 + spec.d * 17);
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = 0; i < 26; i++) {
    let x = rnd() * c.width, y = rnd() * c.height;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 3; k++) { if (k % 2) x += (rnd() - 0.5) * c.width * 0.5; else y += (rnd() - 0.5) * c.height * 0.5; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.restore();
  // Canvas y grows downwards; board y grows towards the back edge, which is the top of the canvas.
  ctx.save(); ctx.translate(0, c.height); ctx.scale(1, -1);
  const mm = (v: number) => v * PX;
  if (spec.silk) {
    // Text helpers flip back so letters read correctly.
    spec.silk(ctx, mm);
  }
  ctx.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  // Extrude cap UVs are shape coordinates in mm.
  tex.repeat.set(1 / spec.w, 1 / spec.d);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Silkscreen text at board (x, y) mm, reading left to right when viewed from the front. */
export function silkText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, o: { align?: CanvasTextAlign; rotate?: number; colour?: string; weight?: string } = {}) {
  ctx.save();
  ctx.translate(x * PX, y * PX);
  ctx.scale(1, -1);
  if (o.rotate) ctx.rotate(-o.rotate * Math.PI / 180);
  ctx.fillStyle = o.colour ?? "#f4f4ef";
  ctx.font = `${o.weight ?? "600"} ${size * PX}px "Segoe UI", Roboto, Arial, sans-serif`;
  ctx.textAlign = o.align ?? "center"; ctx.textBaseline = "middle";
  ctx.fillText(text, 0, 0);
  ctx.restore();
}
export function silkRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, colour = "#f4f4ef", lw = 0.2) {
  ctx.save(); ctx.strokeStyle = colour; ctx.lineWidth = lw * PX; ctx.strokeRect(x * PX, y * PX, w * PX, h * PX); ctx.restore();
}
export function silkPads(ctx: CanvasRenderingContext2D, pts: [number, number][], r: number) {
  ctx.save(); ctx.fillStyle = "#cfd2d6";
  for (const [x, y] of pts) { ctx.beginPath(); ctx.arc(x * PX, y * PX, r * PX, 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

// ---------- connectors ----------
const PITCH = 2.54;
/** Positions of n pins in a row starting at (x, y) along +x (or +y). */
export const row = (n: number, x: number, y: number, dir: "x" | "y" = "x", pitch = PITCH): [number, number][] =>
  Array.from({ length: n }, (_, i) => (dir === "x" ? [x + i * pitch, y] : [x, y + i * pitch]));

/** Board-space point (x, y) on a board whose top is at height t → model space. */
export const onBoard = (x: number, y: number, h: number): V3 => [x, h, -y];

/** Male pin header: black plastic strip with gold pins standing up (or lying along `bend`). */
export type Bend = "back" | "front" | "left" | "right";
export const BEND_DIR: Record<Bend, V3> = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0] };
export function maleHeader(pins: [number, number][], t: number, parent: THREE.Object3D, o: { length?: number; bend?: Bend } = {}) {
  const len = o.length ?? 6;
  const base = merged(pins.map(([x, y]) => ({ geo: new THREE.BoxGeometry(2.5, 2.5, 2.5), at: onBoard(x, y, t + 1.25) })));
  mesh(base, M.nylon(), [0, 0, 0], parent);
  const pin = new THREE.BoxGeometry(0.64, len + 2.5 + 3, 0.64);
  const parts = pins.map(([x, y]) => ({ geo: pin, at: [x, t + (len + 2.5 - 3) / 2, -y] as V3 }));
  if (o.bend) {
    // Right-angle headers: short vertical stub through the board, then a horizontal pin.
    const [dx, , dz] = BEND_DIR[o.bend];
    const flatGeo = new THREE.BoxGeometry(dx ? len : 0.64, 0.64, dz ? len : 0.64);
    const flat = pins.map(([x, y]) => ({ geo: flatGeo, at: [x + dx * (len / 2 + 1.25), t + 1.25, -y + dz * (len / 2 + 1.25)] as V3 }));
    mesh(merged(flat), M.gold(), [0, 0, 0], parent);
    mesh(merged(pins.map(([x, y]) => ({ geo: new THREE.BoxGeometry(0.64, 3, 0.64), at: [x, t + 0.5 - 1.5, -y] as V3 }))), M.gold(), [0, 0, 0], parent);
    solderJoints(pins, parent);
    return pins.map(([x, y]) => [x + dx * (len + 1.25), t + 1.25, -y + dz * (len + 1.25)] as V3);
  }
  mesh(merged(parts), M.gold(), [0, 0, 0], parent);
  solderJoints(pins, parent);
  return pins.map(([x, y]) => [x, t + 2.5 + len, -y] as V3);
}

/** Female header (socket strip) as on an Arduino: tall black housing with a square opening per pin. */
export function femaleHeader(pins: [number, number][], t: number, parent: THREE.Object3D, height = 8.5) {
  const n = pins.length;
  const [x0, y0] = pins[0], [x1, y1] = pins[n - 1];
  const alongX = Math.abs(x1 - x0) >= Math.abs(y1 - y0);
  const len = n * PITCH;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  rbox(alongX ? len : 2.5, height, alongX ? 2.5 : len, 0.25, M.nylon(), [cx, t + height / 2, -cy], parent);
  mesh(merged(pins.map(([x, y]) => ({ geo: new THREE.BoxGeometry(1, 0.2, 1), at: [x, t + height + 0.01, -y] as V3 }))), M.hole(), [0, 0, 0], parent);
  solderJoints(pins, parent);
  return pins.map(([x, y]) => [x, t + height, -y] as V3);
}

/** Solder fillets under the board (seen when the board is turned over or exploded). */
export function solderJoints(pins: [number, number][], parent: THREE.Object3D) {
  const cone = new THREE.ConeGeometry(0.9, 1.1, 12);
  mesh(merged(pins.map(([x, y]) => ({ geo: cone, at: [x, -0.55, -y] as V3, rot: [Math.PI, 0, 0] as V3 }))), M.tin(), [0, 0, 0], parent);
}

/** Blue PCB screw terminal block (5.0 mm pitch) with a slotted screw on top of each pole. */
export function screwTerminal(n: number, x: number, y: number, t: number, parent: THREE.Object3D, o: { along?: "x" | "y"; facing?: "front" | "back" | "left" | "right"; colour?: number } = {}) {
  const P = 5.0, alongX = (o.along ?? "x") === "x";
  const w = n * P, h = 10, d = 7.5;
  const g = new THREE.Group(); g.position.set(x, t, -y); parent.add(g);
  if (!alongX) g.rotation.y = Math.PI / 2;
  const facing = o.facing ?? "front";
  const flip = facing === "back" || facing === "left";
  if (flip) g.rotation.y += Math.PI;
  const body = M.plastic(o.colour ?? 0x2563c7, 0.45, "term");
  rbox(w, h, d, 0.4, body, [0, h / 2, 0], g);
  const anchors: V3[] = [];
  for (let i = 0; i < n; i++) {
    const px = (i - (n - 1) / 2) * P;
    // Wire entry on the front face, screw on top.
    box(3.2, 3.2, 0.3, M.hole(), [px, 3.2, d / 2 + 0.01], g);
    box(2.6, 2.2, 0.4, M.tin(), [px, 3.2, d / 2 - 0.15], g);
    const screw = cyl(1.4, 0.6, M.tin(), [px, h + 0.1, 0.8], g, 24);
    box(2.6, 0.4, 0.35, M.darkSteel(), [0, 0.2, 0], screw);
    screw.name = `terminal-screw-${i}`;
    const p = new THREE.Vector3(px, 3.2, d / 2 + 0.5);
    g.updateMatrix(); p.applyMatrix4(g.matrix);
    anchors.push([p.x, p.y, p.z]);
  }
  return { group: g, anchors, dir: (flip ? (alongX ? [0, 0, -1] : [-1, 0, 0]) : (alongX ? [0, 0, 1] : [1, 0, 0])) as V3 };
}

// ---------- common components on boards ----------
export function chipSOIC(w: number, d: number, pinsPerSide: number, at: V3, parent: THREE.Object3D, rotY = 0) {
  const g = new THREE.Group(); g.position.set(...at); g.rotation.y = rotY; parent.add(g);
  rbox(w, 1.5, d, 0.15, M.ic(), [0, 0.85, 0], g);
  const pitch = d / pinsPerSide;
  const leg = new THREE.BoxGeometry(1.1, 0.25, 0.42);
  const legs = [];
  for (let i = 0; i < pinsPerSide; i++) for (const s of [-1, 1]) legs.push({ geo: leg, at: [s * (w / 2 + 0.45), 0.2, (i - (pinsPerSide - 1) / 2) * pitch] as V3 });
  mesh(merged(legs), M.tin(), [0, 0, 0], g);
  cyl(0.35, 0.05, M.plastic(0x2a2b2e, 0.8), [-w / 2 + 0.9, 1.61, -d / 2 + 0.9], g);   // pin-1 dimple
  return g;
}
export function chipDIP(n: number, at: V3, parent: THREE.Object3D, label?: string) {
  const g = new THREE.Group(); g.position.set(...at); parent.add(g);
  const len = (n / 2) * PITCH + 0.6;
  // Socket, then the chip on top.
  box(len + 1, 2.4, 9.6, M.nylon(), [0, 1.2, 0], g);
  rbox(len, 3.4, 6.6, 0.3, M.ic(), [0, 2.4 + 1.7, 0], g);
  const leg = new THREE.BoxGeometry(0.5, 1.8, 1.4);
  const legs = [];
  for (let i = 0; i < n / 2; i++) for (const s of [-1, 1]) legs.push({ geo: leg, at: [(i - (n / 2 - 1) / 2) * PITCH, 3.2, s * 3.6] as V3 });
  mesh(merged(legs), M.tin(), [0, 0, 0], g);
  const notch = cyl(0.9, 0.1, M.plastic(0x2a2b2e, 0.85), [-len / 2 + 0.1, 5.82, 0], g);
  notch.scale.set(1, 1, 1);
  if (label && typeof document !== "undefined") topText(label, len - 4, 4.5, [1, 5.83, 0], g, "#c9c9c9");
  return g;
}
/** Printed text lying on a surface (chip markings, labels on plastic). */
export function topText(text: string, w: number, h: number, at: V3, parent: THREE.Object3D, colour = "#e8e8e8", rotY = 0) {
  if (typeof document === "undefined") return;
  const c = document.createElement("canvas"); c.width = Math.ceil(w * 24); c.height = Math.ceil(h * 24);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = colour; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const lines = text.split("\n");
  const size = Math.min(c.height / lines.length * 0.72, (c.width / Math.max(...lines.map((l) => l.length))) * 1.6);
  ctx.font = `600 ${size}px "Segoe UI", Roboto, Arial, sans-serif`;
  lines.forEach((l, i) => ctx.fillText(l, c.width / 2, (c.height / lines.length) * (i + 0.5)));
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.rotation.x = -Math.PI / 2; m.rotation.z = rotY; m.position.set(...at);
  parent.add(m);
  return m;
}
/** Small SMD parts scattered on a board: resistors, capacitors, LEDs. */
export function smd(kind: "r" | "c" | "led", x: number, y: number, t: number, parent: THREE.Object3D, rotY = 0, ledColour = 0x47e06d) {
  const g = new THREE.Group(); g.position.set(x, t, -y); g.rotation.y = rotY; parent.add(g);
  const body = kind === "r" ? M.ic() : kind === "c" ? M.ceramic() : M.plastic(0xf0f0ea, 0.3, "ledsmd");
  box(1.6, 0.55, 0.8, body, [0, 0.3, 0], g);
  box(0.3, 0.58, 0.82, M.tin(), [-0.75, 0.3, 0], g); box(0.3, 0.58, 0.82, M.tin(), [0.75, 0.3, 0], g);
  if (kind === "led") { const lens = box(0.9, 0.2, 0.6, M.plastic(ledColour, 0.2, "lens"), [0, 0.65, 0], g); lens.name = "led-lens"; }
  return g;
}
export function electrolytic(r: number, h: number, at: V3, parent: THREE.Object3D, sleeve = 0x1b1f3a) {
  const g = new THREE.Group(); g.position.set(...at); parent.add(g);
  cyl(r, h, M.plastic(sleeve, 0.35, "cap"), [0, h / 2, 0], g, 32);
  const topM = M.aluminium();
  cyl(r * 0.92, 0.15, topM, [0, h + 0.05, 0], g, 32);
  // Pressure-vent cross and the white minus stripe.
  box(r * 1.4, 0.05, 0.25, M.darkSteel(), [0, h + 0.14, 0], g); box(0.25, 0.05, r * 1.4, M.darkSteel(), [0, h + 0.14, 0], g);
  const stripe = cyl(r + 0.02, h * 0.92, M.plastic(0xc9ccd4, 0.4, "stripe"), [0, h / 2, 0], g, 32);
  (stripe.geometry as THREE.CylinderGeometry).dispose();
  stripe.geometry = new THREE.CylinderGeometry(r + 0.02, r + 0.02, h * 0.92, 32, 1, true, -0.35, 0.7);
  return g;
}
export function crystalHC49(at: V3, parent: THREE.Object3D, rotY = 0) {
  const g = new THREE.Group(); g.position.set(...at); g.rotation.y = rotY; parent.add(g);
  const s = new THREE.Shape(); s.absarc(-3.1, 0, 2.2, Math.PI / 2, -Math.PI / 2, false); s.absarc(3.1, 0, 2.2, -Math.PI / 2, Math.PI / 2, false);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 3.5, bevelEnabled: true, bevelSize: 0.2, bevelThickness: 0.2, bevelSegments: 2, curveSegments: 16 });
  geo.rotateX(-Math.PI / 2);
  mesh(geo, M.aluminium(), [0, 0.2, 0], g);
  return g;
}
export function tactSwitch(at: V3, parent: THREE.Object3D, size = 6, capColour = 0x1f1f22) {
  const g = new THREE.Group(); g.position.set(...at); parent.add(g);
  box(size, 3.4, size, M.steel(), [0, 1.7, 0], g);
  box(size * 0.9, 0.3, size * 0.9, M.nylon(), [0, 0.15, 0], g);
  const cap = cyl(size * 0.29, 1.6, M.plastic(capColour, 0.5, "cap"), [0, 4.2, 0], g);
  cap.name = "button-cap";
  return g;
}

// ---------- fasteners ----------
/** M3 pan-head screw, cross recess, zinc plated; tip at the origin pointing down (-Y). */
export function screwM3(length: number): THREE.Group {
  const g = new THREE.Group(); g.name = `M3x${length} screw`;
  const head = cyl(2.75, 2.1, M.steel(), [0, length + 1.05, 0], g, 32, 2.5);
  head.name = "screw-head";
  box(3.2, 0.9, 0.7, M.hole(), [0, length + 1.8, 0], g); box(0.7, 0.9, 3.2, M.hole(), [0, length + 1.8, 0], g);
  // Thread: a shaft with fine rings.
  cyl(1.35, length, M.steel(), [0, length / 2, 0], g, 20);
  const rings = [];
  const ring = new THREE.TorusGeometry(1.38, 0.14, 4, 20); ring.rotateX(Math.PI / 2);
  for (let y = 0.5; y < length - 0.3; y += 0.5) rings.push({ geo: ring, at: [0, y, 0] as V3 });
  if (rings.length) mesh(merged(rings), M.steel(), [0, 0, 0], g);
  return g;
}
export function nutM3(): THREE.Group {
  const g = new THREE.Group(); g.name = "M3 nut";
  const geo = new THREE.CylinderGeometry(3.15, 3.15, 2.4, 6);
  const hole = new THREE.CylinderGeometry(1.4, 1.4, 2.5, 20);
  mesh(geo, M.steel(), [0, 1.2, 0], g);
  mesh(hole, M.hole(), [0, 1.2, 0], g).scale.set(1, 1.01, 1);
  return g;
}
/** Brass hex standoff, female–female, standing from y = 0 to y = length. */
export function standoffM3(length: number): THREE.Group {
  const g = new THREE.Group(); g.name = `M3x${length} brass standoff`;
  mesh(new THREE.CylinderGeometry(2.75, 2.75, length, 6), M.brass(), [0, length / 2, 0], g);
  cyl(1.3, 0.05, M.hole(), [0, length + 0.01, 0], g, 16);
  return g;
}

/** Bring every mesh's shadows on and compute the bounding size. */
export function finish(group: THREE.Group, anchors: Anchor[]): PartModel {
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const b = new THREE.Box3().setFromObject(group);
  const size = b.getSize(new THREE.Vector3());
  return {
    group, anchors, size: [size.x, size.y, size.z],
    dispose: () => group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mm of Array.isArray(m.material) ? m.material : [m.material]) {
        // Shared materials stay cached; board textures belong to this part.
        if (![...cache.values()].includes(mm)) { (mm as THREE.MeshStandardMaterial).map?.dispose(); mm.dispose(); }
      }
    }),
  };
}
