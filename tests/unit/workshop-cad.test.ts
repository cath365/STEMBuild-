import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluate, resolveParams, ExprError } from "../../src/lib/workshop/expr";
import { evaluatePart, filletPolygon, type Kernel, type PartDef } from "../../src/lib/workshop/cad";

let k: Kernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Kernel; });
const part = (features: PartDef["features"], params: PartDef["params"] = [], mounts: PartDef["mounts"] = []): PartDef => ({ id: "t", name: "t", params, features, mounts, material: "PLA", revision: 1 });
const close = (a: number, b: number, tol: number, msg?: string) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ""} ${a} vs ${b}`);

test("expressions: arithmetic, parameters, functions; no code execution", () => {
  assert.equal(evaluate("2 + 3 * 4", {}), 14);
  assert.equal(evaluate("(2 + 3) * 4", {}), 20);
  assert.equal(evaluate("w - 2*wall", { w: 40, wall: 2 }), 36);
  assert.equal(evaluate("max(12, d + 2)", { d: 15 }), 17);
  assert.equal(evaluate("-3 + -(-2)", {}), -1);
  assert.deepEqual(resolveParams([{ name: "w", value: 40 }, { name: "inner", value: "w - 4" }]), { w: 40, inner: 36 });
  for (const bad of ["2 +", "foo", "1/0", "alert(1)", "constructor", "this.x", "2 2", "process.exit()"]) assert.throws(() => evaluate(bad, {}), ExprError, bad);
});

test("box with a through hole: exact volume, watertight, genus 1", () => {
  const r = evaluatePart(k, part([
    { id: "plate", type: "box", size: [40, 20, 3], at: [0, 0, 0], op: "add" },
    { id: "h1", type: "hole", d: 3.2, at: [10, 10, 0], axis: "z" },
  ]));
  close(r.volume, 40 * 20 * 3 - Math.PI * 1.6 * 1.6 * 3, 1.0, "volume");
  assert.equal(r.watertight, true);
  assert.equal(r.genus, 1);
  assert.deepEqual(r.bbox.min.map(Math.round), [0, 0, 0]);
  assert.deepEqual(r.bbox.max.map(Math.round), [40, 20, 3]);
});

test("parameters drive geometry; mirror and linear pattern copy earlier features", () => {
  const p = part([
    { id: "plate", type: "box", size: ["L", "W", "T"], at: [0, 0, 0], op: "add" },
    { id: "h1", type: "hole", d: "hole", at: ["edge", "edge", 0], axis: "z" },
    { id: "row", type: "pattern", of: ["h1"], count: 3, step: ["(L - 2*edge)/2", 0, 0] },
    { id: "m", type: "mirror", of: ["h1"], plane: "y", offset: "W/2" },
  ], [{ name: "L", value: 60 }, { name: "W", value: 30 }, { name: "T", value: 4 }, { name: "edge", value: 5 }, { name: "hole", value: 3.2 }]);
  const r = evaluatePart(k, p);
  assert.equal(r.genus, 4, "3 patterned holes + 1 mirrored hole");
  close(r.volume, 60 * 30 * 4 - 4 * Math.PI * 1.6 * 1.6 * 4, 3, "volume");
});

test("hollow box: wall and floor thickness give the right volume; too-thin walls warn", () => {
  const r = evaluatePart(k, part([{ id: "bin", type: "hollowBox", size: [100, 80, 120], wall: 2, floor: 3, at: [0, 0, 0], op: "add" }]));
  close(r.volume, 100 * 80 * 120 - 96 * 76 * 117, 1, "volume");
  assert.equal(r.watertight, true);
  const thin = evaluatePart(k, part([{ id: "bin", type: "hollowBox", size: [50, 50, 30], wall: 0.6, floor: 1, at: [0, 0, 0], op: "add" }]));
  assert.ok(thin.warnings.some((w) => /thinner than two 0.4 mm nozzle lines/.test(w)));
  assert.throws(() => evaluatePart(k, part([{ id: "bin", type: "hollowBox", size: [10, 10, 10], wall: 6, floor: 1, at: [0, 0, 0], op: "add" }])), /does not fit/);
});

test("fillets and chamfers on vertical edges remove the right amount of material", () => {
  const plain = evaluatePart(k, part([{ id: "b", type: "box", size: [30, 20, 10], at: [0, 0, 0], op: "add" }])).volume;
  const fil = evaluatePart(k, part([{ id: "b", type: "box", size: [30, 20, 10], at: [0, 0, 0], op: "add", edges: { kind: "fillet", size: 4 } }])).volume;
  const cha = evaluatePart(k, part([{ id: "b", type: "box", size: [30, 20, 10], at: [0, 0, 0], op: "add", edges: { kind: "chamfer", size: 4 } }])).volume;
  // Curves are polygons (fillet arcs 10 segments, circles 48), so areas are within ~2 % of the exact arc.
  close(plain - fil, (4 - Math.PI) * 16 * 10, 0.02 * (4 - Math.PI) * 16 * 10 + 0.5, "fillet removes (4 − π) r² per unit height");
  close(plain - cha, 2 * 16 * 10, 0.5, "chamfer removes 4 × ½ c² per unit height");
});

test("sketch extrusion with rounded corners, polar pattern, cylinders on each axis", () => {
  const r = evaluatePart(k, part([
    { id: "disc", type: "cylinder", d: 40, h: 5, at: [0, 0, 0], axis: "z", op: "add" },
    { id: "h", type: "hole", d: 3, at: [15, 0, 0], axis: "z" },
    { id: "ring", type: "polar", of: ["h"], count: 6, center: [0, 0, 0], axis: "z" },
  ]));
  assert.equal(r.genus, 6);
  const tri = evaluatePart(k, part([{ id: "s", type: "extrude", profile: [{ x: 0, y: 0, r: 2 }, { x: 30, y: 0, r: 2 }, { x: 0, y: 30, r: 2 }], h: 4, at: [0, 0, 0], op: "add" }]));
  assert.ok(tri.volume < 0.5 * 30 * 30 * 4 && tri.volume > 0.5 * 30 * 30 * 4 * 0.9);
  const pts = filletPolygon([{ x: 0, y: 0, r: 0 }, { x: 10, y: 0, r: 3 }, { x: 10, y: 10, r: 0 }]);
  assert.ok(pts.length > 5);
  for (const axis of ["x", "y", "z"] as const) {
    const c = evaluatePart(k, part([{ id: "c", type: "cylinder", d: 10, h: 20, at: [0, 0, 0], axis, op: "add" }]));
    close(c.volume, Math.PI * 25 * 20, 0.005 * Math.PI * 25 * 20, axis);   // 48-sided circle: −0.29 %
    const size = c.bbox.max.map((v, i) => v - c.bbox.min[i]);
    assert.ok(Math.max(...size) > 19.9 && Math.min(...size) < 10.1, `${axis}: ${size}`);
  }
});

test("mounting points are evaluated with the parameters; errors are clear", () => {
  const r = evaluatePart(k, part([{ id: "b", type: "box", size: ["w", 10, 3], at: [0, 0, 0], op: "add" }], [{ name: "w", value: 42 }], [{ id: "m1", name: "Left screw", kind: "screw", at: ["w - 4", 5, 3], axis: "z", d: 3.2 }]));
  assert.deepEqual(r.mounts[0], { id: "m1", name: "Left screw", kind: "screw", at: [38, 5, 3], axis: "z", d: 3.2 });
  assert.throws(() => evaluatePart(k, part([{ id: "h", type: "hole", d: 3, at: [0, 0, 0], axis: "z" }])), /empty/);
  assert.throws(() => evaluatePart(k, part([{ id: "b", type: "box", size: [10, 10, 10], at: [0, 0, 0], op: "add" }, { id: "p", type: "pattern", of: ["nope"], count: 2, step: [1, 0, 0] }])), /not an earlier feature/);
  assert.throws(() => evaluatePart(k, part([{ id: "b", type: "box", size: [10, "x", 10], at: [0, 0, 0], op: "add" }])), /Unknown parameter x/);
});

test("every part template builds a watertight, printable-size part", async () => {
  const { PART_TEMPLATES } = await import("../../src/lib/workshop/catalog");
  for (const t of PART_TEMPLATES) {
    const r = evaluatePart(k, { ...t.make(), id: t.id });
    assert.equal(r.watertight, true, t.id);
    assert.ok(r.volume > 0, t.id);
    const size = r.bbox.max.map((v, i) => v - r.bbox.min[i]);
    assert.ok(size.every((s) => s > 0 && s <= 220), `${t.id} fits a 220 mm printer: ${size.map((s) => s.toFixed(1))}`);
  }
});

test("fit: an Arduino Uno on the chassis lines up with all four holes; 3 mm off is explained", async () => {
  const { PART_TEMPLATES, STOCK_BY_ID } = await import("../../src/lib/workshop/catalog");
  const { holeFit } = await import("../../src/lib/workshop/fit");
  const chassisDef = PART_TEMPLATES.find((t) => t.id === "robot-chassis")!.make();
  const chassis = evaluatePart(k, chassisDef);
  const holes = chassis.mounts.map((m) => ({ name: m.name, at: m.at, d: m.d ?? 0 }));
  const uno = STOCK_BY_ID["arduino-uno"];
  const at = (dx: number) => ({ pos: [chassis.params.uno_x + dx, chassis.params.uno_y, chassis.params.t] as [number, number, number], rot: [0, 0, 0] as [number, number, number] });
  const good = holeFit({ name: "Chassis", t: { pos: [0, 0, 0], rot: [0, 0, 0] }, holes }, { name: "Arduino Uno", t: at(0), holes: uno.holes });
  assert.equal(good.ok, true, good.messages.join("; "));
  assert.ok(good.matches.every((m) => m.offset < 0.01));
  const off = holeFit({ name: "Chassis", t: { pos: [0, 0, 0], rot: [0, 0, 0] }, holes }, { name: "Arduino Uno", t: at(3), holes: uno.holes });
  assert.equal(off.ok, false);
  assert.match(off.messages[0], /is 3\.0 mm away from Chassis/);
  // Rotating the board 180° about Z puts no hole where the chassis expects one.
  const turned = holeFit({ name: "Chassis", t: { pos: [0, 0, 0], rot: [0, 0, 0] }, holes }, { name: "Arduino Uno", t: { pos: [chassis.params.uno_x + 68.58, chassis.params.uno_y + 53.34, chassis.params.t], rot: [0, 0, 180] }, holes: uno.holes });
  assert.equal(turned.ok, false, "the Uno's holes are not symmetric");
});
