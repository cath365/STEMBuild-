import { area, centroid, dist, pointInPolygon, rotate, v, type Vec2 } from "@/lib/design/geometry";
import type { Profile, Shape } from "@/lib/design/sketch";
import { newId } from "@/lib/design/sketch";
import type { Finding } from "@/lib/design/print";

/**
 * Parts learners can mount on a printed frame. Figures are typical values for common hobby parts,
 * rounded for teaching; always check the datasheet of the exact part you buy.
 */
export type PartCategory = "motor" | "prop" | "controller" | "esc" | "battery" | "sensor" | "driver" | "wheel" | "other";

export type PartSpec = {
  id: string;
  name: string;
  category: PartCategory;
  use: ("drone" | "rover")[];
  massG: number;
  /** Footprint: circle (diameter) or rectangle (width x depth), plus height, all mm. */
  shape: "circle" | "rect";
  w: number;
  d: number;
  h: number;
  color: string;
  /** Mounting holes relative to the part centre (mm) and their diameter. */
  holes?: Vec2[];
  holeDiameter?: number;
  /** Parts allowed to stack on each other (flight controller on an ESC). */
  stack?: boolean;
  motor?: { cellsMin: number; cellsMax: number; cellsRated: number; maxThrustG: number; maxCurrentA: number; propIn: number };
  prop?: { diameterIn: number };
  esc?: { currentA: number; cellsMin: number; cellsMax: number };
  battery?: { cells: number; volts: number; mAh: number; cRating: number };
  gearMotor?: { vMin: number; vMax: number; torqueKgCm: number; rpm: number; stallA: number };
  driver?: { vMin: number; vMax: number; peakA: number; dropV: number };
  wheel?: { diameterMm: number };
  board?: { vinMin: number; vinMax: number };
  note?: string;
};

const square = (s: number): Vec2[] => [v(-s / 2, -s / 2), v(s / 2, -s / 2), v(s / 2, s / 2), v(-s / 2, s / 2)];

export const PARTS: PartSpec[] = [
  // Drone power system
  { id: "motor-1104", name: "Brushless motor 1104 (3\" props)", category: "motor", use: ["drone"], massG: 6, shape: "circle", w: 14, d: 14, h: 12, color: "#3b4652", holes: square(9 / Math.SQRT2).map((p) => rotate(p, Math.PI / 4)), holeDiameter: 2.2, motor: { cellsMin: 2, cellsMax: 3, cellsRated: 3, maxThrustG: 160, maxCurrentA: 6, propIn: 3 } },
  { id: "motor-2204", name: "Brushless motor 2204 (5\" props)", category: "motor", use: ["drone"], massG: 28, shape: "circle", w: 28, d: 28, h: 20, color: "#3b4652", holes: square(16 / Math.SQRT2).map((p) => rotate(p, Math.PI / 4)), holeDiameter: 3.2, motor: { cellsMin: 3, cellsMax: 4, cellsRated: 4, maxThrustG: 900, maxCurrentA: 22, propIn: 5 } },
  { id: "motor-2806", name: "Brushless motor 2806 (7\" props)", category: "motor", use: ["drone"], massG: 48, shape: "circle", w: 33, d: 33, h: 22, color: "#3b4652", holes: square(19 / Math.SQRT2).map((p) => rotate(p, Math.PI / 4)), holeDiameter: 3.2, motor: { cellsMin: 4, cellsMax: 6, cellsRated: 6, maxThrustG: 1500, maxCurrentA: 30, propIn: 7 } },
  { id: "prop-3", name: "Propeller 3\"", category: "prop", use: ["drone"], massG: 2, shape: "circle", w: 76, d: 76, h: 6, color: "#f59e0b", prop: { diameterIn: 3 } },
  { id: "prop-5", name: "Propeller 5\"", category: "prop", use: ["drone"], massG: 4.5, shape: "circle", w: 127, d: 127, h: 8, color: "#f59e0b", prop: { diameterIn: 5 } },
  { id: "prop-7", name: "Propeller 7\"", category: "prop", use: ["drone"], massG: 9, shape: "circle", w: 178, d: 178, h: 9, color: "#f59e0b", prop: { diameterIn: 7 } },
  { id: "fc-20", name: "Flight controller (20×20 stack)", category: "controller", use: ["drone"], massG: 5, shape: "rect", w: 26, d: 26, h: 6, color: "#1d4ed8", stack: true, holes: square(20), holeDiameter: 2.2 },
  { id: "fc-30", name: "Flight controller (30.5×30.5 stack)", category: "controller", use: ["drone"], massG: 8, shape: "rect", w: 36, d: 36, h: 7, color: "#1d4ed8", stack: true, holes: square(30.5), holeDiameter: 3.2 },
  { id: "esc-20", name: "4-in-1 ESC 20 A (20×20)", category: "esc", use: ["drone"], massG: 6, shape: "rect", w: 26, d: 26, h: 6, color: "#7c3aed", stack: true, holes: square(20), holeDiameter: 2.2, esc: { currentA: 20, cellsMin: 2, cellsMax: 4 } },
  { id: "esc-45", name: "4-in-1 ESC 45 A (30.5×30.5)", category: "esc", use: ["drone"], massG: 14, shape: "rect", w: 36, d: 36, h: 7, color: "#7c3aed", stack: true, holes: square(30.5), holeDiameter: 3.2, esc: { currentA: 45, cellsMin: 3, cellsMax: 6 } },
  { id: "lipo-2s-450", name: "LiPo 2S 450 mAh 75C", category: "battery", use: ["drone"], massG: 27, shape: "rect", w: 55, d: 17, h: 14, color: "#dc2626", battery: { cells: 2, volts: 7.4, mAh: 450, cRating: 75 } , stack: true },
  { id: "lipo-3s-850", name: "LiPo 3S 850 mAh 75C", category: "battery", use: ["drone"], massG: 75, shape: "rect", w: 57, d: 31, h: 22, color: "#dc2626", battery: { cells: 3, volts: 11.1, mAh: 850, cRating: 75 } , stack: true },
  { id: "lipo-4s-1500", name: "LiPo 4S 1500 mAh 100C", category: "battery", use: ["drone"], massG: 185, shape: "rect", w: 75, d: 35, h: 35, color: "#dc2626", battery: { cells: 4, volts: 14.8, mAh: 1500, cRating: 100 } , stack: true },
  { id: "lipo-6s-1300", name: "LiPo 6S 1300 mAh 120C", category: "battery", use: ["drone"], massG: 210, shape: "rect", w: 75, d: 35, h: 40, color: "#dc2626", battery: { cells: 6, volts: 22.2, mAh: 1300, cRating: 120 } , stack: true },
  { id: "fpv-camera", name: "FPV camera", category: "sensor", use: ["drone"], massG: 8, shape: "rect", w: 19, d: 19, h: 19, color: "#111827" },
  { id: "receiver", name: "Radio receiver", category: "other", use: ["drone", "rover"], massG: 2, shape: "rect", w: 15, d: 12, h: 4, color: "#0f766e" },
  // Rover parts
  { id: "tt-motor", name: "TT gear motor 3–6 V", category: "motor", use: ["rover"], massG: 30, shape: "rect", w: 70, d: 22, h: 18, color: "#facc15", gearMotor: { vMin: 3, vMax: 6, torqueKgCm: 0.8, rpm: 200, stallA: 1.5 } },
  { id: "n20-motor", name: "N20 gear motor 6 V", category: "motor", use: ["rover"], massG: 10, shape: "rect", w: 25, d: 12, h: 10, color: "#d1d5db", gearMotor: { vMin: 3, vMax: 6, torqueKgCm: 0.6, rpm: 300, stallA: 0.7 } },
  { id: "wheel-65", name: "Wheel 65 mm", category: "wheel", use: ["rover"], massG: 35, shape: "rect", w: 27, d: 65, h: 65, color: "#1f2937", wheel: { diameterMm: 65 } },
  { id: "caster", name: "Ball caster", category: "wheel", use: ["rover"], massG: 10, shape: "circle", w: 20, d: 20, h: 15, color: "#9ca3af", holes: [v(-8, 0), v(8, 0)], holeDiameter: 2.5 },
  { id: "l298n", name: "L298N motor driver", category: "driver", use: ["rover"], massG: 30, shape: "rect", w: 43, d: 43, h: 27, color: "#b91c1c", holes: square(37), holeDiameter: 3.2, driver: { vMin: 5, vMax: 35, peakA: 2, dropV: 2 } },
  { id: "tb6612", name: "TB6612FNG motor driver", category: "driver", use: ["rover"], massG: 2, shape: "rect", w: 20, d: 20, h: 4, color: "#7f1d1d", driver: { vMin: 4.5, vMax: 13.5, peakA: 3.2, dropV: 0.5 } },
  { id: "arduino-uno", name: "Arduino Uno", category: "controller", use: ["rover"], massG: 25, shape: "rect", w: 68.6, d: 53.4, h: 15, color: "#0e7490", holes: [v(14 - 34.3, 2.5 - 26.7), v(15.3 - 34.3, 50.7 - 26.7), v(66.1 - 34.3, 7.6 - 26.7), v(66.1 - 34.3, 35.5 - 26.7)], holeDiameter: 3.2, board: { vinMin: 7, vinMax: 12 } },
  { id: "arduino-nano", name: "Arduino Nano", category: "controller", use: ["rover"], massG: 7, shape: "rect", w: 45, d: 18, h: 8, color: "#0e7490", board: { vinMin: 7, vinMax: 12 } },
  { id: "esp32", name: "ESP32 DevKit", category: "controller", use: ["rover"], massG: 10, shape: "rect", w: 52, d: 28, h: 10, color: "#334155", board: { vinMin: 5, vinMax: 12 } },
  { id: "aa-4", name: "4 × AA battery pack (6 V)", category: "battery", use: ["rover"], massG: 110, shape: "rect", w: 62, d: 58, h: 15, color: "#16a34a", battery: { cells: 4, volts: 6, mAh: 2000, cRating: 1 } },
  { id: "li-2s", name: "2 × 18650 Li-ion (7.4 V)", category: "battery", use: ["rover"], massG: 100, shape: "rect", w: 76, d: 42, h: 20, color: "#16a34a", battery: { cells: 2, volts: 7.4, mAh: 2500, cRating: 2 } },
  { id: "9v", name: "9 V battery", category: "battery", use: ["rover"], massG: 45, shape: "rect", w: 48, d: 26, h: 17, color: "#16a34a", battery: { cells: 1, volts: 9, mAh: 500, cRating: 0.2 }, note: "Cannot supply motor current." },
  { id: "hc-sr04", name: "HC-SR04 distance sensor", category: "sensor", use: ["rover"], massG: 9, shape: "rect", w: 45, d: 20, h: 15, color: "#2563eb" },
  { id: "sg90", name: "SG90 micro servo", category: "other", use: ["rover"], massG: 9, shape: "rect", w: 23, d: 12, h: 29, color: "#2563eb" },
];

export const partById = (id: string) => PARTS.find((p) => p.id === id);

export type PlacedPart = { uid: string; partId: string; x: number; y: number; rotation: number };
export type Purpose = "drone" | "rover" | "part";

export function placePart(partId: string, at: Vec2): PlacedPart {
  return { uid: newId("p"), partId, x: at.x, y: at.y, rotation: 0 };
}

/** Footprint outline of a placed part in sketch coordinates. */
export function footprint(placed: PlacedPart, spec: PartSpec): Vec2[] {
  const c = v(placed.x, placed.y);
  if (spec.shape === "circle") return Array.from({ length: 24 }, (_, i) => v(c.x + (spec.w / 2) * Math.cos((i / 24) * 2 * Math.PI), c.y + (spec.w / 2) * Math.sin((i / 24) * 2 * Math.PI)));
  const r = (placed.rotation * Math.PI) / 180;
  return [v(-spec.w / 2, -spec.d / 2), v(spec.w / 2, -spec.d / 2), v(spec.w / 2, spec.d / 2), v(-spec.w / 2, spec.d / 2)].map((p) => rotate(v(p.x + c.x, p.y + c.y), r, c));
}

/** Circles for every mounting hole of the placed parts, ready to add to the sketch as cut-outs. */
export function mountingHoleShapes(parts: PlacedPart[]): Shape[] {
  const shapes: Shape[] = [];
  for (const placed of parts) {
    const spec = partById(placed.partId);
    if (!spec?.holes || !spec.holeDiameter) continue;
    const r = (placed.rotation * Math.PI) / 180;
    for (const hole of spec.holes) {
      const p = rotate(v(hole.x + placed.x, hole.y + placed.y), r, v(placed.x, placed.y));
      // Stacked parts (flight controller on ESC) share holes: keep one, the larger.
      const existing = shapes.find((sh) => sh.kind === "circle" && dist(sh.center, p) < 1);
      if (existing && existing.kind === "circle") { existing.radius = Math.max(existing.radius, spec.holeDiameter / 2); continue; }
      shapes.push({ id: newId(), kind: "circle", center: p, radius: spec.holeDiameter / 2 });
    }
  }
  return shapes;
}

function onMaterial(p: Vec2, profiles: Profile[]) {
  return profiles.some((pr) => pointInPolygon(p, pr.outer) && !pr.holes.some((h) => pointInPolygon(p, h)));
}

function overlaps(a: Vec2[], b: Vec2[]) {
  return a.some((p) => pointInPolygon(p, b)) || b.some((p) => pointInPolygon(p, a));
}

export type EngineeringInput = {
  purpose: Purpose;
  profiles: Profile[];
  thicknessMm: number;
  frameMassG: number;
  frameStrengthMPa: number;
  narrowestMm: number;
  parts: PlacedPart[];
};

export type EngineeringReport = {
  findings: Finding[];
  totalMassG: number;
  centreOfMass: Vec2;
  metrics: { label: string; value: string; hint?: string }[];
};

const fmt = (n: number, digits = 1) => (Number.isFinite(n) ? n.toFixed(digits) : "—");

/**
 * Engineering checks that a real build would face. Results are estimates from typical part data
 * with simple physics, and say so. They teach why a design works, not certify it.
 */
export function checkDesign(input: EngineeringInput): EngineeringReport {
  const findings: Finding[] = [];
  const metrics: EngineeringReport["metrics"] = [];
  const parts = input.parts.map((placed) => ({ placed, spec: partById(placed.partId)! })).filter((p) => p.spec);
  const frameCentre = input.profiles.length
    ? (() => {
        let ax = 0, ay = 0, at = 0;
        for (const pr of input.profiles) {
          const a = area(pr.outer), c = centroid(pr.outer); ax += c.x * a; ay += c.y * a; at += a;
          for (const h of pr.holes) { const ha = area(h), hc = centroid(h); ax -= hc.x * ha; ay -= hc.y * ha; at -= ha; }
        }
        return at > 0 ? v(ax / at, ay / at) : v(0, 0);
      })()
    : v(0, 0);

  // Mass and centre of mass.
  let mass = input.frameMassG, mx = frameCentre.x * input.frameMassG, my = frameCentre.y * input.frameMassG;
  for (const { placed, spec } of parts) { mass += spec.massG; mx += placed.x * spec.massG; my += placed.y * spec.massG; }
  const com = mass > 0 ? v(mx / mass, my / mass) : v(0, 0);
  metrics.push({ label: "Total weight", value: `${fmt(mass, 0)} g`, hint: `Frame ${fmt(input.frameMassG, 0)} g + parts ${fmt(mass - input.frameMassG, 0)} g` });

  if (!input.profiles.length) findings.push({ severity: "fail", title: "There is no frame yet", detail: "Draw a closed shape in the Sketch step first." });

  // Placement: on the frame and not clashing.
  const props = parts.filter((p) => p.spec.category === "prop");
  const motors = parts.filter((p) => p.spec.category === "motor");
  for (const { placed, spec } of parts) {
    if (spec.category === "prop" || spec.category === "wheel") continue;
    const outline = footprint(placed, spec);
    const supported = outline.filter((p) => onMaterial(p, input.profiles)).length / outline.length;
    if (!onMaterial(v(placed.x, placed.y), input.profiles) && supported < 0.5) findings.push({ severity: "fail", title: `${spec.name} is not on the frame`, detail: "Its centre is over empty space or a hole. Move it onto the material or extend the frame under it." });
    else if (spec.category === "motor" && supported < 0.7) findings.push({ severity: "warn", title: `${spec.name}: mount pad too small`, detail: `Only ${Math.round(supported * 100)}% of the motor base rests on the frame. Widen the arm end under the motor.` });
  }
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const a = parts[i], b = parts[j];
    if ([a, b].some((p) => p.spec.category === "prop" || p.spec.category === "wheel")) continue;
    if (a.spec.stack && b.spec.stack) continue;
    if (overlaps(footprint(a.placed, a.spec), footprint(b.placed, b.spec))) findings.push({ severity: "fail", title: `${a.spec.name} and ${b.spec.name} overlap`, detail: "Two parts cannot occupy the same space. Move one of them." });
  }

  // Strength of the narrowest section under the largest load.
  if (input.profiles.length && Number.isFinite(input.narrowestMm)) {
    metrics.push({ label: "Narrowest section", value: `${fmt(input.narrowestMm)} mm × ${fmt(input.thicknessMm)} mm thick` });
  }

  if (input.purpose === "drone") droneChecks(input, parts, props, motors, mass, com, findings, metrics);
  if (input.purpose === "rover") roverChecks(parts, motors, mass, com, findings, metrics);
  if (!findings.some((f) => f.severity !== "ok") && input.profiles.length) findings.push({ severity: "ok", title: "No problems found", detail: "These checks use typical part data. Test the real build carefully." });
  const order = { fail: 0, warn: 1, ok: 2 } as const;
  findings.sort((a, b) => order[a.severity] - order[b.severity]);
  return { findings, totalMassG: mass, centreOfMass: com, metrics };
}

type Resolved = { placed: PlacedPart; spec: PartSpec };

function droneChecks(input: EngineeringInput, parts: Resolved[], props: Resolved[], motors: Resolved[], mass: number, com: Vec2, findings: Finding[], metrics: EngineeringReport["metrics"]) {
  const battery = parts.find((p) => p.spec.battery)?.spec.battery;
  const escs = parts.filter((p) => p.spec.esc);
  const fc = parts.find((p) => p.spec.category === "controller");
  if (motors.length < 3) findings.push({ severity: "fail", title: `A multirotor needs at least 3 motors (has ${motors.length})`, detail: "Most drones use 4 motors at the ends of the arms." });
  if (!fc) findings.push({ severity: "fail", title: "No flight controller", detail: "The flight controller keeps the drone level by adjusting each motor hundreds of times per second." });
  if (!escs.length) findings.push({ severity: "fail", title: "No ESC (motor speed controller)", detail: "Brushless motors need an ESC to drive them." });
  if (!battery) findings.push({ severity: "fail", title: "No battery", detail: "Add a LiPo battery that matches the motors' cell count." });
  const models = new Set(motors.map((m) => m.spec.id));
  if (models.size > 1) findings.push({ severity: "fail", title: "Mixed motor types", detail: "All motors must be the same model, or the drone will pull to one side." });
  if (!motors.length) return;

  // Props: one per motor, matched size, no overlap, clear of tall parts.
  const motorTop = input.thicknessMm + motors[0].spec.h;
  let propIssues = 0;
  for (const m of motors) {
    const prop = props.find((p) => dist(v(p.placed.x, p.placed.y), v(m.placed.x, m.placed.y)) < 4);
    if (!prop) { propIssues++; continue; }
    const rec = m.spec.motor!.propIn, size = prop.spec.prop!.diameterIn;
    if (size !== rec) findings.push({ severity: size > rec ? "fail" : "warn", title: `${size}" prop on a motor made for ${rec}" props`, detail: size > rec ? "A larger prop overloads the motor: it will overheat and may burn out the ESC." : "A smaller prop gives much less thrust." });
  }
  if (propIssues) findings.push({ severity: "fail", title: `${propIssues} motor${propIssues === 1 ? " has" : "s have"} no propeller`, detail: "Drag a propeller onto the centre of each motor." });
  for (let i = 0; i < props.length; i++) for (let j = i + 1; j < props.length; j++) {
    const a = props[i], b = props[j];
    const gap = dist(v(a.placed.x, a.placed.y), v(b.placed.x, b.placed.y)) - (a.spec.w + b.spec.w) / 2;
    if (gap < 3) findings.push({ severity: "fail", title: "Propellers would hit each other", detail: `Two props are ${gap < 0 ? `overlapping by ${fmt(-gap)} mm` : `only ${fmt(gap)} mm apart`}. Make the arms longer or use smaller props (keep at least 3 mm).` });
  }
  for (const prop of props) for (const other of parts) {
    if (other === prop || other.spec.category === "prop" || other.spec.category === "motor") continue;
    const inside = footprint(other.placed, other.spec).some((p) => dist(p, v(prop.placed.x, prop.placed.y)) < prop.spec.w / 2);
    if (inside && input.thicknessMm + other.spec.h > motorTop - 1) findings.push({ severity: "fail", title: `Propeller would hit the ${other.spec.name}`, detail: `The ${other.spec.name} is ${fmt(other.spec.h)} mm tall, reaching above the propeller plane. Move it inward or lower it.` });
  }

  // Thrust and electrical match.
  const spec = motors[0].spec.motor!;
  const cells = battery?.cells ?? spec.cellsRated;
  const voltRatio = cells / spec.cellsRated;
  const prop = props[0]?.spec.prop?.diameterIn ?? spec.propIn;
  const propRatio = Math.min(1, prop / spec.propIn);
  const thrustPerMotor = spec.maxThrustG * voltRatio * voltRatio * propRatio ** 3;
  const currentPerMotor = spec.maxCurrentA * voltRatio ** 1.5 * propRatio ** 3;
  if (battery && (cells < spec.cellsMin || cells > spec.cellsMax)) findings.push({ severity: cells > spec.cellsMax ? "fail" : "warn", title: `${cells}S battery on ${spec.cellsMin}–${spec.cellsMax}S motors`, detail: cells > spec.cellsMax ? "Too much voltage: the motors and ESC will overheat or burn." : "Too little voltage: the motors spin slowly and thrust drops a lot." });
  for (const esc of escs) {
    const e = esc.spec.esc!;
    if (battery && (cells < e.cellsMin || cells > e.cellsMax)) findings.push({ severity: "fail", title: `ESC is rated ${e.cellsMin}–${e.cellsMax}S, battery is ${cells}S`, detail: "Using an ESC outside its voltage rating destroys it." });
    if (e.currentA < currentPerMotor) findings.push({ severity: "fail", title: `ESC too weak: ${e.currentA} A per motor, motors draw up to ${fmt(currentPerMotor)} A`, detail: "Choose an ESC rated above the motor's maximum current." });
  }
  const totalThrust = thrustPerMotor * motors.length;
  const twr = mass > 0 ? totalThrust / mass : 0;
  metrics.push({ label: "Thrust-to-weight", value: `${fmt(twr)} : 1`, hint: `${fmt(totalThrust, 0)} g of thrust for ${fmt(mass, 0)} g` });
  if (twr < 1.2) findings.push({ severity: "fail", title: `Cannot fly: thrust-to-weight ${fmt(twr)} : 1`, detail: "The motors cannot lift this weight with any control left. Make the frame lighter, use a smaller battery, or bigger motors and props. Aim for at least 2 : 1." });
  else if (twr < 2) findings.push({ severity: "warn", title: `Underpowered: thrust-to-weight ${fmt(twr)} : 1`, detail: "It may lift off but will be slow to respond and hard to control in wind. Aim for at least 2 : 1." });
  else findings.push({ severity: "ok", title: `Enough thrust: ${fmt(twr)} : 1`, detail: twr > 5 ? "Very powerful, like a racing drone. Start with low throttle." : "Good for stable, controllable flight." });

  if (battery) {
    const maxDraw = currentPerMotor * motors.length;
    const canSupply = (battery.mAh / 1000) * battery.cRating;
    if (canSupply < maxDraw) findings.push({ severity: "warn", title: `Battery can supply ${fmt(canSupply, 0)} A but full throttle needs ${fmt(maxDraw, 0)} A`, detail: "The voltage will sag and the battery will get hot. Use a higher C rating or larger capacity." });
    const hoverShare = Math.min(1, mass / motors.length / Math.max(1, thrustPerMotor));
    const hoverCurrent = currentPerMotor * hoverShare ** 1.5 * motors.length + 0.5;
    const minutes = ((battery.mAh / 1000) * 0.8 * 60) / hoverCurrent;
    metrics.push({ label: "Hover flight time", value: `about ${fmt(minutes, 0)} min`, hint: "Using 80% of the battery, gentle hovering" });
  }

  // Balance: centre of mass should sit at the centre of thrust.
  const thrustCentre = v(motors.reduce((s, m) => s + m.placed.x, 0) / motors.length, motors.reduce((s, m) => s + m.placed.y, 0) / motors.length);
  const armLength = motors.reduce((s, m) => s + dist(v(m.placed.x, m.placed.y), thrustCentre), 0) / motors.length;
  const offset = dist(com, thrustCentre);
  metrics.push({ label: "Balance offset", value: `${fmt(offset)} mm`, hint: "Distance from the centre of mass to the centre of the motors" });
  if (armLength > 0 && offset / armLength > 0.25) findings.push({ severity: "fail", title: "Badly out of balance", detail: `The centre of mass is ${fmt(offset)} mm from the middle of the motors. Some motors would run at full power just to stay level. Move the battery toward the centre.` });
  else if (armLength > 0 && offset / armLength > 0.08) findings.push({ severity: "warn", title: "Slightly out of balance", detail: `Centre of mass is ${fmt(offset)} mm off-centre. Shift the battery or electronics to balance it.` });
  else findings.push({ severity: "ok", title: "Well balanced", detail: "The centre of mass is close to the centre of the motors." });

  // Arm bending at full thrust, using the narrowest section of the frame.
  if (Number.isFinite(input.narrowestMm) && armLength > 0) {
    const forceN = (thrustPerMotor / 1000) * 9.81;
    const moment = forceN * armLength; // N·mm
    const sectionModulus = (input.narrowestMm * input.thicknessMm ** 2) / 6; // mm³
    const stress = moment / sectionModulus; // MPa
    const safety = input.frameStrengthMPa / stress;
    metrics.push({ label: "Arm safety factor", value: `${fmt(safety)}×`, hint: "Printed strength ÷ bending stress at full thrust (higher is safer)" });
    if (safety < 1.5) findings.push({ severity: "fail", title: "Arms are likely to snap", detail: `At full thrust the narrowest section (${fmt(input.narrowestMm)} mm wide, ${fmt(input.thicknessMm)} mm thick) is stressed to ${fmt(stress)} MPa, near what printed plastic survives. Make the arms wider, the plate thicker (thickness helps most), or use a stronger material.` });
    else if (safety < 3) findings.push({ severity: "warn", title: "Arms may crack in a crash", detail: `Safety factor ${fmt(safety)}×. Flying is fine but a hard landing may break them. Aim for 3× or more.` });
    else findings.push({ severity: "ok", title: "Arms are strong enough", detail: `Safety factor ${fmt(safety)}× at full thrust.` });
  }
}

function roverChecks(parts: Resolved[], motors: Resolved[], mass: number, com: Vec2, findings: Finding[], metrics: EngineeringReport["metrics"]) {
  const battery = parts.find((p) => p.spec.battery);
  const driver = parts.find((p) => p.spec.driver)?.spec.driver;
  const board = parts.find((p) => p.spec.board);
  const wheels = parts.filter((p) => p.spec.wheel);
  const casters = parts.filter((p) => p.spec.id === "caster");
  const drive = motors.filter((m) => m.spec.gearMotor);
  if (drive.length < 2) findings.push({ severity: "fail", title: "A rover needs at least 2 drive motors", detail: "Two motors let it drive forward and turn by running them at different speeds." });
  if (!driver) findings.push({ severity: "fail", title: "No motor driver", detail: "Microcontroller pins cannot power motors directly; a driver board switches the battery current." });
  if (!board) findings.push({ severity: "fail", title: "No microcontroller", detail: "Add an Arduino or ESP32 to run your code." });
  if (!battery) findings.push({ severity: "fail", title: "No battery", detail: "Add a battery pack." });
  if (wheels.filter((w) => w.spec.id !== "caster").length < drive.length) findings.push({ severity: "warn", title: "Fewer wheels than drive motors", detail: "Each drive motor needs a wheel." });
  if (!drive.length) return;

  const gm = drive[0].spec.gearMotor!;
  const volts = battery?.spec.battery?.volts ?? gm.vMax;
  const atMotor = volts - (driver?.dropV ?? 0);
  if (battery?.spec.id === "9v") findings.push({ severity: "fail", title: "A 9 V battery cannot run motors", detail: "It can only supply a small current and will be flat in minutes. Use AA cells or Li-ion cells." });
  if (driver && (volts < driver.vMin || volts > driver.vMax)) findings.push({ severity: "fail", title: `Driver works from ${driver.vMin}–${driver.vMax} V, battery is ${volts} V`, detail: "Pick a battery inside the driver's range." });
  if (atMotor > gm.vMax + 0.5) findings.push({ severity: "warn", title: `Motors get ${fmt(atMotor)} V but are rated ${gm.vMax} V`, detail: "They will run fast and hot. Limit the PWM duty in code or use a lower-voltage battery." });
  else if (atMotor < gm.vMin) findings.push({ severity: "fail", title: `Motors only get ${fmt(atMotor)} V`, detail: `The driver loses about ${driver?.dropV ?? 0} V, leaving too little to turn the motors. Use a higher-voltage battery or a driver with a smaller voltage drop (TB6612).` });
  if (driver && gm.stallA > driver.peakA) findings.push({ severity: "warn", title: `Motor stall current ${gm.stallA} A exceeds the driver's ${driver.peakA} A`, detail: "If the wheels jam, the driver may overheat. Avoid stalling." });
  if (board?.spec.board && volts < board.spec.board.vinMin) findings.push({ severity: "warn", title: `${board.spec.name} needs ${board.spec.board.vinMin}–${board.spec.board.vinMax} V on VIN`, detail: `A ${volts} V battery is too low for VIN. Power the board through a 5 V regulator or USB power bank.` });

  const wheelMm = wheels.find((w) => w.spec.wheel && w.spec.id !== "caster")?.spec.wheel?.diameterMm ?? 65;
  const scaleV = Math.max(0, Math.min(atMotor, gm.vMax)) / gm.vMax;
  const forceKg = (drive.length * gm.torqueKgCm * scaleV) / (wheelMm / 20);
  const massKg = mass / 1000;
  const slope = Math.asin(Math.min(1, (forceKg * 0.7) / Math.max(0.01, massKg))) * (180 / Math.PI);
  const speed = ((gm.rpm * scaleV * Math.PI * wheelMm) / 60) / 1000;
  metrics.push({ label: "Top speed", value: `${fmt(speed, 2)} m/s` }, { label: "Steepest ramp", value: `about ${fmt(slope, 0)}°`, hint: "With 70% of stall torque available" });
  if (forceKg * 0.7 < massKg * 0.1) findings.push({ severity: "fail", title: "Too heavy for these motors", detail: "The motors cannot push this weight. Use lighter parts, smaller wheels or stronger motors." });
  else findings.push({ severity: "ok", title: "Motors can move this rover", detail: `Top speed about ${fmt(speed, 2)} m/s; climbs ramps up to about ${fmt(slope, 0)}°.` });

  const support = [...drive.map((m) => v(m.placed.x, m.placed.y)), ...casters.map((c) => v(c.placed.x, c.placed.y))];
  if (support.length >= 3) {
    const hull = convexHull(support);
    if (!pointInPolygon(com, hull)) findings.push({ severity: "warn", title: "May tip over", detail: "The centre of mass is outside the wheels and caster. Move heavy parts (battery) between them." });
    else findings.push({ severity: "ok", title: "Stable on its wheels", detail: "The centre of mass is inside the wheel footprint." });
  } else if (drive.length >= 2) findings.push({ severity: "warn", title: "No third support point", detail: "With only two wheels it will tip forward or back. Add a ball caster." });
}

function convexHull(points: Vec2[]): Vec2[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const crossZ = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [], upper: Vec2[] = [];
  for (const p of pts) { while (lower.length >= 2 && crossZ(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (const p of [...pts].reverse()) { while (upper.length >= 2 && crossZ(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
