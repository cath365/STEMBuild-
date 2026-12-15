// three.js viewport for the 3D Engineering Workshop. Units are millimetres; the project's +Z is up,
// so the scene is rotated to three.js's +Y-up convention at the root. Bodies are real meshes from
// the CAD kernel (custom parts) or dimensioned boxes with their mounting holes (stock parts).

import * as THREE from "three";
import { buildPart, type PartKind } from "@/lib/parts3d/index";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { disposeTree, lowPowerGraphics } from "@/components/three/primitives";
import { motionPose } from "@/lib/robotics/robot";
import type { Goal } from "@/lib/robotics/referee";
import { LINE_MM, linePath } from "@/lib/robotics/track";
import type { MeshData } from "@/lib/workshop/cad";
import type { Transform } from "@/lib/workshop/fit";
import type { Move } from "@/lib/workshop/gcode";
import type { LiveScene } from "./machine-runner";

/** A pin marker and a wire, in world millimetres (the caller works out where pins are). */
export type ViewPin = { endpoint: string; label: string; at: [number, number, number]; state: "free" | "wired" | "picked" | "highlight" };
export type ViewWire = { id: string; a: [number, number, number]; b: [number, number, number]; colour: string; highlight: boolean };
export type ViewBody = { id: string; name: string; t: Transform; colour: string; mesh?: MeshData; regions?: { colour: string; mesh: MeshData }[]; size?: [number, number, number]; holes?: { at: [number, number, number]; d: number }[]; clash?: boolean;
  /** A robot-kit part drawn with its realistic model (the Robot Builder's), placed at `offset` in the body. */
  model?: { kind: string; offset: [number, number, number] } };

const deg = THREE.MathUtils.degToRad;

export class WorkshopViewport {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private orbit: OrbitControls;
  private gizmo: TransformControls;
  private world = new THREE.Group();     // project space (Z up)
  private bodies = new Map<string, THREE.Group>();
  private toolpath = new THREE.Group();
  private nozzle: THREE.Mesh;
  private raf = 0;
  private dirty = true;
  private ro: ResizeObserver;
  private selected: string | null = null;
  /** Exploded view / assembly guide: how far each body is moved from where it really is (mm). */
  private offsets = new Map<string, [number, number, number]>();
  /** Assembly guide: only `show` is drawn; `current` (the step's parts) is highlighted. */
  private guide: { show: Set<string>; current: Set<string> } | null = null;
  private bodyData = new Map<string, ViewBody>();
  lowPower = lowPowerGraphics();
  onSelect: (id: string | null) => void = () => undefined;
  /** Face picking (fitting parts face to face): when on, a click reports the face under the pointer. */
  faceMode = false;
  /** Which tool is picking faces ("fit", "measure"): a tool only switches picking off if it owns it. */
  faceOwner: string | null = null;
  /** `world` is the picked point in project coordinates (mm, Z up). */
  onFace: (f: { bodyId: string; point: [number, number, number]; normal: [number, number, number]; world: [number, number, number] }) => void = () => undefined;
  private faceMarks = new THREE.Group();
  private dimension = new THREE.Group();
  private hidden = new Set<string>();
  /** Called when a pin marker is clicked (wiring mode). */
  onPin: (endpoint: string) => void = () => undefined;
  private wiring = new THREE.Group();
  onMove: (id: string, t: Transform) => void = () => undefined;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.lowPower, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(this.lowPower ? 1 : Math.min(devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Studio lighting, as on the Robot Builder bench: reflections from a neutral room, filmic tone mapping.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    host.appendChild(this.renderer.domElement);
    // Test hook: where a point on a placed part (in its own mm) shows on screen, so a test can click a face.
    (host as HTMLElement & { wsTest?: unknown }).wsTest = {
      screenOf: (bodyId: string, p: [number, number, number]) => {
        const g = this.bodies.get(bodyId);
        if (!g) return null;
        g.updateWorldMatrix(true, true);
        const w = g.localToWorld(new THREE.Vector3(...p)).project(this.camera), r = this.renderer.domElement.getBoundingClientRect();
        return { x: r.left + ((w.x + 1) / 2) * r.width, y: r.top + ((1 - w.y) / 2) * r.height };
      },
    };
    this.renderer.domElement.setAttribute("aria-label", "3D workshop: drag to orbit, scroll to zoom, click a part to select it");
    this.scene.background = new THREE.Color("#1b1d21");
    // Reflections are skipped on low-power and software graphics, where they slow the start a lot.
    if (!this.lowPower) { const pm = new THREE.PMREMGenerator(this.renderer); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; this.scene.environmentIntensity = 0.55; pm.dispose(); }
    this.camera = new THREE.PerspectiveCamera(40, 1, 1, 20000);
    this.camera.position.set(260, 220, 300);
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#2a2622", 0.6));
    const sun = new THREE.DirectionalLight("#fff6ea", 2.2); sun.position.set(200, 400, 250); this.scene.add(sun);
    this.world.rotation.x = -Math.PI / 2;    // project Z up → three.js Y up
    this.scene.add(this.world);
    // Millimetre grid: 10 mm cells, 1 m across.
    const grid = new THREE.GridHelper(1000, 100, 0x4b5563, 0x30353c);
    grid.rotation.x = Math.PI / 2; this.world.add(grid);
    this.world.add(new THREE.AxesHelper(40));
    this.world.add(this.toolpath);
    this.nozzle = new THREE.Mesh(new THREE.ConeGeometry(3, 8, 16), new THREE.MeshStandardMaterial({ color: "#c9a227", metalness: 0.6, roughness: 0.3 }));
    this.nozzle.rotation.x = Math.PI / 2; this.nozzle.visible = false; this.world.add(this.nozzle);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.addEventListener("change", () => { this.dirty = true; });
    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.setTranslationSnap(1); this.gizmo.setRotationSnap(deg(15)); this.gizmo.setSize(0.8);
    this.gizmo.addEventListener("dragging-changed", (e) => { this.orbit.enabled = !(e as unknown as { value: boolean }).value; });
    this.gizmo.addEventListener("change", () => { this.dirty = true; });
    this.gizmo.addEventListener("objectChange", () => {
      const o = this.gizmo.object;
      if (!o || !this.selected) return;
      this.onMove(this.selected, { pos: [round(o.position.x), round(o.position.y), round(o.position.z)], rot: [round(THREE.MathUtils.radToDeg(o.rotation.x)), round(THREE.MathUtils.radToDeg(o.rotation.y)), round(THREE.MathUtils.radToDeg(o.rotation.z))] });
    });
    this.scene.add(this.gizmo.getHelper());
    this.renderer.domElement.addEventListener("pointerdown", this.pick);
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(host); this.resize();
    // Frame pacing: when drawing is slow (weak or software GPU), wait about twice as long as the last
    // frame took before drawing again, so the page stays responsive. Fast GPUs never wait.
    let lastRender = 0, renderCost = 0;
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (!this.dirty) return;
      const t0 = performance.now();
      if (t0 - lastRender < renderCost * 2) return;
      this.dirty = false;
      this.renderer.render(this.scene, this.camera);
      lastRender = t0; renderCost = renderCost * 0.7 + (performance.now() - t0) * 0.3;
    };
    loop();
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%"; this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.dirty = true;
  }

  private down = { x: 0, y: 0 };
  private pick = (e: PointerEvent) => {
    this.down = { x: e.clientX, y: e.clientY };
    const up = (u: PointerEvent) => {
      this.renderer.domElement.removeEventListener("pointerup", up);
      if (Math.hypot(u.clientX - this.down.x, u.clientY - this.down.y) > 4 || (this.gizmo as unknown as { dragging: boolean }).dragging) return;
      const r = this.renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(((u.clientX - r.left) / r.width) * 2 - 1, -((u.clientY - r.top) / r.height) * 2 + 1), this.camera);
      // Pins first: they are small and sit on top of the parts.
      if (this.wiring.visible) {
        const pinHit = ray.intersectObjects(this.wiring.children.filter((c) => c.userData.endpoint && c.visible), false)[0];
        if (pinHit) { this.onPin(pinHit.object.userData.endpoint as string); return; }
      }
      const hits = ray.intersectObjects([...this.bodies.values()].filter((g) => g.visible), true).filter((h) => (h.object as THREE.Mesh).isMesh && h.face);
      let o: THREE.Object3D | null = hits[0]?.object ?? null;
      while (o && !o.userData.bodyId) o = o.parent;
      if (this.faceMode && o && hits[0]) {
        // The face in the body's own coordinates: a point on it and its outward normal.
        const h = hits[0], body = o;
        const nWorld = h.face!.normal.clone().transformDirection(h.object.matrixWorld);
        const local = body.worldToLocal(h.point.clone());
        const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
        const nLocal = nWorld.clone().transformDirection(inv);
        const r = (x: number) => Math.round(x * 1000) / 1000;
        const w = this.world.worldToLocal(h.point.clone());
        this.markFace(h.point, nWorld);
        this.onFace({ bodyId: body.userData.bodyId as string, point: [r(local.x), r(local.y), r(local.z)], normal: [r(nLocal.x), r(nLocal.y), r(nLocal.z)], world: [r(w.x), r(w.y), r(w.z)] });
        return;
      }
      this.onSelect((o?.userData.bodyId as string) ?? null);
    };
    this.renderer.domElement.addEventListener("pointerup", up);
  };

  /** A small disc on each picked face, cleared when fitting ends. */
  private markFace(at: THREE.Vector3, normal: THREE.Vector3) {
    if (!this.faceMarks.parent) this.scene.add(this.faceMarks);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(4, 32), new THREE.MeshBasicMaterial({ color: this.faceMarks.children.length ? "#3fb950" : "#58a6ff", transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthTest: false }));
    disc.position.copy(at).addScaledVector(normal, 0.3);
    disc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    disc.renderOrder = 10;
    this.faceMarks.add(disc);
    this.dirty = true;
  }
  clearFaceMarks() { if (!this.faceMarks.children.length) return; for (const c of [...this.faceMarks.children]) { this.faceMarks.remove(c); disposeTree(c); } this.dirty = true; }
  /** A dimension line between two points (project mm), with its length written on it. */
  showDimension(a: [number, number, number], b: [number, number, number], label: string) {
    this.clearDimension();
    if (!this.dimension.parent) this.world.add(this.dimension);
    const pa = new THREE.Vector3(...a), pb = new THREE.Vector3(...b);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([pa, pb]), new THREE.LineBasicMaterial({ color: "#ffd33d", depthTest: false }));
    line.renderOrder = 11;
    this.dimension.add(line);
    for (const p of [pa, pb]) { const dot = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 8), new THREE.MeshBasicMaterial({ color: "#ffd33d", depthTest: false })); dot.position.copy(p); dot.renderOrder = 11; this.dimension.add(dot); }
    const c = document.createElement("canvas"); c.width = 256; c.height = 64;
    const g = c.getContext("2d");
    if (g) { g.fillStyle = "rgba(20,20,20,0.85)"; g.fillRect(0, 0, 256, 64); g.fillStyle = "#ffd33d"; g.font = "bold 34px Arial"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(label, 128, 33); }
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    const len = pa.distanceTo(pb);
    tag.scale.set(Math.max(16, len * 0.3), Math.max(4, len * 0.075), 1);
    tag.position.copy(pa).add(pb).multiplyScalar(0.5).add(new THREE.Vector3(0, 0, Math.max(3, len * 0.06)));
    tag.renderOrder = 12;
    this.dimension.add(tag);
    this.dirty = true;
  }
  clearDimension() { if (!this.dimension.children.length) return; for (const c of [...this.dimension.children]) { this.dimension.remove(c); disposeTree(c); } this.dirty = true; }
  /** Hide some parts (hide / isolate); the others are shown. */
  setHidden(ids: Set<string>) {
    this.hidden = new Set(ids);
    this.applyGuide();
  }
  /** Grid snap for dragging (mm; 0 = free) and angle snap (degrees). */
  setSnap(mm: number, degrees: number) { this.gizmo.setTranslationSnap(mm || null); this.gizmo.setRotationSnap(degrees ? deg(degrees) : null); }

  /** Show pins (clickable markers) and wires (cables between pins that follow the parts). */
  setWiring(pins: ViewPin[], wires: ViewWire[]) {
    if (!this.wiring.parent) this.world.add(this.wiring);
    for (const c of [...this.wiring.children]) { this.wiring.remove(c); disposeTree(c); }
    const pinColour = { free: "#f5c518", wired: "#3fb950", picked: "#ff4d4f", highlight: "#58a6ff" };
    for (const pin of pins) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(pin.state === "picked" || pin.state === "highlight" ? 1.8 : 1.3, 12, 8), new THREE.MeshBasicMaterial({ color: pinColour[pin.state] }));
      m.position.set(...pin.at); m.userData.endpoint = pin.endpoint; m.name = pin.label;
      this.wiring.add(m);
    }
    for (const w of wires) {
      const a = new THREE.Vector3(...w.a), b = new THREE.Vector3(...w.b);
      const lift = 12 + a.distanceTo(b) * 0.18;
      const mid = a.clone().add(b).multiplyScalar(0.5).add(new THREE.Vector3(0, 0, lift));
      const curve = new THREE.CatmullRomCurve3([a, a.clone().add(new THREE.Vector3(0, 0, lift * 0.6)), mid, b.clone().add(new THREE.Vector3(0, 0, lift * 0.6)), b]);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, w.highlight ? 0.9 : 0.6, 6), new THREE.MeshStandardMaterial({ color: w.colour, roughness: 0.6, emissive: w.highlight ? "#1f4fbf" : "#000000" }));
      tube.userData.wire = w.id;
      this.wiring.add(tube);
    }
    this.dirty = true;
  }
  /** The point on the floor (z = 0) under a screen position, in project millimetres, or null. */
  floorPointAt(clientX: number, clientY: number): [number, number] | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), this.camera);
    // The project's floor (z = 0) is three.js's y = 0 plane (the project is turned Z-up → Y-up).
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    return hit ? [Math.round(hit.x), Math.round(-hit.z)] : null;
  }
  /** Pin markers are shown (and clickable) only while wiring. */
  showPins(on: boolean) { for (const c of this.wiring.children) if (c.userData.endpoint) c.visible = on; this.dirty = true; }

  private arena: THREE.Group | null = null;
  /** The walled floor a robot drives on (side in mm), or none. With a line to follow, the floor is light and the line black; a goal is a green circle. */
  setArena(size: number | null, line = false, goal: Goal | null = null) {
    const spot = goal ? `${goal.x},${goal.y},${goal.r}` : "";
    if ((this.arena?.userData.size ?? null) === size && (!size || (this.arena?.userData.line === line && this.arena?.userData.goal === spot))) return;
    if (this.arena) { this.world.remove(this.arena); disposeTree(this.arena); this.arena = null; }
    if (size) {
      const g = new THREE.Group(); g.userData.size = size; g.userData.line = line; g.userData.goal = spot;
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ color: line ? "#c9ccd0" : "#3a4048", roughness: 0.95 })); floor.position.z = -0.6; g.add(floor);
      const lines = new THREE.GridHelper(size, Math.round(size / 100), line ? 0xb4b8be : 0x56606c, line ? 0xbdc1c6 : 0x474f59); lines.rotation.x = Math.PI / 2; lines.position.z = -0.4; g.add(lines);
      if (line) {
        // A flat ribbon along the same curve the line sensors read.
        const path = linePath(size), pos: number[] = [], idx: number[] = [], n = path.length;
        for (let i = 0; i < n; i++) { const [ax, ay] = path[(i + n - 1) % n], [bx, by] = path[(i + 1) % n], l = Math.hypot(bx - ax, by - ay), nx = (-(by - ay) / l) * (LINE_MM / 2), ny = ((bx - ax) / l) * (LINE_MM / 2), [x, y] = path[i]; pos.push(x + nx, y + ny, 0, x - nx, y - ny, 0); const a = 2 * i, b = 2 * ((i + 1) % n); idx.push(a, a + 1, b, b, a + 1, b + 1); }
        const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
        const tape = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: "#0c0c0e", side: THREE.DoubleSide })); tape.position.z = 0.4; g.add(tape);
      }
      if (goal) {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(goal.r, 64), new THREE.MeshBasicMaterial({ color: "#30a46c", transparent: true, opacity: 0.45 })); disc.position.set(goal.x, goal.y, 0.1); g.add(disc);
        const rim = new THREE.Mesh(new THREE.RingGeometry(goal.r - 6, goal.r, 64), new THREE.MeshBasicMaterial({ color: "#3dd68c" })); rim.position.set(goal.x, goal.y, 0.6); g.add(rim);
      }
      const wood = new THREE.MeshStandardMaterial({ color: "#b98b58", roughness: 0.8 });
      for (const [w, d, x, y] of [[20, size + 40, size / 2 + 10, 0], [20, size + 40, -size / 2 - 10, 0], [size, 20, 0, size / 2 + 10], [size, 20, 0, -size / 2 - 10]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, d, 100), wood); m.position.set(x, y, 50); g.add(m); }
      this.arena = g; this.world.add(g);
    }
    this.dirty = true;
  }
  /** Look at the whole arena from above one side. */
  frameArena() {
    const s = this.arena?.userData.size as number | undefined;
    if (!s) return;
    this.orbit.target.set(0, 0, 0); this.camera.position.set(0, s * 1.15, s * 1.05); this.orbit.update(); this.dirty = true;
  }

  private live: LiveScene | null = null;
  /** While a robot drives: where every body really is, each frame. Its wires travel with it. Null: back to the project. */
  setLive(s: LiveScene | null) {
    const was = this.live; this.live = s;
    if (s) this.applyLive();
    else if (was) {
      this.wiring.position.set(0, 0, 0); this.wiring.rotation.set(0, 0, 0);
      for (const [id, g] of this.bodies) { const b = this.bodyData.get(id); if (b) { g.position.set(...b.t.pos); g.rotation.set(deg(b.t.rot[0]), deg(b.t.rot[1]), deg(b.t.rot[2]), "ZYX"); } }
    }
    this.dirty = true;
  }
  private applyLive() {
    if (!this.live) return;
    const m = new THREE.Matrix4();
    for (const [id, pose] of this.live.poses) {
      const g = this.bodies.get(id), r = pose.r;
      if (!g) continue;
      m.set(r[0], r[1], r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1);
      g.quaternion.setFromRotationMatrix(m); g.position.set(...pose.t);
    }
    const q = motionPose(this.live.robot);
    this.wiring.position.set(...q.t); this.wiring.rotation.set(0, 0, this.live.robot.turn);
  }

  /** Replace the bodies shown (meshes are rebuilt only when their data object changes). */
  setBodies(list: ViewBody[]) {
    const keep = new Set(list.map((b) => b.id));
    for (const [id, g] of this.bodies) if (!keep.has(id)) { if (this.gizmo.object === g) this.gizmo.detach(); this.world.remove(g); disposeTree(g); this.bodies.delete(id); this.bodyData.delete(id); }
    for (const b of list) {
      const prev = this.bodyData.get(b.id);
      let g = this.bodies.get(b.id);
      if (!g || prev?.mesh !== b.mesh || prev?.size !== b.size || prev?.colour !== b.colour || prev?.clash !== b.clash || prev?.regions !== b.regions) {
        if (g) { if (this.gizmo.object === g) this.gizmo.detach(); this.world.remove(g); disposeTree(g); }
        g = this.buildBody(b);
        this.world.add(g);
        this.bodies.set(b.id, g);
      }
      this.bodyData.set(b.id, b);
      g.position.set(...b.t.pos);
      g.rotation.set(deg(b.t.rot[0]), deg(b.t.rot[1]), deg(b.t.rot[2]), "ZYX");   // same as toWorld(): about X first, then Y, then Z
    }
    this.applyExplode();
    this.applyLive();
    this.applyGuide();
    this.select(this.selected && this.bodies.has(this.selected) ? this.selected : null);
    this.dirty = true;
  }

  private buildBody(b: ViewBody) {
    const g = new THREE.Group();
    g.userData.bodyId = b.id;
    const mat = new THREE.MeshStandardMaterial({ color: b.clash ? "#e5484d" : b.colour, roughness: 0.55, metalness: 0.05, emissive: b.clash ? "#5a1010" : "#000000" });
    if (b.regions?.length && !b.clash) {
      for (const r of b.regions) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(r.mesh.positions, 3));
        geo.setIndex(new THREE.BufferAttribute(r.mesh.indices, 1));
        geo.computeVertexNormals();
        g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: r.colour, roughness: 0.55, metalness: 0.05 })));
      }
    } else if (b.mesh) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(b.mesh.positions, 3));
      geo.setIndex(new THREE.BufferAttribute(b.mesh.indices, 1));
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat); g.add(m);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: "#1f2933", transparent: true, opacity: 0.35 }));
      g.add(edges);
    } else if (b.model && !b.clash) {
      // The realistic part: modelled Y-up, so turned to the Workshop's Z-up frame.
      const pm = buildPart(b.model.kind as PartKind);
      pm.group.rotation.x = Math.PI / 2;
      pm.group.position.set(...b.model.offset);
      g.add(pm.group);
    } else if (b.size) {
      const [x, y, z] = b.size;
      const m = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), mat); m.position.set(x / 2, y / 2, z / 2); g.add(m);
      const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(x, y, z)), new THREE.LineBasicMaterial({ color: "#111" }));
      outline.position.set(x / 2, y / 2, z / 2);   // Object3D.position is read-only: set it, never assign it
      g.add(outline);
    }
    for (const h of b.holes ?? []) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(h.d / 2 + 0.6, 0.35, 8, 24), new THREE.MeshBasicMaterial({ color: "#f5a623" }));
      ring.position.set(...h.at); g.add(ring);
    }
    return g;
  }

  select(id: string | null) {
    this.selected = id;
    const g = id ? this.bodies.get(id) : null;
    if (g) this.gizmo.attach(g); else this.gizmo.detach();
    this.dirty = true;
  }
  setGizmoMode(mode: "translate" | "rotate") { this.gizmo.setMode(mode); this.dirty = true; }

  /** Moves bodies away from where they really are (exploded view, a part dropping in during a guide step). */
  setOffsets(o: Map<string, [number, number, number]>) { this.offsets = o; this.applyExplode(); }
  private applyExplode() {
    for (const b of this.bodyData.values()) {
      const g = this.bodies.get(b.id);
      if (!g) continue;
      const o = this.offsets.get(b.id) ?? [0, 0, 0];
      g.position.set(b.t.pos[0] + o[0], b.t.pos[1] + o[1], b.t.pos[2] + o[2]);
    }
    this.gizmo.enabled = !this.guide && ![...this.offsets.values()].some((o) => o[0] || o[1] || o[2]);
    this.dirty = true;
  }
  setGuide(g: { show: Set<string>; current: Set<string> } | null) { this.guide = g; this.applyGuide(); this.applyExplode(); }
  private applyGuide() {
    for (const [id, g] of this.bodies) {
      g.visible = !this.hidden.has(id) && (!this.guide || this.guide.show.has(id));
      const lit = !!this.guide?.current.has(id);
      g.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (!m || !("emissive" in m) || !m.emissive) return;
        if (m.userData.baseEmissive === undefined) m.userData.baseEmissive = m.emissive.getHex();
        m.emissive.setHex(lit ? 0x1d4ed8 : m.userData.baseEmissive);
      });
    }
    this.dirty = true;
  }

  frame() {
    const box = new THREE.Box3();
    for (const g of this.bodies.values()) box.expandByObject(g);
    if (!this.toolpath.children.length && box.isEmpty()) box.set(new THREE.Vector3(-100, -100, 0), new THREE.Vector3(100, 100, 50));
    if (this.toolpath.children.length) box.expandByObject(this.toolpath);
    const c = box.getCenter(new THREE.Vector3()), r = Math.max(60, box.getSize(new THREE.Vector3()).length());
    this.orbit.target.copy(c);
    this.camera.position.set(c.x + r * 0.8, c.y + r * 0.7, c.z + r * 0.9);
    this.orbit.update(); this.dirty = true;
  }

  // ───────────── printing view: the G-code's moves, drawn up to the current one ─────────────
  private moves: Move[] = [];
  private drawn = { upTo: -1, seg: 0, prev: { x: 0, y: 0, z: 0 } };
  private printed: THREE.LineSegments | null = null;
  private bedMesh: THREE.Mesh | null = null;
  showPrint(moves: Move[], bed: [number, number]) {
    this.clearPrint();
    this.moves = moves;
    this.drawn = { upTo: -1, seg: 0, prev: { x: 0, y: 0, z: 0 } };
    this.bedMesh = new THREE.Mesh(new THREE.BoxGeometry(bed[0], bed[1], 2), new THREE.MeshStandardMaterial({ color: "#2f3540", roughness: 0.8 }));
    this.bedMesh.position.set(bed[0] / 2, bed[1] / 2, -1);
    this.toolpath.add(this.bedMesh);
    const geo = new THREE.BufferGeometry();
    const extr = moves.filter((m) => m.extrude).length;
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(extr * 6), 3));
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(extr * 6), 3));
    geo.setDrawRange(0, 0);
    this.printed = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true }));
    this.toolpath.add(this.printed);
    this.nozzle.visible = true;
    this.frame();
  }
  /** Show the deposited plastic up to move `index` (inclusive) and park the nozzle there. */
  printTo(index: number) {
    if (!this.printed) return;
    const pos = this.printed.geometry.getAttribute("position") as THREE.BufferAttribute;
    const col = this.printed.geometry.getAttribute("color") as THREE.BufferAttribute;
    // Incremental: continue from where the last call stopped (start again only when going back).
    if (index < this.drawn.upTo) this.drawn = { upTo: -1, seg: 0, prev: { x: 0, y: 0, z: 0 } };
    let { seg, prev } = this.drawn;
    const colours: Record<string, [number, number, number]> = { "wall-outer": [0.9, 0.35, 0.2], "wall-inner": [0.95, 0.6, 0.2], skin: [0.95, 0.8, 0.25], infill: [0.85, 0.55, 0.15], support: [0.55, 0.6, 0.7] };
    for (let i = this.drawn.upTo + 1; i <= index && i < this.moves.length; i++) {
      const m = this.moves[i];
      if (m.extrude) {
        pos.setXYZ(seg * 2, prev.x, prev.y, prev.z); pos.setXYZ(seg * 2 + 1, m.x, m.y, m.z);
        const c = colours[m.type] ?? [0.9, 0.5, 0.2];
        col.setXYZ(seg * 2, ...c); col.setXYZ(seg * 2 + 1, ...c);
        seg++;
      }
      prev = m;
    }
    this.drawn = { upTo: Math.min(index, this.moves.length - 1), seg, prev };
    pos.needsUpdate = true; col.needsUpdate = true;
    this.printed.geometry.setDrawRange(0, seg * 2);
    const at = this.moves[Math.min(index, this.moves.length - 1)];
    if (at) this.nozzle.position.set(at.x, at.y, at.z + 4);
    this.dirty = true;
  }
  clearPrint() {
    for (const c of [...this.toolpath.children]) { this.toolpath.remove(c); disposeTree(c); }
    this.printed = null; this.bedMesh = null; this.moves = []; this.nozzle.visible = false; this.dirty = true;
  }

  snapshot() { this.renderer.render(this.scene, this.camera); return this.renderer.domElement.toDataURL("image/png"); }
  /** The current view as a JPEG (the printed assembly guide's pictures). */
  picture() { this.renderer.render(this.scene, this.camera); return this.renderer.domElement.toDataURL("image/jpeg", 0.85); }
  /** A small JPEG of the current view (about 8 kB), for the parts library. */
  thumbnail(w = 160, h = 120) {
    this.renderer.render(this.scene, this.camera);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d")!.drawImage(this.renderer.domElement, 0, 0, w, h);
    return c.toDataURL("image/jpeg", 0.7);
  }
  dispose() {
    cancelAnimationFrame(this.raf); this.ro.disconnect(); this.orbit.dispose(); this.gizmo.dispose();
    disposeTree(this.scene); this.renderer.dispose(); this.renderer.domElement.remove();
  }
}
const round = (v: number) => Math.round(v * 100) / 100;
