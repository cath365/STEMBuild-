import { test } from "node:test";
import assert from "node:assert/strict";
import { addLayer, deleteLayer, layerList, layerNewShapes, moveToLayer, setLayerFlag, visibleSketch } from "../../src/lib/workshop/layers";
import { applySketch, cleanSketch, type Sketch, type SkPt, type SkShape } from "../../src/lib/workshop/sketch";
import { editPick, startTool, textInput, prompt, type Board, type Defaults } from "../../src/lib/workshop/sketch-commands";
import { driveDim } from "../../src/lib/workshop/dims";
import { offsetShape } from "../../src/lib/workshop/offset";
import { planDxf, planEntities, planSvg } from "../../src/lib/workshop/plan-export";
import { footprintShapes } from "../../src/lib/workshop/footprints";
import { COMPONENT_DATA } from "../../src/lib/workshop/component-data";

const DEF: Defaults = { h: 3, wallH: 60, thick: 4, op: "auto" };
let n = 0;
const id = () => `l${++n}`;
const rect = (sid: string, a: SkPt, b: SkPt, layer?: string): SkShape => ({ id: sid, kind: "rect", pts: [a, b], h: 3, op: "auto", v: 2, ...(layer ? { layer } : {}) });
const circle = (sid: string, c: SkPt, r: number, layer?: string): SkShape => ({ id: sid, kind: "circle", pts: [c, [c[0] + r, c[1]]], h: 3, op: "auto", v: 2, ...(layer ? { layer } : {}) });
const ok = <T,>(r: T | { error: string }): T => { assert.ok(!(r && typeof r === "object" && "error" in r), (r as { error?: string }).error); return r as T; };

test("layers: add, find whatever the case, refuse bad names, delete only when empty", () => {
  let sk: Sketch = { grid: 5, shapes: [rect("a", [0, 0], [10, 10])] };
  assert.deepEqual(layerList(sk).map((l) => l.name), ["Default"]);
  sk = ok(addLayer(sk, "Lid")).sketch;
  assert.equal(ok(addLayer(sk, "lid")).name, "Lid", "the same layer, not a second one");
  assert.ok("error" in addLayer(sk, "two words"));
  assert.ok("error" in addLayer(sk, "-x"));
  sk = moveToLayer(sk, ["a"], "Lid");
  assert.equal(sk.shapes[0].layer, "Lid");
  assert.match((deleteLayer(sk, "Lid") as { error: string }).error, /still has 1 shape/);
  assert.ok("error" in deleteLayer(sk, "Default"));
  sk = moveToLayer(sk, ["a"], "Default");
  assert.equal(sk.shapes[0].layer, undefined, "Default is no layer field");
  assert.equal(ok(deleteLayer(sk, "Lid")).sketch.layers, undefined);
});

test("layers: hidden is off the plan and out of the files, but still builds in 3D", () => {
  let sk: Sketch = { grid: 5, shapes: [rect("p", [0, 0], [60, 40]), circle("h", [30, 20], 1.7, "Holes")], layers: [{ name: "Holes" }] };
  sk = setLayerFlag(sk, "Holes", "hidden", true);
  assert.deepEqual(visibleSketch(sk).shapes.map((s) => s.id), ["p"]);
  assert.ok(!planEntities(sk).some((e) => e.type === "circle"), "a hidden layer is not exported");
  assert.ok(!planSvg(sk).includes("<circle"));
  const part = applySketch({ id: "x", name: "P", params: [], features: [], mounts: [], material: "PLA", revision: 1 }, sk);
  assert.equal(part.features.length, 2, "both shapes still build");
  // Shown again: the hole is exported on its layer's own DXF layer.
  sk = setLayerFlag(sk, "Holes", "hidden", false);
  const dxf = planDxf(sk);
  assert.match(dxf, /CIRCLE\r\n {2}8\r\nHOLES_HOLES\r\n/);
  assert.match(dxf, /LAYER\r\n {2}2\r\nHOLES_HOLES\r\n 70\r\n0\r\n 62\r\n1\r\n/, "declared, red like every hole layer");
  assert.match(dxf, /POLYLINE\r\n {2}8\r\nOUTLINE\r\n/, "Default-layer shapes keep the plain names");
  // The Default layer can be hidden and locked too, and is listed only while it is.
  const d = setLayerFlag(sk, "Default", "locked", true);
  assert.deepEqual(d.layers?.map((l) => l.name), ["Holes", "Default"]);
  assert.deepEqual(setLayerFlag(d, "Default", "locked", false).layers?.map((l) => l.name), ["Holes"]);
});

test("layers: locked shapes cannot be picked, erased or driven", () => {
  const sk: Sketch = { grid: 5, shapes: [rect("p", [0, 0], [60, 40], "Base"), circle("h", [30, 20], 1.7)], layers: [{ name: "Base", locked: true }] };
  const b: Board = { sk, tool: "select", draft: null };
  assert.match(editPick(startTool(b, "move").board, "p").msg?.text ?? "", /locked layer Base/);
  assert.equal(editPick(startTool(b, "move").board, "h").msg, undefined);
  // A locked shape chosen first is not picked: E waits instead of erasing it.
  const e = startTool({ ...b, sel: "p" }, "erase");
  assert.equal(e.board.sk.shapes.length, 2);
  assert.match(prompt(e.board), /Erase: click the shapes/);
  const r = driveDim(sk, { id: "d", shape: "p", kind: "aligned", edge: 0 }, 70);
  assert.ok("error" in r && /locked/.test(r.error));
});

test("LA command and new shapes: drawn on the current layer; copies and offsets keep theirs", () => {
  let b: Board = { sk: { grid: 5, shapes: [] }, tool: "select", draft: null };
  b = textInput(b, "LA", null, DEF, id).board;
  const s = textInput(b, "Vents", null, DEF, id);
  assert.match(s.msg?.text ?? "", /New layer Vents/);
  b = s.board;
  assert.equal(b.layer, "Vents");
  assert.deepEqual(b.sk.layers, [{ name: "Vents" }]);
  // The board puts what a command adds on the current layer.
  const before = b.sk;
  const after = textInput(textInput(textInput(b, "REC", null, DEF, id).board, "0,0", null, DEF, id).board, "10,10", null, DEF, id).board.sk;
  const placed = layerNewShapes(before, after, b.layer);
  assert.equal(placed.shapes[0].layer, "Vents");
  assert.equal(layerNewShapes(before, after, undefined).shapes[0].layer, undefined);
  // An offset copy stays on its source's layer.
  const o = offsetShape(rect("a", [0, 0], [10, 10], "Vents"), 2, [20, 20], id);
  assert.ok("shape" in o && o.shape.layer === "Vents");
  // LA, then Default: back to the Default layer.
  assert.equal(textInput(textInput(b, "LA", null, DEF, id).board, "default", null, DEF, id).board.layer, undefined);
  // A placed part goes on a layer as a whole.
  const uno = footprintShapes(COMPONENT_DATA["arduino-uno"], [0, 0], 0, "clear", 3, id, "g1");
  const moved = moveToLayer({ grid: 5, shapes: uno, layers: [{ name: "Parts" }] }, [uno[2].id], "Parts");
  assert.ok(moved.shapes.every((x) => x.layer === "Parts"));
});

test("layers are saved with the sketch and checked when read", () => {
  const sk = cleanSketch(JSON.parse(JSON.stringify({ grid: 5,
    shapes: [rect("a", [0, 0], [1, 1], "Lid"), rect("b", [0, 0], [1, 1], "Nowhere"), rect("c", [0, 0], [1, 1], "bad name")],
    layers: [{ name: "Lid", hidden: true, locked: "yes" }, { name: "lid" }, { name: "has space" }, { name: "Default", locked: true }] })))!;
  assert.deepEqual(sk.layers, [{ name: "Lid", hidden: true }, { name: "Default", locked: true }]);
  assert.deepEqual(sk.shapes.map((s) => s.layer), ["Lid", undefined, undefined], "a shape on a missing layer goes to Default");
});
