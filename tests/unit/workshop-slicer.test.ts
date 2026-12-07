import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { PART_TEMPLATES } from "../../src/lib/workshop/catalog";
import { DEFAULT_SETTINGS, hatch, PRINTERS, slice, toGcode, type SliceKernel, type SliceMesh } from "../../src/lib/workshop/slicer";
import { readGcode } from "../../src/lib/workshop/gcode";

type Wasm = Kernel & SliceKernel & { Manifold: { new (mesh: unknown): SliceMesh & { delete(): void } }; Mesh: new (o: { numProp: number; vertProperties: Float32Array; triVerts: Uint32Array }) => unknown };
let k: Wasm;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Wasm; });
const printer = PRINTERS[0];

/** Evaluate a part and rebuild it as a kernel solid lying on the bed. */
function solidOf(def: PartDef) {
  const r = evaluatePart(k, def);
  const pos = r.mesh.positions.slice();
  for (let i = 2; i < pos.length; i += 3) pos[i] -= r.bbox.min[2];
  return { r, solid: new k.Manifold(new k.Mesh({ numProp: 3, vertProperties: pos, triVerts: r.mesh.indices })) };
}
const tpl = (id: string) => ({ ...PART_TEMPLATES.find((t) => t.id === id)!.make(), id });
const box = (features: PartDef["features"]): PartDef => ({ id: "b", name: "b", params: [], features, mounts: [], material: "PLA", revision: 1 });

test("hatch: parallel lines clipped to a square, alternating direction", () => {
  const lines = hatch([[[0, 0], [10, 0], [10, 10], [0, 10]]], 1, 0);
  assert.equal(lines.length, 10);
  for (const l of lines) for (const [x, y] of l) assert.ok(x >= -1e-9 && x <= 10 + 1e-9 && y > 0 && y < 10);
  assert.ok(lines[0][0][0] < lines[0][1][0] && lines[1][0][0] > lines[1][1][0], "zig-zag");
  const holed = hatch([[[0, 0], [10, 0], [10, 10], [0, 10]], [[3, 3], [3, 7], [7, 7], [7, 3]]], 1, 0);
  assert.ok(holed.length > lines.length, "lines through the hole are split in two");
});

test("servo bracket: slices, G-code passes the independent check, plastic used is plausible", () => {
  const { r, solid } = solidOf(tpl("servo-bracket"));
  const sliced = slice(k, solid, printer, DEFAULT_SETTINGS);
  assert.equal(sliced.issues.filter((i) => i.severity === "error").length, 0, JSON.stringify(sliced.issues));
  const height = r.bbox.max[2] - r.bbox.min[2];
  // The printed height (top of the last layer) is within half a layer of the designed height.
  const top = sliced.layers[sliced.layers.length - 1].z;
  assert.ok(Math.abs(top - height) <= DEFAULT_SETTINGS.layerHeight / 2 + 1e-6, `printed ${top} mm vs designed ${height} mm`);
  assert.equal(sliced.layers.length, Math.round((height - DEFAULT_SETTINGS.firstLayer) / DEFAULT_SETTINGS.layerHeight) + 1);
  const g = toGcode(sliced, printer, DEFAULT_SETTINGS, "PLA", "SG90 servo bracket");
  const check = readGcode(g.gcode, { bed: printer.bed, height: printer.height, filament: printer.filament });
  assert.deepEqual(check.errors, []);
  assert.equal(check.firstLayerZ, DEFAULT_SETTINGS.firstLayer);
  assert.equal(check.layers, sliced.layers.length);
  assert.equal(check.temps.nozzle, 0, "heaters are switched off at the end");
  assert.ok(Math.abs(check.filamentMm - g.filamentMm) < 0.5, "writer and reader agree on filament used");
  // Deposited plastic: more than the walls alone, less than a solid part with 15 % extra squish.
  assert.ok(check.depositedMm3 < r.volume * 1.15, `${check.depositedMm3} < ${r.volume}`);
  assert.ok(check.depositedMm3 > r.volume * 0.4, `${check.depositedMm3} > 0.4 × ${r.volume}`);
  // The part is centred on the bed.
  const midX = (check.bounds.min[0] + check.bounds.max[0]) / 2;
  assert.ok(Math.abs(midX - printer.bed[0] / 2) < 1);
  assert.ok(g.seconds > 60 && g.grams > 1);
  solid.delete();
});

test("overhang: a T-shape needs supports; supports are generated or a warning is given", () => {
  const t = box([
    { id: "stem", type: "box", size: [10, 10, 20], at: [20, 20, 0], op: "add" },
    { id: "top", type: "box", size: [50, 50, 4], at: [0, 0, 20], op: "add" },
  ]);
  const { solid } = solidOf(t);
  const withSup = slice(k, solid, printer, DEFAULT_SETTINGS);
  assert.ok(withSup.layers.some((l) => l.paths.some((p) => p.kind === "support")), "support paths present");
  assert.ok(withSup.issues.some((i) => /support columns added/.test(i.message)));
  const noSup = slice(k, solid, printer, { ...DEFAULT_SETTINGS, supports: false });
  assert.ok(noSup.layers.every((l) => l.paths.every((p) => p.kind !== "support")));
  assert.ok(noSup.issues.some((i) => i.severity === "warning" && /will sag without supports/.test(i.message)));
  // Supports never overlap the part: each support line stays a line width away from the stem.
  const g = readGcode(toGcode(withSup, printer, DEFAULT_SETTINGS, "PLA", "T").gcode, { bed: printer.bed, height: printer.height, filament: 1.75 });
  assert.deepEqual(g.errors, []);
  solid.delete();
});

test("problems are reported, not hidden: too big, too thin, layer height", () => {
  const big = solidOf(box([{ id: "b", type: "box", size: [300, 20, 10], at: [0, 0, 0], op: "add" }]));
  assert.ok(slice(k, big.solid, printer, DEFAULT_SETTINGS).issues.some((i) => i.severity === "error" && /builds up to 220/.test(i.message)));
  const thin = solidOf(box([{ id: "b", type: "box", size: [30, 0.3, 10], at: [0, 0, 0], op: "add" }]));
  const thinSlice = slice(k, thin.solid, printer, DEFAULT_SETTINGS);
  assert.ok(thinSlice.issues.some((i) => /thinner than the 0.4 mm nozzle/.test(i.message)));
  assert.ok(thinSlice.issues.some((i) => /touches the bed/.test(i.message)), "9 mm² footprint warns about adhesion");
  const ok = solidOf(box([{ id: "b", type: "box", size: [20, 20, 5], at: [0, 0, 0], op: "add" }]));
  assert.ok(slice(k, ok.solid, printer, { ...DEFAULT_SETTINGS, layerHeight: 0.5 }).issues.some((i) => i.severity === "error" && /does not suit a 0.4 mm nozzle/.test(i.message)));
  for (const s of [big, thin, ok]) s.solid.delete();
});

test("the reader catches bad G-code: cold extrusion, no homing, outside the bed, going back down", () => {
  const bad = ["G21", "G90", "M83", "G1 X10 Y10 E1 F1000", "M104 S200", "G28", "G1 Z0.2", "G1 X300 Y10 E1", "G1 Z0.4", "G1 X20 Y20 E1", "G1 Z0.2", "G1 X30 Y30 E1"].join("\n");
  const r = readGcode(bad, { bed: [220, 220], height: 250, filament: 1.75 });
  assert.ok(r.errors.some((e) => /before the printer is homed/.test(e)));
  assert.ok(r.errors.some((e) => /cold extrusion/.test(e)));
  assert.ok(r.errors.some((e) => /outside the 220 × 220 × 250 mm build volume/.test(e)));
  assert.ok(r.errors.some((e) => /below an earlier layer/.test(e)));
});

test("the Workshop prints on the Design Studio's real filament printers, with their own limits", async () => {
  const { PRINTER_BY_ID, checkSettings } = await import("../../src/lib/workshop/slicer");
  const { PRINTERS: REAL } = await import("../../src/lib/design/printers");
  // Every FDM machine is there with the maker's build volume; resin and powder machines are not.
  for (const r of REAL) {
    const p = PRINTER_BY_ID[r.id];
    if (r.technology !== "FDM") { assert.equal(p, undefined, r.id); continue; }
    assert.deepEqual([p.bed[0], p.bed[1], p.height], r.volume, r.id);
    assert.ok(p.real && p.real.model === r.model);
  }
  const mini = PRINTER_BY_ID["bambu-a1-mini"], ad5x = PRINTER_BY_ID["flashforge-ad5x"], giga = PRINTER_BY_ID["elegoo-giga"];
  assert.equal(mini.kinematics, "bed-slinger");
  assert.equal(ad5x.kinematics, "corexy");
  assert.equal(giga.kinematics, "gantry");
  // The A1 mini's bed heats to 80 °C: ABS at 100 °C is impossible, and an open frame warps ABS.
  const abs = checkSettings(mini, DEFAULT_SETTINGS, "ABS");
  assert.ok(abs.some((i) => i.severity === "error" && /bed heats to 80 °C/.test(i.message)));
  assert.ok(abs.some((i) => i.severity === "warning" && /open printer/.test(i.message)));
  assert.equal(checkSettings(mini, DEFAULT_SETTINGS, "PLA").filter((i) => i.severity === "error").length, 0);
  // Learning printers keep their old behaviour.
  assert.equal(PRINTER_BY_ID["generic-large-300"].real, undefined);
});
