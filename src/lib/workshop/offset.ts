// OFFSET, as in AutoCAD: a copy of a shape, every point of it the same distance away, on the side
// the user shows. Exact: straight edges move along their normals and meet at true corners (no mitre
// limit, no rounding), circles and arcs keep their centre and change radius. An offset that would turn
// a shape inside out (too far inwards) is refused with a message, never drawn wrong.
// A component's outline or hole offsets into an ordinary shape: offsetting a part's outline outwards
// is the quick way to draw a plate round it.

import { arcGeom, dist, polyArea, type SkPt, type SkShape } from "./sketch";

const r3 = (n: number) => Math.round(n * 1000) / 1000 + 0;
const cross = (a: SkPt, b: SkPt, p: SkPt) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

/** Distance from p to segment a–b. */
export function segDistance(p: SkPt, a: SkPt, b: SkPt): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
function inside(p: SkPt, poly: SkPt[]): boolean {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) r = !r;
  }
  return r;
}
/** Do segments a–b and c–d cross (touching at an end counts)? */
function crosses(a: SkPt, b: SkPt, c: SkPt, d: SkPt): boolean {
  const e = 1e-9;
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > e && d2 < -e) || (d1 < -e && d2 > e)) && ((d3 > e && d4 < -e) || (d3 < -e && d4 > e))) return true;
  const on = (p: SkPt, q: SkPt, r: SkPt, v: number) => Math.abs(v) <= e && Math.min(p[0], q[0]) - e <= r[0] && r[0] <= Math.max(p[0], q[0]) + e && Math.min(p[1], q[1]) - e <= r[1] && r[1] <= Math.max(p[1], q[1]) + e;
  return on(c, d, a, d1) || on(c, d, b, d2) || on(a, b, c, d3) || on(a, b, d, d4);
}

/**
 * A path moved `d` mm to its left (negative: to its right), corners exact. Null when it cannot be
 * done: an edge would turn round (the offset is wider than that part of the shape) or the result
 * would cross itself.
 */
export function offsetPath(src: SkPt[], d: number, closed: boolean): SkPt[] | null {
  const p = src.filter((q, i) => i === 0 || dist(q, src[i - 1]) > 1e-9);
  if (closed && p.length > 1 && dist(p[0], p[p.length - 1]) < 1e-9) p.pop();
  const n = p.length, m = closed ? n : n - 1;
  if (n < 2 || (closed && n < 3)) return null;
  const dir: SkPt[] = [], nor: SkPt[] = [];
  for (let i = 0; i < m; i++) {
    const a = p[i], b = p[(i + 1) % n], l = dist(a, b);
    dir.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l]); nor.push([-(b[1] - a[1]) / l, (b[0] - a[0]) / l]);
  }
  // The corner at point i, where the moved edges before (e1) and after (e2) it meet.
  const corner = (i: number, e1: number, e2: number): SkPt | null => {
    const P = p[i], n1 = nor[e1], n2 = nor[e2], c = dir[e1][0] * dir[e2][1] - dir[e1][1] * dir[e2][0];
    const dot = dir[e1][0] * dir[e2][0] + dir[e1][1] * dir[e2][1];
    if (Math.abs(c) < 1e-12) return dot > 0 ? [P[0] + d * n1[0], P[1] + d * n1[1]] : null;   // straight on; a full turn back has no corner
    // Lines P + d·n1 + s·dir1 and P + d·n2 + t·dir2: solve for s.
    const qx = d * (n2[0] - n1[0]), qy = d * (n2[1] - n1[1]);
    const s = (qx * dir[e2][1] - qy * dir[e2][0]) / c;
    return [P[0] + d * n1[0] + s * dir[e1][0], P[1] + d * n1[1] + s * dir[e1][1]];
  };
  const out: SkPt[] = [];
  for (let i = 0; i < n; i++) {
    let q: SkPt | null;
    if (!closed && i === 0) q = [p[0][0] + d * nor[0][0], p[0][1] + d * nor[0][1]];
    else if (!closed && i === n - 1) q = [p[i][0] + d * nor[m - 1][0], p[i][1] + d * nor[m - 1][1]];
    else q = corner(i, (i - 1 + m) % m, i % m);
    if (!q) return null;
    out.push([r3(q[0]), r3(q[1])]);
  }
  // Every moved edge must run the same way as the original (an edge that turned round means the
  // offset ate through that part of the shape) and keep some length.
  for (let i = 0; i < m; i++) {
    const a = out[i], b = out[(i + 1) % n];
    if ((b[0] - a[0]) * dir[i][0] + (b[1] - a[1]) * dir[i][1] < 1e-6) return null;
  }
  // And the result must not cross itself.
  const segs = Array.from({ length: m }, (_, i) => [out[i], out[(i + 1) % n]] as const);
  for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) {
    const adjacent = j === i + 1 || (closed && i === 0 && j === m - 1);
    if (!adjacent && crosses(segs[i][0], segs[i][1], segs[j][0], segs[j][1])) return null;
  }
  return out;
}

/** Can this shape be offset? (Walls cannot: offset their centre line with L or PL instead.) */
export const canOffset = (s: SkShape) => s.kind !== "wall";

/**
 * The offset copy of shape `s`, `d` mm away on the side of point `side`; or why it cannot be made.
 * The copy keeps the shape's height and start height; a component's outline or hole becomes an
 * ordinary (automatic) shape.
 */
export function offsetShape(s: SkShape, d: number, side: SkPt, newId: () => string): { shape: SkShape } | { error: string } {
  if (!(d > 0)) return { error: "The offset distance must be above 0." };
  if (!canOffset(s)) return { error: "Walls cannot be offset: draw a line or polyline along the wall and offset that." };
  const base = (kind: SkShape["kind"], pts: SkPt[], extra: Partial<SkShape> = {}): { shape: SkShape } => {
    const flat = kind === "line" || kind === "arc" || !!extra.open;
    const op: SkShape["op"] = flat ? "add" : s.guide || s.comp ? "auto" : s.op;
    return { shape: { id: newId(), kind, pts, h: s.h, ...(s.z !== undefined ? { z: s.z } : {}), op, v: 2, ...extra } };
  };
  const TOO_FAR = `Too far inwards: the shape is not wide enough for a ${d} mm offset. Use a smaller distance, or show the other side.`;
  switch (s.kind) {
    case "circle": {
      const c = s.pts[0], r = dist(c, s.pts[1]), at = dist(side, c);
      if (Math.abs(at - r) < 1e-9) return { error: "That point is on the circle: click to one side of it." };
      const nr = at > r ? r + d : r - d;
      if (!(nr > 1e-6)) return { error: TOO_FAR };
      return base("circle", [c, [r3(c[0] + nr), c[1]]]);
    }
    case "arc": {
      const g = s.pts.length === 3 ? arcGeom(s.pts[0], s.pts[1], s.pts[2]) : null;
      if (!g) return { error: "This arc has no shape to offset." };
      const at = dist(side, g.c);
      if (Math.abs(at - g.r) < 1e-9) return { error: "That point is on the arc: click to one side of it." };
      const nr = at > g.r ? g.r + d : g.r - d;
      if (!(nr > 1e-6)) return { error: TOO_FAR };
      const k = nr / g.r, sc = (q: SkPt): SkPt => [r3(g.c[0] + (q[0] - g.c[0]) * k), r3(g.c[1] + (q[1] - g.c[1]) * k)];
      return base("arc", s.pts.map(sc));
    }
    case "rect": {
      const [[x1, y1], [x2, y2]] = s.pts;
      const lo: SkPt = [Math.min(x1, x2), Math.min(y1, y2)], hi: SkPt = [Math.max(x1, x2), Math.max(y1, y2)];
      const onEdge = side[0] >= lo[0] - 1e-9 && side[0] <= hi[0] + 1e-9 && side[1] >= lo[1] - 1e-9 && side[1] <= hi[1] + 1e-9
        && Math.min(side[0] - lo[0], hi[0] - side[0], side[1] - lo[1], hi[1] - side[1]) < 1e-9;
      if (onEdge) return { error: "That point is on the rectangle: click inside or outside it." };
      const out = !(side[0] > lo[0] && side[0] < hi[0] && side[1] > lo[1] && side[1] < hi[1]);
      const k = out ? d : -d;
      if (hi[0] - lo[0] + 2 * k < 1e-6 || hi[1] - lo[1] + 2 * k < 1e-6) return { error: TOO_FAR };
      return base("rect", [[r3(lo[0] - k), r3(lo[1] - k)], [r3(hi[0] + k), r3(hi[1] + k)]]);
    }
    case "line":
    case "poly": {
      const closed = s.kind === "poly" && !s.open;
      const pts = s.kind === "line" ? s.pts.slice(0, 2) : s.pts;
      let signed: number;
      if (closed) {
        if (pts.some((q, i) => segDistance(side, q, pts[(i + 1) % pts.length]) < 1e-9)) return { error: "That point is on the outline: click inside or outside it." };
        // A path's left is its inside when it runs anticlockwise.
        const ccw = polyArea(pts) > 0, out = !inside(side, pts);
        signed = (out === ccw ? -1 : 1) * d;
      } else {
        // The side of the nearest segment the point is on.
        let best = 0, bd = Infinity;
        for (let i = 0; i + 1 < pts.length; i++) { const e = segDistance(side, pts[i], pts[i + 1]); if (e < bd) { bd = e; best = i; } }
        const c = cross(pts[best], pts[best + 1], side);
        if (bd < 1e-9 || Math.abs(c) < 1e-9) return { error: "That point is on the line: click to one side of it." };
        signed = c > 0 ? d : -d;
      }
      const res = offsetPath(pts, signed, closed);
      if (!res) return { error: TOO_FAR };
      return s.kind === "line" ? base("line", res) : base("poly", res, s.open ? { open: true } : {});
    }
  }
  return { error: "This shape cannot be offset." };
}
