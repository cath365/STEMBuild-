import { test } from "node:test";
import assert from "node:assert/strict";
import { mateTransform, worldNormal, worldPoint } from "../../src/lib/workshop/mate";
import type { Transform } from "../../src/lib/workshop/fit";

// Face fitting: two 40 × 30 × 5 mm plates. Fitting B's underside to A's top face stacks B on A.
const near = (a: number, b: number, msg: string) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);

test("flush: B's bottom face goes onto A's top face, facing it, and stays where it was sideways", () => {
  const A: Transform = { pos: [0, 0, 0], rot: [0, 0, 0] };
  const B: Transform = { pos: [100, 50, 20], rot: [0, 0, 0] };
  const t = mateTransform({ t: B, face: { bodyId: "b", point: [20, 15, 0], normal: [0, 0, -1] } }, { t: A, face: { bodyId: "a", point: [20, 15, 5], normal: [0, 0, 1] } });
  near(t.pos[2], 5, "B sits on A's top (z = 5)");
  near(t.pos[0], 100, "x unchanged"); near(t.pos[1], 50, "y unchanged");
  assert.deepEqual(t.rot.map((r) => Math.abs(r) < 1e-6 ? 0 : r), [0, 0, 0]);
});

test("flush with a gap and centred: B's face centre lands on A's face centre, 2 mm away", () => {
  const A: Transform = { pos: [0, 0, 0], rot: [0, 0, 0] };
  const B: Transform = { pos: [80, -40, 0], rot: [0, 0, 0] };
  const t = mateTransform({ t: B, face: { bodyId: "b", point: [20, 15, 0], normal: [0, 0, -1] } }, { t: A, face: { bodyId: "a", point: [20, 15, 5], normal: [0, 0, 1] } }, { gap: 2, centre: true });
  const p = worldPoint(t, [20, 15, 0]);
  near(p.x, 20, "centred x"); near(p.y, 15, "centred y"); near(p.z, 7, "2 mm above the top");
});

test("a side face is turned to meet a top face: B is stood up against A", () => {
  const A: Transform = { pos: [0, 0, 0], rot: [0, 0, 0] };
  const B: Transform = { pos: [200, 0, 0], rot: [0, 0, 0] };
  // B's +X end face (x = 40) onto A's top.
  const t = mateTransform({ t: B, face: { bodyId: "b", point: [40, 15, 2.5], normal: [1, 0, 0] } }, { t: A, face: { bodyId: "a", point: [20, 15, 5], normal: [0, 0, 1] } }, { centre: true });
  const n = worldNormal(t, [1, 0, 0]);
  near(n.z, -1, "the picked face now points down onto A");
  const p = worldPoint(t, [40, 15, 2.5]);
  near(p.x, 20, "on A's face centre x"); near(p.z, 5, "touching A's top");
});

test("align: faces level and facing the same way (B's top level with A's top)", () => {
  const A: Transform = { pos: [0, 0, 0], rot: [0, 0, 0] };
  const B: Transform = { pos: [60, 0, -12], rot: [0, 0, 0] };
  const t = mateTransform({ t: B, face: { bodyId: "b", point: [20, 15, 5], normal: [0, 0, 1] } }, { t: A, face: { bodyId: "a", point: [20, 15, 5], normal: [0, 0, 1] } }, { mode: "align" });
  near(t.pos[2], 0, "tops level"); near(t.pos[0], 60, "x unchanged");
});
