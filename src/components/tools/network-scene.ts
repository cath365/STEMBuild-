// Network lab in 3D: the same Net the simulator uses, drawn as real equipment on a desk.
// Each interface is an RJ45 jack; each link is a patch cable plugged into exactly those two ports.
// Pings animate along the path the forwarding engine reports (and stop where it fails).
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { box, clearGroup, cyl, disposeTree, lowPowerGraphics, mat, textTexture } from "@/components/three/primitives";
import type { Device, Endpoint, Net } from "@/lib/equipment/network";

const MM_PER_PX = 2.2; // the 640 × 380 topology canvas becomes a ~1.4 × 0.84 m desk
export type NetEvents = { selectDevice: (id: string) => void; clickPort: (e: Endpoint) => void; hover: (label: string) => void };
export type NetProps = { net: Net; selected: string; pendingPort: Endpoint | null; storm: boolean; labels: boolean };

/** Physical size of each kind of equipment (mm): width, height, depth. */
const SIZE: Record<Device["kind"], [number, number, number]> = { router: [300, 44, 220], switch: [440, 44, 200], pc: [175, 360, 380], server: [440, 88, 500] };
const BODY: Record<Device["kind"], string> = { router: "#2d3540", switch: "#3a4049", pc: "#1f2328", server: "#262b31" };

type PortInfo = { dev: string; iface: string; pos: THREE.Vector3; led: THREE.MeshStandardMaterial };

export class NetworkScene {
  private renderer: THREE.WebGLRenderer;
  private labels: CSS2DRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 10, 20000);
  private controls: OrbitControls;
  private world = new THREE.Group();
  private overlay = new THREE.Group();
  private ports: PortInfo[] = [];
  private portMeshes: THREE.Mesh[] = [];
  private deviceGroups = new Map<string, THREE.Group>();
  private props: NetProps | null = null;
  private key = "";
  private dirty = true;
  private packet: { path: THREE.Vector3[]; t0: number; ok: boolean; mesh: THREE.Mesh } | null = null;
  private ray = new THREE.Raycaster();
  private resize: ResizeObserver;
  private disposed = false;
  private downAt: { x: number; y: number } | null = null;
  readonly lowPower = lowPowerGraphics();

  constructor(private container: HTMLElement, private events: NetEvents) {
    this.renderer = new THREE.WebGLRenderer({ antialias: !this.lowPower });
    this.renderer.setPixelRatio(this.lowPower ? 1 : Math.min(window.devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = !this.lowPower;
    container.appendChild(this.renderer.domElement);
    this.labels = new CSS2DRenderer();
    this.labels.domElement.className = "bench-labels";
    container.appendChild(this.labels.domElement);
    this.scene.background = new THREE.Color("#dfe5eb");
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.addEventListener("change", () => { this.dirty = true; });
    const sun = new THREE.DirectionalLight("#ffffff", 2.2);
    sun.position.set(400, 1400, 900); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera as THREE.OrthographicCamera; sc.left = -1200; sc.right = 1200; sc.top = 1200; sc.bottom = -1200; sc.far = 4000;
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#8796a5", 1.3), sun);
    const desk = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: "#b98f62", roughness: 0.75 }));
    desk.rotation.x = -Math.PI / 2; desk.receiveShadow = true;
    this.scene.add(desk, this.world, this.overlay);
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
    this.labels.domElement.remove();
  }

  private fit() {
    const w = Math.max(1, this.container.clientWidth), h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%"; this.renderer.domElement.style.height = "100%";
    this.labels.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  frame() {
    const b = new THREE.Box3().setFromObject(this.world);
    const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    const L = Math.max(s.x, s.z, 600) * Math.max(1, 1.3 / (this.camera.aspect || 1.5));
    this.controls.target.set(c.x, 0, c.z);
    this.camera.position.set(c.x + L * 0.1, L * 0.95, c.z + L * 1.05);
    this.dirty = true;
  }

  update(p: NetProps) {
    const first = !this.props;
    this.props = p;
    const key = JSON.stringify([p.net.devices.map((d) => [d.id, d.kind, d.x, d.y, d.label, d.ifaces.map((i) => i.name)]), p.net.links, p.storm, p.labels]);
    if (key !== this.key) { this.build(p); this.key = key; }
    this.paintOverlay(p);
    if (first) this.frame();
  }

  private devicePos(d: Device) { return new THREE.Vector3((d.x - 320) * MM_PER_PX, 0, (d.y - 190) * MM_PER_PX); }

  private build(p: NetProps) {
    for (const g of this.deviceGroups.values()) { this.world.remove(g); disposeTree(g); }
    for (const c of [...this.world.children]) { this.world.remove(c); disposeTree(c); }
    this.deviceGroups.clear(); this.ports = []; this.portMeshes = [];
    const linked = (dev: string, iface: string) => p.net.links.some((l) => (l.a.dev === dev && l.a.iface === iface) || (l.b.dev === dev && l.b.iface === iface));
    for (const d of p.net.devices) {
      const [w, h, depth] = SIZE[d.kind];
      const g = new THREE.Group();
      g.position.copy(this.devicePos(d));
      g.userData.device = d.id;
      const body = mat(BODY[d.kind], { rough: 0.45, metal: 0.25 });
      g.add(box(w, h, depth, body));
      if (d.kind === "pc") { g.add(box(w * 0.9, 20, 4, mat("#2b3138"), 0, h - 60, depth / 2 + 1)); g.add(cyl(9, 2, mat("#3a4049"), 0, h - 110, depth / 2 + 1, "z")); }
      if (d.kind === "server") for (let i = 0; i < 6; i++) g.add(box(60, 30, 3, mat("#4a5059"), -w / 2 + 50 + i * 68, 30, depth / 2 + 1));
      if (d.kind === "router" || d.kind === "switch" || d.kind === "server") for (const s of [-1, 1]) g.add(box(18, h, 3, mat("#9aa3ad", { metal: 0.6 }), s * (w / 2 + 9), 0, depth / 2 - 1.5));
      // Name plate on the front.
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(w * 0.4, 140), 14), new THREE.MeshBasicMaterial({ map: textTexture([d.label], 512, 52, { fg: "#e8edf2", align: "left" }), transparent: true }));
      plate.position.set(-w / 2 + Math.min(w * 0.4, 140) / 2 + 8, d.kind === "pc" ? h - 24 : h - 10, depth / 2 + 0.6);
      g.add(plate);
      // Power LED.
      g.add(box(4, 3, 1, mat("#1a3d1a", { emissive: "#36d058" }), w / 2 - 14, h - 10, depth / 2 + 0.5));
      // RJ45 jacks, one per interface, labelled with the real interface name.
      const n = d.ifaces.length;
      const pitch = 16, startX = d.kind === "pc" ? 0 : w / 2 - 30 - (n - 1) * pitch;
      d.ifaces.forEach((iface, i) => {
        const x = d.kind === "pc" ? 0 : startX + i * pitch, y = d.kind === "pc" ? 40 : h / 2 - 2, z = depth / 2 + 0.2;
        const jack = new THREE.Group();
        jack.position.set(x, y, z);
        jack.add(box(14, 12.5, 2, mat("#c8ccd2", { metal: 0.8, rough: 0.3 }), 0, -6.25, 0), box(11.5, 9.5, 2.4, mat("#050607"), 0, -4.75, 0.1));
        const led = mat("#152515", { emissive: "#000000" });
        jack.add(box(3, 2, 0.6, led, -4, 7, 1));
        g.add(jack);
        const world = g.position.clone().add(new THREE.Vector3(x, y, z));
        this.ports.push({ dev: d.id, iface: iface.name, pos: world, led });
        const hit = new THREE.Mesh(new THREE.BoxGeometry(15, 15, 10), new THREE.MeshBasicMaterial({ visible: false }));
        hit.position.copy(world); hit.userData.port = { dev: d.id, iface: iface.name };
        this.portMeshes.push(hit);
        this.world.add(hit);
        const on = linked(d.id, iface.name);
        led.emissive.set(on ? (p.storm && d.kind === "switch" ? "#ffb020" : "#36d058") : "#000000");
        led.emissiveIntensity = on ? 1.4 : 0;
        if (p.labels) { const el = document.createElement("div"); el.className = "bench-label"; el.textContent = iface.name; const o = new CSS2DObject(el); o.position.set(x, y + 14, z + 2); g.add(o); }
      });
      g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.deviceGroups.set(d.id, g);
      this.world.add(g);
    }
    // Patch cables: RJ45 plugs in the two ports, the cable sagging between them.
    const colours = ["#1f6fd1", "#e4b100", "#d9534f", "#2e8b57", "#7e3fb8"];
    p.net.links.forEach((l, i) => {
      const a = this.ports.find((x) => x.dev === l.a.dev && x.iface === l.a.iface), b = this.ports.find((x) => x.dev === l.b.dev && x.iface === l.b.iface);
      if (!a || !b) return;
      const out = (v: THREE.Vector3) => v.clone().add(new THREE.Vector3(0, -5, 24));
      const mid = a.pos.clone().lerp(b.pos, 0.5); mid.y = 4; mid.z += 120 + (i % 4) * 25;
      const curve = new THREE.CatmullRomCurve3([out(a.pos), out(a.pos).add(new THREE.Vector3(0, -10, 50)), mid, out(b.pos).add(new THREE.Vector3(0, -10, 50)), out(b.pos)]);
      const colour = colours[i % colours.length];
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 2.6, 8, false), mat(colour, { rough: 0.5 }));
      tube.castShadow = true;
      tube.userData.curve = curve;
      for (const end of [a.pos, b.pos]) { const plug = box(11.6, 8, 22, new THREE.MeshPhysicalMaterial({ color: "#dfe7ee", transparent: true, opacity: 0.75, roughness: 0.2 }), end.x, end.y - 9, end.z + 11); tube.add(plug); }
      tube.userData.link = l.id;
      this.world.add(tube);
    });
    this.dirty = true;
  }

  private paintOverlay(p: NetProps) {
    clearGroup(this.overlay);
    const sel = this.deviceGroups.get(p.selected);
    if (sel) this.overlay.add(new THREE.Box3Helper(new THREE.Box3().setFromObject(sel).expandByScalar(6), "#f59e0b"));
    if (p.pendingPort) {
      const port = this.ports.find((x) => x.dev === p.pendingPort!.dev && x.iface === p.pendingPort!.iface);
      if (port) { const r = new THREE.Mesh(new THREE.TorusGeometry(11, 1.6, 8, 24), new THREE.MeshBasicMaterial({ color: "#0172e5", depthTest: false })); r.position.copy(port.pos).add(new THREE.Vector3(0, -5, 3)); this.overlay.add(r); }
    }
    this.dirty = true;
  }

  /**
   * Animate a ping. `hopDevices` is the device sequence the forwarding engine reported (source,
   * routers, destination); the packet follows the cables between consecutive devices.
   */
  animatePacket(hopDevices: string[], ok: boolean) {
    const net = this.props?.net;
    if (!net || hopDevices.length < 1) return;
    const devices: string[] = [];
    for (let i = 0; i + 1 < hopDevices.length; i++) {
      const seg = this.cablePath(net, hopDevices[i], hopDevices[i + 1]);
      devices.push(...(i === 0 ? seg : seg.slice(1)));
    }
    if (hopDevices.length === 1) devices.push(hopDevices[0]);
    const pts = devices.map((id) => { const d = net.devices.find((x) => x.id === id)!; const v = this.devicePos(d); v.y = SIZE[d.kind][1] + 30; return v; });
    if (!pts.length) return;
    if (this.packet) { this.overlay.remove(this.packet.mesh); disposeTree(this.packet.mesh); }
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 12), new THREE.MeshBasicMaterial({ color: ok ? "#22c55e" : "#ef4444" }));
    this.overlay.add(mesh);
    this.packet = { path: pts, t0: performance.now(), ok, mesh };
  }

  /** Layer-1 path (devices) between two devices over the cables, breadth-first. */
  private cablePath(net: Net, from: string, to: string) {
    const prev = new Map<string, string | null>([[from, null]]);
    const queue = [from];
    while (queue.length) {
      const cur = queue.shift()!;
      if (cur === to) break;
      for (const l of net.links) {
        const nxt = l.a.dev === cur ? l.b.dev : l.b.dev === cur ? l.a.dev : null;
        if (nxt && !prev.has(nxt)) { prev.set(nxt, cur); queue.push(nxt); }
      }
    }
    if (!prev.has(to)) return [from];
    const path: string[] = [];
    for (let c: string | null = to; c; c = prev.get(c) ?? null) path.unshift(c);
    return path;
  }

  /** Where a port is on screen (client px), for tests. */
  portPoint(dev: string, iface: string) {
    const p = this.ports.find((x) => x.dev === dev && x.iface === iface);
    if (!p) return null;
    const v = p.pos.clone().project(this.camera), r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  private tick = (now: number) => {
    if (this.disposed) return;
    let moving = this.controls.update();
    if (this.packet) {
      const { path, t0, mesh } = this.packet;
      const per = 450, k = (now - t0) / per;
      const i = Math.min(path.length - 1, Math.floor(k)), f = Math.min(1, k - i);
      mesh.position.copy(i + 1 < path.length ? path[i].clone().lerp(path[i + 1], f) : path[path.length - 1]);
      moving = true;
      if (k > path.length + 1.5) { this.overlay.remove(mesh); disposeTree(mesh); this.packet = null; this.dirty = true; }
    }
    if (!moving && !this.dirty) return;
    this.dirty = false;
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  };

  private rayFrom(ev: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), this.camera);
  }
  private pick(ev: PointerEvent): { port?: Endpoint; device?: string } {
    this.rayFrom(ev);
    const port = this.ray.intersectObjects(this.portMeshes, false).sort((a, b) => this.ray.ray.distanceToPoint(a.object.position) - this.ray.ray.distanceToPoint(b.object.position))[0];
    if (port) return { port: port.object.userData.port as Endpoint };
    for (const h of this.ray.intersectObjects([...this.deviceGroups.values()], true)) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.device) o = o.parent;
      if (o) return { device: o.userData.device as string };
    }
    return {};
  }
  private onMove = (ev: PointerEvent) => {
    const t = this.pick(ev);
    const d = this.props?.net.devices.find((x) => x.id === (t.port?.dev ?? t.device));
    this.renderer.domElement.style.cursor = t.port ? "crosshair" : t.device ? "pointer" : "";
    this.events.hover(t.port ? `${d?.label} · port ${t.port.iface}. Click it, then another port, to patch a cable.` : d ? `${d.label} (${d.kind})` : "");
  };
  private onDown = (ev: PointerEvent) => { this.downAt = { x: ev.clientX, y: ev.clientY }; };
  private onUp = (ev: PointerEvent) => {
    const d = this.downAt; this.downAt = null;
    if (!d || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 6) return;
    const t = this.pick(ev);
    if (t.port) this.events.clickPort(t.port);
    else if (t.device) this.events.selectDevice(t.device);
  };
}
