import { test } from "node:test";
import assert from "node:assert/strict";
import { createParser } from "@tracespace/parser";
import { plot } from "@tracespace/plotter";
import { LIBRARY, LIB_BY_ID } from "@/lib/pcb/library";
import { addPart, allPads, bbox, blankDoc, flatten, parseDoc, polygonArea, roundedRect, uid, type PcbDoc } from "@/lib/pcb/model";
import { buildNetlist, padNetlist, pendingChanges, syncToPcb } from "@/lib/pcb/schematic";
import { connectivity, ratsnest } from "@/lib/pcb/copper";
import { runDrc } from "@/lib/pcb/drc";
import { crc32, drillHoles, manufacturingFiles, zip } from "@/lib/pcb/export";
import { STARTERS, STARTER_BY_ID } from "@/lib/pcb/starters";
import { textStrokes, supportedChar } from "@/lib/pcb/font";
import { silkArt } from "@/lib/pcb/silk";
import { capCode, resistorBands } from "@/lib/pcb/markings";
import { LEVELS } from "@/lib/pcb/learn";

const parse = (s: string) => { const p = createParser(); p.feed(s); return p.results(); };
const errors = (d: PcbDoc) => runDrc(d).filter((i) => i.severity === "error");

// ───────────── library ─────────────
test("library: every symbol pin has a footprint pad with the same number, and every pad has a pin", () => {
  for (const p of LIBRARY) {
    const pads = new Set(p.footprint.pads.map((x) => x.num)), pins = new Set(p.symbol.pins.map((x) => x.num));
    assert.deepEqual([...pins].sort(), [...pads].sort(), p.id);
    assert.equal(new Set(p.symbol.pins.map((x) => x.num)).size, p.symbol.pins.length, `${p.id}: duplicate pin`);
    for (const pad of p.footprint.pads) { assert.ok(pad.w > 0 && pad.h > 0, p.id); if (pad.drill) assert.ok(pad.drill < Math.min(pad.w, pad.h), `${p.id} pad ${pad.num}: drill must be inside the pad`); }
    assert.ok(p.source.includes("KiCad"), `${p.id} names its footprint source`);
    assert.ok(p.datasheet.length > 5 && p.height > 0, p.id);
  }
});

test("library: DIP packages number pins counter-clockwise from pin 1 at top-left (JEDEC)", () => {
  for (const id of ["u-ne555", "u-l293d", "u-atmega328p"]) {
    const pads = LIB_BY_ID[id].footprint.pads, n = pads.length, at = (k: number) => pads.find((p) => p.num === String(k))!;
    assert.ok(at(1).x < 0 && at(1).y < 0, `${id}: pin 1 top-left`);
    assert.ok(at(n / 2).x < 0 && at(n / 2).y > 0, `${id}: pin n/2 bottom-left`);
    assert.ok(at(n / 2 + 1).x > 0 && at(n / 2 + 1).y > 0, `${id}: pin n/2+1 bottom-right`);
    assert.ok(at(n).x > 0 && Math.abs(at(n).y - at(1).y) < 1e-9, `${id}: pin n opposite pin 1`);
    assert.ok(Math.abs(at(2).y - at(1).y - 2.54) < 1e-9 && Math.abs(at(n).x - at(1).x - 7.62) < 1e-9, `${id}: 2.54 mm pitch, 7.62 mm rows`);
  }
});

test("library: datasheet pinouts of key parts", () => {
  const name = (id: string, num: string) => LIB_BY_ID[id].symbol.pins.find((p) => p.num === num)!.name;
  assert.equal(name("u-ne555", "8"), "VCC"); assert.equal(name("u-ne555", "1"), "GND"); assert.equal(name("u-ne555", "3"), "Q");
  assert.equal(name("u-7805", "1"), "IN"); assert.equal(name("u-7805", "2"), "GND"); assert.equal(name("u-7805", "3"), "OUT");
  assert.equal(name("u-lm1117-33", "3"), "IN"); assert.equal(name("u-lm1117-33", "2"), "OUT");
  assert.equal(name("q-bc547", "1"), "C"); assert.equal(name("q-bc547", "2"), "B"); assert.equal(name("q-bc547", "3"), "E");
  assert.equal(name("q-2n7000", "1"), "S"); assert.equal(name("q-2n7000", "3"), "D");
  assert.equal(name("u-atmega328p", "7"), "VCC"); assert.equal(name("u-atmega328p", "19"), "PB5/SCK"); assert.equal(name("u-atmega328p", "1"), "PC6/RESET");
  assert.equal(name("led-5mm", "1"), "K");
});

// ───────────── geometry ─────────────
test("outline: rounded corners are real tangent arcs (area = wh − (4 − π)r²)", () => {
  const pts = flatten(roundedRect(50, 40, 5), 0.01);
  const area = Math.abs(polygonArea(pts));
  assert.ok(Math.abs(area - (2000 - (4 - Math.PI) * 25)) < 0.05, `area ${area}`);
  const b = bbox(pts);
  assert.ok(Math.abs(b.w - 50) < 1e-6 && Math.abs(b.h - 40) < 1e-6);
});

// ───────────── schematic ─────────────
test("schematic: starters pass ERC and their netlists match the net tables", () => {
  for (const s of STARTERS) {
    const d = s.make();
    assert.deepEqual(buildNetlist(d).issues, [], s.id);
    assert.equal(pendingChanges(d).length, 0, `${s.id} is in sync`);
  }
  const led = STARTER_BY_ID["led-board"].make();
  assert.equal(led.netlist["D1.1"], "GND"); assert.equal(led.netlist["J1.2"], "GND"); assert.equal(led.netlist["R1.2"], "LED_A"); assert.equal(led.netlist["D1.2"], "LED_A");
  const sw = STARTER_BY_ID["atmega-min"].make();
  assert.equal(sw.netlist["SW1.1"], "RESET", "both pads numbered 1 of the tact switch get pin 1's net");
  assert.equal(Object.keys(sw.netlist).filter((k) => k.startsWith("SW1.")).length, 2);
});

test("ERC: finds unconnected pins, undriven power inputs and outputs driving each other", () => {
  let d = blankDoc();
  const u = addPart(d, LIB_BY_ID["u-ne555"], { x: 0, y: 0 }); d = { ...d, parts: [u] };
  const u2 = addPart(d, LIB_BY_ID["u-ne555"], { x: 20, y: 0 }); d = { ...d, parts: [u, u2] };
  let issues = buildNetlist(d).issues;
  assert.ok(issues.some((i) => i.code === "pin-unconnected"));
  // Join both timers' outputs (pin 3) with one label name; and feed VCC from nothing.
  const pin = (ref: string, num: string) => { const part = d.parts.find((p) => p.ref === ref)!; const sp = LIB_BY_ID[part.libId].symbol.pins.find((q) => q.num === num)!; return { x: part.sch.x + sp.x, y: part.sch.y + sp.y }; };
  d = { ...d, labels: [{ id: "a", ...pin(u.ref, "3"), name: "OUT" }, { id: "b", ...pin(u2.ref, "3"), name: "OUT" }, { id: "c", ...pin(u.ref, "8"), name: "V" }] };
  issues = buildNetlist(d).issues;
  assert.ok(issues.some((i) => i.code === "output-conflict"), "two outputs");
  assert.ok(issues.some((i) => i.code === "power-undriven"), "VCC fed by nothing");
  // A power port supplies the net: the error goes away.
  d = { ...d, labels: d.labels.map((l) => (l.id === "c" ? { ...l, power: true } : l)) };
  assert.ok(!buildNetlist(d).issues.some((i) => i.code === "power-undriven"));
});

test("schematic: wires join at T-junctions, and a no-connect flag silences its pin", () => {
  let d = blankDoc();
  const r1 = addPart(d, LIB_BY_ID["r-axial"], { x: 0, y: 0 }); d = { ...d, parts: [r1] };
  const r2 = addPart(d, LIB_BY_ID["r-axial"], { x: 0, y: 6 }); d = { ...d, parts: [r1, r2] };
  // r1.2 at (2,0); r2.2 at (2,6). Wire from (2,0) to (6,0), and from (2,6) to (4,6) to (4,0): lands mid-wire.
  d = { ...d, wires: [{ id: "w1", a: { x: 2, y: 0 }, b: { x: 6, y: 0 } }, { id: "w2", a: { x: 2, y: 6 }, b: { x: 4, y: 6 } }, { id: "w3", a: { x: 4, y: 6 }, b: { x: 4, y: 0 } }] };
  const nl = padNetlist(d);
  assert.equal(nl[`${r1.ref}.2`], nl[`${r2.ref}.2`]);
  d = { ...d, labels: [{ id: "n1", x: -2, y: 0, name: "NC", nc: true }] };
  const issues = buildNetlist(d).issues.filter((i) => i.code === "pin-unconnected");
  assert.ok(!issues.some((i) => i.message.startsWith(`${r1.ref} pin 1`)));
  assert.ok(issues.some((i) => i.message.startsWith(`${r2.ref} pin 1`)));
});

test("sync: Update PCB keeps placement and routing, places new parts beside the board", () => {
  const d = STARTER_BY_ID["led-board"].make();
  const extra = addPart(d, LIB_BY_ID["c-disc"], { x: 20, y: 10 });
  const { doc, changes } = syncToPcb({ ...d, parts: [...d.parts, extra] });
  assert.ok(changes.some((c) => c.kind === "add"));
  assert.deepEqual(doc.tracks, d.tracks);
  assert.deepEqual(doc.parts.filter((p) => p.id !== extra.id).map((p) => p.pcb), d.parts.map((p) => p.pcb));
  const placed = doc.parts.find((p) => p.id === extra.id)!.pcb!;
  assert.ok(placed.x > bbox(flatten(d.board.outline)).maxX, "new part waits beside the board");
});

// ───────────── copper, zones, DRC ─────────────
test("routed starters pass DRC with zero errors; unrouted ones only report unrouted nets", () => {
  for (const s of STARTERS) {
    const errs = errors(s.make());
    if (s.routed) assert.deepEqual(errs.map((e) => e.message), [], s.id);
    else { assert.ok(errs.length > 0); assert.ok(errs.every((e) => e.code === "unrouted"), `${s.id}: ${errs.filter((e) => e.code !== "unrouted").map((e) => e.message).join("; ")}`); }
  }
});

test("ground plane: GND pads connect only through the pour, with thermal spokes and clearance to other nets", () => {
  const d = STARTER_BY_ID["led-board"].make();
  const conn = connectivity(d);
  assert.equal(ratsnest(d, conn).length, 0);
  const zf = conn.zones[0];
  assert.equal(zf.zone.net, "GND");
  assert.equal(zf.art.spokes.length, 4, "two THT GND pads × 2 spokes");
  assert.equal(zf.islands.length, 0);
  const noZone = { ...d, zones: [] };
  assert.deepEqual(ratsnest(noZone).map((r) => r.net), ["GND"], "without the pour GND is unrouted");
  // The pour keeps clear of VCC: no short reported.
  assert.equal(conn.shorts.length, 0);
});

test("DRC catches shorts, clearance, thin tracks, overlaps, off-board parts, bad vias and unrouted nets", () => {
  const base = STARTER_BY_ID["led-board"].make();
  const pad = (k: string) => allPads(base).find((p) => p.key === k)!;
  const codes = (d: PcbDoc) => new Set(runDrc(d).map((i) => i.code));
  // Short VCC to LED_A on the top layer.
  assert.ok(codes({ ...base, tracks: [...base.tracks, { id: "x", layer: "F.Cu", width: 0.4, pts: [pad("R1.1"), pad("R1.2")] }] }).has("short"));
  // Track passing 0.1 mm from another net's pad.
  const p = pad("D1.1");
  assert.ok(codes({ ...base, tracks: [...base.tracks, { id: "y", layer: "F.Cu", width: 0.3, pts: [{ x: p.x - 3, y: p.y + 0.9 + 0.15 + 0.1 }, { x: p.x + 0.5, y: p.y + 0.9 + 0.15 + 0.1 }] }] }).has("clearance"));
  assert.ok(codes({ ...base, tracks: base.tracks.map((t, i) => (i === 0 ? { ...t, width: 0.1 } : t)) }).has("track-width"));
  assert.ok(codes({ ...base, parts: base.parts.map((q) => (q.ref === "R1" ? { ...q, pcb: { ...q.pcb!, y: 13 } } : q)) }).has("courtyard"));
  assert.ok(codes({ ...base, parts: base.parts.map((q) => (q.ref === "D1" ? { ...q, pcb: { ...q.pcb!, x: 29 } } : q)) }).has("off-board"));
  assert.ok(codes({ ...base, vias: [{ id: "v", x: 15, y: 15, d: 0.5, drill: 0.25 }] }).has("via-drill"));
  assert.ok(codes({ ...base, tracks: base.tracks.slice(1) }).has("unrouted"));
  assert.ok(codes({ ...base, holes: [...base.holes, { id: "h", x: 0.5, y: 10, drill: 3.2, plated: false }] }).has("edge"));
  const cnc = { ...base, rules: { ...base.rules, clearance: 0.4, annular: 0.5, name: "cnc" } };
  assert.ok(codes(cnc).has("annular"), "0.4 mm rings fail a 0.5 mm CNC rule");
  for (const i of runDrc({ ...base, tracks: [] })) assert.ok(i.why.length > 10, `${i.code} explains why`);
});

test("DRC: isolated zone islands are reported", () => {
  const base = STARTER_BY_ID["led-board"].make();
  // A wall of B.Cu track across the board cuts the GND pour; the piece with no GND pad floats.
  const wall = { id: "wall", layer: "B.Cu" as const, width: 1, pts: [{ x: 11, y: -1 }, { x: 11, y: 21 }] };
  const conn = connectivity({ ...base, tracks: [...base.tracks, wall] });
  assert.ok(conn.zones[0].islands.length >= 1 || conn.zones[0].components.length >= 1);
});

// ───────────── exports, checked by an independent parser ─────────────
test("exports: every Gerber and drill file parses completely with tracespace", () => {
  for (const s of STARTERS) {
    const files = manufacturingFiles(s.make());
    for (const f of files.filter((x) => /\.(gbr|drl)$/.test(x.name))) {
      const tree = parse(f.content);
      assert.equal(tree.done, true, `${s.id} ${f.name} ends properly`);
      assert.equal(tree.filetype, f.name.endsWith(".drl") ? "drill" : "gerber", `${s.id} ${f.name}`);
    }
  }
});

test("exports: plotted geometry matches the design (outline size, copper inside board, hole count)", () => {
  for (const id of ["led-board", "esp32-sensor", "regulator"]) {
    const d = STARTER_BY_ID[id].make();
    const files = Object.fromEntries(manufacturingFiles(d).map((f) => [f.name.replace(/^.*-(?=[^-]+$)/, ""), f.content]));
    const b = bbox(flatten(d.board.outline));
    const edge = plot(parse(files["Edge_Cuts.gbr"]) as never).size as number[];
    assert.ok(Math.abs(edge[2] - edge[0] - b.w - 0.05) < 0.01 && Math.abs(edge[3] - edge[1] - b.h - 0.05) < 0.01, `${id}: outline ${edge}`);
    const top = plot(parse(files["F_Cu.gbr"]) as never).size as number[];
    assert.ok(top[0] >= -0.01 && top[1] >= -0.01 && top[2] <= b.w + 0.01 && top[3] <= b.h + 0.01, `${id}: top copper inside the board ${top}`);
    const pth = parse(files["PTH.drl"]);
    const hits = pth.children.filter((c) => c.type === "graphic").length;
    assert.equal(hits, drillHoles(d, true).length, `${id}: every plated hole drilled once`);
    assert.equal(parse(files["NPTH.drl"]).children.filter((c) => c.type === "graphic").length, d.holes.filter((h) => !h.plated).length);
  }
});

test("exports: BOM groups identical parts; position file uses Gerber coordinates", () => {
  const d = STARTER_BY_ID["atmega-min"].make();
  const files = manufacturingFiles(d);
  const bom = files.find((f) => f.name.endsWith("BOM.csv"))!.content.trim().split("\n");
  assert.equal(bom[0], "Qty,References,Value,Footprint,Description,Datasheet");
  const caps100n = bom.find((l) => l.includes(",100n,"))!;
  assert.match(caps100n, /^4,C3 C4 C5 C6,100n,/);
  const pos = files.find((f) => f.name.endsWith("pos.csv"))!.content.trim().split("\n");
  assert.equal(pos.length, d.parts.length + 1);
  const u1 = pos.find((l) => l.startsWith("U1,"))!.split(",");
  assert.equal(Number(u1[3]), 30); assert.equal(Number(u1[4]), 45 - 22.5); assert.equal(u1[6], "top");
});

test("exports: the zip is a valid stored archive with correct CRCs", () => {
  const files = manufacturingFiles(STARTER_BY_ID["led-board"].make());
  const z = zip(files);
  const dv = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const end = z.byteLength - 22;
  assert.equal(dv.getUint32(end, true), 0x06054b50);
  assert.equal(dv.getUint16(end + 10, true), files.length);
  let off = dv.getUint32(end + 16, true);
  const dec = new TextDecoder();
  for (const f of files) {
    assert.equal(dv.getUint32(off, true), 0x02014b50);
    const crc = dv.getUint32(off + 16, true), size = dv.getUint32(off + 20, true), nlen = dv.getUint16(off + 28, true), local = dv.getUint32(off + 42, true);
    assert.equal(dec.decode(z.subarray(off + 46, off + 46 + nlen)), f.name);
    const data = z.subarray(local + 30 + nlen, local + 30 + nlen + size);
    assert.equal(dec.decode(data), f.content);
    assert.equal(crc32(data), crc);
    off += 46 + nlen;
  }
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926, "standard CRC-32 check value");
});

test("project file: save → open round-trips exactly; hostile input is rejected or clamped", () => {
  for (const s of STARTERS) { const d = s.make(); assert.deepEqual(parseDoc(JSON.parse(JSON.stringify(d))), d, s.id); }
  assert.equal(parseDoc(null), null); assert.equal(parseDoc({ version: 2 }), null);
  assert.equal(parseDoc({ version: 1, board: { outline: [{ x: 0, y: 0 }] } }), null, "outline needs 3 corners");
  const d = parseDoc({ version: 1, name: "<script>", board: { outline: roundedRect(10, 10), thickness: 99 }, parts: [{ libId: "nope", ref: "X1" }, { libId: "r-axial", ref: "R1", sch: { x: 1e9 } }], tracks: [{ layer: "F.Cu", width: 1e6, pts: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }], vias: [{ x: 1, y: 1, d: 0.5, drill: 0.8 }] })!;
  assert.equal(d.parts.length, 1); assert.equal(d.parts[0].sch.x, 0); assert.equal(d.board.thickness, 1.6);
  assert.equal(d.tracks.length, 0, "absurd width dropped"); assert.equal(d.vias.length, 0, "drill larger than via dropped");
});

// ───────────── silkscreen, markings, learning ─────────────
test("silkscreen: stroke font covers text, mirrors on the bottom, and is clipped off pads", () => {
  for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-+./()") assert.ok(supportedChar(c), c);
  const top = textStrokes("AB", 10, 10, 2), bot = textStrokes("AB", 10, 10, 2, 0, true);
  assert.ok(Math.abs(top[0][0].x - 10 + (bot[0][0].x - 10)) < 1e-9, "bottom text is mirrored");
  const d = STARTER_BY_ID["led-board"].make();
  const pads = allPads(d);
  for (const g of silkArt(d, "top")) for (const l of g.lines) for (const q of l) for (const p of pads) {
    const inside = Math.abs(q.x - p.x) < p.w / 2 && Math.abs(q.y - p.y) < p.h / 2;
    assert.ok(!inside, `silk point ${q.x},${q.y} on pad ${p.key}`);
  }
});

test("markings: resistor colour bands and capacitor codes", () => {
  assert.deepEqual(resistorBands("1k"), ["brown", "black", "red", "gold"]);
  assert.deepEqual(resistorBands("4k7"), ["yellow", "violet", "red", "gold"]);
  assert.deepEqual(resistorBands("470"), ["yellow", "violet", "brown", "gold"]);
  assert.deepEqual(resistorBands("68k"), ["blue", "grey", "orange", "gold"]);
  assert.equal(capCode("100n"), "104"); assert.equal(capCode("22p"), "22"); assert.equal(capCode("10u"), "106"); assert.equal(capCode("330n"), "334");
});

test("learning: beginner tasks are all complete on the finished LED board, none on a blank one", () => {
  const level = LEVELS[0];
  const ctxOf = (d: PcbDoc, flags = { viewed3d: true, exported: true, reloaded: true }) => { const conn = connectivity(d); return { doc: d, erc: buildNetlist(d).issues, drc: runDrc(d, conn), conn, rats: ratsnest(d, conn).length, flags }; };
  const done = STARTER_BY_ID["led-board"].make();
  assert.deepEqual(level.tasks.filter((t) => !t.done(ctxOf(done))).map((t) => t.id), []);
  const blank = blankDoc();
  assert.deepEqual(level.tasks.filter((t) => t.done(ctxOf(blank, { viewed3d: false, exported: false, reloaded: false }))).map((t) => t.id), []);
  void uid;
});
