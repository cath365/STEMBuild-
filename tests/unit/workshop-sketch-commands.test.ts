import { test } from "node:test";
import assert from "node:assert/strict";
import { cancel, finish, parsePoint, parseRadius, pointInput, prompt, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "add" };
let n = 0;
const id = () => `s${++n}`;
const empty = (): Board => ({ sk: { shapes: [], grid: 5 }, tool: "select", draft: null });
/** Types each entry and presses Enter, as a user would; fails on any error message. */
function type(b: Board, ...entries: string[]): Board {
  for (const e of entries) {
    const s = textInput(b, e, null, DEF, id);
    assert.ok(s.msg?.kind !== "error", `"${e}": ${s.msg?.text}`);
    b = s.board;
  }
  return b;
}
const errorOf = (s: Step) => (s.msg?.kind === "error" ? s.msg.text : null);

test("typed points: absolute, relative, length<angle from the last point and from the origin", () => {
  assert.deepEqual(parsePoint("20,10", null, null), { pt: [20, 10] });
  assert.deepEqual(parsePoint(" -5.5 , 0.25 ", null, null), { pt: [-5.5, 0.25] });
  assert.deepEqual(parsePoint("@20,10", [5, 5], null), { pt: [25, 15] });
  assert.deepEqual(parsePoint("@50<90", [10, 0], null), { pt: [10, 50] });
  assert.deepEqual(parsePoint("@50<30", [0, 0], null), { pt: [43.301, 25] });
  assert.deepEqual(parsePoint("100<180", [7, 7], null), { pt: [-100, 0] });   // no @: from the origin
  // A bare length goes along the pointer's direction (AutoCAD's direct distance entry).
  assert.deepEqual(parsePoint("30", [10, 10], [10, 99]), { pt: [10, 40] });
});

test("typed points: every mistake gives a message, never a point", () => {
  for (const [text, last, cursor, says] of [
    ["", null, null, /x,y/],
    ["abc", null, null, /x,y/],
    ["1,2,3", null, null, /x,y/],
    ["1..2,3", null, null, /x,y/],
    ["@5,5", null, null, /no last point/],
    ["30", null, null, /first point/],
    ["30", [0, 0], null, /pointer/],
    ["-30", [0, 0], [1, 0], /above 0/],
    ["@-5<90", [0, 0], null, /negative/],
    ["@5<", [0, 0], null, /x,y/],
    ["200000,0", null, null, /100000/],
  ] as [string, [number, number] | null, [number, number] | null, RegExp][]) {
    const r = parsePoint(text, last, cursor);
    assert.ok("error" in r, `"${text}" should be refused`);
    assert.match(r.error, says, text);
  }
  assert.deepEqual(parseRadius("1.5"), { r: 1.5 });
  assert.deepEqual(parseRadius("d3"), { r: 1.5 });
  assert.deepEqual(parseRadius("R2"), { r: 2 });
  for (const bad of ["0", "-1", "d", "x", "d-2"]) assert.ok("error" in parseRadius(bad), bad);
});

test("the plate from the brief, typed only: 60 × 40 rectangle and four Ø3 circles 5 mm from the edges", () => {
  let b = type(empty(), "REC", "0,0", "@60,40");
  assert.deepEqual(b.sk.shapes[0].pts, [[0, 0], [60, 40]]);
  assert.equal(b.tool, "rect");                       // the tool stays on for the next rectangle; Esc ends it
  for (const [x, y] of [[5, 5], [55, 5], [55, 35], [5, 35]]) b = type(b, "C", `${x},${y}`, "d3");
  assert.equal(b.sk.shapes.length, 5);
  for (const s of b.sk.shapes.slice(1)) { assert.equal(s.kind, "circle"); assert.equal(s.pts[1][0] - s.pts[0][0], 1.5); }
  assert.deepEqual(b.sk.shapes.slice(1).map((s) => s.pts[0]), [[5, 5], [55, 5], [55, 35], [5, 35]]);
});

test("Enter on its own repeats the last command; commands are case-blind; C closes an outline", () => {
  let b = type(empty(), "rec", "0,0", "10,10");
  b = textInput({ ...b, tool: "select" }, "", null, DEF, id).board;
  assert.equal(b.tool, "rect");
  b = type({ ...b, tool: "select" }, "pl", "0,0", "@40,0", "@0,30", "C");
  const pl = b.sk.shapes.at(-1)!;
  assert.equal(pl.kind, "poly");
  assert.deepEqual(pl.pts, [[0, 0], [40, 0], [40, 30]]);
  // A room of walls closed with C.
  b = type({ ...b, tool: "select" }, "WALL", "0,0", "@100<0", "@80<90", "@100<180", "C");
  const w = b.sk.shapes.at(-1)!;
  assert.equal(w.kind, "wall"); assert.equal(w.closed, true); assert.equal(w.h, 60); assert.equal(w.thick, 4);
  assert.deepEqual(w.pts, [[0, 0], [100, 0], [100, 80], [0, 80]]);
});

test("invalid input and Esc leave the drawing unchanged", () => {
  const b = type(empty(), "REC", "0,0");
  for (const bad of ["abc", "5", "0,7", "7,0", "0,0", "@0,9", "XYZ", "C", "1,2,3"]) {
    const s = textInput(b, bad, [3, 3], DEF, id);
    assert.ok(errorOf(s), `"${bad}" should give a message`);
    assert.equal(s.board, b, `"${bad}" must not change the board`);
  }
  assert.match(errorOf(textInput(empty(), "QQ", null, DEF, id))!, /Unknown command/);
  assert.match(errorOf(textInput(empty(), "12,4", null, DEF, id))!, /not a command/);
  assert.match(errorOf(textInput(empty(), "L", null, DEF, id))!, /later step/);
  const c = type(empty(), "C", "0,0");
  for (const bad of ["0", "-2", "d0", "d", "r"]) assert.equal(textInput(c, bad, null, DEF, id).board, c, bad);
  // Esc drops the shape in progress and ends the command; the sketch is the same object.
  const x = cancel(b);
  assert.equal(x.board.draft, null); assert.equal(x.board.tool, "select"); assert.equal(x.board.sk, b.sk);
  // Same point twice, too few points.
  const p = type(empty(), "PL", "0,0");
  assert.match(errorOf(textInput(p, "0,0", null, DEF, id))!, /same as the last/);
  assert.match(errorOf(finish(type(p, "@5,0"), true, DEF, id))!, /3 points/);
  assert.match(errorOf(textInput(p, "WALL", null, DEF, id))!, /Esc/);
});

test("U asks for undo; clicks work like typed points; prompts say what to do next", () => {
  assert.equal(textInput(empty(), "u", null, DEF, id).undo, true);
  let b: Board = { ...empty(), tool: "circle" };
  b = pointInput(b, [0, 0], DEF, id).board;
  assert.match(prompt(b), /Radius/);
  b = pointInput(b, [3, 4], DEF, id).board;
  assert.equal(b.sk.shapes[0].kind, "circle");
  assert.match(prompt({ ...empty(), tool: "rect" }), /first corner/);
  assert.match(prompt(type(empty(), "PL", "0,0", "1,0", "1,1")), /C or Enter closes/);
});
