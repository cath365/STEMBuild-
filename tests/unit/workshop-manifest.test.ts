import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel } from "../../src/lib/workshop/cad";
import { PART_TEMPLATES } from "../../src/lib/workshop/catalog";
import { manifest } from "../../src/lib/workshop/manifest";
import { toThreeMf } from "../../src/lib/workshop/mesh-export";
import { parse3mf } from "../../src/lib/workshop/mesh-import";
import { newProject, parseProject, type PrintRecord } from "../../src/lib/workshop/project";

let k: Kernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Kernel; });
const rec = (at = 1): PrintRecord => ({ printer: "Generic", material: "PLA", layers: 20, seconds: 600, grams: 12.5, layerHeight: 0.2, infill: 20, at });
const part = (id: string, tpl: string, revision = 1) => ({ ...PART_TEMPLATES.find((t) => t.id === tpl)!.make(), id, revision });

test("manifest: printed, still to print, changed since printing, bought parts and dependencies", () => {
  const p = newProject("Smart dustbin");
  p.parts.push(part("body", "bin-body"), part("lid", "bin-lid", 2), part("bracket", "servo-bracket"));
  p.prints.push({ partId: "body", revision: 1, record: rec() }, { partId: "lid", revision: 1, record: rec() });
  p.bodies.push(
    { id: "b1", kind: "custom", partId: "body", name: "Dustbin body", t: { pos: [0, 0, 0], rot: [0, 0, 0] }, colour: "#4f8fd6" },
    { id: "b2", kind: "custom", partId: "lid", name: "Dustbin lid", t: { pos: [0, 0, 140], rot: [0, 0, 0] }, colour: "#4f8fd6" },
    { id: "u", kind: "stock", stockId: "arduino-uno", name: "Arduino Uno R3", t: { pos: [0, 0, 0], rot: [0, 0, 0] } },
    { id: "s1", kind: "stock", stockId: "m3-screw-10", name: "M3 screw", t: { pos: [0, 0, 0], rot: [0, 0, 0] } },
    { id: "s2", kind: "stock", stockId: "m3-screw-10", name: "M3 screw", t: { pos: [0, 0, 0], rot: [0, 0, 0] } },
  );
  p.joints.push({ id: "j", type: "revolute", name: "Lid hinge", parent: "b1", child: "b2", origin: [60, 104, 135], axis: "x", min: 0, max: 110, value: 0 });
  const m = manifest(p);
  assert.deepEqual(m.printed.map((x) => x.part.id), ["body"]);
  assert.equal(m.printed[0].placed, 1);
  assert.deepEqual(m.awaiting.map((x) => [x.part.id, x.reason]), [["lid", "changed since it was printed (printed revision 1, now revision 2)"], ["bracket", "not printed yet"]]);
  assert.deepEqual(m.bought.map((b) => [b.stock.id, b.count, b.kind]), [["arduino-uno", 1, "electronics"], ["m3-screw-10", 2, "fastener"]]);
  assert.deepEqual(m.dependencies, ["Dustbin lid turns on Dustbin body (Lid hinge)"]);
  assert.equal(m.ready, false);
});

test("project files: print records survive save and reload; older files without them still open; bad records are dropped", () => {
  const p = newProject("Car");
  p.parts.push(part("w", "robot-wheel"));
  p.prints.push({ partId: "w", revision: 1, record: rec(5) });
  const back = parseProject(JSON.stringify(p))!;
  assert.deepEqual(back.prints, p.prints);
  const { prints: _drop, ...old } = p;
  void _drop;
  assert.deepEqual(parseProject(JSON.stringify(old))!.prints, [], "a project saved before print records existed");
  const bad = parseProject({ ...p, prints: [{ partId: "missing", revision: 1, record: rec() }, { partId: "w", revision: 1, record: { ...rec(), grams: "lots" } }] })!;
  assert.deepEqual(bad.prints, []);
});

test("3MF export: the importer reads back the same solid", async () => {
  const r = evaluatePart(k, part("g", "spur-gear"));
  const back = await parse3mf(toThreeMf(r.mesh, "Gear <m=1.5>"));
  assert.equal(back.triangles, r.mesh.indices.length / 3);
  // Volume from the re-read triangles (divergence theorem).
  let vol = 0;
  const P = back.positions, I = back.indices;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    vol += (P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c])) / 6;
  }
  assert.ok(Math.abs(vol - r.volume) < r.volume * 1e-3, `${vol} vs ${r.volume}`);
});
