import { test } from "node:test";
import assert from "node:assert/strict";
import { arrayLinear, arrayPolar, mirrorCopy } from "../../src/lib/workshop/copies";
import { newProject, type Body } from "../../src/lib/workshop/project";
import { worldPoint } from "../../src/lib/workshop/mate";

const brick: Body = { id: "b1", kind: "custom", partId: "p1", name: "Brick", t: { pos: [0, 0, 0], rot: [0, 0, 0] }, colour: "#c0392b" };
const base = () => ({ ...newProject("Copies"), bodies: [brick] });
const near = (a: number, b: number, msg: string) => assert.ok(Math.abs(a - b) < 1e-3, `${msg}: ${a} vs ${b}`);

test("a row: 4 more bricks every 25 mm along X, same part, numbered", () => {
  const p = arrayLinear(base(), "b1", 4, [25, 0, 0])!;
  assert.equal(p.bodies.length, 5);
  assert.deepEqual(p.bodies.map((b) => b.t.pos[0]), [0, 25, 50, 75, 100]);
  assert.ok(p.bodies.every((b) => b.kind === "custom" && b.partId === "p1"));
  assert.equal(p.bodies[4].name, "Brick (5)");
  assert.equal(arrayLinear(base(), "b1", 200, [1, 0, 0]), null, "respects the body limit");
});

test("round a centre: 4 posts at 90° steps keep their distance from the centre", () => {
  const post: Body = { ...brick, id: "p", t: { pos: [100, 0, 0], rot: [0, 0, 0] } };
  const p = arrayPolar({ ...newProject("Ring"), bodies: [post] }, "p", 4, [0, 0])!;
  assert.equal(p.bodies.length, 4);
  const at = p.bodies.map((b) => [Math.round(b.t.pos[0]), Math.round(b.t.pos[1])]);
  assert.deepEqual(at, [[100, 0], [0, 100], [-100, 0], [0, -100]]);
  near(p.bodies[1].t.rot[2], 90, "turned to face the centre the same way");
});

test("mirror: a 40 × 20 × 10 wall at x 10..50 mirrored across x = 0 lands at x −50..−10", () => {
  const wall: Body = { ...brick, id: "w", t: { pos: [10, 5, 0], rot: [0, 0, 0] } };
  const p = mirrorCopy({ ...newProject("Mirror"), bodies: [wall] }, "w", "x", 0, [40, 20, 10])!;
  const m = p.bodies[1];
  assert.equal(m.name, "Brick (mirror)");
  const xs = [[0, 0, 0], [40, 20, 10]].map((c) => worldPoint(m.t, c as [number, number, number]).x).sort((a, b) => a - b);
  near(xs[0], -50, "far end"); near(xs[1], -10, "near end");
  const ys = [[0, 0, 0], [40, 20, 10]].map((c) => worldPoint(m.t, c as [number, number, number]).y).sort((a, b) => a - b);
  near(ys[0], 5, "same y span (low)"); near(ys[1], 25, "same y span (high)");
});
