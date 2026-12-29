import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { filletAll, filletCorner, filletLines } from "../../src/lib/workshop/fillet";
import { offsetShape } from "../../src/lib/workshop/offset";
import { applySketch, arcGeom, circlePoly, cleanSketch, corners, dist, forPrinting, polyArea, roundedPath, shapeProblem, type Sketch, type SkPt, type SkShape } from "../../src/lib/workshop/sketch";
import { cancel, filletPick, prompt, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { snapPoints } from "../../src/lib/workshop/snaps";

let k: Kernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Kernel; });

let n = 0;
const newId = () => `f${++n}`;
const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const nearPt = (a: SkPt, b: SkPt, what: string, tol = 1e-9) => { near(a[0], b[0], tol, `${what} x`); near(a[1], b[1], tol, `${what} y`); };
const part = (sk: Sketch): PartDef => applySketch({ id: "p", name: "Plate", params: [], features: [], mounts: [], material: "PLA", revision: 1 }, sk);
const rect = (id: string, a: SkPt, b: SkPt, h = 3): SkShape => ({ id, kind: "rect", pts: [a, b], h, op: "auto", v: 2 });
const shapeOf = (r: ReturnType<typeof filletAll>) => { assert.ok("shape" in r, "error" in r ? r.error : ""); return r.shape; };
/** Area of a w × h rectangle with all corners rounded to r. */
const roundedArea = (w: number, h: number, r: number) => w * h - (4 - Math.PI) * r * r;
const holeArea = (d: number) => Math.abs(polyArea(circlePoly([0, 0], d / 2, true)));

test("corners: exact tangent points, centres and turns; a radius too big for its edges is refused", () => {
  const sq: SkPt[] = [[0, 0], [20, 0], [20, 20], [0, 20]];
  const cs = corners(sq, [5, 5, 5, 5], true)!;
  assert.equal(cs.length, 4);
  nearPt(cs[0].c, [5, 5], "centre"); nearPt(cs[0].t1, [0, 5], "leaves the edge before"); nearPt(cs[0].t2, [5, 0], "joins the edge after");
  near(Math.abs(cs[0].sweep), Math.PI / 2, 1e-12, "a quarter turn");
  assert.equal(corners(sq, [10, 10, 0, 0], true)!.length, 2, "two radii of 10 just fill a 20 mm edge");
  assert.equal(corners(sq, [11, 10, 0, 0], true), null, "11 + 10 > 20");
  assert.equal(corners(sq, [21, 0, 0, 0], true), null);
  // Open paths: no radius at the ends.
  assert.equal(corners([[0, 0], [10, 0], [10, 10]], [3, 3, 3], false)!.length, 1);
  assert.match(shapeProblem({ id: "p", kind: "poly", pts: sq, radii: [15, 15, 0, 0], h: 3, op: "auto", v: 2 })!, /rounded corner is too big/);
});

test("a solid's rounded corners are never bigger than drawn, a hole's never smaller; within 0.005 mm", () => {
  const sq: SkPt[] = [[0, 0], [60, 0], [60, 40], [0, 40]], r = [5, 5, 5, 5];
  const exact = roundedArea(60, 40, 5);
  const solid = Math.abs(polyArea(roundedPath(sq, r, true, false))), hole = Math.abs(polyArea(roundedPath(sq, r, true, true)));
  assert.ok(solid <= exact + 1e-9 && exact - solid < 0.005 * 4 * (Math.PI * 5 / 2), `solid ${solid} vs ${exact}`);
  assert.ok(hole >= exact - 1e-9 && hole - exact < 0.005 * 4 * (Math.PI * 5 / 2), `hole ${hole} vs ${exact}`);
  // Every point of the solid outline is within 0.005 of the true arc, never outside it.
  const cs = corners(sq, r, true)!;
  for (const p of roundedPath(sq, r, true, false)) for (const c of cs) {
    const d = dist(p, c.c);
    if (p[0] < 5 - 1e-9 && p[1] < 5 - 1e-9 && c.at === 0) assert.ok(d <= 5 + 1e-9 && d >= 5 - 0.005, `corner point ${p}: ${d}`);
  }
});

test("FILLET P on the brief's plate: 60 × 40 with rounded corners and four Ø3 holes builds exactly", () => {
  const plate = shapeOf(filletAll(rect("plate", [0, 0], [60, 40]), 5));
  assert.equal(plate.kind, "poly"); assert.deepEqual(plate.radii, [5, 5, 5, 5]);
  const hole = (id: string, x: number, y: number): SkShape => ({ id, kind: "circle", pts: [[x, y], [x + 1.5, y]], h: 3, op: "auto", v: 2 });
  const sk: Sketch = { grid: 5, shapes: [plate, hole("h1", 5, 5), hole("h2", 55, 5), hole("h3", 55, 35), hole("h4", 5, 35)] };
  const r = evaluatePart(k, part(sk));
  assert.equal(r.genus, 4);
  const want = (roundedArea(60, 40, 5) - 4 * holeArea(3)) * 3;
  assert.ok(r.volume <= want + 1e-6 && want - r.volume < 1, `volume ${r.volume} vs ${want}`);
  const size = r.bbox.max.map((v, i) => v - r.bbox.min[i]);
  near(size[0], 60, 1e-4, "length"); near(size[1], 40, 1e-4, "width");
});

test("one corner of a rectangle; radius 0 makes it sharp again; too big is refused", () => {
  const r = rect("r", [0, 0], [60, 40]);
  const one = shapeOf(filletCorner(r, 2, 8));
  assert.deepEqual(one.pts, [[0, 0], [60, 0], [60, 40], [0, 40]]);
  assert.deepEqual(one.radii, [0, 0, 8, 0]);
  const sharp = shapeOf(filletCorner(one, 2, 0));
  assert.equal(sharp.radii, undefined, "all sharp: no radii kept");
  const bad = filletCorner(r, 0, 45);
  assert.ok("error" in bad && /too big for this corner/.test(bad.error));
  // Open polyline: inner corners only.
  const open: SkShape = { id: "o", kind: "poly", pts: [[0, 0], [10, 0], [10, 10]], open: true, h: 3, op: "add", v: 2 };
  assert.deepEqual(shapeOf(filletCorner(open, 0, 2)).radii, [0, 2, 0]);
  assert.ok("error" in filletCorner({ id: "c", kind: "circle", pts: [[0, 0], [1, 0]], h: 3, op: "auto", v: 2 }, 0, 1));
});

test("two lines: trimmed to the arc, the arc exact; radius 0 extends them to a sharp corner", () => {
  const l1: SkShape = { id: "a", kind: "line", pts: [[0, 0], [20, 0]], h: 3, op: "add", v: 2 };
  const l2: SkShape = { id: "b", kind: "line", pts: [[0, 0], [0, 20]], h: 3, op: "add", v: 2 };
  const res = filletLines(l1, [15, 0], l2, [0, 15], 5, newId);
  assert.ok(!("error" in res));
  assert.deepEqual(res.lines.map((l) => l.pts), [[[5, 0], [20, 0]], [[0, 5], [0, 20]]]);
  const g = arcGeom(res.arc!.pts[0], res.arc!.pts[1], res.arc!.pts[2])!;
  nearPt(g.c, [5, 5], "arc centre", 1e-3); near(g.r, 5, 1e-3, "arc radius");
  assert.deepEqual([res.arc!.pts[0], res.arc!.pts[2]], [[5, 0], [0, 5]]);
  // Apart, then joined sharp (both extended to meet).
  const g1: SkShape = { ...l1, pts: [[2, 0], [10, 0]] }, g2: SkShape = { ...l2, pts: [[0, 2], [0, 10]] };
  const sharp = filletLines(g1, [8, 0], g2, [0, 8], 0, newId);
  assert.ok(!("error" in sharp)); assert.equal(sharp.arc, undefined);
  assert.deepEqual(sharp.lines.map((l) => l.pts), [[[0, 0], [10, 0]], [[0, 0], [0, 10]]]);
  // Crossing lines: the clicked parts are kept.
  const x1: SkShape = { ...l1, pts: [[-10, 0], [10, 0]] }, x2: SkShape = { ...l2, pts: [[0, -10], [0, 10]] };
  const cut = filletLines(x1, [-5, 0], x2, [0, 5], 2, newId);
  assert.ok(!("error" in cut));
  assert.deepEqual(cut.lines.map((l) => l.pts), [[[-10, 0], [-2, 0]], [[0, 2], [0, 10]]]);
  // Parallel lines: a half circle joins them (the radius typed does not matter); with radius 0 they never meet.
  const par = filletLines(l1, [10, 0], { ...l2, pts: [[0, 5], [20, 5]] }, [10, 5], 1, newId);
  assert.ok(!("error" in par) && par.semi === 5);
  const par0 = filletLines(l1, [10, 0], { ...l2, pts: [[0, 5], [20, 5]] }, [10, 5], 0, newId);
  assert.ok("error" in par0 && /parallel/.test(par0.error));
  const same = filletLines(l1, [10, 0], l1, [5, 0], 1, newId);
  assert.ok("error" in same && /different line/.test(same.error));
  const big = filletLines(l1, [15, 0], l2, [0, 15], 30, newId);
  assert.ok("error" in big && /too big for these lines/.test(big.error));
});

test("offset of a rounded shape: same centres, radius plus the distance outside, minus inside (down to sharp)", () => {
  const plate = shapeOf(filletAll(rect("p", [0, 0], [60, 40]), 5));
  const out = offsetShape(plate, 2, [-10, -10], newId), inn = offsetShape(plate, 2, [30, 20], newId), deep = offsetShape(plate, 6, [30, 20], newId);
  assert.ok("shape" in out && "shape" in inn && "shape" in deep);
  assert.deepEqual(out.shape.radii, [7, 7, 7, 7]); assert.deepEqual(out.shape.pts, [[-2, -2], [62, -2], [62, 42], [-2, 42]]);
  assert.deepEqual(inn.shape.radii, [3, 3, 3, 3]);
  assert.equal(deep.shape.radii, undefined, "6 mm in: sharp corners");
  nearPt(corners(out.shape.pts, out.shape.radii, true)![0].c, [5, 5], "same centre");
});

test("snaps on rounded corners: ends at the tangent points, centres at the arcs' centres, not the sharp corner", () => {
  const plate = shapeOf(filletAll(rect("p", [0, 0], [60, 40]), 5));
  const sp = snapPoints({ grid: 5, shapes: [plate] });
  for (const c of [[5, 5], [55, 5], [55, 35], [5, 35]] as SkPt[]) assert.ok(sp.cen.some((q) => dist(q, c) < 1e-9), `centre ${c}`);
  for (const e of [[5, 0], [55, 0], [0, 5], [60, 35]] as SkPt[]) assert.ok(sp.end.some((q) => dist(q, e) < 1e-9), `end ${e}`);
  assert.ok(!sp.end.some((q) => dist(q, [0, 0]) < 1e-9), "no endpoint at the sharp corner that is not there");
  assert.ok(sp.mid.some((q) => dist(q, [30, 0]) < 1e-9), "middle of the straight bottom edge");
});

test("saved and opened again: radii kept; broken radii dropped", () => {
  const plate = shapeOf(filletCorner(rect("p", [0, 0], [60, 40]), 1, 4));
  const back = cleanSketch(JSON.parse(JSON.stringify({ grid: 5, shapes: [plate] })))!;
  assert.deepEqual(back.shapes[0].radii, [0, 4, 0, 0]);
  for (const bad of [[1, 2], [1, -1, 0, 0], [1, "x", 0, 0], [0, 0, 0, 0]]) assert.equal(cleanSketch({ grid: 5, shapes: [{ ...plate, radii: bad }] })!.shapes[0].radii, undefined, JSON.stringify(bad));
});

test("a rounded hole is widened for printing like any drawn hole", () => {
  const plate = rect("p", [0, 0], [60, 40]);
  const win = shapeOf(filletAll(rect("w", [20, 10], [40, 30]), 4));
  const p = part({ grid: 5, shapes: [plate, win] });
  const exact = evaluatePart(k, p), printed = evaluatePart(k, forPrinting(p, 0.2));
  const perim = 2 * (20 + 20) - 8 * 4 + 2 * Math.PI * 4;
  near(exact.volume - printed.volume, perim * 0.1 * 3, 0.5, "0.1 mm more all round the window");
});

test("typed: F, 5, a corner; P and a shape; two lines; errors change nothing; Enter keeps the radius", () => {
  const l1: SkShape = { id: "a", kind: "line", pts: [[100, 0], [120, 0]], h: 3, op: "add", v: 2 };
  const l2: SkShape = { id: "b", kind: "line", pts: [[100, 0], [100, 20]], h: 3, op: "add", v: 2 };
  let b: Board = { sk: { grid: 5, shapes: [rect("r", [0, 0], [60, 40]), l1, l2] }, tool: "select", draft: null };
  const go = (s: Step) => { b = s.board; return s; };
  go(textInput(b, "F", null, DEF, newId));
  assert.equal(b.tool, "fillet"); assert.match(prompt(b), /Fillet radius/);
  const before = b;
  for (const bad of ["-1", "abc", "P"]) { const s = textInput(b, bad, null, DEF, newId); assert.equal(s.msg?.kind, "error", bad); assert.equal(s.board, before, `${bad} changes nothing`); }
  assert.equal(filletPick(b, { id: "r", vertex: 0, at: [0, 0] }, newId).msg?.kind, "error", "a click before the radius is explained");
  go(textInput(b, "5", null, DEF, newId));
  assert.match(prompt(b), /Radius 5 mm: click a corner/);
  const sk0 = b.sk;
  go(filletPick(b, { id: "r", vertex: 0, at: [0, 0] }, newId));
  assert.notEqual(b.sk, sk0);
  assert.deepEqual(b.sk.shapes[0].radii, [5, 0, 0, 0]);
  assert.equal(b.filletR, 5); assert.equal(b.tool, "fillet");
  const big = b;
  go(textInput(b, "45", null, DEF, newId));
  const refused = filletPick(b, { id: "r", vertex: 1, at: [60, 0] }, newId);
  assert.match(refused.msg!.text, /too big for this corner/); assert.equal(refused.board, b, "refused: nothing changes");
  b = big;
  go(textInput(b, "P", null, DEF, newId));
  assert.match(prompt(b), /every corner/);
  go(filletPick(b, { id: "r", at: [30, 20] }, newId));
  assert.deepEqual(b.sk.shapes[0].radii, [5, 5, 5, 5]);
  // Two lines (a new F so P is off).
  go(cancel(b)); go(textInput(b, "", null, DEF, newId)); go(textInput(b, "", null, DEF, newId));
  assert.equal(b.draft?.radius, 5, "Enter on its own keeps 5");
  go(textInput(b, "2", null, DEF, newId));
  go(filletPick(b, { id: "a", at: [115, 0] }, newId));
  assert.match(prompt(b), /Second line/);
  const shapes = b.sk.shapes.length;
  const joined = go(filletPick(b, { id: "b", at: [100, 15] }, newId));
  assert.equal(b.sk.shapes.length, shapes + 1, "one arc added");
  assert.deepEqual(b.sk.shapes.find((s) => s.id === "a")!.pts, [[102, 0], [120, 0]]);
  assert.equal(joined.made, b.sk.shapes.at(-1)!.id);
  // A click on nothing, or on a circle, explains and changes nothing.
  const still = b;
  assert.match(filletPick(b, { at: [500, 500] }, newId).msg!.text, /Nothing there/);
  assert.equal(filletPick(b, { at: [500, 500] }, newId).board, still);
});
