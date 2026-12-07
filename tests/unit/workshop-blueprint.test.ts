import { test } from "node:test";
import assert from "node:assert/strict";
import { blueprint, boxMesh } from "../../src/lib/workshop/blueprint";
import type { MeshData } from "../../src/lib/workshop/cad";
import type { Pose } from "../../src/lib/workshop/kinematics";

const at = (x: number, y: number, z: number): Pose => ({ r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [x, y, z] });
/** A wheel: a cylinder of diameter d and width w along Y, its local corner at the origin. */
function wheel(d: number, w: number, n = 32): MeshData {
  const p: number[] = [], f: number[] = [], r = d / 2;
  for (const y of [0, w]) { p.push(r, y, r); for (let i = 0; i < n; i++) p.push(r + r * Math.cos((2 * Math.PI * i) / n), y, r + r * Math.sin((2 * Math.PI * i) / n)); }
  const c0 = 0, c1 = n + 1;
  for (let i = 0; i < n; i++) {
    const a = 1 + i, b = 1 + ((i + 1) % n), a2 = c1 + 1 + i, b2 = c1 + 1 + ((i + 1) % n);
    f.push(c0, a, b, c1, b2, a2, a, a2, b2, a, b2, b);
  }
  return { positions: new Float32Array(p), indices: new Uint32Array(f) };
}
// A 1:10 model car: 400 mm long body on four 60 mm wheels at 80 mm and 320 mm, track 135 mm.
const car = [
  { name: "Body", mesh: boxMesh([400, 180, 100]), pose: at(0, 0, 30) },
  ...[80, 320].flatMap((x) => [10, 145].map((y) => ({ name: `Wheel ${x}/${y}`, mesh: wheel(60, 25), pose: at(x - 30, y, 0) }))),
];

test("blueprint of a model car: overhang–wheelbase–overhang chain, track and overall sizes", () => {
  const b = blueprint(car, { title: "Model car", project: "Test" });
  assert.deepEqual(b.size, { length: 400, width: 180, height: 130 });
  assert.deepEqual(b.chain, [80, 240, 80]);
  assert.equal(b.track, 135);
  for (const label of ["FRONT", "BACK", "SIDE", "TOP", ">240<", ">135<", ">400<", ">180<", ">130<", "Model car"]) assert.ok(b.svg.includes(label), label);
  assert.match(b.scale, /^\d+:\d+$/);
  assert.ok(b.lines > 20);
});

test("blueprint: lines behind the model are removed, or dashed when asked", () => {
  const removed = blueprint(car, { title: "Car", project: "T" });
  const dashed = blueprint(car, { title: "Car", project: "T" }, { hidden: "dashed" });
  assert.equal(removed.hiddenLines, 0);
  assert.ok(dashed.hiddenLines > 0, "the far wheels are hidden behind the near ones in the end views");
  assert.equal(dashed.lines, removed.lines);
  // A box hidden inside the body adds no visible line.
  const inside = blueprint([...car, { name: "Battery", mesh: boxMesh([50, 40, 30]), pose: at(100, 60, 60) }], { title: "Car", project: "T" });
  assert.equal(inside.lines, removed.lines);
});

test("blueprint: a single part has only overall sizes; long along Y is drawn lengthwise", () => {
  const b = blueprint([{ name: "Rail", mesh: boxMesh([20, 300, 15]), pose: at(0, 0, 0) }], { title: "Rail", project: "T" });
  assert.deepEqual(b.size, { length: 300, width: 20, height: 15 });
  assert.deepEqual(b.chain, [300]);
  assert.equal(b.track, null);
  assert.throws(() => blueprint([], { title: "x", project: "y" }), /Nothing to draw/);
});
