import { test } from "node:test";
import assert from "node:assert/strict";
import { KIT_BY_ID } from "../../src/lib/robot-kits";
import { robotSketch } from "../../src/lib/robot-arena";
import { createUno, motorSpeed, servoAngle, type Uno } from "../../src/lib/uno-core";
import { compileSketch, TOOLCHAIN } from "./helpers/avr-compile";

// Each robot's own downloadable sketch, compiled with AVR GCC, running on an emulated ATmega328P:
// set the sensors as the arena would, and check what the motor driver and servos are told to do.
// This is the robots' real code, not a model of it; it is still an emulation, not a physical robot.

const skip = !TOOLCHAIN && "set TOOLCHAIN_DIR to compile and run the sketches";
async function uno(sketch: string) { return createUno((await compileSketch(sketch)).hex); }
/** Left and right wheel commands (−1..1) from IN1–IN4, scaled by ENA/ENB when given. */
function wheels(u: Uno, ms: number, ena?: number, enb?: number) {
  const s = u.run(ms);
  return { left: motorSpeed(s, 4, 5, ena), right: motorSpeed(s, 6, 7, enb), step: s };
}
const near = (a: number, b: number, tol = 0.08) => Math.abs(a - b) <= tol;

test("line follower: line under the left sensor turns left, under the right turns right", { skip }, async () => {
  const u = await uno(KIT_BY_ID["line-follower"].sketch);
  u.setDigital(2, true); u.setDigital(3, false);
  let w = wheels(u, 50); w = wheels(u, 50);
  assert.ok(near(w.left, 0) && near(w.right, 1), `left turn: ${JSON.stringify([w.left, w.right])}`);
  u.setDigital(2, false); u.setDigital(3, true);
  wheels(u, 20); w = wheels(u, 50);
  assert.ok(near(w.left, 1) && near(w.right, 0), `right turn: ${JSON.stringify([w.left, w.right])}`);
});

test("PID line follower: centred on the line, both wheels run at the cruising speed (PWM 160)", { skip }, async () => {
  const u = await uno(KIT_BY_ID["pid-line-follower"].sketch);
  u.setDigital(2, false); u.setDigital(3, true); u.setDigital(8, false);
  wheels(u, 100);
  const w = wheels(u, 100, 9, 10);
  assert.ok(near(w.left, 160 / 255, 0.05) && near(w.right, 160 / 255, 0.05), `cruise: ${JSON.stringify([w.left, w.right])}`);
});

test("light seeker: brighter on the left turns left; light ahead drives straight", { skip }, async () => {
  const u = await uno(KIT_BY_ID["light-seeker"].sketch);
  u.setAnalog(0, 4.0); u.setAnalog(1, 1.0);
  wheels(u, 50);
  let w = wheels(u, 100);
  assert.ok(w.left < w.right, `turn left: ${JSON.stringify([w.left, w.right])}`);
  u.setAnalog(0, 2.0); u.setAnalog(1, 2.0);
  wheels(u, 50); w = wheels(u, 100);
  assert.ok(near(w.left, 1) && near(w.right, 1), `straight: ${JSON.stringify([w.left, w.right])}`);
});

test("Bluetooth car: 'F' over the HC-05 drives forward, 'L' spins left, 'S' stops", { skip }, async () => {
  const u = await uno(KIT_BY_ID["bluetooth-car"].sketch);
  u.setDigital(10, true);           // HC-05 TX idles HIGH
  wheels(u, 50);
  u.sendSerialToPin(10, "F"); wheels(u, 20);
  let w = wheels(u, 50);
  assert.ok(near(w.left, 1) && near(w.right, 1), `forward: ${JSON.stringify([w.left, w.right])}`);
  u.sendSerialToPin(10, "L"); wheels(u, 20); w = wheels(u, 50);
  assert.ok(near(w.left, -1) && near(w.right, 1), `spin left: ${JSON.stringify([w.left, w.right])}`);
  u.sendSerialToPin(10, "S"); wheels(u, 20); w = wheels(u, 50);
  assert.ok(near(w.left, 0) && near(w.right, 0), `stop: ${JSON.stringify([w.left, w.right])}`);
});

test("sumo: waits the 5 s start delay, then charges an opponent 50 cm ahead and backs off the white edge", { skip }, async () => {
  const u = await uno(KIT_BY_ID["sumo"].sketch);
  u.setDigital(2, true); u.setDigital(3, true);   // HIGH = black ring under both edge sensors
  u.setUltrasonic(8, 9, 50);
  let w = wheels(u, 1000);
  assert.ok(near(w.left, 0) && near(w.right, 0), `waiting: ${JSON.stringify([w.left, w.right])}`);
  wheels(u, 4300);
  w = wheels(u, 200);
  assert.ok(w.left > 0.9 && w.right > 0.9, `charging: ${JSON.stringify([w.left, w.right])}`);
  u.setUltrasonic(8, 9, null); u.setDigital(2, false);   // white edge under the left sensor
  w = wheels(u, 120);
  assert.ok(w.left < 0 && w.right < 0, `backing off: ${JSON.stringify([w.left, w.right])}`);
});

test("obstacle robot: drives on with nothing ahead, stops driving forward when a block is 10 cm away", { skip }, async () => {
  const u = await uno(robotSketch(25));
  u.setUltrasonic(9, 8, 120);
  wheels(u, 200);
  let w = wheels(u, 200);
  assert.ok(near(w.left, 1) && near(w.right, 1), `clear: ${JSON.stringify([w.left, w.right])}`);
  u.setUltrasonic(9, 8, 10);
  wheels(u, 150); w = wheels(u, 150);
  assert.ok(!(w.left > 0.5 && w.right > 0.5), `blocked: ${JSON.stringify([w.left, w.right])}`);
});

test("robotic arm: servos hold 90° with the sticks centred; pushing the left stick turns the base", { skip }, async () => {
  const u = await uno(KIT_BY_ID["robot-arm"].sketch);
  for (let ch = 0; ch < 4; ch++) u.setAnalog(ch, 2.5);
  const s = u.run(200);
  for (const pin of [3, 5, 6, 9]) {
    const a = servoAngle(s.pulseUs[pin]);
    assert.ok(a !== null && Math.abs(a - 90) <= 3, `servo on D${pin}: ${a}`);
  }
  u.setAnalog(0, 5);
  const after = servoAngle(u.run(600).pulseUs[3])!;
  assert.ok(Math.abs(after - 90) >= 20, `base moved: ${after}`);
});
