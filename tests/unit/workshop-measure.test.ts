import { test } from "node:test";
import assert from "node:assert/strict";
import { measureDist, measureShape, pointsArea } from "../../src/lib/workshop/measure";
import { areaPick, pointInput, prompt, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { pathArea, type SkShape } from "../../src/lib/workshop/sketch";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "add" };
let n = 0;
const id = () => `s${++n}`;
const near = (a: number | undefined, b: number, what: string, tol = 1e-9) => assert.ok(a !== undefined && Math.abs(a - b) <= tol, `${what}: ${a} is not ${b}`);
const S = (s: Omit<SkShape, "h" | "op">): SkShape => ({ h: 3, op: "add", ...s });
const board = (...shapes: SkShape[]): Board => ({ sk: { shapes, grid: 5 }, tool: "select", draft: null });
function type(b: Board, ...entries: string[]): Step {
  let s: Step = { board: b };
  for (const e of entries) {
    s = textInput(s.board, e, null, DEF, id);
    assert.ok(s.msg?.kind !== "error", `"${e}": ${s.msg?.text}`);
  }
  return s;
}

test("distance: length, across, up and angle between two points", () => {
  const m = measureDist([10, 10], [40, 50]);
  near(m.dist, 50, "distance"); near(m.dx, 30, "dx"); near(m.dy, 40, "dy"); near(m.angle, 53.13010235415598, "angle");
  near(measureDist([0, 0], [0, -5]).angle, 270, "straight down is 270°");
  near(measureDist([0, 0], [-5, 0]).angle, 180, "left is 180°");
});

test("area inside clicked corners, closed back to the first, either way round", () => {
  const a = pointsArea([[0, 0], [60, 0], [60, 40], [0, 40]]);
  near(a.area, 2400, "area"); near(a.perimeter, 200, "perimeter");
  near(pointsArea([[0, 40], [60, 40], [60, 0], [0, 0]]).area, 2400, "clockwise gives the same positive area");
});

test("shapes measure exactly: circles, arcs, rounded corners and curved edges are true arcs", () => {
  near(measureShape(S({ id: "c", kind: "circle", pts: [[5, 5], [8, 5]] }))!.area, Math.PI * 9, "circle area (not the 48-sided plan outline)");
  near(measureShape(S({ id: "c", kind: "circle", pts: [[5, 5], [8, 5]] }))!.perimeter, 6 * Math.PI, "circumference");
  near(measureShape(S({ id: "r", kind: "rect", pts: [[60, 40], [0, 0]] }))!.area, 2400, "rectangle drawn from either corner");
  near(measureShape(S({ id: "l", kind: "line", pts: [[0, 0], [3, 4]] }))!.length, 5, "line length");
  // A half circle of radius 10 over the top.
  near(measureShape(S({ id: "a", kind: "arc", pts: [[-10, 0], [0, 10], [10, 0]] }))!.length, 10 * Math.PI, "arc length", 1e-9);
  // A 10 × 10 square with every corner rounded to 2 mm: 100 − 4·(4 − π) mm², perimeter 4·6 + 2π·2.
  const round = measureShape(S({ id: "p", kind: "poly", pts: [[0, 0], [10, 0], [10, 10], [0, 10]], radii: [2, 2, 2, 2] }))!;
  near(round.area, 84 + 4 * Math.PI, "rounded square area", 1e-9);
  near(round.perimeter, 24 + 4 * Math.PI, "rounded square perimeter", 1e-9);
  // A square with its right side bulged into a half circle (bulge 1).
  const pts: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]], bulges = [0, 1, 0, 0];
  const d = measureShape(S({ id: "d", kind: "poly", pts, bulges }))!;
  near(d.area, 100 + (Math.PI * 25) / 2, "bulged edge area", 1e-9);
  near(d.area, Math.abs(pathArea(pts, bulges)), "agrees with the sketch's own area");
  near(d.perimeter, 30 + 5 * Math.PI, "bulged edge perimeter", 1e-9);
  // An open polyline has a length and no area.
  const open = measureShape(S({ id: "o", kind: "poly", pts: [[0, 0], [10, 0], [10, 10]], open: true }))!;
  near(open.length, 20, "open polyline length"); assert.equal(open.area, undefined);
  // A closed room 100 × 50 along the middle of a 4 mm wall: 300 mm along the middle, footprint 300 × 4.
  const room = measureShape(S({ id: "w", kind: "wall", pts: [[0, 0], [100, 0], [100, 50], [0, 50]], thick: 4, closed: true }))!;
  near(room.length, 300, "wall length along the middle"); near(room.area, 1200, "wall footprint", 1e-6);
});

test("DI: two typed points measure, nothing is added, and it waits for the next measurement", () => {
  const b = board(S({ id: "r", kind: "rect", pts: [[0, 0], [60, 40]] }));
  const s = type(b, "DI", "10,10", "@30,40");
  assert.match(s.msg!.text, /Distance 50\.00 mm · ΔX 30\.00 · ΔY 40\.00 · angle 53\.13°/);
  assert.equal(s.board.sk, b.sk, "the drawing is unchanged (no undo step)");
  assert.equal(s.board.tool, "dist");
  assert.deepEqual(s.board.draft?.shown, [[10, 10], [40, 50]], "the last measurement stays on the plan");
  assert.match(prompt(s.board), /first point/);
  // A click measures too; Esc-like Enter ends.
  const c = pointInput(pointInput(s.board, [0, 0], DEF, id).board, [0, 25], DEF, id);
  assert.match(c.msg!.text, /Distance 25\.00 mm/);
  assert.equal(type(c.board, "").board.tool, "select");
  // Another command can be typed in the middle of measuring.
  assert.equal(type(pointInput(s.board, [0, 0], DEF, id).board, "L").board.tool, "line");
});

test("AA: corners and Enter (or C) give area and perimeter; O and a click measure a shape", () => {
  const b = board(S({ id: "c", kind: "circle", pts: [[0, 0], [10, 0]] }), { ...S({ id: "h", kind: "circle", pts: [[0, 0], [2, 0]] }), op: "cut" });
  const s = type(b, "AA", "0,0", "@60,0", "@0,40", "@-60,0", "");
  assert.match(s.msg!.text, /Area 2400\.00 mm² \(24\.00 cm²\) · perimeter 200\.00 mm \(4 corners\)/);
  assert.equal(s.board.sk, b.sk);
  assert.equal(type(b, "AA", "0,0", "10,0", "10,10", "C").msg!.text.startsWith("Area 50.00 mm²"), true);
  // Too few corners, or corners in a line: a plain message, nothing measured.
  assert.equal(textInput(type(b, "AA", "0,0", "10,0").board, "", null, DEF, id).msg?.kind, "error");
  assert.match(textInput(type(b, "AA", "0,0", "10,0", "20,0").board, "", null, DEF, id).msg!.text, /in a line/);
  // O, then a shape.
  const o = type(b, "AA", "O").board;
  assert.match(prompt(o), /click it/);
  assert.match(areaPick(o, "c").msg!.text, /Circle: area 314\.16 mm² \(3\.14 cm²\) · perimeter 62\.83 mm\./);
  assert.match(areaPick(o, "h").msg!.text, /It is a hole\./);
  assert.equal(areaPick(o, undefined).msg?.kind, "error");
});

test("Z then E (or Enter) asks the board to show the whole plan", () => {
  const b = board();
  assert.equal(type(b, "Z", "E").zoom, true);
  assert.equal(type(b, "ZOOM", "").zoom, true);
  assert.equal(type(b, "Z", "E").board.tool, "select");
  assert.equal(textInput(type(b, "Z").board, "X", null, DEF, id).msg?.kind, "error", "E there is zoom, not erase");
});
