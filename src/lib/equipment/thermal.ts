// Thermal (infrared) camera on a powered PCB.
//
// 1. Heat model: the board is a grid of cells. Each cell gets power from the components on it,
//    spreads heat to its neighbours through copper and FR4, and loses heat to the air. We solve the
//    steady state with successive over-relaxation, then approach it with a time constant so the
//    learner sees the board warm up (and learns to wait before measuring).
// 2. Camera model: a camera never measures temperature. It measures radiation and converts it,
//    assuming an emissivity and a reflected temperature that YOU set. Real surface radiation is
//    W = ε·σ·T⁴ + (1−ε)·σ·Tr⁴. Shiny metal (ε≈0.1) mostly reflects the room, so it reads cold unless
//    you correct emissivity or put matt tape on it. Broadband σT⁴ is the standard teaching model;
//    real cameras integrate over 8–14 µm, which changes the numbers slightly, not the lesson.

export const GRID_W = 48;
export const GRID_H = 36;
/** Millimetres per cell: the board is 72 × 54 mm. */
export const CELL_MM = 1.5;
const SIGMA = 5.670374419e-8;
// Lateral conductance between neighbouring cells (W/K) for 1.6 mm FR4 with a partial copper pour,
// and loss to air per cell (W/K) for ~20 W/m²K from both faces.
const K_LATERAL = 0.006;
const H_AIR = 20 * (CELL_MM / 1000) ** 2;
/** Seconds for the board to get ~63 % of the way to steady state. */
export const WARMUP_TAU_S = 90;

export type ThermalPart = {
  id: string;
  label: string;
  /** Cell rectangle. */
  x: number; y: number; w: number; h: number;
  emissivity: number;
  material: string;
  /** Power in watts as a function of load current (A). */
  power: (loadA: number) => number;
  /** Extra cooling to air (W/K), e.g. a heatsink's fins. A 20 °C/W heatsink is 0.05 W/K. */
  cooling?: number;
};

export type FaultId = "none" | "shorted-cap" | "bad-joint" | "overloaded-reg";

export const FAULTS: { id: FaultId; label: string; hint: string; partIds: string[]; answer: string }[] = [
  { id: "none", label: "Healthy board", hint: "Everything is working. Learn what normal looks like first.", partIds: [], answer: "" },
  { id: "shorted-cap", label: "Mystery fault A", hint: "A part that should dissipate almost nothing is warm.", partIds: ["c3"], answer: "C3 is shorted internally (a cracked ceramic capacitor is a common cause). It pulls current straight from the 5 V rail and heats up." },
  { id: "bad-joint", label: "Mystery fault B", hint: "A high-resistance connection carries the load current.", partIds: ["j2"], answer: "J2 has a loose or corroded connection. Its resistance turns load current into heat (P = I²R). Re-terminate it before it burns." },
  { id: "overloaded-reg", label: "Mystery fault C", hint: "Something downstream is drawing far more than it should.", partIds: ["u1", "u1tab"], answer: "U1 is overloaded: a linear regulator wastes (12 V − 5 V) × I. Note the bare aluminium heatsink reads cold until you correct emissivity or add tape." },
];

/** Is the clicked cell on the part responsible for this fault? */
export function isFaultLocation(fault: FaultId, parts: ThermalPart[], cx: number, cy: number) {
  const target = FAULTS.find((f) => f.id === fault)!;
  return target.partIds.includes(partAt(parts, cx, cy).id);
}

/** A 12 V → 5 V linear-regulator board driving a load, with an MCU and a MOSFET switch. */
export function boardParts(fault: FaultId): ThermalPart[] {
  const regExtra = fault === "overloaded-reg" ? 2.2 : 1;
  return [
    // A linear regulator wastes (Vin − Vout) × I as heat. Its tab is bare aluminium heatsink: shiny.
    // (12 − 5) V × I is shared between the bolted tab/heatsink and the package body.
    { id: "u1", label: "U1 linear regulator 7805 + bare aluminium heatsink", x: 6, y: 6, w: 8, h: 10, emissivity: 0.1, material: "Bare aluminium", power: (a) => 0.6 * ((12 - 5) * a * regExtra + 0.03), cooling: 0.05 },
    { id: "u1tab", label: "U1 regulator body (black epoxy)", x: 7, y: 16, w: 6, h: 4, emissivity: 0.9, material: "Black epoxy", power: (a) => 0.4 * ((12 - 5) * a * regExtra + 0.03) },
    { id: "d1", label: "D1 reverse-polarity diode", x: 2, y: 22, w: 4, h: 2, emissivity: 0.9, material: "Black epoxy", power: (a) => 0.7 * a },
    { id: "u2", label: "U2 microcontroller", x: 22, y: 12, w: 8, h: 8, emissivity: 0.92, material: "Black epoxy", power: () => 0.12 },
    { id: "q1", label: "Q1 MOSFET load switch", x: 36, y: 8, w: 5, h: 6, emissivity: 0.9, material: "Black epoxy", power: (a) => a * a * 0.05 },
    { id: "r5", label: "R5 current-sense resistor 0.1 Ω", x: 36, y: 20, w: 6, h: 2, emissivity: 0.9, material: "Painted ceramic", power: (a) => a * a * 0.1 },
    { id: "c3", label: "C3 decoupling capacitor", x: 26, y: 26, w: 3, h: 2, emissivity: 0.9, material: "Ceramic", power: () => (fault === "shorted-cap" ? 0.9 : 0) },
    { id: "j2", label: "J2 output screw terminal", x: 42, y: 28, w: 5, h: 5, emissivity: 0.3, material: "Tin-plated brass", power: (a) => (fault === "bad-joint" ? a * a * 0.6 : a * a * 0.005) },
    { id: "pcb", label: "Bare PCB (green solder mask)", x: 0, y: 0, w: 0, h: 0, emissivity: 0.9, material: "Solder mask", power: () => 0 },
  ];
}

/** Matt black electrical tape has ε ≈ 0.95: the standard field fix for measuring shiny metal. */
export const TAPE_EMISSIVITY = 0.95;
export function withTape(parts: ThermalPart[], taped: ReadonlySet<string>) {
  return parts.map((p) => (taped.has(p.id) ? { ...p, emissivity: TAPE_EMISSIVITY, material: `${p.material} + matt tape` } : p));
}

export function partAt(parts: ThermalPart[], cx: number, cy: number) {
  // Later parts in the list are on top; the empty "pcb" entry is the fallback.
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    if (p.w && cx >= p.x && cx < p.x + p.w && cy >= p.y && cy < p.y + p.h) return p;
  }
  return parts.find((p) => p.id === "pcb")!;
}

/** Steady-state true surface temperatures (°C), row-major GRID_W × GRID_H. */
export function steadyState(parts: ThermalPart[], loadA: number, ambientC: number): Float64Array {
  const n = GRID_W * GRID_H;
  const q = new Float64Array(n);
  const h = new Float64Array(n).fill(H_AIR);
  for (const p of parts) {
    if (!p.w) continue;
    const perCell = p.power(loadA) / (p.w * p.h);
    const coolPerCell = (p.cooling ?? 0) / (p.w * p.h);
    for (let y = p.y; y < p.y + p.h; y++) for (let x = p.x; x < p.x + p.w; x++) { q[y * GRID_W + x] += perCell; h[y * GRID_W + x] += coolPerCell; }
  }
  const t = new Float64Array(n).fill(ambientC);
  const omega = 1.9;
  for (let iter = 0; iter < 3000; iter++) {
    let change = 0;
    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        const i = y * GRID_W + x;
        let sum = 0, count = 0;
        if (x > 0) { sum += t[i - 1]; count++; }
        if (x < GRID_W - 1) { sum += t[i + 1]; count++; }
        if (y > 0) { sum += t[i - GRID_W]; count++; }
        if (y < GRID_H - 1) { sum += t[i + GRID_W]; count++; }
        const next = (K_LATERAL * sum + q[i] + h[i] * ambientC) / (K_LATERAL * count + h[i]);
        const updated = t[i] + omega * (next - t[i]);
        change = Math.max(change, Math.abs(updated - t[i]));
        t[i] = updated;
      }
    }
    if (change < 1e-5) break;
  }
  return t;
}

/** Temperatures after `seconds` of power-on, approaching steady state exponentially. */
export function warmedUp(steady: Float64Array, ambientC: number, seconds: number) {
  const f = 1 - Math.exp(-seconds / WARMUP_TAU_S);
  return steady.map((ts) => ambientC + (ts - ambientC) * f);
}

export type CameraSettings = {
  emissivity: number;
  reflectedC: number;
  /** 1 = full resolution; 2 or 4 = a cheaper, lower-resolution sensor. */
  binning: 1 | 2 | 4;
  palette: "iron" | "grey" | "rainbow";
  autoRange: boolean;
  rangeMinC: number;
  rangeMaxC: number;
};

export const DEFAULT_CAMERA: CameraSettings = { emissivity: 0.95, reflectedC: 25, binning: 1, palette: "iron", autoRange: true, rangeMinC: 20, rangeMaxC: 80 };

const k = (c: number) => c + 273.15;

/** What a camera set to `cameraE` and `cameraReflectedC` displays for a surface at `trueC`. */
export function apparentTemperature(trueC: number, surfaceE: number, actualReflectedC: number, cameraE: number, cameraReflectedC: number) {
  const w = surfaceE * SIGMA * k(trueC) ** 4 + (1 - surfaceE) * SIGMA * k(actualReflectedC) ** 4;
  const corrected = (w - (1 - cameraE) * SIGMA * k(cameraReflectedC) ** 4) / (cameraE * SIGMA);
  return corrected > 0 ? corrected ** 0.25 - 273.15 : -273.15;
}

/** The image the camera shows: per-pixel displayed temperature (°C), binned to its resolution. */
export function cameraImage(trueC: Float64Array, parts: ThermalPart[], roomC: number, cam: CameraSettings, noise: (i: number) => number = () => 0) {
  const raw = new Float64Array(GRID_W * GRID_H);
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const i = y * GRID_W + x;
      raw[i] = apparentTemperature(trueC[i], partAt(parts, x, y).emissivity, roomC, cam.emissivity, cam.reflectedC) + noise(i);
    }
  }
  if (cam.binning === 1) return raw;
  // A lower-resolution sensor: each pixel averages a b × b block, so small hot parts read low.
  const b = cam.binning, out = new Float64Array(raw.length);
  for (let by = 0; by < GRID_H; by += b) {
    for (let bx = 0; bx < GRID_W; bx += b) {
      let sum = 0, n = 0;
      for (let y = by; y < Math.min(GRID_H, by + b); y++) for (let x = bx; x < Math.min(GRID_W, bx + b); x++) { sum += raw[y * GRID_W + x]; n++; }
      for (let y = by; y < Math.min(GRID_H, by + b); y++) for (let x = bx; x < Math.min(GRID_W, bx + b); x++) out[y * GRID_W + x] = sum / n;
    }
  }
  return out;
}

export function imageStats(image: Float64Array) {
  let min = Infinity, max = -Infinity, minAt = 0, maxAt = 0;
  image.forEach((v, i) => { if (v < min) { min = v; minAt = i; } if (v > max) { max = v; maxAt = i; } });
  return { min, max, minAt: { x: minAt % GRID_W, y: Math.floor(minAt / GRID_W) }, maxAt: { x: maxAt % GRID_W, y: Math.floor(maxAt / GRID_W) } };
}

/** Palette lookup: t in 0..1 → [r, g, b]. */
export function paletteColour(palette: CameraSettings["palette"], t: number): [number, number, number] {
  const v = Math.min(1, Math.max(0, t));
  if (palette === "grey") { const g = Math.round(v * 255); return [g, g, g]; }
  const stops: [number, number, number, number][] = palette === "iron"
    ? [[0, 0, 0, 16], [0.25, 80, 0, 140], [0.5, 200, 30, 60], [0.75, 250, 150, 0], [1, 255, 255, 220]]
    : [[0, 0, 0, 180], [0.25, 0, 180, 255], [0.5, 0, 220, 60], [0.75, 255, 220, 0], [1, 255, 30, 0]];
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [a0, r0, g0, b0] = stops[i - 1], [a1, r1, g1, b1] = stops[i];
      const f = (v - a0) / (a1 - a0);
      return [Math.round(r0 + f * (r1 - r0)), Math.round(g0 + f * (g1 - g0)), Math.round(b0 + f * (b1 - b0))];
    }
  }
  return [255, 255, 255];
}
