import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import Module from "manifold-3d";
import { evaluatePart, type Kernel } from "../../src/lib/workshop/cad";
import { PART_TEMPLATES } from "../../src/lib/workshop/catalog";
import { toBinaryStl } from "../../src/lib/workshop/mesh-export";
import { newProject, parseProject } from "../../src/lib/workshop/project";
import { evaluate } from "../../src/lib/workshop/expr";

let k: Kernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Kernel; });

test("project: a full project round-trips through its file format unchanged", () => {
  const p = newProject("Automatic Smart Dustbin");
  const bracket = { ...PART_TEMPLATES.find((t) => t.id === "servo-bracket")!.make(), id: "p1" };
  p.parts.push(bracket);
  p.bodies.push({ id: "b1", kind: "custom", partId: "p1", name: "Bracket", t: { pos: [10, 20, 0], rot: [0, 0, 90] }, colour: "#4f8fd6" });
  p.bodies.push({ id: "b2", kind: "stock", stockId: "sg90", name: "Servo", t: { pos: [0, 0, 40], rot: [90, 0, 0] } });
  p.joints.push({ id: "j1", type: "revolute", name: "Lid hinge", parent: "b1", child: "b2", origin: [0, 0, 40], axis: "x", min: 0, max: 110, value: 0 });
  const back = parseProject(JSON.stringify(p));
  assert.deepEqual(back, p);
});

test("project: hostile or broken files are cleaned or refused", () => {
  assert.equal(parseProject("not json"), null);
  assert.equal(parseProject({ version: 2, id: "x" }), null);
  const p = parseProject({
    version: 1, id: "ok", name: "<b>x</b>".repeat(50),
    parts: [{ id: "p1", name: "bad", params: [{ name: "w; drop", value: 3 }, { name: "w", value: "this['x'].y" }, { name: "h", value: "alert(1)" }], features: [{ id: "f", type: "box", size: [1, 2, "constructor.constructor('x')()"], at: [0, 0, 0], op: "add" }, { id: "g", type: "teleporter" }], mounts: [] }],
    bodies: [{ id: "b1", kind: "custom", partId: "missing", name: "x", t: { pos: [0, 0, 0], rot: [0, 0, 0] } }, { id: "b2", kind: "stock", stockId: "not-a-part", t: {} }, { id: "b3", kind: "stock", stockId: "arduino-uno", t: { pos: [1e9, 0, 0], rot: [0, 0, 0] } }],
    joints: [{ id: "j", parent: "b3", child: "b3" }],
  })!;
  assert.ok(p.name.length <= 80);
  assert.deepEqual(p.parts[0].params.map((x) => x.name), ["w", "h"]);
  assert.equal(p.parts[0].params[0].value, 0, "an expression with quotes / brackets is refused");
  // Plain-character text survives the file cleaner, but the expression evaluator only knows maths functions.
  assert.throws(() => evaluate(p.parts[0].params[1].value, {}), /alert/);
  assert.equal(p.parts[0].features.length, 1, "unknown feature types are dropped");
  assert.equal((p.parts[0].features[0] as { size: unknown[] }).size[2], 0);
  assert.deepEqual(p.bodies.map((b) => b.id), ["b3"], "bodies pointing at missing parts are dropped");
  assert.deepEqual(p.bodies[0].t.pos, [0, 0, 0], "absurd coordinates are reset");
  assert.equal(p.joints.length, 0, "a joint from a body to itself is refused");
});

test("STL export: binary layout, triangle count and volume read back independently", () => {
  const r = evaluatePart(k, { ...PART_TEMPLATES.find((t) => t.id === "motor-bracket")!.make(), id: "m" });
  const stl = toBinaryStl(r.mesh, "TT motor bracket");
  const dv = new DataView(stl.buffer);
  const n = dv.getUint32(80, true);
  assert.equal(n, r.mesh.indices.length / 3);
  assert.equal(stl.length, 84 + n * 50);
  // Volume from the STL's own triangles (divergence theorem), independent of the kernel.
  let vol = 0;
  for (let t = 0; t < n; t++) {
    const o = 84 + t * 50 + 12;
    const v = Array.from({ length: 9 }, (_, i) => dv.getFloat32(o + i * 4, true));
    vol += (v[0] * (v[4] * v[8] - v[5] * v[7]) - v[1] * (v[3] * v[8] - v[5] * v[6]) + v[2] * (v[3] * v[7] - v[4] * v[6])) / 6;
  }
  assert.ok(Math.abs(vol - r.volume) < r.volume * 0.001, `${vol} vs ${r.volume}`);
});

test("the served geometry kernel is byte-identical to the installed package", () => {
  const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
  assert.equal(sha("public/workshop/manifold-3.5.5.wasm"), sha("node_modules/manifold-3d/manifold.wasm"));
  assert.equal(JSON.parse(readFileSync("node_modules/manifold-3d/package.json", "utf8")).version, "3.5.5");
});
