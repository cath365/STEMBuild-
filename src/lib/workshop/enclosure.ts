// Auto-enclosure (Electronics workspace): from components placed flat on the work plane, generate a
// printable base (floor, walls, a mount for every board, cutouts where ports meet a wall) and a lid that
// locates on a lip (snug fit, no screws), with optional vents, a fan mount and a header cable slot.
// Pure geometry description: the parts are ordinary feature lists, built by the solid kernel.
//
// Standards (docs/PRODUCT-VISION.md): mm; min wall 1.2; hole presets M3 self-tap 2.8 · heat-set 4.0 ·
// clearance 3.4; fit Snug 0.25 on the female side; flat bottom on the bed.
//
// Lid frame: the lid is printed lip-up and turned over (about X) to fit, so a point (x, y) of the lid is
// over the base point (x, outerY − y).

import type { Feature, PartDef } from "./cad";

export type PortSide = "-x" | "+x" | "-y" | "+y";
/** The body of the plug that mates with a port (envelope, mm), centred on the socket: width along the wall, height, depth outward. */
export type MatingPlug = { width: number; height: number; depth: number; verified: boolean };
/** A port on a board edge, in the component's own frame: `from`–`to` along that edge, `overhang` past it; on the top face (default) or the underside. */
export type ComponentPort = { id: string; name: string; side: PortSide; from: number; to: number; overhang: number; height: number; verified: boolean; heightVerified: boolean; matingPlug?: MatingPlug; face?: "top" | "bottom" };
export type EnclosureComponent = {
  id: string; name: string;
  length: number; width: number; boardThickness: number; height: number;
  holes: { name: string; x: number; y: number; d: number }[];
  ports: ComponentPort[];
  /** Pin headers: height above the board top, and the room jumper wires plugged into them need above that. */
  headers?: { height: number; jumperAllowance: number; jumperVerified: boolean };
  /** A header a ribbon cable plugs into (e.g. the Pi's GPIO): its footprint, for a cable slot in the lid. */
  cableHeader?: { name: string; x0: number; y0: number; x1: number; y1: number; verified: boolean };
  /** Two rows of pins along the board's long side (boards without mounting holes). */
  pinRows?: { pins: number; pitch: number; rowSpacing: number; edgeToRow: number; endToFirstPin: number };
  /** How far male header pins (plastic spacer + pin) stick out below the board. */
  pinsBelow?: { length: number; spacer: number; verified: boolean };
};
/** A slot through a wall for cables: `at` is its centre along that wall from the base's corner, `height` from the floor. */
export type CableSlot = { side: PortSide; at: number; width: number; height: number };
/** A component where it sits: its board's corner at (x, y), turned about Z by a multiple of 90°. */
export type PlacedComponent = { c: EnclosureComponent; x: number; y: number; rotZ: 0 | 90 | 180 | 270 };
/** Boards with mounting holes: screws (self-tapping), heat-set inserts or snap pins. */
export type Mount = "screw" | "insert" | "pin";
/** Boards without mounting holes: a cradle with edge clips, or two female-header sockets they plug into. */
export type HolderlessMount = "cradle" | "socket";
export type EnclosureOptions = {
  wall: number; clearance: number; portGap: number; portClearance: number;
  floor: number; standoffHeight: number; topClearance: number; mount: Mount; holderless: HolderlessMount; fit: number; lipHeight: number;
  /** Leave room above the headers for jumper wires. */
  jumpers: boolean;
  cableSlot: CableSlot | null;
  /** Vent slots in the lid. */
  vents: boolean;
  /** A fan mount in the lid: none, 30 or 40 mm; centred at `fanAt` (base coordinates) or the lid's middle. */
  fan: 0 | 30 | 40; fanAt: [number, number] | null;
  /** A slot in the lid over each board's cable header (ribbon cable exit). */
  headerSlot: boolean;
};
export const ENCLOSURE_DEFAULTS: EnclosureOptions = { wall: 2, clearance: 3, portGap: 0.5, portClearance: 0.5, floor: 2, standoffHeight: 5, topClearance: 3, mount: "screw", holderless: "cradle", fit: 0.25, lipHeight: 4, jumpers: true, cableSlot: null, vents: false, fan: 0, fanAt: null, headerSlot: false };

/** FDM-compensated screw hole sizes. M3: the standards table. M2.5: starting values to verify with a test print. */
export const SCREWS = {
  M3: { clearance: 3.4, selfTap: 2.8, insert: 4.0, verified: true },
  "M2.5": { clearance: 2.9, selfTap: 2.2, insert: 3.5, verified: false },
} as const;
export type ScrewSize = keyof typeof SCREWS;
/** The screw that fits a board's mounting hole, or null if the hole is too small for M2.5. */
export const screwFor = (holeD: number): ScrewSize | null => (holeD >= 3 ? "M3" : holeD >= 2.5 ? "M2.5" : null);
/** Standard fans: hole-pattern spacing (the square the 4 screws sit on) and the opening for the blades. */
export const FANS = { 30: { spacing: 24, opening: 28 }, 40: { spacing: 32, opening: 38 } } as const;
/** A typical 2.54 mm female header strip (body width × height, pins below): measure yours. */
export const FEMALE_HEADER = { bodyWidth: 2.5, bodyHeight: 8.5, pinBelow: 3.0, verified: false };

export type PortReport = { component: string; port: string; wall: PortSide | null; face: "top" | "bottom"; /** centre of the opening along the wall and its height, in base coordinates */ centre: [number, number, number] | null; size: [number, number] | null; verified: boolean; heightVerified: boolean };
export type Enclosure = {
  base: PartDef; lid: PartDef;
  /** Where the base's corner goes (work-plane coordinates): components stay where they are. */
  baseAt: [number, number, number];
  /** Inner cavity in base coordinates. */
  cavity: { min: [number, number, number]; max: [number, number, number] };
  /** Height of each board's underside above the base's bottom, in the order given. */
  boardBottoms: number[];
  ports: PortReport[]; standoffs: { component: string; hole: string; at: [number, number]; screw: ScrewSize | "pin" }[];
  /** Lid openings, in lid coordinates. */
  lidOpenings: { kind: "vent" | "fan" | "fan-screw" | "header"; at: [number, number]; size: [number, number] }[];
  warnings: string[];
};

const r2 = (n: number) => Math.round(n * 100) / 100 + 0;
const SIDES: PortSide[] = ["+x", "+y", "-x", "-y"];        // anticlockwise, so a 90° turn moves one step on
const turnSide = (s: PortSide, rot: number): PortSide => SIDES[(SIDES.indexOf(s) + rot / 90) % 4];

/** A point of the component's own frame, in work-plane coordinates. */
function place(p: PlacedComponent, x: number, y: number): [number, number] {
  const { length: L, width: W } = p.c;
  switch (p.rotZ) {
    case 0: return [p.x + x, p.y + y];
    case 90: return [p.x + W - y, p.y + x];
    case 180: return [p.x + L - x, p.y + W - y];
    case 270: return [p.x + y, p.y + L - x];
  }
}
/** A rectangle of the component's own frame, in work-plane coordinates. */
function placeRect(p: PlacedComponent, x0: number, y0: number, x1: number, y1: number) {
  const a = place(p, x0, y0), b = place(p, x1, y1);
  return { min: [Math.min(a[0], b[0]), Math.min(a[1], b[1])] as [number, number], max: [Math.max(a[0], b[0]), Math.max(a[1], b[1])] as [number, number] };
}

/** A port's footprint (including its overhang) in work-plane coordinates, and the wall side it faces. */
function portRect(p: PlacedComponent, port: ComponentPort) {
  const { length: L, width: W } = p.c;
  const o = port.overhang;
  const local: [number, number, number, number] =
    port.side === "-x" ? [-o, port.from, 0, port.to] :
    port.side === "+x" ? [L, port.from, L + o, port.to] :
    port.side === "-y" ? [port.from, -o, port.to, 0] : [port.from, W, port.to, W + o];
  return { ...placeRect(p, ...local), side: turnSide(port.side, p.rotZ) };
}

export function makeEnclosure(items: PlacedComponent[], options: Partial<EnclosureOptions> = {}, name = "Enclosure"): Enclosure {
  const o = { ...ENCLOSURE_DEFAULTS, ...options };
  const warnings: string[] = [];
  const warn = (w: string) => { if (!warnings.includes(w)) warnings.push(w); };
  if (!items.length) throw new Error("Choose at least one component to enclose.");
  if (o.wall < 1.2) warn(`Wall ${o.wall} mm is thinner than 1.2 mm, the minimum that prints reliably. Use 1.2 mm or more.`);
  if (o.floor < 1.2) warn(`Floor ${o.floor} mm is thinner than 1.2 mm.`);

  // How high each board's underside sits above the floor top, from how it is held.
  const holderless = (c: EnclosureComponent) => c.holes.length === 0;
  const lift = (c: EnclosureComponent) => {
    if (!holderless(c)) return o.standoffHeight;
    const below = c.pinsBelow ?? { length: 0, spacer: 0, verified: true };
    return o.holderless === "socket" ? FEMALE_HEADER.pinBelow + FEMALE_HEADER.bodyHeight + below.spacer : below.length + 1;
  };

  // Footprint of everything (boards and port overhangs), on the work plane.
  const min = [Infinity, Infinity], max = [-Infinity, -Infinity];
  const grow = (a: [number, number]) => { min[0] = Math.min(min[0], a[0]); min[1] = Math.min(min[1], a[1]); max[0] = Math.max(max[0], a[0]); max[1] = Math.max(max[1], a[1]); };
  for (const p of items) {
    grow(place(p, 0, 0)); grow(place(p, p.c.length, p.c.width));
    for (const port of p.c.ports) { const r = portRect(p, port); grow(r.min); grow(r.max); }
  }
  // Cradle clips stand just outside the board's long edges: leave room for them.
  const clipT = 1.6;
  if (o.holderless === "cradle") for (const p of items) if (holderless(p.c)) {
    const e = o.fit + clipT, r = p.c.width >= p.c.length ? placeRect(p, -e, 0, p.c.length + e, p.c.width) : placeRect(p, 0, -e, p.c.length, p.c.width + e);
    grow(r.min); grow(r.max);
  }
  // A side where a port is outermost gets the small port gap, so the plug reaches; others the clearance.
  const outer = (side: PortSide, r: { min: [number, number]; max: [number, number] }) =>
    side === "-x" ? Math.abs(r.min[0] - min[0]) < 1 : side === "+x" ? Math.abs(r.max[0] - max[0]) < 1 : side === "-y" ? Math.abs(r.min[1] - min[1]) < 1 : Math.abs(r.max[1] - max[1]) < 1;
  // A port reaches a wall if nothing else (another board) stands between its face and that wall.
  const boards = items.map((p) => ({ p, ...placeRect(p, 0, 0, p.c.length, p.c.width) }));
  const clearPath = (owner: PlacedComponent, side: PortSide, r: { min: [number, number]; max: [number, number] }) => {
    const path = side === "-x" ? { min: [min[0], r.min[1]], max: [r.min[0], r.max[1]] } : side === "+x" ? { min: [r.max[0], r.min[1]], max: [max[0], r.max[1]] }
      : side === "-y" ? { min: [r.min[0], min[1]], max: [r.max[0], r.min[1]] } : { min: [r.min[0], r.max[1]], max: [r.max[0], max[1]] };
    return boards.every((b) => b.p === owner || b.min[0] >= path.max[0] - 0.01 || b.max[0] <= path.min[0] + 0.01 || b.min[1] >= path.max[1] - 0.01 || b.max[1] <= path.min[1] + 0.01);
  };
  const recess = (side: PortSide, r: { min: [number, number]; max: [number, number] }) => side === "-x" ? r.min[0] - min[0] : side === "+x" ? max[0] - r.max[0] : side === "-y" ? r.min[1] - min[1] : max[1] - r.max[1];
  const atWall = (p: PlacedComponent, port: ComponentPort) => { const r = portRect(p, port); return clearPath(p, r.side, r); };
  const portSides = new Set<PortSide>();
  for (const p of items) for (const port of p.c.ports) { const r = portRect(p, port); if (outer(r.side, r)) portSides.add(r.side); }
  const gap = (s: PortSide) => (portSides.has(s) ? o.portGap : o.clearance);

  // Room inside, above each board's underside: its tallest part, or headers plus plugged-in jumper wires.
  const roomFor = (c: EnclosureComponent) => Math.max(c.height, o.jumpers && c.headers ? c.boardThickness + c.headers.height + c.headers.jumperAllowance : 0);
  if (o.jumpers && items.some((p) => p.c.headers && !p.c.headers.jumperVerified)) warn(`Room for jumper wires: ${items.find((p) => p.c.headers)!.c.headers!.jumperAllowance} mm above the headers, a typical Dupont housing plus a bend, not from a drawing. Check with your own wires.`);
  const above = Math.max(...items.map((p) => lift(p.c) + roomFor(p.c)));
  const inner: [number, number, number] = [max[0] - min[0] + gap("-x") + gap("+x"), max[1] - min[1] + gap("-y") + gap("+y"), above + o.topClearance];
  const outerSize: [number, number, number] = [inner[0] + 2 * o.wall, inner[1] + 2 * o.wall, o.floor + inner[2]];
  // Base coordinates: the base's corner is the origin; a work-plane point (x, y) is at (x - ox, y - oy).
  const ox = min[0] - gap("-x") - o.wall, oy = min[1] - gap("-y") - o.wall;
  const toBase = (a: [number, number]): [number, number] => [r2(a[0] - ox), r2(a[1] - oy)];
  const boardBottoms = items.map((p) => r2(o.floor + lift(p.c)));

  const features: Feature[] = [
    { id: "shell", type: "box", size: outerSize.map(r2) as [number, number, number], at: [0, 0, 0], op: "add" },
    { id: "cavity", type: "box", size: [r2(inner[0]), r2(inner[1]), r2(inner[2] + 1)], at: [o.wall, o.wall, o.floor], op: "cut" },
  ];
  const box = (id: string, r: { min: [number, number]; max: [number, number] }, z0: number, z1: number, op: "add" | "cut" = "add"): Feature => {
    const a = toBase(r.min), b = toBase(r.max);
    return { id, type: "box", size: [r2(b[0] - a[0]), r2(b[1] - a[1]), r2(z1 - z0)], at: [a[0], a[1], r2(z0)], op };
  };

  // Mounts for boards with holes: a standoff under each hole, with a screw pilot, an insert hole or a snap pin.
  const standoffs: Enclosure["standoffs"] = [];
  const usedScrews = new Set<ScrewSize>();
  items.forEach((p, ci) => p.c.holes.forEach((h, hi) => {
    const bb = boardBottoms[ci], at = toBase(place(p, h.x, h.y));
    const screw = screwFor(h.d);
    const pin = o.mount === "pin" || !screw;
    if (!screw && o.mount !== "pin") warn(`${p.c.name} ${h.name}: Ø${h.d} mm is too small for an M2.5 screw, so it gets a snap pin.`);
    const od = Math.max(6, h.d + 3.2, screw ? SCREWS[screw].insert + 2.4 : 0);
    features.push({ id: `standoff-${ci}-${hi}`, type: "cylinder", d: r2(od), h: r2(bb - o.floor), at: [at[0], at[1], o.floor - 0.01], axis: "z", op: "add" });
    if (pin) features.push({ id: `pin-${ci}-${hi}`, type: "cylinder", d: r2(h.d - o.fit), h: r2(p.c.boardThickness + 1), at: [at[0], at[1], bb - 0.01], axis: "z", op: "add" });
    else {
      usedScrews.add(screw!);
      features.push({ id: `pilot-${ci}-${hi}`, type: "hole", d: o.mount === "insert" ? SCREWS[screw!].insert : SCREWS[screw!].selfTap, at: [at[0], at[1], bb], axis: "z", depth: r2(bb - 0.8) });
    }
    standoffs.push({ component: p.c.name, hole: h.name, at, screw: pin ? "pin" : screw! });
  }));
  for (const s of usedScrews) {
    const k = SCREWS[s];
    if (o.mount === "insert") warn(`Heat-set inserts: Ø${k.insert} mm pilot holes for ${s} brass inserts; press them in with a soldering iron before fitting the board.`);
    if (!k.verified) warn(`${s} hole sizes (self-tap Ø${k.selfTap}, heat-set Ø${k.insert}, clearance Ø${k.clearance} mm) are starting values: verify them with a test print on your printer.`);
  }

  // Mounts for boards without holes.
  items.forEach((p, ci) => {
    if (!holderless(p.c)) return;
    const c = p.c, bb = boardBottoms[ci], rows = c.pinRows, long = c.width >= c.length;
    if (!c.pinsBelow?.verified) warn(`${c.name}: the pins below the board (${c.pinsBelow?.length ?? 0} mm) are a typical value, not from a drawing. Measure yours.`);
    if (o.holderless === "cradle") {
      // Two rails under the board between the pin rows, and two clips on each long edge hooking over its top.
      const inset = (rows ? rows.edgeToRow : 0) + 2.5, span = long ? c.length : c.width, run = long ? c.width : c.length;
      for (const [i, a] of [inset, span - inset - 2].entries()) {
        const r = long ? placeRect(p, a, 3, a + 2, run - 3) : placeRect(p, 3, a, run - 3, a + 2);
        features.push(box(`rail-${ci}-${i}`, r, o.floor - 0.01, bb));
      }
      const top = bb + c.boardThickness + o.fit;
      for (const side of [0, 1]) for (const t of [0.3, 0.7]) {
        const along = run * t - 3;
        const edge = side === 0 ? -(o.fit + clipT) : span + o.fit;
        const arm = long ? placeRect(p, edge, along, edge + clipT, along + 6) : placeRect(p, along, edge, along + 6, edge + clipT);
        features.push(box(`clip-${ci}-${side}-${t}`, arm, o.floor - 0.01, top + 1.2));
        const hx0 = side === 0 ? -(o.fit + clipT) : span - 1, hx1 = side === 0 ? 1 : span + o.fit + clipT;
        const hook = long ? placeRect(p, hx0, along, hx1, along + 6) : placeRect(p, along, hx0, along + 6, hx1);
        features.push(box(`hook-${ci}-${side}-${t}`, hook, top, top + 1.2));
      }
      warn(`${c.name}: held by a cradle with edge clips; clip strength depends on your printer and filament: test-fit before relying on it.`);
    } else {
      if (!rows) { warn(`${c.name} has no pin-row data, so it cannot use a header socket.`); return; }
      // Two holders for female header strips under the pin rows; the board plugs into them.
      const slotLen = rows.pins * rows.pitch + 2 * o.fit, len = slotLen + 2 * 1.2, w = FEMALE_HEADER.bodyWidth + 2 * o.fit, h = FEMALE_HEADER.pinBelow + 5;
      // Rows centred on the board at the drawing's row spacing (the edge distance is a rounded value).
      const mid = (long ? c.length : c.width) / 2;
      for (const [i, rowAt] of [mid - rows.rowSpacing / 2, mid + rows.rowSpacing / 2].entries()) {
        const s0 = rows.endToFirstPin - rows.pitch / 2 - o.fit - 1.2;
        const outerR = long ? placeRect(p, rowAt - w / 2 - 1.2, s0, rowAt + w / 2 + 1.2, s0 + len) : placeRect(p, s0, rowAt - w / 2 - 1.2, s0 + len, rowAt + w / 2 + 1.2);
        const slot = long ? placeRect(p, rowAt - w / 2, s0 + 1.2, rowAt + w / 2, s0 + len - 1.2) : placeRect(p, s0 + 1.2, rowAt - w / 2, s0 + len - 1.2, rowAt + w / 2);
        features.push(box(`socket-${ci}-${i}`, outerR, o.floor - 0.01, o.floor + h));
        features.push(box(`socket-slot-${ci}-${i}`, slot, o.floor, o.floor + h + 1, "cut"));
      }
      warn(`${c.name}: plugs into two ${rows.pins}-way female header strips pushed into the printed holders (header size ${FEMALE_HEADER.bodyWidth} × ${FEMALE_HEADER.bodyHeight} mm is typical: measure yours).`);
    }
  });

  // Port openings through the wall they face, with clearance all round.
  const ports: PortReport[] = [];
  items.forEach((p, ci) => p.c.ports.forEach((port) => {
    const r = portRect(p, port), face = port.face ?? "top";
    if (!atWall(p, port)) { ports.push({ component: p.c.name, port: port.name, wall: null, face, centre: null, size: null, verified: port.verified, heightVerified: port.heightVerified }); warn(`${p.c.name} ${port.name} is not at the edge of the layout, so no wall opening was cut for it. Turn or move the board so it faces a wall.`); return; }
    const back = recess(r.side, r);
    if (back > 1) warn(`${p.c.name} ${port.name} sits ${r2(back + gap(r.side) + o.wall)} mm in from the outside of the wall: the plug must reach that far.`);
    // The opening passes the plug's body, not just the socket: the larger of the two, centred on the
    // socket, plus clearance. It goes right through the wall, so the plug reaches a recessed socket.
    const plug = port.matingPlug;
    const c = o.portClearance, alongX = r.side === "-y" || r.side === "+y";
    const s0 = alongX ? r.min[0] - ox : r.min[1] - oy, s1 = alongX ? r.max[0] - ox : r.max[1] - oy;
    const across = Math.max(s1 - s0, plug?.width ?? 0) + 2 * c, tall = Math.max(port.height, plug?.height ?? 0) + 2 * c;
    const bb = boardBottoms[ci], zMid = face === "bottom" ? bb - port.height / 2 : bb + p.c.boardThickness + port.height / 2;
    const z0 = zMid - tall / 2, h = tall;
    const a0 = (s0 + s1) / 2 - across / 2, a1 = (s0 + s1) / 2 + across / 2;
    if (z0 < o.floor) warn(`${p.c.name} ${port.name}: the opening reaches below the floor top; raise the board.`);
    if (plug && !plug.verified) warn(`${p.c.name} ${port.name}: opening sized for a typical plug body (${plug.width} × ${plug.height} mm), not from a drawing. Measure your cable's plug.`);
    const t = o.wall + gap(r.side) + 2;                    // through the wall and the gap, from inside
    const size: [number, number, number] = alongX ? [r2(a1 - a0), r2(t + 1), r2(h)] : [r2(t + 1), r2(a1 - a0), r2(h)];
    const at: [number, number, number] =
      r.side === "-x" ? [-1, r2(a0), r2(z0)] : r.side === "+x" ? [r2(outerSize[0] - t), r2(a0), r2(z0)] :
      r.side === "-y" ? [r2(a0), -1, r2(z0)] : [r2(a0), r2(outerSize[1] - t), r2(z0)];
    features.push({ id: `port-${ci}-${port.id}`, type: "box", size, at, op: "cut" });
    const mid = r2((a0 + a1) / 2), zc = r2(z0 + h / 2);
    ports.push({ component: p.c.name, port: port.name, wall: r.side, face, centre: alongX ? [mid, r.side === "-y" ? 0 : r2(outerSize[1]), zc] : [r.side === "-x" ? 0 : r2(outerSize[0]), mid, zc], size: [r2(a1 - a0), r2(h)], verified: port.verified, heightVerified: port.heightVerified });
    if (!port.heightVerified) warn(`${p.c.name} ${port.name}: its height is a typical value, not from the official drawing. Measure your board before printing.`);
    if (!port.verified) warn(`${p.c.name} ${port.name}: its width or position is not fully dimensioned on the official drawing. Measure your board before printing.`);
  }));
  // Cable exit slot: from the floor top up `height`, centred `at` along its wall.
  if (o.cableSlot) {
    const s = o.cableSlot, alongX = s.side === "-y" || s.side === "+y";
    const len = alongX ? outerSize[0] : outerSize[1];
    if (s.width <= 0 || s.height <= 0) warn("Cable slot: width and height must be more than 0 mm.");
    else {
      if (s.at - s.width / 2 < o.wall || s.at + s.width / 2 > len - o.wall) warn(`Cable slot: it runs into a corner of the box (the wall is ${r2(len)} mm long). Move it or make it narrower.`);
      const t = o.wall + 2, size: [number, number, number] = alongX ? [r2(s.width), r2(t), r2(s.height)] : [r2(t), r2(s.width), r2(s.height)];
      const at: [number, number, number] = s.side === "-x" ? [-1, r2(s.at - s.width / 2), o.floor] : s.side === "+x" ? [r2(outerSize[0] - o.wall - 1), r2(s.at - s.width / 2), o.floor]
        : s.side === "-y" ? [r2(s.at - s.width / 2), -1, o.floor] : [r2(s.at - s.width / 2), r2(outerSize[1] - o.wall - 1), o.floor];
      features.push({ id: "cable-slot", type: "box", size, at, op: "cut" });
    }
  }

  const meta = (n: string): Omit<PartDef, "features"> => ({ id: "", name: n, material: "PLA", revision: 1, params: [], mounts: [], source: `Auto-enclosure for ${items.map((p) => p.c.name).join(", ")}: wall ${o.wall}, clearance ${o.clearance}, fit ${o.fit} mm.` });
  const base: PartDef = { ...meta(`${name} base`), features };

  // Lid: a plate the size of the base, with a lip that drops inside the walls (fit on the female side,
  // i.e. the lip is smaller than the cavity by `fit` all round). Printed lip-up; turned over to fit.
  const lip = 1.6;
  const lidFeatures: Feature[] = [
    { id: "plate", type: "box", size: [r2(outerSize[0]), r2(outerSize[1]), o.wall], at: [0, 0, 0], op: "add" },
    { id: "lip", type: "box", size: [r2(inner[0] - 2 * o.fit), r2(inner[1] - 2 * o.fit), o.lipHeight], at: [r2(o.wall + o.fit), r2(o.wall + o.fit), o.wall - 0.01], op: "add" },
    { id: "lip-inside", type: "box", size: [r2(inner[0] - 2 * o.fit - 2 * lip), r2(inner[1] - 2 * o.fit - 2 * lip), o.lipHeight + 1], at: [r2(o.wall + o.fit + lip), r2(o.wall + o.fit + lip), o.wall], op: "cut" },
  ];
  const lidOpenings: Enclosure["lidOpenings"] = [];
  const flipY = (y: number) => r2(outerSize[1] - y);                 // base y → lid y (lid is turned over)
  const freeMin = o.wall + o.fit + lip + 1.5, freeMaxX = outerSize[0] - freeMin, freeMaxY = outerSize[1] - freeMin;
  const keepOut: { min: [number, number]; max: [number, number] }[] = [];
  const lidCut = (id: string, kind: Enclosure["lidOpenings"][number]["kind"], cx: number, cy: number, w: number, d: number, round = false) => {
    lidFeatures.push(round
      ? { id, type: "cylinder", d: r2(w), h: o.wall + 2, at: [r2(cx), r2(cy), -1], axis: "z", op: "cut" }
      : { id, type: "box", size: [r2(w), r2(d), o.wall + 2], at: [r2(cx - w / 2), r2(cy - d / 2), -1], op: "cut" });
    lidOpenings.push({ kind, at: [r2(cx), r2(cy)], size: [r2(w), r2(d)] });
  };
  // Header cable slot: over each board's cable header (e.g. the Pi's GPIO), wide enough for a ribbon plug.
  if (o.headerSlot) items.forEach((p, ci) => {
    const h = p.c.cableHeader;
    if (!h) return;
    const r = placeRect(p, h.x0 - 3, h.y0 - 2.5, h.x1 + 3, h.y1 + 2.5), a = toBase(r.min), b = toBase(r.max);
    const cx = (a[0] + b[0]) / 2, cy = flipY((a[1] + b[1]) / 2), w = b[0] - a[0], d = b[1] - a[1];
    lidCut(`header-slot-${ci}`, "header", cx, cy, w, d);
    keepOut.push({ min: [cx - w / 2 - 2, cy - d / 2 - 2], max: [cx + w / 2 + 2, cy + d / 2 + 2] });
    if (!h.verified) warn(`${p.c.name} ${h.name}: the cable slot is placed from the drawing's layout; part of its position is not dimensioned. Check it lines up before printing.`);
  });
  // Fan mount: opening for the blades and four screw holes (M3 clearance) on the fan's square pattern.
  if (o.fan) {
    const f = FANS[o.fan], at = o.fanAt ? [o.fanAt[0], flipY(o.fanAt[1])] : [outerSize[0] / 2, outerSize[1] / 2];
    const half = o.fan / 2;
    if (at[0] - half < freeMin || at[0] + half > freeMaxX || at[1] - half < freeMin || at[1] + half > freeMaxY) warn(`The ${o.fan} mm fan does not fit inside the lid's lip here: make the box bigger or move the fan.`);
    else {
      lidCut("fan-opening", "fan", at[0], at[1], f.opening, f.opening, true);
      for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) lidCut(`fan-screw-${dx}-${dy}`, "fan-screw", at[0] + (dx * f.spacing) / 2, at[1] + (dy * f.spacing) / 2, SCREWS.M3.clearance, SCREWS.M3.clearance, true);
      keepOut.push({ min: [at[0] - half - 2, at[1] - half - 2], max: [at[0] + half + 2, at[1] + half + 2] });
      const room = outerSize[2] - Math.max(...items.map((p, i) => boardBottoms[i] + p.c.height));
      if (room < 10) warn(`The fan hangs about 10 mm into the box, but there is only ${r2(room)} mm above the tallest part. Make the box taller (top clearance) or move the fan.`);
      warn(`Fan: ${o.fan} mm, screw holes on a ${f.spacing} mm square (the usual pattern for ${o.fan} mm fans: check yours). Fan screws: M3 × 10 self-tapping into the fan frame.`);
    }
  }
  // Vent slots: 2 mm wide, 4 mm apart, across the middle of the lid, skipping the fan and the header slot.
  if (o.vents) {
    const len = Math.min(40, freeMaxY - freeMin - 4), y = outerSize[1] / 2;
    let n = 0;
    for (let x = freeMin + 2; x + 2 <= freeMaxX - 2; x += 6) {
      const r = { min: [x, y - len / 2] as [number, number], max: [x + 2, y + len / 2] as [number, number] };
      if (keepOut.some((k) => r.min[0] < k.max[0] && r.max[0] > k.min[0] && r.min[1] < k.max[1] && r.max[1] > k.min[1])) continue;
      lidCut(`vent-${n++}`, "vent", x + 1, y, 2, len);
    }
    if (!n) warn("No room for vent slots in this lid.");
  }
  const lid: PartDef = { ...meta(`${name} lid`), features: lidFeatures };
  return {
    base, lid, baseAt: [r2(ox), r2(oy), 0],
    cavity: { min: [o.wall, o.wall, o.floor], max: [r2(o.wall + inner[0]), r2(o.wall + inner[1]), r2(outerSize[2])] },
    boardBottoms, ports, standoffs, lidOpenings, warnings,
  };
}

type DataPort = Omit<ComponentPort, "side" | "matingPlug" | "face"> & { side: string; face?: string; matingPlug?: MatingPlug & { note?: string } };
/** The enclosure description of a component from its data file (`data/components/*.json`). */
export function fromComponentData(d: {
  id: string; name: string; outline: { length: number; width: number }; board: { thickness: number }; height: { value: number };
  holes: { name: string; x: number; y: number; d: number }[]; ports: DataPort[];
  headers?: { height: number; jumperAllowance: number; jumperVerified: boolean };
  cableHeader?: { name: string; x0: number; y0: number; x1: number; y1: number; verified: boolean };
  pinRows?: { pins: number; pitch: number; rowSpacing: number; edgeToRow: number; endToFirstPin: number };
  pinsBelow?: { length: number; spacer: number; verified: boolean };
}): EnclosureComponent {
  return {
    id: d.id, name: d.name, length: d.outline.length, width: d.outline.width, boardThickness: d.board.thickness, height: d.height.value, holes: d.holes,
    ports: d.ports.map((p) => ({ ...p, side: p.side as PortSide, face: p.face === "bottom" ? "bottom" : "top", matingPlug: p.matingPlug ? { width: p.matingPlug.width, height: p.matingPlug.height, depth: p.matingPlug.depth, verified: p.matingPlug.verified } : undefined })),
    headers: d.headers ? { height: d.headers.height, jumperAllowance: d.headers.jumperAllowance, jumperVerified: d.headers.jumperVerified } : undefined,
    cableHeader: d.cableHeader ? { name: d.cableHeader.name, x0: d.cableHeader.x0, y0: d.cableHeader.y0, x1: d.cableHeader.x1, y1: d.cableHeader.y1, verified: d.cableHeader.verified } : undefined,
    pinRows: d.pinRows ? { pins: d.pinRows.pins, pitch: d.pinRows.pitch, rowSpacing: d.pinRows.rowSpacing, edgeToRow: d.pinRows.edgeToRow, endToFirstPin: d.pinRows.endToFirstPin } : undefined,
    pinsBelow: d.pinsBelow ? { length: d.pinsBelow.length, spacer: d.pinsBelow.spacer, verified: d.pinsBelow.verified } : undefined,
  };
}
