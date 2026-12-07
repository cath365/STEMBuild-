import test from "node:test";
import assert from "node:assert/strict";
import { ARM, CUP, KIT_BY_ID, LINE_START, RING, ROBOT_KITS, TRACK, armStart, armTip, canJoin, checkKitWiring, edgeSensors, lineError, onLine, pidStart, sonarCm, stepArm, stepLightSeeker, stepLineFollower, stepPidFollower, stepRemote, stepSumo, sumoStart, type ArmState, type Pose } from "../../src/lib/robot-kits";

test("every kit is consistent: connections use real pins, and the full wiring passes", () => {
  for (const kit of ROBOT_KITS) {
    const pins = new Set(kit.parts.flatMap((p) => p.pins.map((pin) => `${p.id}:${pin}`)));
    for (const c of kit.connections) { assert.ok(pins.has(c.a), `${kit.id}: ${c.a}`); assert.ok(pins.has(c.b), `${kit.id}: ${c.b}`); assert.ok(c.why.length > 10); }
    assert.ok(checkKitWiring(kit, kit.connections).ok, kit.id);
    assert.equal(checkKitWiring(kit, []).next, kit.connections[0]);
    // Every pin that appears in the kit's sketch is wired.
    for (const pin of kit.sketch.match(/\b(?:IN\d|LEFT_SENSOR|RIGHT_SENSOR)\s*=\s*(\d+)/g) ?? []) assert.ok(kit.connections.some((c) => c.a === `uno:D${pin.split("=")[1].trim()}` || c.b === `uno:D${pin.split("=")[1].trim()}`), `${kit.id}: ${pin}`);
  }
});

test("wrong wires are refused and explained; equivalent ground wiring is accepted", () => {
  const kit = KIT_BY_ID["line-follower"];
  assert.equal(canJoin(kit, "uno:5V", "uno:GND"), false);
  assert.equal(canJoin(kit, "battery:+", "uno:5V"), false, "motor battery must not feed the Uno 5V");
  assert.equal(canJoin(kit, "uno:D2", "irR:OUT"), false, "sensors swapped");
  assert.equal(canJoin(kit, "irL:GND", "driver:GND"), true, "all grounds are one net");
  const partial = checkKitWiring(kit, [{ a: "uno:5V", b: "irL:VCC" }, { a: "uno:D2", b: "irR:OUT" }]);
  assert.equal(partial.ok, false);
  assert.equal(partial.wrong.length, 1);
});

test("line follower stays on the track and completes laps", () => {
  let pose: Pose = { ...LINE_START }, travelled = 0, laps = 0, worst = 0;
  for (let t = 0; t < 90; t += 0.02) {
    const f = stepLineFollower(pose, 0.02, travelled);
    pose = f.pose; travelled = f.travelled; laps = f.laps ?? 0;
    // Distance from the robot's centre to the ellipse, approximately.
    const k = Math.hypot(pose.x / TRACK.rx, pose.z / TRACK.rz);
    worst = Math.max(worst, Math.abs(k - 1) * Math.min(TRACK.rx, TRACK.rz));
  }
  assert.ok(laps >= 2, `laps ${laps}`);
  assert.ok(worst < 12, `strayed ${worst.toFixed(1)} cm from the line`);
  assert.ok(onLine(LINE_START.x, LINE_START.z));
});

test("light seeker drives to the light from anywhere in front, and stops there", () => {
  for (const light of [{ x: 60, z: -60 }, { x: -50, z: 20 }, { x: 0, z: -70 }, { x: -85, z: -85 }, { x: 80, z: 80 }]) {
    let pose: Pose = { x: 0, z: 60, heading: Math.PI };
    let status = "";
    for (let t = 0; t < 40 && !status.startsWith("Reached"); t += 0.02) { const f = stepLightSeeker(pose, light, 0.02); pose = f.pose; status = f.status; }
    assert.match(status, /Reached the light/, `light at ${JSON.stringify(light)}`);
    assert.ok(Math.hypot(pose.x - light.x, pose.z - light.z) < 60, `stops within about half a metre of the light (${Math.hypot(pose.x - light.x, pose.z - light.z).toFixed(0)} cm)`);
  }
});

test("remote car follows commands and stops at walls", () => {
  let pose: Pose = { x: 0, z: 0, heading: 0 };
  for (let i = 0; i < 50; i++) pose = stepRemote(pose, "F", 0.02).pose;
  assert.ok(pose.z > 15 && Math.abs(pose.x) < 1e-6, "forward along +z");
  const before = pose.heading;
  pose = stepRemote(pose, "L", 0.1).pose;
  assert.ok(pose.heading > before, "L turns left");
  let last = stepRemote(pose, "F", 0.02);
  for (let i = 0; i < 2000; i++) last = stepRemote(last.pose, "F", 0.02);
  assert.match(last.status, /Bumped the wall/);
  assert.ok(Math.abs(last.pose.x) <= 92 && Math.abs(last.pose.z) <= 92);
});

const offTrack = (pose: Pose) => Math.abs(Math.hypot(pose.x / TRACK.rx, pose.z / TRACK.rz) - 1) * Math.min(TRACK.rx, TRACK.rz);

test("PID line follower: the error follows the sketch, and it laps more smoothly than the two-sensor robot", () => {
  assert.equal(lineError(false, true, false, 0), 0);
  assert.equal(lineError(true, true, false, 0), -1);
  assert.equal(lineError(false, false, true, 0), 2);
  assert.equal(lineError(false, false, false, -1), -3, "lost: keep turning the way it went");
  let state = pidStart(), worst = 0, laps = 0;
  for (let t = 0; t < 90; t += 0.02) { const f = stepPidFollower(state, 0.02); state = f.state; laps = f.laps ?? 0; worst = Math.max(worst, offTrack(state.pose)); }
  assert.ok(laps >= 2, `laps ${laps}`);
  assert.ok(worst < 5, `stays within ${worst.toFixed(1)} cm of the line`);
  let pose: Pose = { ...LINE_START }, travelled = 0, bangWorst = 0;
  for (let t = 0; t < 90; t += 0.02) { const f = stepLineFollower(pose, 0.02, travelled); pose = f.pose; travelled = f.travelled; bangWorst = Math.max(bangWorst, offTrack(pose)); }
  assert.ok(worst < bangWorst, `PID ${worst.toFixed(1)} cm vs on/off ${bangWorst.toFixed(1)} cm`);
});

test("sumo robot waits 5 s, finds the opponent wherever it is and pushes it out without leaving the ring", () => {
  assert.equal(sonarCm({ x: 0, z: 0, heading: 0 }, { x: 0, z: 40 }), 18, "40 cm ahead, minus the sensor offset and the opponent's half-width");
  assert.equal(sonarCm({ x: 0, z: 0, heading: 0 }, { x: 40, z: 0 }), 999, "outside the beam: no echo");
  assert.deepEqual(edgeSensors({ x: 0, z: 0, heading: 0 }), { left: false, right: false });
  assert.deepEqual(edgeSensors({ x: 0, z: RING.r - 8, heading: 0 }), { left: true, right: true }, "facing the edge");
  for (const opponent of [{ x: 0, z: -25 }, { x: 40, z: 10 }, { x: -50, z: -30 }, { x: 10, z: 65 }, { x: -60, z: 30 }]) {
    let state = sumoStart(opponent);
    let first = stepSumo(state, 0.02);
    assert.match(first.status, /waiting/);
    for (let t = 0; t < 60 && !state.outcome; t += 0.02) { first = stepSumo(state, 0.02); state = first.state; assert.ok(state.time > 5 || (first.left === 0 && first.right === 0), "no moving before 5 s"); }
    assert.equal(state.outcome, "won", `opponent at ${JSON.stringify(opponent)}`);
    assert.ok(Math.hypot(state.pose.x, state.pose.z) <= RING.r, "the robot stayed in the ring");
  }
});

test("robotic arm: joints move 1° per 15 ms within limits, the gripper cannot go through the table, and a pick-and-place works", () => {
  let state: ArmState = armStart();
  const hold = (joint: number, target: number) => {
    for (let i = 0; i < 400 && state.angles[joint] !== target; i++) {
      const sticks = [0, 0, 0, 0]; sticks[joint] = Math.sign(target - state.angles[joint]);
      state = stepArm(state, sticks, 0.015).state;
    }
  };
  const once = stepArm(armStart(), [1, 0, 0, 0], 0.15).state;
  assert.equal(once.angles[0], 100, "0.15 s of holding = 10°");
  hold(1, 180);
  assert.equal(state.angles[1], ARM.highest[1], "the shoulder stops at its limit");
  state = armStart();
  hold(2, 0);
  assert.ok(armTip(state.angles).y >= 0.5, "the gripper stops at the table");

  state = armStart();
  hold(0, 135); hold(2, 87); hold(1, 30);                // reach down around the block
  assert.ok(armTip(state.angles).y < 3);
  hold(3, 20);                                           // close the jaws
  assert.equal(state.block.held, true, "the block is gripped");
  hold(1, 50); hold(0, 45);                              // lift and swing over the cup
  assert.ok(state.block.held && Math.abs(state.block.yaw - CUP.yaw) < 1);
  hold(3, 90);                                           // open
  assert.equal(state.delivered, true);
  assert.equal(state.block.held, false);
  // Closing the jaws away from the block grips nothing.
  state = armStart(); hold(3, 20);
  assert.equal(state.block.held, false);
});
