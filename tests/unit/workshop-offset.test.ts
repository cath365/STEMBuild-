import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { COMPONENT_DATA } from "../../src/lib/workshop/component-data";
import { footprintShapes } from "../../src/lib/workshop/footprints";
import { offsetPath, offsetShape } from "../../src/lib/workshop/offset";
import { applySketch, arcGeom, dist, type Sketch, type SkPt, type SkShape } from "../../src/lib/workshop/sketch";
import { cancel, drawing, pickShape, pointInput, prompt, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";

let k: Kernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Kernel; });

let n = 0;
const newId = () => `o${++n}`;
const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
const S = (s: Omit<SkShape, "h" | "op" | "v">): SkShape => ({ h: 3, op: "auto", v: 2, ...s });
const ok = (r: ReturnType<typeof offsetShape>): SkShape => { assert.ok("shape" in r, "error" in r ? r.error : ""); return r.shape; };
const fails = (r: ReturnType<typeof offsetShape>, re: RegExp) => { assert.ok("error" in r, "should be refused"); assert.match(r.error, re); };
const part = (sk: Sketch): PartDef => applySketch({ id: "p", name: "Plate", params: [], features: [], mounts: [], material: "PLA", revision: 1 }, sk);
/** Distance from p to the infinite line through a and b. */
const lineDist = (p: SkPt, a: SkPt, b: SkPt) => Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / dist(a, b);

test("rectangle: out and in by exact amounts; too far in is refused", () => {
  const r = S({ id: "r", kind: "rect", pts: [[60, 40], [0, 0]] });
  assert.deepEqual(ok(offsetShape(r, 5, [-3, 20], newId)).pts, [[-5, -5], [65, 45]], "outwards, from either corner order");
  assert.deepEqual(ok(offsetShape(r, 2, [30, 20], newId)).pts, [[2, 2], [58, 38]], "inwards");
  fails(offsetShape(r, 20, [30, 20], newId), /Too far inwards/);
  fails(offsetShape(r, 2, [60, 20], newId), /on the rectangle/);
});

test("a part's outline offset outwards is a plate round it, and the part's holes go through it", () => {
  const fp = footprintShapes(COMPONENT_DATA["arduino-uno"], [10, 10], 0, "clear", 3, newId, "g1");
  const plate = ok(offsetShape(fp[0], 5, [0, 0], newId));
  assert.deepEqual(plate.pts, [[5, 5], [83.58, 68.34]]);
  assert.equal(plate.guide, undefined, "a real shape, not a guide");
  assert.equal(plate.comp, undefined);
  assert.equal(plate.op, "auto");
  const r = evaluatePart(k, part({ grid: 5, shapes: [...fp, plate] }));
  assert.equal(r.genus, 4, "the Uno's 4 holes through the plate");
  // A mounting hole offset outwards is an ordinary circle (e.g. a washer outline), not the part's hole.
  const ring = ok(offsetShape(fp.find((s) => s.comp?.role === "hole")!, 2, [0, 0], newId));
  assert.equal(ring.comp, undefined); assert.equal(ring.kind, "circle");
  assert.ok(Math.abs(dist(ring.pts[0], ring.pts[1]) - 3.7) < 1e-9, "radius 1.7 + 2");
});

test("circle and arc: same centre, radius out or in; through the centre is refused", () => {
  const c = S({ id: "c", kind: "circle", pts: [[5, 5], [8, 5]] });
  const out = ok(offsetShape(c, 2, [20, 5], newId)), inn = ok(offsetShape(c, 2, [5, 6], newId));
  assert.deepEqual(out.pts, [[5, 5], [10, 5]]); assert.deepEqual(inn.pts, [[5, 5], [6, 5]]);
  fails(offsetShape(c, 3, [5, 6], newId), /Too far inwards/);
  fails(offsetShape(c, 1, [8, 5], newId), /on the circle/);
  const a = S({ id: "a", kind: "arc", pts: [[0, 50], [10, 60], [20, 50]] });
  const big = ok(offsetShape(a, 2, [10, 70], newId));
  assert.deepEqual(big.pts, [[-2, 50], [10, 62], [22, 50]]);
  const g = arcGeom(big.pts[0], big.pts[1], big.pts[2])!;
  assert.deepEqual([g.c[0], g.c[1], g.r], [10, 50, 12]);
  assert.equal(big.op, "add", "an arc stays a flat line");
  fails(offsetShape(a, 10, [10, 55], newId), /Too far inwards/);
});

test("line: parallel, on the side clicked", () => {
  const l = S({ id: "l", kind: "line", pts: [[0, 0], [10, 0]] });
  assert.deepEqual(ok(offsetShape(l, 2, [5, 3], newId)).pts, [[0, 2], [10, 2]]);
  assert.deepEqual(ok(offsetShape(l, 2, [5, -3], newId)).pts, [[0, -2], [10, -2]]);
  fails(offsetShape(l, 2, [5, 0], newId), /on the line/);
});

test("closed outline: true corners out and in (also inside corners); either drawing direction", () => {
  const L: SkPt[] = [[0, 0], [20, 0], [20, 10], [10, 10], [10, 20], [0, 20]];
  for (const pts of [L, [...L].reverse()]) {
    const s = S({ id: "L", kind: "poly", pts });
    const out = ok(offsetShape(s, 1, [-5, -5], newId)).pts, inn = ok(offsetShape(s, 1, [2, 2], newId)).pts;
    const want = (o: SkPt[]) => (pts === L ? o : [...o].reverse());
    assert.deepEqual(out, want([[-1, -1], [21, -1], [21, 11], [11, 11], [11, 21], [-1, 21]]));
    assert.deepEqual(inn, want([[1, 1], [19, 1], [19, 9], [9, 9], [9, 19], [1, 19]]));
    // 5 mm in eats the 10 mm arm: refused, nothing drawn wrong.
    fails(offsetShape(s, 5, [2, 2], newId), /Too far inwards/);
  }
});

test("sharp corners are exact (no mitre limit): every edge exactly d from the original", () => {
  const tri: SkPt[] = [[0, 0], [10, 0], [0, 1]];   // a very sharp corner at (10, 0)
  const out = offsetPath(tri, -0.5, true)!;            // anticlockwise: right = outwards
  assert.ok(out, "made");
  for (let i = 0; i < 3; i++) {
    const a = tri[i], b = tri[(i + 1) % 3], p = out[i], q = out[(i + 1) % 3];
    assert.ok(Math.abs(lineDist(p, a, b) - 0.5) < 1e-3 && Math.abs(lineDist(q, a, b) - 0.5) < 1e-3, `edge ${i} is 0.5 away`);
  }
  assert.ok(out[1][0] > 15, `the sharp corner goes out as far as it must (${out[1][0]})`);
});

test("open polyline: each segment moved to the clicked side, corners exact, ends square, stays open", () => {
  const s = S({ id: "o", kind: "poly", pts: [[0, 0], [10, 0], [10, 10]], open: true });
  const r = ok(offsetShape(s, 1, [5, -3], newId));
  assert.deepEqual(r.pts, [[0, -1], [11, -1], [11, 10]]);
  assert.equal(r.open, true); assert.equal(r.op, "add");
  const inner = ok(offsetShape(s, 1, [5, 3], newId));
  assert.deepEqual(inner.pts, [[0, 1], [9, 1], [9, 10]]);
});

test("walls cannot be offset; heights are kept", () => {
  fails(offsetShape(S({ id: "w", kind: "wall", pts: [[0, 0], [10, 0]], thick: 4 }), 1, [5, 5], newId), /Walls cannot be offset/);
  const c = ok(offsetShape({ id: "c", kind: "circle", pts: [[0, 0], [5, 0]], h: 12, z: 4, op: "cut", v: 2 }, 1, [9, 0], newId));
  assert.deepEqual([c.h, c.z, c.op], [12, 4, "cut"]);
});

test("typed: O, 5, pick, side: one copy per step; keeps going; Enter keeps the last distance; mistakes change nothing", () => {
  const rect = S({ id: "r", kind: "rect", pts: [[0, 0], [60, 40]] });
  let b: Board = { sk: { grid: 5, shapes: [rect] }, tool: "select", draft: null };
  const go = (s: Step) => { b = s.board; return s; };
  go(textInput(b, "O", null, DEF, newId));
  assert.equal(b.tool, "offset"); assert.match(prompt(b), /Offset distance/);
  const before = b;
  for (const bad of ["abc", "-2", "0"]) { const s = textInput(b, bad, null, DEF, newId); assert.equal(s.msg?.kind, "error", bad); assert.equal(s.board, before, `${bad} changes nothing`); }
  assert.equal(pickShape(b, "r").msg?.kind, "error", "a click before the distance is explained");
  go(textInput(b, "5", null, DEF, newId));
  assert.equal(b.draft?.dist, 5); assert.match(prompt(b), /Click the shape/);
  assert.match(pickShape(b, undefined).msg!.text, /Nothing there/);
  go(pickShape(b, "r"));
  assert.match(prompt(b), /Side to offset to/);
  const made = go(pointInput(b, [-1, -1], DEF, newId));
  assert.equal(b.sk.shapes.length, 2);
  assert.deepEqual(b.sk.shapes[1].pts, [[-5, -5], [65, 45]]);
  assert.equal(made.made, b.sk.shapes[1].id);
  assert.equal(b.offsetD, 5);
  // Still offsetting with 5: pick the new one and type the side.
  assert.equal(b.tool, "offset"); assert.equal(b.draft?.target, undefined); assert.equal(b.draft?.dist, 5);
  assert.equal(drawing(b.draft), false, "undo / redo work between copies");
  go(pickShape(b, b.sk.shapes[1].id));
  go(textInput(b, "-20,-20", null, DEF, newId));
  assert.deepEqual(b.sk.shapes[2].pts, [[-10, -10], [70, 50]]);
  // Esc ends; Enter repeats O; Enter on its own then keeps 5.
  go(cancel(b));
  assert.equal(b.tool, "select");
  go(textInput(b, "", null, DEF, newId));
  assert.equal(b.tool, "offset");
  assert.match(prompt(b), /Enter on its own keeps 5/);
  go(textInput(b, "", null, DEF, newId));
  assert.equal(b.draft?.dist, 5);
  // Another command ends offsetting.
  go(textInput(b, "C", null, DEF, newId));
  assert.equal(b.tool, "circle");
});
