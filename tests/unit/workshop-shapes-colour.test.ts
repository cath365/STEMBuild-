import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef, type Feature } from "../../src/lib/workshop/cad";

let k: Kernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Kernel; });
const part = (features: Feature[], extra: Partial<PartDef> = {}): PartDef => ({ id: "p", name: "Test", params: [], features, mounts: [], material: "PLA", revision: 1, ...extra });
const near = (a: number, b: number, tol: number, msg: string) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test("new shapes: sphere, cone, ring and spun profile have the right volumes", () => {
  const sphere = evaluatePart(k, part([{ id: "s", type: "sphere", d: 20, at: [0, 0, 10], op: "add" }]));
  near(sphere.volume, (4 / 3) * Math.PI * 10 ** 3, 4189 * 0.03, "sphere");
  assert.equal(sphere.watertight, true);
  const cone = evaluatePart(k, part([{ id: "c", type: "cone", d1: 20, d2: 0, h: 30, at: [0, 0, 0], axis: "z", op: "add" }]));
  near(cone.volume, (Math.PI * 10 ** 2 * 30) / 3, 3142 * 0.03, "cone");
  near(cone.bbox.max[2], 30, 1e-6, "cone height");
  const ring = evaluatePart(k, part([{ id: "t", type: "torus", d: 40, tube: 6, at: [0, 0, 3], axis: "z", op: "add" }]));
  near(ring.volume, 2 * Math.PI ** 2 * 20 * 3 ** 2, 3553 * 0.03, "ring");
  assert.equal(ring.genus, 1, "a ring has one hole through it");
  // A cylinder 10 mm radius × 20 mm made by spinning a rectangle.
  const vase = evaluatePart(k, part([{ id: "v", type: "revolve", profile: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 20 }, { x: 0, y: 20 }], at: [0, 0, 0], axis: "z", op: "add" }]));
  near(vase.volume, Math.PI * 100 * 20, 6283 * 0.03, "spun profile");
  assert.throws(() => evaluatePart(k, part([{ id: "v", type: "revolve", profile: [{ x: -1, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }], at: [0, 0, 0], axis: "z", op: "add" }])), /cannot be negative/);
  assert.throws(() => evaluatePart(k, part([{ id: "t", type: "torus", d: 5, tube: 6, at: [0, 0, 0], axis: "z", op: "add" }])), /larger than its thickness/);
});

test("shell hollows a solid; open top makes a cup", () => {
  const box: Feature = { id: "b", type: "box", size: [30, 30, 30], at: [0, 0, 0], op: "add" };
  const solid = evaluatePart(k, part([box]));
  const hollow = evaluatePart(k, part([box, { id: "sh", type: "shell", wall: 2 }]));
  // Walls of 2 mm: the inside is about 26³ (corners rounded by the erosion, so a little more remains).
  assert.ok(hollow.volume < solid.volume - 26 ** 3 * 0.9 && hollow.volume > solid.volume - 26 ** 3 * 1.01, `hollow volume ${hollow.volume}`);
  assert.equal(hollow.watertight, true);
  const cup = evaluatePart(k, part([box, { id: "sh", type: "shell", wall: 2, openTop: true }]));
  assert.ok(cup.volume < hollow.volume, "opening the top removes the lid");
  assert.equal(cup.genus, 0);
  assert.throws(() => evaluatePart(k, part([box, { id: "sh", type: "shell", wall: 0.2 }])), /at least 0.4 mm/);
});

test("colour regions: later features win, the rest is the part colour, volumes add up", () => {
  const def = part([
    { id: "base", type: "box", size: [40, 20, 10], at: [0, 0, 0], op: "add" },
    { id: "red", type: "box", size: [10, 20, 10], at: [30, 0, 0], op: "add", colour: "#E5484D" },
    { id: "cap", type: "box", size: [40, 20, 4], at: [0, 0, 10], op: "add", colour: "#3fb950" },
    { id: "hole", type: "hole", d: 4, at: [20, 10, 0], axis: "z" },
  ], { colour: "#FFFFFF" });
  const r = evaluatePart(k, def);
  assert.ok(r.regions, "multi-colour part has regions");
  const byColour = Object.fromEntries(r.regions!.map((x) => [x.colour, x.volume]));
  assert.deepEqual(Object.keys(byColour).sort(), ["#3fb950", "#e5484d", "#ffffff"]);
  const holeVol = (h: number) => Math.PI * 4 * h;
  near(byColour["#e5484d"], 10 * 20 * 10, 1, "red end");
  near(byColour["#3fb950"], 40 * 20 * 4 - holeVol(4), 2, "green cap (hole goes through it)");
  near(byColour["#ffffff"], 30 * 20 * 10 - holeVol(10), 2, "white body");
  near(r.regions!.reduce((s, x) => s + x.volume, 0), r.volume, 1, "regions add up to the part");
  // Mirrored copies keep their colour.
  const mirrored = evaluatePart(k, part([
    { id: "base", type: "box", size: [40, 20, 10], at: [0, 0, 0], op: "add" },
    { id: "dot", type: "cylinder", d: 6, h: 2, at: [5, 10, 10], axis: "z", op: "add", colour: "#58a6ff" },
    { id: "m", type: "mirror", of: ["dot"], plane: "x", offset: 20 },
  ]));
  near(Object.fromEntries(mirrored.regions!.map((x) => [x.colour, x.volume]))["#58a6ff"], 2 * Math.PI * 9 * 2, 3, "two blue dots");
  // One colour throughout: no regions.
  assert.equal(evaluatePart(k, part([{ id: "b", type: "box", size: [5, 5, 5], at: [0, 0, 0], op: "add", colour: "#ffffff" }], { colour: "#ffffff" })).regions, undefined);
});
