import { test } from "node:test";
import assert from "node:assert/strict";
import { addDxf, dxfPlan, layerNameFor, parseDxf, type DxfOptions, type DxfPlan } from "../../src/lib/workshop/dxf-import";
import { planDxf } from "../../src/lib/workshop/plan-export";
import { arcGeom, cleanSketch, dist, pathArea, resolveSketch, shapePolys, shapeProblem, sketchFeatures, type Sketch, type SkShape } from "../../src/lib/workshop/sketch";

let n = 0;
const id = () => `n${++n}`;
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const ent = (...p: (string | number)[]) => { let s = ""; for (let i = 0; i < p.length; i += 2) s += `${p[i]}\n${p[i + 1]}\n`; return s; };
/** A DXF of these entities. `unit`: $INSUNITS. */
const dxf = (entities: string, o: { unit?: number; blocks?: string; tables?: string } = {}) =>
  (o.unit === undefined ? "" : ent(0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1015", 9, "$INSUNITS", 70, o.unit, 9, "$MEASUREMENT", 70, 1, 0, "ENDSEC"))
  + (o.tables ? ent(0, "SECTION", 2, "TABLES") + o.tables + ent(0, "ENDSEC") : "")
  + (o.blocks ? ent(0, "SECTION", 2, "BLOCKS") + o.blocks + ent(0, "ENDSEC") : "")
  + ent(0, "SECTION", 2, "ENTITIES") + entities + ent(0, "ENDSEC", 0, "EOF");
const line = (x1: number, y1: number, x2: number, y2: number, layer = "0") => ent(0, "LINE", 8, layer, 10, x1, 20, y1, 11, x2, 21, y2);
function plan(text: string, opts?: DxfOptions): DxfPlan {
  const d = parseDxf(text);
  assert.ok(!("error" in d), "error" in d ? d.error : "");
  const p = dxfPlan(d, opts);
  assert.ok(!("error" in p), "error" in p ? p.error : "");
  for (const s of p.shapes) assert.equal(shapeProblem(s), null);
  return p;
}
const why = (text: string, opts?: DxfOptions) => { const d = parseDxf(text); if ("error" in d) return d.error; const p = dxfPlan(d, opts); return "error" in p ? p.error : null; };
const EMPTY: Sketch = { shapes: [], grid: 5 };
const put = (p: DxfPlan, sk = EMPTY, h = 4) => { const r = addDxf(sk, p, h, id); assert.ok("sketch" in r, "error" in r ? r.error : ""); return r; };
const only = (p: DxfPlan): SkShape => { assert.equal(p.shapes.length, 1); return p.shapes[0]; };
const radius = (s: SkShape) => dist(s.pts[0], s.pts[1]);

test("loose lines and arcs become one outline that rises, with its hole (a slot with two round ends)", () => {
  const p = plan(dxf(
    line(0, 0, 30, 0) + ent(0, "ARC", 8, 0, 10, 30, 20, 5, 40, 5, 50, 270, 51, 90) + line(30, 10, 0, 10) + ent(0, "ARC", 8, 0, 10, 0, 20, 5, 40, 5, 50, 90, 51, 270)
    + ent(0, "CIRCLE", 8, 0, 10, 15, 20, 5, 40, 1.6), { unit: 4 }));
  assert.equal(p.shapes.length, 2); assert.equal(p.closed, 2); assert.equal(p.open, 0); assert.equal(p.assumed, false); assert.deepEqual(p.notes, []);
  assert.deepEqual(p.size.map((v) => Math.round(v * 1e6) / 1e6), [40, 10]);
  const slot = p.shapes.find((s) => s.kind === "poly")!;
  near(Math.abs(pathArea(slot.pts, slot.bulges)), 300 + Math.PI * 25, 1e-6, "slot area");
  const { sketch } = put(p), solid = resolveSketch(sketch);
  assert.ok(solid); assert.ok(sketchFeatures(sketch).length > 0);
  assert.equal(sketch.shapes[0].h, 4);
  // Saved and opened again: the same drawing.
  assert.deepEqual(cleanSketch(JSON.parse(JSON.stringify(sketch)))!.shapes, sketch.shapes);
});

test("units: inches are 25.4 mm; no units are taken as mm and said so, and can be changed", () => {
  const c = ent(0, "CIRCLE", 8, 0, 10, 1, 20, 2, 40, 0.5);
  const inch = only(plan(dxf(c, { unit: 1 })));
  assert.deepEqual(inch.pts[0], [25.4, 50.8]); near(radius(inch), 12.7, 1e-9, "half an inch");
  for (const text of [dxf(c), dxf(c, { unit: 0 })]) { const p = plan(text); assert.equal(p.assumed, true); assert.equal(p.unit, "mm"); near(radius(only(p)), 0.5, 1e-9, "as mm"); }
  near(radius(only(plan(dxf(c), { unit: "cm" }))), 5, 1e-9, "as cm");
  assert.match(why(dxf(line(0, 0, 900, 0)), { unit: "m" })!, /too big/);
});

test("polylines: LWPOLYLINE and POLYLINE, open and closed, with exact arcs, and a level box is a rectangle", () => {
  const box = ent(0, "LWPOLYLINE", 8, 0, 90, 4, 70, 1, 10, 0, 20, 0, 10, 60, 20, 0, 10, 60, 20, 40, 10, 0, 20, 40);
  const r = only(plan(dxf(box)));
  assert.equal(r.kind, "rect"); assert.deepEqual(r.pts, [[0, 0], [60, 40]]);
  // A 20 × 10 box whose right side is a half circle: bulge 1 on the edge from (20,0) to (20,10).
  const verts = [[0, 0, 0], [20, 0, 1], [20, 10, 0], [0, 10, 0]], area = 200 + (Math.PI * 25) / 2;
  const lw = ent(0, "LWPOLYLINE", 8, 0, 90, 4, 70, 1) + verts.map(([x, y, b]) => ent(10, x, 20, y, 42, b)).join("");
  const old = ent(0, "POLYLINE", 8, 0, 66, 1, 10, 0, 20, 0, 70, 1) + verts.map(([x, y, b]) => ent(0, "VERTEX", 8, 0, 10, x, 20, y, 42, b)).join("") + ent(0, "SEQEND");
  for (const e of [lw, old]) { const p = plan(dxf(e)), s = only(p); near(pathArea(s.pts, s.bulges), area, 1e-9, "area"); near(p.size[0], 25, 1e-9, "width counts the arc"); assert.equal(s.op, "auto"); }
  const open = only(plan(dxf(ent(0, "LWPOLYLINE", 8, 0, 90, 3, 70, 0, 10, 0, 20, 0, 10, 10, 20, 0, 10, 10, 20, 10))));
  assert.equal(open.open, true); assert.equal(open.op, "add");
  // Closed with two half circles: a circle.
  const ring = only(plan(dxf(ent(0, "LWPOLYLINE", 8, 0, 90, 2, 70, 1, 10, 0, 20, 0, 42, 1, 10, 10, 20, 0, 42, 1))));
  assert.equal(ring.kind, "circle"); near(radius(ring), 5, 1e-9, "ring radius"); near(ring.pts[0][0], 5, 1e-9, "ring centre");
});

test("arcs: across 0 degrees, nearly full, and drawn facing down (mirrored)", () => {
  const a = only(plan(dxf(ent(0, "ARC", 8, 0, 10, 0, 20, 0, 40, 10, 50, 350, 51, 10))));
  near(Math.abs(arcGeom(a.pts[0], a.pts[1], a.pts[2])!.sweep), (20 * Math.PI) / 180, 1e-9, "20 degrees, not 340"); near(a.pts[1][0], 10, 1e-9, "middle at 0 degrees");
  const b = only(plan(dxf(ent(0, "ARC", 8, 0, 10, 0, 20, 0, 40, 10, 50, 5, 51, 355))));
  near(Math.abs(arcGeom(b.pts[0], b.pts[1], b.pts[2])!.sweep), (350 * Math.PI) / 180, 1e-9, "350 degrees");
  // Facing down, x runs the other way: centre 10 is at -10, and 0..90 degrees is its upper left quarter.
  const c = only(plan(dxf(ent(0, "ARC", 8, 0, 10, 10, 20, 0, 40, 5, 50, 0, 51, 90, 210, 0, 220, 0, 230, -1))));
  near(c.pts[0][0], -15, 1e-9, "start x"); near(c.pts[0][1], 0, 1e-9, "start y"); near(c.pts[2][0], -10, 1e-9, "end x"); near(c.pts[2][1], 5, 1e-9, "end y");
  near(dist(c.pts[1], [-10, 0]), 5, 1e-9, "middle is on the arc"); assert.ok(c.pts[1][0] < -10 && c.pts[1][1] > 0);
});

test("blocks: moved, turned, scaled, mirrored, in rows, one inside another", () => {
  const block = (name: string, body: string, bx = 0, by = 0) => ent(0, "BLOCK", 8, 0, 2, name, 70, 0, 10, bx, 20, by) + body + ent(0, "ENDBLK", 8, 0);
  const hole = block("HOLE", ent(0, "CIRCLE", 8, 0, 10, 1, 20, 0, 40, 2), 1, 0);
  const pair = block("PAIR", ent(0, "INSERT", 8, 0, 2, "HOLE", 10, 0, 20, 0) + ent(0, "INSERT", 8, 0, 2, "hole", 10, 10, 20, 0));
  const p = plan(dxf(ent(0, "INSERT", 8, "DRILL", 2, "PAIR", 10, 100, 20, 50, 41, 2, 42, 2, 50, 90), { blocks: hole + pair }));
  assert.deepEqual(p.shapes.map((s) => s.pts[0].map(Math.round)), [[100, 50], [100, 70]]);
  for (const s of p.shapes) { near(radius(s), 4, 1e-9, "scaled radius"); assert.equal(s.layer, "DRILL"); }   // layer 0 in a block takes the block's layer
  const grid = plan(dxf(ent(0, "INSERT", 8, 0, 2, "HOLE", 10, 0, 20, 0, 70, 3, 71, 2, 44, 10, 45, 20), { blocks: hole }));
  assert.equal(grid.shapes.length, 6); assert.deepEqual(grid.size, [24, 24]);
  // Mirrored: a quarter arc swaps sides, and stays exact.
  const arc = block("ARC", ent(0, "ARC", 8, 0, 10, 0, 20, 0, 40, 5, 50, 0, 51, 90));
  const m = only(plan(dxf(ent(0, "INSERT", 8, 0, 2, "ARC", 10, 0, 20, 0, 41, -1, 42, 1), { blocks: arc })));
  assert.equal(m.kind, "arc"); near(m.pts[1][0], -5 * Math.SQRT1_2, 1e-9, "x"); near(m.pts[1][1], 5 * Math.SQRT1_2, 1e-9, "y");
  // Stretched one way: a circle becomes an ellipse, close to the true one.
  const e = plan(dxf(ent(0, "INSERT", 8, 0, 2, "HOLE", 10, 0, 20, 0, 41, 3, 42, 1), { blocks: hole })), s = only(e);
  for (const q of s.pts) near((q[0] / 6) ** 2 + (q[1] / 2) ** 2, 1, 1e-6, "on the ellipse");
  assert.match(e.notes.join(" "), /1 curve /);
  // A block that holds itself must not hang.
  assert.match(why(dxf(ent(0, "INSERT", 8, 0, 2, "ME", 10, 0, 20, 0), { blocks: block("ME", ent(0, "INSERT", 8, 0, 2, "ME", 10, 1, 20, 0)) }))!, /Nothing in this file/);
});

test("ellipses and splines stay within the tolerance", () => {
  const e = only(plan(dxf(ent(0, "ELLIPSE", 8, 0, 10, 0, 20, 0, 11, 20, 21, 0, 40, 0.5, 41, 0, 42, 2 * Math.PI))));
  near(Math.abs(shapePolys(e)[0].reduce((t, a, i, l) => { const b = l[(i + 1) % l.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2, Math.PI * 200, 0.005 * 100, "ellipse area (perimeter about 97 mm, within 0.005)");
  // A quadratic spline over one span is a parabola: control points (0,0) (10,10) (20,0) give y = x (20 - x) / 20.
  const sp = only(plan(dxf(ent(0, "SPLINE", 8, 0, 70, 8, 71, 2, 72, 6, 73, 3, 40, 0, 40, 0, 40, 0, 40, 1, 40, 1, 40, 1, 10, 0, 20, 0, 10, 10, 20, 10, 10, 20, 20, 0))));
  assert.equal(sp.open, true);
  for (const [x, y] of sp.pts) near(y, (x * (20 - x)) / 20, 1e-6, "on the parabola");
  for (let i = 1; i < sp.pts.length; i++) { const x = (sp.pts[i - 1][0] + sp.pts[i][0]) / 2, y = (sp.pts[i - 1][1] + sp.pts[i][1]) / 2; near(y, (x * (20 - x)) / 20, 0.006, "edge middle"); }
  // A rational spline (weights) is an exact quarter circle.
  const q = only(plan(dxf(ent(0, "SPLINE", 8, 0, 70, 4, 71, 2, 72, 6, 73, 3, 40, 0, 40, 0, 40, 0, 40, 1, 40, 1, 40, 1, 41, 1, 41, Math.SQRT1_2, 41, 1, 10, 10, 20, 0, 10, 10, 20, 10, 10, 0, 20, 10))));
  for (const pt of q.pts) near(Math.hypot(...pt), 10, 1e-9, "on the circle");
});

test("layers: kept by name, choosable, and what is switched off is left out and said", () => {
  const layer = (name: string, colour: number, flags = 0) => ent(0, "LAYER", 2, name, 70, flags, 62, colour, 6, "CONTINUOUS");
  const tables = ent(0, "TABLE", 2, "LAYER", 70, 3) + layer("Cut lines", 1) + layer("OFF", -3) + layer("FROZEN", 3, 1) + ent(0, "ENDTAB");
  const text = dxf(line(0, 0, 10, 0, "Cut lines") + line(0, 5, 10, 5, "OFF") + line(0, 6, 10, 6, "FROZEN") + line(0, 9, 10, 9, "0"), { tables });
  const p = plan(text);
  assert.deepEqual(p.layers.map((l) => [l.name, l.count]), [["0", 1], ["Cut lines", 1]]);
  assert.match(p.notes.join(" "), /2 pieces switched off/);
  const { sketch } = put(p);
  assert.deepEqual(sketch.layers, [{ name: "Cut_lines" }]); assert.deepEqual(sketch.shapes.map((s) => s.layer), ["Cut_lines", undefined]);
  assert.equal(plan(text, { without: ["cut LINES"] }).shapes.length, 1);
  assert.match(why(text, { without: ["0", "Cut lines"] })!, /tick at least one/);
  assert.equal(layerNameFor("Découpe (2 mm)"), "Decoupe_2_mm_"); assert.equal(layerNameFor("***"), "Layer"); assert.equal(layerNameFor("_x"), "x");
});

test("nothing is dropped silently: text, dimensions, hatches, paper space, doubles and branches are counted", () => {
  const p = plan(dxf(line(0, 0, 10, 0) + line(10, 0, 0, 0) + ent(0, "TEXT", 8, 0, 10, 0, 20, 0, 40, 2, 1, "Hi") + ent(0, "MTEXT", 8, 0, 1, "Hi") + ent(0, "DIMENSION", 8, 0) + ent(0, "HATCH", 8, 0) + ent(0, "HATCH", 8, 0) + ent(0, "LINE", 8, 0, 67, 1, 10, 0, 20, 0, 11, 5, 21, 5)));
  assert.equal(p.shapes.length, 1);
  const all = p.notes.join(" ");
  for (const x of [/2 texts/, /1 dimension\b/, /2 hatches/, /1 piece drawn twice/, /1 piece on a paper layout/]) assert.match(all, x);
  // Three lines from one point: kept apart, and said.
  const y = plan(dxf(line(0, 0, 10, 0) + line(0, 0, 0, 10) + line(0, 0, -10, 0)));
  assert.equal(y.shapes.length, 3); assert.match(y.notes.join(" "), /1 place /);
  assert.equal(plan(dxf(line(0, 0, 10, 0) + line(10, 0, 10, 10)), { loose: true }).shapes.length, 2);
});

test("a drawing far from 0,0 is brought near it; one close by stays where it is", () => {
  const far = plan(dxf(line(500000, 200000, 500010, 200000)));
  assert.equal(far.moved, true); assert.deepEqual(only(far).pts, [[0, 0], [10, 0]]); assert.deepEqual(far.corner, [500000, 200000]);
  const here = plan(dxf(line(50, 20, 60, 20)));
  assert.equal(here.moved, false); assert.deepEqual(only(here).pts, [[50, 20], [60, 20]]);
  assert.deepEqual(only(plan(dxf(line(50, 20, 60, 20)), { toOrigin: true })).pts, [[0, 0], [10, 0]]);
});

test("files that cannot be opened say why", () => {
  assert.match(why("AC1027\0\0\0")!, /DWG/);
  assert.match(why("AutoCAD Binary DXF\r\n\x1a\0")!, /binary DXF/);
  assert.match(why("hello\nthere\nfriend\n")!, /does not look like a DXF/); assert.match(why("")!, /no drawing/);
  assert.match(why(dxf(""))!, /empty/);
  assert.match(why(dxf(ent(0, "TEXT", 8, 0, 1, "Hi")))!, /only 1 text/);
  assert.match(why(dxf(ent(0, "INSERT", 8, 0, 2, "B", 10, 0, 20, 0, 70, 200, 71, 200, 44, 5, 45, 5), { blocks: ent(0, "BLOCK", 2, "B", 10, 0, 20, 0) + line(0, 0, 1, 0) + ent(0, "ENDBLK") }))!, /more than 20000/);
  const many = plan(dxf(Array.from({ length: 301 }, (_, i) => line(i * 2, 0, i * 2 + 1, 0)).join(""))), r = addDxf(EMPTY, many, 4, id);
  assert.ok("error" in r); assert.match(r.error, /301 shapes; a drawing holds 300/);
});

test("our own DXF export opens as the same drawing", () => {
  const sk: Sketch = { grid: 5, layers: [{ name: "Lid" }], shapes: [
    { id: "a", kind: "rect", pts: [[0, 0], [80, 50]], h: 3, op: "auto", v: 2 },
    { id: "b", kind: "circle", pts: [[10, 10], [11.7, 10]], h: 3, op: "auto", v: 2 },
    { id: "c", kind: "poly", pts: [[20, 20], [50, 20], [50, 40], [20, 40]], radii: [4, 4, 4, 4], h: 3, op: "auto", v: 2, layer: "Lid" },
    { id: "d", kind: "arc", pts: [[100, 0], [110, 10], [100, 20]], h: 3, op: "add", v: 2 },
  ] };
  const p = plan(planDxf(sk)), { sketch } = put(p, EMPTY, 3);
  assert.equal(p.assumed, false); assert.equal(sketch.shapes.length, 4); assert.deepEqual(p.size, [110, 50]);
  const area = (s: Sketch) => s.shapes.filter((x) => !x.open && x.kind !== "arc").map((x) => Math.abs(shapePolys(x)[0].reduce((t, a, i, l) => { const b = l[(i + 1) % l.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2).sort((a, b) => a - b);
  const was = area(sk), now = area(sketch);
  assert.equal(now.length, was.length); now.forEach((a, i) => near(a, was[i], 0.02, `area ${i}`));
  assert.equal(sketchFeatures(sketch).length, sketchFeatures(sk).length);
});

test("added to a drawing that has shapes: they stay, and names of layers match whatever their case", () => {
  const sk: Sketch = { grid: 5, layers: [{ name: "Holes" }], shapes: [{ id: "a", kind: "rect", pts: [[0, 0], [80, 50]], h: 3, op: "auto", v: 2 }] };
  const r = put(plan(dxf(ent(0, "CIRCLE", 8, "HOLES", 10, 10, 20, 10, 40, 2))), sk);
  assert.deepEqual(r.sketch.shapes[0], sk.shapes[0]); assert.equal(r.sketch.shapes[1].layer, "Holes"); assert.equal(r.sketch.layers!.length, 1); assert.deepEqual(r.made, [r.sketch.shapes[1].id]);
});
