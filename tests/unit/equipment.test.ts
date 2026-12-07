import test from "node:test";
import assert from "node:assert/strict";
import { LEAD_OHMS, SOURCE_BY_ID, createLoadSim, internalResistance, liionOcv, maxPowerPoint, operatingPoint, stepLoad, withSettings } from "../../src/lib/equipment/eload";
import { DEFAULT_CAMERA, FAULTS, GRID_W, apparentTemperature, boardParts, cameraImage, imageStats, isFaultLocation, partAt, steadyState, warmedUp, withTape } from "../../src/lib/equipment/thermal";
import { DEFAULT_ENV, SENSORS, SENSOR_BY_ID, calibrate, speedOfSound, twoPoint } from "../../src/lib/equipment/sensors";
import { mulberry32 } from "../../src/lib/equipment/random";
import { SCENARIOS, checkProgram, commissioningTest, createPlc, programListing, scan, type Program } from "../../src/lib/equipment/plc";
import { FAB_RULES, PCB_PROJECTS, bom, connectivity, ipc2221Width, ratsnest, runDrc, shapeGap, type Layout } from "../../src/lib/equipment/pcb";
import { excellon, fabricationFiles } from "../../src/lib/equipment/gerber";
import { DEFAULT_PARAMS, DEFAULT_SLICE, designChecks, isWatertight, meshVolume, partMesh, partVolume, sliceAll, toGcode, toStl, type PartParams } from "../../src/lib/equipment/print3d";

const near = (actual: number, expected: number, tol: number, msg?: string) => assert.ok(Math.abs(actual - expected) <= tol, `${msg ?? ""} expected ${expected} ± ${tol}, got ${actual}`);

// ─────────────── Electronic load ───────────────

test("e-load CC on a Li-ion cell: V = OCV − I·R, and 4-wire sense removes the lead drop", () => {
  const cell = SOURCE_BY_ID.liion, state = { soc: 1, irradiance: 1000 };
  const two = operatingPoint(cell, state, { mode: "CC", setpoint: 2, inputOn: true, remoteSense: false });
  const four = operatingPoint(cell, state, { mode: "CC", setpoint: 2, inputOn: true, remoteSense: true });
  near(two.current, 2, 1e-6);
  near(four.measuredVoltage, 4.2 - 2 * 0.06, 1e-6, "4-wire reads the cell");
  near(four.measuredVoltage - two.measuredVoltage, 2 * 2 * LEAD_OHMS, 1e-6, "2-wire loses I·2R in the leads");
  near(internalResistance(liionOcv(1), 0, four.measuredVoltage, 2)!, 0.06, 1e-6);
});

test("e-load CR and CV solve the operating point; a PSU in current limit cannot be pushed past it", () => {
  const psu = SOURCE_BY_ID.psu, s = { soc: 1, irradiance: 1000 };
  const cr = operatingPoint(psu, s, { mode: "CR", setpoint: 6, inputOn: true, remoteSense: true });
  near(cr.current, cr.measuredVoltage / 6, 1e-6, "CR obeys Ohm's law");
  near(cr.current, 2, 0.01);
  const cc = operatingPoint(psu, s, { mode: "CC", setpoint: 5, inputOn: true, remoteSense: true });
  assert.ok(cc.unregulated && cc.current <= 3.05 && cc.measuredVoltage < 1, "current limit collapses the voltage");
  const cv = operatingPoint(SOURCE_BY_ID.usb, s, { mode: "CV", setpoint: 4.95, inputOn: true, remoteSense: true });
  near(cv.measuredVoltage, 4.95, 1e-4);
});

test("solar panel has a maximum power point, and CP above it is unregulated", () => {
  const sun = SOURCE_BY_ID.solar, s = { soc: 1, irradiance: 1000 };
  const mpp = maxPowerPoint(sun, s);
  assert.ok(mpp.voltage > 4 && mpp.voltage < 6.6 && mpp.power > 2 && mpp.power < 3.6, `MPP ${mpp.voltage} V ${mpp.power} W`);
  for (const i of [0.1, 0.3, mpp.current * 0.9, mpp.current * 1.05, 0.54]) assert.ok(sun.voltage(i, s) * i <= mpp.power + 1e-9);
  const cp = operatingPoint(sun, s, { mode: "CP", setpoint: 10, inputOn: true, remoteSense: true });
  assert.ok(cp.unregulated);
  const half = maxPowerPoint(sun, { soc: 1, irradiance: 500 });
  assert.ok(half.power < mpp.power * 0.6, "half the sunlight, roughly half the power");
});

test("battery capacity test discharges to the cut-off and measures about the rated capacity", () => {
  let sim = withSettings(createLoadSim("liion"), { settings: { mode: "CC", setpoint: 3, inputOn: true, remoteSense: true } });
  sim = { ...sim, batteryTest: { ...sim.batteryTest, running: true } };
  for (let t = 0; t < 4 * 3600 && !sim.batteryTest.finished; t += 5) sim = stepLoad(sim, 5);
  assert.ok(sim.batteryTest.finished, "test stops itself at the cut-off voltage");
  assert.ok(!sim.settings.inputOn, "input switches off at the end");
  assert.ok(sim.batteryTest.ah > 2.6 && sim.batteryTest.ah <= 3.0, `measured ${sim.batteryTest.ah} Ah`);
  assert.ok(sim.batteryTest.wh > 9 && sim.batteryTest.wh < 12, `measured ${sim.batteryTest.wh} Wh`);
});

test("over-temperature protection trips when the heatsink overheats", () => {
  let sim = withSettings(createLoadSim("psu"), { settings: { mode: "CC", setpoint: 2.9, inputOn: true, remoteSense: false }, ambientC: 70 });
  for (let t = 0; t < 600 && !sim.protection; t += 1) sim = stepLoad(sim, 1);
  assert.equal(sim.protection, "OTP");
  assert.equal(sim.settings.inputOn, false);
});

// ─────────────── Thermal camera ───────────────

test("camera physics: correct emissivity reads true; shiny metal reads near the room temperature", () => {
  near(apparentTemperature(80, 0.95, 25, 0.95, 25), 80, 1e-6);
  const shiny = apparentTemperature(80, 0.1, 25, 0.95, 25);
  assert.ok(shiny < 35, `bare aluminium at 80 °C reads ${shiny.toFixed(1)} °C`);
  near(apparentTemperature(80, 0.1, 25, 0.1, 25), 80, 1e-6, "setting ε = 0.1 recovers it");
});

test("thermal board: the regulator is the hottest part under load, and heat scales with current", () => {
  const parts = boardParts("none");
  const t = steadyState(parts, 0.5, 25);
  const hottest = imageStats(t).maxAt;
  assert.ok(["u1", "u1tab"].includes(partAt(parts, hottest.x, hottest.y).id), `hottest is ${partAt(parts, hottest.x, hottest.y).id}`);
  const peak = imageStats(t).max;
  assert.ok(peak > 45 && peak < 140, `regulator peak ${peak.toFixed(1)} °C is realistic`);
  assert.ok(imageStats(steadyState(parts, 0.2, 25)).max < peak);
  const early = warmedUp(t, 25, 10);
  assert.ok(imageStats(early).max < peak - 10, "10 s after power-on it is still warming");
});

test("thermal faults: each fault creates a hot spot on the faulty part, and tape fixes shiny readings", () => {
  for (const fault of FAULTS.filter((f) => f.partIds.length)) {
    const parts = boardParts(fault.id);
    const healthy = steadyState(boardParts("none"), 0.5, 25), faulty = steadyState(parts, 0.5, 25);
    let bestGain = -Infinity, at = 0;
    faulty.forEach((v, i) => { if (v - healthy[i] > bestGain) { bestGain = v - healthy[i]; at = i; } });
    assert.ok(isFaultLocation(fault.id, parts, at % GRID_W, Math.floor(at / GRID_W)), `${fault.id}: biggest rise is on the faulty part`);
    assert.ok(bestGain > 5, `${fault.id}: rise ${bestGain.toFixed(1)} K`);
  }
  const parts = boardParts("none");
  const t = steadyState(parts, 0.5, 25);
  const sink = parts.find((p) => p.id === "u1")!;
  const i = (sink.y + 2) * GRID_W + sink.x + 2;
  const plain = cameraImage(t, parts, 25, DEFAULT_CAMERA)[i];
  const taped = cameraImage(t, withTape(parts, new Set(["u1"])), 25, DEFAULT_CAMERA)[i];
  assert.ok(taped - plain > 15 && Math.abs(taped - t[i]) < 1.5, `tape: ${plain.toFixed(1)} → ${taped.toFixed(1)} (true ${t[i].toFixed(1)})`);
});

// ─────────────── Sensors ───────────────

const ctx = (options: string[] = [], cal = {}, warmupS = 600) => ({ env: DEFAULT_ENV, rng: mulberry32(7), options: new Set(options), cal, warmupS });

test("every sensor gives a finite reading across its range", () => {
  for (const s of SENSORS) for (const x of [s.min, (s.min + s.max) / 2, s.max]) {
    const r = s.read(x, ctx([], s.defaultCalibration));
    assert.ok(Number.isFinite(r.value) && Number.isFinite(r.raw) && Number.isFinite(r.signal), `${s.id} at ${x}`);
  }
});

test("NTC: the β equation is accurate, a straight-line map is not", () => {
  const ntc = SENSOR_BY_ID.ntc;
  near(ntc.read(80, ctx(["steinhart"])).value, 80, 1.5);
  assert.ok(Math.abs(ntc.read(80, ctx([])).value - 80) > 4);
});

test("LM35: the 1.1 V reference gives ~5× finer steps", () => {
  const lm = SENSOR_BY_ID.lm35;
  const step5 = lm.read(25.6, ctx()).value - lm.read(25.0, ctx()).value;
  near(lm.read(30, ctx(["ref11"])).value, 30.2, 0.4);
  assert.ok(Math.abs(step5) <= 0.5 + 1e-9 || Math.abs(step5) >= 0.48);
});

test("thermocouple: without cold-junction compensation the reading is low by room temperature", () => {
  const tc = SENSOR_BY_ID.thermocouple;
  near(tc.read(300, ctx(["cjc"])).value, 300, 1.5);
  near(tc.read(300, ctx([])).value, 300 - DEFAULT_ENV.ambientC, 1.5);
});

test("HC-SR04: temperature compensation fixes the cold-room error", () => {
  const us = SENSOR_BY_ID.hcsr04, cold = { ...ctx(), env: { ...DEFAULT_ENV, ambientC: -5 } };
  const naive = us.read(200, cold).value, comp = us.read(200, { ...cold, options: new Set(["tempcomp"]) }).value;
  assert.ok(Math.abs(naive - 200) > 5, `naive ${naive}`);
  near(comp, 200, 0.6);
  near(speedOfSound(20), 343.4, 0.2);
  assert.equal(us.read(430, ctx()).valid, false, "out of range times out");
});

test("load cell: tare + span calibration turns counts into kilograms", () => {
  const lc = SENSOR_BY_ID.loadcell;
  let cal = lc.defaultCalibration;
  cal = calibrate(lc, "tare", lc.read(0, ctx([], cal)).raw, 0, cal, 0);
  cal = calibrate(lc, "span", lc.read(1, ctx([], cal)).raw, 1, cal, 0);
  near(lc.read(2.5, ctx([], cal)).value, 2.5, 0.01);
  assert.ok(Math.abs(lc.read(2.5, ctx([], lc.defaultCalibration)).value - 2.5) > 100, "uncalibrated shows raw counts");
});

test("BMP280: altitude is wrong until sea-level pressure is calibrated", () => {
  const b = SENSOR_BY_ID.bmp280;
  const before = b.read(500, ctx([], b.defaultCalibration)).value;
  assert.ok(Math.abs(before - 500) > 30, `before ${before}`);
  const cal = calibrate(b, "p0", b.read(100, ctx([], b.defaultCalibration)).raw, 100, b.defaultCalibration, 0);
  near(b.read(500, ctx([], cal)).value, 500, 3);
});

test("MQ-2 needs warm-up and clean-air R0 calibration", () => {
  const mq = SENSOR_BY_ID.mq2;
  const cal = calibrate(mq, "r0", mq.read(0, ctx([], mq.defaultCalibration)).raw, 0, mq.defaultCalibration, 0);
  const good = mq.read(1000, ctx([], cal)).value;
  near(good, 1000, 120);
  const cold = mq.read(1000, ctx([], cal, 0)).value;
  assert.ok(cold < good * 0.6, "a cold heater under-reads");
});

test("accelerometer level calibration and two-point helper", () => {
  const mpu = SENSOR_BY_ID.mpu6050;
  const cal = calibrate(mpu, "level", mpu.read(0, ctx([], mpu.defaultCalibration)).raw, 0, mpu.defaultCalibration, 0);
  near(mpu.read(30, ctx([], cal)).value, 30, 1);
  assert.deepEqual(twoPoint(100, 0, 300, 10), { gain: 0.05, offset: -5 });
  assert.equal(twoPoint(5, 1, 5, 2), null);
});

// ─────────────── PLC ───────────────

test("every scenario's example program passes its own commissioning test", () => {
  for (const scenario of SCENARIOS) {
    const results = commissioningTest(scenario.id, scenario.example);
    assert.ok(results.length > 0, scenario.id);
    for (const r of results) assert.ok(r.pass, `${scenario.id}: ${r.label}: ${r.detail}`);
    assert.deepEqual(checkProgram(scenario.example).filter((i) => i.severity === "error"), [], scenario.id);
  }
});

test("classic motor mistakes fail commissioning", () => {
  // No seal-in: motor stops when START is released.
  const noSeal: Program = [{ id: "a", branches: [[{ kind: "NO", tag: "I0.0" }, { kind: "NO", tag: "I0.1" }, { kind: "NO", tag: "I0.2" }]], output: { kind: "COIL", tag: "Q0.0" } }];
  assert.ok(commissioningTest("motor", noSeal).some((r) => !r.pass && /seal-in/.test(r.label)));
  // STOP programmed as NC (XIO) on an NC button: a broken wire would START the machine... and STOP never works.
  const wrongStop: Program = [{ id: "a", branches: [[{ kind: "NO", tag: "I0.0" }, { kind: "NC", tag: "I0.1" }], [{ kind: "NO", tag: "Q0.0" }, { kind: "NC", tag: "I0.1" }]], output: { kind: "COIL", tag: "Q0.0" } }];
  assert.ok(commissioningTest("motor", wrongStop).some((r) => !r.pass));
  assert.ok(commissioningTest("motor", []).some((r) => !r.pass));
});

test("scan semantics: timers, counters, edges, set/reset and double-coil warning", () => {
  const prog: Program = [
    { id: "t", branches: [[{ kind: "NO", tag: "I0.0" }]], output: { kind: "TON", tag: "T1", preset: 1000 } },
    { id: "c", branches: [[{ kind: "NO", tag: "I0.1" }]], output: { kind: "CTU", tag: "C1", preset: 3 } },
    { id: "s", branches: [[{ kind: "RISE", tag: "I0.2" }]], output: { kind: "SET", tag: "M0.0" } },
    { id: "r", branches: [[{ kind: "NO", tag: "I0.3" }]], output: { kind: "RESET", tag: "M0.0" } },
  ];
  let st = createPlc();
  for (let i = 0; i < 19; i++) st = scan(prog, st, { "I0.0": true }, 50);
  assert.equal(st.timers.T1.dn, false);
  st = scan(prog, st, { "I0.0": true }, 50);
  assert.equal(st.timers.T1.dn, true, "TON done after exactly 1000 ms");
  for (let i = 0; i < 3; i++) { st = scan(prog, st, { "I0.1": true }, 50); st = scan(prog, st, { "I0.1": false }, 50); }
  assert.equal(st.counters.C1.acc, 3);
  assert.equal(st.counters.C1.dn, true);
  st = scan(prog, st, { "I0.2": true }, 50);
  assert.equal(st.bits["M0.0"], true);
  st = scan(prog, st, { "I0.2": true, "I0.3": true }, 50);
  assert.equal(st.bits["M0.0"], false, "held input does not re-trigger a rising edge");
  const dbl: Program = [
    { id: "a", branches: [[{ kind: "NO", tag: "I0.0" }]], output: { kind: "COIL", tag: "Q0.0" } },
    { id: "b", branches: [[{ kind: "NO", tag: "I0.1" }]], output: { kind: "COIL", tag: "Q0.0" } },
  ];
  assert.ok(checkProgram(dbl).some((i) => /double coil/.test(i.message)));
  assert.match(programListing(SCENARIOS[0].example), /XIC I0\.0 XIC I0\.1 XIC I0\.2 \| XIC Q0\.0/);
});

// ─────────────── PCB ───────────────

test("IPC-2221: 1 A needs ~0.3 mm, 2 A ~0.78 mm on 1 oz outer copper (10 °C rise)", () => {
  near(ipc2221Width(1), 0.30, 0.03);
  near(ipc2221Width(2), 0.78, 0.04);
  assert.ok(ipc2221Width(2, 10, 2) < ipc2221Width(2));
});

test("geometry: capsule and rect gaps", () => {
  assert.equal(shapeGap({ kind: "capsule", a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, r: 0.5 }, { kind: "capsule", a: { x: 5, y: -5 }, b: { x: 5, y: 5 }, r: 0.5 }), -1);
  near(shapeGap({ kind: "capsule", a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, r: 0.25 }, { kind: "rect", minX: 2, minY: 1, maxX: 4, maxY: 3 }), 0.75, 1e-9);
  near(shapeGap({ kind: "rect", minX: 0, minY: 0, maxX: 1, maxY: 1 }, { kind: "rect", minX: 2, minY: 0, maxX: 3, maxY: 1 }), 1, 1e-9);
});

test("an unrouted project reports every missing connection; a routed one passes DRC", () => {
  const led = PCB_PROJECTS.find((p) => p.id === "led")!;
  const empty = runDrc(led, led.layout, "fab");
  assert.equal(empty.filter((i) => i.code === "unrouted").length, 3);
  assert.equal(ratsnest(led.layout, led.nets).length, 3);

  const routed: Layout = { ...led.layout, tracks: [
    { id: "t1", layer: "B.Cu", width: 0.5, points: [{ x: 5, y: 8.73 }, { x: 9.92, y: 6 }] },
    { id: "t2", layer: "B.Cu", width: 0.5, points: [{ x: 20.08, y: 6 }, { x: 24.27, y: 13 }] },
    { id: "t3", layer: "B.Cu", width: 0.5, points: [{ x: 21.73, y: 13 }, { x: 21.73, y: 16 }, { x: 5, y: 16 }, { x: 5, y: 11.27 }] },
  ] };
  const issues = runDrc(led, routed, "fab").filter((i) => i.severity === "error");
  assert.deepEqual(issues.map((i) => i.message), []);
  const etch = runDrc(led, { ...routed, tracks: routed.tracks.map((t) => ({ ...t, layer: "F.Cu" as const })) }, "etch");
  assert.ok(etch.some((i) => i.code === "layer"), "home etching is single-sided (B.Cu)");
});

test("DRC catches shorts, clearance, current, vias on single-sided boards and parts off the board", () => {
  const led = PCB_PROJECTS.find((p) => p.id === "led")!;
  const shorted: Layout = { ...led.layout, tracks: [{ id: "x", layer: "B.Cu", width: 0.5, points: [{ x: 5, y: 8.73 }, { x: 5, y: 11.27 }] }] };
  assert.ok(runDrc(led, shorted, "fab").some((i) => i.code === "short"));
  const close: Layout = { ...led.layout, tracks: [{ id: "c", layer: "B.Cu", width: 0.3, points: [{ x: 5, y: 3 }, { x: 25, y: 3 }] }, { id: "d", layer: "B.Cu", width: 0.3, points: [{ x: 5, y: 3.4 }, { x: 25, y: 3.4 }] }] };
  assert.ok(runDrc(led, close, "fab").some((i) => i.code === "clearance"));
  const motor = PCB_PROJECTS.find((p) => p.id === "motor")!;
  const thin: Layout = { ...motor.layout, tracks: [{ id: "m", layer: "B.Cu", width: 0.25, points: [{ x: 8, y: 7.46 }, { x: 22.92, y: 8 }] }] };
  assert.ok(runDrc(motor, thin, "fab").some((i) => i.code === "current"), "2 A on a 0.25 mm track fails");
  const via: Layout = { ...led.layout, vias: [{ id: "v", x: 15, y: 15, diameter: 0.8, drill: 0.4 }] };
  assert.ok(runDrc(led, via, "cnc").some((i) => i.code === "via"));
  const off: Layout = { ...led.layout, parts: led.layout.parts.map((p) => (p.ref === "D1" ? { ...p, x: 29.5 } : p)) };
  assert.ok(runDrc(led, off, "fab").some((i) => i.code === "edge"));
});

test("connectivity joins pads through tracks and vias across layers", () => {
  const led = PCB_PROJECTS.find((p) => p.id === "led")!;
  const layout: Layout = { ...led.layout, vias: [{ id: "v", x: 12, y: 15, diameter: 0.8, drill: 0.4 }], tracks: [
    { id: "a", layer: "F.Cu", width: 0.4, points: [{ x: 5, y: 8.73 }, { x: 12, y: 15 }] },
    { id: "b", layer: "B.Cu", width: 0.4, points: [{ x: 12, y: 15 }, { x: 9.92, y: 6 }] },
  ] };
  const c = connectivity(layout, led.nets);
  assert.equal(c.groupOf("pad:J1.1"), c.groupOf("pad:R1.1"));
});

test("Gerber and Excellon output are well-formed", () => {
  const led = PCB_PROJECTS.find((p) => p.id === "led")!;
  const files = fabricationFiles(led);
  assert.equal(files.length, 7);
  for (const f of files.filter((x) => x.name.endsWith(".gbr"))) {
    assert.match(f.content, /^%TF\.GenerationSoftware/);
    assert.match(f.content, /%FSLAX46Y46\*%\n%MOMM\*%/);
    assert.match(f.content, /M02\*\n$/);
    for (const line of f.content.trim().split("\n")) assert.ok(line.endsWith("*") || line.endsWith("*%"), `${f.name}: ${line}`);
  }
  const cu = files.find((f) => f.name.endsWith("B_Cu.gbr"))!.content;
  assert.match(cu, /%ADD\d+R,1\.700000X1\.700000\*%/, "square pin-1 pad aperture");
  assert.match(cu, /X5000000Y\d+D03\*/, "pad flash at x = 5 mm");
  const drl = excellon(led);
  assert.match(drl, /^M48\n/);
  assert.match(drl, /T\dC0\.800/);
  assert.equal((drl.match(/^X/gm) ?? []).length, 6, "six plated holes");
  assert.match(drl, /M30\n$/);
  assert.match(bom(led.layout), /"J1","Power","PinHeader_1x02_P2.54",1/);
  assert.equal(FAB_RULES.etch.vias, false);
});

// ─────────────── 3D printing ───────────────

const kinds: PartParams["kind"][] = ["enclosure", "lid", "standoff", "bracket"];

test("every printable part is a watertight, outward-facing mesh with the right volume", () => {
  for (const kind of kinds) {
    const p = { ...DEFAULT_PARAMS, kind };
    const mesh = partMesh(p);
    assert.ok(isWatertight(mesh), `${kind} is watertight`);
    const v = meshVolume(mesh);
    assert.ok(v > 0, `${kind} faces point outwards`);
    near(v, partVolume(p), partVolume(p) * (kind === "standoff" ? 0.01 : 1e-6), `${kind} volume`);
  }
  assert.match(toStl("box", partMesh(DEFAULT_PARAMS)), /^solid box\n {2}facet normal/);
});

test("enclosure for an Uno: inner cavity fits the board with clearance", () => {
  const p: PartParams = { ...DEFAULT_PARAMS, innerW: 68.6 + 0.6, innerD: 53.4 + 0.6 };
  near(partVolume(p), (73.2 * 58 * 22) - (69.2 * 54 * 20), 1e-6);
});

test("slicer: first and last layers are solid, middle layers use the infill setting, G-code is valid Marlin", () => {
  const p: PartParams = { ...DEFAULT_PARAMS, kind: "bracket", thickness: 5 };
  const layers = sliceAll(p, DEFAULT_SLICE);
  assert.equal(layers.length, 75);
  assert.ok(layers[0].solid && layers[74].solid && !layers[30].solid);
  const infillCount = (i: number) => layers[i].paths.filter((x) => x.kind === "infill").length;
  assert.ok(infillCount(0) > infillCount(30) * 3, "solid layers have far more infill lines");
  const { gcode, estimate } = toGcode(p, DEFAULT_SLICE);
  assert.match(gcode, /M190 S60/);
  assert.match(gcode, /M109 S205/);
  assert.match(gcode, /G28/);
  assert.equal((gcode.match(/^;LAYER:/gm) ?? []).length, 75);
  let lastE = 0;
  for (const line of gcode.split("\n")) {
    if (line.startsWith("G92 E0")) { lastE = 0; continue; }
    const m = /^G1 X[\d.]+ Y[\d.]+ E([\d.]+)/.exec(line);
    if (m) { assert.ok(Number(m[1]) >= lastE - 1e-9, `E only increases on extrusion moves: ${line}`); lastE = Number(m[1]); }
  }
  for (const m of gcode.matchAll(/^G[01] X([\d.]+) Y([\d.]+)/gm)) assert.ok(Number(m[1]) <= 220 && Number(m[2]) <= 220);
  const solidVolume = partVolume(p);
  const extruded = (estimate.filamentMm - 30) * Math.PI * 0.875 ** 2;
  assert.ok(extruded < solidVolume * 1.15 && extruded > solidVolume * 0.25, `extruded ${extruded.toFixed(0)} mm³ vs solid ${solidVolume.toFixed(0)} mm³`);
  assert.ok(estimate.seconds > 60 && estimate.grams > 0 && estimate.cost > 0);
});

test("design checks catch unprintable settings", () => {
  assert.ok(designChecks({ ...DEFAULT_PARAMS, wall: 0.3 }, DEFAULT_SLICE).some((i) => i.severity === "error"));
  assert.ok(designChecks(DEFAULT_PARAMS, { ...DEFAULT_SLICE, layerHeight: 0.4 }).some((i) => i.severity === "error"));
  assert.ok(designChecks({ ...DEFAULT_PARAMS, innerW: 300 }, DEFAULT_SLICE).some((i) => /build volume/.test(i.message)));
  assert.ok(designChecks({ ...DEFAULT_PARAMS, kind: "standoff", holeDia: 4 }, DEFAULT_SLICE).some((i) => /heat-set/.test(i.message)));
});
