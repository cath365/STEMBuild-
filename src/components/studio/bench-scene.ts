// Maker Studio 3D bench: the same StudioDoc the 2D canvas edits, drawn in 3D at real size.
// One electrical model, two views: parts, breadboard holes and wires come from the doc; the
// Arduino Uno R3 is drawn to its published dimensions (68.58 × 53.34 mm, headers on the 0.1" grid,
// with the 0.16" offset between D7 and D8); LEDs light from the running AVR simulation.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { BAND, BLACK, GOLD, TIN, box, clearGroup, cyl, disposeTree, lowPowerGraphics, mat, textTexture, topLabel } from "@/components/three/primitives";
import { BB_COLUMNS, BB_RAILS, BB_ROWS_BOTTOM, BB_ROWS_TOP, BREADBOARD_SIZE, columnX, rowY } from "@/lib/studio/breadboard";
import { insertedLegs, type PartView, type PlacedPart, type StudioDoc } from "@/lib/studio/circuit";
import { LED_COLOURS, PART_BY_TYPE, UNO, pinPosition, type LedColour } from "@/lib/studio/parts";

/** Canvas pixels to millimetres: the breadboard's 16 px hole pitch is the real 2.54 mm. */
export const MM_PER_PX = 2.54 / 16;
const CX = UNO.x + UNO.width / 2, CZ = UNO.y + UNO.height / 2;
export const to3D = (x: number, y: number) => ({ x: (x - CX) * MM_PER_PX, z: (y - CZ) * MM_PER_PX });
export const to2D = (x: number, z: number) => ({ x: x / MM_PER_PX + CX, y: z / MM_PER_PX + CZ });

// ---------- Arduino Uno R3 geometry (mils from the board's lower-left corner) ----------

const UNO_W = 68.58, UNO_D = 53.34, PCB_T = 1.6, UNO_STANDOFF = 3, HEADER_H = 8.5;
const UNO_TOP = UNO_STANDOFF + PCB_T;
const mil = (x: number, y: number) => ({ x: x * 0.0254 - UNO_W / 2, z: UNO_D / 2 - y * 0.0254 });
/** Every header position on a real Uno R3. id = Maker Studio pin id, or null for pins the studio does not wire. */
const UNO_HEADER: { id: string | null; label: string; x: number; y: number }[] = [
  { id: null, label: "SCL", x: 840, y: 2000 }, { id: null, label: "SDA", x: 940, y: 2000 }, { id: null, label: "AREF", x: 1040, y: 2000 },
  { id: "GND_T", label: "GND", x: 1140, y: 2000 },
  ...["D13", "D12", "D11", "D10", "D9", "D8"].map((id, i) => ({ id, label: id.slice(1), x: 1240 + i * 100, y: 2000 })),
  ...["D7", "D6", "D5", "D4", "D3", "D2", "D1", "D0"].map((id, i) => ({ id, label: id.slice(1), x: 1900 + i * 100, y: 2000 })),
  { id: null, label: "NC", x: 1040, y: 100 }, { id: null, label: "IOREF", x: 1140, y: 100 }, { id: null, label: "RESET", x: 1240, y: 100 },
  { id: "3V3", label: "3.3V", x: 1340, y: 100 }, { id: "5V", label: "5V", x: 1440, y: 100 }, { id: "GND_B1", label: "GND", x: 1540, y: 100 }, { id: "GND_B2", label: "GND", x: 1640, y: 100 }, { id: null, label: "VIN", x: 1740, y: 100 },
  ...["A0", "A1", "A2", "A3", "A4", "A5"].map((id, i) => ({ id, label: id, x: 2000 + i * 100, y: 100 })),
];
const UNO_PIN_3D = new Map(UNO_HEADER.filter((p) => p.id).map((p) => [p.id!, mil(p.x, p.y)]));
const PWM = new Set(["D3", "D5", "D6", "D9", "D10", "D11"]);

// ---------- breadboard geometry ----------

const BB_H = 8.5;
const BB_W = BREADBOARD_SIZE.width * MM_PER_PX, BB_D = BREADBOARD_SIZE.height * MM_PER_PX;

export type BenchTarget = { kind: "part" | "wire" | "pin"; id: string };
export type BenchProps = {
  doc: StudioDoc;
  views: Record<string, PartView>;
  /** D13 duty, for the Uno's on-board L LED. */
  l13: number;
  running: boolean;
  selectedParts: string[];
  selectedWire: string | null;
  pending: string | null;
  /** Endpoints to highlight (guided steps: "find D8 and GND"). */
  highlight: string[];
  labels: boolean;
};
export type BenchEvents = {
  hover: (t: BenchTarget | null, label: string) => void;
  clickPin: (endpoint: string) => void;
  select: (t: BenchTarget | null) => void;
  /** A part dragged in 3D to a new canvas position (top-left corner, canvas pixels). */
  movePart: (id: string, x: number, y: number) => void;
};

/** Standard 4-band colours for a resistor value. */
export function resistorBands(ohms: number): string[] {
  const names = ["black", "brown", "red", "orange", "yellow", "green", "blue", "violet", "grey", "white"];
  const exp = Math.max(0, Math.floor(Math.log10(Math.max(10, ohms))) - 1);
  const digits = String(Math.round(ohms / 10 ** exp)).padStart(2, "0").slice(0, 2);
  return [names[Number(digits[0])], names[Number(digits[1])], names[exp] ?? "black", "gold"];
}
const BAND_HEX: Record<string, string> = { ...BAND, violet: "#7b3fbf", grey: "#8a8f96", white: "#f2f2f2" };
const WIRE_HEX: Record<string, string> = { red: "#d32f2f", black: "#1f2933", blue: "#1f6fd1", green: "#2e8b57", yellow: "#d4a800", orange: "#ef7d1a", purple: "#7e3fb8", white: "#e8edf2" };
const wireHex = (c: string) => (c.startsWith("#") ? c : WIRE_HEX[c] ?? WIRE_HEX.blue);

// ---------- models ----------

function unoModel() {
  const g = new THREE.Group();
  const holes = [mil(550, 100), mil(600, 2000), mil(2600, 1400), mil(2600, 300)];
  const shape = new THREE.Shape();
  const w = UNO_W / 2, d = UNO_D / 2;
  // The Uno's outline: square corners, with the bevelled corner at the upper right.
  shape.moveTo(-w, -d); shape.lineTo(w - 2.5, -d); shape.lineTo(w, -d + 2.5); shape.lineTo(w, d); shape.lineTo(-w, d); shape.lineTo(-w, -d);
  for (const h of holes) { const p = new THREE.Path(); p.absarc(h.x, -h.z, 1.6, 0, Math.PI * 2, true); shape.holes.push(p); }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: PCB_T, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  const pcb = new THREE.Mesh(geo, mat("#0f7a8c", { rough: 0.55 }));
  pcb.position.y = UNO_STANDOFF;
  g.add(pcb);
  // Silkscreen: header legends, the board name and pin numbers.
  const S = 10, c = document.createElement("canvas");
  c.width = Math.round(UNO_W * S); c.height = Math.round(UNO_D * S);
  const x2 = c.getContext("2d")!;
  const px = (x: number) => (x + UNO_W / 2) * S, pz = (z: number) => (z + UNO_D / 2) * S;
  x2.fillStyle = "#f4f8f8"; x2.strokeStyle = "#f4f8f8"; x2.textAlign = "center"; x2.textBaseline = "middle";
  for (const p of UNO_HEADER) {
    const q = mil(p.x, p.y);
    x2.font = `700 ${1.3 * S}px system-ui`;
    x2.fillText(p.label + (p.id && PWM.has(p.id) ? "~" : ""), px(q.x), pz(q.z) + (p.y > 1000 ? 3.6 : -3.6) * S);
  }
  x2.font = `800 ${3.2 * S}px system-ui`; x2.fillText("UNO", px(-4), pz(4));
  x2.font = `700 ${1.6 * S}px system-ui`; x2.fillText("DIGITAL (PWM~)", px(12), pz(-17));
  x2.fillText("POWER", px(-1), pz(17.5)); x2.fillText("ANALOG IN", px(23), pz(17.5));
  x2.font = `600 ${1.4 * S}px system-ui`; x2.fillText("L", px(-4.5), pz(-12)); x2.fillText("ON", px(28), pz(-6));
  for (const h of holes) { x2.lineWidth = 0.6 * S; x2.strokeStyle = "#d8b45a"; x2.beginPath(); x2.arc(px(h.x), pz(h.z), 2.4 * S, 0, Math.PI * 2); x2.stroke(); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const silk = new THREE.Mesh(new THREE.PlaneGeometry(UNO_W, UNO_D), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6 }));
  silk.rotation.x = -Math.PI / 2; silk.position.y = UNO_TOP + 0.02;
  g.add(silk);
  // Rubber feet / standoffs.
  for (const h of holes) g.add(cyl(2.2, UNO_STANDOFF, mat("#2a2d33"), h.x, 0, h.z));
  // Female headers (two digital, power, analogue): black plastic with a dark socket at every pin.
  const header = (fromMil: number, n: number, yMil: number) => {
    const a = mil(fromMil, yMil), len = n * 2.54;
    g.add(box(len, HEADER_H, 2.54, BLACK(), a.x + len / 2 - 1.27, UNO_TOP, a.z));
    for (let i = 0; i < n; i++) g.add(box(1, 0.05, 1, mat("#000"), a.x + i * 2.54, UNO_TOP + HEADER_H, a.z));
  };
  header(840, 10, 2000); header(1900, 8, 2000); header(1040, 8, 100); header(2000, 6, 100);
  // USB-B, DC jack, chips, crystal, reset button, ICSP, regulator, capacitors.
  g.add(box(16, 11, 12, mat("#b9bfc7", { metal: 0.75, rough: 0.3 }), -UNO_W / 2 + 8 - 6.2, UNO_TOP, mil(0, 1500).z));
  g.add(box(14, 11, 9, BLACK(), -UNO_W / 2 + 7 - 1.8, UNO_TOP, mil(0, 450).z), cyl(3.1, 0.5, mat("#050505"), -UNO_W / 2 - 1.85, UNO_TOP + 6.5, mil(0, 450).z, "x"));
  const dip = new THREE.Group();
  dip.position.set(mil(2000, 750).x, UNO_TOP, mil(2000, 750).z);
  dip.add(box(36, 3, 10, BLACK()), box(35.6, 3.4, 7.2, mat("#121316"), 0, 3, 0), topLabel("ATMEGA328P-PU", 26, 3.6, 6.4));
  for (let i = 0; i < 14; i++) for (const s of [-1, 1]) dip.add(box(0.5, 2.6, 1, TIN(), -16.51 + i * 2.54, 0.6, s * 3.75));
  dip.add(cyl(1.1, 0.3, mat("#050505"), -17.6, 6.4, 0));
  g.add(dip);
  g.add(box(7, 1, 7, BLACK(), mil(950, 1450).x, UNO_TOP, mil(950, 1450).z), topLabel("16U2", 5, 2, UNO_TOP + 1, "#9aa2ab").translateX(mil(950, 1450).x).translateZ(mil(950, 1450).z));
  g.add(box(11, 3.6, 4.4, TIN(), mil(1500, 1150).x, UNO_TOP, mil(1500, 1150).z));
  g.add(box(6, 3, 6, TIN(), mil(380, 1900).x, UNO_TOP, mil(380, 1900).z), cyl(1.5, 1, mat("#2b2f35"), mil(380, 1900).x, UNO_TOP + 3, mil(380, 1900).z));
  const icsp = mil(2550, 1050);
  g.add(box(5.08, 2.5, 7.62, BLACK(), icsp.x, UNO_TOP, icsp.z));
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) g.add(box(0.64, 8.5, 0.64, GOLD(), icsp.x + s * 1.27, UNO_TOP, icsp.z - 2.54 + i * 2.54));
  g.add(box(6.5, 2.3, 6.5, BLACK(), mil(650, 300).x + 9, UNO_TOP, mil(650, 300).z), box(6.5, 0.4, 2, TIN(), mil(650, 300).x + 9, UNO_TOP, mil(650, 300).z - 4.3));
  for (const [x, y] of [[400, 750], [650, 750]] as const) g.add(cyl(3.2, 7, mat("#1d3c8f", { rough: 0.4 }), mil(x, y).x + 8, UNO_TOP, mil(x, y).z));
  // On-board LEDs: L (D13), TX, RX, ON.
  const led = (x: number, y: number) => { const m = mat("#4a3a10", { emissive: "#000000" }); g.add(box(1.6, 0.7, 0.8, m, mil(x, y).x, UNO_TOP, mil(x, y).z)); return m; };
  g.userData.lLed = led(1180, 1530);
  led(1180, 1380); led(1180, 1300);
  g.userData.onLed = led(2580, 1250);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

function breadboardModel(split: boolean) {
  const g = new THREE.Group();
  // Local frame: the part's top-left corner at the origin, x right, z down the canvas.
  const body = box(BB_W, BB_H, BB_D, mat("#f2f0ea", { rough: 0.8 }), BB_W / 2, 0, BB_D / 2);
  g.add(body);
  const S = 12, c = document.createElement("canvas");
  c.width = Math.round(BB_W * S); c.height = Math.round(BB_D * S);
  const x = c.getContext("2d")!;
  x.fillStyle = "#f2f0ea"; x.fillRect(0, 0, c.width, c.height);
  const k = MM_PER_PX * S;
  // Centre channel.
  x.fillStyle = "#d7d3c8"; x.fillRect(0, (rowY("e") + 12) * k, c.width, (rowY("f") - rowY("e") - 24) * k);
  // Rail stripes.
  for (const r of BB_RAILS) {
    x.strokeStyle = r.polarity === "+" ? "#d32f2f" : "#1f5fd1"; x.lineWidth = 0.4 * S;
    const yy = (r.y + (r.id.endsWith("p") ? (r.id.startsWith("t") ? -7 : 7) : r.id.startsWith("t") ? 7 : -7)) * k;
    if (split) { x.beginPath(); x.moveTo(10 * k, yy); x.lineTo(columnX(16) * k - 10 * k, yy); x.moveTo(columnX(17) * k - 6 * k, yy); x.lineTo(c.width - 10 * k, yy); x.stroke(); }
    else { x.beginPath(); x.moveTo(10 * k, yy); x.lineTo(c.width - 10 * k, yy); x.stroke(); }
  }
  // Holes.
  const hole = (hx: number, hy: number) => { x.fillStyle = "#3b3a37"; x.fillRect((hx - 3.5) * k, (hy - 3.5) * k, 7 * k, 7 * k); };
  for (const pin of PART_BY_TYPE.breadboard.pins) hole(pin.x, pin.y);
  // Row letters and column numbers.
  x.fillStyle = "#7d7a72"; x.font = `600 ${1.5 * S}px system-ui`; x.textAlign = "center"; x.textBaseline = "middle";
  for (const r of [...BB_ROWS_TOP, ...BB_ROWS_BOTTOM]) { x.fillText(r, 9 * k, rowY(r) * k); x.fillText(r, c.width - 9 * k, rowY(r) * k); }
  for (let col = 1; col <= BB_COLUMNS; col += col === 1 ? 4 : 5) { x.fillText(String(col), columnX(col) * k, (rowY("a") - 11) * k); x.fillText(String(col), columnX(col) * k, (rowY("j") + 11) * k); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const top = new THREE.Mesh(new THREE.PlaneGeometry(BB_W, BB_D), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }));
  top.rotation.x = -Math.PI / 2; top.position.set(BB_W / 2, BB_H + 0.02, BB_D / 2);
  g.add(top);
  g.userData.top = top;
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/** A part at its leg positions (world mm). Legs end at `legY`; the body sits above. */
type Made = { group: THREE.Group; lens?: THREE.MeshPhysicalMaterial; update?: (v: PartView) => boolean };

/** Upright module PCB standing on its pin row (as plugged into a breadboard), facing the viewer. */
function uprightPcb(g: THREE.Group, local: { x: number; z: number }[], w: number, h: number, colour: string, lift = 2.5) {
  const pcb = box(w, h, 1.6, mat(colour, { rough: 0.5 }), 0, lift, 0);
  g.add(pcb);
  for (const p of local) { g.add(cyl(0.32, lift + 3, GOLD(), p.x, -2.5, p.z)); g.add(box(2.5, 2.5, 2.5, BLACK(), p.x, lift - 2.5, p.z)); }
  return lift;
}

/** Realistic models of the modules the reference projects use. */
function moduleModel(part: PlacedPart, local: { x: number; z: number }[]): Made | null {
  const g = new THREE.Group();
  const span = local.length > 1 ? Math.max(...local.map((p) => p.x)) - Math.min(...local.map((p) => p.x)) : 0;
  const done = (m: Made) => { m.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; }); return m; };
  switch (part.type) {
    case "ultrasonic": {
      const y = uprightPcb(g, local, 45, 20, "#1f4fa8");
      for (const x of [-13, 13]) { g.add(cyl(8, 12, TIN(), x, y + 10, 6.8, "z")); g.add(cyl(6.6, 0.4, mat("#30343a", { rough: 0.95 }), x, y + 10, 12.9, "z")); }
      g.add(box(5, 3, 2.4, TIN(), 0, y + 14, 1.6), topLabel("HC-SR04", 10, 2.5, 0).translateY(y + 3).rotateX(Math.PI / 2).translateY(0.9));
      return done({ group: g });
    }
    case "dht22": {
      const y = uprightPcb(g, local, 15.5, 24, "#1f4fa8");
      const dht11 = part.props.model === "DHT11";
      g.add(box(15, 19.5, 7.5, mat(dht11 ? "#2b6cc4" : "#f2f2ee", { rough: 0.8 }), 0, y + 4, 4.6));
      for (let r = 0; r < 5; r++) for (let c = 0; c < 4; c++) g.add(box(2, 1.4, 0.4, mat(dht11 ? "#163f7a" : "#a4a9ae"), -4.8 + c * 3.2, y + 6 + r * 3.2, 8.5));
      return done({ group: g });
    }
    case "light-sensor": {
      const y = uprightPcb(g, local, Math.max(14, span + 6), 32, "#14161a");
      g.add(cyl(2.5, 2, mat("#c96b2b"), 0, y + 28, 1.8, "z"));
      g.add(box(6.5, 6.5, 4.5, mat("#2b6cc4"), 0, y + 14, 3), cyl(1.3, 1.4, mat("#e8e8e8"), 0, y + 17.25, 5.9, "z"));
      return done({ group: g });
    }
    case "lcd1602": {
      const y = uprightPcb(g, local, 80, 36, "#1d7a3a");
      g.add(box(71, 24, 6.5, mat("#121417", { metal: 0.3, rough: 0.4 }), 0, y + 6, 4));
      const tex = textTexture(["", ""], 512, 128, { bg: "#2f6fb8" });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(64.5, 16), new THREE.MeshBasicMaterial({ map: tex }));
      screen.position.set(0, y + 18, 7.3);
      g.add(screen);
      // PCF8574 I²C backpack on the back.
      g.add(box(42, 19, 1.6, mat("#1c1f24"), 0, y + 9, -2.6));
      let last = "";
      return done({ group: g, update: (v) => {
        const lines = v.backlight === false ? ["", ""] : (v.lines ?? ["", ""]);
        const key = lines.join("|") + v.backlight;
        if (key === last) return false;
        last = key;
        const m = screen.material as THREE.MeshBasicMaterial;
        m.map?.dispose();
        m.map = textTexture(lines.slice(0, 2).map((l) => l.padEnd(16, " ")), 512, 128, { bg: v.backlight === false ? "#1e3554" : "#2f6fb8", fg: "#e9f3ff", align: "left", font: 48, mono: true });
        m.needsUpdate = true;
        return true;
      } });
    }
    case "oled": {
      const y = uprightPcb(g, local, 27, 27, "#183e8a");
      g.add(box(26, 15, 1.4, mat("#050607", { rough: 0.15, metal: 0.2 }), 0, y + 7, 1.4));
      const glow = mat("#000000", { emissive: "#000000" });
      g.add(box(23, 11.5, 0.2, glow, 0, y + 8.75, 2.2));
      return done({ group: g, update: (v) => { const on = Boolean(v.screen || v.powered); if ((glow.emissive.getHex() !== 0) === on) return false; glow.emissive.set(on ? "#1b6fa8" : "#000000"); glow.emissiveIntensity = 0.6; return true; } });
    }
    case "relay": {
      const pcb = box(26, 1.6, 50, mat("#1f4fa8"), 0, 8, -24);
      g.add(pcb);
      for (const p of local) g.add(cyl(0.32, 10, GOLD(), p.x, -2, p.z), box(2.5, 2.5, 2.5, BLACK(), p.x, 5.5, p.z));
      g.add(box(19, 15.5, 15.5, mat("#1e58c9", { rough: 0.4 }), 0, 9.6, -24), topLabel("SRD-05VDC-SL-C", 16, 3, 25.2, "#f2f4f8").translateZ(-24));
      g.add(box(15, 10, 7.5, mat("#1f8f4a"), 0, 9.6, -45), box(15.2, 2, 2, TIN(), 0, 19.6, -45));
      const led = mat("#5a1010", { emissive: "#000000" });
      g.add(box(1.6, 1, 1, led, 8, 9.6, -6));
      return done({ group: g, update: (v) => { const on = v.direction === 1; if ((led.emissive.getHex() !== 0) === on) return false; led.emissive.set(on ? "#ff2020" : "#000000"); led.emissiveIntensity = 1.6; return true; } });
    }
    case "servo": {
      // The 3-way plug on the pin row; the SG90 stands behind it on the bench.
      g.add(box(Math.max(7.6, span + 3), 2.6, 14, BLACK(), 0, 0, -6));
      ["#5b3a1e", "#c62828", "#f28c13"].forEach((c, i) => { const x = local[i]?.x ?? 0; const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(x, 1.3, -13), new THREE.Vector3(x * 0.5, 6, -24), new THREE.Vector3(0, 10, -34)]); g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.5, 6, false), mat(c))); });
      const body = new THREE.Group();
      body.position.set(0, 0, -44);
      const blue = mat("#2f7fd8", { rough: 0.4 });
      body.add(box(23, 22.5, 12.2, blue), box(32, 2.5, 12.2, blue, 0, 15.5, 0), cyl(5.8, 4, blue, 5.9, 22.5, 0));
      const horn = new THREE.Group();
      horn.position.set(5.9, 27.5, 0);
      horn.add(cyl(3, 1.5, mat("#f1f1f1")), box(18, 1.5, 4, mat("#f1f1f1"), 7, 0, 0));
      body.add(horn);
      g.add(body);
      return done({ group: g, update: (v) => { if (v.angle === undefined) return false; const goal = ((v.angle - 90) * Math.PI) / 180; if (Math.abs(horn.rotation.y - goal) < 0.001) return false; horn.rotation.y = goal; return true; } });
    }
    case "battery": {
      const holder = new THREE.Group();
      holder.position.set(0, 0, -36);
      holder.add(box(62, 3, 58, BLACK()));
      for (let i = 0; i < 4; i++) { holder.add(cyl(7.2, 50, mat(i % 2 ? "#c9a227" : "#1c1c1c", { metal: 0.4, rough: 0.4 }), -21 + i * 14, 8, 0, "z")); holder.add(cyl(2.4, 1.5, TIN(), -21 + i * 14, 8, i % 2 ? 25.6 : -25.6, "z")); }
      g.add(holder);
      local.forEach((p, i) => { const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(p.x, 1, p.z), new THREE.Vector3(p.x, 6, p.z - 6), new THREE.Vector3(p.x * 0.4, 5, -6)]); g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.6, 6, false), mat(i === 0 ? "#d32f2f" : "#1f2933"))); g.add(cyl(0.32, 4, GOLD(), p.x, -2, p.z)); });
      g.add(topLabel(`${part.props.volts ?? 6} V (4×AA)`, 30, 6, 3.1, "#f2f2f2").translateZ(-36));
      return done({ group: g });
    }
    case "active-buzzer": case "buzzer": {
      for (const p of local) g.add(cyl(0.3, 5, TIN(), p.x, -2, p.z));
      const body = new THREE.Group();
      body.add(cyl(6, 9.5, BLACK(), 0, 0.5, 0), cyl(1, 0.2, mat("#000"), 0, 10, 0));
      if (part.type === "active-buzzer") body.add(topLabel("+", 3, 3, 10, "#f5f5f5").translateX(-3.4));
      g.add(body);
      return done({ group: g, update: (v) => { const on = (v.brightness ?? 0) > 0.4 || (v.frequency ?? 0) > 0; const s = on ? 1.03 : 1; if (body.scale.x === s) return false; body.scale.setScalar(s); return true; } });
    }
    case "button": {
      for (const p of local) g.add(cyl(0.3, 4, TIN(), p.x, -2, p.z));
      g.add(box(6, 3.4, 6, BLACK()), box(6.2, 0.3, 6.2, TIN(), 0, 3.4, 0), cyl(1.8, 1.6, mat("#6c7480"), 0, 3.7, 0));
      return done({ group: g });
    }
    case "potentiometer": {
      for (const p of local) g.add(cyl(0.35, 5, TIN(), p.x, -2, p.z));
      g.add(box(Math.max(10, span + 3), 9.5, 5, mat("#1f5fbf"), 0, 0.5, 0), cyl(3.5, 7, mat("#c8ccd2", { metal: 0.6 }), 0, 4.5, 4.5, "z"), cyl(6, 9, mat("#1f2328"), 0, 4.5, 12.5, "z"));
      return done({ group: g });
    }
    default: return null;
  }
}

function partModel(part: PlacedPart, legs: { x: number; z: number }[], legY: number): Made {
  const g = new THREE.Group();
  const def = PART_BY_TYPE[part.type];
  const cx = legs.reduce((s, p) => s + p.x, 0) / legs.length, cz = legs.reduce((s, p) => s + p.z, 0) / legs.length;
  g.position.set(cx, legY, cz);
  const local = legs.map((p) => ({ x: p.x - cx, z: p.z - cz }));
  if (part.type === "led") {
    const colour = (LED_COLOURS[(part.props.colour as LedColour) ?? "red"] ?? LED_COLOURS.red).hex;
    const lens = new THREE.MeshPhysicalMaterial({ color: colour, transparent: true, opacity: 0.75, roughness: 0.12, emissive: "#000000" });
    const lead = TIN();
    // Anode (long leg, with the bend) and cathode legs into their holes.
    local.forEach((p, i) => g.add(cyl(0.25, 5 + (i === 0 ? 1 : 0), lead, p.x, -2, p.z)));
    const dir = local.length > 1 ? Math.atan2(local[1].z - local[0].z, local[1].x - local[0].x) : 0;
    const head = new THREE.Group();
    head.rotation.y = -dir;
    head.position.y = 3;
    head.add(cyl(2.9, 1, lens, 0, 0, 0), cyl(2.5, 5.2, lens, 0, 1, 0));
    const dome = new THREE.Mesh(new THREE.SphereGeometry(2.5, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), lens);
    dome.position.y = 6.2; head.add(dome);
    // The flat on the rim marks the cathode.
    head.add(box(0.5, 1, 5.8, mat("#d9dde3", { opacity: 0.4 }), 2.85, 0, 0));
    g.add(head);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    return { group: g, lens };
  }
  if (part.type === "resistor" && local.length === 2) {
    const [a, b] = local;
    const len = Math.hypot(b.x - a.x, b.z - a.z), ang = Math.atan2(b.z - a.z, b.x - a.x);
    const body = new THREE.Group();
    body.rotation.y = -ang;
    const lead = TIN();
    body.add(cyl(0.25, len, lead, 0, 2.2, 0, "x"));
    body.add(cyl(0.25, 4.4, lead, -len / 2, -2.2, 0), cyl(0.25, 4.4, lead, len / 2, -2.2, 0));
    body.add(cyl(1.2, 6.3, mat("#d9c59b", { rough: 0.6 }), 0, 2.2, 0, "x"));
    resistorBands(Number(part.props.ohms ?? 220)).forEach((c, i) => body.add(cyl(1.25, 0.55, mat(BAND_HEX[c] ?? "#888"), -2.3 + i * 1.3 + (i === 3 ? 0.7 : 0), 2.2, 0, "x")));
    g.add(body);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    return { group: g };
  }
  const realModule = moduleModel(part, local);
  if (realModule) { realModule.group.position.copy(g.position); return realModule; }
  // Other parts: a simplified, correctly sized module with its pins (marked as simplified in the UI).
  const w = def.width * MM_PER_PX, d = def.height * MM_PER_PX;
  const rot = ((part.rot ?? 0) * Math.PI) / 180;
  const body = new THREE.Group();
  body.rotation.y = -rot;
  const colour = def.category === "Sensors" ? "#1f4fa8" : def.category === "Motion" ? "#2f7fd8" : def.category === "Inputs" ? "#2b2f35" : def.category === "Displays" ? "#183e8a" : "#3a3f46";
  body.add(box(w * 0.9, 1.6, d * 0.6, mat(colour), 0, 6, -d * 0.1));
  const lbl = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.85, Math.min(d * 0.5, 6)), new THREE.MeshBasicMaterial({ map: textTexture([def.name], 512, 96, { fg: "#f2f5f8" }), transparent: true }));
  lbl.rotation.x = -Math.PI / 2; lbl.position.set(0, 7.65, -d * 0.1); body.add(lbl);
  g.add(body);
  for (const p of local) g.add(cyl(0.32, 8, GOLD(), p.x, -2, p.z));
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
  g.userData.simplified = true;
  return { group: g };
}

// ---------- scene ----------

type PinHit = { endpoint: string; label: string; x: number; y: number; z: number };

export class BenchScene {
  private renderer: THREE.WebGLRenderer;
  private labelRenderer: CSS2DRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 1, 4000);
  private controls: OrbitControls;
  private world = new THREE.Group();
  private overlay = new THREE.Group();
  private labelGroup = new THREE.Group();
  private uno: THREE.Group;
  private partGroups = new Map<string, THREE.Group>();
  private lenses = new Map<string, THREE.MeshPhysicalMaterial>();
  private updaters = new Map<string, (v: PartView) => boolean>();
  private wireMeshes = new Map<string, THREE.Mesh>();
  private pinHits: PinHit[] = [];
  private pinMeshes: THREE.Mesh[] = [];
  private props: BenchProps | null = null;
  private builtKey = "";
  private overlayKey = "";
  private labelKey = "";
  private dirty = true;
  private ray = new THREE.Raycaster();
  private resize: ResizeObserver;
  private drag: { id: string; startX: number; startY: number; moved: boolean; grab: { x: number; z: number }; origin: { x: number; y: number } } | null = null;
  private downAt: { x: number; y: number } | null = null;
  readonly lowPower = lowPowerGraphics();
  private disposed = false;

  constructor(private container: HTMLElement, private events: BenchEvents) {
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.lowPower });
    this.renderer.setPixelRatio(this.lowPower ? 1 : Math.min(window.devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = !this.lowPower;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = "bench-canvas";
    container.appendChild(this.renderer.domElement);
    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.domElement.className = "bench-labels";
    container.appendChild(this.labelRenderer.domElement);
    this.scene.background = new THREE.Color("#e7ecf1");
    this.camera.position.set(40, 150, 170);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 20;
    this.controls.maxDistance = 900;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener("change", () => { this.dirty = true; });
    const hemi = new THREE.HemisphereLight("#ffffff", "#8a96a3", 1.4);
    const sun = new THREE.DirectionalLight("#ffffff", 2.1);
    sun.position.set(80, 180, 110);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -200; sc.right = 200; sc.top = 200; sc.bottom = -200; sc.far = 600;
    sun.shadow.bias = -0.0006;
    this.scene.add(hemi, sun);
    // A bench mat to work on.
    const matTop = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ color: "#2f6f62", roughness: 0.95 }));
    matTop.rotation.x = -Math.PI / 2; matTop.receiveShadow = true;
    matTop.userData.table = true;
    this.scene.add(matTop);
    const grid = new THREE.GridHelper(2000, 200, "#3d8070", "#367a6b");
    grid.position.y = 0.05;
    this.scene.add(grid);
    this.uno = unoModel();
    this.world.add(this.uno);
    this.scene.add(this.world, this.overlay, this.labelGroup);
    const el = this.renderer.domElement;
    el.addEventListener("pointermove", this.onMove);
    el.addEventListener("pointerdown", this.onDown);
    el.addEventListener("pointerup", this.onUp);
    this.resize = new ResizeObserver(() => this.fit());
    this.resize.observe(container);
    this.fit();
    this.renderer.setAnimationLoop(this.tick);
  }

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.resize.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener("pointermove", this.onMove);
    el.removeEventListener("pointerdown", this.onDown);
    el.removeEventListener("pointerup", this.onUp);
    this.controls.dispose();
    disposeTree(this.scene);
    this.renderer.dispose();
    el.remove();
    this.labelRenderer.domElement.remove();
  }

  private fit() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.labelRenderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  /** Frame the whole bench: Uno plus every part. */
  frame(view: "iso" | "top" | "front" = "iso") {
    const b = new THREE.Box3().setFromObject(this.world);
    const c = b.getCenter(new THREE.Vector3()), size = b.getSize(new THREE.Vector3());
    const L = Math.max(size.x, size.z, 60) * Math.max(1, 1.3 / (this.camera.aspect || 1.5));
    this.controls.target.set(c.x, 0, c.z);
    const at = view === "top" ? new THREE.Vector3(0, L * 1.7, 0.01) : view === "front" ? new THREE.Vector3(0, L * 0.5, L * 1.5) : new THREE.Vector3(L * 0.35, L * 1.05, L * 1.15);
    this.camera.position.copy(this.controls.target).add(at);
    this.dirty = true;
  }

  update(p: BenchProps) {
    const first = !this.props;
    this.props = p;
    const key = JSON.stringify([p.doc.parts.map((x) => [x.id, x.type, x.x, x.y, x.rot ?? 0, x.props.colour, x.props.ohms, x.props.splitRails]), p.doc.wires.map((w) => [w.id, w.a, w.b, w.colour, w.points])]);
    if (key !== this.builtKey) { this.build(p.doc); this.builtKey = key; }
    const oKey = JSON.stringify([p.selectedParts, p.selectedWire, p.pending, p.highlight]);
    if (oKey !== this.overlayKey) { this.paintOverlay(p); this.overlayKey = oKey; }
    const lKey = `${p.labels}|${key}`;
    if (lKey !== this.labelKey) { this.buildLabels(p); this.labelKey = lKey; }
    this.applyViews(p);
    if (first) this.frame();
  }

  /** Where an endpoint appears on screen (client px), for tests and tooltips. */
  screenPoint(endpoint: string) {
    const hit = this.pinHits.find((h) => h.endpoint === endpoint);
    if (!hit) return null;
    const v = new THREE.Vector3(hit.x, hit.y, hit.z).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  /** Where the middle of a wire appears on screen (client px). */
  wirePoint(id: string) {
    const m = this.wireMeshes.get(id);
    const curve = m?.userData.curve as THREE.CatmullRomCurve3 | undefined;
    if (!curve) return null;
    const v = curve.getPoint(0.5).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  // ---------- building ----------

  private endpointPos(endpoint: string, doc: StudioDoc, inserted: Set<string>): { x: number; y: number; z: number } | null {
    const [owner, pin] = endpoint.split(":");
    if (owner === "uno") { const p = UNO_PIN_3D.get(pin); return p ? { x: p.x, y: UNO_TOP + HEADER_H, z: p.z } : null; }
    const part = doc.parts.find((x) => x.id === owner);
    if (!part) return null;
    const p2 = pinPosition(endpoint, doc.parts);
    if (!p2) return null;
    const p = to3D(p2.x, p2.y);
    if (part.type === "breadboard") return { ...p, y: BB_H };
    return { ...p, y: inserted.has(endpoint) ? BB_H : 2 };
  }

  private build(doc: StudioDoc) {
    for (const g of this.partGroups.values()) { this.world.remove(g); disposeTree(g); }
    for (const m of this.wireMeshes.values()) { this.world.remove(m); disposeTree(m); }
    for (const m of this.pinMeshes) { this.world.remove(m); m.geometry.dispose(); }
    this.partGroups.clear(); this.lenses.clear(); this.updaters.clear(); this.wireMeshes.clear(); this.pinMeshes = []; this.pinHits = [];
    const legs = insertedLegs(doc.parts);
    const inserted = new Set(legs.map(([leg]) => leg));
    // Uno header pins: pick targets.
    for (const h of UNO_HEADER) if (h.id) { const q = mil(h.x, h.y); this.pinHits.push({ endpoint: `uno:${h.id}`, label: `Arduino ${h.label}${PWM.has(h.id) ? " (PWM)" : ""}`, x: q.x, y: UNO_TOP + HEADER_H, z: q.z }); }
    for (const part of doc.parts) {
      const def = PART_BY_TYPE[part.type];
      if (!def) continue;
      let group: THREE.Group;
      if (part.type === "breadboard") {
        group = breadboardModel(Boolean(part.props.splitRails));
        const o = to3D(part.x, part.y);
        group.position.set(o.x, 0, o.z);
        for (const pin of def.pins) { const q = to3D(part.x + pin.x, part.y + pin.y); this.pinHits.push({ endpoint: `${part.id}:${pin.id}`, label: `Breadboard ${pin.id.match(/^[tb][pn]/) ? `${pin.id.startsWith("t") ? "top" : "bottom"} ${pin.label} rail` : `hole ${pin.id}`}`, x: q.x, y: BB_H, z: q.z }); }
      } else {
        const pts = def.pins.map((pin) => this.endpointPos(`${part.id}:${pin.id}`, doc, inserted)!).filter(Boolean);
        const onBoard = def.pins.every((pin) => inserted.has(`${part.id}:${pin.id}`));
        const made = partModel(part, pts, onBoard ? BB_H : 0);
        group = made.group;
        if (made.lens) this.lenses.set(part.id, made.lens);
        if (made.update) this.updaters.set(part.id, made.update);
        def.pins.forEach((pin, i) => { const q = pts[i]; if (q && !inserted.has(`${part.id}:${pin.id}`)) this.pinHits.push({ endpoint: `${part.id}:${pin.id}`, label: `${def.name} ${pin.label || pin.id}`, ...q }); });
      }
      group.userData.target = { kind: "part", id: part.id } satisfies BenchTarget;
      this.partGroups.set(part.id, group);
      this.world.add(group);
    }
    // Jumper wires: male Dupont ends in the holes, a smooth arc between.
    doc.wires.forEach((w, i) => {
      const a = this.endpointPos(w.a, doc, inserted), b = this.endpointPos(w.b, doc, inserted);
      if (!a || !b) return;
      const lift = 14 + (i % 5) * 1.6;
      const mid = (w.points ?? []).map((q) => { const p = to3D(q.x, q.y); return new THREE.Vector3(p.x, Math.max(a.y, b.y) + lift, p.z); });
      const pts = [new THREE.Vector3(a.x, a.y + 6, a.z), new THREE.Vector3(a.x, a.y + lift * 0.8, a.z), ...mid, new THREE.Vector3(b.x, b.y + lift * 0.8, b.z), new THREE.Vector3(b.x, b.y + 6, b.z)];
      if (!mid.length) pts.splice(2, 0, new THREE.Vector3((a.x + b.x) / 2, Math.max(a.y, b.y) + lift + Math.hypot(a.x - b.x, a.z - b.z) * 0.12, (a.z + b.z) / 2));
      const colour = wireHex(w.colour);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.7, 8, false), mat(colour, { rough: 0.45 }));
      tube.castShadow = true;
      tube.userData.curve = new THREE.CatmullRomCurve3(pts);
      tube.userData.target = { kind: "wire", id: w.id } satisfies BenchTarget;
      for (const end of [a, b]) { tube.add(box(2.5, 6, 2.5, mat("#15171a"), end.x, end.y, end.z)); tube.add(cyl(0.32, 2.5, GOLD(), end.x, end.y - 2.4, end.z)); }
      this.wireMeshes.set(w.id, tube);
      this.world.add(tube);
    });
    // Pick targets for every pin and hole.
    const pickGeo = new THREE.BoxGeometry(2.3, 2, 2.3);
    const pickMat = new THREE.MeshBasicMaterial({ visible: false });
    for (const h of this.pinHits) { const m = new THREE.Mesh(pickGeo, pickMat); m.position.set(h.x, h.y + 0.5, h.z); m.userData.pin = h; this.pinMeshes.push(m); this.world.add(m); }
    this.dirty = true;
  }

  private buildLabels(p: BenchProps) {
    for (const c of [...this.labelGroup.children]) { this.labelGroup.remove(c); (c as CSS2DObject).element?.remove(); }
    if (!p.labels) { this.dirty = true; return; }
    for (const h of UNO_HEADER) {
      const q = mil(h.x, h.y);
      const el = document.createElement("div");
      el.className = `bench-label${h.id && p.highlight.includes(`uno:${h.id}`) ? " hot" : ""}${h.id ? "" : " muted"}`;
      el.textContent = h.label + (h.id && PWM.has(h.id) ? "~" : "");
      const o = new CSS2DObject(el);
      o.position.set(q.x, UNO_TOP + HEADER_H + 2.5, q.z + (h.y > 1000 ? -2.8 : 2.8));
      this.labelGroup.add(o);
    }
    this.dirty = true;
  }

  private paintOverlay(p: BenchProps) {
    clearGroup(this.overlay);
    for (const id of p.selectedParts) { const g = this.partGroups.get(id); if (g) this.overlay.add(new THREE.Box3Helper(new THREE.Box3().setFromObject(g).expandByScalar(1), "#0172e5")); }
    for (const [id, m] of this.wireMeshes) { const material = m.material as THREE.MeshStandardMaterial; material.emissive.set(id === p.selectedWire ? "#3b82f6" : "#000000"); material.emissiveIntensity = id === p.selectedWire ? 0.8 : 0; }
    const ring = (endpoint: string, colour: string) => {
      const h = this.pinHits.find((x) => x.endpoint === endpoint);
      if (!h) return;
      const r = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.35, 8, 24), new THREE.MeshBasicMaterial({ color: colour, depthTest: false }));
      r.rotation.x = Math.PI / 2; r.position.set(h.x, h.y + 0.6, h.z); r.renderOrder = 10;
      this.overlay.add(r);
    };
    for (const e of p.highlight) ring(e, "#f59e0b");
    if (p.pending) ring(p.pending, "#0172e5");
    this.dirty = true;
  }

  private applyViews(p: BenchProps) {
    for (const [id, lens] of this.lenses) {
      const v = p.views[id];
      const on = !v?.burnt && (v?.brightness ?? 0) > 0.02;
      const target = v?.burnt ? "#202020" : on ? (v?.colour ?? lens.color.getStyle()) : "#000000";
      const intensity = on ? 0.6 + 2.4 * (v?.brightness ?? 0) : 0;
      if (lens.emissive.getHexString() !== new THREE.Color(target).getHexString() || Math.abs(lens.emissiveIntensity - intensity) > 0.02) {
        lens.emissive.set(target); lens.emissiveIntensity = intensity; lens.opacity = on ? 0.95 : 0.75; this.dirty = true;
      }
      if (v?.burnt) { lens.color.set("#2a2a2a"); this.dirty = true; }
    }
    for (const [id, update] of this.updaters) if (update(p.views[id] ?? {})) this.dirty = true;
    const l = this.uno.userData.lLed as THREE.MeshStandardMaterial, onLed = this.uno.userData.onLed as THREE.MeshStandardMaterial;
    const lOn = p.l13 > 0.05, power = p.running;
    if ((l.emissive.getHex() !== 0) !== lOn) { l.emissive.set(lOn ? "#ffb020" : "#000000"); l.emissiveIntensity = 1.5; this.dirty = true; }
    if ((onLed.emissive.getHex() !== 0) !== power) { onLed.emissive.set(power ? "#36d058" : "#000000"); onLed.emissiveIntensity = 1.5; this.dirty = true; }
  }

  private tick = () => {
    if (this.disposed) return;
    const moving = this.controls.update();
    if (!moving && !this.dirty) return;
    this.dirty = false;
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  };

  // ---------- pointer ----------

  private rayFrom(ev: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), this.camera);
  }

  private pick(ev: PointerEvent): { target: BenchTarget | null; label: string } {
    this.rayFrom(ev);
    // Of the pin boxes the ray passes through, take the one whose centre is nearest the ray: at a
    // slanted view neighbouring holes' boxes overlap, and the first one hit is often the wrong hole.
    const pinHit = this.ray.intersectObjects(this.pinMeshes, false)
      .sort((a, b) => this.ray.ray.distanceToPoint(a.object.position) - this.ray.ray.distanceToPoint(b.object.position))[0];
    const hits = this.ray.intersectObjects([this.world], true);
    const solid = hits.find((h) => !h.object.userData.pin && (h.object as THREE.Mesh).material && ((h.object as THREE.Mesh).material as THREE.Material).visible !== false);
    // A pin wins when it is at least as close as the first solid surface (it sits in the hole), and
    // always while a wire is being drawn: the learner is aiming at a hole, even one behind an LED.
    if (pinHit && (this.props?.pending || !solid || pinHit.distance <= solid.distance + 3)) {
      const h = pinHit.object.userData.pin as PinHit;
      return { target: { kind: "pin", id: h.endpoint }, label: h.label };
    }
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.target) o = o.parent;
      const t = o?.userData.target as BenchTarget | undefined;
      if (!t) continue;
      if (t.kind === "part") { const part = this.props?.doc.parts.find((x) => x.id === t.id); const def = part && PART_BY_TYPE[part.type]; return { target: t, label: def ? `${def.name}${o?.userData.simplified ? " (simplified 3D model)" : ""}. Drag to move, click to inspect.` : "" }; }
      if (t.kind === "wire") return { target: t, label: "Jumper wire. Click to select; Delete removes it." };
    }
    return { target: null, label: "" };
  }

  private onMove = (ev: PointerEvent) => {
    if (this.drag) {
      if (Math.hypot(ev.clientX - this.drag.startX, ev.clientY - this.drag.startY) > 6) this.drag.moved = true;
      if (!this.drag.moved) return;
      this.rayFrom(ev);
      const p = new THREE.Vector3();
      if (this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -BB_H), p)) {
        const g = this.partGroups.get(this.drag.id);
        if (g) { g.position.x += p.x - this.drag.grab.x; g.position.z += p.z - this.drag.grab.z; this.drag.grab = { x: p.x, z: p.z }; this.dirty = true; }
      }
      return;
    }
    const { target, label } = this.pick(ev);
    this.renderer.domElement.style.cursor = target?.kind === "pin" ? "crosshair" : target?.kind === "part" ? "grab" : target ? "pointer" : "";
    this.events.hover(target, label);
  };

  private onDown = (ev: PointerEvent) => {
    if (ev.button !== 0) return;
    this.downAt = { x: ev.clientX, y: ev.clientY };
    const { target } = this.pick(ev);
    if (target?.kind === "part" && !this.props?.running) {
      this.rayFrom(ev);
      const p = new THREE.Vector3();
      this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -BB_H), p);
      const part = this.props?.doc.parts.find((x) => x.id === target.id);
      if (!part) return;
      this.drag = { id: target.id, startX: ev.clientX, startY: ev.clientY, moved: false, grab: { x: p.x, z: p.z }, origin: { x: part.x, y: part.y } };
      this.controls.enabled = false;
      this.renderer.domElement.setPointerCapture(ev.pointerId);
    }
  };

  private onUp = (ev: PointerEvent) => {
    const drag = this.drag;
    this.drag = null;
    this.controls.enabled = true;
    if (drag?.moved) {
      const g = this.partGroups.get(drag.id), part = this.props?.doc.parts.find((x) => x.id === drag.id);
      if (g && part) {
        // The group moved by the same millimetres the part's corner should move on the canvas.
        const start = this.startOf(drag.id);
        const dx = (g.position.x - start.x) / MM_PER_PX, dz = (g.position.z - start.z) / MM_PER_PX;
        this.events.movePart(drag.id, drag.origin.x + dx, drag.origin.y + dz);
      }
      return;
    }
    const down = this.downAt;
    this.downAt = null;
    if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 6) return;
    const { target } = this.pick(ev);
    if (target?.kind === "pin") this.events.clickPin(target.id);
    else this.events.select(target);
  };

  /** Where a part's group was built (before any drag). */
  private startOf(id: string) {
    const part = this.props?.doc.parts.find((x) => x.id === id);
    if (!part) return { x: 0, z: 0 };
    if (part.type === "breadboard") return to3D(part.x, part.y);
    const g = this.partGroups.get(id)!;
    // Rebuild-time centre: mean of its pin positions.
    const def = PART_BY_TYPE[part.type];
    const pts = def.pins.map((pin) => pinPosition(`${part.id}:${pin.id}`, this.props!.doc.parts)!).map((q) => to3D(q.x, q.y));
    void g;
    return { x: pts.reduce((s, q) => s + q.x, 0) / pts.length, z: pts.reduce((s, q) => s + q.z, 0) / pts.length };
  }
}
