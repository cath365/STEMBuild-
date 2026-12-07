/**
 * 2D geometry for the Design Studio. All lengths are millimetres.
 * Polygons are arrays of points without a repeated closing point.
 */

export type Vec2 = { x: number; y: number };

export const v = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
export const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2) => a.x * b.y - a.y * b.x;
export const len = (a: Vec2) => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
export const normalize = (a: Vec2): Vec2 => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };

/** Signed area: positive when the points run counter-clockwise (y up). */
export function signedArea(poly: Vec2[]) {
  let total = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    total += a.x * b.y - b.x * a.y;
  }
  return total / 2;
}

export const area = (poly: Vec2[]) => Math.abs(signedArea(poly));

export function perimeter(poly: Vec2[]) {
  let total = 0;
  for (let i = 0; i < poly.length; i++) total += dist(poly[i], poly[(i + 1) % poly.length]);
  return total;
}

export function centroid(poly: Vec2[]): Vec2 {
  const a = signedArea(poly);
  if (Math.abs(a) < 1e-9) {
    const s = poly.reduce((acc, p) => add(acc, p), v(0, 0));
    return scale(s, 1 / Math.max(1, poly.length));
  }
  let cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length];
    const f = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

export function ensureCCW(poly: Vec2[]) { return signedArea(poly) < 0 ? [...poly].reverse() : poly; }
export function ensureCW(poly: Vec2[]) { return signedArea(poly) > 0 ? [...poly].reverse() : poly; }

export function bounds(points: Vec2[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  if (!points.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

export function pointInPolygon(p: Vec2, poly: Vec2[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function distanceToSegment(p: Vec2, a: Vec2, b: Vec2) {
  const ab = sub(b, a);
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1)));
  return dist(p, add(a, scale(ab, t)));
}

export function distanceToPolygonEdge(p: Vec2, poly: Vec2[]) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) best = Math.min(best, distanceToSegment(p, poly[i], poly[(i + 1) % poly.length]));
  return best;
}

function segmentsIntersect(a: Vec2, b: Vec2, c: Vec2, d: Vec2) {
  const d1 = cross(sub(b, a), sub(c, a)), d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c)), d4 = cross(sub(d, c), sub(b, c));
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** True when two non-adjacent edges cross. Such a loop cannot be made into a solid. */
export function selfIntersects(poly: Vec2[]) {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsIntersect(poly[i], poly[(i + 1) % n], poly[j], poly[(j + 1) % n])) return true;
    }
  }
  return false;
}

export function polygonsIntersect(a: Vec2[], b: Vec2[]) {
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
    if (segmentsIntersect(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
  }
  return false;
}

/** Remove points closer than `eps` to the previous one (including the wrap-around). */
export function dedupe(poly: Vec2[], eps = 1e-6) {
  const out: Vec2[] = [];
  for (const p of poly) if (!out.length || dist(out[out.length - 1], p) > eps) out.push(p);
  while (out.length > 2 && dist(out[0], out[out.length - 1]) <= eps) out.pop();
  return out;
}

/** Closed Catmull-Rom spline through the control points (centripetal-free uniform form). */
export function closedSpline(control: Vec2[], samplesPerSpan = 12): Vec2[] {
  const n = control.length;
  if (n < 3) return [...control];
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = control[(i - 1 + n) % n], p1 = control[i], p2 = control[(i + 1) % n], p3 = control[(i + 2) % n];
    for (let s = 0; s < samplesPerSpan; s++) {
      const t = s / samplesPerSpan, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  return dedupe(out);
}

export function circlePoints(c: Vec2, r: number, segments = 48): Vec2[] {
  const n = Math.max(8, Math.round(segments));
  return Array.from({ length: n }, (_, i) => ({ x: c.x + r * Math.cos((2 * Math.PI * i) / n), y: c.y + r * Math.sin((2 * Math.PI * i) / n) }));
}

export function regularPolygon(c: Vec2, r: number, sides: number, rotation = Math.PI / 2): Vec2[] {
  return Array.from({ length: sides }, (_, i) => ({ x: c.x + r * Math.cos(rotation + (2 * Math.PI * i) / sides), y: c.y + r * Math.sin(rotation + (2 * Math.PI * i) / sides) }));
}

export function rectanglePoints(a: Vec2, b: Vec2, cornerRadius = 0): Vec2[] {
  const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x), minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
  const r = Math.max(0, Math.min(cornerRadius, (maxX - minX) / 2, (maxY - minY) / 2));
  if (r < 0.01) return [v(minX, minY), v(maxX, minY), v(maxX, maxY), v(minX, maxY)];
  const corners: [Vec2, number][] = [[v(maxX - r, minY + r), -Math.PI / 2], [v(maxX - r, maxY - r), 0], [v(minX + r, maxY - r), Math.PI / 2], [v(minX + r, minY + r), Math.PI]];
  const out: Vec2[] = [];
  for (const [c, start] of corners) for (let i = 0; i <= 6; i++) { const t = start + (i / 6) * (Math.PI / 2); out.push(v(c.x + r * Math.cos(t), c.y + r * Math.sin(t))); }
  return dedupe(out);
}

/**
 * Offset a closed polygon by `d` (positive grows a counter-clockwise loop outward).
 * Uses mitred vertex offsets with a miter limit, which suits the smooth, densely sampled
 * curves of the sketcher. Callers should check the result with selfIntersects().
 */
export function offsetPolygon(poly: Vec2[], d: number): Vec2[] {
  const ccw = ensureCCW(poly);
  const n = ccw.length;
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const prev = ccw[(i - 1 + n) % n], cur = ccw[i], next = ccw[(i + 1) % n];
    const e1 = normalize(sub(cur, prev)), e2 = normalize(sub(next, cur));
    const n1 = v(e1.y, -e1.x), n2 = v(e2.y, -e2.x); // outward normals of a CCW loop
    const bis = normalize(add(n1, n2));
    const cosHalf = Math.max(0.25, dot(bis, n1)); // miter limit 4x
    out.push(add(cur, scale(bis, d / cosHalf)));
  }
  return dedupe(out);
}

/**
 * Narrowest section of a closed outline: the smallest distance between two parts of the
 * boundary that are far apart when walking along it (for example the two sides of an arm).
 */
export function narrowestSection(poly: Vec2[], holes: Vec2[][] = []): { width: number; at: Vec2 } {
  let best = { width: Infinity, at: v(0, 0) };
  const n = poly.length;
  if (n < 4) return best;
  const cumulative: number[] = [0];
  for (let i = 1; i < n; i++) cumulative.push(cumulative[i - 1] + dist(poly[i - 1], poly[i]));
  const total = cumulative[n - 1] + dist(poly[n - 1], poly[0]);
  const step = Math.max(1, Math.floor(n / 400));
  for (let i = 0; i < n; i += step) {
    for (let j = 0; j < n; j++) {
      if (j === i || (j + 1) % n === i) continue; // the two edges that touch this point
      const along = Math.abs(cumulative[i] - cumulative[j]);
      const walk = Math.min(along, total - along);
      const a = poly[i], b = poly[j], b2 = poly[(j + 1) % n];
      const d = distanceToSegment(a, b, b2);
      // Only compare across the shape: the walk between them must be much longer than the gap,
      // and the midpoint must be inside the material.
      if (walk > d * 2.5 + 1 && d < best.width) {
        const mid = scale(add(a, b), 0.5);
        if (pointInPolygon(mid, poly) && !holes.some((h) => pointInPolygon(mid, h))) best = { width: d, at: mid };
      }
    }
  }
  for (const hole of holes) {
    for (const p of hole) {
      const d = distanceToPolygonEdge(p, poly);
      if (d < best.width) best = { width: d, at: p };
      for (const other of holes) if (other !== hole) {
        const d2 = distanceToPolygonEdge(p, other);
        if (d2 < best.width) best = { width: d2, at: p };
      }
    }
  }
  return best;
}

export const mirrorX = (p: Vec2): Vec2 => ({ x: -p.x, y: p.y });
export const mirrorY = (p: Vec2): Vec2 => ({ x: p.x, y: -p.y });
export const rotate = (p: Vec2, angle: number, about: Vec2 = v(0, 0)): Vec2 => {
  const c = Math.cos(angle), s = Math.sin(angle), dx = p.x - about.x, dy = p.y - about.y;
  return { x: about.x + dx * c - dy * s, y: about.y + dx * s + dy * c };
};

export type Symmetry = "none" | "mirror" | "quad";

/**
 * Complete a drawn open path into a closed, symmetric outline.
 * - mirror: the path is drawn on one side of the vertical centre line; the other side is mirrored.
 * - quad: one quarter is drawn; it is mirrored into all four quarters (like a drone frame).
 */
export function completeSymmetric(path: Vec2[], symmetry: Symmetry): Vec2[] {
  if (symmetry === "none" || path.length < 2) return path;
  if (symmetry === "mirror") {
    let half = path.map((p) => v(Math.abs(p.x), p.y));
    if (half[0].y > half[half.length - 1].y) half = half.reverse();
    return dedupe([...half, ...[...half].reverse().map(mirrorX)]);
  }
  let quarter = path.map((p) => v(Math.abs(p.x), Math.abs(p.y)));
  const angle = (p: Vec2) => Math.atan2(p.y, p.x);
  if (angle(quarter[0]) > angle(quarter[quarter.length - 1])) quarter = quarter.reverse();
  const q2 = [...quarter].reverse().map(mirrorX);
  const q3 = quarter.map((p) => v(-p.x, -p.y));
  const q4 = [...quarter].reverse().map(mirrorY);
  return dedupe([...quarter, ...q2, ...q3, ...q4]);
}
