import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { applySketch, cleanSketch, edgeLengths, pointAt, snap, wallPolys, polyArea, type Sketch } from "../../src/lib/workshop/sketch";
import { cleanPart } from "../../src/lib/workshop/project";

let k: Kernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Kernel; });
const blank = (): PartDef => ({ id: "t", name: "Room", params: [], features: [], mounts: [], material: "PLA", revision: 1 });
const close = (a: number, b: number, tol: number, msg?: string) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b}`);

test("snapping: grid, ortho (horizontal / vertical) and 15° steps; exact typed length", () => {
  assert.deepEqual(snap([12.4, 7.6], 5), [10, 10]);
  assert.deepEqual(snap([50, 3], 5, [0, 0], "ortho"), [50, 0]);
  assert.deepEqual(snap([2, 41], 1, [0, 0], "ortho"), [0, 41]);
  const p = snap([30, 18], 0, [0, 0], "angle");                        // about 31° → 30°
  close(Math.atan2(p[1], p[0]) * 180 / Math.PI, 30, 1e-3);       // points are kept to 0.001 mm
  assert.deepEqual(pointAt([10, 10], [20, 10], 72.5), [82.5, 10]);
});

test("walls: mitred corners; a closed square wall is a ring of the right area", () => {
  const open = wallPolys([[0, 0], [100, 0]], 4, false);
  assert.equal(open.length, 1);
  close(Math.abs(polyArea(open[0])), 400, 1e-6, "100 × 4 wall");
  const ring = wallPolys([[0, 0], [100, 0], [100, 80], [0, 80]], 4, true);
  assert.equal(ring.length, 2);
  // Centre line 100 × 80; outside 104 × 84, inside 96 × 76.
  const [a, b] = ring.map((q) => Math.abs(polyArea(q))).sort((x, y) => y - x);
  close(a, 104 * 84, 1e-6, "outside"); close(b, 96 * 76, 1e-6, "inside");
});

test("a floor plan raised into a room: floor, ring wall, a cut doorway; watertight with the right volume", () => {
  const sk: Sketch = { grid: 5, shapes: [
    { id: "floor", kind: "rect", pts: [[-2, -2], [102, 82]], h: 3, op: "add" },
    { id: "walls", kind: "wall", pts: [[0, 0], [100, 0], [100, 80], [0, 80]], closed: true, thick: 4, h: 60, z: 3, op: "add" },
    { id: "door", kind: "rect", pts: [[40, -5], [60, 5]], h: 40, z: 3, op: "cut" },
    { id: "post", kind: "circle", pts: [[50, 40], [55, 40]], h: 20, z: 3, op: "add" },
  ] };
  const part = applySketch(blank(), sk);
  assert.equal(part.features.length, 4);
  assert.ok(part.features.every((f) => f.id.startsWith("sk-")));
  const r = evaluatePart(k, part);
  assert.ok(r.watertight);
  const floor = 104 * 84 * 3, walls = (104 * 84 - 96 * 76) * 60, door = 20 * 4 * 40, post = Math.PI * 25 * 20;
  close(r.volume, floor + walls - door + post, (floor + walls) * 0.003, "volume");
  close(r.bbox.max[2], 63, 1e-3);
  // Re-applying a changed sketch replaces its features and keeps the ones added by hand.
  const withHole: PartDef = { ...part, features: [...part.features, { id: "h1", type: "hole", d: 3, at: [20, 40, 0], axis: "z" }] };
  const again = applySketch(withHole, { ...sk, shapes: sk.shapes.filter((s) => s.id !== "post") });
  assert.deepEqual(again.features.map((f) => f.id), ["sk-floor", "sk-walls", "sk-door", "h1"]);
});

test("dimensions on the plan and the sketch survive saving (cleaned like the rest of the project)", () => {
  const lens = edgeLengths({ id: "a", kind: "rect", pts: [[0, 0], [40, 25]], h: 5, op: "add" }).map((e) => e.len);
  assert.deepEqual(lens, [40, 25, 40, 25]);
  assert.deepEqual(edgeLengths({ id: "w", kind: "wall", pts: [[0, 0], [30, 0], [30, 40]], h: 5, op: "add", thick: 3 }).map((e) => e.len), [30, 40]);
  const sk: Sketch = { grid: 5, shapes: [{ id: "a", kind: "rect", pts: [[0, 0], [40, 25]], h: 5, op: "add" }] };
  const saved = cleanPart(JSON.parse(JSON.stringify(applySketch(blank(), sk))))!;
  assert.deepEqual(saved.sketch, sk);
  assert.equal(cleanSketch({ shapes: [{ id: "x", kind: "rect", pts: [[0, 0]] }] })!.shapes.length, 0, "a rectangle needs two corners");
  assert.equal(cleanSketch({ shapes: "nope" }), undefined);
});
