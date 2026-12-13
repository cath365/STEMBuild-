// 3D wiring: the physical pins of electronic bodies in the assembly, tied to Maker Studio's electrical
// model. Each electronic body is one part of the project's StudioDoc (the Uno is the board itself), and
// every wire is a StudioDoc wire between two endpoints ("uno:D9", "<partId>:trig"), so nets, checks,
// simulation and firmware all come from the existing engine. The 3D view only decides where a pin is.
//
// Pin positions: the Uno's headers follow the Arduino Uno R3 shield layout (0.1 in pitch; D7–D8 gap
// 0.16 in); module pins (HC-SR04, SG90 lead, battery leads, motor tabs, L298N terminals) are typical positions: nominal.

import { checkConnections, type Issue } from "@/lib/studio/validate";
import { buildNets, IDLE_BOARD, simulate, type PlacedPart, type StudioWire } from "@/lib/studio/circuit";
import { PART_BY_TYPE, UNO_PINS, type PartType } from "@/lib/studio/parts";
import { STOCK_BY_ID } from "./catalog";
import { KIT_PINS } from "./catalog-kit";
import type { Vec } from "./fit";
import { apply, type Pose } from "./kinematics";
import { wid, type Body, type WorkshopProject } from "./project";

const IN = 25.4;
/** Pins of each stock part: the StudioDoc pin id, its label, and where it is on the body (mm). */
export const PINS_3D: Record<string, { pin: string; label: string; at: Vec }[]> = {
  "arduino-uno": [
    // Top header (digital), sockets open at z ≈ 10 mm (1.6 mm board + 8.5 mm header).
    { pin: "GND_T", label: "GND", at: [1.14 * IN, 2.0 * IN, 10.1] },
    ...["D13", "D12", "D11", "D10", "D9", "D8"].map((pin, i) => ({ pin, label: pin, at: [(1.24 + i * 0.1) * IN, 2.0 * IN, 10.1] as Vec })),
    ...["D7", "D6", "D5", "D4", "D3", "D2", "D1", "D0"].map((pin, i) => ({ pin, label: pin, at: [(1.9 + i * 0.1) * IN, 2.0 * IN, 10.1] as Vec })),
    // Bottom headers: power, then analogue.
    { pin: "3V3", label: "3.3V", at: [1.4 * IN, 0.1 * IN, 10.1] },
    { pin: "5V", label: "5V", at: [1.5 * IN, 0.1 * IN, 10.1] },
    { pin: "GND_B1", label: "GND", at: [1.6 * IN, 0.1 * IN, 10.1] },
    { pin: "GND_B2", label: "GND", at: [1.7 * IN, 0.1 * IN, 10.1] },
    ...["A0", "A1", "A2", "A3", "A4", "A5"].map((pin, i) => ({ pin, label: pin, at: [(2.0 + i * 0.1) * IN, 0.1 * IN, 10.1] as Vec })),
  ],
  // Nano: two rows of 15 at 0.1 in pitch, 0.6 in apart, listed from physical pin 1 (TX, far from the USB
  // end at x = 0), so D12/D13 sit at the USB end as on the real board. Same pin ids
  // as the Uno, because it is the same ATmega328P. A6/A7 (analogue-only) and the RST/AREF/VIN pins have
  // no electrical model here, so they are not offered for wiring.
  "arduino-nano": [
    ...(["D1", "D0", null, "GND_T", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12"] as (string | null)[]).flatMap((pin, i) => (pin ? [{ pin, label: pin === "GND_T" ? "GND" : pin, at: [(1.55 - i * 0.1) * IN, 0.065 * IN, 1.7] as Vec }] : [])),
    ...(["VIN", "GND_B1", null, "5V", null, null, "A5", "A4", "A3", "A2", "A1", "A0", null, "3V3", "D13"] as (string | null)[]).flatMap((pin, i) => (pin && pin !== "VIN" ? [{ pin, label: pin === "GND_B1" ? "GND" : pin === "3V3" ? "3.3V" : pin, at: [(1.55 - i * 0.1) * IN, 0.665 * IN, 1.7] as Vec }] : [])),
  ],
  // Four pins on the board edge, 2.54 mm apart, centred: VCC, TRIG, ECHO, GND.
  "hc-sr04": ["vcc", "trig", "echo", "gnd"].map((pin, i) => ({ pin, label: pin.toUpperCase(), at: [22.5 + (i - 1.5) * 2.54, -1, 0.8] as Vec })),
  // The 3-way lead's connector (brown GND, red V+, orange signal), shown at the body; the real lead is about 25 cm.
  sg90: [{ pin: "gnd", label: "GND (brown)", at: [-6, 3.56, 4] }, { pin: "vcc", label: "V+ (red)", at: [-6, 6.1, 4] }, { pin: "signal", label: "SIG (orange)", at: [-6, 8.64, 4] }],
  // Two solder tabs on the motor's end cap (which one is + only decides which way it turns).
  "tt-motor": [{ pin: "plus", label: "+", at: [70, 6.5, 9.4] }, { pin: "minus", label: "−", at: [70, 16, 9.4] }],
  // Common red module: supply terminal and control header on the front edge, a motor on each side. Its 5V
  // terminal (an output or an input, depending on a jumper) has no electrical model here, so it is not offered.
  l298n: [
    { pin: "vs", label: "12V (battery +)", at: [5, -1, 8] }, { pin: "gnd", label: "GND", at: [10, -1, 8] },
    ...["ena", "in1", "in2", "in3", "in4", "enb"].map((pin, i) => ({ pin, label: pin.toUpperCase(), at: [22 + i * 2.54, -1, 10] as Vec })),
    { pin: "out1", label: "OUT1", at: [-1, 24, 8] }, { pin: "out2", label: "OUT2", at: [-1, 19, 8] },
    { pin: "out3", label: "OUT3", at: [44, 19, 8] }, { pin: "out4", label: "OUT4", at: [44, 24, 8] },
  ],
  "battery-4aa": [{ pin: "plus", label: "+ (red)", at: [-2, 18, 7.5] }, { pin: "minus", label: "− (black)", at: [-2, 40, 7.5] }],
  ...KIT_PINS,
};

export type BodyPin = { endpoint: string; pin: string; label: string; at: Vec };
/** The StudioDoc owner of a body's pins: "uno" for the board, the linked part id otherwise. */
const ownerOf = (b: Body) => (b.kind === "stock" ? b.studioPartId ?? null : null);
export const endpointOf = (owner: string, pin: string) => `${owner}:${pin}`;

export function pinsOf(b: Body): BodyPin[] {
  if (b.kind !== "stock") return [];
  const owner = ownerOf(b);
  const pins = PINS_3D[b.stockId];
  return owner && pins ? pins.map((p) => ({ ...p, endpoint: endpointOf(owner, p.pin) })) : [];
}
export function bodyOfEndpoint(p: WorkshopProject, endpoint: string): Body | null {
  const owner = endpoint.slice(0, endpoint.indexOf(":"));
  return p.bodies.find((b) => b.kind === "stock" && b.studioPartId === owner) ?? null;
}
/** World position of a pin, following the body wherever it is placed or moved. */
export function pinWorld(p: WorkshopProject, poses: Map<string, Pose>, endpoint: string): Vec | null {
  const b = bodyOfEndpoint(p, endpoint);
  if (!b) return null;
  const pin = pinsOf(b).find((x) => x.endpoint === endpoint);
  const pose = poses.get(b.id);
  return pin && pose ? apply(pose, pin.at) : null;
}
export function pinLabel(p: WorkshopProject, endpoint: string): string {
  const b = bodyOfEndpoint(p, endpoint);
  const pin = b ? pinsOf(b).find((x) => x.endpoint === endpoint) : null;
  return b && pin ? `${b.name} ${pin.label}` : endpoint;
}

/**
 * Link a newly added stock body to the electrical model: the Uno becomes the board (only one per
 * project), modules become StudioDoc parts with their usual defaults. Parts without a supported
 * electrical model are left mechanical-only, and the caller is told.
 */
export function linkElectronics(p: WorkshopProject, body: Body): { project: WorkshopProject; note?: string } {
  if (body.kind !== "stock") return { project: p };
  const s = STOCK_BY_ID[body.stockId];
  if (!s.studio || !PINS_3D[s.id]) return { project: p, note: s.studio ? `${s.name}: wiring in 3D is not available for this part yet (mechanical only).` : s.program ? `${s.name} added as a mechanical part: wiring and firmware simulation in the Workshop are for the Uno and Nano (ATmega328P).` : undefined };
  if (s.studio === "uno") {
    if (p.bodies.some((b) => b.id !== body.id && b.kind === "stock" && b.studioPartId === "uno")) return { project: p, note: `This project already has a controller board wired up; this ${s.name} is mechanical only.` };
    return { project: { ...p, bodies: p.bodies.map((b) => (b.id === body.id ? { ...b, studioPartId: "uno" } as Body : b)) } };
  }
  const type = s.studio as PartType;
  const id = wid("e");
  const count = p.circuit.parts.length;
  const part: PlacedPart = { id, type, x: 520 + (count % 3) * 150, y: 60 + Math.floor(count / 3) * 120, props: { ...(PART_BY_TYPE[type].defaults ?? {}) } };
  return { project: { ...p, circuit: { ...p.circuit, parts: [...p.circuit.parts, part] }, bodies: p.bodies.map((b) => (b.id === body.id ? { ...b, studioPartId: id } as Body : b)) } };
}
/** Removing a body also removes its electrical part and every wire to it. */
export function unlinkElectronics(p: WorkshopProject, body: Body): WorkshopProject {
  const owner = ownerOf(body);
  if (!owner) return p;
  const touches = (e: string) => e.startsWith(`${owner}:`);
  return { ...p, circuit: { ...p.circuit, parts: owner === "uno" ? p.circuit.parts : p.circuit.parts.filter((x) => x.id !== owner), wires: p.circuit.wires.filter((w) => !touches(w.a) && !touches(w.b)) } };
}

/** Add a wire between two pins that exist in the assembly. */
export function connect(p: WorkshopProject, a: string, b: string, colour: string): { project: WorkshopProject; error?: string } {
  if (a === b) return { project: p, error: "Choose two different pins." };
  const ok = (e: string) => { const body = bodyOfEndpoint(p, e); return !!body && pinsOf(body).some((x) => x.endpoint === e); };
  if (!ok(a) || !ok(b)) return { project: p, error: "Both ends must be pins of parts in this assembly." };
  if (p.circuit.wires.some((w) => (w.a === a && w.b === b) || (w.a === b && w.b === a))) return { project: p, error: `${pinLabel(p, a)} and ${pinLabel(p, b)} are already wired together.` };
  const wire: StudioWire = { id: wid("w"), a, b, colour: /^#[0-9a-f]{6}$/i.test(colour) ? colour : "#e5484d" };
  return { project: { ...p, circuit: { ...p.circuit, wires: [...p.circuit.wires, wire] } } };
}
export const disconnect = (p: WorkshopProject, wireId: string): WorkshopProject => ({ ...p, circuit: { ...p.circuit, wires: p.circuit.wires.filter((w) => w.id !== wireId) } });

/** Every endpoint on the same net as `endpoint` (what a continuity tester would beep on). */
export function netOf(p: WorkshopProject, endpoint: string): string[] {
  const nets = buildNets(p.circuit);
  const n = nets.of(endpoint);
  const all = p.bodies.flatMap(pinsOf).map((x) => x.endpoint);
  return all.filter((e) => nets.of(e) === n);
}

/** Electrical checks from the Maker Studio engine (connections, power, shorts, sensor wiring). */
export function electricalIssues(p: WorkshopProject): Issue[] {
  const fromChecks = checkConnections(p.circuit);
  const fromSim = simulate(p.circuit, buildNets(p.circuit), IDLE_BOARD).warnings.map((w) => ({ level: w.level, message: w.message, partId: w.partId }) as Issue);
  const seen = new Set<string>();
  return [...fromChecks, ...fromSim].filter((i) => (seen.has(i.message) ? false : (seen.add(i.message), true)));
}
export const UNO_PIN_IDS = UNO_PINS.map((p) => p.id);
