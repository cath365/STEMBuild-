// The virtual 3D printer, drawn with three.js. Real machines (printer.real) are drawn by
// printer-bodies.ts; every other profile is the learning printer below: a generic large-format "bed-slinger" (twin Z columns
// with lead screws, an X gantry carrying a direct-drive print head, a bed that moves in Y), like the
// reference picture. It is not a model of any commercial machine: dimensions follow the printer
// profile (build volume) and typical proportions for this class of machine.
//
// Everything that moves follows the controller (machine.ts): the head moves in X along the gantry,
// the bed in Y, the gantry in Z; pulleys and lead screws turn by exactly the angle that the axis travel
// needs (GT2 20-tooth pulleys: 40 mm per turn; T8 lead screws: 8 mm per turn); the extruder gear turns
// with the filament fed; fans spin at their PWM; the heater block glows with its temperature.
// The plastic on the bed is built from the G-code's own extrusion moves (one instance per move), so
// what appears is exactly what the toolpath lays down.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { disposeTree } from "@/components/three/primitives";
import type { GcodeCheck } from "@/lib/workshop/gcode";
import type { PrinterMachine } from "@/lib/workshop/machine";
import type { PrinterProfile } from "@/lib/workshop/slicer";
import { buildRealBody, REAL_COMPONENTS, type Motion } from "./printer-bodies";

export type Quality = "high" | "low";
export type ComponentId =
  | "frame" | "gantry" | "x-motor" | "y-motor" | "z-motors" | "belts" | "leadscrews" | "hotend" | "extruder"
  | "fans" | "bed" | "screen" | "endstops" | "electronics" | "spool";

export const COMPONENTS: { id: ComponentId; name: string; what: string }[] = [
  { id: "frame", name: "Frame", what: "Aluminium extrusions (40 × 40 mm with T-slots) bolted into a rigid frame. Any wobble in the frame shows up as ripples on the print, so it must be square and tight." },
  { id: "gantry", name: "X gantry", what: "The horizontal beam the print head runs along. It rides up and down the two columns on wheels; both ends must stay level or the first layer will be thicker on one side." },
  { id: "x-motor", name: "X motor", what: "A NEMA 17 stepper motor. It turns in exact small steps (200 per turn, divided into 16 microsteps), pulling the print head left and right with a belt." },
  { id: "y-motor", name: "Y motor", what: "Moves the bed forwards and backwards with a belt. On a bed-slinger the whole bed (and the print on it) moves, so tall prints wobble if Y moves too fast." },
  { id: "z-motors", name: "Z motors", what: "Two stepper motors, one under each column, turn lead screws that lift the gantry one layer at a time. Two motors keep the long gantry level." },
  { id: "belts", name: "Belts and pulleys", what: "GT2 toothed belts on 20-tooth pulleys: one turn of the motor moves the belt 40 mm. Belts must be tight: a slack belt makes circles come out oval." },
  { id: "leadscrews", name: "Lead screws", what: "T8 screws with 8 mm lead: one motor turn lifts the gantry 8 mm. A brass nut on the gantry rides the screw." },
  { id: "hotend", name: "Hot end and nozzle", what: "The heater block melts the plastic at about 200 °C and pushes it out of a 0.4 mm brass nozzle. The heat sink and its fan keep the plastic above solid until it reaches the melt zone; if that fails the filament jams (heat creep)." },
  { id: "extruder", name: "Extruder (direct drive)", what: "A motor with toothed drive gears grips the filament and pushes exactly the length the G-code asks for (the E values). Direct drive sits on the head, so it handles flexible filaments well." },
  { id: "fans", name: "Cooling fans", what: "The hot-end fan always runs while the hot end is warm. The part-cooling fan (M106) blows on the fresh plastic so overhangs and small details harden quickly." },
  { id: "bed", name: "Heated bed", what: "An aluminium plate with a heater under a textured sheet. Warm plastic sticks to it; four knobs on springs level it. Once cool, the part usually pops off." },
  { id: "screen", name: "Control screen", what: "The printer's own display: temperatures, position, progress. On a real machine you also level the bed, load filament and start prints from here." },
  { id: "endstops", name: "Endstops", what: "Small switches at the end of each axis. Homing (G28) drives each axis until its switch clicks, which is how the printer finds where zero is." },
  { id: "electronics", name: "Mainboard and drivers", what: "Under the base cover: the mainboard runs the firmware that reads G-code; the stepper drivers turn its step signals into motor currents; the power supply feeds the heaters." },
  { id: "spool", name: "Filament spool and path", what: "1.75 mm filament comes off the spool, through a guide tube, into the extruder. It must unwind freely: a snag stops extrusion just like running out." },
];

/** The clickable components of this printer, explained for it. */
export function componentsFor(printer: PrinterProfile) {
  if (!printer.real) return COMPONENTS;
  const motion = printer.kinematics ?? "bed-slinger";
  const own: Partial<Record<ComponentId, string>> = {
    frame: `The ${printer.real.model}'s frame and body. It must be rigid: any wobble shows up as ripples on the print.`,
    gantry: motion === "corexy"
      ? "Core-XY: two long belts and two motors move the head in X and Y together, near the top. The bed only moves down, one layer at a time, so tall parts stay steady and the head can move fast."
      : motion === "gantry"
        ? "A flying gantry: the bed stays still; the head moves along the beam (X), the beam moves along the sides (Y), and the whole gantry rises one layer at a time (Z). That is how a 1 m tall part can be printed."
        : "The arm the print head runs along (X). It rises one layer at a time (Z) while the bed slides forwards and backwards under the nozzle (Y).",
    bed: "A heated plate with a removable sheet. Warm plastic sticks to it; once it cools, the part usually pops off when you flex the sheet.",
    spool: printer.real.colours > 1 ? `1.75 mm filament comes off a spool and through a tube to the head. The ${printer.real.colourSystem ?? "colour unit"} holds several spools and swaps them automatically for multi-colour prints.` : undefined,
  };
  return COMPONENTS.filter((c) => REAL_COMPONENTS.includes(c.id)).map((c) => ({ ...c, what: own[c.id] ?? c.what }));
}

const MM_PER_TURN_BELT = 40, MM_PER_TURN_SCREW = 8;

type Parts = {
  motion: Motion; yCarriage: THREE.Group | null; inlet: THREE.Vector3; screenAt: THREE.Object3D; spoolAt: THREE.Object3D;
  head: THREE.Group; gantry: THREE.Group; bed: THREE.Group;
  xPulley: THREE.Object3D; yPulley: THREE.Object3D; zScrews: THREE.Object3D[]; extruderGear: THREE.Object3D;
  hotendFan: THREE.Object3D; partFan: THREE.Object3D; heater: THREE.MeshStandardMaterial; bedGlow: THREE.MeshStandardMaterial;
  xBelt: THREE.Texture; yBelt: THREE.Texture; screen: THREE.CanvasTexture; screenCanvas: HTMLCanvasElement;
  filament: THREE.Mesh; spoolInlet: THREE.Vector3;
  covers: Record<"shroud" | "base", THREE.Object3D>;
  endstops: Record<"x" | "y" | "z", THREE.MeshStandardMaterial>;
};

export class PrinterScene {
  readonly quality: Quality;
  readonly printer: PrinterProfile;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private orbit: OrbitControls;
  private root = new THREE.Group();     // Z up, millimetres
  private p!: Parts;
  private raf = 0;
  private ro: ResizeObserver;
  private dirty = true;
  private fly: { from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3]; t: number } | null = null;
  private follow = false;
  // Deposited plastic and toolpath preview.
  private deposit: THREE.InstancedMesh | null = null;
  private instanceOf: Int32Array = new Int32Array(0);   // move index → instance, or −1
  private beadsThrough: Int32Array = new Int32Array(0);  // move index → beads in moves 0..i
  private inspecting = false;
  private drawn = { upTo: -1, partial: -1, frac: 0, detached: false };
  private check: GcodeCheck | null = null;
  private lineW = 0.45;
  private layerZ: number[] = [];
  private paths: THREE.Group = new THREE.Group();
  private filamentColour = new THREE.Color("#ff7a1a");
  private lastFil = "";
  private key!: THREE.DirectionalLight;
  /** The machine's size (world coordinates), for framing real machines. */
  private extent = new THREE.Box3();
  onPick: (id: ComponentId | null) => void = () => undefined;

  constructor(private host: HTMLElement, printer: PrinterProfile, quality: Quality) {
    this.printer = printer;
    this.quality = quality;
    const hi = quality === "high";
    this.renderer = new THREE.WebGLRenderer({ antialias: hi, preserveDrawingBuffer: true, powerPreference: hi ? "high-performance" : "low-power" });
    this.renderer.setPixelRatio(hi ? Math.min(devicePixelRatio, 2) : 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = hi;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute("aria-label", "Virtual 3D printer: drag to orbit, scroll to zoom, click a part to learn what it does");
    this.renderer.domElement.setAttribute("data-testid", "printer-canvas");

    this.scene.background = new THREE.Color("#dfe6ee");
    if (hi) {
      const pm = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.55;
      pm.dispose();
    }
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#7d8794", hi ? 0.9 : 2.2));
    const key = new THREE.DirectionalLight("#ffffff", hi ? 2.2 : 1.6);
    key.position.set(-500, 900, 700);
    if (hi) { key.castShadow = true; key.shadow.mapSize.set(2048, 2048); Object.assign(key.shadow.camera, { left: -700, right: 700, top: 700, bottom: -700, near: 10, far: 3000 }); key.shadow.bias = -0.0004; }
    this.scene.add(key); this.key = key;
    const fill = new THREE.DirectionalLight("#cfe0ff", 0.6); fill.position.set(600, 300, -400); this.scene.add(fill);

    this.root.rotation.x = -Math.PI / 2;
    this.scene.add(this.root);
    this.camera = new THREE.PerspectiveCamera(35, 1, 5, 20000);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true; this.orbit.dampingFactor = 0.08;
    this.orbit.minDistance = 30; this.orbit.maxDistance = 4000;
    this.orbit.addEventListener("change", () => { this.dirty = true; });
    this.build();
    if (this.printer.real) this.frameRealMachine();
    this.view("front");
    this.renderer.domElement.addEventListener("pointerdown", this.pick);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    const loop = () => { this.raf = requestAnimationFrame(loop); this.frame(); };
    this.raf = requestAnimationFrame(loop);
  }

  // ───────────────────────────── building the machine ─────────────────────────────

  private mat(kind: "alu" | "black" | "steel" | "brass" | "plastic" | "rubber" | "pcb" | "white", colour?: string) {
    const lo = this.quality === "low";
    const m: Record<string, THREE.MeshStandardMaterialParameters> = {
      alu: { color: "#c3c8cf", metalness: lo ? 0.3 : 0.85, roughness: 0.32 },
      black: { color: "#1c1f24", metalness: lo ? 0.2 : 0.55, roughness: 0.42 },
      steel: { color: "#aeb4bc", metalness: lo ? 0.4 : 0.95, roughness: 0.22 },
      brass: { color: "#c9a14a", metalness: lo ? 0.4 : 0.95, roughness: 0.28 },
      plastic: { color: colour ?? "#26292e", metalness: 0, roughness: 0.55 },
      rubber: { color: "#121315", metalness: 0, roughness: 0.9 },
      pcb: { color: colour ?? "#1f6f4a", metalness: 0.1, roughness: 0.6 },
      white: { color: "#f2f2f0", metalness: 0, roughness: 0.4, transparent: true, opacity: 0.85 },
    };
    return new THREE.MeshStandardMaterial(m[kind]);
  }
  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, at: [number, number, number] = [0, 0, 0], component?: ComponentId) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...at);
    m.castShadow = m.receiveShadow = this.quality === "high";
    if (component) m.userData.component = component;
    return m;
  }
  /** 40 × 40 (or 20 × 40) T-slot extrusion of length `len` along `axis`, centred at `at`. */
  private extrusion(len: number, axis: "x" | "y" | "z", at: [number, number, number], size: [number, number] = [40, 40]) {
    const [w, h] = size;
    let geo: THREE.BufferGeometry;
    if (this.quality === "high") {
      const s = new THREE.Shape();
      // Outline with a 6 mm slot opening every 20 mm on each face.
      const pts: [number, number][] = [];
      const side = (x0: number, y0: number, dx: number, dy: number, n: number, nx: number, ny: number) => {
        const L = 20 * n;
        for (let i = 0; i < n; i++) {
          const a = i * 20 + 7, b = i * 20 + 13;
          pts.push([x0 + dx * a, y0 + dy * a], [x0 + dx * a - nx * 1.8, y0 + dy * a - ny * 1.8], [x0 + dx * b - nx * 1.8, y0 + dy * b - ny * 1.8], [x0 + dx * b, y0 + dy * b]);
        }
        pts.push([x0 + dx * L, y0 + dy * L]);
      };
      pts.push([-w / 2, -h / 2]);
      side(-w / 2, -h / 2, 1, 0, w / 20, 0, -1);
      side(w / 2, -h / 2, 0, 1, h / 20, 1, 0);
      side(w / 2, h / 2, -1, 0, w / 20, 0, 1);
      side(-w / 2, h / 2, 0, -1, h / 20, -1, 0);
      s.moveTo(...pts[0]); for (const p of pts.slice(1)) s.lineTo(...p);
      s.holes.push(new THREE.Path().absarc(0, 0, 2.6, 0, Math.PI * 2, false));
      geo = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false, curveSegments: 6 });
      geo.translate(0, 0, -len / 2);
    } else geo = new THREE.BoxGeometry(w, h, len);
    const m = this.mesh(geo, this.mat("black"), at, "frame");
    if (axis === "x") m.rotation.y = Math.PI / 2;
    else if (axis === "y") m.rotation.x = Math.PI / 2;
    return m;
  }
  /** NEMA 17 stepper with its shaft along `axis` (+), body behind. Returns the group and the shaft (to spin). */
  private stepper(component: ComponentId, length = 40, pulley = true) {
    const g = new THREE.Group(); g.userData.component = component;
    const sh = new THREE.Shape(); const c = 4, w = 42.3 / 2;
    sh.moveTo(-w + c, -w); sh.lineTo(w - c, -w); sh.lineTo(w, -w + c); sh.lineTo(w, w - c); sh.lineTo(w - c, w); sh.lineTo(-w + c, w); sh.lineTo(-w, w - c); sh.lineTo(-w, -w + c); sh.closePath();
    const body = new THREE.ExtrudeGeometry(sh, { depth: length - 14, bevelEnabled: false });
    g.add(this.mesh(body, this.mat("black"), [0, 0, -length + 7], component));
    const cap = new THREE.ExtrudeGeometry(sh, { depth: 7, bevelEnabled: this.quality === "high", bevelSize: 0.6, bevelThickness: 0.6, bevelSegments: 1 });
    g.add(this.mesh(cap, this.mat("steel"), [0, 0, -7], component));
    g.add(this.mesh(cap, this.mat("steel"), [0, 0, -length], component));
    const spin = new THREE.Group(); g.add(spin);
    const shaft = new THREE.CylinderGeometry(2.5, 2.5, 22, 16); shaft.rotateX(Math.PI / 2); shaft.translate(0, 0, 11);
    spin.add(this.mesh(shaft, this.mat("steel"), [0, 0, 0], component));
    if (pulley) {
      const p = new THREE.CylinderGeometry(6.4, 6.4, 7, 20); p.rotateX(Math.PI / 2);
      spin.add(this.mesh(p, this.mat("alu"), [0, 0, 12], "belts"));
      const fl = new THREE.CylinderGeometry(8, 8, 1, 20); fl.rotateX(Math.PI / 2);
      spin.add(this.mesh(fl, this.mat("alu"), [0, 0, 16], "belts"), this.mesh(fl.clone(), this.mat("alu"), [0, 0, 8], "belts"));
      // A grub screw makes the rotation visible.
      spin.add(this.mesh(new THREE.BoxGeometry(2, 3, 3), this.mat("black"), [0, 6.6, 12]));
    }
    return { g, spin };
  }
  private fan(size = 40, component: ComponentId = "fans") {
    const g = new THREE.Group(); g.userData.component = component;
    const sh = new THREE.Shape(); sh.moveTo(-size / 2, -size / 2); sh.lineTo(size / 2, -size / 2); sh.lineTo(size / 2, size / 2); sh.lineTo(-size / 2, size / 2); sh.closePath();
    sh.holes.push(new THREE.Path().absarc(0, 0, size * 0.46, 0, Math.PI * 2, true));
    const frame = new THREE.ExtrudeGeometry(sh, { depth: 10, bevelEnabled: false, curveSegments: 24 });
    g.add(this.mesh(frame, this.mat("plastic", "#15171a"), [0, 0, 0], component));
    const rotor = new THREE.Group(); rotor.position.z = 5; g.add(rotor);
    const hub = new THREE.CylinderGeometry(size * 0.16, size * 0.16, 7, 20); hub.rotateX(Math.PI / 2);
    rotor.add(this.mesh(hub, this.mat("plastic", "#22252a"), [0, 0, 0], component));
    for (let i = 0; i < 7; i++) {
      const b = this.mesh(new THREE.BoxGeometry(size * 0.3, size * 0.12, 0.8), this.mat("plastic", "#2b2f35"), [0, 0, 0], component);
      b.position.set(Math.cos((i / 7) * Math.PI * 2) * size * 0.3, Math.sin((i / 7) * Math.PI * 2) * size * 0.3, 0);
      b.rotation.set(0.5, 0, (i / 7) * Math.PI * 2);
      rotor.add(b);
    }
    return { g, rotor };
  }
  private endstop(component: ComponentId = "endstops") {
    const g = new THREE.Group(); g.userData.component = component;
    g.add(this.mesh(new THREE.BoxGeometry(20, 6, 10), this.mat("pcb", "#b31b1b"), [0, 0, 0], component));
    const sw = this.mat("plastic", "#111"); g.add(this.mesh(new THREE.BoxGeometry(12, 6, 6), sw, [0, 3.5, 0], component));
    const led = new THREE.MeshStandardMaterial({ color: "#330000", emissive: "#000000" });
    g.add(this.mesh(new THREE.BoxGeometry(2, 2, 2), led, [7, 3.5, 3], component));
    return { g, led };
  }
  private beltTexture() {
    const c = document.createElement("canvas"); c.width = 64; c.height = 8;
    const x = c.getContext("2d")!; x.fillStyle = "#151515"; x.fillRect(0, 0, 64, 8);
    x.fillStyle = "#2a2a2a"; for (let i = 0; i < 32; i++) x.fillRect(i * 2, 0, 1, 8);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  private build() {
    if (this.printer.real) return this.buildReal();
    const BX = this.printer.bed[0], BY = this.printer.bed[1], H = this.printer.height;
    const hi = this.quality === "high";
    const R = this.root;
    const colX = [-95, BX + 95], colY = 50, baseTop = -68, top = H + 130;

    // Floor that catches shadows.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), hi ? new THREE.ShadowMaterial({ opacity: 0.18 }) : new THREE.MeshBasicMaterial({ color: "#d3dae2" }));
    floor.position.z = baseTop - 42; floor.receiveShadow = hi; R.add(floor);

    // Base: a wide, deep plinth with rubber feet and a removable bottom cover over the electronics.
    const baseW = BX + 270, baseD = Math.max(560, BY * 1.85);
    const base = this.mesh(hi ? new RoundedBoxGeometry(baseW, baseD, 30, 3, 6) : new THREE.BoxGeometry(baseW, baseD, 30), this.mat("plastic", "#1b1d21"), [BX / 2, 0, baseTop - 15], "frame");
    base.userData.cover = true;
    R.add(base);
    for (const [fx, fy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) R.add(this.mesh(new THREE.CylinderGeometry(14, 16, 10, 20).rotateX(Math.PI / 2), this.mat("rubber"), [BX / 2 + fx * (baseW / 2 - 40), fy * (baseD / 2 - 40), baseTop - 35]));
    // Electronics bay (visible when the base cover is hidden).
    const bay = new THREE.Group(); bay.userData.component = "electronics";
    bay.add(this.mesh(new THREE.BoxGeometry(110, 85, 2), this.mat("pcb", "#13385f"), [BX / 2 + 120, 120, baseTop - 26], "electronics"));
    for (let i = 0; i < 4; i++) {
      bay.add(this.mesh(new THREE.BoxGeometry(15, 20, 2), this.mat("pcb", "#5b2d8c"), [BX / 2 + 80 + i * 22, 140, baseTop - 23.5], "electronics"));
      bay.add(this.mesh(new THREE.BoxGeometry(9, 9, 5), this.mat("alu"), [BX / 2 + 80 + i * 22, 140, baseTop - 20], "electronics"));
    }
    bay.add(this.mesh(new THREE.CylinderGeometry(5, 5, 12, 16).rotateX(Math.PI / 2), this.mat("plastic", "#20242a"), [BX / 2 + 160, 100, baseTop - 19], "electronics"));
    bay.add(this.mesh(new THREE.BoxGeometry(160, 100, 24), this.mat("steel"), [BX / 2 - 110, 110, baseTop - 15], "electronics"));   // power supply
    R.add(bay);

    // Y axis: two 20 × 40 rails, motor at the back, idler at the front, belt between.
    for (const rx of [BX / 2 - 70, BX / 2 + 70]) R.add(this.extrusion(baseD - 40, "y", [rx, 0, baseTop + 20], [20, 40]));
    const yMotor = this.stepper("y-motor");
    yMotor.g.rotation.y = -Math.PI / 2; yMotor.g.position.set(BX / 2 + 10, baseD / 2 - 45, baseTop + 28);
    R.add(yMotor.g);
    const yIdler = this.mesh(new THREE.CylinderGeometry(6.4, 6.4, 7, 20).rotateZ(Math.PI / 2), this.mat("alu"), [BX / 2 - 2, -baseD / 2 + 45, baseTop + 28], "belts");
    R.add(yIdler);
    const yBeltTex = this.beltTexture(); yBeltTex.repeat.set((baseD - 90) / 2, 1);
    for (const dz of [6.4, -6.4]) { const b = this.mesh(new THREE.BoxGeometry(6, baseD - 90, 1.4), new THREE.MeshStandardMaterial({ map: yBeltTex, roughness: 0.8 }), [BX / 2 - 2, 0, baseTop + 28 + dz], "belts"); R.add(b); }
    const yStop = this.endstop(); yStop.g.position.set(BX / 2 + 70, baseD / 2 - 70, baseTop + 45); R.add(yStop.g);

    // Bed (moves in Y): carriage plate, levelling knobs on springs, aluminium bed, textured sheet.
    const bed = new THREE.Group(); bed.userData.component = "bed"; R.add(bed);
    bed.add(this.mesh(new THREE.BoxGeometry(220, 220, 5), this.mat("alu"), [BX / 2, BY / 2, -19], "bed"));
    for (const [kx, ky] of [[0, 0], [BX, 0], [BX, BY], [0, BY]]) {
      const x = kx === 0 ? 10 : BX - 10, y = ky === 0 ? 10 : BY - 10;
      bed.add(this.mesh(new THREE.CylinderGeometry(9, 9, 6, 20).rotateX(Math.PI / 2), this.mat("plastic", "#e6b800"), [x, y, -25], "bed"));
      if (hi) {
        const helix = new THREE.CatmullRomCurve3(Array.from({ length: 40 }, (_, i) => new THREE.Vector3(x + 5 * Math.cos(i * 0.9), y + 5 * Math.sin(i * 0.9), -16 + i * 0.28)));
        bed.add(this.mesh(new THREE.TubeGeometry(helix, 80, 0.7, 6), this.mat("steel"), [0, 0, 0], "bed"));
      }
    }
    const bedGlow = this.mat("alu"); bedGlow.emissive = new THREE.Color("#000000");
    bed.add(this.mesh(new THREE.BoxGeometry(BX + 10, BY + 10, 4), bedGlow, [BX / 2, BY / 2, -2.5], "bed"));
    const sheet = document.createElement("canvas"); sheet.width = sheet.height = 256;
    const sx = sheet.getContext("2d")!; sx.fillStyle = "#16181c"; sx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) { const v = 22 + Math.random() * 26; sx.fillStyle = `rgb(${v},${v},${v + 4})`; sx.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5); }
    const sheetTex = new THREE.CanvasTexture(sheet); sheetTex.wrapS = sheetTex.wrapT = THREE.RepeatWrapping; sheetTex.repeat.set(BX / 60, BY / 60); sheetTex.colorSpace = THREE.SRGBColorSpace;
    bed.add(this.mesh(new THREE.BoxGeometry(BX + 10, BY + 10, 0.5), new THREE.MeshStandardMaterial({ map: sheetTex, roughness: 0.7, metalness: 0.2 }), [BX / 2, BY / 2, -0.25], "bed"));
    bed.add(this.paths);

    // Columns and top beam.
    for (const cx of colX) R.add(this.extrusion(top - baseTop, "z", [cx, colY, (top + baseTop) / 2]));
    R.add(this.extrusion(colX[1] - colX[0] + 40, "x", [BX / 2, colY, top + 20]));
    for (const cx of colX) R.add(this.mesh(new THREE.BoxGeometry(60, 70, 6), this.mat("black"), [cx, colY, baseTop + 3], "frame"));   // corner brackets

    // Z: motors on the base in front of each column, lead screws up to bearing blocks under the top beam.
    const zScrews: THREE.Object3D[] = [];
    for (const cx of colX) {
      const m = this.stepper("z-motors", 40, false);
      m.g.position.set(cx, colY - 42, baseTop + 40); R.add(m.g);
      const screw = new THREE.Group(); screw.userData.component = "leadscrews"; screw.position.set(cx, colY - 42, baseTop + 62);
      const len = top - baseTop - 70;
      const rod = new THREE.CylinderGeometry(4, 4, len, hi ? 16 : 8).rotateX(Math.PI / 2).translate(0, 0, len / 2);
      screw.add(this.mesh(rod, this.mat("steel"), [0, 0, 0], "leadscrews"));
      screw.add(this.mesh(new THREE.BoxGeometry(1.2, 8.4, len), this.mat("black"), [0, 0, len / 2], "leadscrews"));   // a stripe so rotation is visible
      zScrews.push(screw); R.add(screw);
      R.add(this.mesh(new THREE.CylinderGeometry(10, 10, 12, 16).rotateX(Math.PI / 2), this.mat("alu"), [cx, colY - 42, baseTop + 52], "leadscrews"));   // coupler
      R.add(this.mesh(new THREE.BoxGeometry(34, 34, 14), this.mat("black"), [cx, colY - 42, top - 14], "frame"));   // top bearing block
    }

    // X gantry (moves in Z): beam, carriage plates on the columns, lead-screw nuts, X motor, idler, belt.
    const gantry = new THREE.Group(); gantry.userData.component = "gantry"; R.add(gantry);
    const beamZ = 62;
    gantry.add(this.extrusion(colX[1] - colX[0] - 40, "x", [BX / 2, colY, beamZ]));
    for (const cx of colX) {
      gantry.add(this.mesh(new THREE.BoxGeometry(70, 6, 90), this.mat("black"), [cx, colY - 23, beamZ], "gantry"));
      for (const wz of [-30, 30]) for (const wx of [-24, 24]) gantry.add(this.mesh(new THREE.CylinderGeometry(12, 12, 10, 20).rotateX(Math.PI / 2).rotateZ(0), this.mat("rubber"), [cx + wx, colY - 18, beamZ + wz], "gantry"));
      gantry.add(this.mesh(new THREE.CylinderGeometry(11, 11, 14, 16).rotateX(Math.PI / 2), this.mat("brass"), [cx, colY - 42, beamZ - 20], "leadscrews"));
    }
    const xMotor = this.stepper("x-motor");
    xMotor.g.rotation.x = Math.PI / 2; xMotor.g.position.set(-55, colY - 20, beamZ);
    gantry.add(xMotor.g);
    gantry.add(this.mesh(new THREE.CylinderGeometry(6.4, 6.4, 7, 20), this.mat("alu"), [BX + 55, colY - 32, beamZ], "belts"));
    const xBeltTex = this.beltTexture(); xBeltTex.repeat.set((BX + 110) / 2, 1);
    for (const dz of [6.4, -6.4]) gantry.add(this.mesh(new THREE.BoxGeometry(BX + 110, 1.4, 6), new THREE.MeshStandardMaterial({ map: xBeltTex, roughness: 0.8 }), [BX / 2, colY - 32, beamZ + dz], "belts"));
    const xStop = this.endstop(); xStop.g.position.set(-40, colY - 25, beamZ + 28); gantry.add(xStop.g);
    const zStop = this.endstop(); zStop.g.position.set(colX[0] + 28, colY - 25, baseTop + 92); R.add(zStop.g);

    // Print head (moves in X on the gantry). Origin: the nozzle tip.
    const head = new THREE.Group(); head.userData.component = "hotend"; gantry.add(head);
    head.add(this.mesh(new THREE.BoxGeometry(66, 6, 74), this.mat("black"), [0, colY - 30, beamZ - 5], "gantry"));   // carriage plate
    for (const [wx, wz] of [[-22, beamZ + 26], [22, beamZ + 26], [0, beamZ - 26]]) head.add(this.mesh(new THREE.CylinderGeometry(12, 12, 10, 20).rotateX(Math.PI / 2), this.mat("rubber"), [wx, colY - 24, wz], "gantry"));
    const nozzleGeo = new THREE.ConeGeometry(3.2, 5, hi ? 20 : 8).rotateX(-Math.PI / 2).translate(0, 0, 2.5);
    head.add(this.mesh(nozzleGeo, this.mat("brass"), [0, 0, 0], "hotend"));
    head.add(this.mesh(new THREE.CylinderGeometry(4.6, 4.6, 3, 6).rotateX(Math.PI / 2), this.mat("brass"), [0, 0, 6.5], "hotend"));
    const heater = this.mat("alu"); heater.emissive = new THREE.Color("#000000");
    head.add(this.mesh(new THREE.BoxGeometry(20, 16, 11.5), heater, [3, 0, 13.75], "hotend"));
    head.add(this.mesh(new THREE.CylinderGeometry(3, 3, 22, 12).rotateZ(Math.PI / 2), this.mat("steel"), [6, -3, 13.75], "hotend"));
    head.add(this.mesh(new THREE.CylinderGeometry(3.4, 3.4, 6, 12).rotateX(Math.PI / 2), this.mat("steel"), [0, 0, 22.5], "hotend"));   // heat break
    const sink = new THREE.Group(); sink.userData.component = "hotend"; head.add(sink);
    sink.add(this.mesh(new THREE.CylinderGeometry(5, 5, 26, 12).rotateX(Math.PI / 2), this.mat("alu"), [0, 0, 38.5], "hotend"));
    for (let i = 0; i < (hi ? 9 : 4); i++) sink.add(this.mesh(new THREE.CylinderGeometry(11, 11, 1.2, hi ? 28 : 10).rotateX(Math.PI / 2), this.mat("alu"), [0, 0, 27 + i * (hi ? 2.8 : 6)], "hotend"));
    const hotendFan = this.fan(40); hotendFan.g.rotation.x = Math.PI / 2; hotendFan.g.position.set(0, -25, 34); head.add(hotendFan.g);
    // Part-cooling blower and duct.
    head.add(this.mesh(new THREE.BoxGeometry(16, 40, 40), this.mat("plastic", "#15171a"), [-30, 0, 32], "fans"));
    const partFan = new THREE.Group(); partFan.position.set(-38.5, 0, 32);
    const pfh = new THREE.CylinderGeometry(14, 14, 1.5, 20).rotateZ(Math.PI / 2);
    partFan.add(this.mesh(pfh, this.mat("plastic", "#2b2f35"), [0, 0, 0], "fans"));
    for (let i = 0; i < 9; i++) { const b = this.mesh(new THREE.BoxGeometry(1.2, 2, 12), this.mat("plastic", "#3a3f46"), [0, 0, 0], "fans"); b.position.set(-1, Math.cos(i * 0.7) * 8, Math.sin(i * 0.7) * 8); b.rotation.x = i * 0.7; partFan.add(b); }
    head.add(partFan);
    head.add(this.mesh(new THREE.BoxGeometry(24, 12, 6), this.mat("plastic", "#15171a"), [-14, 0, 9], "fans"));   // duct
    // Direct-drive extruder on top: motor (shaft along Y) and the drive gear.
    const ext = this.stepper("extruder", 26, false);
    ext.g.rotation.x = -Math.PI / 2; ext.g.position.set(0, -8, 84); head.add(ext.g);
    head.add(this.mesh(new THREE.BoxGeometry(44, 14, 44), this.mat("plastic", "#2a2d33"), [0, 5, 84], "extruder"));
    const gear = new THREE.Group(); gear.position.set(-28, 5, 84); gear.userData.component = "extruder";
    gear.add(this.mesh(new THREE.CylinderGeometry(5.5, 5.5, 5, 18), this.mat("brass"), [0, 0, 0], "extruder"));
    for (let i = 0; i < 12; i++) { const t = this.mesh(new THREE.BoxGeometry(1.2, 5, 1.4), this.mat("brass"), [0, 0, 0], "extruder"); t.position.set(Math.cos(i * Math.PI / 6) * 5.8, 0, Math.sin(i * Math.PI / 6) * 5.8); t.rotation.y = -i * Math.PI / 6; gear.add(t); }
    head.add(gear);
    // Shroud cover (can be hidden to see the hot end).
    const shroud = this.mesh(hi ? new RoundedBoxGeometry(58, 44, 52, 3, 6) : new THREE.BoxGeometry(58, 44, 52), new THREE.MeshPhysicalMaterial({ color: "#1d2025", roughness: 0.35, metalness: 0.1, clearcoat: hi ? 0.6 : 0, transparent: true, opacity: 0.97 }), [0, -2, 33], "hotend");
    shroud.userData.cover = true; head.add(shroud);

    // Control screen at the front of the base, tilted up.
    const sc = document.createElement("canvas"); sc.width = 480; sc.height = 320;
    const screenTex = new THREE.CanvasTexture(sc); screenTex.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Group(); scr.userData.component = "screen";
    scr.position.set(BX / 2, -baseD / 2 - 4, baseTop - 12); scr.rotation.x = -0.35;
    scr.add(this.mesh(new THREE.BoxGeometry(118, 16, 84), this.mat("plastic", "#111316"), [0, 0, 0], "screen"));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(100, 66), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
    face.rotation.x = Math.PI / 2; face.position.set(0, -8.1, 0); face.userData.component = "screen";
    scr.add(face); R.add(scr);

    // Spool on a holder on the top beam; the filament runs to the extruder inlet.
    const spool = new THREE.Group(); spool.userData.component = "spool";
    spool.position.set(BX - 20, colY, top + 160);
    spool.add(this.mesh(new THREE.BoxGeometry(14, 30, 120), this.mat("black"), [0, 0, -80], "spool"));
    const flange = new THREE.CylinderGeometry(100, 100, 4, hi ? 48 : 16);
    const reel = new THREE.Group(); reel.userData.component = "spool";
    reel.add(this.mesh(flange, this.mat("plastic", "#2b2f35"), [0, -34, 0], "spool"), this.mesh(flange.clone(), this.mat("plastic", "#2b2f35"), [0, 34, 0], "spool"));
    const wound = this.mesh(new THREE.CylinderGeometry(86, 86, 64, hi ? 48 : 16), new THREE.MeshStandardMaterial({ color: this.filamentColour, roughness: 0.45 }), [0, 0, 0], "spool");
    wound.userData.filament = true; reel.add(wound);
    reel.add(this.mesh(new THREE.CylinderGeometry(28, 28, 72, 24), this.mat("plastic", "#e0e0e0"), [0, 0, 0], "spool"));
    spool.add(reel); R.add(spool);
    const filament = new THREE.Mesh(new THREE.BufferGeometry(), this.mat("white")); filament.userData.component = "spool"; R.add(filament);

    this.p = {
      motion: "bed-slinger", yCarriage: null, inlet: new THREE.Vector3(0, 5, 106), screenAt: scr, spoolAt: spool,
      head, gantry, bed,
      xPulley: xMotor.spin, yPulley: yMotor.spin, zScrews, extruderGear: gear,
      hotendFan: hotendFan.rotor, partFan, heater, bedGlow,
      xBelt: xBeltTex, yBelt: yBeltTex, screen: screenTex, screenCanvas: sc,
      filament, spoolInlet: new THREE.Vector3(BX - 20, colY - 40, top + 80),
      covers: { shroud, base },
      endstops: { x: xStop.led, y: yStop.led, z: zStop.led },
    };
  }

  private buildReal() {
    const hi = this.quality === "high";
    const kit = { mesh: this.mesh.bind(this), fan: this.fan.bind(this), hi };
    const b = buildRealBody(this.printer, this.root, kit, this.paths, this.filamentColour);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), hi ? new THREE.ShadowMaterial({ opacity: 0.18 }) : new THREE.MeshBasicMaterial({ color: "#d3dae2" }));
    floor.position.z = b.floorZ; floor.receiveShadow = hi; this.root.add(floor);
    const filament = new THREE.Mesh(new THREE.BufferGeometry(), this.mat("white")); filament.userData.component = "spool"; this.root.add(filament);
    const none = () => new THREE.Object3D();
    const off = () => new THREE.MeshStandardMaterial();
    this.p = {
      motion: b.motion, yCarriage: b.yCarriage, inlet: b.inlet, screenAt: b.screenAt, spoolAt: b.spoolAt,
      head: b.head, gantry: b.gantry, bed: b.bed,
      // Motors, belts and screws are inside the real machines' covers: not drawn.
      xPulley: none(), yPulley: none(), zScrews: [], extruderGear: b.extruderGear,
      hotendFan: b.hotendFan, partFan: b.partFan, heater: b.heater, bedGlow: b.bedGlow,
      xBelt: new THREE.Texture(), yBelt: new THREE.Texture(), screen: b.screen, screenCanvas: b.screenCanvas,
      filament, spoolInlet: b.spoolInlet,
      covers: { shroud: b.shroud, base: b.base },
      endstops: { x: off(), y: off(), z: off() },
    };
  }
  /** Size the lights, shadows and camera limits to the machine (from an A1 mini to a 1 m tall Giga). */
  private frameRealMachine() {
    this.root.updateMatrixWorld(true);
    this.extent.makeEmpty();
    for (const o of this.root.children) if (!(o instanceof THREE.Mesh && o.geometry instanceof THREE.PlaneGeometry)) this.extent.expandByObject(o);
    const c = this.extent.getCenter(new THREE.Vector3()), r = this.extent.getSize(new THREE.Vector3()).length() / 2;
    this.key.position.copy(c).add(new THREE.Vector3(-0.55, 1, 0.75).multiplyScalar(r * 2.2));
    this.key.target.position.copy(c); this.scene.add(this.key.target);
    Object.assign(this.key.shadow.camera, { left: -r * 1.3, right: r * 1.3, top: r * 1.3, bottom: -r * 1.3, near: 10, far: r * 8 });
    this.key.shadow.camera.updateProjectionMatrix();
    this.orbit.maxDistance = Math.max(4000, r * 6);
  }

  // ───────────────────────────── following the machine ─────────────────────────────

  /** Put every moving part where the controller says it is. Call once per frame while animating. */
  sync(m: PrinterMachine, label: string) {
    const { x, y, z } = m.pos;
    const p = this.p;
    p.head.position.x = x;
    if (p.motion === "bed-slinger") { p.gantry.position.z = z; p.bed.position.y = -y; }
    else {
      // The bed stays centred under the frame; the carriage moves the head in Y.
      p.yCarriage!.position.y = y - this.printer.bed[1] / 2;
      if (p.motion === "corexy") p.bed.position.z = -z; else p.gantry.position.z = z;
    }
    p.xPulley.rotation.z = (x / MM_PER_TURN_BELT) * Math.PI * 2;
    p.yPulley.rotation.z = (y / MM_PER_TURN_BELT) * Math.PI * 2;
    for (const s of p.zScrews) s.rotation.z = (z / MM_PER_TURN_SCREW) * Math.PI * 2;
    p.xBelt.offset.x = x / 2; p.yBelt.offset.x = y / 2;
    // Extruder gear: filament fed so far (11 mm drive gear: 34.6 mm per turn).
    const fed = this.filamentFed(m);
    p.extruderGear.rotation.y = (fed / (Math.PI * 11)) * Math.PI * 2;
    // Heater glow: invisible below 120 °C, dull red at 200 °C, brighter above.
    const glow = Math.max(0, Math.min(1, (m.temps.nozzle - 120) / 140));
    p.heater.emissive.setRGB(0.55 * glow, 0.08 * glow, 0);
    const bedWarm = Math.max(0, Math.min(1, (m.temps.bed - 35) / 80));
    p.bedGlow.emissive.setRGB(0.05 * bedWarm, 0.012 * bedWarm, 0);
    for (const a of ["x", "y", "z"] as const) p.endstops[a].emissive.set(m.homed[a] && m.pos[a] < 0.01 ? "#ff2020" : "#000000");
    this.updateFilament();
    this.updateDeposit(m);
    this.drawScreen(m, label);
    this.dirty = true;
  }
  private fanSpeed = { hotend: 0, part: 0 };
  private fedCache = { at: -2, mm: 0 };
  private filamentFed(m: PrinterMachine) {
    if (!this.check) return 0;
    const i = m.moveIndex;
    if (this.fedCache.at !== i) { let s = 0; for (let k = 0; k <= i && k < this.check.moves.length; k++) s += this.check.moves[k].e; this.fedCache = { at: i, mm: s }; }
    const cur = this.check.moves[i + 1];
    return this.fedCache.mm + (cur ? cur.e * m.moveFrac : 0);
  }
  /** Fan rotor speeds (turns per second) for the frame loop. */
  setFans(hotend: number, part: number) { this.fanSpeed = { hotend, part }; }

  private updateFilament() {
    this.root.updateMatrixWorld(true);
    const head = this.root.worldToLocal(this.p.head.getWorldPosition(new THREE.Vector3())).add(this.p.inlet);
    const key = `${head.x.toFixed(1)},${head.y.toFixed(1)},${head.z.toFixed(1)}`;
    if (key === this.lastFil) return;
    this.lastFil = key;
    const a = this.p.spoolInlet, mid = new THREE.Vector3((a.x + head.x) / 2, (a.y + head.y) / 2 - 30, Math.max(a.z, head.z) + 40);
    const curve = new THREE.CatmullRomCurve3([a, mid, head]);
    this.p.filament.geometry.dispose();
    this.p.filament.geometry = new THREE.TubeGeometry(curve, 30, 2, 8);
  }

  setFilamentColour(c: string) {
    this.filamentColour.set(c);
    this.root.traverse((o) => { if ((o as THREE.Mesh).userData.filament) ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).color.set(c); });
    this.dirty = true;
  }

  // ───────────────────────────── plastic and toolpaths ─────────────────────────────

  /** Prepare to print this G-code: one instance per extrusion move, all hidden until printed. */
  load(check: GcodeCheck, lineWidth: number) {
    this.check = check; this.lineW = lineWidth; this.fedCache = { at: -2, mm: 0 };
    if (this.deposit) { this.p.bed.remove(this.deposit); this.deposit.geometry.dispose(); (this.deposit.material as THREE.Material).dispose(); this.deposit = null; }
    const extrusions = check.moves.reduce((n, m) => n + (m.extrude ? 1 : 0), 0);
    this.instanceOf = new Int32Array(check.moves.length).fill(-1);
    this.beadsThrough = new Int32Array(check.moves.length);
    let k = 0;
    check.moves.forEach((m, i) => { if (m.extrude) this.instanceOf[i] = k++; this.beadsThrough[i] = k; });
    this.inspecting = false;
    // Layer heights from the distinct extrusion heights.
    this.layerZ = [...new Set(check.moves.filter((m) => m.extrude).map((m) => m.z))].sort((a, b) => a - b);
    const seg = this.quality === "high" ? 6 : 4;
    const geo = new THREE.CylinderGeometry(0.5, 0.5, 1, seg, 1, false).rotateZ(Math.PI / 2);   // unit bead along X
    // Every bead keeps the colour of the filament that was in the nozzle when it was laid.
    const mat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.5, metalness: 0 });
    this.deposit = new THREE.InstancedMesh(geo, mat, Math.max(1, extrusions));
    const bead = new THREE.Color();
    check.moves.forEach((m, i) => { const k2 = this.instanceOf[i]; if (k2 >= 0) this.deposit!.setColorAt(k2, bead.set(m.colour ?? "#ff7a1a")); });
    if (this.deposit.instanceColor) this.deposit.instanceColor.needsUpdate = true;
    this.deposit.count = 0;
    this.deposit.castShadow = this.deposit.receiveShadow = this.quality === "high";
    this.deposit.userData.component = "bed";
    this.deposit.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.p.bed.add(this.deposit);
    this.drawn = { upTo: -1, partial: -1, frac: 0, detached: false };
    this.showPaths(null);
    this.dirty = true;
  }
  private tmp = new THREE.Object3D();
  private beadMatrix(i: number, frac: number, flow: number, shift?: { x: number; y: number }) {
    const c = this.check!, m = c.moves[i], prev = i > 0 ? c.moves[i - 1] : m;
    const dx = (m.x - prev.x) * frac, dy = (m.y - prev.y) * frac;
    const len = Math.hypot(dx, dy);
    const li = this.layerZ.indexOf(m.z);
    const h = li > 0 ? m.z - this.layerZ[li - 1] : m.z;
    const k = Math.sqrt(Math.max(0, flow));
    const t = this.tmp;
    t.position.set(prev.x + dx / 2 + (shift?.x ?? 0), prev.y + dy / 2 + (shift?.y ?? 0), m.z - h / 2);
    t.rotation.set(0, 0, Math.atan2(dy, dx));
    t.scale.set(k > 0 && len > 0 ? len + this.lineW * 0.5 : 0.0001, this.lineW * k || 0.0001, h * k || 0.0001);
    t.updateMatrix();
    return t.matrix;
  }
  /** Lay down the plastic of every extrusion move the machine has executed (and part of the current one). */
  private updateDeposit(m: PrinterMachine) {
    const d = this.deposit, c = this.check;
    if (!d || !c || this.inspecting) return;
    const upTo = Math.min(m.moveIndex, c.moves.length - 1);
    if (upTo < this.drawn.upTo) { this.drawn = { upTo: -1, partial: -1, frac: 0, detached: false }; d.count = 0; }
    const shiftFor = (i: number) => (m.detached && i < m.detached.atMove ? m.detached.shift : undefined);
    if (m.detached && !this.drawn.detached) {
      // The part came loose: everything printed so far moves with it.
      for (let i = 0; i <= this.drawn.upTo; i++) { const k = this.instanceOf[i]; if (k >= 0) d.setMatrixAt(k, this.beadMatrix(i, 1, m.flow[i], shiftFor(i))); }
      this.drawn.detached = true;
    }
    for (let i = this.drawn.upTo + 1; i <= upTo; i++) { const k = this.instanceOf[i]; if (k >= 0) d.setMatrixAt(k, this.beadMatrix(i, 1, m.flow[i], shiftFor(i))); }
    this.drawn.upTo = upTo;
    let count = upTo >= 0 ? this.beadsThrough[upTo] : 0;
    const cur = upTo + 1;
    if (cur < c.moves.length && this.instanceOf[cur] >= 0 && m.moveFrac > 0) {
      d.setMatrixAt(this.instanceOf[cur], this.beadMatrix(cur, m.moveFrac, m.flow[cur], shiftFor(cur)));
      count = this.instanceOf[cur] + 1;
    }
    d.count = count;
    d.instanceMatrix.needsUpdate = true;
  }
  /** Layer inspection: show every bead up to and including `layer`, as printed (`flow`) or as sliced. */
  showLayersUpTo(layer: number, flow?: Float32Array) {
    const d = this.deposit, c = this.check;
    if (!d || !c) return;
    this.inspecting = true;
    let count = 0;
    c.moves.forEach((m, i) => {
      const k = this.instanceOf[i];
      if (k < 0) return;
      if (m.layer <= layer) { d.setMatrixAt(k, this.beadMatrix(i, 1, flow ? flow[i] : 1)); count = k + 1; }
    });
    d.count = count; d.instanceMatrix.needsUpdate = true;
    this.dirty = true;
  }
  /** Back to showing what the machine has printed. */
  endInspection() { if (!this.inspecting) return; this.inspecting = false; this.drawn = { upTo: -1, partial: -1, frac: 0, detached: false }; this.dirty = true; }
  /** Coloured toolpath lines for one layer (or none): extrusion by line type, travel moves dashed grey. */
  showPaths(layer: number | null, withTravel = true) {
    disposeTree(this.paths); this.paths.clear();
    const c = this.check;
    if (!c || layer === null) { this.dirty = true; return; }
    const colours: Record<string, string> = { "wall-outer": "#e5484d", "wall-inner": "#f5a524", skin: "#f2d53c", infill: "#3fb950", support: "#58a6ff", skirt: "#bc8cff", brim: "#bc8cff" };
    const ext: number[] = [], col: number[] = [], trav: number[] = [];
    const tmp = new THREE.Color();
    for (let i = 1; i < c.moves.length; i++) {
      const m = c.moves[i], p = c.moves[i - 1];
      if (m.layer !== layer) continue;
      if (m.extrude) { ext.push(p.x, p.y, m.z + 0.05, m.x, m.y, m.z + 0.05); tmp.set(colours[m.type] ?? "#ffffff"); col.push(tmp.r, tmp.g, tmp.b, tmp.r, tmp.g, tmp.b); }
      else if (withTravel && (m.x !== p.x || m.y !== p.y)) trav.push(p.x, p.y, m.z + 0.3, m.x, m.y, m.z + 0.3);
    }
    if (ext.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(ext, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      this.paths.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false })));
    }
    if (trav.length) {
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(trav, 3));
      const l = new THREE.LineSegments(g, new THREE.LineDashedMaterial({ color: "#8b96a5", dashSize: 1.5, gapSize: 1.5, toneMapped: false })); l.computeLineDistances();
      this.paths.add(l);
    }
    this.dirty = true;
  }
  /** Number of extrusion beads currently shown (for tests and the status line). */
  beadsShown() { return this.deposit?.count ?? 0; }

  // ───────────────────────────── screen ─────────────────────────────

  private screenAt = 0;
  private drawScreen(m: PrinterMachine, label: string) {
    const now = performance.now();
    if (now - this.screenAt < 250) return;
    this.screenAt = now;
    const c = this.p.screenCanvas, x = c.getContext("2d")!;
    x.fillStyle = m.state === "off" ? "#050607" : "#0d1b2a"; x.fillRect(0, 0, c.width, c.height);
    if (m.state === "off") { this.p.screen.needsUpdate = true; return; }
    x.fillStyle = "#13293d"; x.fillRect(0, 0, c.width, 46);
    x.fillStyle = "#ffffff"; x.font = "bold 24px system-ui, sans-serif"; x.fillText(this.printer.real ? this.printer.real.model : "STEMBuild printer", 16, 32);
    const stateText: Record<string, string> = { idle: "Ready", jogging: "Moving", heating: "Heating…", homing: "Homing…", printing: "Printing", pausing: "Pausing…", paused: "Paused", runout: "Filament runout!", done: "Print finished", cancelled: "Cancelled", estop: "EMERGENCY STOP", off: "" };
    x.fillStyle = m.state === "estop" || m.state === "runout" ? "#ff5c5c" : "#7ee787"; x.font = "bold 22px system-ui, sans-serif"; x.textAlign = "right"; x.fillText(stateText[m.state] ?? m.state, c.width - 16, 32); x.textAlign = "left";
    x.font = "22px system-ui, sans-serif"; x.fillStyle = "#e6edf3";
    x.fillText(`Nozzle  ${m.temps.nozzle.toFixed(0)} / ${m.targets.nozzle.toFixed(0)} °C`, 16, 86);
    x.fillText(`Bed     ${m.temps.bed.toFixed(0)} / ${m.targets.bed.toFixed(0)} °C`, 16, 118);
    x.fillText(`Fan     ${Math.round(m.fan * 100)} %`, 16, 150);
    const pos = (a: "x" | "y" | "z") => (m.homed[a] ? m.pos[a].toFixed(a === "z" ? 2 : 1) : "?");
    x.fillText(`X ${pos("x")}   Y ${pos("y")}   Z ${pos("z")}`, 16, 190);
    x.fillStyle = "#9fb3c8"; x.font = "18px system-ui, sans-serif";
    x.fillText(label.slice(0, 40), 16, 228);
    const total = this.layerZ.length;
    if (m.loaded) x.fillText(`Layer ${Math.max(0, m.layer + 1)} / ${total}`, 16, 256);
    x.fillStyle = "#21364b"; x.fillRect(16, 276, c.width - 32, 22);
    x.fillStyle = "#3fb950"; x.fillRect(16, 276, (c.width - 32) * Math.min(1, m.progress), 22);
    x.fillStyle = "#ffffff"; x.font = "bold 16px system-ui, sans-serif"; x.fillText(`${Math.floor(m.progress * 100)} %`, c.width / 2 - 14, 293);
    this.p.screen.needsUpdate = true;
  }

  // ───────────────────────────── camera, covers, picking ─────────────────────────────

  private world(o: THREE.Object3D) { return o.getWorldPosition(new THREE.Vector3()); }
  /** Smoothly move the camera to look at one component (or a named view). */
  focus(id: ComponentId | "front" | "nozzle" | "top" | "side" | "back") {
    const p = this.p, BX = this.printer.bed[0];
    let target: THREE.Vector3, dist: number, dir = new THREE.Vector3(0.35, 0.45, 1);
    if (this.printer.real && !["nozzle", "hotend", "extruder", "fans", "bed"].includes(id)) {
      // Real machines: views framed on the machine's own size.
      const c = this.extent.getCenter(new THREE.Vector3());   // already in world coordinates
      const r = this.extent.getSize(new THREE.Vector3()).length() / 2;
      switch (id) {
        case "screen": target = this.world(p.screenAt); dist = 300; dir = new THREE.Vector3(0.1, 0.3, 1); break;
        case "spool": target = this.world(p.spoolAt); dist = 600; dir = new THREE.Vector3(0.6, 0.3, 1); break;
        case "gantry": target = this.world(p.yCarriage ?? p.gantry).add(new THREE.Vector3(BX / 2, 60, 0)); dist = r * 1.6; break;
        case "top": target = c; dist = r * 3; dir = new THREE.Vector3(0, 1, 0.01); break;
        case "side": target = c; dist = r * 3; dir = new THREE.Vector3(1, 0.2, 0); break;
        case "back": target = c; dist = r * 3; dir = new THREE.Vector3(-0.3, 0.3, -1); break;
        default: target = c; dist = r * 2.9; dir = new THREE.Vector3(0.45, 0.55, 1);   // from above the front, to see the head and bed
      }
      const to: [THREE.Vector3, THREE.Vector3] = [target.clone().add(dir.normalize().multiplyScalar(dist)), target];
      this.fly = { from: [this.camera.position.clone(), this.orbit.target.clone()], to, t: 0 };
      this.dirty = true;
      return;
    }
    const nozzle = () => this.world(p.head);
    switch (id) {
      case "nozzle": case "hotend": target = nozzle(); dist = 110; dir = new THREE.Vector3(0.5, 0.15, 1); break;
      case "extruder": target = nozzle().add(new THREE.Vector3(0, this.printer.real ? 50 : 84, 0)); dist = 170; break;
      case "fans": target = nozzle().add(new THREE.Vector3(0, 35, 0)); dist = 160; dir = new THREE.Vector3(-0.6, 0.2, 1); break;
      case "bed": target = this.world(p.bed).add(new THREE.Vector3(BX / 2, 0, -this.printer.bed[1] / 2)); dist = Math.max(520, BX * 1.6); dir = new THREE.Vector3(0.1, 0.9, 0.6); break;
      case "x-motor": case "belts": target = this.world(p.xPulley); dist = 200; dir = new THREE.Vector3(-0.4, 0.3, 1); break;
      case "y-motor": target = this.world(p.yPulley); dist = 260; dir = new THREE.Vector3(0.6, 0.4, -1); break;
      case "z-motors": case "leadscrews": target = this.world(p.zScrews[0]).add(new THREE.Vector3(0, 40, 0)); dist = 260; dir = new THREE.Vector3(-0.5, 0.25, 1); break;
      case "screen": target = new THREE.Vector3(BX / 2, -80, Math.max(560, this.printer.bed[1] * 1.85) / 2); dist = 260; dir = new THREE.Vector3(0, 0.35, 1); break;
      case "endstops": target = this.world(p.head).add(new THREE.Vector3(-40, 60, 0)); dist = 220; break;
      case "electronics": target = new THREE.Vector3(BX / 2 + 60, -90, -110); dist = 380; dir = new THREE.Vector3(0.3, -0.6, -0.8); break;
      case "spool": target = new THREE.Vector3(BX - 20, this.printer.height + 290, -50); dist = 520; dir = new THREE.Vector3(0.6, 0.3, 1); break;
      case "top": target = new THREE.Vector3(BX / 2, 0, 0); dist = 1500; dir = new THREE.Vector3(0, 1, 0.01); break;
      case "side": target = new THREE.Vector3(BX / 2, this.printer.height / 2, 0); dist = 1500; dir = new THREE.Vector3(1, 0.2, 0); break;
      case "back": target = new THREE.Vector3(BX / 2, this.printer.height / 2, 0); dist = 1500; dir = new THREE.Vector3(-0.3, 0.3, -1); break;
      case "gantry": target = this.world(p.gantry).add(new THREE.Vector3(BX / 2, 62, -50)); dist = 700; break;
      default: target = new THREE.Vector3(BX / 2, this.printer.height / 2 + 10, 0); dist = 1150;   // the machine (base to top beam, about 650 mm) fills the view dir = new THREE.Vector3(0.3, 0.25, 1);
    }
    const to: [THREE.Vector3, THREE.Vector3] = [target.clone().add(dir.normalize().multiplyScalar(dist)), target];
    this.fly = { from: [this.camera.position.clone(), this.orbit.target.clone()], to, t: 0 };
    this.dirty = true;
  }
  private view(id: "front") { this.focus(id); if (this.fly) { this.camera.position.copy(this.fly.to[0]); this.orbit.target.copy(this.fly.to[1]); this.fly = null; } this.orbit.update(); }
  setFollow(on: boolean) { this.follow = on; if (on) this.focus("nozzle"); }
  setCover(which: "shroud" | "base", visible: boolean) { this.p.covers[which].visible = visible; this.dirty = true; }
  async fullscreen() { const el = this.host.closest("[data-printer-stage]") ?? this.host; if (document.fullscreenElement) await document.exitFullscreen(); else await (el as HTMLElement).requestFullscreen?.(); }

  private pick = (e: PointerEvent) => {
    const start = { x: e.clientX, y: e.clientY };
    const up = (u: PointerEvent) => {
      this.renderer.domElement.removeEventListener("pointerup", up);
      if (Math.hypot(u.clientX - start.x, u.clientY - start.y) > 4) return;
      const r = this.renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((u.clientX - r.left) / r.width) * 2 - 1, -((u.clientY - r.top) / r.height) * 2 + 1), this.camera);
      const hit = ray.intersectObjects(this.root.children, true).find((h) => h.object.visible && !(h.object instanceof THREE.InstancedMesh));
      let o: THREE.Object3D | null = hit?.object ?? null;
      while (o && !o.userData.component) o = o.parent;
      this.onPick((o?.userData.component as ComponentId) ?? null);
    };
    this.renderer.domElement.addEventListener("pointerup", up);
  };

  private last = performance.now();
  private frame() {
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.fanSpeed.hotend || this.fanSpeed.part) {
      this.p.hotendFan.rotation.z += this.fanSpeed.hotend * dt * Math.PI * 2 * 0.25;   // shown slowed down: real fans turn ~100 times a second
      this.p.partFan.rotation.x += this.fanSpeed.part * dt * Math.PI * 2 * 0.25;
      this.dirty = true;
    }
    if (this.fly) {
      this.fly.t = Math.min(1, this.fly.t + dt / 0.8);
      const e = this.fly.t < 0.5 ? 2 * this.fly.t ** 2 : 1 - (-2 * this.fly.t + 2) ** 2 / 2;
      this.camera.position.lerpVectors(this.fly.from[0], this.fly.to[0], e);
      this.orbit.target.lerpVectors(this.fly.from[1], this.fly.to[1], e);
      if (this.fly.t >= 1) this.fly = null;
      this.dirty = true;
    } else if (this.follow) {
      const n = this.world(this.p.head);
      const delta = n.clone().sub(this.orbit.target);
      if (delta.lengthSq() > 1e-4) { this.orbit.target.add(delta); this.camera.position.add(delta); this.dirty = true; }
    }
    if (this.orbit.update()) this.dirty = true;
    if (!this.dirty) return;
    // Frame pacing: when drawing is slow (a weak or software GPU), wait about twice as long as the
    // last frame took before drawing again, so clicks and panels stay responsive. Fast GPUs never wait.
    const t0 = performance.now();
    if (t0 - this.lastRender < this.renderCost * 2) return;
    this.dirty = false;
    this.renderer.render(this.scene, this.camera);
    this.lastRender = t0;
    this.renderCost = this.renderCost * 0.7 + (performance.now() - t0) * 0.3;
  }
  private lastRender = 0;
  private renderCost = 0;
  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%"; this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.dirty = true;
  }
  snapshot() { this.renderer.render(this.scene, this.camera); return this.renderer.domElement.toDataURL("image/png"); }
  dispose() {
    cancelAnimationFrame(this.raf); this.ro.disconnect();
    this.renderer.domElement.removeEventListener("pointerdown", this.pick);
    this.orbit.dispose(); disposeTree(this.root); this.scene.environment?.dispose();
    this.renderer.dispose(); this.renderer.domElement.remove();
  }
}
