// Wire drawing. Routing only changes how a wire LOOKS; its two endpoints (real pins) never change
// here, so tidying a layout can never silently alter the circuit.

import type { WireRoute } from "@/lib/studio/circuit";

export type Pt = { x: number; y: number };
const STUB = 14;

const same = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;

/** Drop repeated and collinear points so paths stay clean. */
export function simplify(points: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of points) {
    if (out.length && same(out[out.length - 1], p)) continue;
    if (out.length >= 2) {
      const a = out[out.length - 2], b = out[out.length - 1];
      const collinear = (Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - p.x) < 0.01) || (Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - p.y) < 0.01);
      if (collinear) { out[out.length - 1] = p; continue; }
    }
    out.push(p);
  }
  return out;
}

/** Tidy right-angle route from a to b that leaves and enters each pin in its natural direction. */
export function orthogonalPoints(a: Pt, b: Pt, da: Pt, db: Pt, waypoints: Pt[] = []): Pt[] {
  const s1 = { x: a.x + da.x * STUB, y: a.y + da.y * STUB };
  const s2 = { x: b.x + db.x * STUB, y: b.y + db.y * STUB };
  const pts: Pt[] = [a, s1];
  if (waypoints.length) {
    let prev = s1;
    for (const w of [...waypoints, s2]) { pts.push({ x: w.x, y: prev.y }, w); prev = w; }
  } else {
    const verticalA = da.x === 0, verticalB = db.x === 0;
    if (verticalA && verticalB) { const ym = (s1.y + s2.y) / 2; pts.push({ x: s1.x, y: ym }, { x: s2.x, y: ym }); }
    else if (!verticalA && !verticalB) { const xm = (s1.x + s2.x) / 2; pts.push({ x: xm, y: s1.y }, { x: xm, y: s2.y }); }
    else if (verticalA) pts.push({ x: s1.x, y: s2.y });
    else pts.push({ x: s2.x, y: s1.y });
    pts.push(s2);
  }
  pts.push(b);
  return simplify(pts);
}

/** SVG path for a wire. */
export function wirePath(a: Pt, b: Pt, da: Pt, db: Pt, route: WireRoute = "curve", waypoints: Pt[] = []): string {
  if (route === "straight") return polyline([a, ...waypoints, b]);
  if (route === "orthogonal") return polyline(orthogonalPoints(a, b, da, db, waypoints));
  if (!waypoints.length) {
    const reach = Math.min(110, Math.max(40, Math.hypot(b.x - a.x, b.y - a.y) / 3));
    return `M${a.x},${a.y} C${a.x + da.x * reach},${a.y + da.y * reach} ${b.x + db.x * reach},${b.y + db.y * reach} ${b.x},${b.y}`;
  }
  // Smooth curve through the bend points (Catmull-Rom converted to cubic Béziers).
  const pts = [a, ...waypoints, b];
  let d = `M${a.x},${a.y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    d += ` C${p1.x + (p2.x - p0.x) / 6},${p1.y + (p2.y - p0.y) / 6} ${p2.x - (p3.x - p1.x) / 6},${p2.y - (p3.y - p1.y) / 6} ${p2.x},${p2.y}`;
  }
  return d;
}

export const polyline = (pts: Pt[]) => pts.map((p, i) => `${i ? "L" : "M"}${round(p.x)},${round(p.y)}`).join(" ");
const round = (n: number) => Math.round(n * 100) / 100;

function distToSegment(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Insert a bend point at `at`, in the segment of [a, ...waypoints, b] closest to it. */
export function insertWaypoint(a: Pt, b: Pt, waypoints: Pt[], at: Pt): Pt[] {
  const pts = [a, ...waypoints, b];
  let best = 0, bestD = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distToSegment(at, pts[i], pts[i + 1]);
    if (d < bestD) { bestD = d; best = i; }
  }
  const next = [...waypoints];
  next.splice(best, 0, at);
  return next;
}

/** Nearest pin to a point, within `radius`, optionally excluding some endpoints. */
export function nearestPin<T extends { endpoint: string; x: number; y: number }>(pins: T[], at: Pt, radius: number, exclude: ReadonlySet<string> = new Set()): T | null {
  let best: T | null = null, bestD = radius;
  for (const pin of pins) {
    if (exclude.has(pin.endpoint)) continue;
    const d = Math.hypot(pin.x - at.x, pin.y - at.y);
    if (d <= bestD) { best = pin; bestD = d; }
  }
  return best;
}
