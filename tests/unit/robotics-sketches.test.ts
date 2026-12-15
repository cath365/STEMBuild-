import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import RAPIER from "@dimforge/rapier2d-compat";
import { Arena, arenaWalls } from "../../src/lib/robotics/arena";
import { drivenPoses, findRobot, type Meshes } from "../../src/lib/robotics/robot";
import { lineCarProject, robotCarProject } from "../../src/lib/robotics/robot-car";
import { Referee } from "../../src/lib/robotics/referee";
import { judgeDrive, type DriveStep } from "../../src/lib/workshop/scenarios";
import { fromLine, lineReadings } from "../../src/lib/robotics/track";
import { buildNets, IDLE_BOARD, simulate } from "../../src/lib/studio/circuit";
import { createUno } from "../../src/lib/uno-core";
import { evaluatePart, type Kernel } from "../../src/lib/workshop/cad";
import { posedBodies } from "../../src/lib/workshop/kinematics";
import type { WorkshopProject } from "../../src/lib/workshop/project";
import { sceneOf, sonarReadings } from "../../src/lib/workshop/run";
import { compileSketch, TOOLCHAIN } from "./helpers/avr-compile";

// The ready-made robots, whole: their own sketch compiled by AVR GCC runs on an emulated ATmega328P; the
// circuit decides from its pins how the motors are driven; the physics moves the robot; the sensors read
// the arena where the robot then is. Needs TOOLCHAIN_DIR (see helpers/avr-compile.ts).

const skip = !TOOLCHAIN && "set TOOLCHAIN_DIR to compile and run the sketches";
let kernel: Kernel;
before(async () => { const w = await Module(); w.setup(); kernel = w as unknown as Kernel; await RAPIER.init(); });

type Seen = { t: number; cm: number | null; black: boolean[]; touching: string[]; x: number; y: number; turned: number; serial: string };
/** Runs a project for `seconds` of its own time; `turn` starts it turned by that many radians. Stops early when `until` says so. */
async function drive(p: WorkshopProject, seconds: number, { turn = 0, frame = 20, until }: { turn?: number; frame?: number; until?: (s: Seen) => boolean } = {}) {
  const meshes: Meshes = Object.fromEntries(p.parts.map((q) => [q.id, { result: evaluatePart(kernel, q) }]));
  const found = findRobot(p, meshes); assert.deepEqual(found.problems, []);
  const robot = found.robot!, size = p.arena!.size, rest = posedBodies(p), arena = new Arena(RAPIER, p, robot, meshes, size);
  const u = createUno((await compileSketch(p.circuit.code)).hex);
  const others: WorkshopProject = { ...p, bodies: p.bodies.filter((b) => !robot.bodies.has(b.id)) };   // the robot's own parts are behind its sensor
  const irs = p.circuit.parts.filter((x) => x.type === "line-sensor").map((x) => x.id);
  if (turn) { arena.step(Object.fromEntries(robot.spec.wheels.map((w) => [w.motor, { duty: (w.y > 0 ? -1 : 1) * w.sign * Math.sign(turn), brake: 0, volts: 6, battery: null, via: "l298n" as const }])), Math.abs(turn)); arena.step({}, 0.5); }
  const log: Seen[] = [];
  for (let t = 0; t < seconds; t += frame / 1000) {
    const poses = drivenPoses(rest, robot, arena.motion(), arena.moved());
    const sonar = Object.values(sonarReadings(p, [...sceneOf(others, poses, meshes), ...arenaWalls(size)], poses))[0] ?? null;
    const lines = lineReadings(p, poses, size, !!p.arena!.line);
    const doc = { ...p.circuit, parts: p.circuit.parts.map((x) => (x.type === "ultrasonic" ? { ...x, props: { ...x.props, distance: sonar!.cm } } : lines[x.id] ? { ...x, props: { ...x.props, black: lines[x.id].black } } : x)) };
    const nets = buildNets(doc);
    const board = (duty: number[]) => ({ ...IDLE_BOARD, duty: IDLE_BOARD.duty.map((_, i) => duty[i] ?? 0), mode: IDLE_BOARD.mode.map((m, i) => (i >= 4 && i <= 7 || i === 9 || i === 10 ? ("output" as const) : m)) });
    const now = simulate(doc, nets, board([]));
    for (const [pin, high] of Object.entries(now.digitalInputs)) u.setDigital(Number(pin), high);
    const link = now.ultrasonic[0];
    if (link) u.setUltrasonic(link.trigPin, link.echoPin, link.distanceCm);
    const step = u.run(frame), views = simulate(doc, nets, board(step.duty)).views;
    arena.step(Object.fromEntries(p.circuit.parts.filter((x) => x.type === "dc-motor").map((x) => [x.id, views[x.id].drive!])), frame / 1000);
    const m = arena.motion();
    log.push({ t, cm: sonar?.cm ?? null, black: irs.map((id) => lines[id].black), touching: arena.reading().touching, x: m.cx + m.dx, y: m.cy + m.dy, turned: m.turn, serial: step.serial });
    if (until?.(log[log.length - 1])) break;
  }
  arena.dispose();
  return log;
}
const far = (log: Seen[]) => Math.max(...log.map((s) => Math.hypot(s.x - log[0].x, s.y - log[0].y)));

test("the ready-made car drives round its boxes for two minutes without touching anything", { skip }, async () => {
  for (const turn of [0, 0.2]) {
    const log = await drive(robotCarProject(), 120, { turn });
    const hit = log.find((s) => s.touching.length);
    assert.equal(hit, undefined, `started turned by ${turn}: touched ${hit?.touching} after ${hit?.t.toFixed(1)} s`);
    const squares = new Set(log.map((s) => `${Math.floor(s.x / 200)},${Math.floor(s.y / 200)}`));
    assert.ok(far(log) > 300 && squares.size >= 8, `it really goes somewhere: ${far(log).toFixed(0)} mm away, ${squares.size} squares of 20 cm`);
    assert.ok(Math.min(...log.map((s) => s.cm!)) < 30, "it met something on the way");
    assert.match(log.map((s) => s.serial).join(""), /clear, drive[\s\S]*something near, turn/);
  }
});

test("the ready-made test tells a good program from a bad one, on a fast and on a slow computer", { skip }, async () => {
  const p = robotCarProject(), blind: WorkshopProject = { ...p, circuit: { ...p.circuit, code: p.circuit.code.replace("NEAR_CM = 30", "NEAR_CM = 1") } };
  const [reach, clean] = p.tests[0].steps as DriveStep[];
  for (const frame of [17, 50]) for (const q of [p, blind]) {
    const r = new Referee(); r.start(p.arena!.goal!);
    let at: ReturnType<typeof judgeDrive> = null;
    await drive(q, 91, { frame, until: (s) => { r.see({ t: s.t, x: s.x, y: s.y, touched: s.touching, line: null }); at = judgeDrive(reach, r.journey(), 0, String); return !!at; } });
    const touch = judgeDrive(clean, r.journey(), at!.at, String)!, said = `frames of ${frame} ms, ${q === p ? "good" : "blind"}: ${at!.observed}; ${touch.observed}`;
    assert.equal(at!.ok && touch.ok, q === p, said);
  }
});

test("the line-following car goes right round the line on both its sensors' word", { skip }, async () => {
  const p = lineCarProject();
  let round = 0, last: number | null = null, worst = 0;
  const log = await drive(p, 90, { frame: 5, until: (s) => {
    const f = fromLine(s.x, s.y, 2000); worst = Math.max(worst, f.mm);
    if (last !== null) { let d = f.round - last; if (d > 0.5) d -= 1; if (d < -0.5) d += 1; round += d; } last = f.round;
    return Math.abs(round) >= 1;
  } });
  assert.ok(Math.abs(round) >= 1, `went ${(round * 100).toFixed(0)}% of the way round in ${log.length / 200} s, ${worst.toFixed(0)} mm off at worst`);
  assert.ok(worst < 80, `${worst.toFixed(0)} mm from the line at worst`);
  for (const i of [0, 1]) assert.ok(log.some((s) => s.black[i]) && log.some((s) => !s.black[i]), "both sensors saw line and floor");
});

test("a fault shows as the fault it is: no echo wire, a motor the wrong way round, a wrong pin in the code", { skip }, async () => {
  const car = robotCarProject(), sonar = car.circuit.parts.find((x) => x.type === "ultrasonic")!.id;
  const cut: WorkshopProject = { ...car, circuit: { ...car.circuit, wires: car.circuit.wires.filter((w) => w.a !== `${sonar}:echo` && w.b !== `${sonar}:echo`) } };
  const noEcho = await drive(cut, 3);
  assert.ok(far(noEcho) < 1, "without its sensor it stays where it is"); assert.match(noEcho.map((s) => s.serial).join(""), /No echo: check the sensor's wires/);

  const wrongPin = await drive({ ...car, circuit: { ...car.circuit, code: car.circuit.code.replace("ECHO = 8", "ECHO = 10") } }, 3);
  assert.ok(far(wrongPin) < 1); assert.match(wrongPin.map((s) => s.serial).join(""), /No echo/);

  // A plain "both forwards" sketch: right as built, but with the right motor's two wires swapped it spins on the spot.
  const ahead = (p: WorkshopProject): WorkshopProject => ({ ...p, circuit: { ...p.circuit, code: "void setup() { for (int p = 4; p <= 7; p++) pinMode(p, OUTPUT); digitalWrite(4, HIGH); digitalWrite(6, HIGH); }\nvoid loop() {}\n" } });
  const right = car.circuit.wires.filter((w) => /:out[34]$/.test(w.a) || /:out[34]$/.test(w.b));
  const other = (e: string) => e.replace(/:(plus|minus)$/, (_, q) => (q === "plus" ? ":minus" : ":plus"));
  const swapped: WorkshopProject = { ...car, circuit: { ...car.circuit, wires: car.circuit.wires.map((w) => (right.includes(w) ? { ...w, a: other(w.a), b: other(w.b) } : w)) } };
  const good = await drive(ahead(car), 1), bad = await drive(ahead(swapped), 1);
  assert.ok(far(good) > 300 && Math.abs(good.at(-1)!.turned) < 0.05, "as built it drives straight on");
  assert.ok(Math.max(...bad.map((s) => Math.abs(s.turned))) > 1.5 && far(bad) < 110, `with one motor reversed it turns on the spot (its centre of mass, 45 mm from the axle, goes round a 90 mm circle): ${far(bad).toFixed(0)} mm`);
});
