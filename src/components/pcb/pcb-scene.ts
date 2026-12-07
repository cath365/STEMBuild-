// three.js view of a PcbDoc. Everything is generated from the layout data:
// the board is extruded from its real outline with every drilled hole and cutout, both faces are
// textured with the copper / mask / silkscreen artwork (art-canvas.ts), plated holes get barrels,
// and components are procedural models built from each library part's body dimensions. Units are
// mm; three.js Y is up, board x → X, board y → Z, the board's bottom face sits at Y = 0.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { BAND, BLACK, GOLD, TIN, clearGroup, disposeTree, lowPowerGraphics, mat, textTexture, topLabel, wire } from "@/components/three/primitives";
import { connectivity } from "@/lib/pcb/copper";
import { LIB_BY_ID, type LibPart } from "@/lib/pcb/library";
import { allPads, bbox, flatten, type PcbDoc } from "@/lib/pcb/model";
import { paintSide, type ArtKind } from "./art-canvas";
import { capCode, resistorBands } from "@/lib/pcb/markings";

export type View3D = "iso" | "top" | "bottom" | "front" | "side";
export type Layers3D = { components: boolean; silk: boolean; mask: boolean; copper: boolean };

// ───────────────────────── component models ─────────────────────────
const LED_COLOURS: Record<string, string> = { red: "#ff2a2a", green: "#25d84a", blue: "#3a6bff", yellow: "#ffd21f", white: "#f2f6ff", orange: "#ff8a1f" };
const ledColour = (value: string) => LED_COLOURS[value.trim().toLowerCase()] ?? "#ff2a2a";
const BAND_HEX: Record<string, string> = { ...BAND, violet: "#7b3fb5", grey: "#8a8f96", white: "#f4f4f4" };

function leadDown(x: number, z: number, fromY: number, T: number, m: THREE.Material, r = 0.3) {
  return [new THREE.Mesh(new THREE.CylinderGeometry(r, r, fromY + T + 1.2, 8), m)].map((mesh) => { mesh.position.set(x, (fromY - T - 1.2) / 2, z); return mesh; })[0];
}
function solderFillet(x: number, z: number, T: number, padR: number, leadR = 0.3) {
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(padR * 0.85, leadR * 1.2, 0.8, 16), mat("#d6dade", { metal: 0.85, rough: 0.25 }));
  cone.position.set(x, -T - 0.4, z);
  return cone;
}

export function partModel(lib: LibPart, value: string, T: number): THREE.Group {
  const g = new THREE.Group();
  const leadM = TIN();
  const pads = lib.footprint.pads;
  const add = (...o: THREE.Object3D[]) => { for (const x of o) g.add(x); };
  const { w, h } = lib.footprint.body;
  const thtLeads = (topY: number, r = 0.3) => { for (const p of pads) if (p.drill) add(leadDown(p.x, p.y, topY, T, leadM, r), solderFillet(p.x, p.y, T, Math.min(p.w, p.h) / 2, r)); };

  switch (lib.model) {
    case "axial": case "do35": case "do41": {
      const r = h / 2, cy = r + 0.3;
      const colour = lib.model === "axial" ? "#d9c79c" : lib.model === "do35" ? "#e2782a" : "#1c1d20";
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(r, w - 2 * r, 6, 20), mat(colour, { rough: lib.model === "do35" ? 0.15 : 0.6, opacity: lib.model === "do35" ? 0.85 : 1 }));
      body.rotation.z = Math.PI / 2; body.position.set(0, cy, 0); add(body);
      if (lib.model === "axial") {
        const bands = resistorBands(value) ?? ["brown", "black", "red", "gold"];
        [-0.3, -0.18, -0.06, 0.28].forEach((f, i) => { const b = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.03, r + 0.03, 0.45, 20), mat(BAND_HEX[bands[i]] ?? "#111")); b.rotation.z = Math.PI / 2; b.position.set(f * w, cy, 0); add(b); });
      } else {
        const bx = (pads[0].x < 0 ? -1 : 1) * (w / 2 - 0.7);
        const b = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.02, r + 0.02, 0.5, 20), mat(lib.model === "do35" ? "#111" : "#c9ccd1"));
        b.rotation.z = Math.PI / 2; b.position.set(bx, cy, 0); add(b);
      }
      for (const p of pads) {
        const sx = Math.sign(p.x);
        add(wire([[sx * (w / 2 - 0.2), cy, 0], [sx * (Math.abs(p.x) - 0.9), cy, 0], [p.x, cy - 0.5, 0], [p.x, 0.2, 0]], 0.3, leadM));
      }
      thtLeads(0.2);
      break;
    }
    case "disc": {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, h, 28), mat("#c9822f", { rough: 0.7 }));
      disc.rotation.x = Math.PI / 2; disc.position.set(0, 3.4, 0); add(disc);
      const label = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.7, w * 0.35), new THREE.MeshBasicMaterial({ map: textTexture([capCode(value)], 128, 64, { fg: "#2a1a0a" }), transparent: true }));
      label.position.set(0, 3.4, h / 2 + 0.01); add(label);
      for (const p of pads) add(wire([[p.x * 0.35, 1.2, 0], [p.x, 0.5, 0], [p.x, 0.1, 0]], 0.25, leadM));
      thtLeads(0.1, 0.25);
      break;
    }
    case "radial-cap": {
      const can = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, lib.height - 0.5, 32), mat("#1f2f63", { rough: 0.35 }));
      can.position.set(0, 0.5 + (lib.height - 0.5) / 2, 0); add(can);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(w / 2 - 0.3, w / 2 - 0.3, 0.05, 32), mat("#b7bcc3", { metal: 0.8, rough: 0.3 }));
      top.position.set(0, lib.height + 0.03, 0); add(top);
      // Negative stripe faces pad 2 (the "−" lead).
      const neg = pads.find((p) => p.num === "2")!;
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(w / 2 + 0.01, w / 2 + 0.01, lib.height - 1.2, 32, 1, true, Math.PI / 2 - 0.5 + (neg.x > 0 ? 0 : Math.PI), 1.0), mat("#c9cfd8", { rough: 0.4 }));
      stripe.position.set(0, 0.5 + (lib.height - 0.5) / 2, 0); add(stripe);
      thtLeads(0.5);
      break;
    }
    case "led5": {
      const col = ledColour(value);
      const lens = mat(col, { opacity: 0.78, rough: 0.12, emissive: col });
      lens.emissiveIntensity = 0.12;
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(w / 2, w / 2, 1.0, 32), lens); flange.position.set(0, 1.0, 0); add(flange);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, 4.6, 32), lens); body.position.set(0, 3.8, 0); add(body);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(2.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), lens); dome.position.set(0, 6.1, 0); add(dome);
      for (const p of pads) add(leadDown(p.x, 0, 3.0, 0, leadM, 0.25));
      thtLeads(0.5, 0.25);
      break;
    }
    case "chip0805": case "led0805": {
      const isCap = lib.id.startsWith("c-"), isLed = lib.model === "led0805";
      add(new THREE.Mesh(new THREE.BoxGeometry(w - 0.8, lib.height, h), mat(isLed ? "#f1efe6" : isCap ? "#b8875c" : "#1b1b1d", { rough: 0.6 })).translateY(lib.height / 2));
      for (const s of [-1, 1]) add(new THREE.Mesh(new THREE.BoxGeometry(0.4, lib.height, h), TIN()).translateX(s * (w / 2 - 0.2)).translateY(lib.height / 2));
      if (isLed) { const c = mat(ledColour(value), { opacity: 0.7, emissive: ledColour(value) }); add(new THREE.Mesh(new THREE.BoxGeometry(w - 1.0, 0.3, h - 0.2), c).translateY(lib.height + 0.15)); }
      if (!isCap && !isLed) add(topLabel(value, 1.2, 0.6, lib.height));
      break;
    }
    case "to92": {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 4.6, 32, 1, false, 0, Math.PI), BLACK());
      body.rotation.y = Math.PI / 2; body.position.set(0, 3.3, 0.6); add(body);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.2), new THREE.MeshStandardMaterial({ map: textTexture([value], 256, 160, { fg: "#c8ccd2", bg: "#16181c" }) }));
      face.position.set(0, 3.3, 0.61); add(face);
      for (const p of pads) add(wire([[p.x * 1.2, 1.0, 0.4], [p.x, 0.4, 0], [p.x, 0.1, 0]], 0.22, leadM));
      thtLeads(0.1, 0.22);
      break;
    }
    case "to220": {
      add(new THREE.Mesh(new THREE.BoxGeometry(10, 9.2, 4.4 - 1.3), BLACK()).translateY(1 + 4.6).translateZ(0.65));
      const tab = new THREE.Mesh(new THREE.BoxGeometry(10, 14.6, 1.3), TIN()); tab.position.set(0, 1 + 7.3, -1.55); add(tab);
      const hole = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 1.4, 24), mat("#30343a")); hole.rotation.x = Math.PI / 2; hole.position.set(0, 13, -1.55); add(hole);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(9, 4), new THREE.MeshStandardMaterial({ map: textTexture([value], 256, 112, { fg: "#d0d4da", bg: "#16181c" }) }));
      face.position.set(0, 5.6, 2.21); add(face);
      for (const p of pads) add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.0, 0.5), leadM).translateX(p.x).translateY(0.5));
      thtLeads(1.0, 0.35);
      break;
    }
    case "dip": {
      const len = h;
      add(new THREE.Mesh(new THREE.BoxGeometry(w, 3.3, len), BLACK()).translateY(0.5 + 1.65));
      const notch = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 0.2, 20, 1, false, 0, Math.PI), mat("#0c0d0f")); notch.position.set(0, 3.75, -len / 2); add(notch);
      const dot = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 16), mat("#0a0a0a")); dot.position.set(-w / 2 + 1, 3.82, -len / 2 + 1.2); add(dot);
      const lbl = topLabel(value, len * 0.8, w * 0.45, 3.8); lbl.rotation.z = Math.PI / 2; add(lbl);
      for (const p of pads) {
        const s = Math.sign(p.x);
        add(new THREE.Mesh(new THREE.BoxGeometry(Math.abs(p.x) - w / 2 + 0.1, 0.25, 0.5), leadM).translateX(s * (w / 2 + (Math.abs(p.x) - w / 2) / 2)).translateY(1.6));
        add(new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.6, 1.2), leadM).translateX(p.x).translateY(0.8));
      }
      thtLeads(0.1, 0.25);
      break;
    }
    case "hc49": {
      const can = new THREE.Mesh(new THREE.CapsuleGeometry(h / 2, w - h, 6, 20), mat("#c3c8ce", { metal: 0.9, rough: 0.25 }));
      can.rotation.z = Math.PI / 2; can.scale.set(1, 1, 1); can.position.set(0, h / 2 + 0.2, 0);
      const squash = new THREE.Group(); squash.add(can); squash.scale.set(1, 3.5 / h, 1); squash.position.y = 0; add(squash);
      add(topLabel(value, 6, 1.6, 3.6, "#3a3d42"));
      thtLeads(0.2);
      break;
    }
    case "tact6": {
      add(new THREE.Mesh(new THREE.BoxGeometry(6, 3.3, 6), BLACK()).translateY(1.65));
      add(new THREE.Mesh(new THREE.BoxGeometry(6, 0.3, 6), TIN()).translateY(3.45));
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 1.5, 24), mat("#24272c")); btn.position.y = 3.6 + 0.75; add(btn);
      for (const p of pads) add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.8, 0.3), leadM).translateX(p.x * 0.9).translateZ(p.y).translateY(0.4));
      thtLeads(0.1, 0.3);
      break;
    }
    case "header": {
      for (const p of pads) {
        add(new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.5, 2.5), BLACK()).translateX(p.x).translateY(1.25));
        const pin = new THREE.Mesh(new THREE.BoxGeometry(0.64, lib.height + T + 3, 0.64), GOLD()); pin.position.set(p.x, (lib.height - T - 3) / 2, 0); add(pin);
        add(solderFillet(p.x, 0, T, Math.min(p.w, p.h) / 2, 0.4));
      }
      break;
    }
    case "terminal": {
      const green = mat("#2f8a4f", { rough: 0.55 });
      add(new THREE.Mesh(new THREE.BoxGeometry(w, lib.height, h), green).translateY(lib.height / 2).translateZ(0.5));
      for (const p of pads) {
        const screw = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.4, 24), TIN()); screw.position.set(p.x, lib.height + 0.05, -0.5); add(screw);
        add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.2, 0.4), mat("#2a2d31")).translateX(p.x).translateY(lib.height + 0.27).translateZ(-0.5));
        const mouth = new THREE.Mesh(new THREE.BoxGeometry(3.2, 3.2, 0.2), mat("#111")); mouth.position.set(p.x, 3, h / 2 + 0.5 + 0.01); add(mouth);
      }
      thtLeads(0.1, 0.5);
      break;
    }
    default: {
      const ghost = new THREE.Mesh(new THREE.BoxGeometry(lib.footprint.courtyard.w, lib.height || 2, lib.footprint.courtyard.h), mat("#9aa3ad", { opacity: 0.35 }));
      ghost.position.y = (lib.height || 2) / 2; ghost.userData.placeholder = true; add(ghost);
    }
  }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; } });
  return g;
}

// ───────────────────────── scene ─────────────────────────
export class PcbScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.5, 4000);
  private controls: OrbitControls;
  private root = new THREE.Group();
  private board = new THREE.Group();
  private comps = new THREE.Group();
  private layersExploded = new THREE.Group();
  private dirty = true;
  private raf = 0;
  private ro: ResizeObserver;
  private doc: PcbDoc | null = null;
  private layers: Layers3D = { components: true, silk: true, mask: true, copper: true };
  private explode = 0;
  private size = { w: 50, h: 40, cx: 0, cz: 0 };
  lowPower: boolean;

  constructor(private host: HTMLElement) {
    this.lowPower = lowPowerGraphics();
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.lowPower, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(this.lowPower ? 1 : Math.min(window.devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = !this.lowPower;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute("aria-label", "3D board view: drag to orbit, scroll to zoom");
    this.scene.background = new THREE.Color("#2b3038");
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#5a6068", 1.6));
    const sun = new THREE.DirectionalLight("#ffffff", 2.2); sun.position.set(60, 120, 80); sun.castShadow = !this.lowPower;
    sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -120; sun.shadow.camera.right = 120; sun.shadow.camera.top = 120; sun.shadow.camera.bottom = -120;
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight("#cfe0ff", 0.8); fill.position.set(-80, -60, -40); this.scene.add(fill);
    this.root.add(this.board, this.comps, this.layersExploded);
    this.scene.add(this.root);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.lowPower;
    this.controls.addEventListener("change", () => { this.dirty = true; });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    const loop = () => { this.raf = requestAnimationFrame(loop); if (this.controls.enableDamping) this.controls.update(); if (this.dirty) { this.dirty = false; this.renderer.render(this.scene, this.camera); } };
    loop();
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%"; this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.dirty = true;
  }

  setDoc(doc: PcbDoc) { this.doc = doc; this.rebuild(); }
  setLayers(l: Layers3D) { this.layers = l; this.rebuild(); }
  setExplode(f: number) { this.explode = f; this.place(); }

  /** Facts about what is drawn, for tests and the info panel. */
  info() {
    let placeholders = 0, models = 0;
    this.comps.traverse((o) => { if (o.userData.placeholder) placeholders++; if (o.userData.ref) models++; });
    return { models, placeholders, holes: this.board.userData.holes as number, w: this.size.w, h: this.size.h };
  }

  private rebuild() {
    const doc = this.doc;
    if (!doc) return;
    clearGroup(this.board); clearGroup(this.comps); clearGroup(this.layersExploded);
    const T = doc.board.thickness;
    const outline = flatten(doc.board.outline);
    const b = bbox(outline);
    this.size = { w: b.w, h: b.h, cx: (b.minX + b.maxX) / 2, cz: (b.minY + b.maxY) / 2 };
    const conn = connectivity(doc);
    const pads = allPads(doc);

    // Board body: real outline, every hole and cutout.
    const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(p.x, -p.y)));
    const holes: { x: number; y: number; r: number; plated: boolean }[] = [
      ...pads.filter((p) => p.drill).map((p) => ({ x: p.x, y: p.y, r: p.drill! / 2, plated: true })),
      ...doc.vias.map((v) => ({ x: v.x, y: v.y, r: v.drill / 2, plated: true })),
      ...doc.holes.map((h) => ({ x: h.x, y: h.y, r: h.drill / 2, plated: h.plated })),
    ];
    for (const h of holes) { const p = new THREE.Path(); p.absarc(h.x, -h.y, h.r, 0, Math.PI * 2, true); shape.holes.push(p); }
    for (const c of doc.board.cutouts) shape.holes.push(new THREE.Path(flatten(c).map((p) => new THREE.Vector2(p.x, -p.y)).reverse()));
    this.board.userData.holes = holes.length;
    const body = new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false, curveSegments: 20 });
    body.rotateX(-Math.PI / 2);
    const core = new THREE.Mesh(body, mat("#b7ae7f", { rough: 0.8 }));
    core.receiveShadow = true; core.name = "FR4 core";
    this.board.add(core);

    // Faces: textures painted from the artwork, mapped in board coordinates.
    const face = new THREE.ShapeGeometry(shape, 20);
    face.rotateX(-Math.PI / 2);
    const uv = face.attributes.uv as THREE.BufferAttribute, pos = face.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - b.minX) / b.w, (b.maxY - pos.getZ(i)) / b.h);
    const px = this.lowPower ? 12 : 24;
    const tex = (kind: ArtKind, side: "top" | "bottom") => {
      const t = new THREE.CanvasTexture(paintSide(doc, side, kind, { copper: this.layers.copper, mask: this.layers.mask, silk: this.layers.silk }, px, conn));
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      return t;
    };
    const topFace = new THREE.Mesh(face, new THREE.MeshStandardMaterial({ map: tex("composite", "top"), roughness: 0.45, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2 }));
    topFace.position.y = T + 0.002; topFace.name = "Top surface"; topFace.receiveShadow = true;
    const bottomFace = new THREE.Mesh(face, new THREE.MeshStandardMaterial({ map: tex("composite", "bottom"), roughness: 0.45, metalness: 0.05, side: THREE.BackSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    bottomFace.position.y = -0.002; bottomFace.name = "Bottom surface";
    topFace.userData.composite = bottomFace.userData.composite = true;
    this.board.add(topFace, bottomFace);
    // Plated barrels.
    const barrel = mat("#c79a5a", { metal: 0.8, rough: 0.35 });
    for (const h of holes) if (h.plated) { const c = new THREE.Mesh(new THREE.CylinderGeometry(h.r, h.r, T, 18, 1, true), barrel); c.position.set(h.x, T / 2, h.y); this.board.add(c); }

    // Exploded layers: each physical layer on its own plane.
    const layerPlane = (kind: ArtKind, side: "top" | "bottom", name: string) => {
      const m = new THREE.Mesh(face, new THREE.MeshStandardMaterial({ map: tex(kind, side), transparent: true, side: THREE.DoubleSide, roughness: 0.5, depthWrite: false, opacity: kind === "mask" ? 0.85 : 1 }));
      m.name = name; m.userData.layer = { kind, side };
      return m;
    };
    for (const side of ["top", "bottom"] as const) for (const kind of ["copper", "mask", "silk"] as const) {
      if ((kind === "copper" && !this.layers.copper) || (kind === "mask" && !this.layers.mask) || (kind === "silk" && !this.layers.silk)) continue;
      this.layersExploded.add(layerPlane(kind, side, `${side === "top" ? "F" : "B"}.${kind}`));
    }

    // Components.
    if (this.layers.components) for (const part of doc.parts) {
      if (!part.pcb) continue;
      const lib = LIB_BY_ID[part.libId];
      const model = lib ? partModel(lib, part.value, T) : new THREE.Group();
      const g = new THREE.Group();
      g.name = part.ref; g.userData.ref = part.ref;
      g.position.set(part.pcb.x, 0, part.pcb.y);
      const rot = (part.pcb.rot * Math.PI) / 180;
      if (part.pcb.side === "top") { g.rotation.y = -rot; model.position.y = T; }
      else { g.rotation.y = rot; model.rotation.z = Math.PI; model.position.y = 0; }
      g.add(model);
      g.userData.side = part.pcb.side;
      this.comps.add(g);
    }
    this.place();
    if (!this.viewSet) { this.setView("iso"); this.viewSet = true; }
  }
  private viewSet = false;

  private place() {
    const e = this.explode, T = this.doc?.board.thickness ?? 1.6;
    const gap = 6 * e;
    for (const o of this.board.children) if (o.userData.composite) o.visible = e === 0;
    this.layersExploded.visible = e > 0;
    for (const m of this.layersExploded.children) {
      const { kind, side } = m.userData.layer as { kind: ArtKind; side: "top" | "bottom" };
      const order = { copper: 1, mask: 2, silk: 3 }[kind as "copper"];
      m.position.y = side === "top" ? T + order * gap : -order * gap;
      (m as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>).material.side = side === "top" ? THREE.FrontSide : THREE.BackSide;
    }
    for (const g of this.comps.children) g.position.y = g.userData.side === "top" ? 4 * gap : -4 * gap;
    this.dirty = true;
  }

  setView(v: View3D) {
    const { w, h, cx, cz } = this.size, d = Math.max(w, h) * 1.9 + 20;
    const t = new THREE.Vector3(cx, 1, cz);
    const at: Record<View3D, [number, number, number]> = { iso: [cx + d * 0.55, d * 0.75, cz + d * 0.75], top: [cx, d * 1.1, cz + 0.001], bottom: [cx, -d * 1.1, cz + 0.001], front: [cx, d * 0.18, cz + d], side: [cx + d, d * 0.18, cz] };
    this.camera.position.set(...at[v]);
    this.camera.up.set(0, 1, 0);
    this.controls.target.copy(t);
    this.controls.update();
    this.dirty = true;
  }

  /** Binary glTF (.glb) of the board and components, for CAD, rendering or enclosure design. */
  async exportGlb(): Promise<ArrayBuffer> {
    const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js");
    const exporter = new GLTFExporter();
    return new Promise((resolve, reject) => exporter.parse(this.root, (res) => resolve(res as ArrayBuffer), (err) => reject(err), { binary: true, onlyVisible: true }));
  }

  snapshot() { this.renderer.render(this.scene, this.camera); return this.renderer.domElement.toDataURL("image/png"); }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    disposeTree(this.scene);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

