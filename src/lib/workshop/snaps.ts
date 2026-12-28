// Object snaps for the drawing board, as in AutoCAD: while drawing, the pointer jumps to an exact
// point of what is already drawn when it comes close: an endpoint, the midpoint of a segment or an
// arc, the centre of a circle or arc, or where two lines / arcs / circles cross. Each kind can be
// switched on or off. All geometry here is exact (no display approximation): arcs and circles are
// handled as true curves.

import { arcGeom, dist, hasBends, outlinePolys, pathPieces, type SkPt, type SkShape, type Sketch } from "./sketch";

export type SnapKind = "end" | "mid" | "cen" | "int";
export const SNAP_KINDS: SnapKind[] = ["end", "mid", "cen", "int"];
export const SNAP_NAME: Record<SnapKind, string> = { end: "Endpoint", mid: "Midpoint", cen: "Centre", int: "Intersection" };
export type SnapHit = { pt: SkPt; kind: SnapKind };

/** Pieces of the drawing that snaps are found on. */
type Seg = { a: SkPt; b: SkPt; owner: string };
export type Curve = { c: SkPt; r: number; /** Arcs: start angle and signed sweep (radians); circles: none. */ a0?: number; sweep?: number; owner: string };

/** More pieces than this and intersections are not looked for (they are found pair by pair). */
const MAX_INT_PIECES = 800;
const TAU = 2 * Math.PI;

/** The exact segments, arcs and circles of a drawing, with its end, middle and centre points. */
export function drawnPieces(sk: Sketch): { segs: Seg[]; curves: Curve[]; ends: SkPt[]; mids: SkPt[]; cens: SkPt[] } {
  const segs: Seg[] = [], curves: Curve[] = [], ends: SkPt[] = [], mids: SkPt[] = [], cens: SkPt[] = [];
  const addPath = (pts: SkPt[], closed: boolean, owner: string) => {
    const n = pts.length;
    for (const p of pts) ends.push(p);
    for (let i = 0; i + (closed ? 0 : 1) < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      if (dist(a, b) < 1e-9) continue;
      segs.push({ a, b, owner }); mids.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    }
  };
  for (const s of sk.shapes) addShape(s);
  function addShape(s: SkShape) {
    switch (s.kind) {
      case "circle": {
        const r = dist(s.pts[0], s.pts[1]);
        if (r > 1e-9) { cens.push(s.pts[0]); curves.push({ c: s.pts[0], r, owner: s.id }); }
        return;
      }
      case "arc": {
        if (s.pts.length !== 3) return;
        const g = arcGeom(s.pts[0], s.pts[1], s.pts[2]);
        if (!g) return;
        ends.push(s.pts[0], s.pts[2]); cens.push(g.c);
        const m = g.a0 + g.sweep / 2;
        mids.push([g.c[0] + g.r * Math.cos(m), g.c[1] + g.r * Math.sin(m)]);
        curves.push({ c: g.c, r: g.r, a0: g.a0, sweep: g.sweep, owner: s.id });
        return;
      }
      case "line": if (s.pts.length === 2) addPath(s.pts, false, s.id); return;
      // Text snaps at its start point only (AutoCAD's insertion snap): its strokes are not edges.
      case "text": if (s.pts.length === 2) ends.push(s.pts[0]); return;
      case "poly": {
        const ps = s.radii?.some((r) => r > 0) || hasBends(s) ? pathPieces(s.pts, !s.open, s.radii, s.bulges) : null;
        if (!ps?.some((q) => q.kind === "arc")) { addPath(s.pts, !s.open, s.id); return; }
        // Rounded corners and curved edges: the straight parts run between the arcs' ends; each arc has its centre and middle.
        for (const q of ps) {
          if (q.kind === "seg") {
            const { a, b } = q;
            ends.push(a, b);
            if (dist(a, b) > 1e-9) { segs.push({ a, b, owner: s.id }); mids.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); }
            continue;
          }
          const m = q.a0 + q.sweep / 2;
          if (q.edge !== undefined) ends.push(s.pts[q.edge], s.pts[(q.edge + 1) % s.pts.length]);
          cens.push(q.c); mids.push([q.c[0] + q.r * Math.cos(m), q.c[1] + q.r * Math.sin(m)]);
          curves.push({ c: q.c, r: q.r, a0: q.a0, sweep: q.sweep, owner: s.id });
        }
        return;
      }
      case "rect": for (const p of outlinePolys(s)) addPath(p, true, s.id); return;
      case "wall":
        // The centre line (as drawn) and both faces of the wall.
        addPath(s.pts, !!s.closed, s.id);
        for (const p of outlinePolys(s)) addPath(p, true, `${s.id}:face`);
        return;
    }
  }
  return { segs, curves, ends, mids, cens };
}

/** Is angle t (radians) on the curve (always, for a circle)? */
function onCurve(cv: Curve, t: number) {
  if (cv.sweep === undefined || cv.a0 === undefined) return true;
  const rel = cv.sweep >= 0 ? (((t - cv.a0) % TAU) + TAU) % TAU : (((cv.a0 - t) % TAU) + TAU) % TAU;
  return rel <= Math.abs(cv.sweep) + 1e-9;
}
const onCurvePt = (cv: Curve, p: SkPt) => onCurve(cv, Math.atan2(p[1] - cv.c[1], p[0] - cv.c[0]));

/** Where two segments cross (including touching at an end), or null. */
export function segSeg(a: SkPt, b: SkPt, c: SkPt, d: SkPt): SkPt | null {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12 * Math.max(1, Math.hypot(rx, ry) * Math.hypot(sx, sy))) return null;   // parallel
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  const e = 1e-9;
  if (t < -e || t > 1 + e || u < -e || u > 1 + e) return null;
  return [a[0] + t * rx, a[1] + t * ry];
}
/** Where a segment crosses a circle or arc. */
export function segCurve(a: SkPt, b: SkPt, cv: Curve): SkPt[] {
  const dx = b[0] - a[0], dy = b[1] - a[1], fx = a[0] - cv.c[0], fy = a[1] - cv.c[1];
  const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - cv.r * cv.r;
  if (A < 1e-18) return [];
  const disc = B * B - 4 * A * C;
  if (disc < -1e-9 * A * cv.r * cv.r) return [];
  const sq = Math.sqrt(Math.max(0, disc)), out: SkPt[] = [];
  for (const t of sq < 1e-12 ? [-B / (2 * A)] : [(-B - sq) / (2 * A), (-B + sq) / (2 * A)]) {
    if (t < -1e-9 || t > 1 + 1e-9) continue;
    const p: SkPt = [a[0] + t * dx, a[1] + t * dy];
    if (onCurvePt(cv, p)) out.push(p);
  }
  return out;
}
/** Where two circles / arcs cross. */
export function curveCurve(p: Curve, q: Curve): SkPt[] {
  const d = dist(p.c, q.c);
  if (d < 1e-12 || d > p.r + q.r + 1e-9 || d < Math.abs(p.r - q.r) - 1e-9) return [];
  const a = (p.r * p.r - q.r * q.r + d * d) / (2 * d), h = Math.sqrt(Math.max(0, p.r * p.r - a * a));
  const mx = p.c[0] + (a * (q.c[0] - p.c[0])) / d, my = p.c[1] + (a * (q.c[1] - p.c[1])) / d;
  const ox = (-(q.c[1] - p.c[1]) * h) / d, oy = ((q.c[0] - p.c[0]) * h) / d;
  const pts: SkPt[] = h < 1e-12 ? [[mx, my]] : [[mx + ox, my + oy], [mx - ox, my - oy]];
  return pts.filter((x) => onCurvePt(p, x) && onCurvePt(q, x));
}

export type SnapPoints = Record<SnapKind, SkPt[]>;
/** Every snap point of a drawing (worked out once per change of the drawing, not per pointer move). */
export function snapPoints(sk: Sketch): SnapPoints {
  const { segs, curves, ends, mids, cens } = drawnPieces(sk);
  const ints: SkPt[] = [];
  if (segs.length + curves.length <= MAX_INT_PIECES) {
    for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
      const s = segs[i], t = segs[j];
      // Neighbouring segments of one shape meet at their shared corner: that is an endpoint already.
      if (s.owner === t.owner && (dist(s.b, t.a) < 1e-9 || dist(s.a, t.b) < 1e-9 || dist(s.a, t.a) < 1e-9 || dist(s.b, t.b) < 1e-9)) continue;
      const p = segSeg(s.a, s.b, t.a, t.b);
      if (p) ints.push(p);
    }
    for (const s of segs) for (const cv of curves) ints.push(...segCurve(s.a, s.b, cv));
    for (let i = 0; i < curves.length; i++) for (let j = i + 1; j < curves.length; j++) ints.push(...curveCurve(curves[i], curves[j]));
  }
  return { end: ends, mid: mids, cen: cens, int: ints };
}

/** Earlier = preferred when two snaps are about as close (within a tenth of the reach). */
const PRIORITY: SnapKind[] = ["end", "int", "cen", "mid"];
/**
 * The snap point for pointer position p: the nearest point of a kind that is switched on, within
 * `reach` mm; null when there is none. `extra` endpoints (the shape being drawn) are included.
 */
export function findSnap(points: SnapPoints, p: SkPt, reach: number, on: Iterable<SnapKind>, extra: SkPt[] = []): SnapHit | null {
  let best: SnapHit | null = null, bestD = Infinity;
  const kinds = new Set(on);
  for (const kind of PRIORITY) {
    if (!kinds.has(kind)) continue;
    const list = kind === "end" ? [...points.end, ...extra] : points[kind];
    for (const q of list) {
      const d = dist(p, q);
      // A later kind wins only when clearly nearer.
      if (d <= reach && d < bestD - (best ? reach * 0.1 : 0)) { best = { pt: [q[0], q[1]], kind }; bestD = d; }
    }
  }
  return best;
}
