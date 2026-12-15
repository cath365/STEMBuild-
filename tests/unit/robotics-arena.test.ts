import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import RAPIER from "@dimforge/rapier2d-compat";
import { Arena, ARENA, arenaWalls } from "../../src/lib/robotics/arena";
import { drivenPoses, findRobot, type Meshes, type Robot } from "../../src/lib/robotics/robot";
import { robotCarProject } from "../../src/lib/robotics/robot-car";
import { buildNets, IDLE_BOARD, simulate } from "../../src/lib/studio/circuit";
import { evaluatePart, type Kernel } from "../../src/lib/workshop/cad";
import { posedBodies } from "../../src/lib/workshop/kinematics";
import { parseProject, type WorkshopProject } from "../../src/lib/workshop/project";
import { sceneOf, sonarReadings } from "../../src/lib/workshop/run";
import { electricalIssues } from "../../src/lib/workshop/wiring";

let car: WorkshopProject, meshes: Meshes, robot: Robot;
before(async () => {
  const w = await Module(); w.setup(); await RAPIER.init();
  car = robotCarProject();
  meshes = Object.fromEntries(car.parts.map((p) => [p.id, { result: evaluatePart(w as unknown as Kernel, p) }]));
  const found = findRobot(car, meshes);
  assert.deepEqual(found.problems, []);
  robot = found.robot!;
});
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
/** How the circuit drives the motors when the sketch sets D4–D7. */
const drives = (p: WorkshopProject, pins: number[]) => {
  const v = simulate(p.circuit, buildNets(p.circuit), { ...IDLE_BOARD, duty: IDLE_BOARD.duty.map((_, i) => pins[i - 4] ?? 0), mode: IDLE_BOARD.mode.map((m, i) => (i >= 4 && i <= 7 ? "output" : m)) }).views;
  return Object.fromEntries(p.circuit.parts.filter((x) => x.type === "dc-motor").map((x) => [x.id, v[x.id].drive!]));
};
const without = (p: WorkshopProject, keep: (b: WorkshopProject["bodies"][number]) => boolean): WorkshopProject => ({ ...p, bodies: p.bodies.filter(keep) });
const noBoxes = () => without(car, (b) => !(b.kind === "stock" && b.stockId === "test-object"));
const FORWARD = [1, 0, 1, 0];

test("the ready-made robot car: wired without faults, saved and reopened with its arena, about half a kilogram", () => {
  assert.deepEqual(electricalIssues(car).filter((i) => i.level !== "info").map((i) => i.message), []);
  const back = parseProject(JSON.parse(JSON.stringify(car)))!;
  assert.deepEqual([back.bodies.length, back.joints.length, back.circuit.wires.length, back.arena!.size], [car.bodies.length, car.joints.length, car.circuit.wires.length, ARENA.normal]);
  assert.equal(parseProject({ ...JSON.parse(JSON.stringify(car)), arena: { size: 1e9 } })!.arena, undefined, "a nonsense arena is dropped");
  // Bought parts by hand: Uno 25 + L298N 30 + sensor 9 + battery 110 + motors 61.2 + wheels 70 + caster 10 = 315.2 g, plus the printed ones.
  const printed = car.bodies.reduce((a, b) => a + (b.kind === "custom" ? (meshes[b.partId]!.result!.volume ?? 0) * 1.24e-3 : 0), 0);
  near(robot.massG, 315.2 + printed, 0.1, "weight"); assert.ok(robot.massG > 350 && robot.massG < 600, `${robot.massG} g`);
  assert.deepEqual(robot.guessed, []);
  near(Math.hypot(robot.spec.wheels[0].x - robot.spec.wheels[1].x, robot.spec.wheels[0].y - robot.spec.wheels[1].y), 0.1479, 0.001, "wheels 148 mm apart, as in the CAD");
  assert.equal([...robot.bodies].length, noBoxes().bodies.length, "the boxes are not part of the robot");
});

test("IN1 and IN3 HIGH drive it straight ahead, towards its sensor, until the wall stops it and stalls the motors", () => {
  const p = noBoxes(), a = new Arena(RAPIER, p, robot, meshes, 2000), d = drives(p, FORWARD);
  a.step(d, 1);
  const run = a.reading(), at = a.motion();
  assert.ok(run.speed > 0.4 && run.speed < 0.6, `cruising at ${run.speed} m/s`);
  near(at.dx, 0, 3, "straight"); assert.ok(at.dy > 300, "towards +Y, where the sensor looks");
  assert.deepEqual(run.touching, []);
  a.step(d, 4);
  const end = a.reading(), m = a.motion(), front = Math.max(...robot.outline.flatMap((o) => o.points.map((q) => q[1])));
  near(front + m.dy, 1000, 1, "its front edge is against the wall at 1 m");
  assert.deepEqual(end.touching, ["arena wall"]); near(end.speed, 0, 0.01, "stopped");
  for (const x of Object.values(end.amps)) near(Math.abs(x), 0.681, 0.025, "stall current by hand (the wheels creep a few rpm in the simulation)");
  a.dispose();
});

test("one motor's leads swapped: the robot turns round instead of going straight, as a real one would", () => {
  const p = structuredClone(noBoxes()), id = p.circuit.parts.find((x) => x.type === "dc-motor")!.id;
  for (const w of p.circuit.wires) { if (w.b === `${id}:plus`) w.b = `${id}:minus`; else if (w.b === `${id}:minus`) w.b = `${id}:plus`; }
  const a = new Arena(RAPIER, p, robot, meshes, 2000); a.step(drives(p, FORWARD), 2);
  const m = a.motion(); assert.ok(Math.abs(a.reading().turn) > 4, `turning at ${a.reading().turn} rad/s`); assert.ok(Math.hypot(m.dx, m.dy) < 120, "and got nowhere"); a.dispose();
});

test("a cardboard box in the way is pushed along and slows the robot; a fixed part is not", () => {
  const block = (stockId: string): WorkshopProject => ({ ...noBoxes(), bodies: [...noBoxes().bodies, { id: "X", kind: "stock", stockId, name: "X", t: { pos: [-30, 250, 0], rot: [0, 0, 0] } }] });
  const box = new Arena(RAPIER, block("test-object"), robot, meshes, 4000), free = new Arena(RAPIER, noBoxes(), robot, meshes, 4000), d = drives(noBoxes(), FORWARD);
  box.step(d, 2.5); free.step(d, 2.5);
  assert.ok(box.moved().X.dy > 400, "the box moved"); assert.deepEqual(box.reading().touching, ["X"]);
  assert.ok(box.reading().speed < free.reading().speed - 0.005, "pushing costs speed");
  const wall = new Arena(RAPIER, block("l298n"), robot, meshes, 4000); wall.step(d, 2.5);
  near(wall.reading().speed, 0, 0.01, "stopped by a fixed part"); assert.deepEqual(wall.moved(), {});
  for (const a of [box, free, wall]) a.dispose();
});

test("the sensor measures the arena as the robot moves", () => {
  const p = noBoxes(), a = new Arena(RAPIER, p, robot, meshes, 2000), rest = posedBodies(p), id = p.circuit.parts.find((x) => x.type === "ultrasonic")!.id;
  const read = () => { const poses = drivenPoses(rest, robot, a.motion(), a.moved()); return sonarReadings(p, [...sceneOf(p, poses, meshes as never), ...arenaWalls(2000)], poses)[id]; };
  // The transducers look out 15.2 mm up the module, which stands at y = 82.9: 98.1 mm, so the wall at 1000 mm is 90.2 cm away.
  near(read().cm, 90.2, 0.1, "at the start"); assert.equal(read().hit, "arena wall");
  a.step(drives(p, FORWARD), 1);
  near(read().cm, 90.2 - a.motion().dy / 10, 0.3, "closer by as much as it drove"); a.dispose();
});

test("what stops a robot from driving is explained", () => {
  const says = (p: WorkshopProject, words: RegExp) => { const r = findRobot(p, meshes); assert.equal(r.robot, null); assert.ok(r.problems.some((t) => words.test(t)), `${words}: ${r.problems}`); };
  says(without(car, (b) => !(b.kind === "stock" && b.stockId === "kit-caster")), /tip over.*caster/);
  says({ ...car, joints: car.joints.map((j) => ({ ...j, drive: undefined })) }, /No wheel is driven/);
  const bat = car.bodies.find((b) => b.kind === "stock" && b.stockId === "kit-battery")!;
  says({ ...car, joints: car.joints.filter((j) => j.child !== bat.id) }, /not fastened/);
});

test("a touch is remembered even when the robot is clear again before anyone looks", () => {
  const p = noBoxes(), a = new Arena(RAPIER, p, robot, meshes, 2000), ahead = drives(p, FORWARD), back = drives(p, [0, 1, 0, 1]);
  a.step(ahead, 0.5); assert.deepEqual([...a.takeTouched()], [], "driving free");
  a.step(ahead, 4); a.step(back, 1.5);
  assert.deepEqual(a.reading().touching, [], "it has backed away from the wall");
  assert.deepEqual([...a.takeTouched()], ["arena wall"]); assert.deepEqual([...a.takeTouched()], [], "told once");
  a.dispose();
});
