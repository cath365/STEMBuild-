// A path moved sideways by an exact distance (straight edges along their normals, true corners, no
// mitre limit). Used by OFFSET and to widen rounded holes for printing. Kept free of other workshop
// modules so the sketch model can use it.

import type { SkPt } from "./sketch";

const r3 = (n: number) => Math.round(n * 1000) / 1000 + 0;
const len = (a: SkPt, b: SkPt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** Which side of a→b point p is on: positive on the left. */
export const cross = (a: SkPt, b: SkPt, p: SkPt) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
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
  const p = src.filter((q, i) => i === 0 || len(q, src[i - 1]) > 1e-9);
  if (closed && p.length > 1 && len(p[0], p[p.length - 1]) < 1e-9) p.pop();
  const n = p.length, m = closed ? n : n - 1;
  if (n < 2 || (closed && n < 3)) return null;
  const dir: SkPt[] = [], nor: SkPt[] = [];
  for (let i = 0; i < m; i++) {
    const a = p[i], b = p[(i + 1) % n], l = len(a, b);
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
