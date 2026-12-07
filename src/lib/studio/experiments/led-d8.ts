// Reference experiment: blink an LED on D8 through a breadboard.
// Every check reads the real electrical nets (wires + breadboard clips + inserted legs) and the
// running AVR simulation; nothing completes because a learner clicked "Next".
import { buildNets, insertedLegs, type StudioDoc } from "@/lib/studio/circuit";
import { LED_COLOURS, type LedColour } from "@/lib/studio/parts";

export const EXPERIMENT_ID = "led-d8";
export const SUPPLY_V = 5;
export const PIN_LIMIT_MA = 20; // ATmega328P: 20 mA recommended per I/O pin (40 mA absolute maximum)
export const LED_LIMIT_MA = 20;

export type Level = "beginner" | "advanced";
export type Explain = Record<Level, string>;
export type Fault = { id: string; title: string; explain: Explain; partId?: string };

export type LedD8Analysis = {
  breadboard: boolean;
  resistorId: string | null;
  ledId: string | null;
  resistorOnBoard: boolean;
  ledOnBoard: boolean;
  resistorBypassed: boolean;
  /** The LED and resistor share a node (series junction). */
  joined: boolean;
  d8Wired: boolean;
  gndWired: boolean;
  /** D8 → resistor → LED → GND (or D8 → LED → resistor → GND) with the LED the right way round. */
  series: boolean;
  ohms: number | null;
  vf: number | null;
  currentMa: number | null;
  faults: Fault[];
  ok: boolean;
};

const FAULTS = {
  noResistor: { id: "no-resistor", title: "No current-limiting resistor", explain: {
    beginner: "The LED is connected straight to D8. Without a resistor nothing limits the current, so the LED and the Arduino pin get too hot. Put a 220 Ω resistor in series.",
    advanced: "With no series resistance the current is set only by the pin driver's output resistance (~25 Ω) and the LED's dynamic resistance: (5 − 2.0) V / ~25 Ω ≈ 120 mA, far above the 20 mA LED rating and the ATmega328P's 40 mA absolute maximum per pin. Add R ≥ (5 − Vf) / 20 mA ≈ 150 Ω; 220 Ω gives ~14 mA.",
  } },
  reversed: { id: "reversed-led", title: "LED in backwards", explain: {
    beginner: "The LED's long leg (+, anode) must point towards D8 and the short leg (−, cathode, flat side) towards GND. Turned round it blocks the current and stays dark.",
    advanced: "An LED is a diode: it conducts only when the anode is ~Vf above the cathode. Reverse-biased at 5 V it passes only leakage current (nA–µA). Most LEDs are rated for a reverse voltage of just 5 V, so do not rely on reversing them at higher voltages.",
  } },
  bypassed: { id: "resistor-bypassed", title: "Resistor shorted by the breadboard", explain: {
    beginner: "Both legs of the resistor are in the same column of five holes. Those holes are joined inside the breadboard, so the current goes around the resistor instead of through it. Put the legs in different columns.",
    advanced: "Each a–e (or f–j) column is one metal clip, so a component with both leads in one column is shorted: zero voltage across it, zero current through it. The series resistance is effectively 0 Ω, giving the same over-current as having no resistor.",
  } },
  open: { id: "open-circuit", title: "Open circuit: the loop is not closed", explain: {
    beginner: "Current needs a complete loop: D8 → resistor → LED → GND and back into the Arduino. Something in that loop is not connected, so no current flows. Follow the path with the connection check.",
    advanced: "With a break anywhere in the series loop the current is zero and the full 5 V appears across the gap. Measuring voltage across each element with a multimeter finds it: the element (or gap) with the whole supply voltage across it is the open one.",
  } },
  noGnd: { id: "no-ground", title: "No path to GND", explain: {
    beginner: "The LED's − side is not connected to any GND pin on the Arduino. Without a return path there is no complete circuit. Run a jumper from the LED's − column to GND.",
    advanced: "Every circuit needs a return path to the source's reference. Here the cathode node floats; no current flows. Any of the Uno's GND pins work: they are one common node.",
  } },
  short: { id: "short-d8-gnd", title: "D8 shorted to GND", explain: {
    beginner: "D8 is connected straight to GND. When the program sets D8 HIGH, the pin is forced against ground and a large current flows. Remove that connection.",
    advanced: "Driving a pin HIGH into a 0 Ω path to ground makes the output driver supply its short-circuit current (tens of mA, limited only by the driver's ~25 Ω). It exceeds the 40 mA absolute maximum and can permanently damage the port.",
  } },
  tooDim: { id: "too-dim", title: "Resistor too large: very dim", explain: {
    beginner: "The resistor is so large that only a tiny current flows and the LED is barely visible. 220–1 kΩ works well.",
    advanced: "I = (5 − Vf) / R. Above ~3 kΩ the current drops below 1 mA; visible but dim for standard LEDs (high-efficiency LEDs remain visible at lower currents).",
  } },
} satisfies Record<string, Fault>;

export function analyseLedD8(doc: Pick<StudioDoc, "parts" | "wires">): LedD8Analysis {
  const nets = buildNets(doc);
  const legs = new Set(insertedLegs(doc.parts).map(([leg]) => leg));
  const breadboard = doc.parts.some((p) => p.type === "breadboard");
  const d8 = nets.of("uno:D8");
  const gndNet = nets.of("uno:GND");
  const isGnd = (n: string) => n === gndNet || Boolean(nets.info.get(n)?.gnd);
  const d8Wired = doc.wires.some((w) => w.a === "uno:D8" || w.b === "uno:D8");
  const gndWired = doc.wires.some((w) => /^uno:GND/.test(w.a) || /^uno:GND/.test(w.b));
  const faults: Fault[] = [];

  // Prefer the LED/resistor that actually touch D8; otherwise the first of each.
  const leds = doc.parts.filter((p) => p.type === "led");
  const resistors = doc.parts.filter((p) => p.type === "resistor");
  const touchesD8 = (id: string, pins: string[]) => pins.some((pin) => nets.of(`${id}:${pin}`) === d8);
  const led = leds.find((p) => touchesD8(p.id, ["anode", "cathode"])) ?? leds.find((l) => resistors.some((r) => [nets.of(`${r.id}:a`), nets.of(`${r.id}:b`)].some((n) => n === nets.of(`${l.id}:anode`) || n === nets.of(`${l.id}:cathode`)))) ?? leds[0];
  const res = resistors.find((p) => touchesD8(p.id, ["a", "b"]) || (led && [nets.of(`${p.id}:a`), nets.of(`${p.id}:b`)].some((n) => n === nets.of(`${led.id}:anode`) || n === nets.of(`${led.id}:cathode`)))) ?? resistors[0];

  const ledOnBoard = Boolean(led && legs.has(`${led.id}:anode`) && legs.has(`${led.id}:cathode`));
  const resistorOnBoard = Boolean(res && legs.has(`${res.id}:a`) && legs.has(`${res.id}:b`));
  const ra = res ? nets.of(`${res.id}:a`) : "", rb = res ? nets.of(`${res.id}:b`) : "";
  const la = led ? nets.of(`${led.id}:anode`) : "", lk = led ? nets.of(`${led.id}:cathode`) : "";
  const resistorBypassed = Boolean(res && ra === rb);
  const joined = Boolean(res && led && [ra, rb].some((n) => n === la || n === lk));
  if (resistorBypassed) faults.push({ ...FAULTS.bypassed, partId: res!.id });
  if (d8 === gndNet || isGnd(d8)) faults.push(FAULTS.short);

  let series = false, reversed = false, noResistor = false;
  if (led) {
    const other = (n: string) => (n === ra ? rb : ra);
    // Topology A: D8 → R → LED anode, cathode → GND. Topology B: D8 → LED anode, cathode → R → GND.
    const a = res && !resistorBypassed && (ra === d8 || rb === d8) && other(d8) === la && isGnd(lk);
    const b = res && !resistorBypassed && la === d8 && (ra === lk || rb === lk) && isGnd(other(lk));
    series = Boolean(a || b);
    const ar = res && !resistorBypassed && (ra === d8 || rb === d8) && other(d8) === lk && isGnd(la);
    const br = res && !resistorBypassed && lk === d8 && (ra === la || rb === la) && isGnd(other(la));
    reversed = Boolean(ar || br) || (la !== d8 && lk === d8 && isGnd(la)) || (isGnd(la) && !isGnd(lk) && (lk === d8 || lk === ra || lk === rb));
    noResistor = (la === d8 && isGnd(lk)) || (resistorBypassed && (la === d8 || joined) && isGnd(lk));
  }
  if (reversed) faults.push({ ...FAULTS.reversed, partId: led?.id });
  if (noResistor && !faults.some((f) => f.id === "resistor-bypassed")) faults.push({ ...FAULTS.noResistor, partId: led?.id });
  if (led && !series && !reversed && !noResistor && !faults.length) {
    if (!gndWired || (!isGnd(lk) && !isGnd(la) && !(res && (isGnd(ra) || isGnd(rb))))) faults.push(FAULTS.noGnd);
    else faults.push(FAULTS.open);
  }

  const colour = (led?.props.colour as LedColour) ?? "red";
  const vf = led ? (LED_COLOURS[colour] ?? LED_COLOURS.red).vf : null;
  const ohms = res ? Number(res.props.ohms ?? 220) : null;
  const currentMa = series && ohms && vf ? ((SUPPLY_V - vf) / ohms) * 1000 : null;
  if (series && currentMa !== null && currentMa < 1) faults.push(FAULTS.tooDim);
  const blocking = faults.filter((f) => f.id !== "too-dim");
  return { breadboard, resistorId: res?.id ?? null, ledId: led?.id ?? null, resistorOnBoard, ledOnBoard, resistorBypassed, joined, d8Wired, gndWired, series, ohms, vf, currentMa, faults, ok: series && !blocking.length };
}

/** The pin number the sketch drives with pinMode(…, OUTPUT), resolving simple constants (const int LED = 8; #define LED 8). */
export function outputPins(code: string): number[] {
  const clean = code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  const consts = new Map<string, number>();
  for (const m of clean.matchAll(/(?:#define\s+(\w+)\s+(\d+))|(?:(?:const\s+)?(?:int|byte|uint8_t|short|long)\s+(\w+)\s*=\s*(\d+)\s*;)/g)) consts.set(m[1] ?? m[3], Number(m[2] ?? m[4]));
  const pins: number[] = [];
  for (const m of clean.matchAll(/pinMode\s*\(\s*(\w+)\s*,\s*OUTPUT\s*\)/g)) { const v = /^\d+$/.test(m[1]) ? Number(m[1]) : consts.get(m[1]); if (v !== undefined) pins.push(v); }
  return pins;
}

export const BLINK_D8_CODE = `// Blink an LED on pin D8: on for one second, off for one second.
const int LED_PIN = 8;

void setup() {
  pinMode(LED_PIN, OUTPUT);   // D8 drives the LED through the resistor
}

void loop() {
  digitalWrite(LED_PIN, HIGH);   // 5 V on D8: current flows, the LED lights
  delay(1000);                   // wait 1000 ms
  digitalWrite(LED_PIN, LOW);    // 0 V on D8: no current, the LED goes dark
  delay(1000);
}
`;

/** What the learner has demonstrated while running: gathered from the real simulation, not from clicks. */
export type Evidence = {
  /** LED on/off transitions seen while running (emulated ms), most recent last. */
  toggles: number[];
  /** Period measured the first time the LED was seen blinking. */
  firstPeriodMs: number | null;
  /** A fault was present at some point after the first successful blink. */
  faultAfterBlink: string | null;
  /** Blinking again after that fault was fixed. */
  fixedAndBlinking: boolean;
  /** A run blinked clearly faster than the first one did. */
  fasterSeen: boolean;
  saved: boolean;
};
export const EMPTY_EVIDENCE: Evidence = { toggles: [], firstPeriodMs: null, faultAfterBlink: null, fixedAndBlinking: false, fasterSeen: false, saved: false };

/** Full blink period from on/off transition times (two transitions per period). */
export function periodMs(toggles: number[]) {
  if (toggles.length < 4) return null;
  const recent = toggles.slice(-6);
  const gaps = recent.slice(1).map((t, i) => t - recent[i]);
  return (gaps.reduce((s, g) => s + g, 0) / gaps.length) * 2;
}

export type StepState = { id: string; title: string; instruction: string; done: boolean; highlight?: string[] };

export function guidedSteps(doc: StudioDoc, a: LedD8Analysis, ev: Evidence): StepState[] {
  const pins = outputPins(doc.code);
  const period = periodMs(ev.toggles);
  const blinking = ev.firstPeriodMs !== null;
  const steps: Omit<StepState, "done">[] = [
    { id: "board", title: "Add a breadboard", instruction: "Find the breadboard under Prototyping and add it next to the Uno. Its columns of five holes are joined inside; the long + and − rails run along the edges.", highlight: ["uno:D8", "uno:GND_T"] },
    { id: "resistor", title: "Insert a 220 Ω resistor", instruction: "Add a resistor (red-red-brown) and drop it onto the breadboard so each leg goes into a different column. Both legs in one column would short it out.", highlight: [] },
    { id: "led", title: "Insert the LED in series", instruction: "Add an LED and plug it in so its + leg (anode, long) shares a column with one resistor leg, and its − leg (cathode, flat side) is in a column of its own.", highlight: [] },
    { id: "d8", title: "Jumper D8 to the resistor", instruction: "Click Arduino pin D8, then a hole in the column of the resistor's free leg. That is the signal wire.", highlight: ["uno:D8"] },
    { id: "gnd", title: "Jumper the LED's − column to GND", instruction: "Click a GND pin on the Arduino, then a hole in the LED's − column. That closes the loop back to the Arduino.", highlight: ["uno:GND_T", "uno:GND_B1", "uno:GND_B2"] },
    { id: "check", title: "Check the circuit", instruction: "The series loop D8 → resistor → LED → GND must be complete, with the LED the right way round. Open the Check tab if anything is flagged.", highlight: [] },
    { id: "code", title: "Load code that drives D8", instruction: "Insert the D8 blink sketch (or write your own with pinMode(8, OUTPUT)).", highlight: [] },
    { id: "run", title: "Run it and watch the LED blink", instruction: "Press Run. The sketch is compiled to real AVR machine code and executed on a simulated ATmega328P at 16 MHz.", highlight: [] },
    { id: "faster", title: "Make it blink faster", instruction: "Stop, change both delay(1000) to delay(250), and run again. The lab measures the new period from the simulation.", highlight: [] },
    { id: "break", title: "Break the circuit on purpose", instruction: "Introduce a fault: turn the LED round, delete the GND jumper, or move both resistor legs into one column. Watch what the connection check and the LED do.", highlight: [] },
    { id: "fix", title: "Diagnose and fix it", instruction: "Use the fault explanation to repair the circuit, then run again until the LED blinks.", highlight: [] },
    { id: "save", title: "Save your work", instruction: "Save to your account (File → Save now) or export the project file, so you can reopen it later.", highlight: [] },
  ];
  // Once the simulation has shown the LED blinking, the build steps were proven: breaking the circuit
  // on purpose later (step 10) must not un-tick them.
  const proven = blinking;
  const done: Record<string, boolean> = {
    board: proven || a.breadboard,
    resistor: proven || (Boolean(a.resistorId) && a.resistorOnBoard && !a.resistorBypassed),
    led: proven || (Boolean(a.ledId) && a.ledOnBoard && a.joined),
    d8: proven || (a.d8Wired && (a.series || a.joined)),
    gnd: proven || (a.gndWired && a.series),
    check: proven || a.ok,
    code: proven || pins.includes(8),
    run: blinking,
    faster: ev.fasterSeen || (blinking && period !== null && ev.firstPeriodMs !== null && period < ev.firstPeriodMs * 0.75),
    break: ev.faultAfterBlink !== null,
    fix: ev.faultAfterBlink !== null && ev.fixedAndBlinking,
    save: ev.saved,
  };
  // Sequential: a step counts once every earlier step is done (so "fix" cannot be done before "break").
  let open = true;
  return steps.map((s) => { const d = open && done[s.id]; if (!d) open = false; return { ...s, done: d }; });
}

export const CONCEPTS: { id: string; title: string; explain: Explain }[] = [
  { id: "resistor", title: "Why an LED needs a current-limiting resistor", explain: {
    beginner: "An LED does not limit its own current. Once the voltage reaches about 2 V it conducts very easily, so a resistor in series sets a safe current, like a tap controlling water flow.",
    advanced: "Above Vf the LED's I–V curve is steep (small ΔV → large ΔI), so the current must be set by the series resistor: I = (Vsupply − Vf) / R. Size R for ≤ 20 mA and check the resistor's power: P = I²R (14 mA through 220 Ω ≈ 0.04 W, fine for ¼ W).",
  } },
  { id: "polarity", title: "LED polarity", explain: {
    beginner: "LEDs work one way round. The long leg is + (anode), the short leg and the flat edge are − (cathode).",
    advanced: "Forward bias (anode positive) above Vf makes it conduct and emit light; reverse bias blocks. Typical Vf: red ≈ 2.0 V, green ≈ 2.2 V, blue/white ≈ 3.0 V.",
  } },
  { id: "output", title: "Digital output voltage", explain: {
    beginner: "digitalWrite(8, HIGH) puts 5 V on D8; LOW puts 0 V. The LED lights only while D8 is HIGH.",
    advanced: "The ATmega328P's output stage is a CMOS push-pull driver. VOH ≈ 4.2 V at 20 mA (it sags under load); the recommended continuous current is 20 mA per pin and 200 mA per package.",
  } },
  { id: "calc", title: "Calculating the current", explain: {
    beginner: "Current = (5 V − LED voltage) ÷ resistance. With a red LED and 220 Ω: (5 − 2) ÷ 220 ≈ 0.014 A = 14 mA.",
    advanced: "Ohm's law across the resistor: VR = Vsupply − Vf − Vdrop(pin). Including the pin's ~0.5 V drop at 14 mA gives ≈ 11–12 mA in practice; the model uses the ideal 5 V.",
  } },
  { id: "ground", title: "Common ground", explain: {
    beginner: "All GND pins on the Arduino are the same point. Every circuit must return to it.",
    advanced: "Voltages are only defined relative to a reference. Any external supply powering part of the circuit must share GND with the Arduino, or signals have no defined level.",
  } },
  { id: "breadboard", title: "Inside the breadboard", explain: {
    beginner: "Each column of five holes (a–e, and f–j) is joined by a metal clip. The middle gap separates the two halves. The long + and − rails run along the edges.",
    advanced: "The clips are phosphor-bronze springs with a few tens of mΩ contact resistance and a few pF between adjacent strips: negligible here, but they matter at high frequency or high current.",
  } },
  { id: "open", title: "Open circuit", explain: { beginner: FAULTS.open.explain.beginner, advanced: FAULTS.open.explain.advanced } },
  { id: "short", title: "Short circuit", explain: {
    beginner: "A short is an unintended path with almost no resistance, for example a pin wired straight to GND. Too much current flows.",
    advanced: "With R → 0 the current is limited only by the source's internal resistance; for a microcontroller pin that means tens of mA and heating of the output transistors. For a battery or bench supply it can mean amps.",
  } },
  { id: "diagnose", title: "Finding a fault", explain: {
    beginner: "Work along the loop: D8, resistor, LED, GND. Check each connection and the LED's direction, one at a time.",
    advanced: "Half-split the loop: measure the voltage at the midpoint (resistor–LED junction). ~3 V with D8 HIGH means the LED side is open; 5 V means the LED is reversed or open; 0 V means the resistor side is open.",
  } },
];

/** Real-world build guide: what to buy, how to wire it and how to test it safely. */
export const BUILD_GUIDE = {
  title: "Blink an LED on D8: real-hardware build guide",
  objective: "Build and program a circuit in which pin D8 of an Arduino Uno switches an LED on and off once a second.",
  bom: [
    { qty: 1, item: "Arduino Uno R3 (or compatible) + USB-A to USB-B cable" },
    { qty: 1, item: "Half-size (400-point) solderless breadboard" },
    { qty: 1, item: "5 mm red LED (Vf ≈ 2.0 V, 20 mA max)" },
    { qty: 1, item: "220 Ω resistor, ¼ W, 5 % (red-red-brown-gold)" },
    { qty: 2, item: "Male-to-male jumper wires" },
  ],
  wiring: [
    { from: "Arduino D8", to: "Breadboard column 10, row a", via: "Jumper (any colour, e.g. yellow)" },
    { from: "Resistor leg 1", to: "Column 10, row c", via: "—" },
    { from: "Resistor leg 2", to: "Column 16, row c", via: "—" },
    { from: "LED anode (+, long leg)", to: "Column 16, row e", via: "—" },
    { from: "LED cathode (−, flat side)", to: "Column 17, row e", via: "—" },
    { from: "Column 17, row a", to: "Arduino GND", via: "Jumper (black)" },
  ],
  electrical: [
    "Supply: USB, 5 V (500 mA available from a computer port).",
    "LED current: (5 − 2.0) V / 220 Ω ≈ 13.6 mA (real value ≈ 11–12 mA because of the pin's output drop).",
    "D8 load: below the 20 mA recommended per pin.",
    "Resistor power: (0.0136 A)² × 220 Ω ≈ 0.04 W, well within ¼ W.",
  ],
  firmware: BLINK_D8_CODE,
  steps: [
    "Unplug the USB cable while wiring.",
    "Press the resistor into column 10 and column 16 (row c).",
    "Press the LED in with its long leg in column 16 and short leg in column 17.",
    "Jumper D8 to column 10 and column 17 to GND.",
    "Check every connection against the wiring table, especially the LED's direction.",
    "Connect USB, open the Arduino IDE, select Board: Arduino Uno and the right port, and upload the sketch.",
  ],
  safety: [
    "Wire with the board unplugged; never connect a pin straight to GND or 5 V.",
    "Never connect an LED without its resistor.",
    "Use only the USB supply for this experiment; never connect mains-powered equipment to the breadboard.",
    "A working simulation does not guarantee a safe physical circuit: check polarity and values before applying power.",
  ],
  testing: [
    "Expected: the LED is on for 1 s and off for 1 s; the on-board L LED stays off (it is on D13).",
    "Measure with a multimeter: about 5 V on D8 while lit, about 2 V across the LED, about 3 V across the resistor.",
    "Change both delays to 250 ms and upload again: the blink should be four times faster.",
  ],
  mistakes: [
    "LED reversed: stays dark. Turn it round.",
    "Both resistor legs in one column: the resistor is bypassed and the LED is over-driven.",
    "Jumper in the wrong column: open circuit. Follow the path with your finger.",
    "Sketch uses a different pin (13 or LED_BUILTIN) than the wiring (8).",
  ],
  troubleshooting: [
    { symptom: "LED never lights", check: "LED direction; GND jumper; is D8 used in the code? Measure D8 with a multimeter: it should alternate between 0 V and 5 V." },
    { symptom: "LED very bright, then dies", check: "Resistor missing or bypassed. Replace the LED and fit 220 Ω in series." },
    { symptom: "Upload fails", check: "Board and port selected in the IDE; a charge-only USB cable will not upload." },
  ],
  limitations: [
    "The simulation runs your compiled code on an emulated ATmega328P and models logic levels, the series resistor and LED forward voltage; it does not model pin output resistance or temperature, so real currents are slightly lower.",
    "The breadboard and wires are ideal (no contact resistance).",
  ],
};
