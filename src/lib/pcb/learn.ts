// Learning path for PCB Studio, from first board to professional practice. Every task is checked
// against the real design (schematic, netlist, copper, DRC result), never ticked by hand.

import { ipc2221Width } from "@/lib/equipment/pcb";
import type { Connectivity } from "./copper";
import type { DrcIssue } from "./drc";
import { LIB_BY_ID } from "./library";
import { allPads, dist, flatten, pointInPolygon, type PcbDoc } from "./model";
import { pendingChanges, type ErcIssue } from "./schematic";

export type Ctx = { doc: PcbDoc; erc: ErcIssue[]; drc: DrcIssue[] | null; conn: Connectivity; rats: number; flags: { viewed3d: boolean; exported: boolean; reloaded: boolean } };
export type Task = { id: string; text: string; hint: string; done: (c: Ctx) => boolean };
export type Level = { id: string; name: string; goal: string; starter?: string; tasks: Task[] };

const placedInside = (c: Ctx) => { const o = flatten(c.doc.board.outline); return c.doc.parts.length > 0 && c.doc.parts.every((p) => p.pcb && pointInPolygon(p.pcb, o)); };
const drcClean = (c: Ctx) => c.drc !== null && c.doc.parts.length > 0 && !c.drc.some((d) => d.severity === "error");
const has = (c: Ctx, libPrefix: string, n = 1) => c.doc.parts.filter((p) => p.libId.startsWith(libPrefix)).length >= n;

export const LEVELS: Level[] = [
  {
    id: "beginner", name: "Beginner: your first board", goal: "An LED indicator board, from a blank schematic to files a fab can make.",
    tasks: [
      { id: "parts", text: "Place a 2-pin header, a resistor and an LED on the schematic", hint: "Library → Connectors / Resistors / Diodes & LEDs.", done: (c) => has(c, "header-1x2") && has(c, "r-") && has(c, "led-") },
      { id: "wired", text: "Wire them into a circuit with no ERC errors", hint: "Wire tool (W): click a pin end, then the next pin. Add GND and VCC power labels.", done: (c) => c.doc.wires.length >= 3 && !c.erc.some((e) => e.severity === "error") },
      { id: "synced", text: "Update the PCB from the schematic", hint: "Press “Update PCB”. Parts appear beside the board with ratsnest lines.", done: (c) => c.doc.parts.length > 0 && pendingChanges(c.doc).length === 0 },
      { id: "placed", text: "Place every part inside the board outline", hint: "Drag parts onto the board; R rotates.", done: placedInside },
      { id: "routed", text: "Route every connection (no ratsnest lines left)", hint: "Route tool (X): click a pad, then the next pad.", done: (c) => c.doc.parts.length > 0 && c.rats === 0 && Object.keys(c.doc.netlist).length > 0 },
      { id: "plane", text: "Pour a ground plane", hint: "Board tools → Pour ground plane (bottom layer, GND).", done: (c) => c.doc.zones.some((z) => /gnd/i.test(z.net)) },
      { id: "silk", text: "Add your name or the board name as silkscreen text", hint: "Text tool (T), then edit it in Properties.", done: (c) => c.doc.texts.some((t) => t.text !== "TEXT") },
      { id: "drc", text: "Run DRC with zero errors", hint: "Checks → Run DRC. Click an issue to see it on the board.", done: drcClean },
      { id: "3d", text: "Inspect the board in 3D, top and bottom", hint: "View → 3D, then Top / Bottom.", done: (c) => c.flags.viewed3d },
      { id: "export", text: "Download the manufacturing files", hint: "Export → Download all (.zip).", done: (c) => c.flags.exported },
    ],
  },
  {
    id: "intermediate", name: "Intermediate: timers and decoupling", goal: "Route the 555 LED flasher and place decoupling where it works.", starter: "led-flasher",
    tasks: [
      { id: "decouple", text: "Put a 100 nF capacitor within 5 mm of the 555's VCC pin (8)", hint: "Decoupling only works with a short loop to the pin it feeds.", done: (c) => {
        const pads = allPads(c.doc); const vcc = pads.find((p) => p.ref.startsWith("U") && LIB_BY_ID[c.doc.parts.find((x) => x.id === p.partId)!.libId]?.id === "u-ne555" && p.num === "8");
        return !!vcc && pads.some((p) => p.net === vcc.net && p.ref.startsWith("C") && c.doc.parts.find((x) => x.ref === p.ref)?.value.toLowerCase() === "100n" && dist(p, vcc) <= 5);
      } },
      { id: "routed", text: "Route every connection", hint: "Use both layers; drop vias with V while routing.", done: (c) => c.rats === 0 && c.doc.tracks.length > 0 },
      { id: "power-width", text: "Make every VCC and GND track at least 0.5 mm wide", hint: "Supply tracks carry the most current.", done: (c) => {
        const bad = c.conn.items.some((it, i) => it.kind === "track" && /^(vcc|gnd|\+5v|\+3v3|3v3)$/i.test(c.conn.itemNet[i] ?? "") && it.shape.kind === "cap" && it.shape.r * 2 < 0.5 - 1e-6);
        return c.doc.tracks.length > 0 && !bad;
      } },
      { id: "drc", text: "Zero DRC errors", hint: "Clearance and unrouted errors first.", done: drcClean },
    ],
  },
  {
    id: "advanced", name: "Advanced: power and current", goal: "Size tracks for real current and give a driver IC a copper heatsink.", starter: "motor-driver",
    tasks: [
      { id: "ipc", text: `Motor tracks (MOT_A, MOT_B, VMOT) wide enough for 1 A at a 10 °C rise: ≥ ${ipc2221Width(1).toFixed(2)} mm by IPC-2221 (outer layer, 1 oz)`, hint: "The calculator in Properties shows the width for any current.", done: (c) => {
        const motor = c.conn.items.filter((it, i) => it.kind === "track" && /^(mot_a|mot_b|vmot)$/i.test(c.conn.itemNet[i] ?? ""));
        return motor.length > 0 && motor.every((it) => it.shape.kind === "cap" && it.shape.r * 2 >= ipc2221Width(1) - 1e-6);
      } },
      { id: "planes", text: "GND planes on both layers, joined by at least 4 stitching vias", hint: "Pour GND on F.Cu and B.Cu, then place vias inside both pours.", done: (c) => {
        const top = c.doc.zones.some((z) => z.layer === "F.Cu" && /gnd/i.test(z.net)), bot = c.doc.zones.some((z) => z.layer === "B.Cu" && /gnd/i.test(z.net));
        const stitch = c.conn.items.filter((it, i) => it.kind === "via" && /gnd/i.test(c.conn.itemNet[i] ?? "")).length;
        return top && bot && stitch >= 4;
      } },
      { id: "drc", text: "Zero DRC errors and no isolated copper islands", hint: "Islands are reported as warnings: remove them with vias or by reshaping the pour.", done: (c) => drcClean(c) && !c.drc!.some((d) => d.code === "island") },
    ],
  },
  {
    id: "professional", name: "Professional: manufacturable product board", goal: "A board shaped for its enclosure, checked against a real fab's rules, with complete fabrication data.",
    tasks: [
      { id: "outline", text: "Give the board a custom outline (5+ corners) with rounded corners", hint: "Outline tool (O): drag corners, click an edge midpoint to add one; set corner radius in Properties.", done: (c) => c.doc.board.outline.length >= 5 && c.doc.board.outline.some((v) => (v.r ?? 0) > 0) },
      { id: "holes", text: "Add at least 3 mounting holes", hint: "Hole tool (H). M3 clearance is 3.2 mm.", done: (c) => c.doc.holes.length >= 3 },
      { id: "both-sides", text: "Place at least one component on the bottom side", hint: "Select a part and press F to flip it.", done: (c) => c.doc.parts.some((p) => p.pcb?.side === "bottom") },
      { id: "fab", text: "Use the “Advanced fab” rules (or your fab's own numbers) and pass DRC", hint: "Checks → Rules. Then Run DRC.", done: (c) => c.doc.rules.name !== "Typical 2-layer fab (conservative)" && drcClean(c) },
      { id: "reload", text: "Save the project file, reload it and confirm it is identical", hint: "File → Save project, then File → Open project.", done: (c) => c.flags.reloaded },
      { id: "export", text: "Export Gerbers, drill, BOM and positions", hint: "Export → Download all (.zip), then check them in a Gerber viewer.", done: (c) => c.flags.exported },
    ],
  },
];
