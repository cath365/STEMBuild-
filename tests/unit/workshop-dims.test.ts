import { test } from "node:test";
import assert from "node:assert/strict";
import { dimGeom, driveDim, liveDims, pickDimTarget, pruneDims, type SkDim } from "../../src/lib/workshop/dims";
import { cleanSketch, type Sketch, type SkPt, type SkShape } from "../../src/lib/workshop/sketch";
import { dimPick, prompt, startTool, textInput, pointInput, type Board, type Defaults } from "../../src/lib/workshop/sketch-commands";
import { moveShapes } from "../../src/lib/workshop/transform";
import { planDxf, planEntities, planSvg } from "../../src/lib/workshop/plan-export";
import { footprintShapes } from "../../src/lib/workshop/footprints";
import { COMPONENT_DATA } from "../../src/lib/workshop/component-data";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
let n = 0;
const id = () => `d${++n}`;
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const rect = (sid: string, a: SkPt, b: SkPt): SkShape => ({ id: sid, kind: "rect", pts: [a, b], h: 3, op: "auto", v: 2 });
const circle = (sid: string, c: SkPt, r: number): SkShape => ({ id: sid, kind: "circle", pts: [c, [c[0] + r, c[1]]], h: 3, op: "auto", v: 2 });
// An L-shaped bracket: 40 wide along the bottom, 10 thick, 30 tall on the left.
const L: SkShape = { id: "L", kind: "poly", pts: [[0, 0], [40, 0], [40, 10], [10, 10], [10, 30], [0, 30]], h: 5, op: "auto", v: 2 };
const value = (sk: Sketch, d: SkDim) => dimGeom(sk, d)!.value;
const driven = (sk: Sketch, d: SkDim, v: number) => { const r = driveDim(sk, d, v); assert.ok("sketch" in r, "error" in r ? r.error : ""); return r.sketch; };

test("dimensions measure the geometry and follow it", () => {
  const sk: Sketch = { grid: 5, shapes: [rect("r", [0, 0], [60, 40]), circle("c", [30, 20], 1.7)] };
  const w: SkDim = { id: "w", shape: "r", kind: "aligned", edge: 0 }, h: SkDim = { id: "h", shape: "r", kind: "v", edge: 1 }, dia: SkDim = { id: "o", shape: "c", kind: "diameter" };
  assert.equal(value(sk, w), 60);
  assert.equal(value(sk, h), 40);
  near(value(sk, dia), 3.4, 1e-9, "diameter");
  assert.equal(dimGeom(sk, dia)!.text, "Ø3.4");
  // The dimension line stands off the edge: + is to the left of the edge as it runs (+x here, so +y); −8 is 8 mm below.
  const g = dimGeom(sk, { ...w, off: -8 })!;
  assert.ok(g.kind === "length" && g.p1[1] === -8 && g.p2[1] === -8, "8 mm below the bottom edge");
  // Moving the shape moves its dimension; the value stays.
  const moved = { ...sk, dims: [w], shapes: moveShapes(sk.shapes, ["r"], [5, 5]) };
  const gm = dimGeom(moved, { ...w, off: -8 })!;
  assert.ok(gm.kind === "length" && gm.p1[0] === 5 && gm.p1[1] === -3);
  // Erasing the shape drops its dimension.
  const gone: Sketch = { grid: 5, shapes: [sk.shapes[1]], dims: [w, dia] };
  assert.deepEqual(liveDims(gone).map((d) => d.id), ["o"]);
  assert.deepEqual(pruneDims(gone).dims?.map((d) => d.id), ["o"]);
});

test("driving: a new value changes the shape, stretching beyond the edge's end", () => {
  const sk: Sketch = { grid: 5, shapes: [L, rect("r", [0, 0], [60, 40]), circle("c", [30, 20], 1.7)] };
  // The bracket's bottom from 40 to 55 mm: the right-hand end moves, the upright leg stays.
  const s1 = driven(sk, { id: "a", shape: "L", kind: "aligned", edge: 0 }, 55);
  assert.deepEqual(s1.shapes[0].pts, [[0, 0], [55, 0], [55, 10], [10, 10], [10, 30], [0, 30]]);
  // Its leg's height (the left edge, measured top to bottom) from 30 to 45: the top moves up.
  const s2 = driven(sk, { id: "b", shape: "L", kind: "aligned", edge: 5 }, 45);
  assert.deepEqual(s2.shapes[0].pts, [[0, 0], [40, 0], [40, 10], [10, 10], [10, 45], [0, 45]]);
  // A rectangle's height; a circle's diameter (an M3 clearance hole to an M4 one) keeps its centre.
  assert.deepEqual(driven(sk, { id: "c", shape: "r", kind: "v", edge: 1 }, 50).shapes[1].pts, [[0, 0], [60, 50]]);
  const s3 = driven(sk, { id: "d", shape: "c", kind: "diameter" }, 4.5);
  assert.deepEqual(s3.shapes[2].pts, [[30, 20], [32.25, 20]]);
  // A line measured horizontally keeps its slope's height.
  const line: SkShape = { id: "l", kind: "line", pts: [[0, 0], [30, 40]], h: 3, op: "add", v: 2 };
  const s4 = driven({ grid: 5, shapes: [line] }, { id: "e", shape: "l", kind: "h", edge: 0 }, 60);
  assert.deepEqual(s4.shapes[0].pts, [[0, 0], [60, 40]]);
  // Refused: zero, a fold, and a placed part's real size.
  assert.ok("error" in driveDim(sk, { id: "f", shape: "r", kind: "aligned", edge: 0 }, 0));
  const uno = footprintShapes(COMPONENT_DATA["arduino-uno"], [0, 0], 0, "clear", 3, id, "g1");
  const hole = uno.find((s) => s.comp?.role === "hole")!;
  const r = driveDim({ grid: 5, shapes: uno }, { id: "g", shape: hole.id, kind: "diameter" }, 5);
  assert.ok("error" in r && /real component/.test(r.error));
});

test("DIM command: pick an edge, place the line, type a value to drive it", () => {
  const sk: Sketch = { grid: 5, shapes: [rect("r", [0, 0], [60, 40]), circle("c", [30, 20], 1.7)] };
  let b: Board = startTool({ sk, tool: "select", draft: null }, "dim").board;
  assert.match(prompt(b), /click an edge, a circle or an arc/);
  // A click 0.5 mm from the bottom edge picks it; a click in empty space picks nothing.
  assert.equal(pickDimTarget(sk, [100, 100], 2), null);
  const t = pickDimTarget(sk, [20, 0.5], 2)!;
  assert.deepEqual(t, { shape: "r", edge: 0, kind: "aligned" });
  b = dimPick(b, t).board;
  b = pointInput(b, [20, -10], DEF, id).board;          // the line 10 mm below
  const d = b.sk.dims![0];
  assert.equal(d.off, -10);
  assert.match(prompt(b), /^60 mm\. Type a new value/);
  b = textInput(b, "75", null, DEF, id).board;
  assert.deepEqual(b.sk.shapes[0].pts, [[0, 0], [75, 40]]);
  // The circle: picked on its rim, R for its radius, Enter for the usual place.
  const tc = pickDimTarget(b.sk, [30, 21.7], 0.5)!;
  assert.equal(tc.kind, "diameter");
  b = dimPick(b, tc).board;
  b = textInput(b, "R", null, DEF, id).board;
  b = textInput(b, "", null, DEF, id).board;
  assert.equal(dimGeom(b.sk, b.sk.dims![1])!.text, "R1.7");
  assert.match(textInput(dimPick(b, tc).board, "H", null, DEF, id).msg?.text ?? "", /circle: D/);
  // Enter keeps the value; Enter again ends.
  b = textInput(b, "", null, DEF, id).board;
  assert.equal(b.tool, "dim");
  assert.equal(textInput(b, "", null, DEF, id).board.tool, "select");
});

test("dimensions are saved with the sketch, checked when read", () => {
  const raw = { grid: 5, shapes: [rect("r", [0, 0], [60, 40])], dims: [
    { id: "ok", shape: "r", kind: "h", edge: 0, off: -8 },
    { id: "bad-kind", shape: "r", kind: "volume" },
    { id: "no-shape", shape: "zz", kind: "aligned", edge: 0 },
    { id: "x", shape: "r", kind: "aligned", edge: 2, off: "far" },
  ] };
  const sk = cleanSketch(JSON.parse(JSON.stringify(raw)))!;
  assert.deepEqual(sk.dims, [{ id: "ok", shape: "r", kind: "h", edge: 0, off: -8 }, { id: "x", shape: "r", kind: "aligned", edge: 2 }]);
  assert.equal(cleanSketch({ grid: 5, shapes: [] })!.dims, undefined);
});

test("export: dimensions in the SVG drawing; in the DXF only when asked, on the DIMS layer", () => {
  const sk: Sketch = { grid: 5, shapes: [rect("r", [0, 0], [60, 40]), circle("c", [30, 20], 2)],
    dims: [{ id: "w", shape: "r", kind: "aligned", edge: 0, off: -8 }, { id: "o", shape: "c", kind: "diameter", ang: 0 }] };
  assert.ok(!planEntities(sk).some((e) => e.layer === "DIMS"), "not in the cutting geometry by default");
  const dxf = planDxf(sk, { dims: true });
  assert.match(dxf, /\r\nTEXT\r\n {2}8\r\nDIMS\r\n/);
  assert.ok(dxf.includes("\r\n  1\r\n60\r\n"), "the width's text");
  assert.ok(dxf.includes("\r\n  1\r\n%%c4\r\n"), "Ø as the DXF code %%c");
  assert.ok(!planDxf(sk).includes("DIMS"));
  const svg = planSvg(sk);
  assert.match(svg, /<g id="DIMS"[^>]*>.*>60<\/text>/);
  assert.match(svg, />Ø4<\/text>/);
  // The drawing grows to hold the dimension line 8 mm below the plate.
  assert.match(svg, /height="5\d(\.\d+)?mm"/);
});
