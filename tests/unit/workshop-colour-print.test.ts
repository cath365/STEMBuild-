import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { DEFAULT_SETTINGS, PRINTER_BY_ID, slice, sliceColours, toGcode, type SliceKernel, type SliceMesh } from "../../src/lib/workshop/slicer";
import { readGcode } from "../../src/lib/workshop/gcode";
import { PrinterMachine } from "../../src/lib/workshop/machine";

type Wasm = Kernel & SliceKernel & { Manifold: { new (m: unknown): SliceMesh & { delete(): void } } };
let k: Wasm;
before(async () => { const w = await Module(); w.setup(); k = w as unknown as Wasm; });
const printer = PRINTER_BY_ID["generic-220"];
const toSolid = (mesh: { positions: Float32Array; indices: Uint32Array }) => new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices }));
const opts = { bed: printer.bed, height: printer.height, filament: printer.filament };

test("colour change by height: M600 at the right layer; the reader and the printer pause for the swap", () => {
  const def: PartDef = { id: "tag", name: "Name tag", params: [], features: [{ id: "b", type: "box", size: [30, 15, 3], at: [0, 0, 0], op: "add" }], mounts: [], material: "PLA", colour: "#f2f2f0", revision: 1 };
  const r = evaluatePart(k, def);
  const solid = toSolid(r.mesh);
  const s = { ...DEFAULT_SETTINGS, colour: "#f2f2f0", colourChanges: [{ z: 2, colour: "#d62828" }] };
  const g = toGcode(slice(k, solid, printer, s), printer, s, "PLA", def.name);
  solid.delete();
  assert.equal(g.colourChanges, 1);
  const lines = g.gcode.split("\n");
  const m600 = lines.findIndex((l) => l.startsWith("M600"));
  const layerBefore = lines.slice(0, m600).reverse().find((l) => l.startsWith(";LAYER:"));
  const zLine = lines.slice(0, m600).reverse().find((l) => /^G1 Z/.test(l))!;
  assert.ok(Number(/Z([\d.]+)/.exec(zLine)![1]) >= 2, `change happens at or above 2 mm (${layerBefore}, ${zLine})`);
  const check = readGcode(g.gcode, opts);
  assert.deepEqual(check.errors, []);
  assert.deepEqual(check.colours, ["#f2f2f0", "#d62828"]);
  assert.ok(check.moves.filter((m) => m.extrude && m.z < 2).every((m) => m.colour === "#f2f2f0"));
  assert.ok(check.moves.filter((m) => m.extrude && m.z > 2.1).every((m) => m.colour === "#d62828"));
  assert.ok(g.gramsByColour!["#f2f2f0"] > 0 && g.gramsByColour!["#d62828"] > 0);
  // The virtual printer stops at the M600 and asks for the red spool.
  const mc = new PrinterMachine(printer);
  mc.powerOn(); mc.load(check); mc.start();
  for (let i = 0; i < 200000 && mc.state !== "paused" && mc.state !== "done"; i++) mc.tick(5);
  assert.equal(mc.state, "paused");
  assert.equal(mc.awaitingColour, "#d62828");
  mc.resume();
  assert.equal(mc.awaitingColour, null);
  for (let i = 0; i < 400000 && (mc.state as string) !== "done"; i++) mc.tick(5);
  assert.equal(mc.state, "done");
});

test("multi-colour by region: each colour on its own tool, purge tower after changes, checked G-code", () => {
  const def: PartDef = { id: "flag", name: "Two-colour plate", params: [], colour: "#1f6fd6", revision: 1, material: "PLA", mounts: [], features: [
    { id: "plate", type: "box", size: [40, 20, 4], at: [0, 0, 0], op: "add" },
    { id: "logo", type: "box", size: [10, 10, 2], at: [15, 5, 4], op: "add", colour: "#f6c90e" },
  ] };
  const r = evaluatePart(k, def);
  assert.equal(r.regions?.length, 2);
  const whole = toSolid(r.mesh);
  const regions = r.regions!.map((x) => ({ colour: x.colour, mesh: toSolid(x.mesh) }));
  const s = { ...DEFAULT_SETTINGS, colour: def.colour };
  const sliced = sliceColours(k, whole, regions, printer, s);
  assert.deepEqual(sliced.issues.filter((i) => i.severity === "error"), []);
  assert.deepEqual([...sliced.tools!].sort(), ["#1f6fd6", "#f6c90e"]);
  const g = toGcode(sliced, printer, s, "PLA", def.name);
  whole.delete(); for (const x of regions) x.mesh.delete();
  assert.ok(g.toolChanges! >= 1, "at least one tool change");
  assert.ok(/^T1 ; tool change/m.test(g.gcode));
  const check = readGcode(g.gcode, opts);
  assert.deepEqual(check.errors, []);
  assert.equal(check.colours.length, 2);
  // The yellow logo only prints above the plate (z > 4 mm); the tower is beside the part.
  const yellow = check.moves.filter((m) => m.extrude && m.colour === "#f6c90e" && m.type !== "tower");
  assert.ok(yellow.length > 0 && yellow.every((m) => m.z > 4), "yellow only in the logo");
  const tower = check.moves.filter((m) => m.extrude && m.type === "tower");
  assert.ok(tower.length > 0, "purge tower printed");
  const partMaxX = Math.max(...check.moves.filter((m) => m.extrude && m.type !== "tower" && m.type !== "skirt").map((m) => m.x));
  assert.ok(tower.every((m) => m.x > partMaxX), "tower stands clear of the part");
  // Steps: the printer switches tools without pausing.
  const tools = check.steps.filter((st) => st.k === "tool");
  assert.ok(tools.length >= 2);
  const mc = new PrinterMachine(printer);
  mc.powerOn(); mc.load(check); mc.start();
  for (let i = 0; i < 600000 && mc.state !== "done"; i++) mc.tick(5);
  assert.equal(mc.state, "done");
  // Five colours is more than a four-spool unit holds.
  const five: PartDef = { ...def, features: [def.features[0], ...["#d62828", "#2e9e44", "#7b3fbf", "#f06aa8"].map((c, i) => ({ id: `d${i}`, type: "box" as const, size: [4, 4, 2] as [number, number, number], at: [2 + i * 8, 2, 4] as [number, number, number], op: "add" as const, colour: c }))] };
  const r5 = evaluatePart(k, five);
  const w5 = toSolid(r5.mesh), reg5 = r5.regions!.map((x) => ({ colour: x.colour, mesh: toSolid(x.mesh) }));
  const s5 = sliceColours(k, w5, reg5, printer, s);
  w5.delete(); for (const x of reg5) x.mesh.delete();
  assert.match(s5.issues.find((i) => i.severity === "error")!.message, /holds 4 spools/);
});
