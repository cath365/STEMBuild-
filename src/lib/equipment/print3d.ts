// 3D printing lab: parametric parts (the way CAD tools like FreeCAD work: dimensions drive the
// model), watertight STL export, a simple but real slicer, and Marlin G-code.
//
// Every part is described by its cross-section at a given height, built from a few region types.
// That keeps slicing exact without a general polygon-offset library, and lets us test it.

export type Vec3 = [number, number, number];
export type Triangle = [Vec3, Vec3, Vec3];

export type PartKind = "enclosure" | "lid" | "standoff" | "bracket";
export type PartParams = {
  kind: PartKind;
  /** Enclosure / lid: inner size of the cavity (board + clearance on each side). */
  innerW: number; innerD: number; innerH: number;
  wall: number; floor: number; clearance: number;
  /** Standoff. */
  outerDia: number; holeDia: number; height: number;
  /** Bracket: two arms of an L. */
  armA: number; armB: number; thickness: number; width: number;
};

export const BOARD_PRESETS = [
  { id: "uno", name: "Arduino Uno", w: 68.6, d: 53.4, h: 15 },
  { id: "nano", name: "Arduino Nano", w: 45, d: 18, h: 10 },
  { id: "esp32", name: "ESP32 DevKit (30-pin)", w: 51.5, d: 28.5, h: 12 },
  { id: "pico", name: "Raspberry Pi Pico", w: 51, d: 21, h: 8 },
] as const;

export const DEFAULT_PARAMS: PartParams = {
  kind: "enclosure", innerW: 68.6, innerD: 53.4, innerH: 20, wall: 2, floor: 2, clearance: 0.3,
  outerDia: 7, holeDia: 2.5, height: 10, armA: 30, armB: 20, thickness: 3, width: 15,
};

export const MATERIALS = {
  PLA: { nozzle: 205, bed: 60, density: 1.24, note: "Easy, stiff, low warping. Softens around 55 °C: not for hot cars or near motors." },
  PETG: { nozzle: 235, bed: 80, density: 1.27, note: "Tougher and more heat-resistant than PLA. Strings more; print a little slower." },
  ABS: { nozzle: 240, bed: 100, density: 1.04, note: "Heat-resistant but warps and gives off fumes: needs an enclosed printer and ventilation." },
  TPU: { nozzle: 225, bed: 50, density: 1.21, note: "Flexible rubber-like. Print slowly (≤ 25 mm/s) with little retraction." },
} as const;
export type Material = keyof typeof MATERIALS;

export type SliceSettings = { nozzle: number; layerHeight: number; perimeters: number; infill: number; topBottomLayers: number; speed: number; material: Material; costPerKg: number };
export const DEFAULT_SLICE: SliceSettings = { nozzle: 0.4, layerHeight: 0.2, perimeters: 2, infill: 20, topBottomLayers: 4, speed: 50, material: "PLA", costPerKg: 20 };

// ─────────────────────────────── Geometry ───────────────────────────────

type Rect = { x0: number; y0: number; x1: number; y1: number };
/** A cross-section region at one height. */
export type Region =
  | { kind: "rect"; r: Rect }
  | { kind: "rectRing"; outer: Rect; inner: Rect }
  | { kind: "ring"; cx: number; cy: number; ro: number; ri: number }
  | { kind: "L"; x0: number; y0: number; a: number; b: number; t: number };

/** Overall size of the part: [x, y, z] in mm. */
export function partSize(p: PartParams): Vec3 {
  if (p.kind === "enclosure") return [p.innerW + 2 * p.wall, p.innerD + 2 * p.wall, p.innerH + p.floor];
  if (p.kind === "lid") return [p.innerW + 2 * p.wall, p.innerD + 2 * p.wall, p.floor + 3];
  if (p.kind === "standoff") return [p.outerDia, p.outerDia, p.height];
  return [p.armA, p.armB, p.width];
}

/** Cross-section of the part at height z (mm from the bed). Empty above the top. */
export function crossSection(p: PartParams, z: number): Region[] {
  const [sx, sy, sz] = partSize(p);
  if (z < 0 || z >= sz) return [];
  if (p.kind === "enclosure") {
    const outer = { x0: 0, y0: 0, x1: sx, y1: sy };
    if (z < p.floor) return [{ kind: "rect", r: outer }];
    return [{ kind: "rectRing", outer, inner: { x0: p.wall, y0: p.wall, x1: sx - p.wall, y1: sy - p.wall } }];
  }
  if (p.kind === "lid") {
    // Plate, then a lip that fits inside the base's walls with the clearance gap all round.
    if (z < p.floor) return [{ kind: "rect", r: { x0: 0, y0: 0, x1: sx, y1: sy } }];
    const inset = p.wall + p.clearance, lip = 1.6;
    return [{ kind: "rectRing", outer: { x0: inset, y0: inset, x1: sx - inset, y1: sy - inset }, inner: { x0: inset + lip, y0: inset + lip, x1: sx - inset - lip, y1: sy - inset - lip } }];
  }
  if (p.kind === "standoff") return [{ kind: "ring", cx: p.outerDia / 2, cy: p.outerDia / 2, ro: p.outerDia / 2, ri: p.holeDia / 2 }];
  // The L-bracket prints lying on its side: the L profile is in XY and it is extruded `width` high,
  // so layer lines run along the arms (strong) rather than across the bend (weak).
  return [{ kind: "L", x0: 0, y0: 0, a: p.armA, b: p.armB, t: p.thickness }];
}

const rectArea = (r: Rect) => (r.x1 - r.x0) * (r.y1 - r.y0);
export function regionArea(r: Region) {
  if (r.kind === "rect") return rectArea(r.r);
  if (r.kind === "rectRing") return rectArea(r.outer) - rectArea(r.inner);
  if (r.kind === "ring") return Math.PI * (r.ro ** 2 - r.ri ** 2);
  return r.a * r.t + (r.b - r.t) * r.t;
}

/** Exact solid volume (mm³) from the cross-sections. */
export function partVolume(p: PartParams) {
  const sz = partSize(p)[2];
  const breaks = [...new Set([0, sz, p.kind === "enclosure" || p.kind === "lid" ? p.floor : 0].filter((z) => z >= 0 && z <= sz))].sort((a, b) => a - b);
  let v = 0;
  for (let i = 1; i < breaks.length; i++) {
    const mid = (breaks[i - 1] + breaks[i]) / 2;
    v += crossSection(p, mid).reduce((s, r) => s + regionArea(r), 0) * (breaks[i] - breaks[i - 1]);
  }
  return v;
}

// ─────────────────────────────── STL export ───────────────────────────────

function quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3): Triangle[] { return [[a, b, c], [a, c, d]]; }

// Building blocks for shells made of axis-aligned rectangles. Faces wind counter-clockwise when
// seen from outside the solid, so the normals point outwards.
const P = (x: number, y: number, z: number): Vec3 => [x, y, z];
const faceDown = (r: Rect, z: number) => quad(P(r.x0, r.y0, z), P(r.x0, r.y1, z), P(r.x1, r.y1, z), P(r.x1, r.y0, z));
const faceUp = (r: Rect, z: number) => quad(P(r.x0, r.y0, z), P(r.x1, r.y0, z), P(r.x1, r.y1, z), P(r.x0, r.y1, z));
/** Walls around rectangle r, facing outwards (away from its centre). */
const outerWalls = (r: Rect, z0: number, z1: number) => [
  ...quad(P(r.x0, r.y0, z0), P(r.x1, r.y0, z0), P(r.x1, r.y0, z1), P(r.x0, r.y0, z1)),
  ...quad(P(r.x1, r.y1, z0), P(r.x0, r.y1, z0), P(r.x0, r.y1, z1), P(r.x1, r.y1, z1)),
  ...quad(P(r.x0, r.y1, z0), P(r.x0, r.y0, z0), P(r.x0, r.y0, z1), P(r.x0, r.y1, z1)),
  ...quad(P(r.x1, r.y0, z0), P(r.x1, r.y1, z0), P(r.x1, r.y1, z1), P(r.x1, r.y0, z1)),
];
/** Walls around rectangle r, facing inwards (into a cavity). */
const innerWalls = (r: Rect, z0: number, z1: number) => [
  ...quad(P(r.x0, r.y0, z0), P(r.x0, r.y0, z1), P(r.x1, r.y0, z1), P(r.x1, r.y0, z0)),
  ...quad(P(r.x1, r.y1, z0), P(r.x1, r.y1, z1), P(r.x0, r.y1, z1), P(r.x0, r.y1, z0)),
  ...quad(P(r.x0, r.y1, z0), P(r.x0, r.y1, z1), P(r.x0, r.y0, z1), P(r.x0, r.y0, z0)),
  ...quad(P(r.x1, r.y0, z0), P(r.x1, r.y0, z1), P(r.x1, r.y1, z1), P(r.x1, r.y1, z0)),
];
/** Upward-facing ring between an outer and an inner rectangle at height z. */
const rimUp = (o: Rect, i: Rect, z: number) => [
  ...quad(P(o.x0, o.y0, z), P(o.x1, o.y0, z), P(i.x1, i.y0, z), P(i.x0, i.y0, z)),
  ...quad(P(o.x1, o.y0, z), P(o.x1, o.y1, z), P(i.x1, i.y1, z), P(i.x1, i.y0, z)),
  ...quad(P(o.x1, o.y1, z), P(o.x0, o.y1, z), P(i.x0, i.y1, z), P(i.x1, i.y1, z)),
  ...quad(P(o.x0, o.y1, z), P(o.x0, o.y0, z), P(i.x0, i.y0, z), P(i.x0, i.y1, z)),
];

/** An open-top box (cup) as ONE watertight shell. */
function cup(outer: Rect, inner: Rect, z0: number, zFloor: number, z1: number): Triangle[] {
  return [...faceDown(outer, z0), ...outerWalls(outer, z0, z1), ...rimUp(outer, inner, z1), ...innerWalls(inner, zFloor, z1), ...faceUp(inner, zFloor)];
}

/** A plate with a rectangular locating lip on top, as ONE watertight shell. */
function lidShell(outer: Rect, lipOuter: Rect, lipInner: Rect, plate: number, top: number): Triangle[] {
  return [
    ...faceDown(outer, 0), ...outerWalls(outer, 0, plate), ...rimUp(outer, lipOuter, plate),
    ...outerWalls(lipOuter, plate, top), ...rimUp(lipOuter, lipInner, top), ...innerWalls(lipInner, plate, top), ...faceUp(lipInner, plate),
  ];
}

/** A tube (standoff) as one watertight shell. */
function tube(cx: number, cy: number, ro: number, ri: number, h: number, segments = 48): Triangle[] {
  const tris: Triangle[] = [];
  for (let s = 0; s < segments; s++) {
    const a0 = (s / segments) * 2 * Math.PI, a1 = ((s + 1) / segments) * 2 * Math.PI;
    const o0: [number, number] = [cx + ro * Math.cos(a0), cy + ro * Math.sin(a0)], o1: [number, number] = [cx + ro * Math.cos(a1), cy + ro * Math.sin(a1)];
    const i0: [number, number] = [cx + ri * Math.cos(a0), cy + ri * Math.sin(a0)], i1: [number, number] = [cx + ri * Math.cos(a1), cy + ri * Math.sin(a1)];
    tris.push(...quad([...o0, 0], [...o1, 0], [...o1, h], [...o0, h]));
    tris.push(...quad([...i1, 0], [...i0, 0], [...i0, h], [...i1, h]));
    tris.push(...quad([...o0, h], [...o1, h], [...i1, h], [...i0, h]));
    tris.push(...quad([...o1, 0], [...o0, 0], [...i0, 0], [...i1, 0]));
  }
  return tris;
}

/** The L profile extruded upwards, as one watertight shell (fan from the inner corner). */
function lExtrusion(a: number, b: number, t: number, h: number): Triangle[] {
  const poly: [number, number][] = [[0, 0], [a, 0], [a, t], [t, t], [t, b], [0, b]];
  const reflex = 3; // (t, t) sees every other vertex
  const tris: Triangle[] = [];
  for (let k = 1; k < poly.length - 1; k++) {
    const i = (reflex + k) % poly.length, j = (reflex + k + 1) % poly.length;
    const [p, q, r] = [poly[reflex], poly[i], poly[j]];
    tris.push([[p[0], p[1], h], [q[0], q[1], h], [r[0], r[1], h]]);
    tris.push([[p[0], p[1], 0], [r[0], r[1], 0], [q[0], q[1], 0]]);
  }
  for (let k = 0; k < poly.length; k++) {
    const [x0, y0] = poly[k], [x1, y1] = poly[(k + 1) % poly.length];
    tris.push(...quad([x0, y0, 0], [x1, y1, 0], [x1, y1, h], [x0, y0, h]));
  }
  return tris;
}

export function partMesh(p: PartParams): Triangle[] {
  const [sx, sy, sz] = partSize(p);
  if (p.kind === "enclosure") return cup({ x0: 0, y0: 0, x1: sx, y1: sy }, { x0: p.wall, y0: p.wall, x1: sx - p.wall, y1: sy - p.wall }, 0, p.floor, sz);
  if (p.kind === "lid") {
    const inset = p.wall + p.clearance, lip = 1.6;
    const o = { x0: inset, y0: inset, x1: sx - inset, y1: sy - inset }, i = { x0: inset + lip, y0: inset + lip, x1: sx - inset - lip, y1: sy - inset - lip };
    return lidShell({ x0: 0, y0: 0, x1: sx, y1: sy }, o, i, p.floor, sz);
  }
  if (p.kind === "standoff") return tube(sx / 2, sy / 2, p.outerDia / 2, p.holeDia / 2, sz);
  return lExtrusion(p.armA, p.armB, p.thickness, p.width);
}

function normal([a, b, c]: Triangle): Vec3 {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const len = Math.hypot(...n) || 1;
  return [n[0] / len, n[1] / len, n[2] / len];
}

/** Signed volume from the divergence theorem: positive when every face points outwards. */
export function meshVolume(tris: Triangle[]) {
  return tris.reduce((v, [a, b, c]) => v + (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6, 0);
}

/** Every edge must be shared by exactly two triangles in opposite directions (watertight, oriented). */
export function isWatertight(tris: Triangle[]) {
  const key = (p: Vec3) => p.map((n) => n.toFixed(5)).join(",");
  const edges = new Map<string, number>();
  for (const t of tris) for (let k = 0; k < 3; k++) {
    const a = key(t[k]), b = key(t[(k + 1) % 3]);
    edges.set(`${a}>${b}`, (edges.get(`${a}>${b}`) ?? 0) + 1);
  }
  for (const [e, n] of edges) {
    const [a, b] = e.split(">");
    if (n !== 1 || edges.get(`${b}>${a}`) !== 1) return false;
  }
  return true;
}

export function toStl(name: string, tris: Triangle[]) {
  const f = (n: number) => n.toExponential(6);
  const lines = [`solid ${name}`];
  for (const t of tris) {
    const n = normal(t);
    lines.push(`  facet normal ${f(n[0])} ${f(n[1])} ${f(n[2])}`, "    outer loop");
    for (const v of t) lines.push(`      vertex ${f(v[0])} ${f(v[1])} ${f(v[2])}`);
    lines.push("    endloop", "  endfacet");
  }
  lines.push(`endsolid ${name}`, "");
  return lines.join("\n");
}

// ─────────────────────────────── Slicing ───────────────────────────────

export type Path = { kind: "perimeter" | "infill" | "travel"; points: [number, number][] };
export type SlicedLayer = { z: number; paths: Path[]; solid: boolean };

const rectLoop = (r: Rect): [number, number][] => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1], [r.x0, r.y0]];
const insetRect = (r: Rect, d: number): Rect | null => (r.x1 - r.x0 > 2 * d && r.y1 - r.y0 > 2 * d ? { x0: r.x0 + d, y0: r.y0 + d, x1: r.x1 - d, y1: r.y1 - d } : null);
const circleLoop = (cx: number, cy: number, r: number, n = 48): [number, number][] => Array.from({ length: n + 1 }, (_, i) => [cx + r * Math.cos((i / n) * 2 * Math.PI), cy + r * Math.sin((i / n) * 2 * Math.PI)]);
const lLoop = (x0: number, y0: number, a: number, b: number, t: number): [number, number][] => [[x0, y0], [x0 + a, y0], [x0 + a, y0 + t], [x0 + t, y0 + t], [x0 + t, y0 + b], [x0, y0 + b], [x0, y0]];

/** Parallel infill lines inside a rectangle, alternating direction by layer (a zig-zag). */
function rectInfill(r: Rect, spacing: number, horizontal: boolean): [number, number][][] {
  const lines: [number, number][][] = [];
  if (horizontal) {
    let k = 0;
    for (let y = r.y0 + spacing / 2; y < r.y1; y += spacing, k++) lines.push(k % 2 ? [[r.x1, y], [r.x0, y]] : [[r.x0, y], [r.x1, y]]);
  } else {
    let k = 0;
    for (let x = r.x0 + spacing / 2; x < r.x1; x += spacing, k++) lines.push(k % 2 ? [[x, r.y1], [x, r.y0]] : [[x, r.y0], [x, r.y1]]);
  }
  return lines;
}

export function sliceLayer(p: PartParams, s: SliceSettings, index: number, totalLayers: number): SlicedLayer {
  const lw = s.nozzle * 1.125;
  const z = (index + 1) * s.layerHeight;
  const solid = index < s.topBottomLayers || index >= totalLayers - s.topBottomLayers;
  const regions = crossSection(p, z - s.layerHeight / 2);
  const paths: Path[] = [];
  const density = solid ? 100 : s.infill;
  const spacing = density > 0 ? lw / (density / 100) : Infinity;
  const horizontal = index % 2 === 0;
  for (const region of regions) {
    if (region.kind === "rect" || region.kind === "rectRing") {
      const outer = region.kind === "rect" ? region.r : region.outer;
      let core: Rect | null = outer;
      for (let k = 0; k < s.perimeters; k++) {
        const loop = insetRect(outer, lw / 2 + k * lw);
        if (!loop) break;
        paths.push({ kind: "perimeter", points: rectLoop(loop) });
        core = insetRect(outer, (k + 1) * lw);
      }
      if (region.kind === "rectRing") {
        for (let k = 0; k < s.perimeters; k++) {
          const d = lw / 2 + k * lw;
          const loop = { x0: region.inner.x0 - d, y0: region.inner.y0 - d, x1: region.inner.x1 + d, y1: region.inner.y1 + d };
          if (loop.x0 > outer.x0 + lw * s.perimeters - lw / 2) paths.push({ kind: "perimeter", points: rectLoop(loop) });
        }
      } else if (core && spacing < Infinity) {
        for (const line of rectInfill(core, spacing, horizontal)) paths.push({ kind: "infill", points: line });
      }
    } else if (region.kind === "ring") {
      const wall = region.ro - region.ri;
      const n = Math.max(1, Math.min(s.perimeters * 2, Math.floor(wall / lw)));
      for (let k = 0; k < n; k++) paths.push({ kind: "perimeter", points: circleLoop(region.cx, region.cy, region.ro - lw / 2 - k * lw) });
    } else {
      for (let k = 0; k < s.perimeters; k++) {
        const d = lw / 2 + k * lw;
        if (region.t - 2 * d <= 0) break;
        paths.push({ kind: "perimeter", points: lLoop(region.x0 + d, region.y0 + d, region.a - 2 * d, region.b - 2 * d, region.t - 2 * d) });
      }
      const d = s.perimeters * lw;
      if (region.t > 2 * d && spacing < Infinity) {
        const arm1 = { x0: region.x0 + d, y0: region.y0 + d, x1: region.x0 + region.a - d, y1: region.y0 + region.t - d };
        const arm2 = { x0: region.x0 + d, y0: region.y0 + region.t - d, x1: region.x0 + region.t - d, y1: region.y0 + region.b - d };
        for (const r of [arm1, arm2]) if (r.x1 > r.x0 && r.y1 > r.y0) for (const line of rectInfill(r, spacing, horizontal)) paths.push({ kind: "infill", points: line });
      }
    }
  }
  return { z, paths, solid };
}

export function sliceAll(p: PartParams, s: SliceSettings) {
  const total = Math.max(1, Math.round(partSize(p)[2] / s.layerHeight));
  return Array.from({ length: total }, (_, i) => sliceLayer(p, s, i, total));
}

// ─────────────────────────────── G-code ───────────────────────────────

const FILAMENT_AREA = Math.PI * (1.75 / 2) ** 2;
export const BED = { w: 220, d: 220, h: 250 };

export type PrintEstimate = { layers: number; seconds: number; filamentMm: number; grams: number; cost: number };

/** Marlin G-code for the sliced part, centred on a 220 × 220 mm bed, plus estimates. */
export function toGcode(p: PartParams, s: SliceSettings): { gcode: string; estimate: PrintEstimate } {
  const layers = sliceAll(p, s);
  const [sx, sy] = partSize(p);
  const ox = (BED.w - sx) / 2, oy = (BED.d - sy) / 2;
  const mat = MATERIALS[s.material];
  const lw = s.nozzle * 1.125;
  const eFor = (len: number) => (len * lw * s.layerHeight) / FILAMENT_AREA;
  const out: string[] = [
    "; Generated by STEMBuild Print Lab",
    `; part=${p.kind} material=${s.material} layer=${s.layerHeight}mm nozzle=${s.nozzle}mm infill=${s.infill}% perimeters=${s.perimeters}`,
    "M73 P0",
    `M140 S${mat.bed} ; bed temperature`,
    `M104 S${mat.nozzle} ; nozzle temperature`,
    `M190 S${mat.bed} ; wait for bed`,
    `M109 S${mat.nozzle} ; wait for nozzle`,
    "G21 ; millimetres",
    "G90 ; absolute XYZ",
    "M82 ; absolute extrusion",
    "G28 ; home all axes",
    "G92 E0",
    "G1 Z2 F3000",
    "G1 X5 Y20 Z0.3 F5000 ; prime line",
    "G1 X5 Y120 E15 F1500",
    "G1 X5.4 Y120 F5000",
    "G1 X5.4 Y20 E30 F1500",
    "G92 E0",
  ];
  let e = 0, seconds = 0, x = 5.4, y = 20, filament = 30;
  const travel = (tx: number, ty: number) => {
    const d = Math.hypot(tx - x, ty - y);
    if (d < 0.01) return;
    if (d > 2) { out.push(`G1 E${(e - 0.8).toFixed(5)} F2400 ; retract`); seconds += 0.4; }
    out.push(`G0 X${(tx + ox).toFixed(3)} Y${(ty + oy).toFixed(3)} F9000`);
    if (d > 2) { out.push(`G1 E${e.toFixed(5)} F2400 ; unretract`); seconds += 0.4; }
    seconds += d / 150; x = tx; y = ty;
  };
  layers.forEach((layer, i) => {
    const first = i === 0;
    const perimeterF = (first ? 20 : s.speed * 0.8) * 60, infillF = (first ? 20 : s.speed) * 60;
    out.push(`;LAYER:${i}`, `G1 Z${layer.z.toFixed(3)} F3000`);
    if (i === 1) out.push("M106 S255 ; part-cooling fan on from layer 2");
    out.push(`M73 P${Math.round((i / layers.length) * 100)}`);
    for (const path of layer.paths) {
      const [start, ...rest] = path.points;
      travel(start[0], start[1]);
      const f = path.kind === "perimeter" ? perimeterF : infillF;
      for (const [px, py] of rest) {
        const len = Math.hypot(px - x, py - y);
        e += eFor(len);
        out.push(`G1 X${(px + ox).toFixed(3)} Y${(py + oy).toFixed(3)} E${e.toFixed(5)} F${f}`);
        seconds += len / (f / 60);
        x = px; y = py;
      }
    }
    seconds += 0.5;
  });
  filament += e;
  out.push("M107 ; fan off", `G1 E${(e - 2).toFixed(5)} F2400`, "G91", "G1 Z10 F3000", "G90", `G1 X0 Y${BED.d - 20} F6000 ; present the part`, "M104 S0", "M140 S0", "M84 ; motors off", "M73 P100", "");
  const grams = (filament * FILAMENT_AREA) / 1000 * mat.density;
  return { gcode: out.join("\n"), estimate: { layers: layers.length, seconds: seconds * 1.1, filamentMm: filament, grams, cost: (grams / 1000) * s.costPerKg } };
}

// ───────────────────────── Design for printing ─────────────────────────

export type PrintIssue = { severity: "error" | "warning" | "tip"; message: string };

export function designChecks(p: PartParams, s: SliceSettings): PrintIssue[] {
  const issues: PrintIssue[] = [];
  const lw = s.nozzle * 1.125;
  const [sx, sy, sz] = partSize(p);
  if (sx > BED.w || sy > BED.d || sz > BED.h) issues.push({ severity: "error", message: `Part is ${sx.toFixed(0)} × ${sy.toFixed(0)} × ${sz.toFixed(0)} mm: bigger than the ${BED.w} × ${BED.d} × ${BED.h} mm build volume.` });
  if (s.layerHeight > s.nozzle * 0.8) issues.push({ severity: "error", message: `Layer height ${s.layerHeight} mm is more than 80 % of the ${s.nozzle} mm nozzle: layers will not bond.` });
  if (s.layerHeight < 0.06) issues.push({ severity: "warning", message: "Very thin layers take a long time for little gain on functional parts." });
  const thinnest = p.kind === "enclosure" || p.kind === "lid" ? p.wall : p.kind === "standoff" ? (p.outerDia - p.holeDia) / 2 : p.thickness;
  if (thinnest < lw) issues.push({ severity: "error", message: `A ${thinnest} mm wall is thinner than one ${lw.toFixed(2)} mm extrusion line: it will not print.` });
  else if (thinnest < 2 * lw) issues.push({ severity: "warning", message: `A ${thinnest} mm wall is only one line wide: weak and leaky. Use at least ${(2 * lw).toFixed(2)} mm.` });
  if (Math.abs(thinnest / lw - Math.round(thinnest / lw)) > 0.25 && thinnest >= lw) issues.push({ severity: "tip", message: `Walls that are a whole number of line widths (${lw.toFixed(2)} mm each) print cleaner with no gap fill.` });
  if (p.kind === "enclosure" && p.clearance < 0.2) issues.push({ severity: "warning", message: "Less than 0.2 mm clearance per side: printed holes come out slightly small, so the board may not fit." });
  if (p.kind === "lid" && p.clearance < 0.15) issues.push({ severity: "warning", message: "The lid lip needs ~0.2 mm clearance to slide into the base." });
  if (p.kind === "standoff") {
    if (p.height / p.outerDia > 6) issues.push({ severity: "warning", message: "Tall, thin standoffs wobble while printing and snap easily. Make them wider or print several at once." });
    issues.push({ severity: "tip", message: p.holeDia <= 2.6 ? "2.5 mm hole: an M3 screw can cut its own thread in plastic." : p.holeDia >= 3.9 ? "4.0 mm hole: sized for an M3 heat-set brass insert (press in with a soldering iron)." : "3.2–3.4 mm hole: M3 clearance; use a nut or a longer screw." });
  }
  if (p.kind === "bracket") issues.push({ severity: "tip", message: "Printed lying on its side, layer lines run along the arms. Printed standing up, it would snap at the bend under load." });
  if (s.material === "ABS") issues.push({ severity: "warning", message: MATERIALS.ABS.note });
  if (s.infill < 10 && p.kind !== "standoff") issues.push({ severity: "tip", message: "Below 10 % infill, top surfaces sag between infill lines. Add top layers or raise infill." });
  return issues;
}
