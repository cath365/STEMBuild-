import { test } from "node:test";
import assert from "node:assert/strict";
import { KEEP, Recorder, samplesCsv, type Sample } from "../../src/lib/robotics/recorder";
import { lineCarProject, robotCarProject } from "../../src/lib/robotics/robot-car";
import { ARENA } from "../../src/lib/robotics/arena";
import { fromLine, LINE_MM, linePath, lineReadings } from "../../src/lib/robotics/track";
import { posedBodies } from "../../src/lib/workshop/kinematics";
import { sketchPins, watchPins, type PinState } from "../../src/lib/workshop/pin-watch";
import { parseProject } from "../../src/lib/workshop/project";
import { electricalIssues } from "../../src/lib/workshop/wiring";

const lineCar = lineCarProject();   // making it draws every part, which is slow

test("the line: a closed loop through the robot's start, inside the arena, with bends a robot can drive", () => {
  for (const size of [1200, 2000, 4000]) {
    const p = linePath(size), n = p.length;
    assert.ok(fromLine(0, 0, size).mm < 0.01, "it runs through the starting point");
    const ahead = p.find(([, y], i) => y > 0 && i > 0 && Math.abs(p[i][0]) < 30)!; assert.ok(ahead[1] > 0, "straight on is +Y");
    assert.ok(p.every(([x, y]) => Math.abs(x) < size / 2 - 60 && Math.abs(y) < size / 2 - 60), "the robot keeps clear of the walls");
    const gaps = p.map(([x, y], i) => Math.hypot(p[(i + 1) % n][0] - x, p[(i + 1) % n][1] - y));
    assert.ok(Math.max(...gaps) < size / 80, "closed, with no jumps");
    if (size !== 2000) continue;
    const radius = p.map(([x, y], i) => { const [ax, ay] = p[(i + n - 8) % n], [bx, by] = p[(i + 8) % n]; const a = Math.hypot(x - ax, y - ay), b = Math.hypot(bx - x, by - y), c = Math.hypot(bx - ax, by - ay), area = Math.abs((x - ax) * (by - ay) - (bx - ax) * (y - ay)) / 2; return area < 1e-6 ? Infinity : (a * b * c) / (4 * area); });
    assert.ok(Math.min(...radius) > 110, `tightest bend ${Math.min(...radius).toFixed(0)} mm`);
  }
});

test("line sensors: 24 mm apart across a 19 mm line, so both see floor on the line and one sees black off it", () => {
  const p = lineCar, poses = posedBodies(p), ids = p.circuit.parts.filter((x) => x.type === "line-sensor").map((x) => x.id);
  const at = (dx: number, dz = 0) => { const q = new Map([...poses].map(([id, o]) => [id, { r: o.r, t: [o.t[0] + dx, o.t[1], o.t[2] + dz] as [number, number, number] }])); const r = lineReadings(p, q, 2000, true); return ids.map((id) => r[id]); };
  const on = at(0);
  assert.equal(on.length, 2);
  for (const r of on) { assert.ok(r.mm! > 5 && r.mm! < 12, `about 1 cm above the floor: ${r.mm}`); assert.equal(r.black, false); }
  // 12 mm to the right: the left sensor is over the middle of the line. The line leaves 19/2 mm each side.
  const right = at(12), left = at(-12);
  assert.deepEqual([right.map((r) => r.black), left.map((r) => r.black)], [[true, false], [false, true]]);
  assert.ok(right[0].dark > 0.99);
  assert.ok(LINE_MM < 24);
  // Too high to see the floor: no light comes back, which the module cannot tell from black.
  const high = at(0, 20); assert.ok(high.every((r) => r.black && r.mm! > 15));
  const off = lineReadings(p, poses, 2000, false); assert.ok(ids.every((id) => !off[id].black), "no line: light floor everywhere");
});

test("the line-following car opens wired without faults and is saved with its line", () => {
  const p = lineCar;
  assert.deepEqual(electricalIssues(p).filter((i) => i.level !== "info").map((i) => i.message), []);
  assert.deepEqual(parseProject(JSON.parse(JSON.stringify(p)))!.arena, { size: ARENA.normal, line: true });
  assert.deepEqual(parseProject({ ...JSON.parse(JSON.stringify(p)), arena: { size: 2000, line: "yes" } })!.arena, { size: 2000 });
});

const none: PinState = { mode: Array(14).fill("input"), levels: Array(14).fill(false), duty: Array(14).fill(0), inputs: {} };
const out = (...pins: number[]): PinState => ({ ...none, mode: none.mode.map((m, i) => (pins.includes(i) ? "output" : m)) });
test("pin watch: names from the sketch, and code that does not match the wiring", () => {
  const s = sketchPins("const int TRIG = 9, ECHO = 8; // pinMode(3, OUTPUT)\n#define LED 13\nvoid setup(){ pinMode(TRIG, OUTPUT); pulseIn(ECHO, HIGH); digitalWrite(LED, 1); analogRead(0); Serial.print(\"digitalWrite(5)\"); }");
  assert.deepEqual([[...s.used].sort((a, b) => a - b), s.names, s.partly], [[8, 9, 13, 14], { 8: ["ECHO"], 9: ["TRIG"], 13: ["LED"] }, false]);

  const car = robotCarProject(), name = (id: string) => car.bodies.find((b) => b.kind === "stock" && b.studioPartId === id)!.name;
  const problems = (code: string, st: PinState | null) => watchPins({ ...car.circuit, code }, st, name).flatMap((r) => (r.problem ? [r.problem] : []));
  const code = car.circuit.code, good = out(4, 5, 6, 7, 9);
  assert.deepEqual([problems(code, null), problems(code, good)], [[], []], "as it comes, nothing is wrong");
  assert.equal(watchPins(car.circuit, good, name).find((r) => r.pin === "D4")!.to[0], "L298N motor driver IN1");

  const wrongPin = problems(code.replace("ECHO = 8", "ECHO = 10"), good);
  assert.equal(wrongPin.length, 2);
  assert.match(wrongPin[0], /ECHO is on D8, but the program never reads D8/); assert.match(wrongPin[1], /uses D10 \(ECHO\), but nothing is wired to it/);
  const noMode = problems(code.replace("pinMode(IN1, OUTPUT); ", ""), out(5, 6, 7, 9));
  assert.equal(noMode.length, 1); assert.match(noMode[0], /has not made D4 \(IN1\) an OUTPUT, so it cannot drive L298N motor driver IN1/);
  // A loop over the pins: the sketch does use them, so nothing may be claimed.
  const loop = "void setup(){ for (int p = 4; p <= 7; p++) pinMode(p, OUTPUT); pinMode(9, OUTPUT); pulseIn(8, HIGH); } void loop(){}";
  assert.deepEqual(problems(loop, good), []);
});

const sample = (t: number, over: Partial<Sample> = {}): Sample => ({ t, cm: { s: 50 }, black: {}, rpm: { l: 100, r: -100 }, amps: { l: 0.2, r: 0.2 }, speed: 12.34, touching: false, ...over });
test("the recorder keeps 20 samples a second for two minutes, and saves them as a table", () => {
  const r = new Recorder();
  for (let i = 0; i < 20000; i++) r.add(sample(i * 0.01));
  const all = r.samples(); assert.equal(all.length, KEEP);
  assert.ok(Math.abs(all[1].t - all[0].t - 0.05) < 1e-9 && Math.abs(all.at(-1)!.t - all[0].t - 120) < 0.1);
  r.add(sample(all.at(-1)!.t + 0.02), true); assert.equal(r.samples().length, KEEP, "the end of a step is kept"); 
  const csv = samplesCsv([sample(0), sample(0.05, { touching: true })], (id) => ({ s: "Distance, front", l: "Left motor", r: "Right motor" })[id]!).split("\r\n");
  assert.match(csv[0], /Simulated/); assert.match(csv[1], /^Time \(s\),"Distance, front \(cm\)",Left motor \(rpm\),Right motor \(rpm\),Left motor \(A\)/);
  assert.equal(csv[3], "0.050,50.0,100,-100,0.200,0.200,12.3,yes");
});
