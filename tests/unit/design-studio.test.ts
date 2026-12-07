import test from "node:test";
import assert from "node:assert/strict";
import { area, circlePoints, completeSymmetric, narrowestSection, offsetPolygon, rectanglePoints, selfIntersects, signedArea, v } from "../../src/lib/design/geometry";
import { buildProfiles, type Shape } from "../../src/lib/design/sketch";
import { checkWatertight, extrudeProfiles, meshBounds, revolveProfiles, triangulate, volume } from "../../src/lib/design/mesh";
import { parse3mfModel, parseObj, parseStl, readZip, write3mf, writeStl } from "../../src/lib/design/model-files";
import { analysePrint, bestOrientation, orientMesh, PRINTERS } from "../../src/lib/design/print";
import { materialById, materialFit, printerById, recommendPrinters } from "../../src/lib/design/printers";
import { checkDesign, mountingHoleShapes, placePart } from "../../src/lib/design/engineering";
import { buildDesign, droneTemplate, loadSavedDesigns, roverTemplate, saveDesign, vaseTemplate } from "../../src/lib/design/design";

const triArea = (tris: ReturnType<typeof triangulate>) => tris.reduce((s, [a, b, c]) => s + Math.abs(signedArea([a, b, c])), 0);

test("triangulation covers the outline minus its holes exactly", () => {
  const outer = rectanglePoints(v(-50, -30), v(50, 30));
  const holes = [circlePoints(v(-20, 0), 8, 32), circlePoints(v(25, 5), 6, 32)];
  const tris = triangulate(outer, holes);
  const expected = area(outer) - holes.reduce((s, h) => s + area(h), 0);
  assert.ok(Math.abs(triArea(tris) - expected) < 0.5, `${triArea(tris)} vs ${expected}`);
  for (const t of tris) assert.ok(signedArea(t) > 0, "triangles are counter-clockwise");
});

test("concave spline outline triangulates fully", () => {
  const loop = completeSymmetric([v(34, 6), v(62, 30), v(86, 58), v(98, 86), v(86, 98), v(58, 86), v(30, 62), v(6, 34)], "quad");
  const tris = triangulate(loop);
  assert.ok(Math.abs(triArea(tris) - area(loop)) < 1e-3 * area(loop));
});

test("quad symmetry closes the shape into four equal quarters", () => {
  const loop = completeSymmetric([v(30, 5), v(80, 80), v(5, 30)], "quad");
  assert.equal(loop.length, 12);
  assert.ok(!selfIntersects(loop));
  assert.ok(signedArea(loop) > 0);
});

test("extruded plate with holes is a closed solid of the right volume", () => {
  const shapes: Shape[] = [
    { id: "plate", kind: "rect", a: v(0, 0), b: v(100, 60), radius: 0 },
    { id: "hole", kind: "circle", center: v(30, 30), radius: 10 },
  ];
  const { profiles, problems } = buildProfiles(shapes);
  assert.equal(problems.length, 0);
  assert.equal(profiles.length, 1);
  assert.deepEqual(profiles[0].holeShapeIds, ["hole"]);
  const mesh = extrudeProfiles(profiles, 5);
  const expected = (100 * 60 - area(profiles[0].holes[0])) * 5;
  assert.ok(Math.abs(volume(mesh) - expected) < 1, `${volume(mesh)} vs ${expected}`);
  assert.equal(checkWatertight(mesh).watertight, true);
});

test("a shape inside a hole becomes an island of material", () => {
  const { profiles } = buildProfiles([
    { id: "a", kind: "circle", center: v(0, 0), radius: 50 },
    { id: "b", kind: "circle", center: v(0, 0), radius: 30 },
    { id: "c", kind: "circle", center: v(0, 0), radius: 10 },
  ]);
  assert.equal(profiles.length, 2);
});

test("crossing and self-crossing outlines are reported, not built", () => {
  const { profiles, problems } = buildProfiles([
    { id: "bow", kind: "path", smooth: false, points: [v(0, 0), v(10, 10), v(10, 0), v(0, 10)] },
    { id: "r1", kind: "rect", a: v(20, 0), b: v(40, 20), radius: 0 },
    { id: "r2", kind: "rect", a: v(30, 10), b: v(50, 30), radius: 0 },
  ]);
  assert.equal(profiles.length, 0);
  assert.ok(problems.some((p) => p.shapeId === "bow"));
  assert.ok(problems.some((p) => /overlap/.test(p.message)));
});

test("offset grows and shrinks an outline", () => {
  const sq = rectanglePoints(v(0, 0), v(20, 20));
  assert.ok(Math.abs(area(offsetPolygon(sq, 2)) - 24 * 24) < 1);
  assert.ok(Math.abs(area(offsetPolygon(sq, -2)) - 16 * 16) < 1);
});

test("narrowest section finds the width of a thin arm", () => {
  const dumbbell = [v(0, 0), v(30, 0), v(30, 12), v(70, 12), v(70, 0), v(100, 0), v(100, 30), v(70, 30), v(70, 18), v(30, 18), v(30, 30), v(0, 30)];
  const { width } = narrowestSection(dumbbell);
  assert.ok(Math.abs(width - 6) < 0.01, `width ${width}`);
});

test("revolved cup is a watertight solid", () => {
  const built = buildDesign(vaseTemplate());
  assert.ok(built.mesh);
  assert.equal(checkWatertight(built.mesh!).watertight, true);
  const { size } = meshBounds(built.mesh!);
  assert.ok(Math.abs(size[2] - 80) < 0.01 && size[0] > 79 && size[0] <= 80.01);
  const simple = revolveProfiles(buildProfiles([{ id: "r", kind: "rect", a: v(10, 0), b: v(20, 10), radius: 0 }]).profiles, 256);
  const expected = Math.PI * (20 ** 2 - 10 ** 2) * 10;
  assert.ok(Math.abs(volume(simple) - expected) / expected < 0.01);
});

test("STL and 3MF exports read back to the same solid", async () => {
  const mesh = buildDesign(droneTemplate()).mesh!;
  const stl = parseStl(writeStl(mesh, "frame"));
  assert.equal(stl.triangles.length, mesh.triangles.length);
  assert.ok(Math.abs(volume(stl) - volume(mesh)) < 0.01 * volume(mesh));
  const files = await readZip(write3mf(mesh, "frame"));
  const model = new TextDecoder().decode(files.get("3D/3dmodel.model")!);
  const back = parse3mfModel(model).mesh;
  assert.ok(Math.abs(volume(back) - volume(mesh)) < 0.01 * volume(mesh));
  assert.equal(checkWatertight(back).watertight, true);
});

test("ASCII STL, OBJ and inch 3MF imports", () => {
  const ascii = "solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t";
  assert.equal(parseStl(new TextEncoder().encode(ascii)).triangles.length, 9);
  const obj = parseObj("v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1/1 2/2 3/3 4/4\n");
  assert.equal(obj.triangles.length, 18);
  const inch = parse3mfModel('<model unit="inch"><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh></object></resources><build><item objectid="1"/></build></model>');
  assert.ok(Math.abs(inch.mesh.triangles[3] - 25.4) < 1e-4);
});

test("print check: fit, orientation and estimates", () => {
  const mesh = buildDesign(droneTemplate()).mesh!;
  const settings = { printerId: "bambu-a1", materialId: "petg", layerHeight: 0.2, infillPercent: 30, wallMm: 1.2 };
  const report = analysePrint(orientMesh(mesh, "as-is"), settings, 20);
  assert.equal(report.fits, true);
  assert.equal(report.watertight, true);
  assert.ok(report.overhangCm2 < 0.5, "a flat plate needs no supports");
  assert.ok(report.grams > 20 && report.grams < 200, `grams ${report.grams}`);
  assert.ok(report.hours > 0.3 && report.hours < 15, `hours ${report.hours}`);
  const small = analysePrint(orientMesh(mesh, "as-is"), { ...settings, printerId: "bambu-a1-mini" });
  assert.equal(small.fits, false);
  assert.ok(small.findings.some((f) => f.severity === "fail" && /Too big/.test(f.title)));
  // A tall thin plate standing on edge should be laid flat by the orientation search.
  const standing = orientMesh(mesh, "x90");
  assert.equal(bestOrientation(standing, settings).orientationId === "as-is", false);
  assert.ok(PRINTERS.every((p) => p.sources.length > 0 && p.volume.every((n) => n > 0)));
});

test("drone template passes the engineering checks", () => {
  const design = droneTemplate();
  const built = buildDesign(design);
  const report = checkDesign({ purpose: "drone", profiles: built.profiles, thicknessMm: 5, frameMassG: 60, frameStrengthMPa: 30, narrowestMm: built.narrowestMm, parts: design.parts });
  const failures = report.findings.filter((f) => f.severity === "fail");
  assert.deepEqual(failures, []);
  assert.ok(report.metrics.some((m) => m.label === "Thrust-to-weight"));
});

test("drone checks catch real mistakes", () => {
  const design = droneTemplate();
  const built = buildDesign(design);
  const base = { purpose: "drone" as const, profiles: built.profiles, thicknessMm: 5, frameMassG: 60, frameStrengthMPa: 30, narrowestMm: built.narrowestMm };
  // Oversized props collide and overload the motor.
  const bigProps = design.parts.map((p) => (p.partId === "prop-5" ? { ...p, partId: "prop-7" } : p));
  const r1 = checkDesign({ ...base, parts: bigProps });
  assert.ok(r1.findings.some((f) => /hit each other/.test(f.title)));
  assert.ok(r1.findings.some((f) => /7" prop/.test(f.title)));
  // Battery moved to the end of an arm unbalances it.
  const offCentre = design.parts.map((p) => (p.partId === "lipo-4s-1500" ? { ...p, x: 60, y: 60 } : p));
  assert.ok(checkDesign({ ...base, parts: offCentre }).findings.some((f) => /balance/i.test(f.title) && f.severity !== "ok"));
  // A 6S battery on 3–4S motors.
  const sixS = design.parts.map((p) => (p.partId === "lipo-4s-1500" ? { ...p, partId: "lipo-6s-1300" } : p));
  assert.ok(checkDesign({ ...base, parts: sixS }).findings.some((f) => f.severity === "fail" && /6S/.test(f.title)));
  // Tiny 3" motors on a heavy 500 g printed frame cannot lift off.
  const weak = design.parts.map((p) => (p.partId === "motor-2204" ? { ...p, partId: "motor-1104" } : p.partId === "prop-5" ? { ...p, partId: "prop-3" } : p.partId === "lipo-4s-1500" ? { ...p, partId: "lipo-3s-850" } : p.partId === "esc-45" ? { ...p, partId: "esc-20" } : p.partId === "fc-30" ? { ...p, partId: "fc-20" } : p));
  assert.ok(checkDesign({ ...base, frameMassG: 500, parts: weak }).findings.some((f) => /Cannot fly/.test(f.title)));
  // Thin arms snap.
  assert.ok(checkDesign({ ...base, parts: design.parts, narrowestMm: 3, thicknessMm: 2 }).findings.some((f) => /snap/.test(f.title)));
  // A part placed off the frame.
  const floating = [...design.parts, placePart("fpv-camera", v(0, 150))];
  assert.ok(checkDesign({ ...base, parts: floating }).findings.some((f) => /not on the frame/.test(f.title)));
});

test("rover template works and a 9 V battery is rejected", () => {
  const design = roverTemplate();
  const built = buildDesign(design);
  const base = { purpose: "rover" as const, profiles: built.profiles, thicknessMm: 4, frameMassG: 50, frameStrengthMPa: 30, narrowestMm: built.narrowestMm };
  const report = checkDesign({ ...base, parts: design.parts });
  assert.deepEqual(report.findings.filter((f) => f.severity === "fail"), []);
  const nineVolt = design.parts.map((p) => (p.partId === "li-2s" ? { ...p, partId: "9v" } : p));
  assert.ok(checkDesign({ ...base, parts: nineVolt }).findings.some((f) => /9 V/.test(f.title)));
});

test("mounting holes are generated as cut-outs inside the frame", () => {
  const design = droneTemplate();
  const holes = mountingHoleShapes(design.parts);
  assert.equal(holes.length, 4 * 4 + 4); // 4 motors × 4, plus the stack's 4 shared by the FC and ESC
  const { profiles, problems } = buildProfiles([...design.shapes, ...holes]);
  assert.equal(problems.length, 0, JSON.stringify(problems));
  assert.equal(profiles[0].holes.length, 16 + 4);
});

test("designs save and load on the device", () => {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, val: string) => void store.set(k, val) };
  const design = droneTemplate();
  saveDesign(design, storage);
  saveDesign({ ...design, name: "Renamed" }, storage);
  const list = loadSavedDesigns(storage);
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "Renamed");
  store.set("stembuild.designStudio.v1", "not json");
  assert.deepEqual(loadSavedDesigns(storage), []);
});

test("printers behave like the real machines", () => {
  const fit = (printer: string, material: string) => materialFit(printerById(printer)!, materialById(material)!);
  assert.equal(fit("bambu-a1", "pla").severity, "ok");
  assert.equal(fit("bambu-a1-mini", "abs").severity, "fail", "the A1 mini bed only reaches 80 °C and has no enclosure");
  assert.equal(fit("bambu-p1s", "pa-cf").severity, "fail", "carbon fibre needs a hardened nozzle");
  assert.equal(fit("bambu-x1c", "pa-cf").severity, "ok");
  assert.equal(fit("elegoo-saturn-4-ultra-16k", "pla").severity, "fail", "a resin printer cannot use filament");
  assert.equal(fit("formlabs-fuse-1-30w", "pa12").severity, "ok");
});

test("the recommended machine depends on what is printed", () => {
  const detail = recommendPrinters("detail", [20, 20, 15]);
  // A flat 196 mm drone frame only fits the Saturn standing on its edge: it must say so.
  const saturn = recommendPrinters("detail", [196, 196, 5]).find((r) => r.printer.id === "elegoo-saturn-4-ultra-16k")!;
  assert.ok(saturn.problems.some((p) => /on its side/.test(p)));
  assert.ok(!recommendPrinters("everyday", [196, 196, 5]).find((r) => r.printer.id === "bambu-a1")!.problems.some((p) => /on its side/.test(p)));
  assert.equal(detail[0].printer.technology, "RESIN");
  const colour = recommendPrinters("colour", [100, 100, 60], 4);
  assert.ok(colour[0].printer.maxColours >= 4, colour[0].printer.id);
  const large = recommendPrinters("large", [600, 500, 700]);
  assert.equal(large[0].printer.id, "elegoo-giga");
  const nylon = recommendPrinters("nylon", [80, 80, 40]);
  assert.equal(nylon[0].printer.technology, "SLS");
  const strong = recommendPrinters("strong", [200, 200, 6]);
  assert.notEqual(strong[0].printer.enclosure, "open", strong[0].printer.id);
});
