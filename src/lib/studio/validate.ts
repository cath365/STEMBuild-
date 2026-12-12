// Connection check: a static look at the wiring (nets, power, ground, obvious mistakes).
// This is NOT a simulation. Behaviour while running comes from simulate() and the AVR emulator.

import { buildNets, insertedLegs, type StudioDoc } from "@/lib/studio/circuit";
import { PART_BY_TYPE, UNO_PINS, isGround } from "@/lib/studio/parts";
import { describeHole } from "@/lib/studio/breadboard";

export type Issue = { level: "error" | "warning" | "info"; message: string; partId?: string; endpoints?: string[] };

type Doc = Pick<StudioDoc, "parts" | "wires">;

/** Every endpoint that exists on the canvas: Uno header pins and all part pins. */
export function allEndpoints(doc: Doc) {
  return [...UNO_PINS.map((p) => `uno:${p.id}`), ...doc.parts.flatMap((part) => PART_BY_TYPE[part.type].pins.map((pin) => `${part.id}:${pin.id}`))];
}

export function endpointLabel(doc: Doc, endpoint: string) {
  const [owner, pinId] = endpoint.split(":");
  if (owner === "uno") return `Arduino ${isGround(pinId) ? "GND" : pinId}`;
  const part = doc.parts.find((p) => p.id === owner);
  if (!part) return endpoint;
  if (part.type === "breadboard") return `Breadboard ${describeHole(pinId)}`;
  const def = PART_BY_TYPE[part.type], pin = def.pins.find((p) => p.id === pinId);
  const sameType = doc.parts.filter((p) => p.type === part.type);
  return `${def.name}${sameType.length > 1 ? ` ${sameType.indexOf(part) + 1}` : ""} ${pin?.label || pinId}`;
}

/**
 * Pin-to-pin trace: every endpoint electrically joined to `endpoint` (wires, breadboard strips,
 * legs plugged into holes). Breadboard holes are left out unless `includeHoles`.
 */
export function traceNet(doc: Doc, endpoint: string, includeHoles = false) {
  const nets = buildNets(doc);
  const net = nets.of(endpoint);
  const boards = new Set(doc.parts.filter((p) => p.type === "breadboard").map((p) => p.id));
  return allEndpoints(doc).filter((e) => nets.of(e) === net && (includeHoles || !boards.has(e.split(":")[0])));
}

/** Endpoints that are joined to something else (by wire, strip or insertion). */
function connectedSet(doc: Doc) {
  const nets = buildNets(doc);
  const count = new Map<string, number>();
  const all = allEndpoints(doc);
  for (const e of all) count.set(nets.of(e), (count.get(nets.of(e)) ?? 0) + 1);
  const touched = new Set([...doc.wires.flatMap((w) => [w.a, w.b]), ...insertedLegs(doc.parts).flat()]);
  return { nets, isConnected: (e: string) => touched.has(e) && (count.get(nets.of(e)) ?? 0) > 1, all };
}

const SHORTED_LEGS: Record<string, string> = {
  led: "both legs of the LED are in the same breadboard strip, so it is shorted out and will never light. Turn it so the legs are in different columns.",
  resistor: "both ends of the resistor are in the same strip, so it does nothing. Span it across two different columns.",
  buzzer: "both buzzer pins are joined, so it is shorted out.",
  "active-buzzer": "both buzzer pins are joined, so it is shorted out.",
  button: "both legs are already connected, so the button reads as always pressed. Put it across the centre gap.",
};

/** L298N pins that are fine with nothing on them: ENA/ENB (their jumpers are on), and a motor side that is not used at all. */
function mayStayOpen(pin: string, connected: string[]) {
  if (pin === "ena" || pin === "enb") return true;
  const side = [["in1", "in2", "out1", "out2"], ["in3", "in4", "out3", "out4"]].find((s) => s.includes(pin));
  return Boolean(side && !side.some((p) => connected.includes(p)));
}

export function checkConnections(doc: Doc): Issue[] {
  const issues: Issue[] = [];
  const { nets, isConnected } = connectedSet(doc);
  const name = (partId: string) => endpointLabel(doc, `${partId}:`).trim();

  for (const [, info] of nets.info) {
    if (info.gnd && (info.v5 || info.v33)) issues.push({ level: "error", message: `Short circuit: ${info.v5 ? "5V" : "3V3"} is connected straight to GND. A real board would reset or be damaged.` });
    if (info.v5 && info.v33) issues.push({ level: "error", message: "5V and 3V3 are connected together. The 3.3 V regulator would be back-fed and can be damaged." });
  }

  const anyGround = [...nets.info.values()].some((i) => i.gnd);
  let anyPartConnected = false;
  for (const part of doc.parts) {
    if (part.type === "breadboard") continue;
    const def = PART_BY_TYPE[part.type];
    const pins = def.pins.map((pin) => ({ pin, endpoint: `${part.id}:${pin.id}` }));
    const connected = pins.filter((p) => isConnected(p.endpoint));
    if (!connected.length) continue;
    anyPartConnected = true;
    for (const { pin, endpoint } of pins) {
      if (isConnected(endpoint)) continue;
      if (part.type === "l298n" && mayStayOpen(pin.id, connected.map((c) => c.pin.id))) continue;
      if (pin.role === "power" || pin.role === "ground") issues.push({ level: "warning", partId: part.id, endpoints: [endpoint], message: `${name(part.id)}: ${pin.label || pin.id} (${pin.role}) is not connected.` });
      else issues.push({ level: "info", partId: part.id, endpoints: [endpoint], message: `${name(part.id)}: pin ${pin.label || pin.id} is not connected.` });
    }
    // Power pins wired to the wrong rail.
    for (const { pin, endpoint } of pins) {
      const info = nets.info.get(nets.of(endpoint));
      if (pin.role === "power" && info?.gnd) issues.push({ level: "error", partId: part.id, endpoints: [endpoint], message: `${name(part.id)}: ${pin.label} is wired to GND. Power pins need 5V (or 3V3).` });
      if (pin.role === "ground" && (info?.v5 || info?.v33) && !info.gnd) issues.push({ level: "error", partId: part.id, endpoints: [endpoint], message: `${name(part.id)}: ${pin.label || "GND"} is wired to ${info.v5 ? "5V" : "3V3"}. It must go to GND.` });
      if (pin.role === "power" && def.supply && info?.v33 && !info.v5 && def.supply.min > 3.3) issues.push({ level: "warning", partId: part.id, endpoints: [endpoint], message: `${name(part.id)} needs ${def.supply.min}–${def.supply.max} V (datasheet), but ${pin.label} is on 3V3. It may not work reliably: use 5V.` });
    }
    // Two legs of a simple part joined together.
    if (SHORTED_LEGS[part.type] && pins.length >= 2) {
      const first = nets.of(pins[0].endpoint);
      if (pins.slice(1).some((p) => nets.of(p.endpoint) === first) && isConnected(pins[0].endpoint)) issues.push({ level: "error", partId: part.id, message: `${name(part.id)}: ${SHORTED_LEGS[part.type]}` });
    }
  }
  if (anyPartConnected && !anyGround) issues.push({ level: "warning", message: "Nothing is connected to the Arduino's GND. Every circuit needs a return path to ground." });

  // Wires that end in a breadboard strip with nothing else in it.
  const boards = new Set(doc.parts.filter((p) => p.type === "breadboard").map((p) => p.id));
  for (const wire of doc.wires) {
    for (const end of [wire.a, wire.b]) {
      if (!boards.has(end.split(":")[0])) continue;
      const others = traceNet(doc, end).filter((e) => e !== wire.a && e !== wire.b);
      const wiresHere = doc.wires.filter((w) => w.id !== wire.id && [w.a, w.b].some((e) => nets.of(e) === nets.of(end))).length;
      if (!others.length && !wiresHere) issues.push({ level: "warning", endpoints: [end], message: `A wire ends at ${endpointLabel(doc, end)} with nothing else connected in that strip.` });
    }
  }
  const seen = new Set<string>();
  return issues.filter((i) => !seen.has(i.message) && seen.add(i.message));
}
