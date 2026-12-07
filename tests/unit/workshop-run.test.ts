import { test } from "node:test";
import assert from "node:assert/strict";
import { posedBodies } from "../../src/lib/workshop/kinematics";
import { newProject, type Body, type Joint, type WorkshopProject } from "../../src/lib/workshop/project";
import { castRay, driveJoints, jointTarget, sceneOf, sonarReadings, SERVO_DEG_PER_S } from "../../src/lib/workshop/run";

/** An HC-SR04 at the origin (transducers face +Z from z = 15.5 mm) and a 43 mm box `gap` mm in front of it. */
function rig(gap: number, sideways = 0, sensorRot: [number, number, number] = [0, 0, 0]): WorkshopProject {
  const p = newProject("Sonar");
  p.circuit = { ...p.circuit, parts: [{ id: "s1", type: "ultrasonic", x: 0, y: 0, props: {} }] };
  const sensor: Body = { id: "S", kind: "stock", stockId: "hc-sr04", name: "HC-SR04", t: { pos: [0, 0, 0], rot: sensorRot }, studioPartId: "s1" };
  // The box's near face is centred on the sensor axis (x = 22.5, y = 10), `gap` mm above the transducers.
  const box: Body = { id: "B", kind: "stock", stockId: "l298n", name: "Object", t: { pos: [22.5 - 21.5 + sideways, 10 - 21.5, 15.5 + gap], rot: [0, 0, 0] } };
  p.bodies.push(sensor, box);
  return p;
}
const read = (p: WorkshopProject) => { const poses = posedBodies(p); return sonarReadings(p, sceneOf(p, poses, {}), poses).s1; };

test("HC-SR04: measures the distance to an object in front of it, in cm", () => {
  for (const mm of [50, 200, 1000, 3000]) {
    const r = read(rig(mm));
    assert.ok(Math.abs(r.cm - mm / 10) < 1e-6, `${mm} mm → ${r.cm} cm`);
    assert.equal(r.hit, "B");
  }
});

test("HC-SR04: range limits and the width of its beam", () => {
  assert.deepEqual(read(rig(5000)), { cm: 400, hit: null }, "beyond 4 m: nothing in range, it reports its maximum");
  assert.equal(read(rig(10)).cm, 2, "closer than 2 cm: it cannot measure less");
  // At 200 mm the ±7.5° beam is about ±26 mm wide: an object 40 mm off-axis (its edge 18.5 mm off) is seen …
  assert.ok(read(rig(200, 40)).hit === "B");
  // … one 60 mm off-axis (edge 38.5 mm off) is not.
  assert.equal(read(rig(200, 60)).hit, null);
});

test("HC-SR04: turning the sensor turns what it sees", () => {
  // Turned 180° about X the transducers face −Z: the box above is behind it.
  assert.equal(read(rig(200, 0, [180, 0, 0])).hit, null);
});

test("rays hit CAD meshes too", () => {
  // A 100 × 100 mm square (two triangles) at z = 50, seen from below.
  const mesh = { positions: new Float32Array([-50, -50, 50, 50, -50, 50, 50, 50, 50, -50, 50, 50]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) };
  const scene = [{ id: "M", mesh, pose: { r: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: [0, 0, 0] as [number, number, number] } }];
  assert.deepEqual(castRay(scene, [0, 0, 0], [0, 0, 1], ""), { mm: 50, hit: "M" });
  assert.equal(castRay(scene, [0, 0, 0], [0, 0, -1], ""), null);
});

test("a servo-driven joint follows the servo at the servo's speed, within its limits; no power, no motion", () => {
  const p = newProject("Lid");
  p.bodies.push({ id: "A", kind: "stock", stockId: "l298n", name: "Bin", t: { pos: [0, 0, 0], rot: [0, 0, 0] } }, { id: "L", kind: "stock", stockId: "l298n", name: "Lid", t: { pos: [0, 0, 50], rot: [0, 0, 0] } });
  const j: Joint = { id: "hinge", type: "revolute", name: "Lid hinge", parent: "A", child: "L", origin: [0, 0, 50], axis: "x", min: 0, max: 100, value: 0, drive: { studioPartId: "servo1", kind: "servo-angle" } };
  p.joints.push(j);
  let values: Record<string, number> = {};
  const dt = 0.05;   // one 20 Hz step: 30° at 600 °/s
  let r = driveJoints(p, { servo1: { angle: 90, powered: true } }, values, dt);
  assert.equal(r.values.hinge, SERVO_DEG_PER_S * dt);
  assert.ok(r.moving.hinge > 0);
  for (let i = 0; i < 5; i++) { values = r.values; r = driveJoints(p, { servo1: { angle: 90, powered: true } }, values, dt); }
  assert.equal(r.values.hinge, 90);
  assert.deepEqual(r.moving, {}, "it stops when it gets there");
  // Commanded past the joint's mechanical limit: it stops at the limit.
  assert.equal(jointTarget(j, 170), 100);
  // Mapping: servo at 90° means lid shut, and the lid opens as the angle falls.
  assert.equal(jointTarget({ ...j, drive: { studioPartId: "servo1", kind: "servo-angle", servoAt0: 90, sign: -1 } }, 0), 90);
  // No power: the joint stays where it is, whatever the code commands.
  const still = driveJoints(p, { servo1: { angle: 0, powered: false } }, { hinge: 45 }, dt);
  assert.equal(still.values.hinge, 45);
});
