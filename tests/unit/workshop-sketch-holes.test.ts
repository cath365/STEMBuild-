import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { applySketch, circlePoly, circleSegments, cleanSketch, forPrinting, hasCompensatedHoles, polyArea, resolveSketch, sketchFeatures, type Sketch, type SkShape } from "../../src/lib/workshop/sketch";
import { textInput, type Board, type Defaults } from "../../src/lib/workshop/sketch-commands";

let k: Kernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Kernel; });

const part = (sk: Sketch, extra: Partial<PartDef> = {}): PartDef => applySketch({ id: "p", name: "Plate", params: [], features: [], mounts: [], material: "PLA", revision: 1, ...extra }, sk);
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const v2 = (s: Omit<SkShape, "v">): SkShape => ({ ...s, v: 2 });
const hole = (id: string, x: number, y: number, d: number): SkShape => v2({ id, kind: "circle", pts: [[x, y], [x + d / 2, y]], h: 3, op: "auto" });
const PLATE: Sketch = { grid: 5, shapes: [
  v2({ id: "plate", kind: "rect", pts: [[0, 0], [60, 40]], h: 3, op: "auto" }),
  hole("h1", 5, 5, 3), hole("h2", 55, 5, 3), hole("h3", 55, 35, 3), hole("h4", 5, 35, 3),
] };
/** Area of the exact hole polygon for a circle of diameter d. */
const holeArea = (d: number) => Math.abs(polyArea(circlePoly([0, 0], d / 2, true)));

test("exact circles: a hole's flat sides lie on the circle, a solid's corners do; never more than 0.005 mm off", () => {
  for (const r of [0.5, 1.5, 5, 40, 200]) {
    const n = circleSegments(r);
    assert.ok(n >= 16 && n <= 720);
    const out = circlePoly([10, -3], r, true), inn = circlePoly([10, -3], r, false);
    assert.equal(out.length, n);
    // Hole: the middle of every side is exactly r from the centre (the narrowest point), corners at most 0.005 further.
    for (let i = 0; i < n; i++) {
      const a = out[i], b = out[(i + 1) % n], m = [(a[0] + b[0]) / 2 - 10, (a[1] + b[1]) / 2 + 3];
      near(Math.hypot(m[0], m[1]), r, 1e-9, `hole side middle r=${r}`);
      const c = Math.hypot(a[0] - 10, a[1] + 3);
      assert.ok(c >= r && c - r <= 0.005 + 1e-9, `hole corner ${c} for r=${r}`);
    }
    // Solid: every corner exactly on the circle, sides at most 0.005 inside it.
    for (const p of inn) near(Math.hypot(p[0] - 10, p[1] + 3), r, 1e-9, `solid corner r=${r}`);
  }
  // Hole extremes at 0°, 90°, … are side middles, so the hole measures exactly d across x and y.
  const xs = circlePoly([0, 0], 1.5, true).map((p) => p[0]);
  assert.ok(Math.max(...xs) >= 1.5 - 1e-12);
});

test("automatic holes: the 60 × 40 plate with four Ø3 holes, 5 mm from the edges, all typed", () => {
  const res = resolveSketch(PLATE);
  assert.equal(res.get("plate")!.op, "add");
  for (const h of ["h1", "h2", "h3", "h4"]) { assert.equal(res.get(h)!.op, "cut"); assert.equal(res.get(h)!.parent, "plate"); }
  const f = sketchFeatures(PLATE);
  assert.deepEqual(f.map((x) => [x.id, (x as { op?: string }).op]), [["sk-plate", "add"], ["sk-h1", "cut"], ["sk-h2", "cut"], ["sk-h3", "cut"], ["sk-h4", "cut"]]);
  const r = evaluatePart(k, part(PLATE));
  const size = r.bbox.max.map((v, i) => v - r.bbox.min[i]);
  near(size[0], 60, 1e-4, "length"); near(size[1], 40, 1e-4, "width"); near(size[2], 3, 1e-4, "thickness");
  assert.equal(r.genus, 4, "four holes right through");
  assert.ok(r.watertight);
  near(r.volume, (2400 - 4 * holeArea(3)) * 3, 1e-3, "volume");
  // Every hole vertex sits on the hole polygon's corner radius, round the right centre.
  const n = circleSegments(1.5), R = 1.5 / Math.cos(Math.PI / n);
  const P = r.mesh.positions;
  for (const [cx, cy] of [[5, 5], [55, 5], [55, 35], [5, 35]]) {
    let count = 0;
    for (let i = 0; i < P.length; i += 3) { const d = Math.hypot(P[i] - cx, P[i + 1] - cy); if (d < 2.5) { near(d, R, 1e-4, "hole vertex"); count++; } }
    assert.ok(count >= n, `hole at ${cx},${cy} has its vertices`);
  }
});

test("typed on the board: REC and C make automatic shapes (v2), and the holes go through the plate", () => {
  const def: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
  let id = 0; const newId = () => `s${++id}`;
  let b: Board = { sk: { shapes: [], grid: 5 }, tool: "select", draft: null };
  for (const t of ["REC", "0,0", "@60,40", "C", "5,5", "d3", "C", "55,5", "d3", "C", "55,35", "d3", "C", "5,35", "d3"]) b = textInput(b, t, null, def, newId).board;
  assert.ok(b.sk.shapes.every((s) => s.v === 2 && s.op === "auto"));
  const r = evaluatePart(k, part(b.sk));
  assert.equal(r.genus, 4);
  near(r.volume, (2400 - 4 * holeArea(3)) * 3, 1e-3, "volume");
  // A wall drawn with the automatic choice is solid.
  b = { ...b, tool: "select" };
  for (const t of ["WALL", "100,0", "@20,0", ""]) b = textInput(b, t, null, def, newId).board;
  assert.equal(b.sk.shapes.at(-1)!.kind, "wall"); assert.equal(b.sk.shapes.at(-1)!.op, "add");
});

test("an automatic hole goes right through, whatever height it was drawn with; a block on top stays solid", () => {
  const sk: Sketch = { grid: 5, shapes: [
    v2({ id: "base", kind: "rect", pts: [[0, 0], [50, 50]], h: 6, z: 2, op: "auto" }),
    v2({ id: "sq", kind: "rect", pts: [[10, 10], [20, 20]], h: 20, op: "auto" }), // drawn 20 mm high from z 0: still cuts only the base
    v2({ id: "top", kind: "rect", pts: [[30, 30], [40, 40]], h: 5, z: 8, op: "auto" }), // stands on the base
  ] };
  const res = resolveSketch(sk);
  assert.equal(res.get("sq")!.op, "cut");
  assert.equal(res.get("top")!.op, "add");
  assert.equal(res.get("top")!.parent, undefined);
  const r = evaluatePart(k, part(sk));
  near(r.volume, (2500 - 100) * 6 + 100 * 5, 1e-3, "volume");
  assert.equal(r.genus, 1);
});

test("a shape inside a hole is solid again (an island), and holes inside it are holes", () => {
  const sk: Sketch = { grid: 5, shapes: [
    v2({ id: "plate", kind: "rect", pts: [[0, 0], [60, 40]], h: 3, op: "auto" }),
    v2({ id: "win", kind: "rect", pts: [[10, 10], [50, 30]], h: 3, op: "auto" }),
    v2({ id: "isl", kind: "circle", pts: [[30, 20], [37, 20]], h: 3, op: "auto" }),
    v2({ id: "pin", kind: "circle", pts: [[30, 20], [31, 20]], h: 3, op: "auto" }),
  ] };
  const res = resolveSketch(sk);
  assert.deepEqual(["plate", "win", "isl", "pin"].map((id) => [res.get(id)!.op, res.get(id)!.depth]), [["add", 0], ["cut", 1], ["add", 2], ["cut", 3]]);
  const r = evaluatePart(k, part(sk));
  const islandArea = Math.abs(polyArea(circlePoly([0, 0], 7, false)));
  near(r.volume, (2400 - 800 + islandArea - holeArea(2)) * 3, 1e-3, "volume");
  assert.ok(r.watertight);
  // Drawing order does not matter: the island drawn before the window still ends up solid.
  const shuffled: Sketch = { ...sk, shapes: [sk.shapes[2], sk.shapes[0], sk.shapes[3], sk.shapes[1]] };
  near(evaluatePart(k, part(shuffled)).volume, r.volume, 1e-3, "volume, other order");
});

test("any inner shape can be switched between hole and solid", () => {
  const solid: Sketch = { ...PLATE, shapes: PLATE.shapes.map((s) => (s.id === "h2" ? { ...s, op: "add" as const } : s)) };
  assert.equal(resolveSketch(solid).get("h2")!.op, "add");
  const r = evaluatePart(k, part(solid));
  assert.equal(r.genus, 3);
  near(r.volume, (2400 - 3 * holeArea(3)) * 3, 1e-3, "volume with one hole switched to solid");
  // And an outer shape switched to "hole" by hand stays a hole.
  const cut: Sketch = { ...PLATE, shapes: [...PLATE.shapes, v2({ id: "slot", kind: "rect", pts: [[20, -5], [40, 5]], h: 3, op: "cut" })] };
  assert.equal(resolveSketch(cut).get("slot")!.op, "cut");
  near(evaluatePart(k, part(cut)).volume, (2400 - 4 * holeArea(3) - 100) * 3, 1e-3, "volume with a notch");
});

test("sketches saved before this build exactly as before (no v2: explicit add / cut, 48-sided cylinders, drawing order)", () => {
  // A house drawing as saved by the earlier board: a floor, a room wall, a doorway cut, a window circle cut,
  // and a smaller rect drawn inside the floor with "add" (a step), which must NOT become a hole.
  const old: Sketch = { grid: 5, shapes: [
    { id: "f", kind: "rect", pts: [[0, 0], [120, 80]], h: 4, op: "add" },
    { id: "w", kind: "wall", pts: [[0, 0], [120, 0], [120, 80], [0, 80]], closed: true, h: 60, op: "add", thick: 4 },
    { id: "d", kind: "rect", pts: [[50, -5], [70, 5]], h: 40, z: 4, op: "cut" },
    { id: "st", kind: "rect", pts: [[10, 10], [30, 20]], h: 8, op: "add" },
    { id: "win", kind: "circle", pts: [[0, 40], [10, 40]], h: 20, z: 20, op: "cut" },
  ] };
  const f = sketchFeatures(old);
  assert.deepEqual(f.map((x) => [x.id, x.type, (x as { op?: string }).op]), [["sk-f", "outline", "add"], ["sk-w", "outline", "add"], ["sk-d", "outline", "cut"], ["sk-st", "outline", "add"], ["sk-win", "cylinder", "cut"]]);
  assert.deepEqual(f[4], { id: "sk-win", type: "cylinder", d: 20, h: 20, at: [0, 40, 20], axis: "z", op: "cut" });
  assert.deepEqual((f[0] as { polys: unknown }).polys, [[[0, 0], [120, 0], [120, 80], [0, 80]]]);
  // Saved and loaded again: still no v2, still the same features.
  const again = cleanSketch(JSON.parse(JSON.stringify(old)))!;
  assert.ok(again.shapes.every((s) => s.v === undefined && s.op !== "auto"));
  assert.deepEqual(sketchFeatures(again), f);
  // Hole compensation leaves an old drawing alone.
  const p = part(old);
  assert.equal(hasCompensatedHoles(p), false);
  assert.equal(forPrinting(p, 0.2), p);
  // The room still measures what it did (same numbers as the room test in workshop-sketch).
  const r = evaluatePart(k, part({ ...old, shapes: old.shapes.slice(0, 3) }));
  near(r.volume / 1000, 128.06, 0.006, "room volume cm³");
});

test("hole compensation for printing: drawn holes wider by the setting; the drawing stays exact", () => {
  const p = part(PLATE);
  assert.equal(hasCompensatedHoles(p), true);
  assert.equal(forPrinting(p, 0), p);
  const pr = forPrinting(p, 0.2);
  assert.deepEqual(pr.sketch, p.sketch, "the drawing itself is unchanged");
  const exact = evaluatePart(k, p), wide = evaluatePart(k, pr);
  const n = circleSegments(1.6), R = 1.6 / Math.cos(Math.PI / n);
  const P = wide.mesh.positions;
  for (let i = 0; i < P.length; i += 3) { const d = Math.hypot(P[i] - 5, P[i + 1] - 5); if (d < 2.5) near(d, R, 1e-4, "widened hole vertex (Ø3.2)"); }
  near(wide.volume, (2400 - 4 * holeArea(3.2)) * 3, 1e-3, "volume with Ø3.2 holes");
  // The outside of the plate does not change.
  assert.deepEqual(wide.bbox, exact.bbox);
  // A rectangle hole grows 0.1 mm on each side; an outline hole grows evenly too.
  const slot: Sketch = { grid: 5, shapes: [PLATE.shapes[0], v2({ id: "s", kind: "rect", pts: [[20, 10], [40, 20]], h: 3, op: "auto" }), v2({ id: "t", kind: "poly", pts: [[45, 25], [45, 35], [55, 30]], h: 3, op: "auto" })] };
  const sr = evaluatePart(k, forPrinting(part(slot), 0.2));
  const triArea = 50, triPerim = 10 + 2 * Math.hypot(10, 5);
  // A mitred offset of a triangle by d adds perimeter × d plus the corner pieces (d² × Σ cot(θ/2)).
  const angles = [Math.atan2(5, 10) * 2, Math.PI / 2 - Math.atan2(5, 10), Math.PI / 2 - Math.atan2(5, 10)];
  const corners = angles.reduce((s, a) => s + 1 / Math.tan(a / 2), 0) * 0.01;
  near(sr.volume, (2400 - 20.2 * 10.2 - (triArea + triPerim * 0.1 + corners)) * 3, 1e-3, "volume with widened slot and triangle");
  // The part's own scale is allowed for: at scale 2, the hole is widened by 0.1 in the drawing, so 0.2 when printed.
  const scaled = forPrinting(part(PLATE, { scale: 2 }), 0.2);
  const c = scaled.features.find((f) => f.id === "sk-h1") as { polys: [number, number][][] };
  const n2 = circleSegments(1.55);
  near(Math.hypot(c.polys[0][0][0] - 5, c.polys[0][0][1] - 5), 1.55 / Math.cos(Math.PI / n2), 1e-9, "scaled part hole");
});

test("saving keeps automatic shapes; an 'auto' without v2 is read as solid", () => {
  const again = cleanSketch(JSON.parse(JSON.stringify(PLATE)))!;
  assert.deepEqual(again, PLATE);
  const odd = cleanSketch({ grid: 5, shapes: [{ id: "a", kind: "rect", pts: [[0, 0], [1, 1]], h: 1, op: "auto" }, { id: "b", kind: "rect", pts: [[0, 0], [1, 1]], h: 1, op: "auto", v: 3 }] })!;
  assert.deepEqual(odd.shapes.map((s) => [s.op, s.v]), [["add", undefined], ["add", undefined]]);
});
