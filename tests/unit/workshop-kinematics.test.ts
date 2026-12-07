import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { toWorld, type Transform, type Vec } from "../../src/lib/workshop/fit";
import { apply, axisAngle, moveBody, posedBodies, poseOf, snapTo, toTransform } from "../../src/lib/workshop/kinematics";
import { newProject, type WorkshopProject } from "../../src/lib/workshop/project";

const close = (a: Vec, b: Vec, tol = 1e-6) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) < tol), `${a.map((v) => v.toFixed(4))} vs ${b.map((v) => v.toFixed(4))}`);
let seed = 7;
const rnd = (lo: number, hi: number) => { seed = (seed * 16807) % 2147483647; return lo + ((seed - 1) / 2147483646) * (hi - lo); };
const randomT = (): Transform => ({ pos: [rnd(-100, 100), rnd(-100, 100), rnd(-100, 100)], rot: [rnd(-180, 180), rnd(-89, 89), rnd(-180, 180)] });

test("poses agree with the fit check's toWorld and round-trip to transforms", () => {
  for (let i = 0; i < 200; i++) {
    const t = randomT(), p: Vec = [rnd(-50, 50), rnd(-50, 50), rnd(-50, 50)];
    close(apply(poseOf(t), p), toWorld(t, p));
    const back = toTransform(poseOf(t));
    close(apply(poseOf(back), p), toWorld(t, p), 1e-5);
  }
});

test("the 3D view's rotation order (three.js 'ZYX') places points exactly where the fit check does; 'XYZ' did not", () => {
  const t: Transform = { pos: [10, 20, 30], rot: [30, 40, 50] };
  const p: Vec = [12, -7, 5];
  const at = (order: THREE.EulerOrder) => {
    const o = new THREE.Object3D();
    o.position.set(...t.pos); o.rotation.set(...(t.rot.map((d) => (d * Math.PI) / 180) as Vec), order); o.updateMatrixWorld(true);
    const v = new THREE.Vector3(...p).applyMatrix4(o.matrixWorld);
    return [v.x, v.y, v.z] as Vec;
  };
  close(at("ZYX"), toWorld(t, p));
  const wrong = at("XYZ"), right = toWorld(t, p);
  assert.ok(Math.hypot(wrong[0] - right[0], wrong[1] - right[1], wrong[2] - right[2]) > 1, "the old order put the point somewhere else");
});

function bracketAndArm(): WorkshopProject {
  // A bracket with a pivot hole at (20, 0, 40); an arm 100 mm long whose pivot hole (local (5, 0, 0)) sits on it.
  const p = newProject("Arm");
  p.bodies.push(
    { id: "bracket", kind: "stock", stockId: "l298n", name: "Bracket", t: { pos: [0, 0, 0], rot: [0, 0, 0] } },
    { id: "arm", kind: "stock", stockId: "l298n", name: "Arm", t: { pos: [15, 0, 40], rot: [0, 0, 0] } },
  );
  p.joints.push({ id: "pivot", type: "revolute", name: "Pivot", parent: "bracket", child: "arm", origin: [20, 0, 40], axis: "y", min: -90, max: 90, value: 0 });
  return p;
}

test("revolute joint: the pivot stays put and the arm's tip swings on a circle about it", () => {
  const p = bracketAndArm();
  const tipLocal: Vec = [105, 0, 0];   // 100 mm from the pivot hole
  for (const angle of [0, 30, 90, -45]) {
    const arm = posedBodies(p, { pivot: angle }).get("arm")!;
    close(apply(arm, [5, 0, 0]), [20, 0, 40]);
    const tip = apply(arm, tipLocal);
    assert.ok(Math.abs(Math.hypot(tip[0] - 20, tip[2] - 40) - 100) < 1e-9);
    // Right-hand rule about +Y: +90° turns +X towards −Z.
    if (angle === 90) close(tip, [20, 0, -60]);
  }
  // Moving the bracket carries the arm (and its joint) with it.
  p.bodies = moveBody(p, "bracket", { pos: [0, 0, 0], rot: [0, 0, 90] });
  const arm = posedBodies(p, { pivot: 0 }).get("arm")!;
  close(apply(arm, [5, 0, 0]), toWorld(p.bodies[0].t, [20, 0, 40]), 1e-9);
});

test("chains: a gripper on an arm on a turntable follows both joints; prismatic slides", () => {
  const p = bracketAndArm();
  p.bodies.push({ id: "base", kind: "stock", stockId: "l298n", name: "Turntable", t: { pos: [0, 0, -10], rot: [0, 0, 0] } });
  p.joints.unshift({ id: "turn", type: "revolute", name: "Turntable", parent: "base", child: "bracket", origin: [0, 0, 0], axis: "z", min: -180, max: 180, value: 0 });
  p.bodies.push({ id: "slider", kind: "stock", stockId: "l298n", name: "Slider", t: { pos: [100, 0, 40], rot: [0, 0, 0] } });
  p.joints.push({ id: "slide", type: "prismatic", name: "Slide", parent: "arm", child: "slider", origin: [100, 0, 40], axis: "x", min: 0, max: 20, value: 0 });
  const poses = posedBodies(p, { turn: 90, pivot: 0, slide: 10 });
  // Turntable 90° about Z: the arm's pivot (20, 0, 40) goes to (0, 20, 40); the slider (local origin at 100,0,40 + 10 along X) to (0, 110, 40).
  close(apply(poses.get("arm")!, [5, 0, 0]), [0, 20, 40]);
  close(apply(poses.get("slider")!, [0, 0, 0]), [0, 110, 40]);
});

test("snap: a mounting point lands exactly on its target; axis alignment is measured", () => {
  for (let i = 0; i < 50; i++) {
    const t = randomT(), local: Vec = [rnd(-20, 20), rnd(-20, 20), rnd(-20, 20)], target: Vec = [rnd(-200, 200), rnd(-200, 200), rnd(-200, 200)];
    const s = snapTo(t, local, target);
    close(toWorld(s, local), target, 1e-9);
    assert.deepEqual(s.rot, t.rot, "snapping does not turn the part");
  }
  assert.ok(Math.abs(axisAngle([0, 0, 1], [0, 0, -1])) < 1e-9);
  assert.ok(Math.abs(axisAngle([0, 0, 1], [1, 0, 1]) - 45) < 1e-9);
});

test("new parts are placed beside the assembly, on the floor, never inside another part", async () => {
  const { freeSpot, worldBounds, poseOf } = await import("../../src/lib/workshop/kinematics");
  // Empty assembly: a wheel centred on its origin (−32.5…32.5) is lifted to sit on the floor at the origin.
  assert.deepEqual(freeSpot([], { min: [-32.5, -32.5, 0], max: [32.5, 32.5, 26] }), [32.5, 32.5, 0]);
  // A 120 × 100 × 140 bin at the origin, and a board turned 90°: the next part goes 30 mm right of both.
  const bin = worldBounds(poseOf({ pos: [0, 0, 0], rot: [0, 0, 0] }), { min: [0, 0, 0], max: [120, 100, 140] });
  const board = worldBounds(poseOf({ pos: [200, 0, 0], rot: [0, 0, 90] }), { min: [0, 0, 0], max: [68.58, 53.34, 15] });
  assert.ok(Math.abs(board.min[0] - (200 - 53.34)) < 1e-9 && Math.abs(board.max[0] - 200) < 1e-9);
  const spot = freeSpot([bin, board], { min: [0, 0, 0], max: [45, 20, 15] });
  assert.deepEqual(spot.map((v) => Math.round(v * 1000) / 1000 + 0), [230, 0, 0]);
});
