import {
  area, circlePoints, closedSpline, completeSymmetric, dedupe, ensureCCW, ensureCW, offsetPolygon, pointInPolygon,
  polygonsIntersect, rectanglePoints, regularPolygon, selfIntersects, type Symmetry, type Vec2,
} from "@/lib/design/geometry";

export type Shape =
  | { id: string; kind: "path"; points: Vec2[]; smooth: boolean }
  | { id: string; kind: "circle"; center: Vec2; radius: number }
  | { id: string; kind: "rect"; a: Vec2; b: Vec2; radius: number }
  | { id: string; kind: "ngon"; center: Vec2; radius: number; sides: number };

export type ShapeKind = Shape["kind"];

/** A region of material: an outer outline with cut-out holes. */
export type Profile = { outer: Vec2[]; holes: Vec2[][]; shapeId: string; holeShapeIds: string[] };

export type SketchProblem = { shapeId?: string; message: string };

export function newId(prefix = "s") {
  return `${prefix}${Math.random().toString(36).slice(2, 9)}`;
}

/** The closed outline of a shape, sampled into points. */
export function shapeLoop(shape: Shape): Vec2[] {
  switch (shape.kind) {
    case "path": return shape.smooth ? closedSpline(shape.points, 12) : dedupe(shape.points);
    case "circle": return circlePoints(shape.center, shape.radius, Math.min(96, Math.max(24, shape.radius * 4)));
    case "rect": return rectanglePoints(shape.a, shape.b, shape.radius);
    case "ngon": return regularPolygon(shape.center, shape.radius, shape.sides);
  }
}

/** Build a path shape from a drawn open path, completing it with the chosen symmetry. */
export function pathShape(points: Vec2[], smooth: boolean, symmetry: Symmetry): Shape {
  return { id: newId(), kind: "path", points: completeSymmetric(points, symmetry), smooth };
}

/** An offset copy (outline) of a shape, always as a path. Negative distance shrinks it. */
export function offsetShape(shape: Shape, distance: number): Shape | null {
  const loop = offsetPolygon(shapeLoop(shape), distance);
  if (loop.length < 3 || selfIntersects(loop) || area(loop) < 0.5) return null;
  return { id: newId(), kind: "path", points: loop, smooth: false };
}

export function transformShape(shape: Shape, map: (p: Vec2) => Vec2): Shape {
  switch (shape.kind) {
    case "path": return { ...shape, id: newId(), points: shape.points.map(map) };
    case "circle": return { ...shape, id: newId(), center: map(shape.center) };
    case "rect": {
      const a = map(shape.a), b = map(shape.b);
      return { ...shape, id: newId(), a, b };
    }
    case "ngon": return { ...shape, id: newId(), center: map(shape.center) };
  }
}

export function moveShape(shape: Shape, dx: number, dy: number): Shape {
  const m = (p: Vec2) => ({ x: p.x + dx, y: p.y + dy });
  return { ...transformShape(shape, m), id: shape.id };
}

/**
 * Sort shapes into solid regions. A shape inside no other is material; inside one it is a hole;
 * inside a hole it is material again (an island). Crossing or self-crossing outlines are reported
 * and left out, because they do not describe a solid.
 */
export function buildProfiles(shapes: Shape[]): { profiles: Profile[]; problems: SketchProblem[] } {
  const problems: SketchProblem[] = [];
  const loops: { id: string; loop: Vec2[]; area: number }[] = [];
  for (const shape of shapes) {
    const loop = shapeLoop(shape);
    if (loop.length < 3 || area(loop) < 0.5) { problems.push({ shapeId: shape.id, message: "A shape is too small to make into a part (under 0.5 mm²)." }); continue; }
    if (selfIntersects(loop)) { problems.push({ shapeId: shape.id, message: "A shape's outline crosses itself. Move its points so the edge does not cross." }); continue; }
    loops.push({ id: shape.id, loop, area: area(loop) });
  }
  const crossing = new Set<string>();
  for (let i = 0; i < loops.length; i++) for (let j = i + 1; j < loops.length; j++) {
    if (polygonsIntersect(loops[i].loop, loops[j].loop)) {
      crossing.add(loops[i].id); crossing.add(loops[j].id);
      problems.push({ shapeId: loops[j].id, message: "Two shapes overlap at their edges. Put one fully inside the other (to cut a hole) or move them apart." });
    }
  }
  const usable = loops.filter((l) => !crossing.has(l.id)).sort((a, b) => b.area - a.area);
  const parent = new Map<string, string | null>();
  const depth = new Map<string, number>();
  for (const item of usable) {
    // The smallest larger loop that contains this one is its parent.
    const container = usable.filter((o) => o.area > item.area && pointInPolygon(item.loop[0], o.loop)).sort((a, b) => a.area - b.area)[0];
    parent.set(item.id, container?.id ?? null);
    depth.set(item.id, container ? (depth.get(container.id) ?? 0) + 1 : 0);
  }
  const profiles: Profile[] = [];
  for (const item of usable) {
    if ((depth.get(item.id) ?? 0) % 2 !== 0) continue;
    const holes = usable.filter((h) => parent.get(h.id) === item.id);
    profiles.push({ outer: ensureCCW(item.loop), holes: holes.map((h) => ensureCW(h.loop)), shapeId: item.id, holeShapeIds: holes.map((h) => h.id) });
  }
  return { profiles, problems };
}
