// Mechanical fit: do two parts' mounting holes line up, and do bodies overlap? Pure maths on
// world-space positions so it can be explained to the learner in millimetres.

export type Vec = [number, number, number];
export type Transform = { pos: Vec; rot: Vec };   // rot: degrees about X, then Y, then Z

const rad = (d: number) => (d * Math.PI) / 180;
/** Apply a body transform to a point in body coordinates. */
export function toWorld(t: Transform, p: Vec): Vec {
  let [x, y, z] = p;
  const [ax, ay, az] = t.rot.map(rad);
  [y, z] = [y * Math.cos(ax) - z * Math.sin(ax), y * Math.sin(ax) + z * Math.cos(ax)];
  [x, z] = [x * Math.cos(ay) + z * Math.sin(ay), -x * Math.sin(ay) + z * Math.cos(ay)];
  [x, y] = [x * Math.cos(az) - y * Math.sin(az), x * Math.sin(az) + y * Math.cos(az)];
  return [x + t.pos[0], y + t.pos[1], z + t.pos[2]];
}
const dist = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export type Hole = { name: string; at: Vec; d: number };
export type HoleMatch = { a: string; b: string; offset: number; ok: boolean; dA: number; dB: number };
export type FitReport = { ok: boolean; matches: HoleMatch[]; messages: string[] };

/**
 * Pair each hole of part A with the nearest unused hole of part B (both in world space) and say
 * how far apart they are. Holes within `tolerance` mm line up; a screw also needs the clearance
 * hole to be at least the screw size.
 */
export function holeFit(a: { name: string; t: Transform; holes: Hole[] }, b: { name: string; t: Transform; holes: Hole[] }, tolerance = 0.5): FitReport {
  const wa = a.holes.map((h) => ({ ...h, w: toWorld(a.t, h.at) }));
  const wb = b.holes.map((h) => ({ ...h, w: toWorld(b.t, h.at) }));
  const used = new Set<number>();
  const matches: HoleMatch[] = [];
  for (const h of wa) {
    let best = -1, bd = Infinity;
    wb.forEach((g, i) => { if (!used.has(i)) { const d = dist(h.w, g.w); if (d < bd) { bd = d; best = i; } } });
    if (best < 0) break;
    used.add(best);
    matches.push({ a: h.name, b: wb[best].name, offset: bd, ok: bd <= tolerance, dA: h.d, dB: wb[best].d });
  }
  const messages = matches.filter((m) => !m.ok).map((m) => `${b.name} “${m.b}” is ${m.offset.toFixed(1)} mm away from ${a.name} “${m.a}”: the screw will not go through both.`);
  if (a.holes.length !== b.holes.length) messages.push(`${a.name} has ${a.holes.length} mounting holes and ${b.name} has ${b.holes.length}: ${Math.abs(a.holes.length - b.holes.length)} will be unused.`);
  return { ok: matches.length > 0 && matches.every((m) => m.ok), matches, messages };
}

/** Axis-aligned world bounding box of a body (box corners transformed), for quick overlap checks. */
export function worldBox(t: Transform, size: Vec): { min: Vec; max: Vec } {
  const pts: Vec[] = [];
  for (const x of [0, size[0]]) for (const y of [0, size[1]]) for (const z of [0, size[2]]) pts.push(toWorld(t, [x, y, z]));
  return { min: [0, 1, 2].map((i) => Math.min(...pts.map((p) => p[i]))) as Vec, max: [0, 1, 2].map((i) => Math.max(...pts.map((p) => p[i]))) as Vec };
}
export function boxOverlap(a: { min: Vec; max: Vec }, b: { min: Vec; max: Vec }) {
  const d = [0, 1, 2].map((i) => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i]));
  return d.every((v) => v > 0) ? d[0] * d[1] * d[2] : 0;
}
