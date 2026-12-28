import { test, before } from "node:test";
import assert from "node:assert/strict";
import Module from "manifold-3d";
import { evaluatePart, type Kernel, type PartDef } from "../../src/lib/workshop/cad";
import { COMPONENT_DATA } from "../../src/lib/workshop/component-data";
import { findPart, footprintShapes, partData, place, placeNote, plateHole, screwFor, setGroupMount, TYPED_NAME } from "../../src/lib/workshop/footprints";
import { applySketch, circlePoly, cleanSketch, dist, forPrinting, hasCompensatedHoles, isFlat, polyArea, resolveSketch, sketchFeatures, type Sketch, type SkPt, type SkShape } from "../../src/lib/workshop/sketch";
import { cancel, drawing, prompt, textInput, type Board, type Defaults, type Step } from "../../src/lib/workshop/sketch-commands";
import { snapPoints } from "../../src/lib/workshop/snaps";

let k: Kernel;
before(async () => { const wasm = await Module(); wasm.setup(); k = wasm as unknown as Kernel; });

const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);
const nearPt = (a: SkPt, b: SkPt, what: string) => { near(a[0], b[0], 1e-9, `${what} x`); near(a[1], b[1], 1e-9, `${what} y`); };
const part = (sk: Sketch): PartDef => applySketch({ id: "p", name: "Plate", params: [], features: [], mounts: [], material: "PLA", revision: 1 }, sk);
const holeArea = (d: number) => Math.abs(polyArea(circlePoly([0, 0], d / 2, true)));
const UNO = COMPONENT_DATA["arduino-uno"];
let n = 0;
const newId = () => `s${++n}`;
const DEF: Defaults = { h: 10, wallH: 60, thick: 4, op: "auto" };
const holesOf = (shapes: SkShape[]) => shapes.filter((s) => s.comp?.role === "hole");

test("place: 90° steps anticlockwise, exact; with the board's size the base stays its lower-left corner", () => {
  // Without a size: turned round the base.
  nearPt(place([13.97, 2.54], [10, 10], 0), [23.97, 12.54], "0°");
  nearPt(place([13.97, 2.54], [10, 10], 90), [7.46, 23.97], "90°");
  nearPt(place([13.97, 2.54], [10, 10], 180), [-3.97, 7.46], "180°");
  nearPt(place([13.97, 2.54], [10, 10], 270), [12.54, -3.97], "270°");
  nearPt(place([13.97, 2.54], [10, 10], 360), [23.97, 12.54], "360° = 0°");
  nearPt(place([13.97, 2.54], [10, 10], -90), [12.54, -3.97], "-90° = 270°");
  assert.ok(!Object.is(place([0, 0], [0, 0], 180)[0], -0), "no -0 in saved points");
  // With the Uno's size (68.58 × 53.34): turned, then moved so it still starts at the base.
  const S: SkPt = [68.58, 53.34];
  nearPt(place([13.97, 2.54], [10, 10], 90, S), [60.8, 23.97], "90°, sized");
  nearPt(place([13.97, 2.54], [10, 10], 180, S), [64.61, 60.8], "180°, sized");
  nearPt(place([13.97, 2.54], [10, 10], 270, S), [12.54, 64.61], "270°, sized");
  for (const rot of [0, 90, 180, 270]) {
    const c = [place([0, 0], [10, 10], rot, S), place([68.58, 53.34], [10, 10], rot, S)];
    nearPt([Math.min(c[0][0], c[1][0]), Math.min(c[0][1], c[1][1])], [10, 10], `${rot}°: the board's lower-left corner is the base`);
  }
});

test("hole presets: the screw from the board's hole, and the plate hole for each fixing", () => {
  assert.equal(screwFor(2.2), "M2"); assert.equal(screwFor(2.7), "M2.5"); assert.equal(screwFor(3.2), "M3");
  assert.equal(screwFor(4.2), "M4"); assert.equal(screwFor(5.3), "M5");
  assert.deepEqual([plateHole(3.2, "clear").d, plateHole(3.2, "tap").d, plateHole(3.2, "insert").d], [3.4, 2.8, 4.0]);
  assert.equal(plateHole(2.2, "clear").d, 2.4); assert.equal(plateHole(2.7, "clear").d, 2.9);
  assert.equal(plateHole(4.2, "clear").d, 4.5); assert.equal(plateHole(5.3, "clear").d, 5.5);
  assert.equal(plateHole(3.2, "clear").note, undefined);
  // No self-tapping preset for M2.5: the clearance hole is used, and the user is told.
  const fb = plateHole(2.7, "tap");
  assert.equal(fb.d, 2.9); assert.match(fb.note!, /No self-tapping screw preset for M2\.5/);
});

test("Arduino Uno footprint: outline, port zones and the 4 holes at their real positions", () => {
  const shapes = footprintShapes(UNO, [10, 10], 0, "clear", 10, newId, "g1");
  const outline = shapes.filter((s) => s.comp?.role === "outline");
  assert.equal(outline.length, 1);
  assert.deepEqual(outline[0].pts, [[10, 10], [78.58, 63.34]]);
  assert.equal(outline[0].name, "Arduino Uno R3");
  assert.equal(shapes.filter((s) => s.comp?.role === "port").length, 2, "USB-B and power jack");
  // The USB-B zone sticks out of the -x edge by its overhang, between its real positions along the edge.
  const usb = shapes.find((s) => s.name === "USB-B")!;
  assert.deepEqual(usb.pts, [[3.66, 42.2], [10, 54]]);
  const holes = holesOf(shapes);
  assert.equal(holes.length, 4);
  const want: SkPt[] = [[23.97, 12.54], [25.24, 60.8], [76.04, 45.56], [76.04, 17.62]];
  holes.forEach((h, i) => {
    nearPt(h.pts[0], want[i], `hole ${i + 1}`);
    near(dist(h.pts[0], h.pts[1]) * 2, 3.4, 1e-9, `hole ${i + 1} Ø (M3 clearance)`);
    assert.equal(h.op, "auto"); assert.equal(h.v, 2); assert.equal(h.comp!.boardD, 3.2); assert.equal(h.comp!.mount, "clear");
  });
  for (const s of shapes) assert.equal(s.comp!.group, "g1");
  for (const s of shapes.filter((x) => x.guide)) assert.ok(isFlat(s), "guides never become solid");
  // The holes are snap points (their centres), for drawing round them.
  const sp = snapPoints({ grid: 5, shapes });
  for (const p of want) assert.ok(sp.cen.some((q) => dist(q, p) < 1e-9), `centre snap at ${p}`);
});

test("turned 90°: the Uno's holes are turned with it, and it still starts at the point given", () => {
  const shapes = footprintShapes(UNO, [100, 0], 90, "clear", 10, newId, "g");
  const holes = holesOf(shapes);
  nearPt(holes[0].pts[0], [100 + 53.34 - 2.54, 13.97], "hole 1 turned");
  nearPt(holes[2].pts[0], [100 + 53.34 - 35.56, 66.04], "hole 3 turned");
  const o = shapes[0].pts;
  assert.deepEqual([Math.min(o[0][0], o[1][0]), Math.min(o[0][1], o[1][1]), Math.max(o[0][0], o[1][0]), Math.max(o[0][1], o[1][1])], [100, 0, 153.34, 68.58]);
});

test("a plate drawn round the Uno: its 4 holes go right through; without a plate the part makes nothing", () => {
  const fp = footprintShapes(UNO, [10, 10], 0, "clear", 10, newId, "g1");
  assert.equal(sketchFeatures({ grid: 5, shapes: fp }).length, 0, "a part on its own builds nothing");
  const plate: SkShape = { id: "plate", kind: "rect", pts: [[5, 5], [83.58, 68.34]], h: 3, op: "auto", v: 2 };
  for (const shapes of [[...fp, plate], [plate, ...fp]]) {
    const sk: Sketch = { grid: 5, shapes };
    const res = resolveSketch(sk);
    assert.equal(res.get("plate")!.op, "add");
    for (const h of holesOf(shapes)) { assert.equal(res.get(h.id)!.op, "cut"); assert.equal(res.get(h.id)!.parent, "plate"); }
    const r = evaluatePart(k, part(sk));
    assert.equal(r.genus, 4, "four holes right through");
    const size = r.bbox.max.map((v, i) => v - r.bbox.min[i]);
    near(size[0], 78.58, 1e-4, "plate length"); near(size[1], 63.34, 1e-4, "plate width"); near(size[2], 3, 1e-4, "plate thickness");
    near(r.volume, (78.58 * 63.34 - 4 * holeArea(3.4)) * 3, 1e-2, "volume");
  }
});

test("a part's holes are never posts: inside a window cut in the plate they make nothing", () => {
  const fp = footprintShapes(UNO, [10, 10], 0, "clear", 10, newId, "g1");
  const plate: SkShape = { id: "plate", kind: "rect", pts: [[0, 0], [100, 80]], h: 3, op: "auto", v: 2 };
  const window: SkShape = { id: "win", kind: "rect", pts: [[5, 5], [95, 75]], h: 3, op: "auto", v: 2 };
  const sk: Sketch = { grid: 5, shapes: [plate, window, ...fp] };
  const res = resolveSketch(sk);
  assert.equal(res.get("win")!.op, "cut");
  for (const h of holesOf(fp)) { assert.equal(res.get(h.id)!.op, "cut", "still a hole"); assert.equal(res.get(h.id)!.parent, "win"); }
  assert.deepEqual(sketchFeatures(sk).map((f) => f.id), ["sk-plate", "sk-win"], "no posts, no extra cuts");
  const r = evaluatePart(k, part(sk));
  near(r.volume, (100 * 80 - 90 * 70) * 3, 1e-3, "just the frame");
});

test("a raised plate (z above the holes' own height) still gets the part's holes", () => {
  const fp = footprintShapes(UNO, [10, 10], 0, "clear", 10, newId, "g1");
  const plate: SkShape = { id: "plate", kind: "rect", pts: [[5, 5], [83.58, 68.34]], h: 3, z: 20, op: "auto", v: 2 };
  const sk: Sketch = { grid: 5, shapes: [plate, ...fp] };
  const r = evaluatePart(k, part(sk));
  assert.equal(r.genus, 4);
  near(r.bbox.min[2], 20, 1e-6, "plate bottom"); near(r.bbox.max[2], 23, 1e-6, "plate top");
});

test("print hole compensation leaves a part's preset holes alone (they already allow for printing), and still widens drawn holes", () => {
  const fp = footprintShapes(UNO, [10, 10], 0, "tap", 10, newId, "g1");
  const plate: SkShape = { id: "plate", kind: "rect", pts: [[5, 5], [83.58, 68.34]], h: 3, op: "auto", v: 2 };
  const onlyPart = part({ grid: 5, shapes: [plate, ...fp] });
  assert.equal(hasCompensatedHoles(onlyPart), false);
  assert.equal(forPrinting(onlyPart, 0.2), onlyPart, "nothing to widen");
  const drawn: SkShape = { id: "own", kind: "circle", pts: [[45, 40], [46.5, 40]], h: 3, op: "auto", v: 2 };
  const both = part({ grid: 5, shapes: [plate, ...fp, drawn] });
  assert.equal(hasCompensatedHoles(both), true);
  const exact = evaluatePart(k, both), printed = evaluatePart(k, forPrinting(both, 0.2));
  // Only the drawn Ø3 hole grows (to Ø3.2); the four self-tap holes stay Ø2.8.
  near(exact.volume - printed.volume, (holeArea(3.2) - holeArea(3)) * 3, 1e-3, "only the drawn hole is widened");
});

test("ids from a file or typed text never reach Object.prototype", () => {
  for (const t of ["constructor", "toString", "__proto__", "CONSTRUCTOR", "hasOwnProperty"]) assert.equal(findPart(t), null, t);
  assert.equal(partData("toString"), undefined);
  assert.equal(partData("arduino-uno")?.id, "arduino-uno");
  let b: Board = { sk: { grid: 5, shapes: [] }, tool: "insert", draft: null };
  const s = textInput(b, "constructor", null, DEF, newId); b = s.board;
  assert.equal(s.msg?.kind, "error"); assert.equal(b.draft, null);
});

test("changing how a placed part is fixed re-sizes only its holes", () => {
  const a = footprintShapes(UNO, [0, 0], 0, "clear", 10, newId, "a"), b = footprintShapes(UNO, [100, 0], 0, "clear", 10, newId, "b");
  const out = setGroupMount([...a, ...b], "a", "insert");
  for (const h of holesOf(out)) {
    const d = dist(h.pts[0], h.pts[1]) * 2;
    if (h.comp!.group === "a") { near(d, 4.0, 1e-9, "heat-set insert hole"); assert.equal(h.comp!.mount, "insert"); }
    else near(d, 3.4, 1e-9, "other part unchanged");
  }
  const centres = holesOf(out).filter((h) => h.comp!.group === "a").map((h) => h.pts[0]);
  assert.deepEqual(centres, holesOf(a).map((h) => h.pts[0]), "centres stay put");
});

test("typed: I, UNO, R, 10,10 places a turned Uno in one step; Esc ends; mistakes change nothing", () => {
  let b: Board = { sk: { grid: 5, shapes: [] }, tool: "select", draft: null };
  const go = (t: string): Step => { const s = textInput(b, t, null, DEF, newId); b = s.board; return s; };
  go("I");
  assert.equal(b.tool, "insert");
  assert.match(prompt(b), /type its name/);
  const before = b;
  const bad = go("FOO");
  assert.equal(bad.msg?.kind, "error"); assert.match(bad.msg!.text, /No part called "FOO"/);
  assert.equal(b, before, "an unknown part changes nothing");
  go("uno");
  assert.equal(b.draft?.part, "arduino-uno");
  assert.match(prompt(b), /Place the Arduino Uno R3/);
  go("R");
  assert.equal(b.draft?.rot, 90);
  const sk0 = b.sk;
  const placed = go("10,10");
  assert.notEqual(b.sk, sk0);
  assert.equal(placed.msg?.kind, "info"); assert.match(placed.msg!.text, /4 holes, M3 screw \+ nut \(clearance\) Ø3\.4/);
  const holes = holesOf(b.sk.shapes);
  assert.equal(holes.length, 4);
  nearPt(holes[0].pts[0], [60.8, 23.97], "typed, turned hole 1");
  // Between placements nothing is half drawn: REDO is allowed (not "finish the shape first").
  const r = textInput(b, "REDO", null, DEF, newId);
  assert.equal(r.redo, true); assert.equal(r.msg, undefined);
  assert.equal(drawing(b.draft), false);
  assert.equal(drawing({ kind: "rect", pts: [[0, 0]] }), true);
  assert.equal(new Set(b.sk.shapes.map((s) => s.comp?.group)).size, 1, "one part, one group");
  // The tool stays on with the same part: another one can be placed.
  assert.equal(b.tool, "insert"); assert.equal(b.draft?.part, "arduino-uno");
  const count = b.sk.shapes.length;
  const after = cancel(b).board;
  assert.equal(after.tool, "select"); assert.equal(after.sk.shapes.length, count, "Esc keeps what was placed");
  // Names with digits work too.
  b = { sk: { grid: 5, shapes: [] }, tool: "insert", draft: null };
  go("PI4"); assert.equal(b.draft?.part, "raspberry-pi-4");
  go("28BYJ48"); assert.equal(b.draft?.part, "stepper-28byj48");
  go("L"); assert.equal(b.tool, "line", "another command ends placing parts");
});

test("part names: short names, data ids, any case", () => {
  assert.equal(findPart("uno")?.id, "arduino-uno");
  assert.equal(findPart(" Arduino-Uno ")?.id, "arduino-uno");
  assert.equal(findPart("esp32")?.id, "esp32-devkitc-v4");
  assert.equal(findPart("button")?.id, "tactile-switch-6x6");
  assert.equal(findPart("nothing"), null);
});

test("notes: not-verified data is warned about; parts without holes say how to hold them", () => {
  const dht = placeNote(COMPONENT_DATA.dht22, "clear");
  assert.equal(dht.warn, true); assert.match(dht.text, /Not verified in the data: mounting holes/);
  const esp = placeNote(COMPONENT_DATA["esp32-devkitc-v4"], "clear");
  assert.match(esp.text, /has no mounting holes/);
  const pi = placeNote(COMPONENT_DATA["raspberry-pi-4"], "tap");
  assert.match(pi.text, /M2\.5 clearance Ø2\.9/); assert.match(pi.text, /No self-tapping screw preset for M2\.5/);
  assert.equal(placeNote(UNO, "clear").warn, false);
});

test("saved and opened again: parts keep their guides, roles and fixing", () => {
  const fp = footprintShapes(UNO, [10, 10], 0, "tap", 10, newId, "g1");
  const back = cleanSketch(JSON.parse(JSON.stringify({ grid: 5, shapes: fp })))!;
  assert.equal(back.shapes.length, fp.length);
  back.shapes.forEach((s, i) => {
    assert.deepEqual(s.comp, fp[i].comp, `comp of ${i}`);
    assert.equal(!!s.guide, !!fp[i].guide, `guide of ${i}`);
    assert.deepEqual(s.pts, fp[i].pts);
  });
  // A broken comp is dropped, the shape is kept.
  const bad = cleanSketch({ grid: 5, shapes: [{ ...fp[0], comp: { id: "x y!", group: "g", role: "outline" } }] })!;
  assert.equal(bad.shapes.length, 1); assert.equal(bad.shapes[0].comp, undefined);
});

test("every component has a short name to type, and a display shows its screen window as a guide", () => {
  for (const d of Object.values(COMPONENT_DATA)) assert.equal(findPart(TYPED_NAME[d.id] ?? "")?.id, d.id, d.id);
  const lcd = footprintShapes(COMPONENT_DATA["lcd-1602"], [0, 0], 0, "clear", 3, newId, "g");
  const screen = lcd.find((s) => s.name === "Viewing area")!;
  assert.equal(screen.guide, true);
  nearPt(screen.pts[0], [7.55, 9.7], "window corner"); nearPt(screen.pts[1], [73.55, 25.7], "window far corner");
  assert.equal(holesOf(lcd).length, 4);
});

test("notes: holes that exist but are not published are not called missing", () => {
  const oled = placeNote(COMPONENT_DATA["oled-096-i2c"], "clear");
  assert.equal(oled.warn, true); assert.match(oled.text, /not published/); assert.doesNotMatch(oled.text, /has no mounting holes/);
});

test("Nano holes follow Arduino's drawing: 40.64 × 15.24 mm, in line with the pin rows", () => {
  const xs = COMPONENT_DATA["arduino-nano"].holes.map((h) => h.x), ys = COMPONENT_DATA["arduino-nano"].holes.map((h) => h.y);
  near(Math.max(...xs) - Math.min(...xs), 40.64, 1e-6, "along"); near(Math.max(...ys) - Math.min(...ys), 15.24, 1e-6, "across");
});
