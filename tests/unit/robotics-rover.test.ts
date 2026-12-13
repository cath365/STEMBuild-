import { test } from "node:test";
import assert from "node:assert/strict";
import { stepMotors, TT_MOTOR, type MotorDrive } from "../../src/lib/robotics/drivetrain";
import { G, restingRover, stepRover, supportLoads, type RoverSpec, type RoverState } from "../../src/lib/robotics/rover";

// A small robot car: 0.5 kg, 65 mm wheels 140 mm apart, 30 mm behind the centre of mass; caster 60 mm in front.
const car: RoverSpec = { mass: 0.5, yawInertia: 0.0015, wheelRadius: 0.0325, wheels: [{ motor: "L", x: -0.03, y: 0.07, sign: 1 }, { motor: "R", x: -0.03, y: -0.07, sign: -1 }], caster: { x: 0.06, y: 0 }, tyreGrip: 0.7, casterDrag: 0.15 };
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const go = (l: number, r: number, brake = 0): Record<string, MotorDrive> => ({ L: { duty: l, brake, volts: 6, battery: "b", via: "l298n" }, R: { duty: -r, brake, volts: 6, battery: "b", via: "l298n" } });
const run = (s: RoverSpec, st: RoverState, d: Record<string, MotorDrive>, secs: number, each?: (st: RoverState) => RoverState) => { let out = { state: st, reading: undefined as never as ReturnType<typeof stepRover>["reading"] }; for (let i = 0; i < Math.round(secs * 1000); i++) { out = stepRover(s, out.state, d, 0.001); if (each) out.state = each(out.state); } return out; };
const forward = (s: RoverState) => s.vx * Math.cos(s.heading) + s.vy * Math.sin(s.heading);

test("weight on the wheels and caster: 2/3 and 1/3, by taking moments", () => {
  const [l, r, c] = supportLoads(car)!;
  near(l + r, (0.5 * G * 2) / 3, 1e-9, "axle"); near(l, r, 1e-9, "left = right"); near(c, (0.5 * G) / 3, 1e-9, "caster");
  assert.equal(supportLoads({ ...car, caster: { x: -0.06, y: 0 } }), null, "everything behind the centre of mass: it tips");
});

test("straight line: the speed where the motors' push equals the caster's drag", () => {
  const { state, reading } = run(car, restingRover(), go(1, 1), 3);
  // Caster drag 0.15 × 1.635 N = 0.245 N; half of it at each 32.5 mm wheel is 0.00399 N·m.
  const load = (0.15 * 0.5 * G) / 3 / 2 * 0.0325;
  const d = go(1, 1); const free = stepMotors(d, stepMotors(d, {}, 2, { L: load, R: -load }).motors, 0.01, { L: load, R: -load }).motors.L.w;
  near(forward(state), free * 0.0325, 1e-4, "speed");
  near(state.y, 0, 1e-6, "it goes straight"); near(state.heading, 0, 1e-6, "and does not turn");
  near(reading.amps.L, 0.16 + load / TT_MOTOR.kt, 1e-3, "current: friction plus the load's share");
  assert.ok(reading.slip.L < 1e-4, "the tyres roll, not slide");
});

test("turning: the circle is the one the two wheel speeds give, and spinning on the spot stays on the spot", () => {
  const { state } = run(car, restingRover(), go(0.6, 1), 4);
  const vl = state.wheels.L * 0.0325, vr = -state.wheels.R * 0.0325;
  assert.ok(vr > vl && vl > 0);
  near(state.turn, (vr - vl) / 0.14, 2e-3, "turning rate (vR − vL) / track");
  // The middle of the axle has no sideways speed: it traces a circle of radius track/2 × (vR + vL)/(vR − vL).
  const ax = state.vx * Math.cos(state.heading) + state.vy * Math.sin(state.heading);
  near(ax / state.turn, (0.14 / 2) * (vr + vl) / (vr - vl), 2e-3, "radius");
  const spin = run(car, restingRover(), go(-1, 1), 3).state;
  assert.ok(Math.abs(spin.heading) > 5, "it spins"); assert.ok(Math.hypot(spin.x, spin.y) < 0.07, "about its axle, which is 30 mm away");
});

test("coasting to a stop: the distance from energy", () => {
  const start = run(car, restingRover(), go(1, 1), 3).state, v = forward(start);
  const end = run(car, start, go(0, 0), 3).state;
  // Energy ½ m v² + 2 × ½ J w², eaten by the two gearboxes (torque / wheel radius) and the caster.
  const energy = 0.5 * 0.5 * v * v + TT_MOTOR.inertia * (v / 0.0325) ** 2;
  const force = (2 * TT_MOTOR.kt * TT_MOTOR.freeAmps) / 0.0325 + (0.15 * 0.5 * G) / 3;
  near(end.x - start.x, energy / force, 0.002, "stopping distance");
  assert.equal(Math.abs(forward(end)) < 1e-9, true, "and it stays stopped");
});

test("grip: on ice the wheels spin and the robot gains speed no faster than friction allows", () => {
  const ice = { ...car, tyreGrip: 0.05, casterDrag: 0 };
  const { state, reading } = run(ice, restingRover(), go(1, 1), 0.3);
  // a = grip × axle weight / mass = 0.05 × 2/3 × 9.81 = 0.327 m/s².
  near(forward(state), 0.327 * 0.3, 0.002, "speed after 0.3 s");
  assert.ok(reading.slip.L > 0.3, "wheelspin");
});

test("held by a wall: the motors stall with normal grip, and the wheels slip with poor grip", () => {
  const wall = (s: RoverState) => ({ ...s, vx: 0, vy: 0, turn: 0, x: 0 });
  const grip = run(car, restingRover(), go(1, 1), 1, wall);
  // Two stalled motors: each (6 − 1.4) / (4 + 0.8 × 2 + 1.15) = 0.681 A.
  near(Math.abs(grip.reading.amps.L), 0.681, 0.005, "stall current"); assert.ok(Math.abs(grip.state.wheels.L) < 0.2);
  // Stall torque 0.0305 N·m pushes 0.94 N at the tyre; grip 0.3 × 1.635 N = 0.49 N is less, so it slips.
  const poor = run({ ...car, tyreGrip: 0.3 }, restingRover(), go(1, 1), 1, wall);
  assert.ok(poor.reading.slip.L > 0.1, `slips: ${poor.reading.slip.L}`);
});

test("a robot at rest stays at rest, and the size of the step hardly matters", () => {
  const { pushes, ...rest } = run(car, restingRover(), go(0, 0), 0.1).state; assert.ok(pushes);
  assert.deepEqual(rest, { ...restingRover(), wheels: { L: 0, R: 0 } });
  const a = run(car, restingRover(), go(0.6, 1), 2).state; let b = restingRover(); for (let i = 0; i < 1000; i++) b = stepRover(car, b, go(0.6, 1), 0.002).state;
  near(Math.hypot(a.x - b.x, a.y - b.y), 0, 0.01, "1 ms and 2 ms steps end within 10 mm after 2 s");
});
