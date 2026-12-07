// 3D Hardware Lab renderer. Imperative three.js scene built procedurally from board and part
// definitions (no model downloads), so every pad, pin and socket sits exactly where the data says.
// Units: millimetres. Origin: board centre; y is up.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { HW_PART_BY_TYPE } from "@/lib/hwlab/parts";
import { BAND, BLACK, GOLD, TIN, boardMesh, box, clearGroup, cyl, disposeTree, lowPowerGraphics, mat, textTexture, topLabel, wire } from "@/components/three/primitives";
import type { BoardDef, FeatureDef, Footprint, FunctionResult, PartDef, Placement, SlotDef } from "@/lib/hwlab/types";

export type HwTarget = { kind: "slot" | "placement" | "feature" | "board"; id: string };
export type SceneView = "iso" | "top" | "front" | "side";
export type FaultMap = Record<string, "damage" | "dead" | "warn">;
export type SceneProps = {
  board: BoardDef;
  placements: Placement[];
  selected: HwTarget | null;
  /** Slots that would accept the part being placed: they glow. */
  targets: string[];
  lessonSlot: string | null;
  faults: FaultMap;
  outputs: Record<string, FunctionResult["output"]>;
  powered: boolean;
  exploded: boolean;
  xray: boolean;
  focus: boolean;
  labels: boolean;
};
export type SceneEvents = {
  hover: (t: HwTarget | null) => void;
  select: (t: HwTarget | null, at: { x: number; y: number }) => void;
  movePlacement: (id: string, slot: string | null) => void;
  dragSlot: (slot: string | null) => void;
};

// ---------- Footprint geometry (local coordinates, pins along +x) ----------

const PITCH = 2.54;
const row = (n: number, z = 0) => Array.from({ length: n }, (_, i) => ({ x: (i - (n - 1) / 2) * PITCH, z }));
export function footprintHoles(f: Footprint): { x: number; z: number }[] {
  switch (f) {
    case "axial-10": return [{ x: -5.08, z: 0 }, { x: 5.08, z: 0 }];
    case "radial-2": return [{ x: -1.27, z: 0 }, { x: 1.27, z: 0 }];
    case "radial-5": return [{ x: -1.25, z: 0 }, { x: 1.25, z: 0 }];
    case "tactile-4": return [{ x: -3.25, z: -2.25 }, { x: 3.25, z: -2.25 }, { x: -3.25, z: 2.25 }, { x: 3.25, z: 2.25 }];
    case "to220-3": return row(3);
    case "header-2": return row(2);
    case "header-3": return row(3);
    case "header-4": return row(4);
    case "header-6": return row(6);
    case "dip-28": return [...row(14, 3.81), ...row(14, -3.81)];
    case "devkit-38": return [...row(19, 12.7), ...row(19, -12.7)];
    default: return [];
  }
}
/** Footprint size (x by z), for outlines, hit boxes and highlights. */
export const FOOTPRINT_SIZE: Record<Footprint, [number, number]> = {
  "axial-10": [13, 4], "radial-2": [6.5, 6.5], "radial-5": [7, 7], "tactile-4": [8.5, 8], "to220-3": [11, 6], "dip-28": [38, 11],
  "header-2": [5.6, 3.2], "header-3": [8.2, 3.2], "header-4": [10.7, 3.2], "header-6": [15.8, 3.2], "devkit-38": [52, 30],
  "usb-b": [16, 13], "usb-c": [10, 9.5], "dc-jack": [14, 10], microsd: [15, 15], "csi-15": [22, 6], "heatsink-soc": [15, 15],
  "din-1": [18, 85], "din-2": [36, 85], "cable-te": [14, 34],
};
const POLAR_FOOTPRINTS = new Set<Footprint>(["radial-2", "radial-5", "to220-3", "header-2", "header-3", "header-4", "header-6", "dip-28"]);

// ---------- Part models (local frame: slot centre on the board surface, pins along +x) ----------


function legs(holes: { x: number; z: number }[], topY: number, m = TIN()) {
  const g = new THREE.Group();
  for (const h of holes) g.add(cyl(0.25, topY + 1.2, m, h.x, -1.2, h.z));
  return g;
}

function buildPart(part: PartDef, slot: SlotDef): THREE.Group {
  const g = new THREE.Group();
  const holes = footprintHoles(part.footprint);
  switch (part.footprint) {
    case "axial-10": {
      const lead = TIN();
      if (part.type === "link-0") { g.add(wire([[-5.08, 0, 0], [-5.08, 1.2, 0], [5.08, 1.2, 0], [5.08, 0, 0]], 0.3, lead)); break; }
      g.add(wire([[-5.08, -1, 0], [-5.08, 1.6, 0], [-3.2, 1.8, 0]], 0.25, lead), wire([[5.08, -1, 0], [5.08, 1.6, 0], [3.2, 1.8, 0]], 0.25, lead));
      g.add(cyl(1.15, 6.3, mat("#d9c59b", { rough: 0.6 }), 0, 1.8, 0, "x"));
      const bands = (part.keywords ?? "").split(" ").slice(1, 5);
      bands.forEach((b, i) => g.add(cyl(1.2, 0.55, mat(BAND[b] ?? "#888"), -2.3 + i * 1.3 + (i === 3 ? 0.6 : 0), 1.8, 0, "x")));
      break;
    }
    case "radial-2": case "radial-5": {
      if (part.category === "LEDs") {
        const colour = part.type === "led-green" ? "#2fd35a" : "#ff2d22";
        const lens = new THREE.MeshPhysicalMaterial({ color: colour, transparent: true, opacity: 0.72, roughness: 0.15, transmission: 0.2, emissive: "#000000" });
        g.add(legs(holes, 1));
        g.add(cyl(2.9, 1, lens, 0, 1, 0), cyl(2.5, 5, lens, 0, 2, 0));
        const dome = new THREE.Mesh(new THREE.SphereGeometry(2.5, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), lens);
        dome.position.y = 7;
        g.add(dome);
        g.userData.led = lens;
      } else if (part.type === "buzzer-active") {
        g.add(legs(holes, 1));
        g.add(cyl(6, 9.5, BLACK(), 0, 0.5, 0), cyl(1, 0.2, mat("#000"), 0, 10, 0));
        g.add(topLabel("+", 3, 3, 10, "#f5f5f5").translateX(-3.4));
        g.userData.buzzer = true;
      } else if (part.type === "xtal-16m") {
        g.add(legs(holes, 0.5));
        g.add(box(10.5, 3.6, 4.2, TIN(), 0, 0.5, 0));
        const lbl = new THREE.Mesh(new THREE.PlaneGeometry(9, 3), new THREE.MeshBasicMaterial({ map: textTexture(["16.000"], 256, 80, { fg: "#333" }), transparent: true }));
        lbl.position.set(0, 2.3, 2.12); g.add(lbl);
      } else if (part.type === "cap-10u") {
        g.add(legs(holes, 0.6));
        g.add(cyl(2.5, 11, mat("#1d3c8f", { rough: 0.4 }), 0, 0.6, 0));
        const stripe = box(0.2, 10.4, 2.4, mat("#e9eef7"), 2.48, 0.9, 0);
        g.add(stripe);
        g.add(cyl(2.3, 0.15, TIN(), 0, 11.6, 0));
      } else {
        g.add(legs(holes, 1.4));
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 1.4, 24), mat(part.type === "cap-22p" ? "#d7792a" : "#d9a82c", { rough: 0.6 }));
        disc.rotation.x = Math.PI / 2; disc.position.y = 3.6;
        g.add(disc);
        const lbl = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.6), new THREE.MeshBasicMaterial({ map: textTexture([part.type === "cap-22p" ? "220" : "104"], 128, 64, { fg: "#2b2b2b" }), transparent: true }));
        lbl.position.set(0, 3.6, 0.72); g.add(lbl);
      }
      break;
    }
    case "tactile-4":
      g.add(legs(holes, 0.4));
      g.add(box(6, 3.4, 6, BLACK(), 0, 0, 0), box(6.2, 0.3, 6.2, TIN(), 0, 3.4, 0), cyl(1.8, 1.6, mat("#6c7480"), 0, 3.7, 0));
      g.userData.button = g.children[g.children.length - 1];
      break;
    case "to220-3": {
      g.add(legs(holes, 3));
      g.add(box(10, 9, 4.5, BLACK(), 0, 3, 0));
      const tab = box(10, 6.5, 1.3, TIN(), 0, 12, -1.6);
      g.add(tab, cyl(1.8, 1.4, mat("#0b0c0e"), 0, 15.2, -1.6, "z"));
      const lbl = new THREE.Mesh(new THREE.PlaneGeometry(9, 4), new THREE.MeshBasicMaterial({ map: textTexture(["L7805CV"], 256, 112, { fg: "#d9dde3" }), transparent: true }));
      lbl.position.set(0, 7.5, 2.27); g.add(lbl);
      break;
    }
    case "dip-28": {
      const body = box(35.6, 3.4, 7.2, BLACK(), 0, 3.4, 0);
      g.add(body);
      holes.forEach((h) => g.add(box(0.5, 3.6, 0.9, TIN(), h.x, 0.8, h.z * 0.94)));
      g.add(cyl(1.1, 0.4, mat("#0a0a0c"), -17.8, 6.6, 0)); // notch
      g.add(cyl(0.6, 0.1, mat("#40444b"), -15, 6.8, 2));
      g.add(topLabel("ATMEGA328P-PU", 26, 4, 6.8));
      break;
    }
    case "devkit-38": {
      holes.forEach((h) => g.add(cyl(0.3, 9, GOLD(), h.x, 0, h.z)));
      g.add(box(55, 1.6, 28, mat("#121417"), 2, 9, 0));
      g.add(box(18, 3.2, 25.5, TIN(), 14, 10.6, 0), topLabel("ESP32-WROOM-32", 16, 6, 13.8, "#5b6068"));
      g.add(box(6, 0.2, 25.5, mat("#1d4a2a"), 26, 10.6, 0));
      g.add(box(6, 3, 8, TIN(), -24.5, 10.6, 0)); // micro-USB at the USB end
      g.add(box(3, 1.5, 3, BLACK(), -18, 10.6, 9), box(3, 1.5, 3, BLACK(), -18, 10.6, -9));
      g.add(box(3.5, 1.2, 3.5, BLACK(), -12, 10.6, 0));
      break;
    }
    case "header-2": case "header-3": case "header-4": case "header-6":
      buildModule(part, slot, holes, g);
      break;
    case "usb-b": {
      g.add(box(18, 10, 11, mat("#8e959e", { metal: 0.6, rough: 0.35 }), -14, 0.6, 0), box(30, 8, 9, mat("#2b2f35"), -38, 1.6, 0));
      g.add(cyl(2.2, 60, mat("#2b2f35"), -82, 5.6, 0, "x"));
      break;
    }
    case "usb-c": {
      g.add(box(7, 2.4, 8.4, TIN(), -5, 0.2, 0), box(14, 5.6, 11, mat("#e9ecef"), -15, -1.4, 0));
      g.add(cyl(1.8, 50, mat("#e9ecef"), -46, 1.4, 0, "x"));
      break;
    }
    case "dc-jack": {
      g.add(cyl(2.7, 9, TIN(), -4.5, 6.5, 0, "x"), cyl(4.3, 22, BLACK(), -20, 6.5, 0, "x"));
      g.add(cyl(1.8, 40, BLACK(), -50, 6.5, 0, "x"));
      break;
    }
    case "microsd": {
      g.add(box(15, 1, 11, mat("#1c1f24"), -3, -0.8, 0));
      g.add(topLabel("16 GB", 8, 4, 0.2, "#e2e5ea").translateX(-6));
      break;
    }
    case "csi-15": {
      const flex = mat("#f2efe6", { rough: 0.8 });
      g.add(box(16, 30, 0.25, flex, 0, 2, 0));
      g.add(box(16, 4, 0.3, mat("#2f6fd6"), 0, 2, 0.28)); // blue stiffener faces away from the contacts
      g.add(box(25, 24, 1.2, mat("#1c6b35"), 0, 32, 0), cyl(4, 4, BLACK(), 0, 44, 1.2, "z"), cyl(2.5, 0.5, mat("#3d5a80", { metal: 0.5, rough: 0.1 }), 0, 44, 3.3, "z"));
      break;
    }
    case "din-1": case "din-2": {
      // DIN-rail device: 18 mm per module, 85 mm tall, ~70 mm deep (scaled to 45 mm so the board stays readable).
      const w = part.footprint === "din-1" ? 17.6 : 35.6, H = 45;
      const body = mat("#f3f3ef", { rough: 0.55 });
      g.add(box(w, H - 10, 85, body), box(w * 0.92, 10, 45, body, 0, H - 10, 0));
      for (const z of [-36, 36]) g.add(cyl(2.2, 0.8, TIN(), 0, H - 10, z));
      const isMain = part.type === "main-switch", isRcd = part.type.startsWith("rcd");
      const lever = box(isMain ? 14 : 8, 6, 12, mat(isMain ? "#d32f2f" : isRcd ? "#1f5fbf" : "#2b2f35"), isRcd ? -w / 4 : 0, H, -6);
      lever.rotation.x = -0.35;
      g.add(lever);
      if (isRcd) g.add(cyl(2.6, 2, mat("#f2c94c"), w / 4, H, 8));
      const label = isMain ? "100 A  0-I" : isRcd ? `${part.ratingA} A  ${part.type.endsWith("30") ? "30 mA" : "100 mA"}  T` : `B${part.ratingA}`;
      g.add(topLabel(label, w * 0.85, 7, H, "#202428").translateZ(14));
      g.add(topLabel(isMain || isRcd ? "6000" : "6000  ▭", w * 0.7, 4, H, "#5b6068").translateZ(22));
      break;
    }
    case "cable-te": {
      const sheath = mat("#d7d9dc", { rough: 0.7 });
      g.add(box(9.5, 4, 26, sheath, 0, 0, 8));
      const mm = part.csa ?? 2.5, r = Math.max(0.7, Math.sqrt(mm / Math.PI) + 0.4);
      const core = (c: string, tx: number, tz: number) => g.add(wire([[0, 2, -5], [tx * 0.4, 6, -12], [tx, 3, tz]], r, mat(c, { rough: 0.5 })));
      core("#8a4b1f", 0, -40);       // line (brown) up to the MCB
      core("#1f5fbf", -10, -24);     // neutral (blue) to the neutral bar
      core("#4caf50", 10, 32);       // CPC (green-yellow sleeving) to the earth bar
      g.add(topLabel(`${mm} mm²`, 9, 4, 4.1, "#2b2f35").translateZ(14));
      break;
    }
    case "heatsink-soc": {
      const al = mat("#aeb6bf", { metal: 0.7, rough: 0.45 });
      g.add(box(14, 2, 14, al, 0, 0, 0));
      for (let i = 0; i < 6; i++) g.add(box(1, 6, 14, al, -6.3 + i * 2.52, 2, 0));
      break;
    }
  }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/** Plug-in modules stand upright on their header, facing the viewer; leads (servo, fan) run to a body. */
function buildModule(part: PartDef, slot: SlotDef, holes: { x: number; z: number }[], g: THREE.Group) {
  const pcbBlue = mat("#1f4fa8", { rough: 0.55 });
  holes.forEach((h) => g.add(cyl(0.32, 11, GOLD(), h.x, -2.5, h.z)));
  const width = Math.max(holes.length * PITCH + 2, 8);
  const up = (w: number, h: number, m: THREE.Material, y = 8.5) => box(w, h, 1.6, m, 0, y, 0);
  switch (part.type) {
    case "dht22": {
      g.add(up(15.5, 22, pcbBlue));
      g.add(box(15.1, 20, 7.7, mat("#f3f4f1", { rough: 0.8 }), 0, 11, 4.6));
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) g.add(box(1.6, 1.6, 0.4, mat("#9aa0a6"), -4.8 + c * 3.2, 19 + r * 2.8 - 6, 8.5));
      break;
    }
    case "hcsr04": {
      g.add(up(45, 20, pcbBlue));
      for (const x of [-13, 13]) { g.add(cyl(8, 12, TIN(), x, 18.5, 6.8, "z")); g.add(cyl(6.5, 0.4, mat("#2b2f35", { rough: 0.9 }), x, 18.5, 12.9, "z")); }
      g.add(box(6, 3, 2.5, TIN(), 0, 23, 1.6));
      break;
    }
    case "ldr-module": {
      g.add(up(14, 22, mat("#14161a")));
      g.add(cyl(2.5, 2, mat("#c96b2b"), 0, 25, 1.8, "z"));
      g.add(box(3, 1.5, 1.2, mat("#3a3d42"), -3, 13, 1.2), box(3, 1.5, 1.2, mat("#3a3d42"), 3, 13, 1.2));
      break;
    }
    case "oled-i2c": {
      g.add(up(27, 27, mat("#183e8a")));
      g.add(box(26, 15, 1.4, mat("#050607", { rough: 0.15, metal: 0.2 }), 0, 15, 1.4));
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(23, 11.5), new THREE.MeshBasicMaterial({ map: textTexture(["", "", "", ""], 256, 128, { bg: "#020304" }) }));
      screen.position.set(0, 22.4, 2.12);
      g.add(screen);
      g.userData.screen = screen;
      break;
    }
    case "relay-module": {
      g.add(up(17, 26, pcbBlue));
      g.add(box(15, 15.5, 12.5, mat("#1e58c9", { rough: 0.4 }), 0, 16, 7.6), topLabel("SRD-05VDC", 14, 4, 31.5, "#f2f4f8").translateZ(7.6));
      g.add(box(15, 9, 7, mat("#1f8f4a"), 0, 9, -4.6));
      const ledM = mat("#5a1010", { emissive: "#000000" });
      g.add(box(1.6, 1, 1, ledM, -6, 30, 1.2));
      g.userData.relayLed = ledM;
      break;
    }
    case "hc05": {
      g.add(up(width + 12, 37, pcbBlue));
      g.add(box(13, 27, 2.2, mat("#0f6b3d"), 0, 17, 1.8));
      g.add(box(9, 9, 1.5, TIN(), 0, 23, 3.2));
      break;
    }
    case "servo-sg90": {
      g.add(box(7.6, 14, 2.6, BLACK(), 0, 8.5, 0));
      const cols = ["#5b3a1e", "#c62828", "#f28c13"];
      cols.forEach((c, i) => g.add(wire([[holes[i].x, 22, 0], [holes[i].x, 34, 0], [20, 30, 2 + i * 0.6], [36, 14, 4 + i * 0.6]], 0.45, mat(c))));
      const body = new THREE.Group();
      body.position.set(44, 0, 6);
      body.add(box(23, 22.5, 12.2, mat("#2f7fd8", { rough: 0.4 }), 0, 0, 0), box(32, 2.5, 12.2, mat("#2f7fd8", { rough: 0.4 }), 0, 15.5, 0));
      body.add(cyl(5.8, 4, mat("#2f7fd8"), 5.9, 22.5, 0));
      const horn = new THREE.Group();
      horn.position.set(5.9, 27.5, 0);
      horn.add(cyl(3, 1.5, mat("#f1f1f1"), 0, 0, 0), box(18, 1.5, 4, mat("#f1f1f1"), 7, 0, 0));
      body.add(horn);
      g.add(body);
      g.userData.horn = horn;
      break;
    }
    case "fan-5v": {
      g.add(box(5.4, 6, 2.6, BLACK(), 0, 8.5, 0));
      g.add(wire([[-1.27, 14, 0], [-1.27, 20, 0], [6, 26, 12], [9, 24, 22]], 0.4, mat("#c62828")));
      g.add(wire([[1.27, 14, 0], [1.27, 20, 0], [8, 26, 12], [11, 24, 22]], 0.4, BLACK()));
      const frame = new THREE.Group();
      frame.position.set(9, 24, 23);
      frame.add(box(30, 7, 30, mat("#1b1d21", { rough: 0.8 }), 0, 0, 0));
      const blades = new THREE.Group();
      blades.position.y = 7.2;
      for (let i = 0; i < 7; i++) { const b = box(12, 0.6, 4, mat("#2a2d33"), 7, 0, 0); b.rotation.y = 0; const arm = new THREE.Group(); arm.rotation.y = (i / 7) * Math.PI * 2; b.rotation.x = 0.35; arm.add(b); blades.add(arm); }
      blades.add(cyl(5, 1, mat("#1b1d21"), 0, -0.2, 0));
      frame.add(blades);
      g.add(frame);
      g.userData.fan = blades;
      break;
    }
    default:
      g.add(up(width, 18, pcbBlue));
  }
  void slot;
}

// ---------- Board, features, silkscreen ----------

const S = 8; // silkscreen pixels per millimetre
function silkscreen(board: BoardDef) {
  const W = Math.round(board.width * S), D = Math.round(board.depth * S);
  const c = document.createElement("canvas");
  c.width = W; c.height = D;
  const g = c.getContext("2d")!;
  const px = (x: number) => (x + board.width / 2) * S, pz = (z: number) => (z + board.depth / 2) * S;
  g.strokeStyle = board.silk; g.fillStyle = board.silk; g.lineWidth = 0.22 * S;
  g.textAlign = "center"; g.textBaseline = "middle";
  // Board title along the bottom edge.
  g.font = `700 ${2.6 * S}px system-ui, sans-serif`;
  g.fillText(board.name.toUpperCase(), W / 2, D - 3 * S);
  for (const slot of board.slots) {
    if ((slot.y ?? 0) !== 0 && slot.footprint !== "header-2") continue;
    const [sw, sd] = FOOTPRINT_SIZE[slot.footprint];
    const a = ((slot.angle ?? 0) * Math.PI) / 180;
    g.save();
    g.translate(px(slot.x), pz(slot.z));
    g.rotate(-a);
    if (slot.footprint !== "header-2" && slot.footprint !== "heatsink-soc") g.strokeRect((-sw / 2) * S, (-sd / 2) * S, sw * S, sd * S);
    // Pads: gold rings, the first one square on polarised footprints (+ / pin 1).
    footprintHoles(slot.footprint).forEach((h, i) => {
      if (slot.footprint === "header-2") return;
      g.fillStyle = "#d4a843";
      if (i === 0 && POLAR_FOOTPRINTS.has(slot.footprint)) g.fillRect((h.x - 0.85) * S, (h.z - 0.85) * S, 1.7 * S, 1.7 * S);
      else { g.beginPath(); g.arc(h.x * S, h.z * S, 0.85 * S, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = "#1a1a1a"; g.beginPath(); g.arc(h.x * S, h.z * S, 0.42 * S, 0, Math.PI * 2); g.fill();
    });
    g.fillStyle = board.silk;
    if (slot.footprint === "radial-2" || slot.footprint === "radial-5") { g.font = `700 ${2 * S}px system-ui`; g.fillText("+", -3.2 * S, -2.6 * S); }
    if (slot.footprint === "dip-28") { g.beginPath(); g.arc((-sw / 2) * S, 0, 1.4 * S, -Math.PI / 2, Math.PI / 2); g.stroke(); }
    if (slot.footprint === "to220-3") { g.fillRect((-sw / 2) * S, (-sd / 2) * S, sw * S, 0.5 * S); }
    g.restore();
    g.font = `700 ${1.9 * S}px system-ui, sans-serif`;
    if (slot.footprint !== "header-2") g.fillText(slot.ref, px(slot.x), pz(slot.z) - (FOOTPRINT_SIZE[slot.footprint][1] / 2 + 1.4) * S);
  }
  for (const f of board.features) {
    if (f.kind === "mount-hole") { g.strokeStyle = "#d4a843"; g.lineWidth = 0.9 * S; g.beginPath(); g.arc(px(f.x), pz(f.z), (f.w / 2 + 0.6) * S, 0, Math.PI * 2); g.stroke(); g.strokeStyle = board.silk; g.lineWidth = 0.22 * S; }
    if (f.kind === "smd" && f.h <= 0.1) { g.font = `800 ${1.6 * S}px system-ui`; g.fillText("STEMBuild", px(f.x), pz(f.z)); }
    if (f.kind === "header-male" && f.rows === 2) { g.fillRect(px(f.x - f.w / 2) - 0.3 * S, pz(f.z + f.d / 2) + 0.4 * S, 1.2 * S, 1.2 * S); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(board.width, board.depth), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6 }));
  plane.rotation.x = -Math.PI / 2;
  return plane;
}

function buildFeature(f: FeatureDef): THREE.Group {
  const g = new THREE.Group();
  g.position.set(f.x, 0, f.z);
  switch (f.kind) {
    case "chip": case "smd": {
      if (f.h <= 0.1) break;
      g.add(box(f.w, f.h, f.d, mat(f.colour ?? "#17191d", { rough: f.colour ? 0.35 : 0.7, metal: f.colour ? 0.4 : 0 }), 0, 0.2, 0));
      if (f.w > 20) { const n = Math.round(f.w / PITCH); for (let i = 0; i < n; i++) for (const s of [-1, 1]) g.add(box(0.5, 1.2, 1, TIN(), (i - (n - 1) / 2) * PITCH, 0, s * (f.d / 2 + 0.3))); }
      g.add(topLabel(f.label.toUpperCase(), Math.min(f.w * 0.85, 24), Math.min(f.d * 0.5, 4), f.h + 0.2, f.colour ? "#3a3f46" : "#c9ced6"));
      break;
    }
    case "header-male": case "header-female": {
      const rows = f.rows ?? 1, n = f.pinLabels?.length ? Math.ceil(f.pinLabels.length / rows) : Math.max(2, Math.round(f.w / PITCH));
      const along = f.pinAxis === "z" ? "z" : "x";
      const len = n * PITCH, wid = rows * PITCH;
      g.add(along === "x" ? box(len, 2.5, wid, BLACK()) : box(wid, 2.5, len, BLACK()));
      for (let i = 0; i < n; i++) for (let r = 0; r < rows; r++) {
        const a = (i - (n - 1) / 2) * PITCH, b = (r - (rows - 1) / 2) * PITCH * (rows > 1 ? -1 : 1);
        const pin = box(0.64, f.h, 0.64, GOLD(), along === "x" ? a : b, 0, along === "x" ? b : a);
        g.add(pin);
      }
      break;
    }
    case "usb-b": case "usb-a": case "ethernet": case "micro-hdmi": case "usb-c":
      g.add(box(f.w, f.h, f.d, mat(f.kind === "usb-a" ? "#b8bec6" : "#b8bec6", { metal: 0.75, rough: 0.35 })));
      if (f.kind === "usb-a") g.add(box(f.w + 0.2, f.h * 0.3, f.d * 0.6, mat(f.colour ?? "#20242a"), 0.2, f.h * 0.15, 0), box(f.w + 0.2, f.h * 0.3, f.d * 0.6, mat(f.colour ?? "#20242a"), 0.2, f.h * 0.6, 0));
      if (f.kind === "ethernet") g.add(box(0.2, 6, 9, mat("#0d0e10"), f.w / 2 + 0.05, 3.5, 0));
      break;
    case "dc-jack":
      g.add(box(f.w, f.h, f.d, mat(f.colour ?? "#16181c", { rough: 0.6 })), cyl(f.h * 0.3, 0.6, mat("#050505"), -f.w / 2 - 0.3, f.h / 2, 0, "x"));
      break;
    case "crystal": g.add(box(f.w, f.h, f.d, TIN())); break;
    case "can": g.add(box(f.w, f.h, f.d, mat(f.colour ?? "#c0c6cc", { metal: 0.8, rough: 0.3 }))); break;
    case "regulator": g.add(box(f.w, f.h, f.d, BLACK()), box(f.w, 0.4, 2, TIN(), 0, 0, -f.d / 2 - 1)); break;
    case "button": g.add(box(f.w, f.h, f.d, TIN()), cyl(1.6, 1.2, mat("#2a2d33"), 0, f.h, 0)); break;
    case "ribbon": g.add(box(f.w, f.h, f.d, mat(f.colour ?? "#f4f1e8")), box(f.w + 0.4, 1.2, f.d, BLACK(), 0, f.h, 0)); break;
    case "led-smd": {
      const m = mat("#3a2a10", { emissive: "#000000" });
      g.add(box(f.w, f.h, f.d, m));
      g.userData.powerLed = { m, colour: f.colour ?? "#ffd166" };
      break;
    }
    case "module": g.add(box(f.w, f.h, f.d, mat(f.colour ?? "#1f4fa8"))); break;
    default: break;
  }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

/** The fixed socket a slot provides (female headers, DIP socket, receptacles), drawn even when empty. */
function buildFixture(slot: SlotDef): THREE.Group | null {
  const g = new THREE.Group();
  const holes = footprintHoles(slot.footprint);
  switch (slot.footprint) {
    case "header-3": case "header-4": case "header-6": {
      g.add(box(holes.length * PITCH, 8.5, 2.5, BLACK()));
      holes.forEach((h) => g.add(box(1, 0.1, 1, mat("#000"), h.x, 8.5, 0)));
      return g;
    }
    case "dip-28": {
      const frame = BLACK();
      g.add(box(36, 3, 1.6, frame, 0, 0, 3.81), box(36, 3, 1.6, frame, 0, 0, -3.81), box(1.6, 3, 9.2, frame, -17.2, 0, 0), box(1.6, 3, 9.2, frame, 17.2, 0, 0));
      g.add(cyl(1, 0.4, mat("#000"), -17.2, 3, 0));
      return g;
    }
    case "devkit-38": {
      g.add(box(48.6, 8.5, 2.5, BLACK(), 0, 0, 12.7), box(48.6, 8.5, 2.5, BLACK(), 0, 0, -12.7));
      return g;
    }
    case "usb-c": g.add(box(7.5, 3.2, 9, TIN(), 1, 0, 0)); return g;
    case "dc-jack": g.add(box(14, 11, 9, BLACK(), 2, 0, 0), cyl(3.2, 0.6, mat("#050505"), -5.2, 6.5, 0, "x")); return g;
    case "microsd": g.add(box(12, 1.6, 11.5, TIN(), 2, -1.2, 0)); return g;
    case "csi-15": g.add(box(22, 3.4, 5, mat("#f4f1e8")), box(22.4, 1.2, 5.2, BLACK(), 0, 3.4, 0)); return g;
    default: return null;
  }
}

// ---------- The scene ----------

type Entry = { group: THREE.Group; target: HwTarget; baseY: number; exploded: number };

export class HwScene {
  private renderer: THREE.WebGLRenderer;
  private labelRenderer: CSS2DRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private root = new THREE.Group();
  private boardGroup = new THREE.Group();
  private partsGroup = new THREE.Group();
  private overlay = new THREE.Group();
  private labelGroup = new THREE.Group();
  private entries: Entry[] = [];
  private baseGroup: THREE.Group | null = null;
  private boardMaterials: THREE.Material[] = [];
  private slotBoxes = new Map<string, THREE.Mesh>();
  private props: SceneProps | null = null;
  private builtBoard = "";
  private builtParts = "";
  private builtLabels = "";
  private screenText = new Map<string, string>();
  private hover: HwTarget | null = null;
  private drag: { id: string; startX: number; startY: number; moved: boolean; slot: string | null } | null = null;
  private camTween: { from: THREE.Vector3; to: THREE.Vector3; t0: number } | null = null;
  private explodeT = 0;
  private ray = new THREE.Raycaster();
  private resize: ResizeObserver;
  private disposed = false;
  /** Draw only when something changed: an idle lab costs no CPU or battery. */
  private dirty = true;
  private overlayKey = "";
  private outputsKey = "";
  readonly lowPower: boolean;

  constructor(private container: HTMLElement, private events: SceneEvents) {
    // Weak or software graphics (old laptops, remote desktops, locked-down school PCs): drop shadows,
    // anti-aliasing and high-DPI rendering so the lab stays responsive.
    this.lowPower = lowPowerGraphics();
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.lowPower, alpha: false, powerPreference: "default" });
    this.renderer.setPixelRatio(this.lowPower ? 1 : Math.min(window.devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = !this.lowPower;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.className = "hw-canvas";
    container.appendChild(this.renderer.domElement);
    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.domElement.className = "hw-labels";
    container.appendChild(this.labelRenderer.domElement);

    this.scene.background = new THREE.Color("#e9eef3");
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 4000);
    this.camera.position.set(90, 90, 120);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minDistance = 25;
    this.controls.maxDistance = 600;
    this.controls.maxPolarAngle = Math.PI * 0.94;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener("change", () => { this.dirty = true; });

    const hemi = new THREE.HemisphereLight("#ffffff", "#8a96a3", 1.4);
    const sun = new THREE.DirectionalLight("#ffffff", 2.2);
    sun.position.set(60, 140, 80);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -90; sc.right = 90; sc.top = 90; sc.bottom = -90; sc.near = 10; sc.far = 400;
    sun.shadow.bias = -0.0008;
    const fill = new THREE.DirectionalLight("#cfe0ff", 0.6);
    fill.position.set(-80, 60, -60);
    this.scene.add(hemi, sun, fill);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.ShadowMaterial({ opacity: 0.14 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = -30; floor.receiveShadow = true;
    this.scene.add(floor);
    const grid = new THREE.GridHelper(600, 60, "#c4ccd6", "#d6dde5");
    grid.position.y = -29.9;
    this.scene.add(grid);

    this.root.add(this.boardGroup, this.partsGroup, this.overlay, this.labelGroup);
    this.scene.add(this.root);

    const el = this.renderer.domElement;
    el.addEventListener("pointermove", this.onMove);
    el.addEventListener("pointerdown", this.onDown);
    el.addEventListener("pointerup", this.onUp);
    el.addEventListener("pointerleave", this.onLeave);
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
    el.removeEventListener("pointerleave", this.onLeave);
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

  update(props: SceneProps) {
    this.props = props;
    if (this.builtBoard !== props.board.id) { this.buildBoard(props.board); this.setView("iso", true); }
    const partsKey = props.board.id + JSON.stringify(props.placements.map((p) => [p.id, p.part, p.slot, p.rot]));
    if (partsKey !== this.builtParts) this.buildParts(props);
    const labelKey = `${props.board.id}|${props.labels}|${props.exploded}`;
    if (labelKey !== this.builtLabels) this.buildLabels(props);
    const outKey = JSON.stringify([props.outputs, props.powered]);
    if (outKey !== this.outputsKey) { this.outputsKey = outKey; this.dirty = true; }
    if (this.overlayKeyFor(props) !== this.overlayKey) this.paintOverlay();
    this.applyOutputs(props);
  }

  private overlayKeyFor(p: SceneProps) {
    return JSON.stringify([p.board.id, p.selected, p.targets, p.lessonSlot, p.faults, this.hover, p.xray, p.focus, this.builtParts]);
  }

  setView(view: SceneView, instant = false) {
    const b = this.props?.board;
    const aspect = this.camera.aspect || 1.5;
    const L = (b ? Math.max(b.width, b.depth) : 80) * Math.max(1, 1.35 / aspect);
    const to = view === "top" ? new THREE.Vector3(0, L * 1.9, 0.01) : view === "front" ? new THREE.Vector3(0, L * 0.45, L * 1.75) : view === "side" ? new THREE.Vector3(L * 1.75, L * 0.45, 0) : new THREE.Vector3(L * 0.95, L * 1.0, L * 1.25);
    this.controls.target.set(0, 0, 0);
    if (instant) { this.camera.position.copy(to); this.camTween = null; }
    else this.camTween = { from: this.camera.position.clone(), to, t0: performance.now() };
    this.dirty = true;
  }

  zoomBy(factor: number) {
    const dir = this.camera.position.clone().sub(this.controls.target);
    const len = THREE.MathUtils.clamp(dir.length() * factor, this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).add(dir.setLength(len));
    this.dirty = true;
  }

  /** Where a slot appears on screen (client pixels): used by browser tests to click and drop like a user. */
  screenPoint(slotId: string): { x: number; y: number } | null {
    const b = this.props?.board;
    const s = b?.slots.find((x) => x.id === slotId);
    if (!b || !s) return null;
    const v = new THREE.Vector3(s.x, b.thickness + (s.y ?? 0) + 1, s.z).project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
  }

  /** The best slot under a screen point for a part type (nearest fitting slot within reach). */
  slotAt(clientX: number, clientY: number, partType: string | null, exclude?: string): string | null {
    const b = this.props?.board;
    const part = partType ? HW_PART_BY_TYPE[partType] : null;
    if (!b) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), this.camera);
    // Direct hits on a slot box win; otherwise the nearest fitting slot to where the ray meets the board.
    const hits = this.ray.intersectObjects([...this.slotBoxes.values()], false);
    for (const h of hits) { const id = h.object.userData.slot as string; const s = b.slots.find((x) => x.id === id); if (s && id !== exclude && (!part || s.footprint === part.footprint)) return id; }
    const p = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -b.thickness), p)) return null;
    let best: string | null = null, bestD = Infinity;
    for (const s of b.slots) {
      if (s.id === exclude || (part && s.footprint !== part.footprint)) continue;
      const [w, d] = FOOTPRINT_SIZE[s.footprint];
      const reach = Math.max(9, Math.max(w, d) / 2 + 4);
      const dist = Math.hypot(p.x - s.x, p.z - s.z);
      if (dist < reach && dist < bestD) { best = s.id; bestD = dist; }
    }
    return best;
  }

  // ---------- building ----------

  private buildBoard(board: BoardDef) {
    clearGroup(this.boardGroup);
    this.slotBoxes.clear();
    this.boardMaterials = [];
    const holes = board.features.filter((f) => f.kind === "mount-hole").map((f) => ({ x: f.x, z: f.z, r: f.w / 2 }));
    const pcb = boardMesh(board.width, board.depth, board.thickness, board.colour, holes);
    pcb.userData.target = { kind: "board", id: board.id } satisfies HwTarget;
    const silk = silkscreen(board);
    silk.position.y = board.thickness + 0.03;
    this.boardGroup.add(pcb, silk);
    this.boardMaterials.push(pcb.material as THREE.Material, silk.material as THREE.Material);
    for (const f of board.features) {
      const g = buildFeature(f);
      g.position.y = board.thickness;
      g.userData.target = { kind: "feature", id: f.id } satisfies HwTarget;
      this.boardGroup.add(g);
    }
    for (const slot of board.slots) {
      const y = board.thickness + (slot.y ?? 0);
      const fx = (slot.y ?? 0) < 0 && (slot.footprint === "usb-b" || slot.footprint === "dc-jack") ? null : buildFixture(slot);
      if (fx) { fx.position.set(slot.x, y, slot.z); fx.rotation.y = ((slot.angle ?? 0) * Math.PI) / 180; fx.userData.target = { kind: "slot", id: slot.id } satisfies HwTarget; this.boardGroup.add(fx); }
      const [w, d] = FOOTPRINT_SIZE[slot.footprint];
      const hit = new THREE.Mesh(new THREE.BoxGeometry(w, 4, d), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.set(slot.x, y + 2, slot.z);
      hit.rotation.y = ((slot.angle ?? 0) * Math.PI) / 180;
      hit.userData = { slot: slot.id, target: { kind: "slot", id: slot.id } satisfies HwTarget };
      this.slotBoxes.set(slot.id, hit);
      this.boardGroup.add(hit);
    }
    // A board underneath (the Uno under the shield), with the female headers the shield plugs into.
    this.baseGroup = null;
    if (board.base) {
      const base = new THREE.Group();
      const bm = boardMesh(board.base.width, board.base.depth, board.base.thickness, board.base.colour, []);
      base.add(bm);
      this.boardMaterials.push(bm.material as THREE.Material);
      const label = new THREE.Mesh(new THREE.PlaneGeometry(30, 5), new THREE.MeshBasicMaterial({ map: textTexture([board.base.name.toUpperCase()], 512, 86, { fg: "#e8f2f8" }), transparent: true }));
      label.rotation.x = -Math.PI / 2; label.position.set(14, board.base.thickness + 0.03, -2);
      base.add(label);
      for (const f of board.base.features) { const g = buildFeature(f); g.position.y = board.base.thickness; g.userData.target = { kind: "feature", id: f.id } satisfies HwTarget; base.add(g); }
      for (const f of board.features.filter((x) => x.kind === "header-male")) base.add(box(f.w, 8.5, 2.5, BLACK(), f.x, board.base.thickness, f.z));
      base.position.y = -board.base.gap - board.base.thickness;
      base.userData.baseY = base.position.y;
      this.baseGroup = base;
      this.boardGroup.add(base);
    }
    this.builtBoard = board.id;
    this.dirty = true;
    this.builtParts = "";
    this.builtLabels = "";
    this.screenText.clear();
  }

  private buildParts(props: SceneProps) {
    clearGroup(this.partsGroup);
    this.entries = [];
    const b = props.board;
    props.placements.forEach((p, i) => {
      const part = HW_PART_BY_TYPE[p.part];
      const slot = b.slots.find((s) => s.id === p.slot);
      if (!part || !slot) return;
      const g = buildPart(part, slot);
      const baseY = b.thickness + (slot.y ?? 0);
      g.position.set(slot.x, baseY, slot.z);
      g.rotation.y = ((slot.angle ?? 0) * Math.PI) / 180 + (p.rot === 180 ? Math.PI : 0);
      const target: HwTarget = { kind: "placement", id: p.id };
      g.userData.target = target;
      g.userData.slot = p.slot;
      this.partsGroup.add(g);
      this.entries.push({ group: g, target, baseY, exploded: 16 + (i % 3) * 7 });
    });
    this.builtParts = props.board.id + JSON.stringify(props.placements.map((p) => [p.id, p.part, p.slot, p.rot]));
    this.screenText.clear();
    this.dirty = true;
  }

  private buildLabels(props: SceneProps) {
    for (const child of [...this.labelGroup.children]) { this.labelGroup.remove(child); (child as CSS2DObject).element?.remove(); }
    this.builtLabels = `${props.board.id}|${props.labels}|${props.exploded}`;
    this.dirty = true;
    if (!props.labels) return;
    const b = props.board;
    const add = (text: string, x: number, y: number, z: number, cls: string) => {
      const el = document.createElement("div");
      el.className = `hw-label ${cls}`;
      el.textContent = text;
      const o = new CSS2DObject(el);
      o.position.set(x, y, z);
      this.labelGroup.add(o);
    };
    for (const s of b.slots) {
      if (s.footprint === "header-2") continue;
      add(s.ref, s.x, b.thickness + (s.y ?? 0) + 3, s.z - FOOTPRINT_SIZE[s.footprint][1] / 2 - 2, "hw-label-ref");
    }
    for (const f of [...b.features, ...(props.exploded ? b.base?.features ?? [] : [])]) {
      const onBase = b.base?.features.includes(f);
      const y = onBase ? -(b.base!.gap) + f.h : b.thickness + f.h + 1;
      if (f.pinLabels?.length) {
        const rows = f.rows ?? 1, n = Math.ceil(f.pinLabels.length / rows);
        f.pinLabels.forEach((label, i) => {
          if (!label) return;
          const col = rows > 1 ? Math.floor(i / 2) : i, r = rows > 1 ? i % 2 : 0;
          const a = (col - (n - 1) / 2) * PITCH;
          const off = rows > 1 ? (r === 0 ? PITCH / 2 + 2.2 : -PITCH / 2 - 2.2) : -2.6;
          add(label, f.x + a, y + 0.5, f.z + off, `hw-label-pin${rows > 1 ? (r === 0 ? " inner" : " outer") : ""}`);
        });
      } else if (f.kind !== "mount-hole" && !(f.kind === "smd" && f.h <= 0.1)) add(f.label, f.x, y + 2, f.z, "hw-label-feature");
    }
  }

  // ---------- per-frame visuals ----------

  private paintOverlay() {
    const props = this.props;
    if (!props) return;
    this.overlayKey = this.overlayKeyFor(props);
    this.dirty = true;
    clearGroup(this.overlay);
    const b = props.board;
    const ring = (slotId: string, colour: string, opacity: number, grow = 0, name = "") => {
      const s = b.slots.find((x) => x.id === slotId);
      if (!s) return;
      const [w, d] = FOOTPRINT_SIZE[s.footprint];
      const m = new THREE.Mesh(new THREE.BoxGeometry(w + 2 + grow, 1.2, d + 2 + grow), new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false }));
      m.position.set(s.x, b.thickness + (s.y ?? 0) + 0.6, s.z);
      m.rotation.y = ((s.angle ?? 0) * Math.PI) / 180;
      m.userData.pulse = name;
      this.overlay.add(m);
    };
    for (const id of props.targets) ring(id, "#14b8a6", 0.35, 0, "target");
    if (props.lessonSlot) ring(props.lessonSlot, "#f59e0b", 0.5, 2);
    for (const [slot, f] of Object.entries(props.faults)) ring(slot, f === "damage" ? "#ef4444" : f === "dead" ? "#f97316" : "#eab308", 0.4, 1);
    const sel = props.selected;
    const outline = (t: HwTarget | null, colour: string) => {
      const obj = t ? this.objectFor(t) : null;
      if (!obj) return;
      const helper = new THREE.Box3Helper(new THREE.Box3().setFromObject(obj).expandByScalar(0.8), colour);
      this.overlay.add(helper);
    };
    outline(sel, "#0172e5");
    if (this.hover && (!sel || this.hover.id !== sel.id)) outline(this.hover, "#64748b");
    this.applyTransparency();
  }

  private objectFor(t: HwTarget): THREE.Object3D | null {
    if (t.kind === "placement") return this.entries.find((e) => e.target.id === t.id)?.group ?? null;
    if (t.kind === "slot") return this.slotBoxes.get(t.id) ?? null;
    if (t.kind === "feature") { let found: THREE.Object3D | null = null; this.boardGroup.traverse((o) => { if (!found && (o.userData.target as HwTarget | undefined)?.kind === "feature" && o.userData.target.id === t.id) found = o; }); return found; }
    return null;
  }

  private applyTransparency() {
    const p = this.props;
    if (!p) return;
    const dimBoard = p.xray;
    for (const m of this.boardMaterials) { m.transparent = true; m.opacity = dimBoard ? 0.22 : 1; m.depthWrite = !dimBoard; }
    const focusId = p.focus && p.selected ? p.selected.id : null;
    const setOpacity = (obj: THREE.Object3D, o: number) => obj.traverse((x) => {
      const mesh = x as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const m of ([] as THREE.Material[]).concat(mesh.material)) {
        if ((m as THREE.MeshBasicMaterial).visible === false) continue;
        if (m.userData.baseOpacity === undefined) m.userData.baseOpacity = m.opacity;
        m.transparent = o < 1 || m.userData.baseOpacity < 1 || m.transparent;
        m.opacity = Math.min(m.userData.baseOpacity as number, o);
      }
    });
    for (const child of this.boardGroup.children) {
      const t = child.userData.target as HwTarget | undefined;
      if (t?.kind === "feature" || t?.kind === "slot" || child === this.baseGroup) setOpacity(child, dimBoard ? 0.3 : focusId && t?.id !== focusId ? 0.25 : 1);
    }
    for (const e of this.entries) setOpacity(e.group, focusId && e.target.id !== focusId ? 0.2 : 1);
  }

  private tick = (now: number) => {
    if (this.disposed) return;
    const p = this.props;
    let moving = this.controls.update();
    // Exploded view: parts lift, a base board drops.
    const target = p?.exploded ? 1 : 0;
    if (Math.abs(target - this.explodeT) > 0.002) {
      this.explodeT += (target - this.explodeT) * 0.14;
      if (Math.abs(target - this.explodeT) <= 0.002) this.explodeT = target;
      for (const e of this.entries) e.group.position.y = e.baseY + e.exploded * this.explodeT;
      if (this.baseGroup) this.baseGroup.position.y = (this.baseGroup.userData.baseY as number) - 22 * this.explodeT;
      moving = true;
    }
    if (this.camTween) {
      const k = Math.min(1, (now - this.camTween.t0) / 450);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      this.camera.position.lerpVectors(this.camTween.from, this.camTween.to, e);
      if (k >= 1) this.camTween = null;
      moving = true;
    }
    if (p && this.animateMotion(p, now)) moving = true;
    if (!moving && !this.dirty) return;
    this.dirty = false;
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  };

  /** Outputs that change state rather than move: LEDs, relay indicator, OLED text, power LEDs. */
  private applyOutputs(p: SceneProps) {
    for (const e of this.entries) {
      const slot = e.group.userData.slot as string;
      const out = p.outputs[slot];
      const u = e.group.userData;
      if (u.led) { const lens = u.led as THREE.MeshPhysicalMaterial; const on = Boolean(out?.ledOn); lens.emissive.set(on ? (out?.ledColour ?? "#ff2d22") : "#000000"); lens.emissiveIntensity = on ? 2.2 : 0; lens.opacity = on ? 0.95 : 0.72; }
      if (u.relayLed) (u.relayLed as THREE.MeshStandardMaterial).emissive.set(out?.relay ? "#ff2020" : "#000000");
      if (u.screen && out?.bitmap) {
        const key = `bitmap:${out.bitmapVersion ?? 0}`;
        if (this.screenText.get(slot) !== key) {
          this.screenText.set(slot, key);
          const c = document.createElement("canvas");
          c.width = 256; c.height = 128;
          const g = c.getContext("2d")!;
          g.fillStyle = "#020304"; g.fillRect(0, 0, 256, 128);
          g.fillStyle = "#7fd8ff";
          for (let page = 0; page < 8; page++) for (let col = 0; col < 128; col++) {
            const byte = out.bitmap[page * 128 + col];
            if (byte) for (let bit = 0; bit < 8; bit++) if (byte & (1 << bit)) g.fillRect(col * 2, (page * 8 + bit) * 2, 2, 2);
          }
          const t = new THREE.CanvasTexture(c);
          t.colorSpace = THREE.SRGBColorSpace;
          t.magFilter = THREE.NearestFilter;
          const m = (u.screen as THREE.Mesh).material as THREE.MeshBasicMaterial;
          m.map?.dispose(); m.map = t; m.needsUpdate = true;
        }
      } else if (u.screen) {
        const text = out?.screen ? out.screen.join("|") : "";
        if (this.screenText.get(slot) !== text) {
          this.screenText.set(slot, text);
          const m = (u.screen as THREE.Mesh).material as THREE.MeshBasicMaterial;
          m.map?.dispose();
          m.map = textTexture(out?.screen ?? ["", "", "", ""], 256, 128, { bg: "#020304", fg: "#7fd8ff", align: "left", font: 22, mono: true });
          m.needsUpdate = true;
        }
      }
    }
    this.boardGroup.traverse((o) => {
      const led = o.userData.powerLed as { m: THREE.MeshStandardMaterial; colour: string } | undefined;
      if (led) led.m.emissive.set(p.powered ? led.colour : "#000000");
    });
  }

  /** Outputs that move every frame: a spinning fan, a sweeping servo, a buzzing buzzer. True while moving. */
  private animateMotion(p: SceneProps, now: number) {
    let moving = false;
    for (const e of this.entries) {
      const out = p.outputs[e.group.userData.slot as string];
      const u = e.group.userData;
      if (u.horn && out?.servoAngle !== undefined) {
        const horn = u.horn as THREE.Group;
        const goal = ((out.servoAngle - 90) * Math.PI) / 180;
        if (Math.abs(goal - horn.rotation.y) > 0.002) { horn.rotation.y += (goal - horn.rotation.y) * 0.2; moving = true; }
      }
      if (u.fan && out?.fan) { (u.fan as THREE.Group).rotation.y += this.lowPower ? 0.9 : 0.45; moving = true; }
      if (u.buzzer) {
        const k = out?.buzzer ? 1 + Math.sin(now / 30) * 0.015 : 1;
        if (k !== e.group.scale.x) { e.group.scale.setScalar(k); moving = true; }
      }
    }
    return moving;
  }

  // ---------- pointer ----------

  private pick(ev: PointerEvent): HwTarget | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((ev.clientX - rect.left) / rect.width) * 2 - 1, -((ev.clientY - rect.top) / rect.height) * 2 + 1), this.camera);
    const hits = this.ray.intersectObjects([this.partsGroup, this.boardGroup], true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.target) o = o.parent;
      const t = o?.userData.target as HwTarget | undefined;
      if (!t) continue;
      if (t.kind === "slot") {
        const placed = this.props?.placements.find((p) => p.slot === t.id);
        return placed ? { kind: "placement", id: placed.id } : t;
      }
      return t;
    }
    return null;
  }

  private onMove = (ev: PointerEvent) => {
    if (this.drag) {
      if (Math.hypot(ev.clientX - this.drag.startX, ev.clientY - this.drag.startY) > 6) this.drag.moved = true;
      if (this.drag.moved) {
        const placement = this.props?.placements.find((p) => p.id === this.drag!.id);
        const slot = placement ? this.slotAt(ev.clientX, ev.clientY, placement.part) : null;
        if (slot !== this.drag.slot) { this.drag.slot = slot; this.events.dragSlot(slot); }
      }
      return;
    }
    const t = this.pick(ev);
    if (JSON.stringify(t) !== JSON.stringify(this.hover)) {
      this.hover = t;
      this.renderer.domElement.style.cursor = t?.kind === "placement" ? "grab" : t ? "pointer" : "";
      this.events.hover(t);
      this.paintOverlay();
    }
  };

  private onDown = (ev: PointerEvent) => {
    if (ev.button !== 0) return;
    const t = this.pick(ev);
    if (t?.kind === "placement") {
      this.drag = { id: t.id, startX: ev.clientX, startY: ev.clientY, moved: false, slot: null };
      this.controls.enabled = false;
      this.renderer.domElement.setPointerCapture(ev.pointerId);
    }
    this.downAt = { x: ev.clientX, y: ev.clientY, t };
  };
  private downAt: { x: number; y: number; t: HwTarget | null } | null = null;

  private onUp = (ev: PointerEvent) => {
    const drag = this.drag;
    this.drag = null;
    this.controls.enabled = true;
    if (drag?.moved) {
      this.events.dragSlot(null);
      this.events.movePlacement(drag.id, drag.slot);
      return;
    }
    const down = this.downAt;
    this.downAt = null;
    // A click (not an orbit drag) selects.
    if (down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 6) this.events.select(this.pick(ev), { x: ev.clientX, y: ev.clientY });
  };

  private onLeave = () => {
    if (this.hover) { this.hover = null; this.events.hover(null); this.paintOverlay(); }
  };
}


export { webglAvailable } from "@/components/three/primitives";
