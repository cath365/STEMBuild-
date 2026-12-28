// Parametric part model and its evaluation with the manifold-3d kernel. Units: millimetres; +Z up.
// A part is an ordered list of features applied to one solid ("add" unions, "cut" subtracts).
// Every feature dimension may be a number or an expression over the part's parameters.
// Limitations (stated in the UI): fillets and chamfers apply to vertical edges and sketch corners
// only; there is no general 3-D edge fillet.

import { evaluate, resolveParams, type Params, type Value } from "./expr";
import type { SliceMesh } from "./slicer";

export type Axis = "x" | "y" | "z";
export type V3 = [Value, Value, Value];
export type Op = "add" | "cut";
export type EdgeTreatment = { kind: "fillet" | "chamfer"; size: Value };
export type ProfilePoint = { x: Value; y: Value; r?: Value };

/** Every solid feature may carry a filament colour (#rrggbb); uncoloured ones use the part's colour. */
export type Feature = (
  | { id: string; type: "box"; size: V3; at: V3; op: Op; edges?: EdgeTreatment }
  | { id: string; type: "hollowBox"; size: V3; wall: Value; floor: Value; at: V3; op: Op; edges?: EdgeTreatment }
  | { id: string; type: "cylinder"; d: Value; h: Value; at: V3; axis: Axis; op: Op }
  | { id: string; type: "extrude"; profile: ProfilePoint[]; h: Value; at: V3; op: Op }
  | { id: string; type: "hole"; d: Value; at: V3; axis: Axis; depth?: Value }
  | { id: string; type: "mirror"; of: string[]; plane: Axis; offset: Value }
  | { id: string; type: "pattern"; of: string[]; count: Value; step: V3 }
  | { id: string; type: "polar"; of: string[]; count: Value; center: V3; axis: Axis }
  /** An imported mesh (STL / 3MF), welded, in millimetres. `hash` identifies its geometry. */
  | { id: string; type: "mesh"; name: string; hash: string; positions: number[]; indices: number[]; at: V3; rot: V3; op: Op }
  | { id: string; type: "sphere"; d: Value; at: V3; op: Op }
  /** A cone or tapered cylinder: d1 at the base, d2 at the top (0 for a point). */
  | { id: string; type: "cone"; d1: Value; d2: Value; h: Value; at: V3; axis: Axis; op: Op }
  /** A ring: d is the ring's centre-line diameter, tube the thickness of the ring. */
  | { id: string; type: "torus"; d: Value; tube: Value; at: V3; axis: Axis; op: Op }
  /** A profile spun around the axis, like a lathe: x is the radius, y the height (vases, bottles, knobs). */
  | { id: string; type: "revolve"; profile: ProfilePoint[]; degrees?: Value; at: V3; axis: Axis; op: Op }
  /** Hollows everything built so far, leaving walls this thick (optionally open at the top, like a cup). */
  | { id: string; type: "shell"; wall: Value; openTop?: boolean }
  /**
   * A flat outline extruded upwards: 3D text, a traced logo or an SVG drawing. Polygons are in mm
   * (holes are separate polygons, filled even-odd). `text` keeps what made it, so it can be re-made.
   * `union`: the polygons are all anticlockwise and overlap; their union is the outline (drawing-board
   * text strokes), instead of even-odd.
   */
  | { id: string; type: "outline"; name: string; polys: [number, number][][]; h: Value; at: V3; op: Op; text?: { value: string; font: string; bold: boolean; size: number }; union?: true }
) & { colour?: string };

/** The colour a part prints in when none is chosen (the default spool). */
export const DEFAULT_COLOUR = "#ff7a1a";
export const isColour = (c: unknown): c is string => typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c);

export type MountKind = "screw" | "shaft" | "hinge" | "surface";
/** A place another part attaches: a screw hole, a shaft, a hinge axis or a mounting face. */
export type Mount = { id: string; name: string; kind: MountKind; at: V3; axis: Axis; d?: Value };

export type PartDef = {
  id: string;
  name: string;
  params: { name: string; value: Value; label?: string }[];
  features: Feature[];
  mounts: Mount[];
  material: "PLA" | "PETG" | "ABS" | "TPU";
  /** The part's filament colour (#rrggbb). Features may override it for multi-colour prints. */
  colour?: string;
  /** The 2D sketch the part was drawn from, kept so it can be opened and changed again. */
  sketch?: import("./sketch").Sketch;
  /** Uniform scale applied to the finished part (1 = as designed). */
  scale?: number;
  revision: number;
  /** Where the part came from, shown to the learner. */
  source?: string;
};

export type MeshData = { positions: Float32Array; indices: Uint32Array };
export type EvalResult = {
  mesh: MeshData;
  volume: number;
  bbox: { min: [number, number, number]; max: [number, number, number] };
  watertight: boolean;
  genus: number;
  mounts: { id: string; name: string; kind: MountKind; at: [number, number, number]; axis: Axis; d?: number }[];
  params: Params;
  warnings: string[];
  /** Multi-colour parts: the solid split into one region per filament colour (absent for one colour). */
  regions?: { colour: string; mesh: MeshData; volume: number }[];
};

// The subset of the manifold-3d API used here (keeps the kernel swappable and testable).
export type ManifoldLike = {
  add(o: ManifoldLike): ManifoldLike; subtract(o: ManifoldLike): ManifoldLike; intersect(o: ManifoldLike): ManifoldLike;
  minkowskiDifference(o: ManifoldLike): ManifoldLike; scale(v: number | [number, number, number]): ManifoldLike;
  translate(v: [number, number, number]): ManifoldLike; rotate(v: [number, number, number]): ManifoldLike; mirror(n: [number, number, number]): ManifoldLike;
  volume(): number; genus(): number; status(): string; boundingBox(): { min: number[]; max: number[] };
  getMesh(): { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array };
  isEmpty(): boolean; delete(): void;
};
type CrossSectionLike = { offset(d: number, join: string, miter?: number, seg?: number): CrossSectionLike; extrude(h: number): ManifoldLike; revolve(seg?: number, degrees?: number): ManifoldLike; translate(v: [number, number]): CrossSectionLike; area(): number; delete(): void };
export type Kernel = {
  Manifold: { new (mesh: unknown): ManifoldLike & SliceMesh; cube(s: [number, number, number], center?: boolean): ManifoldLike; cylinder(h: number, r1: number, r2: number, seg: number): ManifoldLike; union(a: ManifoldLike[]): ManifoldLike; sphere(r: number, seg?: number): ManifoldLike };
  Mesh: new (o: { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array }) => unknown;
  CrossSection: { new (polys: [number, number][][], fill?: string): CrossSectionLike; square(s: [number, number], center?: boolean): CrossSectionLike; circle(r: number, seg?: number): CrossSectionLike };
};

const SEG = 48;
const n3 = (v: V3, p: Params): [number, number, number] => [evaluate(v[0], p), evaluate(v[1], p), evaluate(v[2], p)];

/** Polygon with rounded corners (fillet radius r at each vertex), counter-clockwise. */
export function filletPolygon(pts: { x: number; y: number; r: number }[], seg = 12): [number, number][] {
  const out: [number, number][] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[(i + n - 1) % n], v = pts[i], q = pts[(i + 1) % n];
    if (!v.r) { out.push([v.x, v.y]); continue; }
    const ux = p.x - v.x, uy = p.y - v.y, wx = q.x - v.x, wy = q.y - v.y;
    const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
    const theta = Math.acos(Math.max(-1, Math.min(1, (ux * wx + uy * wy) / (lu * lw))));
    if (theta < 1e-3 || Math.PI - theta < 1e-3) { out.push([v.x, v.y]); continue; }
    const d = Math.min(v.r / Math.tan(theta / 2), lu / 2, lw / 2);
    const r = d * Math.tan(theta / 2);
    const bx = ux / lu + wx / lw, by = uy / lu + wy / lw, bl = Math.hypot(bx, by);
    const c = { x: v.x + (bx / bl) * (r / Math.sin(theta / 2)), y: v.y + (by / bl) * (r / Math.sin(theta / 2)) };
    const t1 = { x: v.x + (ux / lu) * d, y: v.y + (uy / lu) * d }, t2 = { x: v.x + (wx / lw) * d, y: v.y + (wy / lw) * d };
    let a0 = Math.atan2(t1.y - c.y, t1.x - c.x), a1 = Math.atan2(t2.y - c.y, t2.x - c.x);
    const ccw = (t1.x - c.x) * (t2.y - c.y) - (t1.y - c.y) * (t2.x - c.x) > 0;
    if (ccw) { while (a1 < a0) a1 += 2 * Math.PI; } else { while (a1 > a0) a1 -= 2 * Math.PI; }
    for (let k = 0; k <= seg; k++) { const t = a0 + ((a1 - a0) * k) / seg; out.push([c.x + r * Math.cos(t), c.y + r * Math.sin(t)]); }
  }
  return out;
}
const signedArea = (pts: [number, number][]) => pts.reduce((s, [x, y], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return s + x * y2 - x2 * y; }, 0) / 2;

/** A w × d rectangle (corner at origin) with vertical edges filleted or chamfered. */
function rectProfile(w: number, d: number, edges?: { kind: "fillet" | "chamfer"; size: number }): [number, number][] {
  const s = Math.max(0, Math.min(edges?.size ?? 0, w / 2 - 1e-3, d / 2 - 1e-3));
  if (!s) return [[0, 0], [w, 0], [w, d], [0, d]];
  if (edges!.kind === "chamfer") return [[s, 0], [w - s, 0], [w, s], [w, d - s], [w - s, d], [s, d], [0, d - s], [0, s]];
  return filletPolygon([{ x: 0, y: 0, r: s }, { x: w, y: 0, r: s }, { x: w, y: d, r: s }, { x: 0, y: d, r: s }], 10);
}

const axisRot = (axis: Axis): [number, number, number] => (axis === "x" ? [0, 90, 0] : axis === "y" ? [-90, 0, 0] : [0, 0, 0]);

/** Build one feature's solid (before add / cut). Exported for tests. */
function featureSolid(k: Kernel, f: Feature, p: Params, warnings: string[]): ManifoldLike | null {
  switch (f.type) {
    case "box": case "hollowBox": {
      const [w, d, h] = n3(f.size, p);
      if (w <= 0 || d <= 0 || h <= 0) throw new Error(`${f.id}: box sizes must be positive`);
      const edges = f.edges ? { kind: f.edges.kind, size: evaluate(f.edges.size, p) } : undefined;
      const outer = new k.CrossSection([rectProfile(w, d, edges)]).extrude(h);
      let solid = outer;
      if (f.type === "hollowBox") {
        const wall = evaluate(f.wall, p), floor = evaluate(f.floor, p);
        if (wall <= 0 || wall * 2 >= Math.min(w, d)) throw new Error(`${f.id}: wall ${wall} mm does not fit a ${w} × ${d} mm box`);
        if (floor < 0 || floor >= h) throw new Error(`${f.id}: floor ${floor} mm does not fit a ${h} mm tall box`);
        const innerEdges = edges ? { kind: edges.kind, size: Math.max(0, edges.size - wall) } : undefined;
        const cavity = new k.CrossSection([rectProfile(w - 2 * wall, d - 2 * wall, innerEdges)]).extrude(h - floor + 1).translate([wall, wall, floor]);
        solid = outer.subtract(cavity);
        outer.delete(); cavity.delete();
        if (wall < 0.8) warnings.push(`${f.id}: a ${wall} mm wall is thinner than two 0.4 mm nozzle lines: weak or unprintable.`);
      }
      return solid.translate(n3(f.at, p));
    }
    case "cylinder": {
      const d = evaluate(f.d, p), h = evaluate(f.h, p);
      if (d <= 0 || h <= 0) throw new Error(`${f.id}: cylinder sizes must be positive`);
      return k.Manifold.cylinder(h, d / 2, d / 2, SEG).rotate(axisRot(f.axis)).translate(n3(f.at, p));
    }
    case "hole": {
      const d = evaluate(f.d, p), depth = f.depth === undefined ? 10000 : evaluate(f.depth, p);
      if (d <= 0) throw new Error(`${f.id}: hole diameter must be positive`);
      // Through holes start below the point and run beyond the part; blind holes go down from the point.
      const len = f.depth === undefined ? 20000 : depth;
      const c = k.Manifold.cylinder(len, d / 2, d / 2, SEG).translate([0, 0, f.depth === undefined ? -10000 : -depth]);
      return c.rotate(axisRot(f.axis)).translate(n3(f.at, p));
    }
    case "extrude": {
      if (f.profile.length < 3) throw new Error(`${f.id}: a sketch needs at least 3 points`);
      let pts = filletPolygon(f.profile.map((q) => ({ x: evaluate(q.x, p), y: evaluate(q.y, p), r: q.r === undefined ? 0 : evaluate(q.r, p) })));
      if (signedArea(pts) < 0) pts = pts.reverse();
      const h = evaluate(f.h, p);
      if (h <= 0) throw new Error(`${f.id}: extrusion height must be positive`);
      return new k.CrossSection([pts]).extrude(h).translate(n3(f.at, p));
    }
    case "sphere": {
      const d = evaluate(f.d, p);
      if (d <= 0) throw new Error(`${f.id}: sphere diameter must be positive`);
      return k.Manifold.sphere(d / 2, SEG).translate(n3(f.at, p));
    }
    case "cone": {
      const d1 = evaluate(f.d1, p), d2 = evaluate(f.d2, p), h = evaluate(f.h, p);
      if (d1 < 0 || d2 < 0 || (d1 === 0 && d2 === 0) || h <= 0) throw new Error(`${f.id}: a cone needs a positive height and at least one positive diameter`);
      return k.Manifold.cylinder(h, d1 / 2, d2 / 2, SEG).rotate(axisRot(f.axis)).translate(n3(f.at, p));
    }
    case "torus": {
      const d = evaluate(f.d, p), tube = evaluate(f.tube, p);
      if (tube <= 0 || d <= tube) throw new Error(`${f.id}: a ring's diameter must be larger than its thickness`);
      const circle = k.CrossSection.circle(tube / 2, 24).translate([d / 2, 0]);
      const ring = circle.revolve(SEG); circle.delete();
      return ring.rotate(axisRot(f.axis)).translate(n3(f.at, p));
    }
    case "revolve": {
      if (f.profile.length < 3) throw new Error(`${f.id}: a spun profile needs at least 3 points`);
      let pts = filletPolygon(f.profile.map((q) => ({ x: evaluate(q.x, p), y: evaluate(q.y, p), r: q.r === undefined ? 0 : evaluate(q.r, p) })));
      if (pts.some(([x]) => x < -1e-9)) throw new Error(`${f.id}: profile x is the radius, so it cannot be negative`);
      if (signedArea(pts) < 0) pts = pts.reverse();
      const deg = f.degrees === undefined ? 360 : evaluate(f.degrees, p);
      if (deg <= 0 || deg > 360) throw new Error(`${f.id}: spin angle must be 1–360°`);
      const cs = new k.CrossSection([pts]);
      const solid = cs.revolve(SEG, deg); cs.delete();
      return solid.rotate(axisRot(f.axis)).translate(n3(f.at, p));
    }
    case "outline": {
      const h = evaluate(f.h, p);
      if (h <= 0) throw new Error(`${f.id}: outline height must be positive`);
      if (!f.polys.length) throw new Error(`${f.name}: the outline is empty`);
      const cs = new k.CrossSection(f.polys, f.union ? "Positive" : "EvenOdd");
      if (cs.area() < 0.01) { cs.delete(); throw new Error(`${f.name}: the outline encloses no area`); }
      const out = cs.extrude(h).translate(n3(f.at, p)); cs.delete();
      return out;
    }
    case "mesh": {
      let m: ManifoldLike;
      try {
        m = new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: new Float32Array(f.positions), triVerts: new Uint32Array(f.indices) }));
      } catch {
        throw new Error(`${f.name}: the mesh is not a closed solid (it has gaps, or edges shared by more than two faces), so a printer cannot tell inside from outside. Repair it in the program that made it, then import it again.`);
      }
      if (m.isEmpty()) { m.delete(); throw new Error(`${f.name}: the mesh encloses no volume.`); }
      const r = n3(f.rot, p);
      const out = m.rotate(r).translate(n3(f.at, p)); m.delete();
      return out;
    }
    default: return null;
  }
}

function toMeshData(m: ManifoldLike): MeshData {
  const g = m.getMesh();
  const positions = new Float32Array((g.vertProperties.length / g.numProp) * 3);
  for (let i = 0, j = 0; i < g.vertProperties.length; i += g.numProp, j += 3) { positions[j] = g.vertProperties[i]; positions[j + 1] = g.vertProperties[i + 1]; positions[j + 2] = g.vertProperties[i + 2]; }
  return { positions, indices: new Uint32Array(g.triVerts) };
}

/**
 * Cut a part too big for the printer into pieces along one axis. Each piece is the same part with two
 * cut-away boxes, so it stays editable. Optional peg holes (Ø3.2 mm, 6 mm deep) at the centre of each
 * cut take a 3 mm dowel or a length of 3 mm filament, to line the pieces up when gluing.
 * `bbox` is the evaluated (scaled) size; cuts are placed in design units.
 */
export function splitPart(def: PartDef, bbox: { min: number[]; max: number[] }, axis: Axis, pieces: number, pegs: boolean): PartDef[] {
  const s = def.scale && def.scale > 0 ? def.scale : 1;
  const ai = axis === "x" ? 0 : axis === "y" ? 1 : 2;
  const lo = bbox.min.map((v) => v / s), hi = bbox.max.map((v) => v / s);
  const len = (hi[ai] - lo[ai]) / pieces, big = 4 * Math.max(...hi.map((v, i) => v - lo[i])) + 1000;
  const centre = lo.map((v, i) => (v + hi[i]) / 2);
  const box = (from: number, to: number, id: string): Feature => {
    const at = lo.map((v) => v - big / 4) as [number, number, number]; const size = [big, big, big] as [number, number, number];
    at[ai] = from; size[ai] = to - from;
    return { id, type: "box", size, at, op: "cut" };
  };
  return Array.from({ length: pieces }, (_, i) => {
    const a = lo[ai] + i * len, b = a + len;
    const features: Feature[] = [...def.features];
    if (i > 0) features.push(box(lo[ai] - big, a, `cut-below-${i}`));
    if (i < pieces - 1) features.push(box(b, hi[ai] + big, `cut-above-${i}`));
    if (pegs) {
      const at = (c: number) => { const p = [...centre] as [number, number, number]; p[ai] = c; return p; };
      // Blind holes run from the point back along the axis, into the material on each side of a cut.
      // The part is scaled after its features, so peg sizes are divided by the scale to stay 3.2 mm.
      if (i > 0) features.push({ id: `peg-below-${i}`, type: "hole", d: 3.2 / s, at: at(a + 6 / s), axis, depth: 6 / s });
      if (i < pieces - 1) features.push({ id: `peg-above-${i}`, type: "hole", d: 3.2 / s, at: at(b), axis, depth: 6 / s });
    }
    // A joint point on each cut face, at the same place on both pieces: snap one onto the other and
    // the pieces line up exactly as in the original part.
    const mounts: Mount[] = [...def.mounts];
    const face = (c: number): V3 => { const p = [...centre] as [number, number, number]; p[ai] = c; return p; };
    if (i > 0) mounts.push({ id: `join-${i}`, name: `Joins piece ${i}`, kind: "surface", at: face(a), axis });
    if (i < pieces - 1) mounts.push({ id: `join-${i + 1}`, name: `Joins piece ${i + 2}`, kind: "surface", at: face(b), axis });
    return { ...def, id: `${def.id.slice(0, 40)}-${i + 1}`, name: `${def.name.slice(0, 64)} (piece ${i + 1} of ${pieces})`, features, mounts, revision: 1, source: `Cut from ${def.name} along ${axis.toUpperCase()}${pegs ? ": peg holes Ø3.2 mm at the centre of each cut (check they land in solid material)" : ""}.` };
  });
}

/** A short fingerprint of mesh data (FNV-1a over the numbers), for caching and change detection. */
export function meshHash(positions: ArrayLike<number>, indices: ArrayLike<number>): string {
  let h = 0x811c9dc5;
  const mix = (v: number) => { h ^= v & 0xffffffff; h = Math.imul(h, 0x01000193) >>> 0; };
  for (let i = 0; i < positions.length; i++) mix(Math.round(positions[i] * 1e4));
  for (let i = 0; i < indices.length; i++) mix(indices[i]);
  return `${h.toString(16)}-${positions.length / 3}-${indices.length / 3}`;
}
/** Feature list with mesh data replaced by its fingerprint (cheap to compare and to log). */
export const featureKey = (features: Feature[]) => JSON.stringify(features.map((f) => (f.type === "mesh" ? { ...f, positions: undefined, indices: undefined } : f)));

const opOf = (f: Feature): Op => (f.type === "hole" ? "cut" : "op" in f ? f.op : "add");

/** Evaluate a part definition to a watertight mesh. Throws with a learner-readable message on bad input. */
export function evaluatePart(k: Kernel, part: PartDef): EvalResult {
  const params = resolveParams(part.params);
  const warnings: string[] = [];
  const built = new Map<string, { solid: ManifoldLike; op: Op; colour?: string }>();
  let solid: ManifoldLike | null = null;
  const base = isColour(part.colour) ? part.colour.toLowerCase() : DEFAULT_COLOUR;
  const colourOf = (f: Feature) => (isColour(f.colour) ? f.colour.toLowerCase() : undefined);
  // Multi-colour: remember every added solid in order (with its colour), to split the result into regions.
  const multi = part.features.some((f) => colourOf(f) && colourOf(f) !== base);
  const adds: { solid: ManifoldLike; colour?: string }[] = [];
  const remember = (s: ManifoldLike, op: Op, colour?: string) => { if (multi && op === "add") adds.push({ solid: s.translate([0, 0, 0]), colour }); };
  const apply = (s: ManifoldLike, op: Op) => {
    if (!solid) { if (op === "cut") { s.delete(); return; } solid = s; return; }
    const next: ManifoldLike = op === "add" ? solid.add(s) : solid.subtract(s);
    solid.delete(); s.delete(); solid = next;
  };
  for (const f of part.features) {
    if (f.type === "mirror" || f.type === "pattern" || f.type === "polar") {
      const sources = f.of.map((id) => { const b = built.get(id); if (!b) throw new Error(`${f.id}: refers to “${id}”, which is not an earlier feature`); return b; });
      const copies: { solid: ManifoldLike; op: Op; colour?: string }[] = [];
      if (f.type === "mirror") {
        const off = evaluate(f.offset, params);
        const normal: [number, number, number] = f.plane === "x" ? [1, 0, 0] : f.plane === "y" ? [0, 1, 0] : [0, 0, 1];
        const shift: [number, number, number] = [normal[0] * 2 * off, normal[1] * 2 * off, normal[2] * 2 * off];
        for (const s of sources) copies.push({ solid: s.solid.mirror(normal).translate(shift), op: s.op, colour: s.colour });
      } else if (f.type === "pattern") {
        const count = Math.round(evaluate(f.count, params)), step = n3(f.step, params);
        if (count < 1 || count > 200) throw new Error(`${f.id}: pattern count must be 1–200`);
        for (let c = 1; c < count; c++) for (const s of sources) copies.push({ solid: s.solid.translate([step[0] * c, step[1] * c, step[2] * c]), op: s.op, colour: s.colour });
      } else {
        const count = Math.round(evaluate(f.count, params)), c0 = n3(f.center, params);
        if (count < 2 || count > 200) throw new Error(`${f.id}: polar count must be 2–200`);
        for (let c = 1; c < count; c++) {
          const a = (360 * c) / count;
          const rot: [number, number, number] = f.axis === "x" ? [a, 0, 0] : f.axis === "y" ? [0, a, 0] : [0, 0, a];
          for (const s of sources) copies.push({ solid: s.solid.translate([-c0[0], -c0[1], -c0[2]]).rotate(rot).translate(c0), op: s.op, colour: s.colour });
        }
      }
      for (const c of copies) { remember(c.solid, c.op, c.colour); apply(c.solid, c.op); }
      continue;
    }
    if (f.type === "shell") {
      if (!solid) throw new Error(`${f.id}: add a solid before hollowing it`);
      const wall = evaluate(f.wall, params);
      if (wall < 0.4) throw new Error(`${f.id}: a shell wall must be at least 0.4 mm (one nozzle line)`);
      const cur = solid as ManifoldLike;
      const tris = cur.getMesh().triVerts.length / 3;
      if (tris > 40000) throw new Error(`${f.id}: this shape has ${tris} triangles, too many to hollow here. Hollow it in the program that made it, or print it with low infill (which is also light).`);
      const ball = k.Manifold.sphere(wall, 8);
      let inner = cur.minkowskiDifference(ball); ball.delete();
      if (inner.isEmpty()) { inner.delete(); throw new Error(`${f.id}: a ${wall} mm wall leaves no hollow inside this part: use a thinner wall.`); }
      if (f.openTop) { const up = inner.translate([0, 0, wall + 0.5]); const both = inner.add(up); inner.delete(); up.delete(); inner = both; }
      const hollow = cur.subtract(inner); inner.delete(); cur.delete(); solid = hollow;
      if (wall < 0.8) warnings.push(`${f.id}: a ${wall} mm wall is thinner than two nozzle lines: fragile.`);
      continue;
    }
    const s = featureSolid(k, f, params, warnings);
    if (!s) continue;
    // Keep a copy for mirror / pattern features that refer to this one.
    built.set(f.id, { solid: s.translate([0, 0, 0]), op: opOf(f), colour: colourOf(f) });
    remember(s, opOf(f), colourOf(f));
    apply(s, opOf(f));
  }
  for (const b of built.values()) b.solid.delete();
  let final = solid as ManifoldLike | null;
  if (!final || final.isEmpty()) { for (const a of adds) a.solid.delete(); throw new Error("The part is empty: add a solid feature first (a box, cylinder or sketch)."); }
  const scale = typeof part.scale === "number" && Number.isFinite(part.scale) && part.scale > 0 ? part.scale : 1;
  if (scale < 0.01 || scale > 100) throw new Error("Scale must be between 1 % and 10 000 %.");
  if (scale !== 1) {
    const s2 = final.scale(scale); final.delete(); final = s2;
    for (const a of adds) { const s3 = a.solid.scale(scale); a.solid.delete(); a.solid = s3; }
  }
  // Colour regions: later features win where they overlap earlier ones; anything not covered by a
  // coloured feature prints in the part's colour.
  let regions: EvalResult["regions"];
  if (multi) {
    const byColour = new Map<string, ManifoldLike>();
    const put = (colour: string, r: ManifoldLike) => { if (r.isEmpty()) { r.delete(); return; } const prev = byColour.get(colour); if (prev) { byColour.set(colour, prev.add(r)); prev.delete(); r.delete(); } else byColour.set(colour, r); };
    let remaining = final.translate([0, 0, 0]);
    for (let i = adds.length - 1; i >= 0; i--) {
      const a = adds[i];
      put(a.colour ?? base, remaining.intersect(a.solid));
      const rest = remaining.subtract(a.solid); remaining.delete(); remaining = rest;
      a.solid.delete();
    }
    put(base, remaining);
    regions = [...byColour.entries()].map(([colour, r]) => { const out = { colour, mesh: toMeshData(r), volume: r.volume() }; r.delete(); return out; }).filter((r) => r.volume > 1e-3);
    if (regions.length < 2) regions = undefined;
  }
  const m = final.getMesh();
  const positions = new Float32Array((m.vertProperties.length / m.numProp) * 3);
  for (let i = 0, j = 0; i < m.vertProperties.length; i += m.numProp, j += 3) { positions[j] = m.vertProperties[i]; positions[j + 1] = m.vertProperties[i + 1]; positions[j + 2] = m.vertProperties[i + 2]; }
  const bb = final.boundingBox();
  const result: EvalResult = {
    mesh: { positions, indices: new Uint32Array(m.triVerts) },
    volume: final.volume(),
    bbox: { min: [bb.min[0], bb.min[1], bb.min[2]], max: [bb.max[0], bb.max[1], bb.max[2]] },
    watertight: final.status() === "NoError",
    genus: final.genus(),
    mounts: part.mounts.map((mt) => ({ id: mt.id, name: mt.name, kind: mt.kind, at: n3(mt.at, params).map((v) => v * scale) as [number, number, number], axis: mt.axis, ...(mt.d !== undefined ? { d: evaluate(mt.d, params) * scale } : {}) })),
    params,
    warnings,
    ...(regions ? { regions } : {}),
  };
  final.delete();
  return result;
}
