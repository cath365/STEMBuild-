import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel } from "../../src/lib/workshop/cad";
import { applySketch, arcFromCentre, arcGeom, arcPoints, circleThrough, cleanSketch, dist, isFlat, resolveSketch, shapeLines, shapePolys, shapeProblem, sketchFeatures, type Sketch, type SkPt } from "../../src/lib/workshop/sketch";
import { cancel, prompt, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";

let k: Kernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Kernel; });

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
let n = 0;
const id = () => `s${++n}`;
const empty = (): Board => ({ sk: { shapes: [], grid: 5 }, tool: "select", draft: null });
function type(b: Board, ...entries: string[]): Board {
  for (const e of entries) {
    const s = textInput(b, e, null, DEF, id);
    assert.ok(s.msg?.kind !== "error", `"${e}": ${s.msg?.text}`);
    b = s.board;
  }
  return b;
}
const errorOf = (s: Step) => (s.msg?.kind === "error" ? s.msg.text : null);
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const nearPt = (a: SkPt, b: SkPt, tol: number, what: string) => { near(a[0], b[0], tol, `${what} x`); near(a[1], b[1], tol, `${what} y`); };

test("LINE: typed points; each segment its own line, all made by one command; C closes", () => {
  let b = type(empty(), "L");
  assert.match(prompt(b), /Line, first point/);
  b = type(b, "0,0", "@50<0", "@30<90");
  assert.equal(b.sk.shapes.length, 0, "nothing is added until the command ends");
  assert.match(prompt(b), /Enter ends/);
  const s = textInput(b, "", null, DEF, id);
  assert.equal(s.board.sk.shapes.length, 2);
  assert.deepEqual(s.board.sk.shapes.map((x) => [x.kind, x.pts]), [["line", [[0, 0], [50, 0]]], ["line", [[50, 0], [50, 30]]]]);
  assert.equal(s.board.tool, "line", "the tool stays on for the next line");
  // C closes back to the first point: a triangle of three lines.
  const tri = type({ ...s.board, tool: "select" }, "L", "0,0", "@40,0", "@0,30", "C");
  assert.deepEqual(tri.sk.shapes.slice(2).map((x) => x.pts), [[[0, 0], [40, 0]], [[40, 0], [40, 30]], [[40, 30], [0, 0]]]);
  near(dist(tri.sk.shapes[4].pts[0], tri.sk.shapes[4].pts[1]), 50, 1e-9, "closing line 3-4-5");
  // A bare length goes along the pointer.
  const bare = textInput(type(empty(), "L", "10,10"), "25", [10, 99], DEF, id).board;
  assert.deepEqual(bare.draft!.pts, [[10, 10], [10, 35]]);
  // Esc drops the lines not yet ended; nothing changes.
  const c = cancel(b);
  assert.equal(c.board.sk, b.sk); assert.equal(c.board.draft, null);
  // Mistakes: Enter after one point, closing with two, the same point twice.
  assert.match(errorOf(textInput(type(empty(), "L", "0,0"), "", null, DEF, id))!, /second point/);
  assert.match(errorOf(textInput(type(empty(), "L", "0,0", "@5,0"), "C", null, DEF, id))!, /3 points/);
  assert.match(errorOf(textInput(type(empty(), "L", "0,0"), "0,0", null, DEF, id))!, /same as the last/);
});

test("PL: Enter ends it open (a flat drawing line); C closes it into an area", () => {
  const open = type(empty(), "PL", "0,0", "@40,0", "@0,30", "").sk.shapes[0];
  assert.equal(open.kind, "poly"); assert.equal(open.open, true); assert.ok(isFlat(open));
  assert.deepEqual(open.pts, [[0, 0], [40, 0], [40, 30]]);
  assert.deepEqual(shapePolys(open), [], "no area");
  assert.deepEqual(shapeLines(open), [{ pts: [[0, 0], [40, 0], [40, 30]], closed: false }]);
  // Two points are enough for an open polyline.
  assert.equal(type(empty(), "PL", "0,0", "@5,0", "").sk.shapes[0].open, true);
  const closed = type(empty(), "PL", "0,0", "@40,0", "@0,30", "C").sk.shapes[0];
  assert.equal(closed.open, undefined); assert.ok(!isFlat(closed));
  assert.equal(shapePolys(closed).length, 1);
});

test("arc geometry: three points, the circle through them, sweep direction and accuracy", () => {
  const c = circleThrough([0, 0], [10, 10], [20, 0])!;
  nearPt(c.c, [10, 0], 1e-9, "centre"); near(c.r, 10, 1e-9, "radius");
  assert.equal(circleThrough([0, 0], [5, 0], [10, 0]), null, "points in a line");
  // Over the top from (0,0) to (20,0): clockwise, half a turn.
  const over = arcGeom([0, 0], [10, 10], [20, 0])!;
  near(over.sweep, -Math.PI, 1e-9, "clockwise half turn");
  // Under: anticlockwise.
  near(arcGeom([0, 0], [10, -10], [20, 0])!.sweep, Math.PI, 1e-9, "anticlockwise half turn");
  // Three quarters of a turn, through a point on the long way round.
  near(arcGeom([10, 0], [-10, 0], [0, -10])!.sweep, 1.5 * Math.PI, 1e-9, "three quarters");
  const pts = arcPoints([0, 0], [10, 10], [20, 0]);
  assert.deepEqual(pts[0], [0, 0]); assert.deepEqual(pts.at(-1), [20, 0]);
  for (const p of pts) near(dist(p, [10, 0]), 10, 1e-9, "on the arc");
  for (const p of pts) assert.ok(p[1] >= -1e-9, "stays on the side of the middle point");
  // Never more than 0.01 mm from the true arc between points.
  for (let i = 1; i < pts.length; i++) { const m: SkPt = [(pts[i - 1][0] + pts[i][0]) / 2, (pts[i - 1][1] + pts[i][1]) / 2]; assert.ok(10 - dist(m, [10, 0]) <= 0.01 + 1e-9); }
  // Centre, start, end: anticlockwise from the start to the end's direction.
  const q = arcFromCentre([0, 0], [10, 0], [0, 50])!;
  assert.deepEqual(q[0], [10, 0]); nearPt(q[1], [7.071, 7.071], 1e-3, "middle"); nearPt(q[2], [0, 10], 1e-9, "end on the radius");
  near(arcGeom(q[0], q[1], q[2])!.sweep, Math.PI / 2, 1e-3, "quarter turn anticlockwise");
  near(arcGeom(...arcFromCentre([0, 0], [10, 0], [0, -1])!)!.sweep, 1.5 * Math.PI, 1e-3, "the long way round when the end is clockwise of the start");
  assert.equal(arcFromCentre([0, 0], [10, 0], [30, 0]), null, "end in the start's direction");
});

test("ARC command: three points, or C for centre, start, end; mistakes leave the board unchanged", () => {
  let b = type(empty(), "A");
  assert.match(prompt(b), /start point.*C to start from the centre/);
  b = type(b, "0,0", "10,10");
  assert.match(prompt(b), /End point/);
  const made = type(b, "20,0").sk.shapes[0];
  assert.equal(made.kind, "arc"); assert.deepEqual(made.pts, [[0, 0], [10, 10], [20, 0]]);
  assert.ok(isFlat(made)); assert.equal(shapeProblem(made), null);
  for (const [bad, says] of [["5,5", /in a line/], ["0,0", /cannot be its start/], ["10,10", /same as the last/], ["C", /Finish this arc/], ["abc", /Unknown command/]] as [string, RegExp][]) {
    const s = textInput(type(empty(), "A", "0,0", "10,10"), bad, null, DEF, id);
    assert.match(errorOf(s) ?? "", says, bad);
  }
  const twoPts = type(empty(), "A", "0,0", "10,10");
  assert.equal(textInput(twoPts, "5,5", null, DEF, id).board, twoPts, "a refused point changes nothing");
  // Centre mode, typed: centre 0,0, start 10,0, end towards 0,25.
  let c = type(empty(), "A", "C");
  assert.match(prompt(c), /Arc centre/);
  c = type(c, "0,0", "10,0");
  assert.match(prompt(c), /anticlockwise/);
  const ca = type(c, "0,25").sk.shapes[0];
  assert.deepEqual(ca.pts[0], [10, 0]); assert.deepEqual(ca.pts[2], [0, 10]);
  assert.match(errorOf(textInput(c, "30,0", null, DEF, id))!, /different direction/);
  assert.match(errorOf(textInput(type(empty(), "A", "C", "0,0"), "0,0", null, DEF, id))!, /same as the last/);
});

test("lines, arcs and open polylines stay flat: no solid, no holes, holes inside a plate still work", () => {
  const b = type(empty(),
    "REC", "0,0", "@60,40",
    "L", "10,10", "@20,0", "",
    "A", "30,30", "35,35", "40,30",
    "PL", "45,10", "@5,0", "@0,5", "",
    "C", "50,30", "d3");
  const sk = b.sk;
  assert.deepEqual(sk.shapes.map((s) => [s.kind, isFlat(s)]), [["rect", false], ["line", true], ["arc", true], ["poly", true], ["circle", false]]);
  const res = resolveSketch(sk);
  for (const s of sk.shapes.slice(1, 4)) assert.equal(res.get(s.id)!.op, "add", `${s.kind} is never a hole`);
  assert.equal(res.get(sk.shapes[4].id)!.op, "cut", "the circle inside the plate is still a hole");
  const f = sketchFeatures(sk);
  assert.deepEqual(f.map((x) => x.id), [`sk-${sk.shapes[0].id}`, `sk-${sk.shapes[4].id}`]);
  const r = evaluatePart(k, applySketch({ id: "p", name: "P", params: [], features: [], mounts: [], material: "PLA", revision: 1 }, sk));
  assert.equal(r.genus, 1);
  const size = r.bbox.max.map((v, i) => v - r.bbox.min[i]);
  near(size[0], 60, 1e-4, "length"); near(size[1], 40, 1e-4, "width"); near(size[2], 3, 1e-4, "height");
  // An open polyline drawn round a rectangle is not a shape the rectangle is inside of.
  const ring = type(empty(), "PL", "-10,-10", "@80,0", "@0,60", "@-80,0", "", "REC", "0,0", "@10,10");
  assert.equal(resolveSketch(ring.sk).get(ring.sk.shapes[1].id)!.op, "add");
});

test("saving keeps lines, arcs and open polylines; broken ones are dropped", () => {
  const sk: Sketch = { grid: 5, shapes: [
    { id: "l", kind: "line", pts: [[0, 0], [5, 0]], h: 3, op: "add", v: 2 },
    { id: "a", kind: "arc", pts: [[0, 0], [5, 5], [10, 0]], h: 3, op: "add", v: 2 },
    { id: "p", kind: "poly", pts: [[0, 0], [5, 0], [5, 5]], open: true, h: 3, op: "add", v: 2 },
  ] };
  assert.deepEqual(cleanSketch(JSON.parse(JSON.stringify(sk))), sk);
  const bad = cleanSketch({ grid: 5, shapes: [
    { id: "a", kind: "arc", pts: [[0, 0], [5, 5]], h: 3, op: "add" },
    { id: "l", kind: "line", pts: [[0, 0]], h: 3, op: "add" },
    { id: "r", kind: "rect", pts: [[0, 0], [5, 5]], open: true, h: 3, op: "add" },
  ] })!;
  assert.deepEqual(bad.shapes.map((s) => [s.id, s.open]), [["r", undefined]], "only the rectangle survives, without an 'open' it cannot have");
  assert.match(shapeProblem({ id: "z", kind: "line", pts: [[1, 1], [1, 1]], h: 3, op: "add" })!, /no length/);
});
