// Hollowing for resin printing, drain holes, and the two things that go wrong with hollow resin parts:
// - a sealed cavity keeps liquid resin inside for ever (it leaks, or cracks the part as it slowly cures);
// - a cavity open only towards the film works like a suction cup at every peel.
// The part hangs upside down, so build z = 0 is at the plate and the highest build z points at the vat.

import type { Pt } from "@/lib/workshop/slicer";
import type { CS, M, ResinKernel } from "./resin";

/** A round hole drilled sideways through the wall: from `from` along `dir` for `length` mm, at height z. */
export type Drain = { kind: "vent" | "drain"; from: Pt; dir: Pt; length: number; z: number; r: number };
export type Hollowed = { solid: M; cavity: M; drains: Drain[]; cavities: number };

const area = (p: Pt[]) => p.reduce((a, [x1, y1], i) => { const [x2, y2] = p[(i + 1) % p.length]; return a + (x1 * y2 - x2 * y1) / 2; }, 0);

/** Distance from (x, y) along dir to the first edge of polys, or Infinity. */
function firstEdge(polys: Pt[][], [x, y]: Pt, [dx, dy]: Pt) {
  let best = Infinity;
  for (const p of polys) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, ay] = p[j], ex = p[i][0] - ax, ey = p[i][1] - ay, det = ex * dy - ey * dx;
    if (Math.abs(det) < 1e-12) continue;
    const t = (ex * (ay - y) - ey * (ax - x)) / det, u = (dx * (ay - y) - dy * (ax - x)) / det;
    if (t > 1e-9 && u >= 0 && u <= 1) best = Math.min(best, t);
  }
  return best;
}

/**
 * Hollow a placed part, leaving walls of at least `wall` mm everywhere, as a resin slicer does: a slab of
 * the cavity is the part's section there, kept `wall` away from the surface of that section and of every
 * section within `wall` above and below (to about 0.05 mm on curved parts). Returns null when nothing is left inside. `part` is not changed.
 */
export function hollow(k: ResinKernel, part: M, step: number, wall: number, drains: number, drainDiameter: number, pointIn: (o: Pt[]) => Pt): Hollowed | null {
  const { min, max } = part.boundingBox();
  const n = Math.ceil((max[2] - min[2]) / step - 1e-6);
  // Outlines are tidied to 0.02 mm: it is the inside of a cavity, and fine outlines make the kernel very slow.
  const tidy = (c: CS) => { const t = c.simplify(0.02); c.delete(); return t; };
  const sections = Array.from({ length: n }, (_, i) => tidy(part.slice(Math.min(min[2] + (i + 0.5) * step, max[2] - 1e-4))));
  // Neighbours to keep clear of: up to about ten each side, always the farthest one within the wall.
  const reach = Math.ceil(wall / step - 1e-6), stride = Math.max(1, Math.floor(reach / 10));
  const near: number[] = [];
  for (let m = reach; m > 0; m -= stride) near.push(m);
  const shrunk = new Map<string, CS>();
  const shrink = (i: number, m: number) => {
    const key = `${i}:${m}`;
    let c = shrunk.get(key);
    if (!c) { const d = Math.max(0, m - 1) * step; c = tidy(sections[i].offset(-Math.sqrt(Math.max(0, wall * wall - d * d)), "Round", 2, 24)); shrunk.set(key, c); }
    return c;
  };
  const slabs: M[] = [];
  for (let i = reach; i < n - reach; i++) {
    let c = shrink(i, 0).simplify(0);
    for (const m of near) for (const j of [i - m, i + m]) { if (c.isEmpty()) break; const next = c.intersect(shrink(j, m)); c.delete(); c = next; }
    c = tidy(c);
    // Slivers narrower than a few pixels only trap resin: leave them solid.
    const keep = c.toPolygons().some((p) => area(p) > 2);
    if (keep) { const s = c.extrude(step + 0.001); slabs.push(s.translate([0, 0, min[2] + i * step])); s.delete(); }
    c.delete();
    for (const m of [0, ...near]) { const old = `${i - reach}:${m}`; shrunk.get(old)?.delete(); shrunk.delete(old); }
  }
  for (const c of shrunk.values()) c.delete();
  if (!slabs.length) { for (const c of sections) c.delete(); return null; }
  const all = k.Manifold.union(slabs); for (const s of slabs) s.delete();
  const pieces = all.decompose(); all.delete();
  const rooms = pieces.filter((p) => p.volume() > 50);
  for (const p of pieces) if (!rooms.includes(p)) p.delete();
  if (!rooms.length) { for (const c of sections) c.delete(); return null; }

  // Each cavity: a vent beside the plate end (air gets in, so the cavity does not suck on the film) and a
  // drain at the vat end (the lowest point while it hangs, so the resin runs out). Sideways through the
  // nearest wall, level with the cavity's end, so no puddle is left.
  const holes: Drain[] = [];
  const r = drainDiameter / 2;
  for (const room of rooms) {
    const b = room.boundingBox(), tall = b.max[2] - b.min[2];
    const ends: ["vent" | "drain", number][] = tall < 4 * r + 1 ? [["vent", (b.min[2] + b.max[2]) / 2]] : [["vent", b.min[2] + r], ["drain", b.max[2] - r]];
    for (const [kind, z] of ends.slice(0, drains)) {
      const inner = room.slice(z), polys = inner.toPolygons(); inner.delete();
      const largest = polys.reduce<Pt[] | null>((a, p) => (!a || area(p) > area(a) ? p : a), null);
      if (!largest) continue;
      const c = pointIn(largest), outer = sections[Math.min(n - 1, Math.max(0, Math.floor((z - min[2]) / step)))].toPolygons();
      const ways = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as Pt[]).map((dir) => ({ dir, a: firstEdge(polys, c, dir), b: firstEdge(outer, c, dir) })).filter((w) => Number.isFinite(w.a) && Number.isFinite(w.b));
      const way = ways.reduce<(typeof ways)[number] | null>((a, w) => (!a || w.b - w.a < a.b - a.a - 1e-6 ? w : a), null);
      if (!way) continue;
      const start = Math.max(0, way.a - r);
      holes.push({ kind, from: [c[0] + way.dir[0] * start, c[1] + way.dir[1] * start], dir: way.dir, length: way.b - start + 2 * r, z, r });
    }
  }
  for (const c of sections) c.delete();
  const cavity = k.Manifold.union(rooms); for (const p of rooms) p.delete();
  let solid = part.subtract(cavity);
  for (const h of holes) {
    const up = k.Manifold.cylinder(h.length, r, r, 32);
    const lying = up.rotate(h.dir[0] ? [0, 90 * h.dir[0], 0] : [-90 * h.dir[1], 0, 0]); up.delete();
    const tool = lying.translate([h.from[0], h.from[1], h.z]); lying.delete();
    const next = solid.subtract(tool); tool.delete(); solid.delete(); solid = next;
  }
  return { solid, cavity, drains: holes, cavities: rooms.length };
}

/** A vertical support from `base` to `z` at (x, y) would stand in, and block, one of the drain holes. */
export const blocksDrain = (drains: Drain[], x: number, y: number, base: number, z: number, shaft: number) => drains.some((d) => {
  const along = (x - d.from[0]) * d.dir[0] + (y - d.from[1]) * d.dir[1], across = Math.abs((x - d.from[0]) * d.dir[1] - (y - d.from[1]) * d.dir[0]);
  return along > -shaft && along < d.length + shaft && across < d.r + shaft / 2 && z > d.z - d.r && base < d.z + d.r;
});

/** Spaces completely closed in by the solid (they come out of the kernel as inside-out pieces): how many, and their volume, mm³. */
export function sealedVoids(solid: M) {
  // Group the triangles into separate shells (what decompose() does, which takes a minute with 1000 supports).
  const m = solid.getMesh(), n = m.numProp, v = m.vertProperties, t = m.triVerts;
  const up = Int32Array.from({ length: v.length / n }, (_, i) => i);
  const root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const join = (a: number, b: number) => { up[root(a)] = root(b); };
  for (let i = 0; i < (m.mergeFromVert?.length ?? 0); i++) join(m.mergeFromVert![i], m.mergeToVert![i]);
  for (let i = 0; i < t.length; i += 3) { join(t[i], t[i + 1]); join(t[i], t[i + 2]); }
  const shells = new Map<number, number>();
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i] * n, t[i + 1] * n, t[i + 2] * n], r = root(t[i]);
    shells.set(r, (shells.get(r) ?? 0) + (v[a] * (v[b + 1] * v[c + 2] - v[b + 2] * v[c + 1]) + v[a + 1] * (v[b + 2] * v[c] - v[b] * v[c + 2]) + v[a + 2] * (v[b] * v[c + 1] - v[b + 1] * v[c])) / 6);
  }
  const inner = [...shells.values()].filter((x) => x < -0.5);
  return { count: inner.length, volume: inner.reduce((x, y) => x - y, 0) };
}

/** Air pressure, N/mm²: the most a cavity closed against the film can pull back when the layer is peeled. */
const ATMOSPHERE = 0.101;
export type Suction = { area: number; fromZ: number; toZ: number; force: number };
/**
 * Find suction cups: hollows that open only towards the film. Going up from the plate, the empty space inside
 * a layer is vented if the layer before leaves it open to the outside, or if it joins a space that is
 * vented. Returns the worst one (at least 20 mm² across and 1 mm deep), or null.
 */
export function suction(k: ResinKernel, layers: { z: number; polys: Pt[][] }[]): Suction | null {
  type Space = { cs: CS; area: number; vented: boolean; from: number };
  let below: Space[] = [], outer: CS | null = null, worst: Suction | null = null;
  const overlap = (a: CS, b: CS) => { const c = a.intersect(b), v = c.area(); c.delete(); return v > 0.01; };
  layers.forEach((l, i) => {
    const spaces = l.polys.filter((p) => area(p) < -1).map((p): Space => {
      const cs = new k.CrossSection([[...p].reverse()], "Positive"), a = -area(p);
      let vented = false, from = l.z;
      if (outer) { const out = cs.subtract(outer); vented = out.area() > 0.01; out.delete(); }
      for (const s of vented ? [] : below) if (overlap(cs, s.cs)) { if (s.vented) vented = true; else from = Math.min(from, s.from); }
      return { cs, area: a, vented, from };
    });
    for (const s of spaces) if (!s.vented && s.area >= 20 && l.z - s.from >= 1 && (!worst || s.area > worst.area)) worst = { area: s.area, fromZ: s.from, toZ: l.z, force: s.area * ATMOSPHERE };
    for (const s of below) s.cs.delete();
    below = spaces; outer?.delete();
    const next = layers[i + 1];
    outer = next?.polys.some((p) => area(p) < -1) ? new k.CrossSection(l.polys.filter((p) => area(p) > 0), "Positive") : null;
  });
  for (const s of below) s.cs.delete();
  outer = null;
  return worst;
}
