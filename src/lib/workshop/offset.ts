// OFFSET, as in AutoCAD: a copy of a shape, every point of it the same distance away, on the side
// the user shows. Exact: straight edges move along their normals and meet at true corners (no mitre
// limit, no rounding), circles and arcs keep their centre and change radius. An offset that would turn
// a shape inside out (too far inwards) is refused with a message, never drawn wrong.
// A component's outline or hole offsets into an ordinary shape: offsetting a part's outline outwards
// is the quick way to draw a plate round it.

import { arcGeom, corners, dist, hasBends, polyArea, type SkPt, type SkShape } from "./sketch";
import { cross, offsetPath } from "./path-offset";

export { offsetPath };

const r3 = (n: number) => Math.round(n * 1000) / 1000 + 0;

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

/** Can this shape be offset? (Walls cannot: offset their centre line with L or PL instead.) */
export const canOffset = (s: SkShape) => s.kind !== "wall" && s.kind !== "text";

/**
 * The offset copy of shape `s`, `d` mm away on the side of point `side`; or why it cannot be made.
 * The copy keeps the shape's height and start height; a component's outline or hole becomes an
 * ordinary (automatic) shape.
 */
export function offsetShape(s: SkShape, d: number, side: SkPt, newId: () => string): { shape: SkShape } | { error: string } {
  if (!(d > 0)) return { error: "The offset distance must be above 0." };
  if (!canOffset(s)) return { error: "Walls cannot be offset: draw a line or polyline along the wall and offset that." };
  if (hasBends(s)) return { error: "An outline with curved edges cannot be offset yet. Offset its lines and arcs before joining them (J), then join the copies." };
  const base = (kind: SkShape["kind"], pts: SkPt[], extra: Partial<SkShape> = {}): { shape: SkShape } => {
    const flat = kind === "line" || kind === "arc" || !!extra.open;
    const op: SkShape["op"] = flat ? "add" : s.guide || s.comp ? "auto" : s.op;
    // The copy stays on the source's layer.
    return { shape: { id: newId(), kind, pts, h: s.h, ...(s.z !== undefined ? { z: s.z } : {}), op, v: 2, ...extra, ...(s.layer ? { layer: s.layer } : {}) } };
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
      if (s.kind === "line") return base("line", res);
      // Rounded corners keep their centres: the radius grows on the outside of the turn, shrinks on
      // its inside (down to a sharp corner).
      let radii: number[] | undefined;
      if (s.radii?.some((r) => r > 0) && res.length === pts.length) {
        const n = pts.length;
        radii = s.radii.map((r, i) => {
          if (!(r > 0) || (!closed && (i === 0 || i === n - 1))) return 0;
          const left = cross(pts[(i - 1 + n) % n], pts[i], pts[(i + 1) % n]) > 0;   // the path turns left here: the arc's centre is on its left
          return Math.max(0, r3(left === signed > 0 ? r - d : r + d));
        });
        if (!corners(res, radii, closed)) return { error: TOO_FAR };
        if (!radii.some((r) => r > 0)) radii = undefined;
      }
      return base("poly", res, { ...(s.open ? { open: true as const } : {}), ...(radii ? { radii } : {}) });
    }
  }
  return { error: "This shape cannot be offset." };
}
