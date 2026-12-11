// The drawing board's commands, AutoCAD style, as pure functions (the board only draws and passes
// clicks and typed text in): type a command (L, PL, REC, C, A, WALL) and Enter, then click points or type
// them. Typed points: "20,10" absolute, "@20,10" relative to the last point, "@50<30" length<angle
// from the last point, "50<30" length<angle from the origin, or a bare length "50" along the pointer's
// direction (direct distance entry). Every step returns the new board and, when something is wrong, a
// plain message; on an error the board is returned unchanged.

import { arcFromCentre, arcGeom, dist, isFlat, shapeProblem, type SkKind, type SkPt, type SkShape, type Sketch } from "./sketch";
import { findPart, footprintShapes, PART_LIST, placeNote, type Mount } from "./footprints";
import { canOffset, offsetShape } from "./offset";
import { canRound, filletAll, filletCorner, filletLines } from "./fillet";
import { groupOfShape, placedGroups, plateAround } from "./plate";

/** Commands that are not a shape: "insert" places a real component's footprint (I), "offset" copies a shape at a distance (O), "fillet" rounds corners (F), "plate" draws a plate round placed parts (PLATE). */
export type Special = "insert" | "offset" | "fillet" | "plate";
export type Tool = "select" | SkKind | Special;
/**
 * The shape being drawn. `centre`: an arc started from its centre (centre, start, end).
 * Insert: `part` is the component being placed and `rot` its turn (0/90/180/270°); it has no points.
 * Offset: `dist` once typed, then `target` (the shape picked); it has no points.
 * Fillet: `radius` once typed; `all` with the P option; between two lines, `target` is the first
 * line and `pts` holds where it was clicked.
 * Plate: `dist` is the margin once typed; `parts` the components picked (none picked: all of them).
 */
export type Draft = { kind: SkKind | Special; pts: SkPt[]; centre?: true; part?: string; rot?: number; dist?: number; target?: string; radius?: number; all?: true; parts?: string[] } | null;
export type Board = { sk: Sketch; tool: Tool; draft: Draft; /** The last drawing command, repeated by Enter. */ last?: SkKind | Special; /** The last offset distance (offered again). */ offsetD?: number; /** The last fillet radius (offered again). */ filletR?: number; /** The last plate margin (offered again). */ plateM?: number };
/** `mount`: how placed components are fixed, which sizes their holes (default: screw + nut). */
export type Defaults = { h: number; wallH: number; thick: number; op: SkShape["op"]; mount?: Mount };
/** A message on the command line: a mistake (nothing changed), a warning (done, but check this), or information. */
export type Msg = { kind: "error" | "warn" | "info"; text: string };
export type Step = { board: Board; msg?: Msg; /** The shape this step finished, if any. */ made?: string; /** Undo was asked for (U). */ undo?: true; /** Redo was asked for (REDO). */ redo?: true };

/** Command names and their short forms (as in AutoCAD). */
export const ALIASES: Record<string, Tool | "undo" | "redo"> = {
  REC: "rect", RECT: "rect", RECTANG: "rect", RECTANGLE: "rect",
  C: "circle", CIRCLE: "circle",
  PL: "poly", PLINE: "poly", POLYLINE: "poly", OUTLINE: "poly",
  WA: "wall", WALL: "wall",
  L: "line", LINE: "line",
  A: "arc", ARC: "arc",
  I: "insert", INSERT: "insert", PART: "insert",
  O: "offset", OFFSET: "offset",
  F: "fillet", FILLET: "fillet",
  PLATE: "plate",
  U: "undo", UNDO: "undo", REDO: "redo",
};
export const COMMAND_OF: Record<SkKind | Special, string> = { line: "L", poly: "PL", rect: "REC", circle: "C", arc: "A", wall: "WALL", insert: "I", offset: "O", fillet: "F", plate: "PLATE" };
const NAME_OF: Record<SkKind | Special, string> = { line: "line", poly: "polyline", rect: "rectangle", circle: "circle", arc: "arc", wall: "wall", insert: "part", offset: "offset", fillet: "fillet", plate: "plate" };
const COMMANDS_HELP = "L (line), PL (polyline), REC (rectangle), C (circle), A (arc), WALL, I (insert a part), O (offset), F (fillet), PLATE (a plate round placed parts), U (undo), REDO";
const PARTS_HELP = PART_LIST.map((p) => p.typed).join(", ");
const NEXT_POINT = "Next point: click, type a length along the pointer, x,y, @dx,dy or @length<angle.";
const LIMIT = 100000;
/** The plate margin offered before one was typed (mm). */
export const PLATE_MARGIN = 5;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const NUM = /^[-+]?(\d+(\.\d*)?|\.\d+)$/;
const num = (s: string): number | null => (NUM.test(s.trim()) ? Number(s.trim()) : null);
const err = (board: Board, text: string): Step => ({ board, msg: { kind: "error", text } });
const POINT_HELP = "Type a point as x,y (e.g. 20,10), @dx,dy from the last point (@20,10) or @length<angle (@50<30).";

/** What the board asks for next. */
export function prompt(b: Board): string {
  const d = b.draft;
  switch (b.tool) {
    case "select": return `Type a command (L, PL, REC, C, A, WALL, I, O, F, PLATE) and press Enter, or pick a tool${b.last ? `. Enter repeats ${COMMAND_OF[b.last]}` : ""}.`;
    case "fillet":
      if (d?.radius === undefined) return `Fillet radius: type it (e.g. 3) and Enter${b.filletR !== undefined ? `; Enter on its own keeps ${b.filletR}` : ""}.`;
      if (d.target) return `Second line: click it on the part to keep (radius ${d.radius} mm).`;
      return d.all ? `Radius ${d.radius} mm on every corner: click a rectangle or polyline. Esc ends.` : `Radius ${d.radius} mm: click a corner of a rectangle or polyline, or the first of two lines. P: every corner of a shape. A number changes the radius.`;
    case "plate": {
      const n = placedGroups(b.sk.shapes).length, picked = d?.parts?.length ?? 0;
      if (d?.dist === undefined) return `Plate round the parts: type the margin beyond their boards in mm (e.g. 5) and Enter; Enter on its own uses ${b.plateM ?? PLATE_MARGIN}.`;
      return picked ? `Margin ${d.dist} mm, ${picked} of ${n} part${n === 1 ? "" : "s"} picked. Click more (a click again leaves one out), then Enter to make the plate.` : `Margin ${d.dist} mm. Enter: a plate under all ${n} part${n === 1 ? "" : "s"}; or click the parts it is for first. A number changes the margin.`;
    }
    case "offset":
      if (!d?.dist) return `Offset distance: type it (e.g. 5) and Enter${b.offsetD ? `; Enter on its own keeps ${b.offsetD}` : ""}.`;
      return !d.target ? `Offset ${d.dist} mm. Click the shape to offset (or type a new distance). Esc ends.` : "Side to offset to: click a point on that side, or type x,y.";
    case "insert": return !d?.part ? `Insert a part: type its name (${PARTS_HELP}) and Enter, or pick it in the Part list.` : `Place the ${findPart(d.part)?.name ?? d.part}: click, or type x,y for its lower-left corner (as placed, turned or not). R turns it 90° (now ${d.rot ?? 0}°).`;
    case "line": return !d ? "Line, first point: click, or type x,y (e.g. 0,0)." : `${NEXT_POINT} Enter ends${d.pts.length >= 3 ? "; C closes back to the first point" : ""}.`;
    case "arc":
      if (d?.centre) return !d.pts.length ? "Arc centre: click, or type x,y." : d.pts.length === 1 ? "Start point (sets the radius): click, or type x,y, @dx,dy or @length<angle." : "End point: click or type it; the arc runs anticlockwise from the start to this direction.";
      return !d ? "Arc, start point: click, or type x,y. Or type C to start from the centre." : d.pts.length === 1 ? "Second point on the arc: click, or type x,y or @dx,dy." : "End point of the arc: click, or type x,y or @dx,dy.";
    case "rect": return d ? "Opposite corner: click, or type @width,height (e.g. @60,40) or x,y." : "Rectangle, first corner: click, or type x,y (e.g. 0,0).";
    case "circle": return d ? "Radius: type it (1.5), or d and the diameter (d3), or click a point on the edge." : "Circle, centre: click, or type x,y (e.g. 5,5).";
    case "poly": return !d ? "Polyline, first point: click, or type x,y." : `${NEXT_POINT} Enter ends it open${d.pts.length >= 3 ? "; C (or a click on the first point) closes it into an area" : ""}.`;
    case "wall": return !d ? "Wall, start point (middle of the wall): click, or type x,y." : `Next point: click, type a length, x,y, @dx,dy or @length<angle. Enter ends the wall${d.pts.length >= 3 ? "; C closes the room" : ""}.`;
  }
}

/** A typed point. `last` is the previous point of the shape (for @ and bare lengths); `cursor` gives the direction of a bare length. */
export function parsePoint(text: string, last: SkPt | null, cursor: SkPt | null): { pt: SkPt } | { error: string } {
  const t = text.trim().replace(/\s+/g, "");
  if (!t) return { error: POINT_HELP };
  const rel = t.startsWith("@"), body = rel ? t.slice(1) : t;
  if (rel && !last) return { error: "There is no last point yet: type x,y for the first point." };
  const base: SkPt = rel ? last! : [0, 0];
  let p: SkPt;
  if (body.includes("<")) {
    const [ls, as, extra] = body.split("<");
    const L = num(ls ?? ""), A = num(as ?? "");
    if (L === null || A === null || extra !== undefined) return { error: POINT_HELP };
    if (L < 0) return { error: "A length cannot be negative: turn the angle round instead (add 180)." };
    const a = (A * Math.PI) / 180;
    p = [base[0] + L * Math.cos(a), base[1] + L * Math.sin(a)];
  } else if (body.includes(",")) {
    const parts = body.split(",");
    const x = num(parts[0] ?? ""), y = num(parts[1] ?? "");
    if (parts.length !== 2 || x === null || y === null) return { error: POINT_HELP };
    p = [base[0] + x, base[1] + y];
  } else {
    const L = num(body);
    if (L === null || rel) return { error: POINT_HELP };
    if (!last) return { error: "Type x,y for the first point (a single number is a length from the last point)." };
    if (L <= 0) return { error: "Type a length above 0." };
    if (!cursor || dist(cursor, last) < 1e-9) return { error: "Move the pointer to show the direction, or type @length<angle." };
    const d = dist(cursor, last);
    p = [last[0] + ((cursor[0] - last[0]) / d) * L, last[1] + ((cursor[1] - last[1]) / d) * L];
  }
  p = [r3(p[0]), r3(p[1])];
  if (Math.abs(p[0]) > LIMIT || Math.abs(p[1]) > LIMIT) return { error: `Points must be within ±${LIMIT} mm.` };
  return { pt: p };
}

/** A typed radius: "1.5", "r1.5" or "d3" (a diameter). */
export function parseRadius(text: string): { r: number } | { error: string } {
  const t = text.trim().toLowerCase().replace(/\s+/g, "");
  const dia = t.startsWith("d"), v = num(dia || t.startsWith("r") ? t.slice(1) : t);
  if (v === null) return { error: "Type the radius (1.5), or d and the diameter (d3)." };
  const r = dia ? v / 2 : v;
  if (!(r > 0)) return { error: "The circle needs a size above 0." };
  if (r > LIMIT) return { error: `The circle must be smaller than ${LIMIT} mm.` };
  return { r: r3(r) };
}

/** Is a shape half drawn? (Placing parts and offsetting are not: each copy is made whole, so undo, redo and Delete work between them.) */
export const drawing = (d: Draft) => !!d && d.kind !== "insert" && d.kind !== "offset" && d.kind !== "fillet" && d.kind !== "plate";

export function startTool(b: Board, tool: Tool): Step {
  return { board: { ...b, tool, draft: tool === "offset" || tool === "fillet" || tool === "plate" ? { kind: tool, pts: [] } : null } };
}

/**
 * Fillet: what was clicked (from the board's picking): a corner (`vertex`, an index into
 * fillet.cornerPoints of the shape) or a shape (`id`) at point `at`; nothing when the click hit nothing.
 */
export function filletPick(b: Board, pick: { id?: string; vertex?: number; at: SkPt }, newId: () => string): Step {
  const d = b.draft;
  if (b.tool !== "fillet" || d?.kind !== "fillet") return { board: b };
  if (d.radius === undefined) return err(b, "Type the fillet radius first (e.g. 3) and Enter.");
  const r = d.radius, s = pick.id ? b.sk.shapes.find((x) => x.id === pick.id) : undefined;
  if (!s) return err(b, d.target ? "Nothing there: click the second line." : "Nothing there: click a corner, or a line.");
  const done = (shapes: SkShape[], made?: string): Step => ({ board: { ...b, sk: { ...b.sk, shapes }, draft: { kind: "fillet", pts: [], radius: r, ...(d.all ? { all: true as const } : {}) }, last: "fillet", filletR: r }, ...(made ? { made } : {}) });
  // The second of two lines.
  if (d.target) {
    const first = b.sk.shapes.find((x) => x.id === d.target);
    if (!first || !d.pts[0]) return err(b, "Click the first line again.");
    const res = filletLines(first, d.pts[0], s, pick.at, r, newId);
    if ("error" in res) return err(b, res.error);
    const changed = new Map(res.lines.map((l) => [l.id, l]));
    const shapes = b.sk.shapes.filter((x) => !res.removed.includes(x.id)).map((x) => changed.get(x.id) ?? x);
    return done(res.arc ? [...shapes, res.arc] : shapes, res.arc?.id);
  }
  // A corner, or (P) every corner of a shape.
  if (d.all || pick.vertex !== undefined) {
    if (s.kind === "line") return err(b, d.all ? "P rounds every corner of a rectangle or polyline: click one of those." : "Click the first line away from its ends, or a corner of a rectangle or polyline.");
    const res = d.all ? filletAll(s, r) : filletCorner(s, pick.vertex!, r);
    if ("error" in res) return err(b, res.error);
    return done(b.sk.shapes.map((x) => (x.id === s.id ? res.shape : x)), s.id);
  }
  // The first of two lines.
  if (s.kind === "line") return { board: { ...b, draft: { ...d, target: s.id, pts: [pick.at] } } };
  return err(b, canRound(s) ? "Click right on a corner to round it (or type P, then click the shape, for every corner)." : "Fillet works on corners of rectangles and polylines, and between two lines.");
}

/** Plate: a click on a placed part (`id`, from the board's picking) adds it to the plate, or leaves it out again. */
export function platePick(b: Board, id: string | undefined): Step {
  const d = b.draft;
  if (b.tool !== "plate" || d?.kind !== "plate") return { board: b };
  if (d.dist === undefined) return err(b, `Type the margin first (e.g. 5) and Enter, or Enter for ${b.plateM ?? PLATE_MARGIN} mm.`);
  const g = groupOfShape(b.sk.shapes, id);
  if (!g) return err(b, "That is not a part: click on a placed component's board, or Enter for a plate under all of them.");
  const parts = d.parts ?? [];
  return { board: { ...b, draft: { ...d, parts: parts.includes(g) ? parts.filter((x) => x !== g) : [...parts, g] } } };
}
/** Plate: makes it (one undo step) and ends the command. */
function makePlate(b: Board, d: NonNullable<Draft>, def: Defaults, newId: () => string): Step {
  const m = d.dist ?? b.plateM ?? PLATE_MARGIN;
  const res = plateAround(b.sk.shapes, d.parts ?? [], m, def.h, newId);
  if ("error" in res) return err(b, res.error);
  const problem = shapeProblem(res.shape);
  if (problem) return err(b, problem);
  const [[x0, y0], [x1, y1]] = res.shape.pts, n = d.parts?.length || placedGroups(b.sk.shapes).length;
  const text = res.warn ?? `Plate ${r3(x1 - x0)} × ${r3(y1 - y0)} mm under ${n} part${n === 1 ? "" : "s"}, ${m} mm margin: their mounting holes go through it. Round its corners with F, then P.`;
  return { board: { ...b, sk: { ...b.sk, shapes: [...b.sk.shapes, res.shape] }, tool: "select", draft: null, last: "plate", plateM: m }, made: res.shape.id, msg: { kind: res.warn ? "warn" : "info", text } };
}

/** Offset: the shape clicked (`id`, from the board's picking; undefined when the click hit nothing). */
export function pickShape(b: Board, id: string | undefined): Step {
  const d = b.draft;
  if (b.tool !== "offset" || d?.kind !== "offset") return { board: b };
  if (!d.dist) return err(b, "Type the offset distance first (e.g. 5) and Enter.");
  const s = id ? b.sk.shapes.find((x) => x.id === id) : undefined;
  if (!s) return err(b, "Nothing there: click on the shape to offset.");
  if (!canOffset(s)) return err(b, "Walls cannot be offset: draw a line or polyline along the wall and offset that.");
  return { board: { ...b, draft: { ...d, target: s.id } } };
}
/** Offset: the copy of the picked shape on the side of p (one undo step); then the next shape can be picked. */
function offsetTo(b: Board, d: NonNullable<Draft>, p: SkPt, newId: () => string): Step {
  const s = b.sk.shapes.find((x) => x.id === d.target);
  if (!s || !d.dist) return err(b, "Click the shape to offset first.");
  const r = offsetShape(s, d.dist, p, newId);
  if ("error" in r) return err(b, r.error);
  const problem = shapeProblem(r.shape);
  if (problem) return err(b, problem);
  return { board: { ...b, sk: { ...b.sk, shapes: [...b.sk.shapes, r.shape] }, draft: { ...d, target: undefined }, last: "offset", offsetD: d.dist }, made: r.shape.id };
}
/** Offset: a typed distance, or (once a shape is picked) a typed side point. */
function offsetText(b: Board, d: NonNullable<Draft>, t: string, cursor: SkPt | null, newId: () => string): Step {
  if (!d.target) {
    const v = num(t);
    if (v === null) return err(b, d.dist ? "Click the shape to offset, or type a new distance." : "Type the offset distance as a number (e.g. 5).");
    if (!(v > 0)) return err(b, "The offset distance must be above 0.");
    if (v > LIMIT) return err(b, `The offset must be smaller than ${LIMIT} mm.`);
    return { board: { ...b, draft: { ...d, dist: r3(v) } } };
  }
  const res = parsePoint(t, null, cursor);
  if ("error" in res) return err(b, res.error.startsWith("Type x,y") ? "Type the side point as x,y, or click on that side." : res.error);
  return offsetTo(b, d, res.pt, newId);
}
/** Starts placing a component (from the Part list, or typed after I). */
export function startInsert(b: Board, part: string): Step {
  const d = findPart(part);
  if (!d) return err(b, `No part called "${part}". Parts: ${PARTS_HELP}.`);
  return { board: { ...b, tool: "insert", draft: { kind: "insert", pts: [], part: d.id, rot: 0 } } };
}
/** Places the component being inserted with its lower-left corner at p: one undo step. */
function placePart(b: Board, p: SkPt, def: Defaults, newId: () => string): Step {
  const d = findPart(b.draft?.part ?? "");
  if (!d) return err(b, `Type which part first (${PARTS_HELP}).`);
  const mount = def.mount ?? "clear";
  const shapes = footprintShapes(d, p, b.draft?.rot ?? 0, mount, def.h, newId, newId());
  const note = placeNote(d, mount);
  // The tool stays on with the same part, so several can be placed; Esc ends it.
  return { board: { ...b, sk: { ...b.sk, shapes: [...b.sk.shapes, ...shapes] }, draft: { ...b.draft!, pts: [] }, last: "insert" }, made: shapes[0].id, msg: { kind: note.warn ? "warn" : "info", text: note.text } };
}

function newShape(kind: SkKind, pts: SkPt[], def: Defaults, newId: () => string, closed = false, open = false): SkShape {
  const s: SkShape = { id: newId(), kind, pts, h: kind === "wall" ? def.wallH : def.h,
    // A wall is never found inside a shape, so "automatic" means solid for it.
    op: kind === "wall" && def.op === "auto" ? "add" : def.op, v: 2,
    ...(kind === "wall" ? { thick: def.thick, ...(closed ? { closed: true } : {}) } : {}),
    ...(kind === "poly" && open ? { open: true as const } : {}) };
  // Lines, arcs and open polylines stay flat: never holes, never solids.
  if (isFlat(s)) s.op = "add";
  return s;
}
/** Adds the shapes one command made (one undo step), or explains why it cannot. */
function addShapes(b: Board, kind: SkKind, shapes: SkShape[]): Step {
  for (const s of shapes) { const problem = shapeProblem(s); if (problem) return err(b, problem); }
  return { board: { ...b, sk: { ...b.sk, shapes: [...b.sk.shapes, ...shapes] }, draft: null, last: kind }, made: shapes.at(-1)!.id };
}
function makeShape(b: Board, kind: SkKind, pts: SkPt[], def: Defaults, newId: () => string, closed = false, open = false): Step {
  return addShapes(b, kind, [newShape(kind, pts, def, newId, closed, open)]);
}

/** A point given by a click (already snapped) or by typing. */
export function pointInput(b: Board, p: SkPt, def: Defaults, newId: () => string): Step {
  if (b.tool === "select") return { board: b };
  if (b.tool === "insert") return placePart(b, p, def, newId);
  if (b.tool === "fillet") return err(b, "Click a corner of a rectangle or polyline, or a line.");
  if (b.tool === "plate") return err(b, "Click a placed part, or Enter.");
  if (b.tool === "offset") {
    const o = b.draft;
    if (o?.kind !== "offset" || !o.dist) return err(b, "Type the offset distance first (e.g. 5) and Enter.");
    if (!o.target) return err(b, "Click the shape to offset first.");
    return offsetTo(b, o, p, newId);
  }
  const d = b.draft;
  if (!d) return { board: { ...b, draft: { kind: b.tool, pts: [p] } } };
  if (!d.pts.length) return { board: { ...b, draft: { ...d, pts: [p] } } };
  const first = d.pts[0], last = d.pts.at(-1)!;
  if (d.kind === "rect") {
    if (Math.abs(p[0] - first[0]) < 1e-9 || Math.abs(p[1] - first[1]) < 1e-9) return err(b, "The rectangle has no area: the opposite corner must differ in both x and y.");
    return makeShape(b, "rect", [first, p], def, newId);
  }
  if (d.kind === "circle") {
    if (dist(p, first) < 1e-9) return err(b, "The circle needs a size above 0.");
    return makeShape(b, "circle", [first, p], def, newId);
  }
  if (d.kind === "arc") {
    if (dist(p, last) < 1e-9) return err(b, "That point is the same as the last one.");
    if (d.pts.length === 1) return { board: { ...b, draft: { ...d, pts: [...d.pts, p] } } };
    if (d.centre) {
      const pts = arcFromCentre(first, last, p);
      if (!pts) return err(b, "The end must be in a different direction from the start.");
      return makeShape(b, "arc", pts, def, newId);
    }
    if (dist(p, first) < 1e-9) return err(b, "The end of an arc cannot be its start: use C (circle) for a full circle.");
    if (!arcGeom(first, last, p)) return err(b, "The three points are in a line: no arc passes through them.");
    return makeShape(b, "arc", [first, last, p], def, newId);
  }
  if (dist(p, last) < 1e-9) return err(b, "That point is the same as the last one.");
  return { board: { ...b, draft: { ...d, pts: [...d.pts, p] } } };
}

/** Ends a line, polyline or wall: `close` joins the last point back to the first. */
export function finish(b: Board, close: boolean, def: Defaults, newId: () => string): Step {
  const d = b.draft;
  if (!d) return { board: b };
  if (d.kind === "line") {
    if (d.pts.length < 2) return err(b, "A line needs a second point.");
    if (close && d.pts.length < 3) return err(b, "Closing needs at least 3 points.");
    const ends = close ? [...d.pts, d.pts[0]] : d.pts;
    // Every segment is its own line (as in AutoCAD), all made by this one command.
    return addShapes(b, "line", ends.slice(1).map((q, i) => newShape("line", [ends[i], q], def, newId)));
  }
  if (d.kind === "poly") {
    if (close) {
      if (d.pts.length < 3) return err(b, "Closing a polyline needs at least 3 points.");
      return makeShape(b, "poly", d.pts, def, newId);
    }
    if (d.pts.length < 2) return err(b, "A polyline needs at least 2 points.");
    return makeShape(b, "poly", d.pts, def, newId, false, true);
  }
  if (d.kind === "wall") {
    if (d.pts.length < 2) return err(b, "A wall needs at least 2 points.");
    if (close && d.pts.length < 3) return err(b, "Closing a room needs at least 3 points.");
    return makeShape(b, "wall", d.pts, def, newId, close);
  }
  return { board: b };
}

/** Esc: drops the shape being drawn and ends the command. Nothing else changes. */
export function cancel(b: Board): Step {
  return { board: { ...b, tool: "select", draft: null } };
}

/** Text typed on the prompt line and confirmed with Enter (or Space). */
export function textInput(b: Board, text: string, cursor: SkPt | null, def: Defaults, newId: () => string): Step {
  const t = text.trim();
  const d = b.draft;
  if (!t) {
    // Enter on its own: end the line / polyline (open) / wall, or repeat the last command.
    if (d && (d.kind === "line" || d.kind === "poly" || d.kind === "wall")) return finish(b, false, def, newId);
    // Offset: Enter keeps the last distance; once there is one, Enter ends the command.
    if (d?.kind === "offset") return !d.dist && b.offsetD ? { board: { ...b, draft: { ...d, dist: b.offsetD } } } : cancel(b);
    // Fillet: the same; Enter after the first of two lines drops it.
    // Plate: Enter takes the last margin, then makes the plate.
    if (d?.kind === "plate") return d.dist === undefined ? { board: { ...b, draft: { ...d, dist: b.plateM ?? PLATE_MARGIN } } } : makePlate(b, d, def, newId);
    if (d?.kind === "fillet") return d.target ? { board: { ...b, draft: { ...d, target: undefined, pts: [] } } } : d.radius === undefined && b.filletR !== undefined ? { board: { ...b, draft: { ...d, radius: b.filletR } } } : cancel(b);
    if (!d && b.tool === "select" && b.last) return startTool(b, b.last);
    return { board: b };
  }
  // Placing a part: its name (some have digits: PI4, 28BYJ48) picks or changes the part.
  if (b.tool === "insert" && findPart(t)) return startInsert(b, t);
  const word = t.toUpperCase();
  if (/^[A-Z]+$/.test(word)) {
    if (d && (word === "C" || word === "CLOSE") && (d.kind === "line" || d.kind === "poly" || d.kind === "wall")) return finish(b, true, def, newId);
    // ARC, then C: start from the centre (centre, start, end).
    if (b.tool === "arc" && (!d || !d.pts.length) && ["C", "CE", "CENTER", "CENTRE"].includes(word)) return { board: { ...b, draft: { kind: "arc", pts: [], centre: true } } };
    if (d && d.kind === "circle" && /^[RD]$/.test(word)) return err(b, "Type the number right after it: d3 for a 3 mm diameter, or r1.5.");
    // Fillet: P (or ALL) rounds every corner of the next shape clicked.
    if (d?.kind === "fillet" && (word === "P" || word === "ALL")) {
      if (d.radius === undefined) return err(b, "Type the radius first (e.g. 3), then P.");
      return { board: { ...b, draft: { ...d, all: true, target: undefined, pts: [] } } };
    }
    // Placing a part: R turns it; a part name picks (or changes) the part.
    if (b.tool === "insert" && (word === "R" || word === "ROTATE") && d?.part) return { board: { ...b, draft: { ...d, rot: ((d.rot ?? 0) + 90) % 360 } } };
    const cmd = ALIASES[word];
    if (!cmd) return err(b, b.tool === "insert" ? `No part called "${t}". Parts: ${PARTS_HELP}. Or type a command (${COMMANDS_HELP}).` : `Unknown command "${t}". Commands: ${COMMANDS_HELP}.`);
    if (cmd === "undo") return { board: b, undo: true };
    if (cmd === "redo") return drawing(d) ? err(b, "Finish or cancel (Esc) the shape you are drawing before REDO.") : { board: b, redo: true };
    if (drawing(d)) return err(b, `Finish this ${NAME_OF[d!.kind]} first (Enter), or press Esc to cancel it.`);
    return startTool(b, cmd);
  }
  if (b.tool === "select") return err(b, `"${t}" is not a command. Type L, PL, REC, C, A, WALL, I, O, F or PLATE first.`);
  if (b.tool === "insert" && !d?.part) return err(b, `No part called "${t}". Parts: ${PARTS_HELP}.`);
  if (d?.kind === "offset") return offsetText(b, d, t, cursor, newId);
  if (d?.kind === "plate") {
    const v = num(t);
    if (v === null) return err(b, "Type the margin as a number of mm (e.g. 5), click parts, or Enter.");
    if (v < 0) return err(b, "The margin cannot be negative (0 puts the plate edge on the board edge).");
    if (v > 1000) return err(b, "The margin must be under 1000 mm.");
    return { board: { ...b, draft: { ...d, dist: r3(v) } } };
  }
  if (d?.kind === "fillet") {
    // A number: the radius (0 makes corners sharp). Corners and lines are picked by clicking.
    const v = num(t);
    if (v === null) return err(b, d.radius === undefined ? "Type the fillet radius as a number (e.g. 3)." : "Click a corner or a line, or type a new radius.");
    if (v < 0) return err(b, "The radius cannot be negative (0 makes a sharp corner).");
    if (v > LIMIT) return err(b, `The radius must be smaller than ${LIMIT} mm.`);
    return { board: { ...b, draft: { ...d, radius: r3(v) } } };
  }
  // A circle's radius.
  if (d && d.kind === "circle" && !/[,<@]/.test(t)) {
    const r = parseRadius(t);
    if ("error" in r) return err(b, r.error);
    return makeShape(b, "circle", [d.pts[0], [r3(d.pts[0][0] + r.r), d.pts[0][1]]], def, newId);
  }
  if (d && d.kind === "rect" && num(t) !== null) return err(b, "Type the opposite corner as @width,height (e.g. @60,40) or as x,y.");
  const res = parsePoint(t, d?.pts.at(-1) ?? null, cursor);
  if ("error" in res) return err(b, res.error);
  return pointInput(b, res.pt, def, newId);
}
