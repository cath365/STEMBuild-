import { test } from "node:test";
import assert from "node:assert/strict";
import { chamferPick, filletPick, prompt, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { filletLines } from "../../src/lib/workshop/fillet";
import { chamferCorner, chamferLines, sizeAt } from "../../src/lib/workshop/chamfer";
import { arcGeom, type SkPt, type SkShape, type Sketch } from "../../src/lib/workshop/sketch";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "add" };
let n = 0;
const id = () => `n${++n}`;
const S = (s: Omit<SkShape, "h" | "op">): SkShape => ({ h: 3, op: "add", ...s });
const line = (i: string, a: SkPt, b: SkPt) => S({ id: i, kind: "line", pts: [a, b] });
const board = (...shapes: SkShape[]): Board => ({ sk: { shapes, grid: 5 } as Sketch, tool: "select", draft: null });
const ok = (s: Step, what: string) => { assert.ok(s.msg?.kind !== "error", `${what}: ${s.msg?.text}`); return s; };
function type(b: Board, ...entries: string[]): Step {
  let s: Step = { board: b };
  for (const e of entries) s = ok(textInput(s.board, e, null, DEF, id), `"${e}"`);
  return s;
}
const near = (a: number, b: number, what: string, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b}`);
const hasPt = (pts: SkPt[], p: SkPt, what: string) => assert.ok(pts.some((q) => Math.abs(q[0] - p[0]) < 1e-6 && Math.abs(q[1] - p[1]) < 1e-6), `${what}: ${JSON.stringify(p)} not in ${JSON.stringify(pts)}`);

test("FILLET on two parallel lines: a half circle as wide as the gap, the second line brought level with the first", () => {
  const r = filletLines(line("a", [0, 0], [30, 0]), [2, 0], line("b", [5, 10], [40, 10]), [35, 10], 3, id);
  assert.ok(!("error" in r));
  assert.equal(r.semi, 10);
  assert.deepEqual(r.lines.map((l) => l.pts), [[[0, 10], [40, 10]]]);
  const g = arcGeom(r.arc!.pts[0], r.arc!.pts[1], r.arc!.pts[2])!;
  near(g.r, 5, "radius: half the gap");
  near(g.c[0], 0, "centre x"); near(g.c[1], 5, "centre y");
  hasPt([r.arc!.pts[1]], [-5, 5], "the half circle bulges out past the ends");
  // Two lines on one straight line have no gap to join.
  const same = filletLines(line("a", [0, 0], [10, 0]), [1, 0], line("b", [20, 0], [30, 0]), [25, 0], 3, id);
  assert.ok("error" in same && /one straight line/.test(same.error));
});

test("F, T (No trim): the arc is added and both lines stay as they were; T again trims", () => {
  const a = line("a", [0, 0], [20, 0]), b = line("b", [0, 0], [0, 20]);
  let s = type(board(a, b), "F", "T", "3");
  assert.equal(s.board.noTrim, true);
  assert.match(prompt(s.board), /now: No trim/);
  s = ok(filletPick(s.board, { id: "a", at: [10, 0] }, id), "first line");
  s = ok(filletPick(s.board, { id: "b", at: [0, 10] }, id), "second line");
  assert.deepEqual(s.board.sk.shapes.slice(0, 2).map((x) => x.pts), [a.pts, b.pts]);
  assert.equal(s.board.sk.shapes.length, 3);
  assert.equal(s.board.sk.shapes[2].kind, "arc");
  assert.match(s.msg!.text, /No trim/);
  s = type(s.board, "T");
  assert.equal(s.board.noTrim, undefined);
});

test("CHA, Shift+click on the second line: a sharp corner instead of a cut", () => {
  let s = type(board(line("a", [0, 0], [20, 0]), line("b", [-5, 3], [-5, 20])), "CHA", "2");
  s = ok(chamferPick(s.board, { id: "a", at: [10, 0] }, id), "first line");
  s = ok(chamferPick(s.board, { id: "b", at: [-5, 10], sharp: true }, id), "second line, Shift held");
  assert.equal(s.board.sk.shapes.length, 2, "no chamfer line added");
  assert.deepEqual(s.board.sk.shapes.map((x) => x.pts), [[[-5, 0], [20, 0]], [[-5, 0], [-5, 20]]]);
  assert.match(s.msg!.text, /Sharp corner/);
});

test("CHA by length and angle (2<30): 2 mm along the first line, the cut at 30° to it", () => {
  let s = type(board(line("a", [0, 0], [20, 0]), line("b", [0, 0], [0, 20])), "CHA", "2<30");
  assert.deepEqual(s.board.draft?.cham, { d: 2, ang: 30 });
  assert.match(prompt(s.board), /2 mm at 30°/);
  s = ok(chamferPick(s.board, { id: "a", at: [10, 0] }, id), "first line");
  s = ok(chamferPick(s.board, { id: "b", at: [0, 10] }, id), "second line");
  const cut = s.board.sk.shapes.find((x) => x.id === s.made)!;
  hasPt(cut.pts, [2, 0], "2 mm along the first line");
  hasPt(cut.pts, [0, 2 * Math.tan(Math.PI / 6)], "what the 30° cut takes off the second");
  // The angle wrong way round for this corner: refused.
  assert.equal(textInput(s.board, "2<200", null, DEF, id).msg?.kind, "error");
  const wide = chamferLines(line("a", [0, 0], [20, 0]), [10, 0], line("b", [0, 0], [0, 20]), [0, 10], { d: 2, ang: 100 }, id);
  assert.ok("error" in wide && /never meets/.test(wide.error));
});

test("CHA by angle on a rectangle corner: the length goes along the flatter edge", () => {
  near(sizeAt({ d: 2, ang: 45 }, Math.PI / 2)![1], 2, "45° on a square corner is even");
  const r = chamferCorner(S({ id: "r", kind: "rect", pts: [[0, 0], [20, 10]] }), 0, { d: 2, ang: 30 });
  assert.ok(!("error" in r));
  hasPt(r.shape.pts, [2, 0], "along the bottom edge");
  hasPt(r.shape.pts, [0, 2 * Math.tan(Math.PI / 6)], "up the side");
});
