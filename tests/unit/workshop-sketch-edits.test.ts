import { test } from "node:test";
import assert from "node:assert/strict";
import { editPick, prompt, startTool, textInput, pointInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { copyShapes, regularPolygon, rotateShapes, scaleShapes } from "../../src/lib/workshop/transform";
import { footprintShapes } from "../../src/lib/workshop/footprints";
import { COMPONENT_DATA } from "../../src/lib/workshop/component-data";
import { dist, polyArea, shapeProblem, type SkPt, type SkShape } from "../../src/lib/workshop/sketch";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
let n = 0;
const id = () => `e${++n}`;
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const board = (shapes: SkShape[], sel: string | null = null): Board => ({ sk: { shapes, grid: 5 }, tool: "select", draft: null, sel });
const rect = (sid: string, a: SkPt, b: SkPt): SkShape => ({ id: sid, kind: "rect", pts: [a, b], h: 3, op: "auto", v: 2 });
function type(b: Board, ...entries: string[]): Board {
  for (const e of entries) {
    const s = textInput(b, e, null, DEF, id);
    assert.ok(s.msg?.kind !== "error", `"${e}": ${s.msg?.text}`);
    b = s.board;
  }
  return b;
}
const errorOf = (s: Step) => (s.msg?.kind === "error" ? s.msg.text : null);
const ok = (s: Step) => { assert.equal(errorOf(s), null); return s.board; };

test("POL: a hexagon nut pocket, 5.5 mm across flats, flat side down", () => {
  let b = type(board([]), "POL", "6", "10,10", "F", "2.75");
  const s = b.sk.shapes[0];
  assert.equal(s.kind, "poly");
  assert.equal(s.pts.length, 6);
  assert.equal(shapeProblem(s), null);
  // Across flats: the distance between opposite sides' middles is 5.5 mm; across corners 5.5 / cos 30°.
  const ys = s.pts.map((p) => p[1]);
  near(Math.max(...ys) - Math.min(...ys), 5.5, 0.002, "across flats (flat top and bottom)");
  for (const p of s.pts) near(dist(p, [10, 10]), 2.75 / Math.cos(Math.PI / 6), 0.002, "corner radius");
  // The bottom side is flat: two corners share the lowest y.
  assert.equal(ys.filter((y) => Math.abs(y - Math.min(...ys)) < 1e-6).length, 2);
  // The tool stays on with 6 sides: the next one needs only a centre and a size.
  assert.match(prompt(b), /6-sided polygon, centre/);
  b = type(b, "30,10", "I", "4");
  for (const p of b.sk.shapes[1].pts) near(dist(p, [30, 10]), 4, 0.001, "inscribed: corners on the circle");
  // Enter on its own repeats the last number of sides.
  b = type({ ...b, tool: "select", draft: null }, "POL", "");
  assert.equal(b.draft?.sides, 6);
  assert.match(errorOf(textInput(type(board([]), "POL"), "2", null, DEF, id)) ?? "", /3 to 64/);
  // A click gives the size and turns a corner toward the pointer.
  const c = type(board([]), "POL", "4", "0,0");
  const sq = ok(pointInput(c, [5, 0], DEF, id)).sk.shapes[0];
  assert.deepEqual(sq.pts[0], [5, 0]);
  near(Math.abs(polyArea(sq.pts)), 50, 1e-6, "a square with corners 5 mm from the centre");
});

test("M and CO: pick, base point, typed displacement; copies keep going", () => {
  const b0 = board([rect("a", [0, 0], [10, 10]), rect("b", [50, 0], [60, 10])]);
  let b = type(b0, "M");
  b = ok(editPick(b, "a"));
  assert.match(prompt(b), /1 picked/);
  b = type(b, "", "0,0", "@20,5");
  assert.deepEqual(b.sk.shapes[0].pts, [[20, 5], [30, 15]]);
  assert.deepEqual(b.sk.shapes[1].pts, [[50, 0], [60, 10]], "only the picked shape moves");
  assert.equal(b.tool, "select");

  // A shape chosen first is picked already: CO goes straight to the base point.
  let c = type({ ...b0, sel: "b" }, "CO", "50,0", "@0,20", "@0,40");
  assert.equal(c.sk.shapes.length, 4);
  assert.deepEqual(c.sk.shapes.slice(2).map((s) => s.pts[0]), [[50, 20], [50, 40]]);
  assert.ok(new Set(c.sk.shapes.map((s) => s.id)).size === 4, "copies get their own ids");
  c = type(c, "");
  assert.equal(c.tool, "select", "Enter ends copying");
  // A click on a picked shape leaves it out again.
  const d = ok(editPick(ok(editPick(type(b0, "M"), "a")), "a"));
  assert.deepEqual(d.draft?.ids, []);
});

test("RO: turns round a point; a rectangle off the square becomes a polyline", () => {
  const b0 = board([rect("a", [0, 0], [20, 10])], "a");
  const r90 = type(b0, "RO", "0,0", "90").sk.shapes[0];
  assert.equal(r90.kind, "rect");
  assert.deepEqual(r90.pts, [[0, 0], [-10, 20]]);
  const r30 = type(b0, "RO", "0,0", "30").sk.shapes[0];
  assert.equal(r30.kind, "poly");
  near(Math.abs(polyArea(r30.pts)), 200, 1e-2, "same area");
  assert.deepEqual(r30.pts[1], [17.321, 10]);
  // A click shows the angle.
  const c = type(b0, "RO", "0,0");
  assert.deepEqual(ok(pointInput(c, [0, -5], DEF, id)).sk.shapes[0].pts, [[0, 0], [10, -20]]);
});

test("SC: by a factor, or by a measured length; heights stay", () => {
  const w: SkShape = { id: "w", kind: "wall", pts: [[0, 0], [100, 0]], h: 60, thick: 4, op: "add", v: 2 };
  const p: SkShape = { id: "p", kind: "poly", pts: [[0, 0], [40, 0], [40, 20], [0, 20]], radii: [2, 2, 2, 2], h: 3, op: "auto", v: 2 };
  let b = type(board([w, p]), "SC");
  b = ok(editPick(ok(editPick(b, "w")), "p"));
  b = type(b, "", "0,0", "2");
  assert.deepEqual(b.sk.shapes[0].pts, [[0, 0], [200, 0]]);
  assert.equal(b.sk.shapes[0].thick, 8);
  assert.equal(b.sk.shapes[0].h, 60, "the height stays");
  assert.deepEqual(b.sk.shapes[1].radii, [4, 4, 4, 4]);
  // Reference: the 40 mm edge should be 50 mm.
  const r = type(board([p], "p"), "SC", "0,0", "R", "40", "50").sk.shapes[0];
  assert.deepEqual(r.pts[2], [50, 25]);
  assert.match(errorOf(textInput(type(board([p], "p"), "SC", "0,0"), "0", null, DEF, id)) ?? "", /above 0/);
});

test("E and edits on a placed part: the part acts as a whole, keeps its size, turns in 90° steps", () => {
  const uno = footprintShapes(COMPONENT_DATA["arduino-uno"], [0, 0], 0, "clear", 3, id, "g1");
  const plate = rect("pl", [-10, -10], [80, 65]);
  const b0 = board([plate, ...uno]);
  const hole = uno.find((s) => s.comp?.role === "hole")!;
  // Moving one hole moves every piece of the Uno.
  const moved = type(ok(editPick(type(b0, "M"), hole.id)), "", "0,0", "@5,0");
  for (const [i, s] of moved.sk.shapes.entries()) if (s.comp) near(s.pts[0][0], b0.sk.shapes[i].pts[0][0] + 5, 1e-9, `${s.id} moved 5 mm`);
  assert.deepEqual(moved.sk.shapes[0].pts, plate.pts);
  // Scaling it is refused; turning it 45° is refused; 90° is fine.
  assert.match(errorOf(textInput(type({ ...b0, sel: hole.id }, "SC", "0,0"), "2", null, DEF, id)) ?? "", /keeps its size/);
  assert.match(errorOf(textInput(type({ ...b0, sel: hole.id }, "RO", "0,0"), "45", null, DEF, id)) ?? "", /90° steps/);
  assert.equal(type({ ...b0, sel: hole.id }, "RO", "0,0", "90").sk.shapes.length, b0.sk.shapes.length);
  // A copy of the part is a second part (its own group).
  const two = copyShapes(b0.sk.shapes, [hole.id], [100, 0], id).shapes;
  assert.equal(new Set(two.filter((s) => s.comp).map((s) => s.comp!.group)).size, 2);
  // Erasing one piece erases the whole part; a chosen shape is erased at once.
  const e = type(ok(editPick(type(b0, "E"), hole.id)), "");
  assert.deepEqual(e.sk.shapes.map((s) => s.id), ["pl"]);
  const e2 = ok(startTool({ ...b0, sel: "pl" }, "erase"));
  assert.equal(e2.sk.shapes.length, uno.length);
  assert.equal(e2.sel, null);
  // Nothing picked: nothing changes.
  const none = textInput(type(b0, "E"), "", null, DEF, id);
  assert.equal(none.board.sk, b0.sk);
});

test("transforms: exact at right angles, no −0", () => {
  const s = rotateShapes([rect("a", [1, 2], [3, 4])], ["a"], [0, 0], 180);
  assert.ok("shapes" in s);
  if ("shapes" in s) assert.deepEqual(s.shapes[0].pts, [[-1, -2], [-3, -4]]);
  const z = rotateShapes([{ id: "l", kind: "line", pts: [[0, 0], [10, 0]], h: 3, op: "add", v: 2 }], ["l"], [0, 0], 90);
  if ("shapes" in z) assert.ok(!Object.is(z.shapes[0].pts[1][0], -0));
  assert.ok("error" in scaleShapes([rect("a", [0, 0], [1, 1])], ["a"], [0, 0], -1));
  const tri = regularPolygon([0, 0], 3, 10);
  near(tri[0][1], tri[2][1], 1e-9, "a triangle sits on a flat side (its first and last corners)");
  near(tri[0][1], -5, 1e-9, "at the bottom");
});
