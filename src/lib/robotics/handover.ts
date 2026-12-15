// From the simulated robot to a real one: the wiring list, what to check before and after power goes on,
// the numbers in the program that a real floor will change, and what the simulation did and did not show.
// Everything is read from this project's own wiring, code and reports. Nothing here talks to a board.

import { buildNets } from "@/lib/studio/circuit";
import { sketchPins } from "@/lib/workshop/pin-watch";
import type { WorkshopProject } from "@/lib/workshop/project";
import { isDrivingTest, staleness, type TestReport } from "@/lib/workshop/scenarios";
import { electricalIssues, pinLabel } from "@/lib/workshop/wiring";

export type HandoverWire = { from: string; to: string; colour: string; /** How each end is joined on the usual modules. */ fromEnd: string; toEnd: string };
export type Stage = "bench" | "stand" | "floor";
export type HandoverCheck = { id: string; stage: Stage; text: string; /** Must be done before anything is uploaded. */ first?: boolean };
export type Handover = {
  wires: HandoverWire[];
  /** Sockets that several wires share, and other things the list alone does not show. */
  wireNotes: string[];
  checks: HandoverCheck[];
  /** Numbers in the program to adjust on the real floor. */
  tune: { name: string; value: string; note: string }[];
  /** Newest report of each driving test, when it still describes this design. */
  tests: TestReport[];
};
export const STAGES: Record<Stage, string> = { bench: "1. On the bench, battery off", stand: "2. Wheels off the ground", floor: "3. On the floor" };

const COLOURS: Record<string, string> = { "#e5484d": "red", "#3b4048": "black", "#e6b422": "yellow", "#3b82f6": "blue", "#f08c3a": "orange", "#30a46c": "green" };
/** The nearest plain colour name, for wires with any other colour. */
function colourName(hex: string): string {
  const known = COLOURS[hex.toLowerCase()];
  if (known) return known;
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), c = rgb(hex);
  return Object.entries({ ...COLOURS, "#ffffff": "white", "#8a8f98": "grey", "#8b5cf6": "purple", "#8b5e3c": "brown" }).map(([h, n]) => [n, rgb(h).reduce((s, v, i) => s + (v - c[i]) ** 2, 0)] as const).sort((a, b) => a[1] - b[1])[0][0];
}

/** How a wire is joined to a pin on the usual module, by circuit part type. */
function endKind(type: string, pin: string): string {
  if (type === "uno") return "Uno socket (male plug)";
  if (type === "l298n") return /^(in\d|en[ab])$/.test(pin) ? "pin (female plug)" : "screw terminal (bare end)";
  if (type === "battery") return "the battery holder’s own lead";
  if (type === "dc-motor") return "solder tab";
  if (type === "ultrasonic" || type === "line-sensor") return "pin (female plug)";
  return "see the part";
}

export function handover(p: WorkshopProject): Handover {
  const c = p.circuit, typeOf = (e: string) => { const id = e.slice(0, e.indexOf(":")); return id === "uno" ? "uno" : c.parts.find((x) => x.id === id)?.type ?? ""; };
  const pinOf = (e: string) => e.slice(e.indexOf(":") + 1), parts = (t: string) => c.parts.filter((x) => x.type === t);
  const wires = c.wires.map((w) => ({ from: pinLabel(p, w.a), to: pinLabel(p, w.b), colour: colourName(w.colour), fromEnd: endKind(typeOf(w.a), pinOf(w.a)), toEnd: endKind(typeOf(w.b), pinOf(w.b)) }));

  const wireNotes: string[] = [], uses = new Map<string, number>();
  for (const w of c.wires) for (const e of [w.a, w.b]) uses.set(e, (uses.get(e) ?? 0) + 1);
  for (const [e, n] of uses) if (n > 1) wireNotes.push(typeOf(e) === "uno" ? `${n} wires share ${pinLabel(p, e)}, but the socket takes one. Join them on a small breadboard or a terminal block.` : `${n} wires share ${pinLabel(p, e)}. Put them in together and pull each one gently to check that it holds.`);

  const nets = buildNets(c), unoGround = nets.of("uno:GND_B1");
  const [battery] = parts("battery"), drivers = parts("l298n"), volts = Number(battery?.props.volts ?? 0);
  const name = (id: string) => p.bodies.find((b) => b.kind === "stock" && b.studioPartId === id)?.name ?? id;
  const checks: HandoverCheck[] = [];
  const add = (stage: Stage, id: string, text: string, first = false) => checks.push({ id, stage, text, ...(first ? { first } : {}) });

  // 1. Bench.
  add("bench", "off", `${battery ? "The battery switch is OFF (or the cells are out) and the" : "The"} USB cable is unplugged while you wire.`, true);
  add("bench", "wires", "Every wire matches the list above. Check them one by one, with the colours in front of you.", true);
  if (battery) add("bench", "polarity", `Battery + (red) goes to the driver’s 12V terminal and − (black) to GND. The wrong way round destroys the driver.`, true);
  if (battery || drivers.length) {
    const apart = [...(battery ? [`${battery.id}:minus`] : []), ...drivers.map((d) => `${d.id}:gnd`)].some((e) => nets.of(e) !== unoGround);
    add("bench", "ground", apart ? "WARNING: in this design the battery, the driver and the Uno do not share one ground. Join all three GNDs first, or the driver cannot read the Uno’s signals." : "The battery −, the driver’s GND and the Uno’s GND are joined together.", true);
  }
  for (const d of drivers) {
    const wired = ["ena", "enb"].filter((q) => uses.has(`${d.id}:${q}`)), bare = ["ena", "enb"].filter((q) => !uses.has(`${d.id}:${q}`));
    const say = (q: string[]) => q.map((x) => x.toUpperCase()).join(" and ");
    if (wired.length) add("bench", `en-off-${d.id}`, `Take the ${say(wired)} jumper${wired.length > 1 ? "s" : ""} off the ${name(d.id)}: the program sets the speed there.`, true);
    if (bare.length) add("bench", `en-on-${d.id}`, `Leave the ${say(bare)} jumper${bare.length > 1 ? "s" : ""} on the ${name(d.id)}. Without ${bare.length > 1 ? "them" : "it"} the motor${bare.length > 1 ? "s stay" : " stays"} still.`, true);
  }
  // 2. Stand.
  add("stand", "stand", "The robot stands on a box or a mug so that no wheel touches anything. Fingers, hair and wires are away from the wheels.", true);
  add("stand", "usb", `Upload the program over USB${battery ? ", with the battery still off. The wheels must stay still" : ""}.`);
  const baud = /Serial\s*\.\s*begin\s*\(\s*(\d+)/.exec(c.code)?.[1];
  if (parts("ultrasonic").length) add("stand", "sonar", `Try the distance sensor: ${baud ? `open the Arduino IDE’s Serial Monitor at ${baud} baud and ` : ""}hold a book 20 cm in front of it, then 60 cm. ${baud ? "The printed distances must follow the book." : "Your program prints nothing, so add a Serial.println of the distance to see what it reads."}`);
  if (parts("line-sensor").length) add("stand", "line", "Try each line sensor over white paper and over the black line. Turn its trimmer until its light changes between the two. If yours gives HIGH over white instead of black, swap HIGH and LOW in the program.");
  if (battery) add("stand", "motors", `Switch the battery on. ${parts("ultrasonic").length ? "With nothing near the sensor both" : "Both"} wheels must turn the way that drives the robot forwards when the program says forwards. If one turns the wrong way, switch off and swap that motor’s two wires at the driver.`);
  add("stand", "stop", battery ? "You know how to stop it: the battery switch. Try it once." : "You know how to stop it: pull the USB cable. Try it once.");
  if (drivers.length) add("stand", "heat", "After a minute, switch off and feel near the driver and the motors without touching the chip. Very hot or a burnt smell means a wiring fault or a stuck motor: do not go on.");
  // 3. Floor.
  const suppliesUno = c.wires.some((w) => [w.a, w.b].some((e) => e === "uno:5V" || e === "uno:VIN") && [w.a, w.b].some((e) => typeOf(e) === "battery"));
  if (!suppliesUno) add("floor", "power", `The Uno has its own power once USB is unplugged. In this design nothing supplies it: the battery feeds only the motors, and the simulation does not check this. Use a small USB power bank on the robot, or 7 to 12 V into the Uno’s power socket (Arduino’s recommended range${volts && volts < 7 ? `; this ${volts} V battery is below it` : ""}).`);
  add("floor", "space", "The floor is flat and clear, and not near stairs, water or a table edge. Someone is ready to lift the robot up.");
  if (p.arena?.line) add("floor", "track", "The line is matt black tape 19 mm wide on a light floor, with no bend tighter than in the simulation.");
  add("floor", "try", "Do the same test as in the simulation three times and write down what really happened.");

  const pins = sketchPins(c.code), pinNames = new Set(Object.values(pins.names).flat());
  const tune = [...c.code.matchAll(/^\s*const\s+(?:unsigned\s+)?(?:int|long|float|byte|double)\s+(\w+)\s*=\s*(-?[\d.]+)\s*;[ \t]*(?:\/\/[ \t]*(.*))?$/gm)].filter((m) => !pinNames.has(m[1])).slice(0, 8).map((m) => ({ name: m[1], value: m[2], note: (m[3] ?? "").trim().slice(0, 160) }));

  const driving = new Set(p.tests.filter(isDrivingTest).map((t) => t.id)), newest = new Map<string, TestReport>();
  for (const r of p.reports) if ((driving.has(r.scenarioId) || r.arenaRev) && !staleness(r, p)) { const q = newest.get(r.scenarioId); if (!q || r.at >= q.at) newest.set(r.scenarioId, r); }
  return { wires, wireNotes, checks, tune, tests: [...newest.values()] };
}

/** May the program be sent to a real board? Only when every check that comes first is ticked and the wiring has no known fault. */
export function readyToUpload(h: Handover, ticked: ReadonlySet<string>, p: WorkshopProject): { ok: boolean; left: number; faults: string[] } {
  const left = h.checks.filter((c) => c.first && !ticked.has(c.id)).length, faults = electricalIssues(p).filter((i) => i.level === "error").map((i) => i.message);
  return { ok: !left && !faults.length, left, faults };
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s+/g, " ");
/** The hand-over as one document to take to the bench. */
export function handoverText(p: WorkshopProject, h: Handover): string {
  const faults = electricalIssues(p).filter((i) => i.level === "error");
  return [
    `# From simulation to real robot: ${p.name}`, "",
    "This robot has only been simulated. Nothing in this document was measured on a real robot.", "",
    "## What the simulation showed",
    ...(h.tests.length ? ["| Test | Simulation | Real robot (fill in) |", "|---|---|---|", ...h.tests.map((r) => `| ${cell(r.scenarioName)} | ${r.status === "pass" ? "passed" : r.status === "fail" ? "FAILED" : "could not run"}${r.measured?.length ? `: ${cell(r.measured.slice(0, 4).map((m) => `${m.name.toLowerCase()} ${m.value}`).join(", "))}` : ""} | |`)] : ["No driving test has been run on this version of the robot."]), "",
    ...(faults.length ? ["## Wiring faults to fix first", ...faults.map((f) => `- ${f.message}`), ""] : []),
    "## Wiring list", "Plugs are for the usual versions of these modules. Compare with yours.", "", "| ☐ | From | To | Colour | Ends |", "|---|---|---|---|---|",
    ...h.wires.map((w) => `| ☐ | ${cell(w.from)} | ${cell(w.to)} | ${w.colour} | ${w.fromEnd} → ${w.toEnd} |`), "", ...h.wireNotes.map((n) => `- ${n}`), "",
    ...(Object.keys(STAGES) as Stage[]).flatMap((s) => [`## ${STAGES[s]}`, ...h.checks.filter((c) => c.stage === s).map((c) => `- ☐ ${c.text}`), ""]),
    ...(h.tune.length ? ["## Numbers to adjust on your floor", "Motors, battery and floor differ, so these will probably need changing.", "", "| In the program | Now | What it does | Best on your robot (fill in) |", "|---|---|---|---|", ...h.tune.map((t) => `| ${t.name} | ${t.value} | ${cell(t.note)} | |`), ""] : []),
    "## Program", "```cpp", p.circuit.code.trimEnd(), "```", "",
  ].join("\n");
}
