// The drawing board's commands, AutoCAD style, as pure functions (the board only draws and passes
// clicks and typed text in): type a command (REC, C, PL, WALL) and Enter, then click points or type
// them. Typed points: "20,10" absolute, "@20,10" relative to the last point, "@50<30" length<angle
// from the last point, "50<30" length<angle from the origin, or a bare length "50" along the pointer's
// direction (direct distance entry). Every step returns the new board and, when something is wrong, a
// plain message; on an error the board is returned unchanged.

import { dist, shapeProblem, type SkKind, type SkPt, type SkShape, type Sketch } from "./sketch";

export type Tool = "select" | SkKind;
export type Draft = { kind: SkKind; pts: SkPt[] } | null;
export type Board = { sk: Sketch; tool: Tool; draft: Draft; /** The last drawing command, repeated by Enter. */ last?: SkKind };
export type Defaults = { h: number; wallH: number; thick: number; op: SkShape["op"] };
export type Msg = { kind: "error" | "info"; text: string };
export type Step = { board: Board; msg?: Msg; /** The shape this step finished, if any. */ made?: string; /** Undo was asked for (U). */ undo?: true; /** Redo was asked for (REDO). */ redo?: true };

/** Command names and their short forms (as in AutoCAD). */
export const ALIASES: Record<string, Tool | "line" | "undo" | "redo"> = {
  REC: "rect", RECT: "rect", RECTANG: "rect", RECTANGLE: "rect",
  C: "circle", CIRCLE: "circle",
  PL: "poly", PLINE: "poly", POLYLINE: "poly", OUTLINE: "poly",
  WA: "wall", WALL: "wall",
  L: "line", LINE: "line",
  U: "undo", UNDO: "undo", REDO: "redo",
};
export const COMMAND_OF: Record<SkKind, string> = { rect: "REC", circle: "C", poly: "PL", wall: "WALL" };
const LIMIT = 100000;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const NUM = /^[-+]?(\d+(\.\d*)?|\.\d+)$/;
const num = (s: string): number | null => (NUM.test(s.trim()) ? Number(s.trim()) : null);
const err = (board: Board, text: string): Step => ({ board, msg: { kind: "error", text } });
const POINT_HELP = "Type a point as x,y (e.g. 20,10), @dx,dy from the last point (@20,10) or @length<angle (@50<30).";

/** What the board asks for next. */
export function prompt(b: Board): string {
  const d = b.draft;
  switch (b.tool) {
    case "select": return `Type a command (REC, C, PL, WALL) and press Enter, or pick a tool${b.last ? `. Enter repeats ${COMMAND_OF[b.last]}` : ""}.`;
    case "rect": return d ? "Opposite corner: click, or type @width,height (e.g. @60,40) or x,y." : "Rectangle, first corner: click, or type x,y (e.g. 0,0).";
    case "circle": return d ? "Radius: type it (1.5), or d and the diameter (d3), or click a point on the edge." : "Circle, centre: click, or type x,y (e.g. 5,5).";
    case "poly": return !d ? "Outline, first point: click, or type x,y." : `Next point: click, type a length along the pointer, x,y, @dx,dy or @length<angle.${d.pts.length >= 3 ? " C or Enter closes the outline." : ""}`;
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

export function startTool(b: Board, tool: Tool): Step {
  return { board: { ...b, tool, draft: null } };
}

function makeShape(b: Board, kind: SkKind, pts: SkPt[], def: Defaults, newId: () => string, closed = false): Step {
  const s: SkShape = { id: newId(), kind, pts, h: kind === "wall" ? def.wallH : def.h,
    // A wall is never found inside a shape, so "automatic" means solid for it.
    op: kind === "wall" && def.op === "auto" ? "add" : def.op, v: 2,
    ...(kind === "wall" ? { thick: def.thick, ...(closed ? { closed: true } : {}) } : {}) };
  const problem = shapeProblem(s);
  if (problem) return err(b, problem);
  return { board: { ...b, sk: { ...b.sk, shapes: [...b.sk.shapes, s] }, draft: null, last: kind }, made: s.id };
}

/** A point given by a click (already snapped) or by typing. */
export function pointInput(b: Board, p: SkPt, def: Defaults, newId: () => string): Step {
  if (b.tool === "select") return { board: b };
  const d = b.draft;
  if (!d) return { board: { ...b, draft: { kind: b.tool, pts: [p] } } };
  const first = d.pts[0], last = d.pts.at(-1)!;
  if (d.kind === "rect") {
    if (Math.abs(p[0] - first[0]) < 1e-9 || Math.abs(p[1] - first[1]) < 1e-9) return err(b, "The rectangle has no area: the opposite corner must differ in both x and y.");
    return makeShape(b, "rect", [first, p], def, newId);
  }
  if (d.kind === "circle") {
    if (dist(p, first) < 1e-9) return err(b, "The circle needs a size above 0.");
    return makeShape(b, "circle", [first, p], def, newId);
  }
  if (dist(p, last) < 1e-9) return err(b, "That point is the same as the last one.");
  return { board: { ...b, draft: { ...d, pts: [...d.pts, p] } } };
}

/** Ends an outline or a wall: `close` closes it (an outline always closes). */
export function finish(b: Board, close: boolean, def: Defaults, newId: () => string): Step {
  const d = b.draft;
  if (!d) return { board: b };
  if (d.kind === "poly") {
    if (d.pts.length < 3) return err(b, "An outline needs at least 3 points.");
    return makeShape(b, "poly", d.pts, def, newId);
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
    // Enter on its own: end the outline / wall, or repeat the last command.
    if (d && (d.kind === "poly" || d.kind === "wall")) return finish(b, d.kind === "poly", def, newId);
    if (!d && b.tool === "select" && b.last) return startTool(b, b.last);
    return { board: b };
  }
  const word = t.toUpperCase();
  if (/^[A-Z]+$/.test(word)) {
    if (d && (word === "C" || word === "CLOSE") && (d.kind === "poly" || d.kind === "wall")) return finish(b, true, def, newId);
    if (d && d.kind === "circle" && /^[RD]$/.test(word)) return err(b, "Type the number right after it: d3 for a 3 mm diameter, or r1.5.");
    const cmd = ALIASES[word];
    if (!cmd) return err(b, `Unknown command "${t}". Commands: REC (rectangle), C (circle), PL (outline), WALL, U (undo), REDO.`);
    if (cmd === "undo") return { board: b, undo: true };
    if (cmd === "redo") return d ? err(b, "Finish or cancel (Esc) the shape you are drawing before REDO.") : { board: b, redo: true };
    if (d) return err(b, `Finish this ${d.kind === "poly" ? "outline" : d.kind} first (Enter), or press Esc to cancel it.`);
    if (cmd === "line") return err(b, "LINE arrives in a later step. Use PL for a closed outline, or WALL for walls.");
    return startTool(b, cmd);
  }
  if (b.tool === "select") return err(b, `"${t}" is not a command. Type REC, C, PL or WALL first.`);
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
