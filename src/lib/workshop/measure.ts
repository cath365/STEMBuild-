// Measuring on the drawing board, as AutoCAD's DIST and AREA (MEASUREGEOM): the distance and angle between
// two points, the area and perimeter inside clicked points, and the exact area, perimeter or length of a
// shape. Arcs, rounded corners and curved edges are measured as true arcs, never as the straight pieces
// the plan is drawn with. Nothing here changes the drawing.

import { arcGeom, dist, outlinePolys, pathPieces, polyArea, type PathPiece, type SkPt, type SkShape } from "./sketch";

/** Two decimals: the precision the board shows (0.01 mm). */
const r2 = (n: number) => Math.round(n * 100) / 100;

export type DistResult = { dist: number; dx: number; dy: number; /** Direction from the first point, 0° = +X, anticlockwise, 0 to 360. */ angle: number };
export function measureDist(a: SkPt, b: SkPt): DistResult {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const angle = Math.hypot(dx, dy) < 1e-12 ? 0 : ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  return { dist: Math.hypot(dx, dy), dx, dy, angle: angle >= 360 - 1e-9 ? 0 : angle };
}

/** The area (always positive) and perimeter of the outline through the points, closed back to the first. */
export function pointsArea(pts: SkPt[]): { area: number; perimeter: number } {
  let perimeter = 0;
  for (let i = 0; i < pts.length; i++) perimeter += dist(pts[i], pts[(i + 1) % pts.length]);
  return { area: Math.abs(polyArea(pts)), perimeter };
}

const pieceLength = (p: PathPiece) => (p.kind === "seg" ? dist(p.a, p.b) : p.r * Math.abs(p.sweep));
/** Twice the signed area a piece adds (the integral of x dy − y dx along it): exact for arcs too. */
function pieceArea2(p: PathPiece): number {
  if (p.kind === "seg") return p.a[0] * p.b[1] - p.b[0] * p.a[1];
  const { c, r, a0, sweep } = p, a1 = a0 + sweep;
  return r * r * sweep + r * (c[0] * (Math.sin(a1) - Math.sin(a0)) - c[1] * (Math.cos(a1) - Math.cos(a0)));
}

/**
 * What a shape measures. `length`: a line, an arc or an open polyline (no area). `area` and `perimeter`:
 * a closed shape. A wall: the area of its footprint and `length` along its middle. Holes drawn inside a
 * shape are not taken off its area.
 */
export type ShapeMeasure = { length?: number; area?: number; perimeter?: number };
export function measureShape(s: SkShape): ShapeMeasure | null {
  switch (s.kind) {
    case "text": return null;
    case "line": return s.pts.length >= 2 ? { length: dist(s.pts[0], s.pts[1]) } : null;
    case "arc": {
      const g = s.pts.length === 3 ? arcGeom(s.pts[0], s.pts[1], s.pts[2]) : null;
      return g ? { length: g.r * Math.abs(g.sweep) } : null;
    }
    case "circle": {
      const r = dist(s.pts[0], s.pts[1]);
      return { area: Math.PI * r * r, perimeter: 2 * Math.PI * r };
    }
    case "rect": {
      const w = Math.abs(s.pts[1][0] - s.pts[0][0]), h = Math.abs(s.pts[1][1] - s.pts[0][1]);
      return { area: w * h, perimeter: 2 * (w + h) };
    }
    case "wall": {
      const p = s.pts, polys = outlinePolys(s);
      let length = 0;
      for (let i = 1; i < p.length; i++) length += dist(p[i - 1], p[i]);
      if (s.closed && p.length > 2) length += dist(p.at(-1)!, p[0]);
      // A closed room is two outlines (outside and inside): the wall is what lies between them.
      const area = polys.length === 2 ? Math.abs(Math.abs(polyArea(polys[0])) - Math.abs(polyArea(polys[1]))) : polys.reduce((t, q) => t + Math.abs(polyArea(q)), 0);
      return { area, length };
    }
    case "poly": {
      const closed = !s.open;
      if (s.pts.length < 2 || (closed && s.pts.length < 3)) return null;
      const pieces = pathPieces(s.pts, closed, s.radii, s.bulges);
      if (!pieces) return null;
      const len = pieces.reduce((t, q) => t + pieceLength(q), 0);
      if (!closed) return { length: len };
      return { area: Math.abs(pieces.reduce((t, q) => t + pieceArea2(q), 0)) / 2, perimeter: len };
    }
  }
}

/** mm², and cm² beside it when the area is big enough for that to help. */
export function areaText(a: number): string {
  return `${r2(a).toFixed(2)} mm²${a >= 100 ? ` (${(a / 100).toFixed(2)} cm²)` : ""}`;
}
export const mmText = (n: number) => `${r2(n).toFixed(2)} mm`;
export function distText(m: DistResult): string {
  return `Distance ${mmText(m.dist)} · ΔX ${r2(m.dx).toFixed(2)} · ΔY ${r2(m.dy).toFixed(2)} · angle ${r2(m.angle).toFixed(2)}°`;
}
export function shapeText(name: string, m: ShapeMeasure): string {
  if (m.area !== undefined && m.length !== undefined) return `${name}: footprint ${areaText(m.area)} · ${mmText(m.length)} along its middle.`;
  if (m.area !== undefined) return `${name}: area ${areaText(m.area)} · perimeter ${mmText(m.perimeter!)}.`;
  return `${name}: length ${mmText(m.length!)} (a flat line has no area).`;
}
