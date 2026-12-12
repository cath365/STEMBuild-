"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { compileUnoFirmware, startUnoStudio, type StudioSnapshot, type UnoStudioSimulation } from "@/lib/avr-browser-engine";
import { buildNets, connectionsOf, insertedLegs, IDLE_BOARD, simulate, type PartView, type PlacedPart, type SimResult, type StudioDoc, type StudioWire, type Warning, type WireRoute } from "@/lib/studio/circuit";
import { KEYPAD_KEYS, PART_BY_TYPE, PWM_PINS, UNO, UNO_PINS, allPins, isGround, partBox, partTransform, pinDirection, pinPosition, type PartType, type Rotation } from "@/lib/studio/parts";
import { multiplexedDigits, neopixelColours, Ssd1306, StepperTracker, type Edge, type I2cLcd } from "@/lib/studio/devices";
import { CHALLENGES, LEARNING_OUTCOMES, type Challenge, type Check, type Harness } from "@/lib/studio/challenges";
import { meter, solveBreadboard, solveWarnings } from "@/lib/studio/solve";
import { breadboardToPcb, PCB_HANDOFF_KEY } from "@/lib/studio/to-pcb";
import { breadboardSpice } from "@/lib/studio/spice";
import { recordChallengeAttempt } from "@/lib/studio-actions";
import { listStudioProjects, loadStudioProject, saveStudioProject, type ProjectSummary } from "@/lib/studio-project-actions";
import { STUDIO_EXAMPLES, EMPTY_DOC } from "@/lib/studio/examples";
import { parseDoc } from "@/lib/studio/doc";
import { checkConnections, endpointLabel, traceNet } from "@/lib/studio/validate";
import { insertWaypoint, nearestPin, wirePath, type Pt } from "@/lib/studio/routing";
import { fitView, pan, snapTo, zoomAt, type View } from "@/lib/studio/editor";
import { readStoredValue, useStoredValue, writeStoredValue } from "@/lib/use-stored-value";
import { PartArt } from "@/components/studio/part-art";
import { LogicAnalyzer, type AnalyzerSnapshot } from "@/components/studio/logic-analyzer";
import { CodeEditor } from "@/components/studio/code-editor";
import { SerialChart } from "@/components/serial-chart";
import { ConnectionCheck, MeterPanel, PART_DRAG_TYPE, PartInspector, PartLibrary, WIRE_COLOURS, WireInspector, wireHex } from "@/components/studio/studio-panels";
import { WorkspaceShell } from "@/components/workspace/workspace-shell";
import { appendEdges, CPU_HZ, type PinHistory } from "@/lib/studio/analyzer";
import { parseCompilerErrors } from "@/lib/studio/compile-errors";
import { decodeBuild, encodeBuild, MAX_SHARE_CHARS, SHARE_PREFIX } from "@/lib/studio/share";
import { parseSerialLine, seriesNames, type SerialPoint } from "@/lib/serial-capture";
import type { BenchTarget } from "@/components/studio/bench-scene";
import { ExperimentPanel, type ExpMode } from "@/components/studio/experiment-panel";
import { ProjectPanel } from "@/components/studio/project-panel";
import { EMPTY_OBS, evaluateSteps, genericSteps, observeFrame, resolve, type Obs } from "@/lib/studio/experiments/framework";
import { PROJECT_BY_ID, PROJECTS, projectCode } from "@/lib/studio/experiments/projects";
import { BUILD_DEFS, buildProgressKey, VIRTUAL_BUILDS } from "@/lib/studio/experiments/build-projects";
import { ProjectScene } from "@/components/studio/project-scene";
import { OfflineLabsButton } from "@/components/offline-labs-button";
import { recordActivity } from "@/lib/activity-actions";
import { UploadToUno } from "@/components/studio/upload-to-uno";
import { analyseLedD8, BLINK_D8_CODE, EMPTY_EVIDENCE, guidedSteps, periodMs, type Evidence, type Level } from "@/lib/studio/experiments/led-d8";

// The 3D bench (and three.js) loads only when someone switches to it.
const StudioBench3D = dynamic(() => import("@/components/studio/studio-bench-3d").then((m) => m.StudioBench3D), {
  ssr: false,
  loading: () => <div className="bench-loading" role="status">Loading the 3D bench…</div>,
});

const ANALYZER_KEEP_CYCLES = 2.5 * CPU_HZ; // 2.5 s of history per pin
const MUX_WINDOW = 0.04 * CPU_HZ; // multiplexed displays are averaged over 40 ms of chip time
const MAX_EDGES_PER_PIN = 8000;
const STORAGE_KEY = "stembuild-maker-studio-v1";
/** Reference experiments plus a virtual build for every catalogue project. */
const ALL_BY_ID: Record<string, (typeof PROJECTS)[number]> = { ...PROJECT_BY_ID, ...Object.fromEntries(BUILD_DEFS.map((d) => [d.id, d])) };
const PREFS_KEY = "stembuild-maker-studio-prefs-v1";
const RECENT_KEY = "stembuild-maker-studio-recent-v1";
const HISTORY_LIMIT = 100;
const GRID = 8;
const SNAP_PX = 16;          // pin snapping reach, in screen pixels
const HOLE_SNAP = 8;         // how close a leg must be to a hole to drop into it, in canvas units
const SIGNAL_COLOURS = ["blue", "green", "yellow", "orange", "purple", "white"];

type RunState = "idle" | "compiling" | "running" | "error";
type RightTab = "inspector" | "experiment" | "code" | "serial" | "check" | "challenges";
type Selection = { parts: string[]; wire: string | null };
type Drag =
  | { kind: "parts"; ids: string[]; start: Pt; origin: Record<string, Pt>; moved: boolean }
  | { kind: "pan"; startClient: Pt; startView: View }
  | { kind: "marquee"; start: Pt; current: Pt; additive: boolean }
  | { kind: "waypoint"; wireId: string; index: number; at: Pt }
  | { kind: "endpoint"; wireId: string; end: "a" | "b"; at: Pt };
type SaveState = { mode: "local" | "saving" | "saved" | "error" | "conflict"; message: string };
type Prefs = { grid: boolean; route: WireRoute; colour: string; view3d?: boolean };

const DEFAULT_PREFS: Prefs = { grid: true, route: "curve", colour: "auto" };
const EMPTY_SELECTION: Selection = { parts: [], wire: null };

/** A copy of the analyzer history for rendering, capped per pin (keeping the level before the cap). */
function analyzerSnapshot(history: Map<number, PinHistory>, now: number): AnalyzerSnapshot {
  return {
    now,
    pins: [...history].map(([pin, h]) => {
      if (h.edges.length <= MAX_EDGES_PER_PIN) return { pin, history: { base: h.base, edges: h.edges.slice() } };
      const cut = h.edges.length - MAX_EDGES_PER_PIN;
      return { pin, history: { base: h.edges[cut - 1].high, edges: h.edges.slice(cut) } };
    }),
  };
}

let counter = 0;
const uid = (prefix: string) => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Sensible wire colours: red for power, black for ground, a fresh colour for each signal. */
function suggestColour(doc: StudioDoc, a: string, b: string) {
  const nets = buildNets(doc);
  const role = (e: string) => {
    const [owner, pin] = e.split(":");
    if (owner === "uno") return isGround(pin) ? "ground" : pin === "5V" || pin === "3V3" ? "power" : "signal";
    const part = doc.parts.find((p) => p.id === owner);
    if (part?.type === "breadboard") return /^(tp|bp)\d/.test(pin) ? "power" : /^(tn|bn)\d/.test(pin) ? "ground" : null;
    const info = nets.info.get(nets.of(e));
    if (info?.gnd) return "ground";
    if (info?.v5 || info?.v33) return "power";
    return PART_BY_TYPE[part?.type ?? "led"]?.pins.find((p) => p.id === pin)?.role ?? null;
  };
  const roles = [role(a), role(b)];
  if (roles.includes("ground")) return "black";
  if (roles.includes("power")) return "red";
  const used = doc.wires.map((w) => w.colour);
  return [...SIGNAL_COLOURS].sort((x, y) => used.filter((c) => c === x).length - used.filter((c) => c === y).length)[0];
}

/** The keypad key under a point (in the part's own coordinates), matching the key grid drawn in part-art. */
function keypadKeyAt(x: number, y: number) {
  const col = Math.floor((x - 10) / 32.5), row = Math.floor((y - 10) / 32.5);
  return col >= 0 && col < 4 && row >= 0 && row < 4 ? KEYPAD_KEYS[row * 4 + col] : null;
}

/** Starting sketch from the current wiring: pin constants, pinMode() and a loop that reports inputs. */
function starterCode(doc: StudioDoc) {
  const nets = buildNets(doc);
  // `report` holds Serial prints of sensor values; a fast loop sends them a few times a second.
  const includes = new Set<string>(), consts: string[] = [], globals: string[] = [], setup: string[] = [], loop: string[] = [], report: string[] = [];
  const count: Partial<Record<PartType, number>> = {};
  const pinOf = (text: string) => text.match(/\b(D(\d+)|A(\d))\b/);
  const digitalPin = (text?: string) => text?.match(/\bD(\d+)\b/)?.[1] ?? null;
  // Parts that must be checked or refreshed continuously get a short loop delay.
  let fastLoop = false;
  for (const part of doc.parts) {
    if (part.type === "breadboard") continue;
    const conn = connectionsOf(doc, nets, part.id);
    const n = (count[part.type] = (count[part.type] ?? 0) + 1);
    const suffix = n > 1 ? String(n) : "";
    const name = `${part.type.replace(/-/g, "_").toUpperCase()}${suffix}`;
    const add = (suffix: string, conText: string | undefined, mode: string) => {
      const match = conText ? pinOf(conText) : null;
      if (!match) return null;
      const pin = match[2] ?? `A${match[3]}`;
      consts.push(`const int ${name}${suffix} = ${pin};`);
      if (mode) setup.push(`  pinMode(${name}${suffix}, ${mode});`);
      return `${name}${suffix}`;
    };
    switch (part.type) {
      case "led": { const c = add("_PIN", conn.anode, "OUTPUT"); if (c) loop.push(`  digitalWrite(${c}, HIGH);   // or analogWrite(${c}, 0..255) on a ~ pin`); break; }
      case "button": { const c = add("_PIN", conn.a || conn.b, "INPUT_PULLUP"); if (c) loop.push(`  bool ${name.toLowerCase()}Pressed = digitalRead(${c}) == LOW;`); break; }
      case "potentiometer": case "light-sensor": case "temp-sensor": {
        const c = add("_PIN", conn.wiper ?? conn.ao ?? conn.out, "");
        if (c) report.push(`  Serial.print("${name.toLowerCase()}:"); Serial.println(analogRead(${c}));`);
        break;
      }
      case "pir": { const c = add("_PIN", conn.out, "INPUT"); if (c) loop.push(`  bool motion = digitalRead(${c}) == HIGH;`); break; }
      case "buzzer": { const c = add("_PIN", conn.plus, ""); if (c) loop.push(`  tone(${c}, 440, 100);`); break; }
      case "ultrasonic": { add("_TRIG", conn.trig, "OUTPUT"); add("_ECHO", conn.echo, "INPUT"); break; }
      case "servo": { add("_PIN", conn.signal, ""); break; }
      case "l298n": { for (const pin of ["in1", "in2", "in3", "in4", "ena", "enb"] as const) add(`_${pin.toUpperCase()}`, conn[pin], "OUTPUT"); break; }
      case "motor-driver": { add("_IN1", conn.in1, "OUTPUT"); add("_IN2", conn.in2, "OUTPUT"); add("_EN", conn.en, "OUTPUT"); break; }
      case "tilt-switch": { const c = add("_PIN", conn.a || conn.b, "INPUT_PULLUP"); if (c) loop.push(`  bool upright = digitalRead(${c}) == LOW;`); break; }
      case "ir-obstacle": case "flame-sensor": case "hall-sensor": { const c = add("_PIN", conn.out ?? conn.do ?? conn.s, "INPUT"); if (c) loop.push(`  bool ${name.toLowerCase()}Active = digitalRead(${c}) == LOW;   // this module pulls LOW when triggered`); break; }
      case "line-sensor": case "sound-sensor": { const c = add("_PIN", conn.do, "INPUT"); if (c) loop.push(`  bool ${name.toLowerCase()}Active = digitalRead(${c}) == HIGH;`); break; }
      case "soil-moisture": case "gas-sensor": { const c = add("_PIN", conn.aout ?? conn.ao, ""); if (c) report.push(`  Serial.print("${name.toLowerCase()}:"); Serial.println(analogRead(${c}));`); break; }
      case "joystick": { const x = add("_X", conn.vrx, ""), y = add("_Y", conn.vry, ""), s = add("_SW", conn.sw, "INPUT_PULLUP"); if (x && y) report.push(`  Serial.print("x:"); Serial.print(analogRead(${x})); Serial.print(" y:"); Serial.println(analogRead(${y}));`); if (s) loop.push(`  bool stickPressed = digitalRead(${s}) == LOW;`); break; }
      case "active-buzzer": case "vibration-motor": { const c = add("_PIN", conn.plus ?? conn.in, "OUTPUT"); if (c) loop.push(`  digitalWrite(${c}, HIGH);`); break; }
      case "traffic-light": { add("_RED", conn.r, "OUTPUT"); add("_YELLOW", conn.y, "OUTPUT"); add("_GREEN", conn.g, "OUTPUT"); break; }
      case "relay": { const c = add("_PIN", conn.in, "OUTPUT"); if (c) loop.push(`  digitalWrite(${c}, LOW);   // most relay modules switch ON with LOW`); break; }
      case "ldr": { const c = add("_PIN", `${conn.a ?? ""} ${conn.b ?? ""}`.match(/\bA\d\b/)?.[0], ""); if (c) report.push(`  Serial.print("light:"); Serial.println(analogRead(${c}));   // higher = brighter`); break; }
      case "mosfet": { const c = add("_GATE", conn.g, "OUTPUT"); if (c) loop.push(`  analogWrite(${c}, 180);   // motor speed: 0 (stop) to 255 (full)`); break; }
      case "keypad": {
        const rows = [1, 2, 3, 4].map((i) => digitalPin(conn[`r${i}`])), cols = [1, 2, 3, 4].map((i) => digitalPin(conn[`c${i}`]));
        if (rows.some((pin) => !pin) || cols.some((pin) => !pin) || n > 1) break;
        includes.add("#include <Keypad.h>");
        globals.push(
          "const byte ROWS = 4, COLS = 4;",
          `char keys[ROWS][COLS] = {\n  {'1', '2', '3', 'A'},\n  {'4', '5', '6', 'B'},\n  {'7', '8', '9', 'C'},\n  {'*', '0', '#', 'D'},\n};`,
          `byte rowPins[ROWS] = {${rows.join(", ")}};   // R1–R4`,
          `byte colPins[COLS] = {${cols.join(", ")}};   // C1–C4`,
          "Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);",
        );
        loop.push("  char key = keypad.getKey();", "  if (key) { Serial.print(\"Key: \"); Serial.println(key); }");
        fastLoop = true;
        break;
      }
      case "rotary-encoder": {
        const clk = add("_CLK", conn.clk, "INPUT"), dt = add("_DT", conn.dt, "INPUT"), sw = add("_SW", conn.sw, "INPUT_PULLUP");
        if (clk && dt) {
          globals.push(`int position${suffix} = 0;`, `int lastClk${suffix} = HIGH;`);
          loop.push(
            `  int clk${suffix} = digitalRead(${clk});`,
            `  if (clk${suffix} != lastClk${suffix} && clk${suffix} == LOW) {   // one click of the knob`,
            `    if (digitalRead(${dt}) != clk${suffix}) position${suffix}++;   // CLK changed first: clockwise`,
            `    else position${suffix}--;`,
            `    Serial.print("position:"); Serial.println(position${suffix});`,
            "  }",
            `  lastClk${suffix} = clk${suffix};`,
          );
          fastLoop = true;
        }
        if (sw) loop.push(`  bool knobPressed${suffix} = digitalRead(${sw}) == LOW;`);
        break;
      }
      case "dht22": {
        const c = add("_PIN", conn.data, "");
        if (!c) break;
        includes.add("#include <DHT.h>");
        globals.push(`DHT dht${suffix}(${c}, ${part.props.model === "DHT11" ? "DHT11" : "DHT22"});`);
        setup.push(`  dht${suffix}.begin();`);
        loop.push(
          `  static unsigned long lastRead${suffix} = 0;`,
          `  if (millis() - lastRead${suffix} >= 2000) {   // the sensor needs 2 s between readings`,
          `    lastRead${suffix} = millis();`,
          `    float celsius = dht${suffix}.readTemperature();`,
          `    float humidity = dht${suffix}.readHumidity();`,
          "    if (isnan(celsius)) Serial.println(\"DHT read failed: check the wiring\");",
          "    else { Serial.print(\"temp:\"); Serial.print(celsius); Serial.print(\" humidity:\"); Serial.println(humidity); }",
          "  }",
        );
        break;
      }
      case "oled": {
        if (n > 1 || !conn.sda?.includes("A4") || !conn.scl?.includes("A5")) break;
        ["#include <Wire.h>", "#include <Adafruit_GFX.h>", "#include <Adafruit_SSD1306.h>"].forEach((line) => includes.add(line));
        globals.push("Adafruit_SSD1306 display(128, 64, &Wire, -1);");
        setup.push(
          "  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {",
          "    Serial.println(\"OLED not found: check SDA to A4, SCL to A5 and power\");",
          "    while (true) {}",
          "  }",
          "  display.clearDisplay();",
          "  display.setTextColor(SSD1306_WHITE);",
          "  display.setTextSize(2);",
          "  display.setCursor(0, 0);",
          "  display.println(\"Hello!\");",
          "  display.display();",
        );
        loop.push(
          "  display.fillRect(0, 40, 128, 16, SSD1306_BLACK);   // clear the bottom line",
          "  display.setTextSize(1);",
          "  display.setCursor(0, 44);",
          "  display.print(\"Running for \"); display.print(millis() / 1000); display.print(\" s\");",
          "  display.display();",
        );
        break;
      }
      case "lcd1602": {
        if (n > 1) break;
        includes.add("#include <LiquidCrystal_I2C.h>");
        globals.push("LiquidCrystal_I2C lcd(0x27, 16, 2);   // address, columns, rows");
        setup.push("  lcd.init();", "  lcd.backlight();", "  lcd.setCursor(0, 0);", "  lcd.print(\"Hello, maker!\");");
        loop.push("  lcd.setCursor(0, 1);   // column 0, second line", "  lcd.print(\"Up \"); lcd.print(millis() / 1000); lcd.print(\" s   \");");
        break;
      }
      case "neopixel": {
        const c = add("_PIN", conn.din, "");
        if (!c) break;
        includes.add("#include <Adafruit_NeoPixel.h>");
        globals.push(`Adafruit_NeoPixel ring${suffix}(${Number(part.props.count ?? 12)}, ${c}, NEO_GRB + NEO_KHZ800);`);
        setup.push(`  ring${suffix}.begin();`, `  ring${suffix}.setBrightness(80);`);
        loop.push(
          `  static uint16_t hue${suffix} = 0;   // a rainbow that turns`,
          `  for (int i = 0; i < ring${suffix}.numPixels(); i++) ring${suffix}.setPixelColor(i, ring${suffix}.ColorHSV(hue${suffix} + i * 65536L / ring${suffix}.numPixels()));`,
          `  ring${suffix}.show();`,
          `  hue${suffix} += 2048;`,
        );
        break;
      }
      case "stepper": {
        const pins = [1, 2, 3, 4].map((i) => add(`_IN${i}`, conn[`in${i}`], ""));
        if (pins.some((pin) => !pin)) break;
        includes.add("#include <Stepper.h>");
        globals.push("// 2048 steps per turn. The 28BYJ-48 needs the pins in the order IN1, IN3, IN2, IN4.", `Stepper stepper${suffix}(2048, ${pins[0]}, ${pins[2]}, ${pins[1]}, ${pins[3]});`);
        setup.push(`  stepper${suffix}.setSpeed(12);   // rpm`);
        loop.push(`  stepper${suffix}.step(512);   // a quarter turn; use a negative number to go back`);
        break;
      }
      case "four-digit": {
        const segments = ["a", "b", "c", "d", "e", "f", "g"].map((s) => digitalPin(conn[s])), digits = ["d1", "d2", "d3", "d4"].map((d) => digitalPin(conn[d]));
        if (segments.some((pin) => !pin) || digits.some((pin) => !pin) || n > 1) break;
        globals.push(
          `const int SEGMENT_PINS[7] = {${segments.join(", ")}};   // a, b, c, d, e, f, g`,
          `const int DIGIT_PINS[4] = {${digits.join(", ")}};   // D1 (left) to D4`,
          "const byte NUMERALS[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};   // bit 0 = a ... bit 6 = g",
          "",
          "// Light one digit at a time, fast enough that all four look lit: multiplexing.",
          "void showNumber(int number) {",
          "  for (int digit = 3; digit >= 0; digit--) {",
          "    byte bits = NUMERALS[number % 10];",
          "    number /= 10;",
          "    for (int s = 0; s < 7; s++) digitalWrite(SEGMENT_PINS[s], bitRead(bits, s));",
          "    digitalWrite(DIGIT_PINS[digit], LOW);    // this digit on",
          "    delay(4);",
          "    digitalWrite(DIGIT_PINS[digit], HIGH);   // and off again",
          "  }",
          "}",
        );
        setup.push("  for (int s = 0; s < 7; s++) pinMode(SEGMENT_PINS[s], OUTPUT);", "  for (int d = 0; d < 4; d++) { pinMode(DIGIT_PINS[d], OUTPUT); digitalWrite(DIGIT_PINS[d], HIGH); }");
        loop.push("  showNumber(millis() / 1000 % 10000);   // seconds since reset");
        fastLoop = true;
        break;
      }
      default: break;
    }
  }
  // F("…") keeps fixed text in flash instead of the Uno's 2 KB of RAM.
  return `// Starter sketch generated from your wiring. Edit it to make your project do something.
${[...includes].join("\n")}${includes.size ? "\n\n" : ""}${consts.join("\n")}
${globals.length ? `\n${globals.join("\n")}\n` : ""}
void setup() {
  Serial.begin(9600);
${setup.join("\n")}
}

void loop() {
${loop.join("\n")}
  delay(200);
}
`;
}

function contentBounds(parts: PlacedPart[]) {
  let minX = UNO.x - 20, minY = UNO.y - 20, maxX = UNO.x + UNO.width + 20, maxY = UNO.y + UNO.height + 20;
  for (const p of parts) { const b = partBox(p); minX = Math.min(minX, b.x - 20); minY = Math.min(minY, b.y - 20); maxX = Math.max(maxX, b.x + b.width + 20); maxY = Math.max(maxY, b.y + b.height + 30); }
  return { minX, minY, maxX, maxY };
}

/** If any leg is close to a breadboard hole, shift the part so that leg sits exactly in it. */
function snapIntoBreadboard(part: PlacedPart, parts: PlacedPart[]): Pt | null {
  if (part.type === "breadboard") return null;
  const boards = parts.filter((p) => p.type === "breadboard");
  if (!boards.length) return null;
  const holes = boards.flatMap((b) => PART_BY_TYPE.breadboard.pins.map((h) => pinPosition(`${b.id}:${h.id}`, parts)!));
  let best: { dx: number; dy: number; d: number } | null = null;
  for (const pin of PART_BY_TYPE[part.type].pins) {
    const pos = pinPosition(`${part.id}:${pin.id}`, [part])!;
    for (const h of holes) {
      const d = Math.hypot(h.x - pos.x, h.y - pos.y);
      if (d <= HOLE_SNAP && (!best || d < best.d)) best = { dx: h.x - pos.x, dy: h.y - pos.y, d };
    }
  }
  return best ? { x: part.x + best.dx, y: part.y + best.dy } : null;
}

export function MakerStudio({ build }: { build?: string } = {}) {
  // A project's virtual build gets its own bench (and storage), separate from free building.
  const vb = build ? VIRTUAL_BUILDS[build] ?? null : null;
  const vbDef = vb ? ALL_BY_ID[vb.defId] ?? null : null;
  // ---------- Document, history and saving ----------
  const [raw, setRaw] = useStoredValue(vb ? `stembuild-build-bench-${vb.slug}` : STORAGE_KEY);
  const doc = useMemo(() => parseDoc(raw) ?? (vbDef ? { ...EMPTY_DOC, name: vbDef.title } : STUDIO_EXAMPLES[0].doc), [raw, vbDef]);
  const docRef = useRef(doc);
  useEffect(() => { docRef.current = doc; }, [doc]);
  const [past, setPast] = useState<StudioDoc[]>([]);
  const [future, setFuture] = useState<StudioDoc[]>([]);
  const [dirty, setDirty] = useState(0);
  const [prefsRaw, setPrefsRaw] = useStoredValue(PREFS_KEY);
  const prefs: Prefs = useMemo(() => { try { return { ...DEFAULT_PREFS, ...(prefsRaw ? JSON.parse(prefsRaw) : {}) }; } catch { return DEFAULT_PREFS; } }, [prefsRaw]);
  const setPrefs = (patch: Partial<Prefs>) => setPrefsRaw(JSON.stringify({ ...prefs, ...patch }));
  const [recentRaw, setRecentRaw] = useStoredValue(RECENT_KEY);
  const recent = useMemo(() => { try { const v = JSON.parse(recentRaw ?? "[]"); return Array.isArray(v) ? (v.filter((t) => typeof t === "string" && t in PART_BY_TYPE) as PartType[]).slice(0, 6) : []; } catch { return []; } }, [recentRaw]);

  /** Write the document (browser autosave) without an undo step: live sensor sliders, test bench. */
  const save = (next: StudioDoc) => { docRef.current = next; setRaw(JSON.stringify(next)); setDirty((n) => n + 1); };
  /** A user edit: one undo step. */
  const commit = (next: StudioDoc) => {
    const prev = docRef.current;
    if (next === prev) return;
    setPast((p) => [...p, prev].slice(-HISTORY_LIMIT));
    setFuture([]);
    save(next);
    noteExperimentEdit(next);
  };
  const undoEdit = () => { if (!past.length) return; const prev = past[past.length - 1]; setPast(past.slice(0, -1)); setFuture([docRef.current, ...future]); save(prev); };
  const redoEdit = () => { if (!future.length) return; const next = future[0]; setFuture(future.slice(1)); setPast([...past, docRef.current].slice(-HISTORY_LIMIT)); save(next); };

  const [account, setAccount] = useState<{ checked: boolean; signedIn: boolean; projects: ProjectSummary[] }>({ checked: false, signedIn: false, projects: [] });
  const [project, setProject] = useState<{ id: string | null; revision?: number }>({ id: null });
  const projectRef = useRef(project);
  const [saveState, setSaveState] = useState<SaveState>({ mode: "local", message: "Saved in this browser" });
  const [autosave, setAutosave] = useState(true);

  // ---------- View, selection and interaction ----------
  const svgRef = useRef<SVGSVGElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1180, h: 780 });
  const [view, setView] = useState<View | null>(null);
  const [selection, setSelection] = useState<Selection>(EMPTY_SELECTION);
  const router = useRouter();
  const [pending, setPending] = useState<{ from: string; points: Pt[] } | null>(null);
  const [cursor, setCursor] = useState<Pt | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<RightTab>(vb ? "experiment" : "inspector");
  const pointers = useRef(new Map<number, Pt>());
  const pinch = useRef<{ dist: number; view: View; mid: Pt } | null>(null);
  const spaceDown = useRef(false);

  // ---------- Simulation state (unchanged behaviour) ----------
  const [runState, setRunState] = useState<RunState>("idle");
  const [runMessage, setRunMessage] = useState("Press Run to compile your code and start the simulation.");
  const [pressed, setPressed] = useState<Set<string>>(new Set());
  const [live, setLive] = useState<{ views: Record<string, PartView>; warnings: Warning[]; snapshot: StudioSnapshot | null }>({ views: {}, warnings: [], snapshot: null });
  const [serial, setSerial] = useState("");
  const [soundOn, setSoundOn] = useState(false);
  const [results, setResults] = useState<Record<string, Check[] | "running">>({});
  const [activeChallenge, setActiveChallenge] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState<Record<string, string>>({});
  const [analyzer, setAnalyzer] = useState<AnalyzerSnapshot>({ now: 0, pins: [] });
  const [showAnalyzer, setShowAnalyzer] = useState(false);
  // Multimeter: while it is on, clicking a pin or hole places a probe instead of starting a wire.
  const [meterOn, setMeterOn] = useState(false);
  const [probes, setProbes] = useState<{ red: string | null; black: string | null }>({ red: null, black: "uno:GND_T" });
  const [placing, setPlacing] = useState<"red" | "black">("red");
  const [serialView, setSerialView] = useState<"text" | "plot">("text");
  const [plot, setPlot] = useState<SerialPoint[]>([]);
  // Reference experiment (LED on D8): evidence comes from the real circuit and the running simulation.
  const [expMode, setExpMode] = useState<ExpMode>("guided");
  const [expLevel, setExpLevel] = useState<Level>("beginner");
  const [expEvidence, setExpEvidence] = useState<Evidence>(EMPTY_EVIDENCE);
  const expRef = useRef({ ledId: null as string | null, ok: false, lit: false, total: 0, faultAt: 0 });
  // Framework projects (HC-SR04, DHT11 + LCD, servo, relay, water tank).
  const [expId, setExpId] = useState(vb?.defId ?? "led-d8");
  const [obs, setObs] = useState<Obs>(EMPTY_OBS);
  const expIdRef = useRef(vb?.defId ?? "led-d8");
  useEffect(() => { expIdRef.current = expId; }, [expId]);
  const obsRef = useRef({ obs: EMPTY_OBS, flushedAt: 0, ok: false, faultAt: 0 });
  const historyRef = useRef(new Map<number, PinHistory>());
  const analyzerOpenRef = useRef(false);
  useEffect(() => { analyzerOpenRef.current = showAnalyzer; }, [showAnalyzer]);
  const plotRef = useRef<SerialPoint[]>([]);
  const lineBufferRef = useRef("");
  const simRef = useRef<UnoStudioSimulation | null>(null);
  const snapRef = useRef<StudioSnapshot | null>(null);
  const pressedRef = useRef(new Set<string>());
  const lockedPins = useRef(new Set<number>());
  const burntRef = useRef(new Set<string>());
  const anglesRef = useRef<Record<string, number>>({});
  const viewsRef = useRef<Record<string, PartView>>({});
  const serialRef = useRef("");
  const waitersRef = useRef<{ cycles: number; resolve: () => void }[]>([]);
  const lastPaint = useRef(0);
  // Parts that follow pin edges or device memory: stepper positions, multiplexed digits, screens.
  const devicesRef = useRef({
    steppers: new Map<string, { pins: string; tracker: StepperTracker }>(),
    screens: new Map<string, { device: Ssd1306 | I2cLcd; version: number; view: PartView }>(),
    // The last MUX_WINDOW of pin edges, with the levels at its start, for multiplexed displays.
    mux: { edges: [] as Edge[], startLevels: Array<boolean>(14).fill(false), start: 0 },
  });
  const encoderBusy = useRef(new Map<string, number>());
  const audioRef = useRef<{ ctx: AudioContext; osc: OscillatorNode; gain: GainNode } | null>(null);
  const soundRef = useRef(false);
  useEffect(() => { soundRef.current = soundOn; }, [soundOn]);

  const running = runState === "running";
  const diagnostics = useMemo(() => (runState === "error" ? parseCompilerErrors(runMessage, doc.code) : []), [runState, runMessage, doc.code]);
  const wiredPins = useMemo(() => [...new Set(doc.wires.flatMap((w) => [w.a, w.b]).map((e) => e.match(/^uno:D(\d+)$/)?.[1]).filter(Boolean).map(Number))], [doc.wires]);
  const idle = useMemo(() => simulate(doc, buildNets(doc, pressed), IDLE_BOARD), [doc, pressed]);
  // The DC solve behind the Inspector's readings: the live board while the sketch runs, else the idle board.
  // eslint-disable-next-line react-hooks/refs -- burnt parts only change with a new frame, which re-renders.
  const solved = useMemo(() => solveBreadboard(doc, buildNets(doc, pressed), running && live.snapshot ? live.snapshot : IDLE_BOARD, burntRef.current), [doc, pressed, running, live.snapshot]);
  const meterReading = useMemo(() => meter(doc, solved, probes.red, probes.black), [doc, solved, probes]);
  const views = running ? live.views : idle.views;
  // Problems the solved circuit shows (real computed currents). For parts the solve covers they replace the
  // per-part rule's estimate of LED current, so one LED never shows two different numbers.
  const solveWarns = useMemo(() => solveWarnings(doc, solved), [doc, solved]);
  const overload = useMemo(() => { const m = new Map<string, "error" | "warning">(); for (const w of solveWarns) if (w.partId && w.level !== "info" && m.get(w.partId) !== "error") m.set(w.partId, w.level); return m; }, [solveWarns]);
  const benchWarnings = [...solveWarns, ...(running ? live.warnings : idle.warnings.filter((w) => w.level !== "info" || doc.wires.length > 0))
    .filter((w) => !(w.partId && solved.parts[w.partId] && w.message.includes("above the 20 mA safe limit")))];
  const issues = useMemo(() => checkConnections(doc), [doc]);
  const nets = useMemo(() => buildNets(doc), [doc]);

  // ---------- Parts as drawn (with an in-progress drag applied) ----------
  const dragOffset = drag?.kind === "parts" && drag.moved ? drag : null;
  const partsForDraw = useMemo(() => {
    if (!dragOffset || !cursor) return doc.parts;
    const dx = cursor.x - dragOffset.start.x, dy = cursor.y - dragOffset.start.y;
    return doc.parts.map((p) => {
      const o = dragOffset.origin[p.id];
      if (!o) return p;
      return { ...p, x: prefs.grid ? snapTo(o.x + dx, GRID) : Math.round(o.x + dx), y: prefs.grid ? snapTo(o.y + dy, GRID) : Math.round(o.y + dy) };
    });
  }, [doc.parts, dragOffset, cursor, prefs.grid]);
  const pins = useMemo(() => allPins(partsForDraw), [partsForDraw]);
  const expAnalysis = useMemo(() => analyseLedD8(doc), [doc]);
  const expSteps = useMemo(() => guidedSteps(doc, expAnalysis, expEvidence), [doc, expAnalysis, expEvidence]);
  useEffect(() => { expRef.current.ledId = expAnalysis.ledId; expRef.current.ok = expAnalysis.ok; }, [expAnalysis]);
  const projectDef = ALL_BY_ID[expId] ?? null;
  const projectResolved = useMemo(() => (projectDef ? resolve(doc, projectDef) : null), [doc, projectDef]);
  const projectSteps = useMemo(() => (projectDef && projectResolved ? evaluateSteps(genericSteps(projectDef), { doc, resolved: projectResolved, obs }) : []), [projectDef, projectResolved, doc, obs]);
  const caseState = useMemo(() => (projectDef?.caseList && projectResolved ? projectDef.caseList.map((name, i) => ({ name, seen: Boolean(projectDef.caseSeen?.({ doc, resolved: projectResolved, obs })[i]) })) : []), [projectDef, projectResolved, doc, obs]);
  useEffect(() => {
    if (!vb || !projectDef || projectDef.id !== vb.defId) return;
    const done = projectSteps.filter((st) => st.done).length;
    const key = buildProgressKey(vb.slug);
    let prev: { working?: boolean; done?: number; total?: number } = {};
    try { prev = JSON.parse(readStoredValue(key) ?? "{}"); } catch { /* corrupt: start again */ }
    const working = Boolean(prev.working) || obs.workingSeen;
    if (prev.done === done && prev.total === projectSteps.length && Boolean(prev.working) === working) return;
    writeStoredValue(key, JSON.stringify({ done, total: projectSteps.length, working }));
  }, [vb, projectDef, projectSteps, obs.workingSeen]);
  // Class progress (signed-in students): "started" on the first verified step, "done" when seen working.
  const reportedRef = useRef<{ started: boolean; working: boolean }>({ started: false, working: false });
  useEffect(() => {
    if (!vb || !account.signedIn || !projectDef || projectDef.id !== vb.defId) return;
    const r = reportedRef.current;
    if (obs.workingSeen && !r.working) { r.working = true; r.started = true; void recordActivity("VIRTUAL_BUILD", vb.slug, true).catch(() => { r.working = false; }); }
    else if (projectSteps.some((st) => st.done) && !r.started) { r.started = true; void recordActivity("VIRTUAL_BUILD", vb.slug, false).catch(() => { r.started = false; }); }
  }, [vb, account.signedIn, projectDef, projectSteps, obs.workingSeen]);
  useEffect(() => { obsRef.current.ok = Boolean(projectResolved?.ok); }, [projectResolved]);
  const expCurrent = projectDef ? projectSteps.find((st) => !st.done) : expSteps.find((st) => !st.done);
  const benchHighlight = useMemo<string[]>(() => (tab === "experiment" && expMode === "guided" ? expCurrent?.highlight ?? [] : []), [tab, expMode, expCurrent]);
  const legs = useMemo(() => insertedLegs(partsForDraw), [partsForDraw]);
  const insertedHoles = useMemo(() => new Set(legs.map(([, hole]) => hole)), [legs]);

  const v: View = view ?? { x: 0, y: 0, w: 1180, h: 1180 * (size.h / Math.max(1, size.w)) };
  const scale = v.w / Math.max(1, size.w);   // canvas units per screen pixel
  const zoomPct = Math.round(100 / scale);
  const selectedPart = selection.parts.length === 1 ? doc.parts.find((p) => p.id === selection.parts[0]) ?? null : null;
  const selectedWire = selection.wire ? doc.wires.find((w) => w.id === selection.wire) ?? null : null;
  const highlightNet = selectedWire ? nets.of(selectedWire.a) : hover ? nets.of(hover) : null;
  const snapTarget = pending && cursor ? nearestPin(pins, cursor, SNAP_PX * scale, new Set([pending.from])) : null;
  const endpointTarget = (drag?.kind === "endpoint") ? nearestPin(pins, drag.at, SNAP_PX * scale) : null;

  // ---------- Layout: measure the canvas, fit content once ----------
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.max(1, entry.contentRect.width), h = Math.max(1, entry.contentRect.height);
      setSize({ w, h });
      setView((prev) => (prev ? { ...prev, h: prev.w * (h / w) } : fitView(contentBounds(docRef.current.parts), w / h)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Wheel zoom must be a non-passive listener so the page does not scroll while zooming.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const m = el.getScreenCTM();
      if (!m) return;
      const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
      setView((prev) => prev && zoomAt(prev, Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), p.x, p.y));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.code === "Space" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) spaceDown.current = true; };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") spaceDown.current = false; };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);

  // ---------- Account projects: open ?project=… and autosave ----------
  useEffect(() => {
    let cancelled = false;
    void listStudioProjects().then(async (res) => {
      if (cancelled) return;
      setAccount({ checked: true, ...res });
      const id = new URLSearchParams(window.location.search).get("project");
      if (!res.signedIn) { setSaveState({ mode: "local", message: "Saved in this browser · sign in to save to your account" }); return; }
      if (!id) { setSaveState({ mode: "local", message: "Saved in this browser · edits will also save to your account" }); return; }
      setSaveState({ mode: "saving", message: "Opening project…" });
      const loaded = await loadStudioProject(id);
      if (cancelled) return;
      if (!loaded.ok) { setSaveState({ mode: "error", message: "That project could not be opened (it may belong to someone else or have been deleted)." }); return; }
      projectRef.current = { id: loaded.id, revision: loaded.revision };
      setProject(projectRef.current);
      docRef.current = loaded.doc; setRaw(JSON.stringify(loaded.doc));
      setPast([]); setFuture([]);
      setView(fitView(contentBounds(loaded.doc.parts), size.w / size.h));
      setSaveState({ mode: "saved", message: `Saved to your account` });
    }).catch(() => { if (!cancelled) setAccount({ checked: true, signedIn: false, projects: [] }); });
    return () => { cancelled = true; };
    // Runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveToServerRef = useRef<(asCopy?: boolean) => Promise<void>>(async () => undefined);
  useEffect(() => {
    saveToServerRef.current = async (asCopy = false) => {
      const current = docRef.current;
      const meta = asCopy ? { id: null } : projectRef.current;
      setSaveState({ mode: "saving", message: "Saving…" });
      try {
        const res = await saveStudioProject(meta.id, current.name ?? "Untitled circuit", current, meta.id ? meta.revision : undefined);
        if (!res.ok) { setSaveState({ mode: res.reason === "conflict" ? "conflict" : "error", message: res.message }); return; }
        projectRef.current = { id: res.id, revision: res.revision };
        setProject(projectRef.current);
        const url = new URL(window.location.href);
        url.searchParams.set("project", res.id);
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
        setSaveState({ mode: "saved", message: `Saved to your account · ${new Date(res.savedAt).toLocaleTimeString()}` });
        setExpEvidence((ev) => (ev.saved ? ev : { ...ev, saved: true })); obsRef.current.obs = { ...obsRef.current.obs, saved: true }; setObs(obsRef.current.obs);
        void listStudioProjects().then((r) => setAccount({ checked: true, ...r }));
      } catch {
        setSaveState({ mode: "error", message: "Could not reach the server. Your work is still saved in this browser; it will retry on the next change." });
      }
    };
  });
  useEffect(() => {
    if (!dirty || !account.signedIn || !autosave) return;
    const timer = window.setTimeout(() => void saveToServerRef.current(), 1500);
    return () => window.clearTimeout(timer);
  }, [dirty, account.signedIn, autosave]);

  // ---------- Simulation (behaviour unchanged) ----------

  function updateSound(frameViews: Record<string, PartView>) {
    const frequency = Math.max(0, ...Object.values(frameViews).map((fv) => fv.frequency ?? 0));
    if (!soundRef.current || frequency <= 0) { audioRef.current?.gain.gain.setTargetAtTime(0, audioRef.current.ctx.currentTime, 0.01); return; }
    if (!audioRef.current) {
      const ctx = new AudioContext(); const osc = ctx.createOscillator(); const gain = ctx.createGain();
      osc.type = "square"; gain.gain.value = 0; osc.connect(gain).connect(ctx.destination); osc.start();
      audioRef.current = { ctx, osc, gain };
    }
    audioRef.current.osc.frequency.setTargetAtTime(frequency, audioRef.current.ctx.currentTime, 0.005);
    audioRef.current.gain.gain.setTargetAtTime(0.04, audioRef.current.ctx.currentTime, 0.01);
  }

  function onFrame(snapshot: StudioSnapshot) {
    const sim = simRef.current;
    if (!sim) return;
    snapRef.current = snapshot;
    const current = docRef.current;
    const result = simulate(current, buildNets(current, pressedRef.current), snapshot, { angles: anglesRef.current, burnt: burntRef.current });
    applyInputs(sim, result);
    const edges = sim.drainEdges();
    updateDevices(sim, result, edges, snapshot.cycles);
    burntRef.current = new Set(result.burnt);
    for (const [id, pv] of Object.entries(result.views)) if (pv.angle !== undefined) anglesRef.current[id] = pv.angle;
    viewsRef.current = result.views;
    appendEdges(historyRef.current, edges, snapshot.cycles, ANALYZER_KEEP_CYCLES, sim.levels());
    waitersRef.current = waitersRef.current.filter((w) => { if (snapshot.cycles >= w.cycles) { w.resolve(); return false; } return true; });
    updateSound(result.views);
    observeExperiment(result.views, snapshot.cycles);
    if (snapshot.cycles - lastPaint.current > 60 * 16_000 || snapshot.cycles < lastPaint.current) { lastPaint.current = snapshot.cycles; setLive({ views: result.views, warnings: result.warnings, snapshot }); if (analyzerOpenRef.current) setAnalyzer(analyzerSnapshot(historyRef.current, snapshot.cycles)); }
  }

  /** Records LED on/off transitions of the experiment's LED from the simulation, in emulated ms. */
  function observeExperiment(frameViews: Record<string, PartView>, cycles: number) {
    const def = ALL_BY_ID[expIdRef.current];
    if (def) {
      const t = cycles / 16_000, box = obsRef.current;
      box.obs = observeFrame(box.obs, t, docRef.current, frameViews, serialRef.current, pressedRef.current);
      if (t - box.flushedAt >= 250 || t < box.flushedAt) {
        box.flushedAt = t;
        const ctx = { doc: docRef.current, resolved: resolve(docRef.current, def), obs: box.obs };
        const working = ctx.resolved.ok && def.working(ctx);
        if (working && !box.obs.workingSeen) box.obs = { ...box.obs, workingSeen: true };
        if (working && box.obs.faultAfterWorking && !box.obs.fixedAndWorking) box.obs = { ...box.obs, fixedAndWorking: true };
        const snapshot = box.obs;
        setObs(snapshot);
      }
      return;
    }
    const ex = expRef.current;
    if (!ex.ledId) return;
    const v = frameViews[ex.ledId];
    const lit = !v?.burnt && (v?.brightness ?? 0) > 0.4;
    if (lit === ex.lit) return;
    ex.lit = lit;
    ex.total += 1;
    const t = cycles / 16_000, ok = ex.ok, sinceFault = ex.total - ex.faultAt;
    setExpEvidence((ev) => {
      const toggles = [...ev.toggles.slice(-24), t];
      const firstPeriodMs = ev.firstPeriodMs ?? (ok ? periodMs(toggles) : null);
      const fixedAndBlinking = ev.fixedAndBlinking || (ev.faultAfterBlink !== null && ok && sinceFault >= 4);
      const p = periodMs(toggles);
      const fasterSeen = ev.fasterSeen || (ok && firstPeriodMs !== null && p !== null && p < firstPeriodMs * 0.75);
      return { ...ev, toggles, firstPeriodMs, fixedAndBlinking, fasterSeen };
    });
  }
  function noteExperimentEdit(next: StudioDoc) {
    const def = ALL_BY_ID[expIdRef.current];
    if (def) {
      const box = obsRef.current;
      if (box.obs.workingSeen && !box.obs.faultAfterWorking && !resolve(next, def).ok) { box.obs = { ...box.obs, faultAfterWorking: resolve(next, def).faults[0]?.id ?? "wiring" }; setObs(box.obs); }
      return;
    }
    const a = analyseLedD8(next);
    if (a.ok) return;
    const fault = a.faults[0]?.id ?? "open-circuit";
    expRef.current.faultAt = expRef.current.total;
    setExpEvidence((ev) => (ev.firstPeriodMs !== null && ev.faultAfterBlink === null ? { ...ev, faultAfterBlink: fault } : ev));
  }

  /** What the circuit feeds the board: input levels, voltages, sensors and I2C devices. */
  function applyInputs(sim: UnoStudioSimulation, result: SimResult) {
    for (const [pin, level] of Object.entries(result.digitalInputs)) if (!lockedPins.current.has(Number(pin))) sim.setDigital(Number(pin), level);
    result.analogVolts.forEach((volts, channel) => sim.setAnalog(channel, volts));
    sim.setUltrasonic(result.ultrasonic);
    sim.setLinks(result.keypad.managed, result.keypad.links);
    sim.setDht(result.dht);
    sim.setI2cDevices(result.i2c);
  }

  /** Views that come from pin edges and device memory rather than from per-frame levels. */
  function updateDevices(sim: UnoStudioSimulation, result: SimResult, edges: Edge[], cycles: number) {
    const state = devicesRef.current;
    for (const link of result.steppers) {
      let entry = state.steppers.get(link.partId);
      if (!entry || entry.pins !== link.pins.join()) {
        entry = { pins: link.pins.join(), tracker: new StepperTracker(link.pins) };
        entry.tracker.halfSteps = Math.round(((anglesRef.current[link.partId] ?? 0) / 360) * 4096);
        state.steppers.set(link.partId, entry);
      }
      entry.tracker.feed(edges);
      result.views[link.partId] = { ...result.views[link.partId], angle: Math.round(entry.tracker.degrees()) };
    }
    // A multiplexed display is judged over the last 40 ms, as the eye blends the flicker; one frame
    // of emulation can be shorter than a full scan of the digits.
    const mux = state.mux;
    if (result.multiplex.length) {
      mux.edges = mux.edges.concat(edges);
      const cutoff = cycles - MUX_WINDOW;
      let dropped = 0;
      while (dropped < mux.edges.length && mux.edges[dropped].cycle <= cutoff) { mux.startLevels[mux.edges[dropped].pin] = mux.edges[dropped].high; dropped++; }
      mux.edges = mux.edges.slice(dropped);
      mux.start = Math.max(mux.start, cutoff);
      for (const link of result.multiplex) result.views[link.partId] = { ...result.views[link.partId], digits: multiplexedDigits(mux.edges, mux.startLevels, mux.start, cycles, link.segmentPins, link.digitPins) };
    } else state.mux = { edges: [], startLevels: sim.levels(), start: cycles };
    for (const link of result.neopixels) result.views[link.partId] = { ...result.views[link.partId], pixels: neopixelColours(sim.neopixels(link.pin) ?? [], link.count) };
    for (const link of result.i2c) {
      const device = sim.i2cDevice(link.address);
      if (!device) continue;
      let cached = state.screens.get(link.partId);
      if (!cached || cached.device !== device || cached.version !== device.version) {
        const view: PartView = device instanceof Ssd1306 ? { screen: device.on ? device.path() : "", backlight: device.on } : { lines: device.displayOn ? device.lines() : ["", ""], backlight: device.backlight };
        cached = { device, version: device.version, view };
        state.screens.set(link.partId, cached);
      }
      result.views[link.partId] = { ...result.views[link.partId], ...cached.view };
    }
  }

  function stop(message = "Stopped. Edit your circuit or code, then press Run.") {
    simRef.current?.stop();
    simRef.current = null;
    devicesRef.current = { steppers: new Map(), screens: new Map(), mux: { edges: [], startLevels: Array<boolean>(14).fill(false), start: 0 } };
    encoderBusy.current.clear();
    waitersRef.current.forEach((w) => w.resolve());
    waitersRef.current = [];
    lockedPins.current.clear();
    burntRef.current = new Set();
    anglesRef.current = {};
    historyRef.current = new Map();
    audioRef.current?.gain.gain.setTargetAtTime(0, audioRef.current.ctx.currentTime, 0.01);
    setLive({ views: {}, warnings: [], snapshot: null });
    setRunState("idle");
    setRunMessage(message);
  }

  async function run() {
    stop("Compiling…");
    expRef.current.lit = false;
    setExpEvidence((ev) => ({ ...ev, toggles: [] }));
    obsRef.current.obs = { ...obsRef.current.obs, samples: [], toggles: {}, serial: "" };
    obsRef.current.flushedAt = 0;
    setObs(obsRef.current.obs);
    setRunState("compiling");
    setRunMessage("Compiling your sketch for the ATmega328P…");
    serialRef.current = ""; setSerial("");
    plotRef.current = []; setPlot([]); lineBufferRef.current = "";
    try {
      const firmware = await compileUnoFirmware(docRef.current.code);
      if (!firmware.fitsTarget) { setRunState("error"); setRunMessage(`The program is ${firmware.flashBytes} bytes: too big for the Uno’s 32 KB flash.`); return false; }
      simRef.current = await startUnoStudio(firmware.hex, {
        onFrame,
        onSerial: (text) => {
          serialRef.current = (serialRef.current + text).slice(-8000);
          setSerial(serialRef.current);
          const lines = (lineBufferRef.current + text).split(/\r?\n/);
          lineBufferRef.current = lines.pop() ?? "";
          const t = (simRef.current?.cycles() ?? 0) / 16_000;
          const points = lines.map((line) => parseSerialLine(line)).filter((val): val is Record<string, number> => Boolean(val)).map((values) => ({ t, values }));
          if (points.length) { plotRef.current = [...plotRef.current, ...points].slice(-800); setPlot(plotRef.current); }
        },
      });
      // Before the first instruction runs, so setup() already finds its I2C screen and sensors.
      const current = docRef.current;
      applyInputs(simRef.current, simulate(current, buildNets(current, pressedRef.current), IDLE_BOARD));
      setRunState("running");
      setRunMessage(`Running · ${firmware.flashBytes} bytes of flash · compiled in ${(firmware.compileMs / 1000).toFixed(1)} s`);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setRunState("error");
      setRunMessage(/failed to fetch|network|import/i.test(message) ? "The compiler could not be downloaded. The first compile needs an internet connection." : message.replace(/^Browser AVR compilation failed\.\s*/, ""));
      setTab("code");
      return false;
    }
  }

  useEffect(() => () => { simRef.current?.stop(); void audioRef.current?.ctx.close(); }, []);

  function setButton(id: string, down: boolean) {
    const next = new Set(pressedRef.current);
    if (down) next.add(id); else next.delete(id);
    pressedRef.current = next;
    setPressed(next);
  }

  /** Live controls (sensor sliders, the test bench): saved, but not undo steps. */
  function setProp(id: string, key: string, value: string | number | boolean) {
    const current = docRef.current;
    save({ ...current, parts: current.parts.map((p) => (p.id === id ? { ...p, props: { ...p.props, [key]: value } } : p)) });
  }
  /** Inspector edits: undo steps. */
  function editProp(id: string, key: string, value: string | number | boolean) {
    const current = docRef.current;
    commit({ ...current, parts: current.parts.map((p) => (p.id === id ? { ...p, props: { ...p.props, [key]: value } } : p)) });
  }

  /**
   * One click of a rotary encoder: CLK and DT step through the four quadrature states 10 ms apart.
   * Clockwise, CLK changes first, so DT is still HIGH (different from CLK) when CLK falls.
   */
  function turnEncoder(id: string, direction: 1 | -1) {
    const current = docRef.current;
    const part = current.parts.find((p) => p.id === id);
    if (!part) return;
    setProp(id, "turns", Number(part.props.turns ?? 0) + direction);
    const sim = simRef.current;
    const conn = connectionsOf(current, buildNets(current), id);
    const clk = conn.clk?.match(/\bD(\d+)\b/)?.[1], dt = conn.dt?.match(/\bD(\d+)\b/)?.[1];
    if (!sim || !clk || !dt) return;
    const [c, d] = [Number(clk), Number(dt)];
    const states = direction > 0 ? [[0, 1], [0, 0], [1, 0], [1, 1]] : [[1, 0], [0, 0], [0, 1], [1, 1]];
    const stepUs = 10_000;   // a brisk turn: 40 ms per click, slow enough for a loop that also prints
    // Queue behind a click still in progress.
    const startUs = Math.max(0, ((encoderBusy.current.get(id) ?? 0) - sim.cycles()) / 16);
    const doneAt = sim.cycles() + (startUs + states.length * stepUs) * 16;
    encoderBusy.current.set(id, doneAt);
    lockedPins.current.add(c); lockedPins.current.add(d);
    states.forEach(([a, b], i) => sim.scheduleMicros(startUs + i * stepUs, () => {
      sim.setDigital(c, a === 1); sim.setDigital(d, b === 1);
      if (i === states.length - 1 && encoderBusy.current.get(id) === doneAt) { lockedPins.current.delete(c); lockedPins.current.delete(d); }
    }));
  }
  function wait(ms: number) {
    const sim = simRef.current;
    if (!sim) return Promise.resolve();
    return new Promise<void>((resolve) => waitersRef.current.push({ cycles: sim.cycles() + ms * 16_000, resolve }));
  }

  function bounce(id: string, press: boolean) {
    const sim = simRef.current;
    const current = docRef.current;
    const conn = connectionsOf(current, buildNets(current), id);
    const match = `${conn.a ?? ""},${conn.b ?? ""}`.match(/\bD(\d+)\b/);
    if (!sim || !match) { setButton(id, press); return wait(10); }
    const pin = Number(match[1]);
    const levelWhen = (isPressed: boolean) => {
      const set = new Set(pressedRef.current);
      if (isPressed) set.add(id); else set.delete(id);
      return simulate(current, buildNets(current, set), snapRef.current ?? { ...IDLE_BOARD, cycles: 0 }).digitalInputs[pin] ?? false;
    };
    const target = levelWhen(press), other = levelWhen(!press);
    const times = [0, 180, 420, 900, 1500, 2300, 3000];
    lockedPins.current.add(pin);
    times.forEach((t, i) => sim.scheduleMicros(t, () => {
      sim.setDigital(pin, i % 2 === 0 ? target : other);
      if (i === times.length - 1) { setButton(id, press); lockedPins.current.delete(pin); }
    }));
    return wait(10);
  }

  async function runChallenge(challenge: Challenge) {
    setActiveChallenge(challenge.id);
    setResults((r) => ({ ...r, [challenge.id]: "running" }));
    if (!simRef.current) { const ok = await run(); if (!ok) { setResults((r) => ({ ...r, [challenge.id]: [{ label: "Your code compiles", passed: false, detail: "Fix the error shown above the code editor, then try again." }] })); return; } }
    await wait(300);
    const current = docRef.current;
    const harness: Harness = {
      find(type, pin) {
        const n = buildNets(docRef.current);
        const candidates = docRef.current.parts.filter((p) => p.type === type);
        if (!pin) return candidates[0]?.id ?? null;
        return candidates.find((p) => Object.values(connectionsOf(docRef.current, n, p.id)).some((c) => new RegExp(`\\b${pin}\\b`).test(c)))?.id ?? null;
      },
      press: (id) => setButton(id, true),
      release: (id) => setButton(id, false),
      bouncePress: (id) => bounce(id, true),
      bounceRelease: (id) => bounce(id, false),
      setProp,
      wait,
      now: () => (simRef.current ? simRef.current.cycles() / 16_000 : Infinity),
      view: (id) => viewsRef.current[id] ?? {},
      get doc() { return docRef.current; },
      serial: () => serialRef.current,
      send: (text) => simRef.current?.serialWrite(text),
      code: current.code,
    };
    const checks = await challenge.run(harness);
    setResults((r) => ({ ...r, [challenge.id]: checks }));
    try {
      const outcome = await recordChallengeAttempt(challenge.id, checks.map(({ label, passed }) => ({ label, passed })));
      setSaveNote((n) => ({ ...n, [challenge.id]: outcome.saved ? "Saved to your progress." : outcome.reason === "signed-out" ? "Sign in as a student to save this result to your progress." : outcome.reason === "rate-limited" ? "Not saved: too many attempts this hour." : "" }));
    } catch {
      setSaveNote((n) => ({ ...n, [challenge.id]: "Result not saved (offline?). It is still shown here." }));
    }
  }

  function replaceDoc(next: StudioDoc, message?: string) {
    stop(message);
    commit(next);
    setSelection(EMPTY_SELECTION);
    setView(fitView(contentBounds(next.parts), size.w / size.h));
  }

  function loadStarter(challenge: Challenge) {
    if (!challenge.starter) return;
    if (docRef.current.parts.length && !window.confirm("Replace your current build with the broken build for this challenge? You can undo this.")) return;
    replaceDoc(structuredClone(challenge.starter), "Broken build loaded. Run it, observe what goes wrong, then fix the wiring or the code.");
  }

  // ---------- Editing ----------

  function toWorld(event: { clientX: number; clientY: number }): Pt {
    const svg = svgRef.current;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return { x: 0, y: 0 };
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: point.x, y: point.y };
  }

  function addPart(type: PartType, at?: Pt) {
    const current = docRef.current;
    const def = PART_BY_TYPE[type];
    const centre = at ?? { x: v.x + v.w / 2, y: v.y + v.h / 2 };
    let part: PlacedPart = { id: uid("p"), type, x: snapTo(centre.x - def.width / 2, GRID), y: snapTo(centre.y - def.height / 2, GRID), props: { ...(def.defaults ?? {}) } };
    if (!at && type !== "breadboard") {
      // Added with a click: find the nearest free space so the new part never covers another one's pins.
      const partBoxes = current.parts.filter((p) => p.type !== "breadboard").map((p) => ({ x: p.x, y: p.y, w: PART_BY_TYPE[p.type].width, h: PART_BY_TYPE[p.type].height }));
      // Only spots fully on screen count, so the part never lands under a panel or out of view.
      const visible = (x: number, y: number) => x >= v.x + 10 && y >= v.y + 10 && x + def.width <= v.x + v.w - 10 && y + def.height <= v.y + v.h - 10;
      const clear = (boxes: { x: number; y: number; w: number; h: number }[]) => (x: number, y: number) => visible(x, y) && boxes.every((b) => x + def.width + 16 <= b.x || b.x + b.w + 16 <= x || y + def.height + 16 <= b.y || b.y + b.h + 16 <= y);
      // Best: clear of the Uno and other parts. Next: clear of other parts and the Uno pin headers. Else: the centre.
      search: for (const free of [clear([{ x: UNO.x, y: UNO.y, w: UNO.width, h: UNO.height }, ...partBoxes]), clear([{ x: UNO.x + 100, y: UNO.y - 10, w: UNO.width - 90, h: 50 }, { x: UNO.x + 100, y: UNO.y + UNO.height - 40, w: UNO.width - 90, h: 50 }, ...partBoxes])])
        for (let ring = 0; ring < 14; ring++) for (let i = -ring; i <= ring; i++) for (const [dx, dy] of [[i, -ring], [i, ring], [-ring, i], [ring, i]]) {
          const x = snapTo(part.x + dx * 40, GRID), y = snapTo(part.y + dy * 40, GRID);
          if (free(x, y)) { part = { ...part, x, y }; break search; }
        }
    }
    const snapped = snapIntoBreadboard(part, [...current.parts, part]);
    if (snapped) part = { ...part, ...snapped };
    commit({ ...current, parts: [...current.parts, part] });
    setSelection({ parts: [part.id], wire: null });
    if (!vb) setTab("inspector");   // on a project build, keep the build steps in view
    setRecentRaw(JSON.stringify([type, ...recent.filter((t) => t !== type)].slice(0, 6)));
  }

  function connect(from: string, to: string, points: Pt[]) {
    if (from === to) return;
    const current = docRef.current;
    if (current.wires.some((w) => (w.a === from && w.b === to) || (w.a === to && w.b === from))) { setNote("Those two pins are already connected by a wire."); return; }
    if (buildNets(current).of(from) === buildNets(current).of(to)) setNote(`${endpointLabel(current, from)} and ${endpointLabel(current, to)} were already connected (through the breadboard or another wire). Wire added anyway.`);
    else setNote("");
    const colour = prefs.colour === "auto" ? suggestColour(current, from, to) : prefs.colour;
    const wire: StudioWire = { id: uid("w"), a: from, b: to, colour, ...(prefs.route !== "curve" ? { route: prefs.route } : {}), ...(points.length ? { points } : {}) };
    commit({ ...current, wires: [...current.wires, wire] });
    setSelection({ parts: [], wire: wire.id });
  }

  function clickPin(endpoint: string) {
    if (meterOn) { setProbes((pr) => ({ ...pr, [placing]: endpoint })); return; }
    if (running) return;
    if (!pending) { setPending({ from: endpoint, points: [] }); setSelection(EMPTY_SELECTION); setNote(""); return; }
    if (pending.from === endpoint) { setPending(null); return; }
    connect(pending.from, endpoint, pending.points);
    setPending(null);
  }

  function deleteSelection() {
    const current = docRef.current;
    if (selection.wire) commit({ ...current, wires: current.wires.filter((w) => w.id !== selection.wire) });
    else if (selection.parts.length) {
      const gone = new Set(selection.parts);
      commit({ ...current, parts: current.parts.filter((p) => !gone.has(p.id)), wires: current.wires.filter((w) => !gone.has(w.a.split(":")[0]) && !gone.has(w.b.split(":")[0])) });
    }
    setSelection(EMPTY_SELECTION);
  }

  function rotateSelection() {
    if (!selection.parts.length) return;
    const current = docRef.current;
    const ids = new Set(selection.parts);
    // Rotate each part about its own centre, so it turns in place.
    let parts = current.parts.map((p) => {
      if (!ids.has(p.id)) return p;
      const before = partBox(p);
      const rot = (((p.rot ?? 0) + 90) % 360) as Rotation;
      const after = partBox({ ...p, rot });
      return { ...p, rot, x: snapTo(p.x + (before.width - after.width) / 2, prefs.grid ? GRID : 0), y: snapTo(p.y + (before.height - after.height) / 2, prefs.grid ? GRID : 0) };
    });
    parts = parts.map((p) => (ids.has(p.id) ? { ...p, ...(snapIntoBreadboard(p, parts) ?? {}) } : p));
    commit({ ...current, parts });
  }

  function duplicateSelection() {
    if (!selection.parts.length) return;
    const current = docRef.current;
    const map = new Map(selection.parts.map((id) => [id, uid("p")]));
    const copies = current.parts.filter((p) => map.has(p.id)).map((p) => ({ ...p, id: map.get(p.id)!, x: p.x + 32, y: p.y + 32, props: { ...p.props } }));
    const remap = (e: string) => { const [o, pin] = e.split(":"); return map.has(o) ? `${map.get(o)}:${pin}` : null; };
    const wires = current.wires.flatMap((w) => { const a = remap(w.a), b = remap(w.b); return a && b ? [{ ...w, id: uid("w"), a, b, points: w.points?.map((q) => ({ x: q.x + 32, y: q.y + 32 })) }] : []; });
    commit({ ...current, parts: [...current.parts, ...copies], wires: [...current.wires, ...wires] });
    setSelection({ parts: copies.map((c) => c.id), wire: null });
  }

  function nudge(dx: number, dy: number) {
    if (!selection.parts.length) return;
    const current = docRef.current, ids = new Set(selection.parts);
    commit({ ...current, parts: current.parts.map((p) => (ids.has(p.id) ? { ...p, x: p.x + dx, y: p.y + dy } : p)) });
  }

  function updateWire(id: string, patch: Partial<StudioWire>) {
    const current = docRef.current;
    commit({ ...current, wires: current.wires.map((w) => (w.id === id ? { ...w, ...patch } : w)) });
  }

  const zoomBy = (factor: number) => setView((prev) => prev && zoomAt(prev, factor, prev.x + prev.w / 2, prev.y + prev.h / 2));
  const fitAll = () => setView(fitView(contentBounds(docRef.current.parts), size.w / size.h));
  const resetView = () => setView({ x: 0, y: 0, w: size.w, h: size.h });

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    const mod = event.ctrlKey || event.metaKey;
    if (event.key === "Escape") { if (pending?.points.length) setPending({ ...pending, points: pending.points.slice(0, -1) }); else { setPending(null); setSelection(EMPTY_SELECTION); } }
    else if ((event.key === "Delete" || event.key === "Backspace") && (selection.parts.length || selection.wire)) { event.preventDefault(); deleteSelection(); }
    else if (mod && event.key.toLowerCase() === "z") { event.preventDefault(); if (event.shiftKey) redoEdit(); else undoEdit(); }
    else if (mod && event.key.toLowerCase() === "y") { event.preventDefault(); redoEdit(); }
    else if (mod && event.key.toLowerCase() === "d") { event.preventDefault(); duplicateSelection(); }
    else if (mod && event.key.toLowerCase() === "a") { event.preventDefault(); setSelection({ parts: docRef.current.parts.map((p) => p.id), wire: null }); }
    else if (!mod && event.key.toLowerCase() === "r") rotateSelection();
    else if (event.key === "+" || event.key === "=") zoomBy(1.25);
    else if (event.key === "-") zoomBy(0.8);
    else if (event.key === "0") fitAll();
    else if (event.key.startsWith("Arrow") && selection.parts.length) {
      event.preventDefault();
      const step = event.shiftKey ? GRID * 2 : prefs.grid ? GRID : 1;
      nudge(event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0, event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0);
    }
  }

  // ---------- Canvas pointer handling ----------

  function onCanvasDown(event: React.PointerEvent<SVGSVGElement>) {
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 2 && view) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), view, mid: toWorld({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }) };
      setDrag(null);
      return;
    }
    if (event.target !== svgRef.current && !(event.target as Element).classList?.contains("ms-bg")) return;
    const p = toWorld(event);
    svgRef.current?.setPointerCapture(event.pointerId);
    if (pending) {
      if (snapTarget) { connect(pending.from, snapTarget.endpoint, pending.points); setPending(null); }
      else setPending({ ...pending, points: [...pending.points, { x: Math.round(p.x), y: Math.round(p.y) }] });
      return;
    }
    const wantsPan = event.button === 1 || event.button === 2 || spaceDown.current || event.pointerType === "touch";
    if (wantsPan && view) { setDrag({ kind: "pan", startClient: { x: event.clientX, y: event.clientY }, startView: view }); return; }
    setDrag({ kind: "marquee", start: p, current: p, additive: event.shiftKey || event.ctrlKey || event.metaKey });
    if (!event.shiftKey && !event.ctrlKey && !event.metaKey) setSelection(EMPTY_SELECTION);
  }

  function onCanvasMove(event: React.PointerEvent<SVGSVGElement>) {
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch.current && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const { view: start, mid } = pinch.current;
      setView(zoomAt(start, dist / Math.max(1, pinch.current.dist), mid.x, mid.y));
      return;
    }
    const p = toWorld(event);
    setCursor(p);
    if (!drag) return;
    if (drag.kind === "pan") setView(pan(drag.startView, (event.clientX - drag.startClient.x) * scale, (event.clientY - drag.startClient.y) * scale));
    else if (drag.kind === "marquee") setDrag({ ...drag, current: p });
    else if (drag.kind === "parts" && !drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 3 * scale) setDrag({ ...drag, moved: true });
    else if (drag.kind === "waypoint" || drag.kind === "endpoint") setDrag({ ...drag, at: p });
  }

  function onCanvasUp(event: React.PointerEvent<SVGSVGElement>) {
    pointers.current.delete(event.pointerId);
    if (pinch.current) { if (pointers.current.size < 2) pinch.current = null; return; }
    if (!drag) return;
    const current = docRef.current;
    if (drag.kind === "parts" && drag.moved) {
      // Parts dropped near breadboard holes drop into them.
      let parts = partsForDraw;
      parts = parts.map((part) => (drag.origin[part.id] ? { ...part, ...(snapIntoBreadboard(part, parts) ?? {}) } : part));
      commit({ ...current, parts });
    } else if (drag.kind === "marquee") {
      const x0 = Math.min(drag.start.x, drag.current.x), x1 = Math.max(drag.start.x, drag.current.x), y0 = Math.min(drag.start.y, drag.current.y), y1 = Math.max(drag.start.y, drag.current.y);
      if (x1 - x0 > 4 * scale || y1 - y0 > 4 * scale) {
        const inside = current.parts.filter((part) => { const b = partBox(part); return b.x >= x0 && b.y >= y0 && b.x + b.width <= x1 && b.y + b.height <= y1; }).map((part) => part.id);
        setSelection((s) => ({ parts: drag.additive ? [...new Set([...s.parts, ...inside])] : inside, wire: null }));
      }
    } else if (drag.kind === "waypoint") {
      const wire = current.wires.find((w) => w.id === drag.wireId);
      if (wire?.points) updateWire(wire.id, { points: wire.points.map((q, i) => (i === drag.index ? { x: Math.round(drag.at.x), y: Math.round(drag.at.y) } : q)) });
    } else if (drag.kind === "endpoint") {
      const wire = current.wires.find((w) => w.id === drag.wireId);
      const target = nearestPin(pins, drag.at, SNAP_PX * scale);
      const other = wire ? (drag.end === "a" ? wire.b : wire.a) : null;
      if (wire && target && target.endpoint !== other && target.endpoint !== wire[drag.end]) {
        if (current.wires.some((w) => w.id !== wire.id && ((w.a === target.endpoint && w.b === other) || (w.b === target.endpoint && w.a === other)))) setNote("That connection already exists.");
        else updateWire(wire.id, { [drag.end]: target.endpoint });
      }
    }
    setDrag(null);
  }

  function startPartDrag(event: React.PointerEvent, part: PlacedPart) {
    event.stopPropagation();
    const additive = event.shiftKey || event.ctrlKey || event.metaKey;
    const already = selection.parts.includes(part.id);
    const ids = additive ? (already ? selection.parts.filter((id) => id !== part.id) : [...selection.parts, part.id]) : already ? selection.parts : [part.id];
    setSelection({ parts: ids, wire: null });
    setTab("inspector");
    if (pending || running || additive) return;
    // Moving a breadboard carries the parts plugged into it, as on a real bench.
    const moving = new Set(ids);
    for (const [leg, hole] of insertedLegs(docRef.current.parts)) if (moving.has(hole.split(":")[0])) moving.add(leg.split(":")[0]);
    const origin = Object.fromEntries(docRef.current.parts.filter((p) => moving.has(p.id)).map((p) => [p.id, { x: p.x, y: p.y }]));
    const start = toWorld(event);
    setCursor(start);
    svgRef.current?.setPointerCapture(event.pointerId);
    setDrag({ kind: "parts", ids: [...moving], start, origin, moved: false });
  }

  function movePartTo(id: string, x: number, y: number) {
    if (running) return;
    const current = docRef.current;
    const part = current.parts.find((p) => p.id === id);
    if (!part) return;
    const dx = Math.round(x - part.x), dy = Math.round(y - part.y);
    if (!dx && !dy) return;
    const moving = new Set([id]);
    for (const [leg, hole] of insertedLegs(current.parts)) if (moving.has(hole.split(":")[0])) moving.add(leg.split(":")[0]);
    let parts = current.parts.map((p) => (moving.has(p.id) ? { ...p, x: p.x + dx, y: p.y + dy } : p));
    if (part.type !== "breadboard") parts = parts.map((p) => (p.id === id ? { ...p, ...(snapIntoBreadboard(p, parts) ?? {}) } : p));
    commit({ ...current, parts });
    setSelection({ parts: [id], wire: null });
  }
  function select3d(t: BenchTarget | null) {
    if (t?.kind === "part") { setSelection({ parts: [t.id], wire: null }); setTab("inspector"); }
    else if (t?.kind === "wire") { setSelection({ parts: [], wire: t.id }); setTab("inspector"); }
    else { setSelection(EMPTY_SELECTION); setPending(null); }
  }

  function onDrop(event: React.DragEvent) {
    const type = event.dataTransfer.getData(PART_DRAG_TYPE) as PartType;
    if (!type || !(type in PART_BY_TYPE)) return;
    event.preventDefault();
    addPart(type, toWorld(event));
  }

  // ---------- Files and sharing ----------

  function loadExample(id: string) {
    const example = id === "empty" ? { doc: EMPTY_DOC } : STUDIO_EXAMPLES.find((e) => e.id === id);
    if (!example) return;
    replaceDoc(structuredClone(example.doc));
    setTab("code");
  }
  /** Open this circuit in PCB Studio as a schematic with the same nets (the board there can be brought back with Undo). */
  function sendToPcb() {
    const current = docRef.current;
    if (!current.parts.some((p) => p.type !== "breadboard")) { setNote("Add parts first: there is nothing to put on a board."); return; }
    const h = breadboardToPcb(current);
    try { localStorage.setItem(PCB_HANDOFF_KEY, JSON.stringify({ doc: h.doc, summary: h.summary })); }
    catch { setNote("The browser's storage is full, so the circuit could not be passed to PCB Studio."); return; }
    router.push("/pcb-studio?from=maker");
  }

  /** SPICE netlist of the circuit as the DC solve sees it now (the running sketch's pins, or the idle board). */
  function exportSpice() {
    const current = docRef.current;
    const text = breadboardSpice(current, buildNets(current, pressedRef.current), running && live.snapshot ? live.snapshot : IDLE_BOARD, { running: running && Boolean(live.snapshot), burnt: burntRef.current });
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url; link.download = `${(current.name || "stembuild-circuit").replace(/[^\w-]+/g, "-")}.cir`; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportDoc() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(docRef.current, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url; link.download = `${(docRef.current.name || "stembuild-studio-project").replace(/[^\w-]+/g, "-")}.json`; link.click();
    setExpEvidence((ev) => (ev.saved ? ev : { ...ev, saved: true })); obsRef.current.obs = { ...obsRef.current.obs, saved: true }; setObs(obsRef.current.obs);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function shareBuild() {
    const encoded = await encodeBuild(docRef.current);
    if (encoded.length > MAX_SHARE_CHARS) { setNote("This build is too large for a link. Use Export instead."); return; }
    const url = `${window.location.origin}/studio${SHARE_PREFIX}${encoded}`;
    try { await navigator.clipboard.writeText(url); setNote("Link copied. Anyone who opens it gets a copy of this circuit and code."); }
    catch { window.prompt("Copy this link to share your build:", url); }
  }
  // Opening an assignment link (/studio?challenge=id): show that challenge in the Challenges tab.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("challenge");
    if (!id || !CHALLENGES.some((c) => c.id === id)) return;
    void Promise.resolve().then(() => {
      setTab("challenges");
      setActiveChallenge(id);
      window.setTimeout(() => document.getElementById(`challenge-${id}`)?.scrollIntoView({ block: "start" }), 100);
    });
  }, []);

  useEffect(() => {
    if (!window.location.hash.startsWith(SHARE_PREFIX)) return;
    const encoded = window.location.hash.slice(SHARE_PREFIX.length);
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    void decodeBuild(encoded).then((data) => {
      const shared = data ? parseDoc(data) : null;
      if (!shared) { window.alert("That shared build link is damaged or incomplete."); return; }
      if (window.confirm(`Open this circuit (${shared.parts.length} parts) with its code? It replaces the build on your workbench (you can undo).`)) {
        commit(shared);
        const el = wrapRef.current;
        setView(fitView(contentBounds(shared.parts), el ? Math.max(1, el.clientWidth) / Math.max(1, el.clientHeight) : 1.5));
      }
    });
    // Runs once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function importDoc(file: File) {
    const parsed = parseDoc(await file.text());
    if (!parsed) { window.alert("That file is not a STEMBuild Maker Studio project."); return; }
    replaceDoc(parsed);
  }
  async function openProject(id: string) {
    if (id === "new") {
      if (docRef.current.parts.length && !window.confirm("Start a new empty project? The current one stays saved.")) return;
      projectRef.current = { id: null }; setProject(projectRef.current);
      const url = new URL(window.location.href); url.searchParams.delete("project"); window.history.replaceState(null, "", url.pathname + url.search);
      replaceDoc({ ...structuredClone(EMPTY_DOC), name: "Untitled circuit" });
      return;
    }
    setSaveState({ mode: "saving", message: "Opening project…" });
    const loaded = await loadStudioProject(id);
    if (!loaded.ok) { setSaveState({ mode: "error", message: "That project could not be opened." }); return; }
    stop();
    projectRef.current = { id: loaded.id, revision: loaded.revision }; setProject(projectRef.current);
    docRef.current = loaded.doc; setRaw(JSON.stringify(loaded.doc)); setPast([]); setFuture([]);
    setSelection(EMPTY_SELECTION); setView(fitView(contentBounds(loaded.doc.parts), size.w / size.h));
    const url = new URL(window.location.href); url.searchParams.set("project", loaded.id); window.history.replaceState(null, "", url.pathname + url.search);
    setSaveState({ mode: "saved", message: "Saved to your account" });
  }

  // ---------- Rendering helpers ----------

  const pinAt = (endpoint: string) => pins.find((p) => p.endpoint === endpoint) ?? pinPosition(endpoint, partsForDraw);
  const inputParts = doc.parts.filter((p) => ["button", "switch", "potentiometer", "light-sensor", "temp-sensor", "ultrasonic", "pir", "joystick", "keypad", "rotary-encoder"].includes(p.type) || PART_BY_TYPE[p.type].control);
  const partLabel = (p: PlacedPart) => endpointLabel(doc, `${p.id}:`).trim();
  const handleR = 5 * scale;
  const strokeW = Math.max(2.5, 3.2 * Math.min(1.4, scale));
  const sameNet = (e: string) => highlightNet !== null && nets.of(e) === highlightNet;

  const renderWire = (wire: StudioWire) => {
    const a = pinAt(wire.a), b = pinAt(wire.b);
    if (!a || !b) return null;
    const points = drag?.kind === "waypoint" && drag.wireId === wire.id ? (wire.points ?? []).map((q, i) => (i === drag.index ? drag.at : q)) : wire.points ?? [];
    const ea = drag?.kind === "endpoint" && drag.wireId === wire.id && drag.end === "a" ? drag.at : a;
    const eb = drag?.kind === "endpoint" && drag.wireId === wire.id && drag.end === "b" ? drag.at : b;
    const d = wirePath(ea, eb, pinDirection(wire.a, partsForDraw), pinDirection(wire.b, partsForDraw), wire.route ?? "curve", points);
    const isSelected = selectedWire?.id === wire.id;
    const inNet = highlightNet !== null && nets.of(wire.a) === highlightNet;
    return <g key={wire.id} className="studio-wire" data-wire={wire.id}
      onPointerDown={(event) => { event.stopPropagation(); if (pending) return; setSelection({ parts: [], wire: wire.id }); setTab("inspector"); }}
      onDoubleClick={(event) => { event.stopPropagation(); updateWire(wire.id, { points: insertWaypoint(a, b, wire.points ?? [], toWorld(event)) }); }}>
      <path d={d} stroke="transparent" strokeWidth={Math.max(14, 14 * scale)} fill="none" />
      {isSelected || inNet ? <path d={d} stroke="#0172e5" strokeWidth={strokeW + 5} fill="none" opacity={isSelected ? 0.4 : 0.22} strokeLinecap="round" /> : null}
      <path d={d} stroke={wireHex(wire.colour)} strokeWidth={strokeW} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      {isSelected ? <>
        {points.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={handleR} className="ms-handle" role="button" aria-label={`Bend point ${i + 1}`}
          onPointerDown={(event) => { event.stopPropagation(); svgRef.current?.setPointerCapture(event.pointerId); setDrag({ kind: "waypoint", wireId: wire.id, index: i, at: q }); }}
          onDoubleClick={(event) => { event.stopPropagation(); updateWire(wire.id, { points: (wire.points ?? []).filter((_, k) => k !== i) }); }} />)}
        {(["a", "b"] as const).map((end) => { const pt = end === "a" ? ea : eb; return <circle key={end} cx={pt.x} cy={pt.y} r={handleR * 1.2} className="ms-handle end" role="button" aria-label={`Wire end at ${endpointLabel(doc, wire[end])}: drag to another pin to reconnect`}
          onPointerDown={(event) => { event.stopPropagation(); svgRef.current?.setPointerCapture(event.pointerId); setDrag({ kind: "endpoint", wireId: wire.id, end, at: pt }); }} />; })}
      </> : null}
    </g>;
  };

  const tooltipFor = (endpoint: string) => {
    const pos = pinAt(endpoint);
    if (!pos) return null;
    const traced = traceNet(doc, endpoint).filter((e) => e !== endpoint);
    const lines = [endpointLabel(doc, endpoint), traced.length ? `→ ${traced.slice(0, 3).map((e) => endpointLabel(doc, e)).join(", ")}${traced.length > 3 ? ` +${traced.length - 3}` : ""}` : "not connected"];
    const fs = 12 * scale, pad = 6 * scale;
    const width = Math.max(...lines.map((l) => l.length)) * fs * 0.58 + pad * 2;
    const x = Math.min(pos.x + 10 * scale, v.x + v.w - width - 4 * scale), y = pos.y - (lines.length * fs * 1.3 + pad * 2) - 8 * scale;
    return <g pointerEvents="none" className="ms-tooltip">
      <rect x={x} y={y} width={width} height={lines.length * fs * 1.3 + pad * 2} rx={4 * scale} />
      {lines.map((l, i) => <text key={i} x={x + pad} y={y + pad + fs * (i + 0.95) * 1.2} fontSize={fs}>{l}</text>)}
    </g>;
  };

  const hint = meterOn ? `Multimeter: click a pin or breadboard hole to place the ${placing} probe. Turn the multimeter off to wire again.`
    : pending
    ? `Wiring from ${endpointLabel(doc, pending.from)}: click a pin to connect${pending.points.length ? `, ${pending.points.length} bend point${pending.points.length > 1 ? "s" : ""}` : ", or click empty space to add a bend"}. Esc removes the last bend / cancels.`
    : running ? "Running: press buttons on the board, and use Inputs & instruments for sensors."
      : "Click a pin to start a wire. Drag parts to move; drag empty space to select an area. Space+drag, middle mouse or one finger pans; wheel or pinch zooms.";

  // ---------- Panels ----------

  const saveBadge = <span className={`ms-save ${saveState.mode}`} role="status" title={saveState.message}>
    {saveState.mode === "saving" ? "Saving…" : saveState.mode === "saved" ? "Saved" : saveState.mode === "error" ? "Save error" : saveState.mode === "conflict" ? "Conflict" : "Saved locally"}
  </span>;

  const toolbar = <>
    {running
      ? <button type="button" className="ws-icon-btn ms-stop" onClick={() => stop()}>■ Stop</button>
      : <button type="button" className="ws-icon-btn ms-run" disabled={runState === "compiling"} onClick={() => void run()}>{runState === "compiling" ? "Compiling…" : "▶ Run"}</button>}
    <span className="ws-sep" />
    <button type="button" className="ws-icon-btn" disabled={!past.length} onClick={undoEdit} aria-label="Undo" title="Undo (Ctrl+Z)">↶</button>
    <button type="button" className="ws-icon-btn" disabled={!future.length} onClick={redoEdit} aria-label="Redo" title="Redo (Ctrl+Y)">↷</button>
    <button type="button" className="ws-icon-btn" disabled={!selection.parts.length} onClick={rotateSelection} aria-label="Rotate selection" title="Rotate 90° (R)">⟳</button>
    <button type="button" className="ws-icon-btn" disabled={!selection.parts.length} onClick={duplicateSelection} aria-label="Duplicate selection" title="Duplicate (Ctrl+D)">⧉</button>
    <button type="button" className="ws-icon-btn" disabled={!selection.parts.length && !selection.wire} onClick={deleteSelection} aria-label="Delete selection" title="Delete (Del)">✕</button>
    <button type="button" className="ws-icon-btn" aria-pressed={meterOn} onClick={() => { setMeterOn((m) => !m); setPending(null); }} disabled={Boolean(prefs.view3d)} title={prefs.view3d ? "The multimeter's probes go on pins in the 2D view" : "Measure volts between any two points, from the circuit solve"}>Multimeter</button>
    <span className="ws-sep" />
    <label className="ms-tool-select" title="How new wires are drawn"><span className="sr-only">Wire routing</span>
      <select value={prefs.route} onChange={(e) => setPrefs({ route: e.target.value as WireRoute })}><option value="curve">⌒ Curved</option><option value="orthogonal">⌐ Right-angle</option><option value="straight">／ Straight</option></select></label>
    <label className="ms-tool-select" title="Colour for new wires"><span className="sr-only">Wire colour</span>
      <select value={prefs.colour} onChange={(e) => setPrefs({ colour: e.target.value })} style={{ borderLeft: `6px solid ${prefs.colour === "auto" ? "#9aa5b1" : wireHex(prefs.colour)}` }}>
        <option value="auto">Auto colour</option>{Object.keys(WIRE_COLOURS).map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
    <button type="button" className="ws-icon-btn" aria-pressed={prefs.grid} onClick={() => setPrefs({ grid: !prefs.grid })} title="Snap to grid">#</button>
    <span className="ws-sep" />
    <button type="button" className="ws-icon-btn" onClick={() => zoomBy(0.8)} aria-label="Zoom out" title="Zoom out (−)">−</button>
    <span className="ms-zoom" aria-live="polite">{zoomPct}%</span>
    <button type="button" className="ws-icon-btn" onClick={() => zoomBy(1.25)} aria-label="Zoom in" title="Zoom in (+)">+</button>
    <button type="button" className="ws-icon-btn" onClick={fitAll} title="Zoom to fit (0)">Fit</button>
    <button type="button" className="ws-icon-btn" onClick={resetView} title="Reset view to 100%">1:1</button>
    <span className="ws-sep" />
    <div className="ms-viewswitch" role="group" aria-label="Workbench view">
      <button type="button" aria-pressed={!prefs.view3d} className={!prefs.view3d ? "active" : ""} onClick={() => setPrefs({ view3d: false })}>2D</button>
      <button type="button" aria-pressed={Boolean(prefs.view3d)} className={prefs.view3d ? "active" : ""} onClick={() => setPrefs({ view3d: true })} title="Real-size 3D bench: same circuit, same simulation">3D</button>
    </div>
    <OfflineLabsButton compact />
    <span className="ws-sep" />
    <details className="ms-menu">
      <summary className="ws-icon-btn">File ▾</summary>
      <div className="ms-menu-body">
        {account.signedIn ? <>
          <strong className="small">My projects</strong>
          <button type="button" className="btn" onClick={() => void openProject("new")}>New project</button>
          <button type="button" className="btn" onClick={() => void saveToServerRef.current()}>Save now</button>
          <button type="button" className="btn" onClick={() => void saveToServerRef.current(true)}>Save a copy</button>
          <label className="ms-check"><input type="checkbox" checked={autosave} onChange={(e) => setAutosave(e.target.checked)} /> Autosave to my account</label>
          <ul className="ms-projects">{account.projects.map((p) => <li key={p.id}><button type="button" className={p.id === project.id ? "kit-clear active" : "kit-clear"} onClick={() => void openProject(p.id)}>{p.name}</button> <span className="small muted">{p.parts} parts · {new Date(p.updatedAt).toLocaleDateString()}</span></li>)}</ul>
        </> : <p className="small muted">{account.checked ? "Sign in to save projects to your account and open them on any device." : "Checking your account…"}</p>}
        <strong className="small">Examples</strong>
        <select className="select" value="" onChange={(e) => loadExample(e.target.value)} aria-label="Load an example">
          <option value="" disabled>Load an example…</option>
          {STUDIO_EXAMPLES.map((e) => <option key={e.id} value={e.id}>{e.level} · {e.name}</option>)}
          <option value="empty">Empty workbench</option>
        </select>
        <strong className="small">Share and files</strong>
        <button type="button" className="btn" onClick={() => void shareBuild()}>Copy share link</button>
        <button type="button" className="btn" onClick={exportDoc}>Export .json</button>
        <button type="button" className="btn" onClick={exportSpice} title="SPICE netlist (.cir) of the circuit as STEMBuild solves it, for ngspice, LTspice or another simulator">Export SPICE netlist</button>
        <button type="button" className="btn" onClick={sendToPcb} title="Open this circuit in PCB Studio as a schematic with the same connections, ready to lay out as a board">Send to PCB Studio</button>
        <label className="btn studio-import">Import .json<input type="file" accept="application/json,.json" onChange={(event) => { const f = event.target.files?.[0]; if (f) void importDoc(f); event.target.value = ""; }} /></label>
        <label className="ms-check"><input type="checkbox" checked={soundOn} onChange={(e) => setSoundOn(e.target.checked)} /> Sound</label>
      </div>
    </details>
  </>;

  const title = <>
    <label className="ms-name"><span className="sr-only">Project name</span>
      <input value={doc.name ?? ""} placeholder="Untitled circuit" maxLength={120} onChange={(e) => save({ ...docRef.current, name: e.target.value })} />
    </label>
    {saveBadge}
  </>;

  const checkErrors = issues.filter((i) => i.level === "error").length + solveWarns.filter((w) => w.level === "error").length;
  const rightTabs: [RightTab, string][] = [["inspector", "Inspector"], ["experiment", "Experiment"], ["code", "Code"], ["serial", "Serial"], ["check", `Check${checkErrors ? ` (${checkErrors})` : ""}`], ["challenges", "Challenges"]];
  const right = <div className="ms-right">
    {meterOn && !prefs.view3d ? <MeterPanel doc={doc} probes={probes} placing={placing} onPlacing={setPlacing} reading={meterReading} running={running} onSwap={() => setProbes((pr) => ({ red: pr.black, black: pr.red }))} /> : null}
    {vb ? <ProjectScene scene={vb.scene} doc={doc} views={views} running={running} cases={caseState} onSet={(id, key, value) => setProp(id, key, value)} onPress={(id, down) => setButton(id, down)} /> : null}
    <div className="studio-tabs ms-tabs" role="tablist">{rightTabs.map(([t, label]) => <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{label}</button>)}</div>
    <div className="studio-panel">
      {tab === "inspector" ? (selectedPart ? <PartInspector part={selectedPart} doc={doc} solved={solved} running={running} warnings={solveWarns.filter((w) => w.partId === selectedPart.id)} onProp={(k, val) => editProp(selectedPart.id, k, val)} onRotate={rotateSelection} onDuplicate={duplicateSelection} onDelete={deleteSelection} />
        : selectedWire ? <WireInspector wire={selectedWire} doc={doc} onChange={(patch) => updateWire(selectedWire.id, patch)} onDelete={deleteSelection} />
          : selection.parts.length > 1 ? <div className="ms-inspector"><h3>{selection.parts.length} parts selected</h3><div className="inline"><button type="button" className="btn" onClick={rotateSelection}>Rotate</button><button type="button" className="btn" onClick={duplicateSelection}>Duplicate</button><button type="button" className="btn" onClick={deleteSelection}>Delete</button></div><p className="small muted">Drag any of them to move the group; arrow keys nudge.</p></div>
            : <div className="ms-inspector"><h3>Nothing selected</h3><p className="small muted">Select a part or a wire to see its pins, connections and settings. Hover any pin to see what it connects to.</p><p className="small">{doc.parts.length} parts · {doc.wires.length} wires · {legs.length} legs in breadboard holes</p></div>) : null}
      {tab === "experiment" && vb ? <p className="small exp-pick"><strong>Project build:</strong> {vbDef?.title} · <a className="text-link" href={`/build/${vb.slug}`}>Back to the project steps</a></p> : null}
      {tab === "experiment" && !vb ? <label className="field exp-pick"><span>Experiment</span>
        <select className="select" value={expId} onChange={(e) => { setExpId(e.target.value); obsRef.current = { obs: EMPTY_OBS, flushedAt: 0, ok: false, faultAt: 0 }; setObs(EMPTY_OBS); }}>
          <option value="led-d8">Beginner · Blink an LED on D8</option>
          {PROJECTS.map((p) => <option key={p.id} value={p.id}>{p.level} · {p.title}</option>)}
          <optgroup label="Project builds">{BUILD_DEFS.map((p) => <option key={p.id} value={p.id}>{p.level} · {p.title}</option>)}</optgroup>
        </select></label> : null}
      {tab === "experiment" && projectDef && projectResolved ? <ProjectPanel
        def={projectDef} mode={expMode} onMode={setExpMode} level={expLevel} onLevel={setExpLevel}
        steps={projectSteps} reqs={projectResolved.reqs} faults={projectResolved.faults} facts={projectDef.facts?.({ doc, resolved: projectResolved, obs }) ?? []}
        onInsertCode={() => { const code = projectCode(projectDef, docRef.current, projectResolved.pins); if (docRef.current.code.trim() && docRef.current.code !== code && docRef.current.code.trim() !== EMPTY_DOC.code.trim() && !window.confirm("Replace your code with a sketch generated for your wiring? You can undo this.")) return; commit({ ...docRef.current, code }); }}
        onStartAssessment={() => { setTab("challenges"); setActiveChallenge(`${projectDef.id}-assess`); window.setTimeout(() => document.getElementById(`challenge-${projectDef.id}-assess`)?.scrollIntoView({ block: "start" }), 100); }}
        onFreshBench={() => { if (docRef.current.parts.length && !window.confirm("Start this project on an empty bench? Your current circuit stays in undo history.")) return; replaceDoc({ ...structuredClone(EMPTY_DOC), name: projectDef.title }); obsRef.current = { obs: EMPTY_OBS, flushedAt: 0, ok: false, faultAt: 0 }; setObs(EMPTY_OBS); }}
      /> : null}
      {tab === "experiment" && !projectDef ? <ExperimentPanel
        mode={expMode} onMode={setExpMode} level={expLevel} onLevel={setExpLevel}
        steps={expSteps} analysis={expAnalysis} evidence={expEvidence} running={running}
        onInsertCode={() => { if (docRef.current.code.trim() && docRef.current.code !== BLINK_D8_CODE && !window.confirm("Replace your code with the D8 blink sketch? You can undo this.")) return; commit({ ...docRef.current, code: BLINK_D8_CODE }); }}
        onStartAssessment={() => { setTab("challenges"); setActiveChallenge("led-d8-assess"); window.setTimeout(() => document.getElementById("challenge-led-d8-assess")?.scrollIntoView({ block: "start" }), 100); }}
        onFreshBench={() => { if (docRef.current.parts.length && !window.confirm("Start the experiment on an empty bench? Your current circuit stays in undo history.")) return; replaceDoc({ ...structuredClone(EMPTY_DOC), name: "LED on D8" }); expRef.current = { ledId: null, ok: false, lit: false, total: 0, faultAt: 0 }; setExpEvidence(EMPTY_EVIDENCE); }}
        onFocusPart={(id) => { setSelection({ parts: [id], wire: null }); }}
      /> : null}
      {tab === "code" ? <div>
        <p className={`studio-status ${runState}`} role="status">{runMessage}</p>
        {runState === "error" ? (diagnostics.length
          ? <details className="studio-error-details"><summary>Your code did not compile. Click a message to jump to the line.</summary><pre className="studio-error">{runMessage}</pre></details>
          : <pre className="studio-error" role="alert">{runMessage}</pre>) : null}
        <CodeEditor value={doc.code} diagnostics={diagnostics} onChange={(code) => save({ ...docRef.current, code })} />
        <UploadToUno code={doc.code} />
        <div className="inline" style={{ marginTop: 10 }}>
          <button type="button" className="btn" onClick={() => { if (window.confirm("Replace your code with a starter sketch generated from your wiring? You can undo this.")) commit({ ...docRef.current, code: starterCode(docRef.current) }); }}>Generate starter code from wiring</button>
        </div>
      </div> : null}
      {tab === "serial" ? <div>
        <div className="studio-segment" role="group" aria-label="Serial view">
          <button type="button" aria-pressed={serialView === "text"} className={serialView === "text" ? "chip active" : "chip"} onClick={() => setSerialView("text")}>Monitor</button>
          <button type="button" aria-pressed={serialView === "plot"} className={serialView === "plot" ? "chip active" : "chip"} onClick={() => setSerialView("plot")}>Plotter</button>
        </div>
        {serialView === "text"
          ? <div className="hw-log studio-serial" tabIndex={0} aria-label="Serial output">{serial || <span className="muted">Serial.print() output appears here while the simulation runs.</span>}</div>
          : seriesNames(plot).length
            ? <SerialChart points={plot} series={seriesNames(plot)} windowMs={20_000} label="Values printed by your sketch" />
            : <p className="small muted">Print numbers to graph them, for example <code>Serial.print(&quot;temp:&quot;); Serial.println(t);</code></p>}
        <form className="studio-serial-send" onSubmit={(e) => { e.preventDefault(); const input = e.currentTarget.elements.namedItem("serial-in") as HTMLInputElement; if (!input.value) return; simRef.current?.serialWrite(input.value); input.value = ""; }}>
          <label className="sr-only" htmlFor="serial-in">Send to the board</label>
          <input id="serial-in" name="serial-in" className="input" placeholder={running ? "Type and press Send (e.g. F)" : "Run the sketch to send text"} disabled={!running} autoComplete="off" maxLength={64} />
          <button type="submit" className="btn" disabled={!running}>Send</button>
        </form>
        <button type="button" className="kit-clear" onClick={() => { serialRef.current = ""; setSerial(""); plotRef.current = []; setPlot([]); }}>Clear</button>
      </div> : null}
      {tab === "check" ? <ConnectionCheck issues={issues} bench={benchWarnings} running={running} onFocus={(id) => { setSelection({ parts: [id], wire: null }); setTab("inspector"); }} /> : null}
      {tab === "challenges" ? <div className="studio-challenges">
        <p className="small muted">Design the circuit and write the code yourself. The test bench drives your inputs and measures your outputs, the way an engineer tests a real product.</p>
        {CHALLENGES.map((challenge) => {
          const result = results[challenge.id];
          const passed = Array.isArray(result) && result.every((c) => c.passed);
          return <details key={challenge.id} id={`challenge-${challenge.id}`} className="studio-challenge" open={activeChallenge === challenge.id}>
            <summary><span className={`badge ${passed ? "badge-green" : ""}`}>{passed ? "Passed" : challenge.level}</span> {challenge.title}</summary>
            <p>{challenge.brief}</p>
            <p className="small muted">Skills: {challenge.concepts.join(" · ")}</p>
            <ul className="studio-criteria">{challenge.criteria.map((c) => <li key={c}>{c}</li>)}</ul>
            <div className="studio-outcomes">{challenge.outcomes.map((o) => <span key={o} className="badge" title={LEARNING_OUTCOMES[o]}>{o}</span>)}<span className="small muted">{challenge.outcomes.map((o) => LEARNING_OUTCOMES[o]).join("; ")}</span></div>
            <div className="inline">
              {challenge.starter ? <button type="button" className="btn" onClick={() => loadStarter(challenge)}>Load the broken build</button> : null}
              <button type="button" className="btn btn-primary" disabled={result === "running"} onClick={() => void runChallenge(challenge)}>{result === "running" ? "Testing…" : "Run the test bench"}</button>
            </div>
            {saveNote[challenge.id] ? <p className="small muted" role="status">{saveNote[challenge.id]}</p> : null}
            {Array.isArray(result) ? <ul className="studio-results">{result.map((check) => <li key={check.label} className={check.passed ? "pass" : "fail"}>
              <span aria-hidden="true">{check.passed ? "✓" : "✗"}</span><span><strong>{check.label}</strong>{check.detail ? <small>{check.detail}</small> : null}</span>
            </li>)}</ul> : null}
          </details>;
        })}
      </div> : null}
    </div>
  </div>;

  const bottom = <div className="ms-bottom">
    <div className="inline"><strong className="small">Inputs and sensors</strong>
      <button type="button" className={showAnalyzer ? "btn btn-primary" : "btn"} aria-pressed={showAnalyzer} onClick={() => setShowAnalyzer((s) => !s)}>Logic analyzer</button></div>
    {showAnalyzer ? <LogicAnalyzer snapshot={analyzer} wiredPins={wiredPins} running={running} /> : null}
    {inputParts.length ? <div className="studio-controls" aria-label="Inputs and sensors">
      {inputParts.map((p) => <div key={p.id} className="studio-control">
        <strong>{partLabel(p)}</strong>
        {p.type === "button" ? <button type="button" className={pressed.has(p.id) ? "btn btn-primary" : "btn"} onPointerDown={() => setButton(p.id, true)} onPointerUp={() => setButton(p.id, false)} onPointerLeave={() => { if (pressedRef.current.has(p.id)) setButton(p.id, false); }}>{pressed.has(p.id) ? "Pressed" : "Hold to press"}</button> : null}
        {p.type === "switch" ? <button type="button" className="btn" onClick={() => setProp(p.id, "position", p.props.position === "b" ? "a" : "b")}>C ↔ {p.props.position === "b" ? "B" : "A"}</button> : null}
        {p.type === "potentiometer" ? <label><input type="range" min={0} max={1} step={0.01} value={Number(p.props.position ?? 0.5)} onChange={(e) => setProp(p.id, "position", Number(e.target.value))} /><span>{Math.round(Number(p.props.position ?? 0.5) * 100)}%</span></label> : null}
        {p.type === "light-sensor" ? <label><input type="range" min={0} max={1} step={0.01} value={Number(p.props.light ?? 0.6)} onChange={(e) => setProp(p.id, "light", Number(e.target.value))} /><span>{Math.round(Number(p.props.light ?? 0.6) * 1000)} lux</span></label> : null}
        {p.type === "temp-sensor" ? <label><input type="range" min={-10} max={60} step={1} value={Number(p.props.celsius ?? 24)} onChange={(e) => setProp(p.id, "celsius", Number(e.target.value))} /><span>{Number(p.props.celsius ?? 24)} °C</span></label> : null}
        {p.type === "ultrasonic" ? <label><input type="range" min={2} max={400} step={1} value={Number(p.props.distance ?? 60)} onChange={(e) => setProp(p.id, "distance", Number(e.target.value))} /><span>{Number(p.props.distance ?? 60)} cm</span></label> : null}
        {p.type === "pir" ? <button type="button" className={p.props.motion ? "btn btn-primary" : "btn"} onClick={() => setProp(p.id, "motion", !p.props.motion)}>{p.props.motion ? "Motion detected" : "No motion"}</button> : null}
        {p.type === "joystick" ? <>
          <label><input type="range" min={0} max={1} step={0.01} value={Number(p.props.x ?? 0.5)} onChange={(e) => setProp(p.id, "x", Number(e.target.value))} aria-label="Joystick X" /><span>X {Math.round((Number(p.props.x ?? 0.5) - 0.5) * 200)}%</span></label>
          <label><input type="range" min={0} max={1} step={0.01} value={Number(p.props.y ?? 0.5)} onChange={(e) => setProp(p.id, "y", Number(e.target.value))} aria-label="Joystick Y" /><span>Y {Math.round((Number(p.props.y ?? 0.5) - 0.5) * 200)}%</span></label>
          <button type="button" className={p.props.pressed ? "btn btn-primary" : "btn"} onPointerDown={() => setProp(p.id, "pressed", true)} onPointerUp={() => setProp(p.id, "pressed", false)} onPointerLeave={() => { if (p.props.pressed) setProp(p.id, "pressed", false); }}>{p.props.pressed ? "Pressed" : "Hold to press"}</button>
        </> : null}
        {p.type === "keypad" ? <div className="studio-keypad" role="group" aria-label="Keypad keys">
          {KEYPAD_KEYS.map((key) => <button key={key} type="button" className={p.props.key === key ? "btn btn-primary" : "btn"} aria-pressed={p.props.key === key}
            onPointerDown={() => setProp(p.id, "key", key)} onPointerUp={() => setProp(p.id, "key", "")} onPointerLeave={() => { if (docRef.current.parts.find((q) => q.id === p.id)?.props.key === key) setProp(p.id, "key", ""); }}>{key}</button>)}
        </div> : null}
        {p.type === "rotary-encoder" ? <>
          <button type="button" className="btn" aria-label="Turn anticlockwise one click" onClick={() => turnEncoder(p.id, -1)}>⟲ Left</button>
          <button type="button" className="btn" aria-label="Turn clockwise one click" onClick={() => turnEncoder(p.id, 1)}>Right ⟳</button>
          <button type="button" className={p.props.pressed ? "btn btn-primary" : "btn"} onPointerDown={() => setProp(p.id, "pressed", true)} onPointerUp={() => setProp(p.id, "pressed", false)} onPointerLeave={() => { if (p.props.pressed) setProp(p.id, "pressed", false); }}>{p.props.pressed ? "Pressed" : "Hold to press"}</button>
        </> : null}
        {[PART_BY_TYPE[p.type].control ?? []].flat().map((control) => {
          if (control.kind === "toggle") return <button key={control.prop} type="button" className={p.props[control.prop] ? "btn btn-primary" : "btn"} onClick={() => setProp(p.id, control.prop, !p.props[control.prop])}>{p.props[control.prop] ? control.on : control.off}</button>;
          const value = Number(p.props[control.prop] ?? control.min);
          return <label key={control.prop}><input type="range" min={control.min} max={control.max} step={control.step} value={value} aria-label={`${PART_BY_TYPE[p.type].name} ${control.prop}`} onChange={(e) => setProp(p.id, control.prop, Number(e.target.value))} /><span>{control.format(value)}</span></label>;
        })}
      </div>)}
    </div> : <p className="small muted">Add buttons, knobs or sensors and their controls appear here.</p>}
  </div>;

  // ---------- Canvas ----------

  const marquee = drag?.kind === "marquee" ? { x: Math.min(drag.start.x, drag.current.x), y: Math.min(drag.start.y, drag.current.y), w: Math.abs(drag.current.x - drag.start.x), h: Math.abs(drag.current.y - drag.start.y) } : null;
  const pendingPos = pending ? pinAt(pending.from) : null;

  const canvas = <div ref={wrapRef} className="ms-canvas-wrap" onKeyDown={onKeyDown} onDragOver={(e) => { if (e.dataTransfer.types.includes(PART_DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } }} onDrop={onDrop}>
    <svg
      ref={svgRef}
      className={`ms-canvas${pending ? " wiring" : ""}${drag?.kind === "pan" ? " panning" : ""}`}
      viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`}
      preserveAspectRatio="xMidYMid meet"
      role="application"
      aria-label={`Maker Studio workbench: ${doc.parts.length} parts, ${doc.wires.length} wires. Click a pin, then another pin, to connect them.`}
      aria-describedby="ms-hint"
      tabIndex={0}
      onPointerDown={onCanvasDown}
      onPointerMove={onCanvasMove}
      onPointerUp={onCanvasUp}
      onPointerCancel={onCanvasUp}
      onContextMenu={(e) => e.preventDefault()}
    >
      <defs>
        <pattern id="ms-grid" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r={0.9} fill="#d5dde6" /></pattern>
        <pattern id="ms-grid-major" width="80" height="80" patternUnits="userSpaceOnUse"><rect width="80" height="80" fill="url(#ms-grid)" /><path d="M80 0H0V80" fill="none" stroke="#e3e9ef" strokeWidth={1} /></pattern>
      </defs>
      <rect className="ms-bg" x={v.x} y={v.y} width={v.w} height={v.h} fill={scale < 2.5 ? "url(#ms-grid-major)" : "#f7f9fb"} />

      {/* Arduino Uno */}
      <g className="studio-uno" pointerEvents="none">
        <rect x={UNO.x} y={UNO.y} width={UNO.width} height={UNO.height} rx={10} fill="#0e7c8c" stroke="#095a66" strokeWidth={2} />
        <rect x={UNO.x - 14} y={UNO.y + 40} width={46} height={52} rx={3} fill="#c7ccd3" stroke="#6b7380" />
        <rect x={UNO.x - 8} y={UNO.y + 180} width={40} height={44} rx={4} fill="#1b1b1b" />
        <rect x={UNO.x + 150} y={UNO.y + 105} width={170} height={52} rx={3} fill="#1b1b1b" />
        <text x={UNO.x + 235} y={UNO.y + 136} textAnchor="middle" fontSize={11} fill="#c7ccd3" fontFamily="var(--ds-mono)">ATmega328P</text>
        <text x={UNO.x + 70} y={UNO.y + 150} fontSize={22} fontWeight={700} fill="#ffffff" fontFamily="var(--ds-font)">UNO</text>
        <circle cx={UNO.x + 120} cy={UNO.y + 60} r={6} fill={(live.snapshot?.duty[13] ?? 0) > 0.05 ? "#ffb020" : "#5b4a1e"} />
        <text x={UNO.x + 132} y={UNO.y + 64} fontSize={10} fill="#e8f0f8" fontFamily="var(--ds-mono)">L</text>
        <circle cx={UNO.x + 120} cy={UNO.y + 82} r={5} fill={running ? "#30d158" : "#1f4f2f"} />
        <text x={UNO.x + 132} y={UNO.y + 86} fontSize={10} fill="#e8f0f8" fontFamily="var(--ds-mono)">ON</text>
        <rect x={UNO.x + 124} y={UNO.y + 6} width={268} height={20} rx={2} fill="#1b1b1b" />
        <rect x={UNO.x + 142} y={UNO.y + UNO.height - 26} width={220} height={20} rx={2} fill="#1b1b1b" />
        {UNO_PINS.map((pin) => <text key={`l-${pin.id}`} x={pin.x} y={pin.y < UNO.y + 40 ? pin.y + 22 : pin.y - 14} textAnchor="middle" fontSize={8} fill="#e8f0f8" fontFamily="var(--ds-mono)">{pin.label}{PWM_PINS.has(pin.id) ? "~" : ""}</text>)}
      </g>

      {/* Breadboards first, so parts and wires sit on top of them. */}
      {[...partsForDraw.filter((p) => p.type === "breadboard"), ...partsForDraw.filter((p) => p.type !== "breadboard")].map((part) => {
        const def = PART_BY_TYPE[part.type];
        const isSelected = selection.parts.includes(part.id);
        const interactive = running && (part.type === "button" || part.type === "switch" || part.type === "keypad");
        const pv = views[part.id];
        const box = partBox(part);
        return <g key={part.id} className={`studio-part${isSelected ? " selected" : ""}`}
          data-part={part.id} data-brightness={pv?.brightness?.toFixed(2)} data-angle={pv?.angle} data-frequency={pv?.frequency ? Math.round(pv.frequency) : undefined} data-burnt={pv?.burnt ? "true" : undefined} data-overload={overload.get(part.id)}>
          {overload.has(part.id) ? <rect x={box.x - 5} y={box.y - 10} width={box.width + 10} height={box.height + 14} rx={7} className={`ms-overload ${overload.get(part.id)}`} vectorEffect="non-scaling-stroke" pointerEvents="none" /> : null}
          {isSelected ? <rect x={box.x - 8} y={box.y - 14} width={box.width + 16} height={box.height + 20} rx={8} fill="none" stroke="#0172e5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" /> : null}
          <g transform={partTransform(part)}
            className={interactive ? "studio-part-body interactive" : "studio-part-body"}
            onPointerDown={(event) => {
              if (pending) return;
              if (part.type === "button" && running) { event.stopPropagation(); setSelection({ parts: [part.id], wire: null }); setButton(part.id, true); (event.currentTarget as Element).setPointerCapture?.(event.pointerId); return; }
              if (part.type === "switch" && running) { event.stopPropagation(); setProp(part.id, "position", part.props.position === "b" ? "a" : "b"); return; }
              if (part.type === "keypad" && running) {
                event.stopPropagation();
                // The part's own coordinates, so the key grid lines up even when the keypad is rotated.
                const matrix = (event.currentTarget as SVGGraphicsElement).getScreenCTM()?.inverse();
                const local = matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix) : null;
                const key = local ? keypadKeyAt(local.x, local.y) : null;
                if (key) { setProp(part.id, "key", key); (event.currentTarget as Element).setPointerCapture?.(event.pointerId); }
                return;
              }
              startPartDrag(event, part);
            }}
            onPointerUp={() => {
              if (part.type === "button" && pressedRef.current.has(part.id)) setButton(part.id, false);
              if (part.type === "keypad" && docRef.current.parts.find((q) => q.id === part.id)?.props.key) setProp(part.id, "key", "");
            }}
            onDoubleClick={() => { if (part.type === "switch" && !running) editProp(part.id, "position", part.props.position === "b" ? "a" : "b"); }}
          >
            <rect x={0} y={0} width={def.width} height={def.height} fill="transparent" />
            <PartArt part={part} view={views[part.id]} pressed={pressed.has(part.id)} />
          </g>
        </g>;
      })}

      {/* Wires */}
      {doc.wires.map(renderWire)}

      {/* Pins on top so they are always clickable. */}
      {pins.map(({ endpoint, x, y }) => {
        const [owner, pinId] = endpoint.split(":");
        const isUno = owner === "uno";
        const part = isUno ? null : partsForDraw.find((p) => p.id === owner)!;
        const isHole = part?.type === "breadboard";
        const pinDef = part && !isHole ? PART_BY_TYPE[part.type].pins.find((p) => p.id === pinId) : null;
        const highlighted = sameNet(endpoint) && (highlightNet !== null);
        const label = isUno ? `Arduino pin ${UNO_PINS.find((p) => p.id === pinId)?.label}` : endpointLabel(doc, endpoint);
        return <g key={endpoint} className={`studio-pin${isUno ? "" : " part"}${isHole ? " hole" : ""}${pending?.from === endpoint ? " pending" : ""}${snapTarget?.endpoint === endpoint || endpointTarget?.endpoint === endpoint ? " snap" : ""}${highlighted ? " net" : ""}${insertedHoles.has(endpoint) ? " filled" : ""}`}
          role="button" tabIndex={isHole ? -1 : 0} aria-label={`${label}${meterOn ? `: place ${placing} probe` : pending ? (pending.from === endpoint ? " (wire start)" : ": connect here") : ": start a wire"}`}
          data-endpoint={endpoint}
          onPointerEnter={() => setHover(endpoint)} onPointerLeave={() => setHover((h) => (h === endpoint ? null : h))}
          onPointerDown={(event) => { if (event.button !== 0 && event.pointerType === "mouse") return; event.stopPropagation(); clickPin(endpoint); }}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); clickPin(endpoint); } }}>
          <circle cx={x} cy={y} r={isHole ? 5 : 8} className="studio-pin-hit" />
          {isHole ? (highlighted ? <rect x={x - 3} y={y - 3} width={6} height={6} rx={1} className="ms-hole-net" /> : null)
            : isUno ? <rect x={x - 4} y={y - 4} width={8} height={8} rx={1.5} className="studio-pin-dot" />
              : <circle cx={x} cy={y} r={3.5} className="studio-pin-dot" />}
          {pinDef?.label && scale < 1.3 && !isHole && part && (part.rot ?? 0) === 0 && pinDef.y >= PART_BY_TYPE[part.type].height ? <text x={x} y={y + 14} textAnchor="middle" className="studio-pin-label">{pinDef.label}</text> : null}
        </g>;
      })}

      {meterOn ? (["red", "black"] as const).map((c) => {
        const at = pins.find((q) => q.endpoint === probes[c]);
        return at ? <g key={c} className={`ms-probe ${c}`} pointerEvents="none" data-testid={`ms-probe-${c}`}>
          <circle cx={at.x} cy={at.y} r={7 * Math.max(1, scale)} />
          <text x={at.x} y={at.y - 11 * Math.max(1, scale)} textAnchor="middle">{c === "red" ? "+" : "−"}</text>
        </g> : null;
      }) : null}
      {pending && pendingPos && cursor ? <path d={wirePath(pendingPos, snapTarget ?? cursor, pinDirection(pending.from, partsForDraw), { x: 0, y: 0 }, prefs.route, pending.points)} stroke={prefs.colour === "auto" ? "#1f6fd1" : wireHex(prefs.colour)} strokeWidth={strokeW} strokeDasharray={`${6 * scale} ${5 * scale}`} fill="none" pointerEvents="none" strokeLinecap="round" /> : null}
      {pending?.points.map((q, i) => <circle key={i} cx={q.x} cy={q.y} r={handleR * 0.8} className="ms-handle" pointerEvents="none" />)}
      {snapTarget ? <circle cx={snapTarget.x} cy={snapTarget.y} r={10 * scale} className="ms-snap-ring" pointerEvents="none" /> : null}
      {marquee ? <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} className="ms-marquee" pointerEvents="none" /> : null}
      {hover && !drag ? tooltipFor(hover) : null}
    </svg>
    <div id="ms-hint" className="ms-hint" aria-live="polite">{note || hint}</div>
  </div>;

  return <WorkspaceShell
    id="maker-studio"
    label="Maker Studio workspace"
    title={title}
    toolbar={toolbar}
    left={{ title: "Components", content: <PartLibrary query={query} onQuery={setQuery} recent={recent} onAdd={(t) => addPart(t)} featured={vbDef ? [...new Set(vbDef.parts.map((x) => x.type))] : undefined} featuredTitle={vbDef ? `Parts for: ${vbDef.title}` : undefined} />, defaultSize: 230, min: 180, max: 420 }}
    right={{ title: "Properties", content: right, defaultSize: 380, min: 280, max: 720 }}
    bottom={{ title: "Inputs & instruments", content: bottom, defaultSize: 220, min: 120, max: 520 }}
  >
    {prefs.view3d ? <div className="ms-canvas-wrap" onKeyDown={onKeyDown} tabIndex={-1}>
      <StudioBench3D
        doc={doc}
        views={views}
        l13={live.snapshot?.duty[13] ?? 0}
        running={running}
        selectedParts={selection.parts}
        selectedWire={selection.wire}
        pending={pending?.from ?? null}
        highlight={benchHighlight}
        onClickPin={clickPin}
        onSelect={select3d}
        onMovePart={movePartTo}
        onNoWebgl={() => setPrefs({ view3d: false })}
      />
    </div> : canvas}
  </WorkspaceShell>;
}
