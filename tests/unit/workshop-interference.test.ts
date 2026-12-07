import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { clearance, interference, sweepJoint, type InterferenceKernel, type SolidSpec } from "../../src/lib/workshop/interference";
import { newProject, type WorkshopProject } from "../../src/lib/workshop/project";

let k: Kernel & InterferenceKernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as typeof k; });

const box = (id: string, size: [number, number, number], holes: [number, number][] = []): PartDef => ({
  id, name: id, params: [], material: "PLA", revision: 1, mounts: [],
  features: [{ id: "b", type: "box", size, at: [0, 0, 0], op: "add" }, ...holes.map(([x, z], i) => ({ id: `h${i}`, type: "hole" as const, d: 4, at: [x, 0, z] as [number, number, number], axis: "y" as const }))],
});

/** A blue bracket (an upright plate with a pivot hole) and an orange arm pivoting on it. */
function bracketArm(): { p: WorkshopProject; specs: SolidSpec[] } {
  const bracket = box("bracket", [40, 5, 60], [[20, 50]]);
  const arm = box("arm", [100, 5, 10], [[5, 5]]);
  const p = newProject("Arm");
  p.parts.push(bracket, arm);
  p.bodies.push(
    { id: "B", kind: "custom", partId: "bracket", name: "Bracket", t: { pos: [0, 0, 0], rot: [0, 0, 0] }, colour: "#2f6fdb" },
    { id: "A", kind: "custom", partId: "arm", name: "Arm", t: { pos: [15, 5, 45], rot: [0, 0, 0] }, colour: "#ff7a1a" },   // beside the bracket, pivot holes lined up
    { id: "W", kind: "stock", stockId: "l298n", name: "Wall", t: { pos: [60, -20, 0], rot: [0, 0, 0] } },                 // a block standing in the arm's way when it swings down
  );
  // Pivot hole of the bracket at (20, y, 50), axis Y, in the bracket's own coordinates.
  p.joints.push({ id: "pivot", type: "revolute", name: "Pivot", parent: "B", child: "A", origin: [20, 0, 50], axis: "y", min: -90, max: 90, value: 0 });
  const specs: SolidSpec[] = [
    { id: "B", name: "Bracket", mesh: evaluatePart(k, bracket).mesh },
    { id: "A", name: "Arm", mesh: evaluatePart(k, arm).mesh },
    { id: "W", name: "Wall", size: [43, 43, 27] },
  ];
  return { p, specs };
}

test("interference: side-by-side parts with lined-up holes do not clash; a part pushed into another does, with its volume", () => {
  const { p, specs } = bracketArm();
  assert.deepEqual(interference(k, p, specs), []);
  // Push the arm 3 mm into the bracket plate: 3 mm × 40 mm overlap … within the bracket's 5 mm thickness.
  p.bodies[1].t = { pos: [15, 2, 45], rot: [0, 0, 0] };
  const clashes = interference(k, p, specs);
  assert.equal(clashes.length, 1);
  assert.deepEqual([clashes[0].a, clashes[0].b].sort(), ["A", "B"]);
  // Overlap: x 15..40 (25 mm, minus the two Ø4 holes' share), y 2..5 (3 mm), z 45..55 (10 mm) ≈ 750 mm³ less hole material.
  assert.ok(clashes[0].volume > 650 && clashes[0].volume < 750, `${clashes[0].volume}`);
});

test("clearance: the measured gap between two parts", () => {
  const { p, specs } = bracketArm();
  p.bodies[1].t = { pos: [15, 7.5, 45], rot: [0, 0, 0] };   // 2.5 mm off the bracket face
  const gap = clearance(k, p, specs, "A", "B")!;
  assert.ok(Math.abs(gap - 2.5) < 1e-3, `${gap}`);
});

test("joint sweep: the arm swings freely upwards but hits the block when it swings down", () => {
  const { p, specs } = bracketArm();
  const r = sweepJoint(k, p, specs, "pivot", { steps: 36 });
  // Turning about +Y: positive angles swing the far end of the arm downwards (towards −Z) into the block.
  assert.ok(r.blocked.length > 0, "something blocks the motion");
  assert.ok(r.blocked.every((b) => b.with === "W" && b.value > 0), JSON.stringify(r.blocked.slice(0, 3)));
  assert.ok(r.free.includes(-90) && r.free.includes(0));
  const first = Math.min(...r.blocked.map((b) => b.value));
  // Geometric check: the arm's tip (100 mm from the pivot at z = 50) reaches the block's top (z = 27) when sin(θ)·95 ≈ 23 → θ ≈ 14°; the block starts at x = 60.
  assert.ok(first > 10 && first < 45, `first blocked at ${first}°`);
});
