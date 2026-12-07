// The 3D assembly bench: a robot kit laid out on a cutting mat. The learner picks the next part from
// the tray and brings it over the chassis (it only seats where its holes line up), fits each standoff,
// screw, bolt and nut, pushes the wheels onto the shafts, turns the chassis over for the parts that go
// underneath, then plugs jumper wires onto the pins. Everything is in millimetres.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { buildRobot, type BuiltItem, type BuiltRobot, type Fastener } from "@/lib/parts3d/assembly";
import { cable, cableColourFor, createStudio, type V3 } from "@/lib/parts3d/index";
import { PLATE_Y, TOP, armPivots, type RobotLayout } from "@/lib/parts3d/robot-layout";
import type { ArenaScene, DriveFrame3D } from "./drive-bus";

export type BenchState = {
  placed: string[];
  next: string | null;
  wires: { a: string; b: string }[];
  /** Pins that take part in the wiring (endpoint "item:pin"), and the ones to highlight. */
  endpoints: string[];
  pending: string | null;
  hint: { a: string; b: string } | null;
  wiring: boolean;
};
export type BenchEvents = {
  placed: (id: string) => void;
  pin: (endpoint: string) => void;
  message: (text: string) => void;
  hover: (h: { x: number; y: number; text: string } | null) => void;
  view: (v: "top" | "under") => void;
  progress: (p: { done: number; total: number; stage: string }) => void;
  /** Name tags for the loose parts on the mat (screen positions). */
  labels: (l: { id: string; text: string; x: number; y: number }[]) => void;
};
export type Bench = { sync: (s: BenchState) => void; setView: (v: "top" | "under") => void; resetCamera: () => void; zoom: (factor: number) => void; highlight: (id: string | null) => void; drive: (f: DriveFrame3D | null) => void; dispose: () => void };

type Tween = { obj: THREE.Object3D; from: THREE.Vector3; to: THREE.Vector3; t0: number; dur: number; spin?: { axis: THREE.Vector3; turns: number; base: THREE.Quaternion }; done?: () => void };
const v3 = (a: V3) => new THREE.Vector3(...a);
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

export function createBench(host: HTMLElement, layout: RobotLayout, names: (id: string) => string, ev: BenchEvents, o: { lowPower?: boolean } = {}): Bench {
  const canvas = document.createElement("canvas");
  canvas.className = "rbench-canvas";
  canvas.setAttribute("aria-hidden", "true");
  host.appendChild(canvas);
  const studio = createStudio(canvas, { lowPower: o.lowPower });
  const { scene, camera, renderer } = studio;
  studio.bench.scale.set(3, 3, 1);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.12;
  controls.minDistance = 120; controls.maxDistance = 1100;
  const HOME = { cam: new THREE.Vector3(-150, 250, -330), target: new THREE.Vector3(110, 30, -10) };
  controls.target.copy(HOME.target);
  camera.position.copy(HOME.cam);
  controls.update();

  const robot: BuiltRobot = buildRobot(layout);
  // The chassis plate is the first part placed.
  const chassis = robot.items.find((b) => b.item.id === "chassis");
  if (robot.plate && chassis) chassis.objects.push(robot.plate.group);
  else if (robot.plate) scene.add(robot.plate.group);
  const byId = new Map(robot.items.map((b) => [b.item.id, b]));
  const order = layout.items.map((i) => i.id);

  // Final poses of every object, so they can be moved to the tray and back.
  const home = new Map<THREE.Object3D, { p: THREE.Vector3; q: THREE.Quaternion }>();
  for (const b of robot.items) {
    for (const ob of b.objects) home.set(ob, { p: ob.position.clone(), q: ob.quaternion.clone() });
    for (const f of b.fasteners) if (f.kind !== "wheel") home.set(f.object, { p: f.object.position.clone(), q: f.object.quaternion.clone() });
  }
  const trayGroup = new THREE.Group(); scene.add(trayGroup);
  const fixGroup = new THREE.Group(); scene.add(fixGroup);
  const markerGroup = new THREE.Group(); scene.add(markerGroup);
  const wireGroup = new THREE.Group(); scene.add(wireGroup);

  // ---------- state ----------
  let state: BenchState = { placed: [], next: null, wires: [], endpoints: [], pending: null, hint: null, wiring: false };
  let current: BuiltItem | null = null;
  let stage: "before" | "place" | "after" = "before";
  const done = new Set<string>();
  const tweens: Tween[] = [];
  let view: "top" | "under" = "top";
  let carried: { item: BuiltItem; start: THREE.Vector3; offset: THREE.Vector3; snapped: boolean; moved: boolean } | null = null;

  const isPlaced = (id: string) => state.placed.includes(id);
  const bodyObjects = (b: BuiltItem) => b.objects.filter((_, i) => b.item.models[i]?.kind !== "wheel");
  const wheelObjects = (b: BuiltItem) => b.objects.filter((_, i) => b.item.models[i]?.kind === "wheel");
  const primary = (b: BuiltItem, before: boolean) => b.fasteners.filter((f) => f.before === before && !f.follows);

  function toHome(ob: THREE.Object3D) { const h = home.get(ob); if (h) { ob.position.copy(h.p); ob.quaternion.copy(h.q); } }

  /** Put every object where the current state says it is. */
  function layoutScene() {
    trayGroup.clear(); fixGroup.clear();
    // Shelf-pack the loose parts on the mat to the right of the robot, in build order.
    let cx = 120, cz = -170, rowDepth = 0;
    const traySlot = (ob: THREE.Object3D) => {
      toHome(ob);
      const box = new THREE.Box3().setFromObject(ob), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
      if (cx + sz.x > 560) { cx = 120; cz += rowDepth + 22; rowDepth = 0; }
      ob.position.add(new THREE.Vector3(cx + sz.x / 2 - c.x, -box.min.y, cz + sz.z / 2 - c.z));
      cx += sz.x + 22; rowDepth = Math.max(rowDepth, sz.z);
      trayGroup.add(ob);
    };
    for (const id of order) {
      const b = byId.get(id)!;
      const placedNow = isPlaced(id);
      const isCur = current === b;
      for (const ob of bodyObjects(b)) {
        if (placedNow || (isCur && stage === "after")) { toHome(ob); scene.add(ob); }
        else if (isCur && carried) scene.add(ob);
        else traySlot(ob);
      }
      for (const ob of wheelObjects(b)) {
        const f = b.fasteners.find((x) => x.object === ob)!;
        if (placedNow || (isCur && done.has(f.id))) { toHome(ob); scene.add(ob); } else traySlot(ob);
      }
      for (const f of b.fasteners) {
        if (f.kind === "wheel") continue;
        const shown = placedNow || (isCur && done.has(f.id));
        if (shown) { toHome(f.object); fixGroup.add(f.object); }
      }
    }
    refreshMarkers();
  }

  // ---------- markers ----------
  const ringGeo = new THREE.TorusGeometry(3.4, 0.55, 10, 32);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x4cc2ff, transparent: true, opacity: 0.95, depthTest: false });
  const nextMat = new THREE.MeshBasicMaterial({ color: 0x3ddc84, transparent: true, opacity: 0.95, depthTest: false });
  const pendMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 1, depthTest: false });
  const pinMat = new THREE.MeshBasicMaterial({ color: 0xd7dde6, transparent: true, opacity: 0.55, depthTest: false });
  const pinGeo = new THREE.SphereGeometry(1.5, 16, 10);
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0x4cc2ff, transparent: true, opacity: 0.16, depthWrite: false });
  let ghost: THREE.Group | null = null;

  const hitGeo = new THREE.CircleGeometry(6, 20);
  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  function marker(seat: V3, axis: V3, data: Record<string, unknown>) {
    const m = new THREE.Mesh(ringGeo, ringMat);
    // A larger, invisible disc makes the ring easy to click.
    const hit = new THREE.Mesh(hitGeo, hitMat); hit.userData = data; m.add(hit);
    m.position.copy(v3(seat));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v3(axis).normalize());
    m.renderOrder = 10;
    m.userData = data;
    markerGroup.add(m);
    return m;
  }

  function refreshMarkers() {
    dirty = true;
    markerGroup.clear();
    if (ghost) { scene.remove(ghost); ghost = null; }
    if (state.wiring) { pinMarkers(); return; }
    if (!current) return;
    const b = current;
    if (stage === "before") for (const f of primary(b, true)) if (!done.has(f.id)) marker(f.seat, f.axis, { fastener: f.id });
    if (stage === "after") for (const f of primary(b, false)) if (!done.has(f.id)) marker(f.seat, f.axis, { fastener: f.id });
    if (stage === "place" && bodyObjects(b).length) {
      // A see-through outline where the part goes.
      ghost = new THREE.Group();
      for (const ob of bodyObjects(b)) {
        const h = home.get(ob)!;
        const g = ob.clone(true); g.position.copy(h.p); g.quaternion.copy(h.q);
        g.traverse((x) => { const mm = x as THREE.Mesh; if (mm.isMesh) { mm.material = ghostMat; mm.castShadow = false; mm.userData = { ghost: b.item.id }; } });
        ghost.add(g);
      }
      scene.add(ghost);
    }
  }

  function pinMarkers() {
    for (const e of state.endpoints) {
      const c = connector(e);
      if (!c) continue;
      const isNext = !!state.hint && (state.hint.a === e || state.hint.b === e);
      const m = new THREE.Mesh(pinGeo, state.pending === e ? pendMat : isNext ? nextMat : pinMat);
      m.position.copy(v3(c.at)).addScaledVector(v3(c.dir), 1.5);
      m.renderOrder = 10;
      m.userData = { pin: e };
      if (isNext || state.pending === e) m.scale.setScalar(1.6);
      markerGroup.add(m);
    }
  }
  function connector(endpoint: string) {
    const i = endpoint.indexOf(":");
    return byId.get(endpoint.slice(0, i))?.pins[endpoint.slice(i + 1)];
  }

  function drawWires() {
    dirty = true;
    wireGroup.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    wireGroup.clear();
    state.wires.forEach((w, i) => {
      const a = connector(w.a), b = connector(w.b);
      if (!a || !b) return;
      wireGroup.add(cable(a, b, cableColourFor(w.a.split(":")[1], w.b.split(":")[1], i)));
    });
  }

  // ---------- steps ----------
  function beginCurrent() {
    done.clear();
    carried = null;
    if (!current) { stage = "after"; layoutScene(); report(); return; }
    stage = primary(current, true).length ? "before" : bodyObjects(current).length ? "place" : "after";
    const wantView = current.item.side === "under" ? "under" : "top";
    if (wantView !== view) setView(wantView);
    layoutScene();
    if (!bodyObjects(current).length && !current.fasteners.length) { const id = current.item.id; window.setTimeout(() => ev.placed(id), 0); return; }
    report();
  }
  function report() {
    if (state.wiring) { ev.progress({ done: state.wires.length, total: 0, stage: "wire" }); return; }
    if (!current) { ev.progress({ done: 0, total: 0, stage: "done" }); return; }
    const all = [...primary(current, true), ...primary(current, false)];
    const text = stage === "before" ? `Fit the ${primary(current, true).some((f) => f.kind === "tape") ? "foam tape" : "standoffs"}: click each glowing ring.`
      : stage === "place" ? `Bring the ${names(current.item.id).toLowerCase()} over its outline: drag it from the tray, or click it.`
      : primary(current, false).some((f) => f.kind === "wheel") && !primary(current, false).filter((f) => f.kind === "wheel").every((f) => done.has(f.id)) && primary(current, false).filter((f) => f.kind !== "wheel").every((f) => done.has(f.id))
        ? "Push each wheel onto its shaft: click the glowing ring on the shaft."
        : `Fix it: click each glowing ring to drive the ${current.fasteners.some((f) => f.kind === "bolt") ? "bolts" : "screws"} in.`;
    ev.progress({ done: all.filter((f) => done.has(f.id)).length, total: all.length, stage: text });
  }

  function fit(f: Fastener) {
    if (done.has(f.id) || !current) return;
    done.add(f.id);
    const partners = current.fasteners.filter((x) => x.follows === f.id);
    for (const x of [f, ...partners]) { done.add(x.id); animateIn(x); }
    refreshMarkers();
    const before = primary(current, true), after = primary(current, false);
    if (stage === "before" && before.every((x) => done.has(x.id))) { stage = bodyObjects(current).length ? "place" : "after"; window.setTimeout(() => { refreshMarkers(); report(); }, 420); }
    else if (stage === "after" && after.every((x) => done.has(x.id))) {
      const id = current.item.id;
      window.setTimeout(() => ev.placed(id), 850);
    }
    report();
  }
  function animateIn(f: Fastener) {
    const ob = f.object;
    const now = performance.now();
    if (f.kind === "wheel") {
      // Fly from the tray to just off the shaft, then push on.
      const h = home.get(ob) ?? { p: ob.position.clone(), q: ob.quaternion.clone() };
      void h;
      const start = v3(f.at).addScaledVector(v3(f.axis), -f.travel);
      const fromTray = ob.position.clone();
      scene.add(ob);
      ob.quaternion.copy(home.get(ob)?.q ?? ob.quaternion);
      tweens.push({ obj: ob, from: fromTray, to: start, t0: now, dur: 450 });
      tweens.push({ obj: ob, from: start, to: v3(f.at), t0: now + 470, dur: 380 });
      return;
    }
    toHome(ob);
    fixGroup.add(ob);
    const to = ob.position.clone();
    const from = to.clone().addScaledVector(v3(f.axis), -f.travel);
    ob.position.copy(from);
    const spin = f.kind === "screw" || f.kind === "bolt" || f.kind === "standoff" ? { axis: v3(f.axis).normalize(), turns: f.kind === "bolt" ? 5 : 3, base: ob.quaternion.clone() } : undefined;
    tweens.push({ obj: ob, from, to, t0: now + (f.follows ? 150 : 0), dur: f.kind === "bolt" ? 700 : 520, spin });
  }

  function placeCurrent(fromCarry = false) {
    if (!current || stage !== "place") return;
    const objs = bodyObjects(current);
    const now = performance.now();
    for (const ob of objs) {
      const h = home.get(ob)!;
      const from = ob.position.clone();
      if (!fromCarry) { from.copy(h.p).add(new THREE.Vector3(0, current.item.side === "under" ? -60 : 60, 0)); }
      ob.quaternion.copy(h.q); scene.add(ob);
      ob.position.copy(from);
      tweens.push({ obj: ob, from, to: h.p.clone(), t0: now, dur: 480 });
    }
    stage = "after";
    carried = null;
    window.setTimeout(() => {
      if (current && primary(current, false).length === 0) ev.placed(current.item.id);
      refreshMarkers(); report();
    }, 500);
    if (ghost) { scene.remove(ghost); ghost = null; }
    ev.message(`${names(current.item.id)} seated: the holes line up.`);
    report();
  }

  // ---------- pointer ----------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pick(e: PointerEvent, objs: THREE.Object3D[]) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects(objs, true)[0] ?? null;
  }
  function itemOf(o: THREE.Object3D | null): BuiltItem | null {
    for (let x = o; x; x = x.parent) for (const b of robot.items) if (b.objects.includes(x)) return b;
    return null;
  }
  function planeHit(e: PointerEvent, y: number) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const p = new THREE.Vector3();
    return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), p) ? p : null;
  }
  const targetCentre = (b: BuiltItem) => { const box = new THREE.Box3(); bodyObjects(b).forEach((ob) => box.expandByPoint(home.get(ob)!.p)); return box.getCenter(new THREE.Vector3()); };

  function onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    if (state.wiring) return;
    // Rings first: they sit on the surfaces of the parts they fasten.
    const hit = pick(e, [markerGroup]) ?? pick(e, [trayGroup, ...(ghost ? [ghost] : []), ...(current ? bodyObjects(current) : [])]);
    if (!hit) return;
    const f = hit.object.userData.fastener as string | undefined;
    if (f) { const fx = current?.fasteners.find((x) => x.id === f); if (fx) { e.preventDefault(); fit(fx); } return; }
    if (hit.object.userData.ghost && current && stage === "place") { e.preventDefault(); placeCurrent(); return; }
    const b = itemOf(hit.object);
    if (!b) return;
    if (b !== current) {
      const cur = current ? names(current.item.id) : null;
      ev.message(cur ? `Not yet: the ${names(b.item.id).toLowerCase()} goes on after the ${cur.toLowerCase()}. ${current!.item.how}` : `${names(b.item.id)} is already fitted.`);
      return;
    }
    if (stage !== "place") {
      if (stage === "before") ev.message("Fit the standoffs first: click the glowing rings on the plate. The part sits on them.");
      return;
    }
    if (wheelObjects(b).some((w) => hit.object === w || w.getObjectById(hit.object.id))) { ev.message("Fit the caster first; the wheels go on last."); return; }
    e.preventDefault();
    controls.enabled = false;
    canvas.setPointerCapture(e.pointerId);
    const centre = targetCentre(b);
    const h = planeHit(e, centre.y) ?? centre.clone();
    for (const ob of bodyObjects(b)) { const hm = home.get(ob)!; ob.quaternion.copy(hm.q); scene.add(ob); }
    carried = { item: b, start: h, offset: new THREE.Vector3(), snapped: false, moved: false };
    moveCarried(h, centre);
  }
  function moveCarried(p: THREE.Vector3, centre: THREE.Vector3) {
    if (!carried) return;
    const lift = carried.item.item.side === "under" ? -26 : 26;
    const d = new THREE.Vector3(p.x - centre.x, 0, p.z - centre.z);
    carried.snapped = d.length() < 16;
    if (carried.snapped) d.set(0, 0, 0);
    for (const ob of bodyObjects(carried.item)) { const hm = home.get(ob)!; ob.position.copy(hm.p).add(d).add(new THREE.Vector3(0, carried.snapped ? lift * 0.3 : lift, 0)); }
    ghostMat.color.set(carried.snapped ? 0x3ddc84 : 0x4cc2ff);
    ghostMat.opacity = carried.snapped ? 0.3 : 0.16;
  }
  function onMove(e: PointerEvent) {
    if (carried) {
      const centre = targetCentre(carried.item);
      const p = planeHit(e, centre.y);
      if (p) { carried.moved = carried.moved || p.distanceTo(carried.start) > 4; moveCarried(p, centre); }
      return;
    }
    // Hover labels.
    const hit = pick(e, state.wiring ? [markerGroup] : [markerGroup, trayGroup]);
    const r = canvas.getBoundingClientRect();
    if (!hit) { ev.hover(null); canvas.style.cursor = ""; return; }
    const ud = hit.object.userData;
    let text = "";
    if (ud.pin) { const [id, pin] = [ud.pin.slice(0, ud.pin.indexOf(":")), ud.pin.slice(ud.pin.indexOf(":") + 1)]; text = `${names(id)} · ${pin}`; }
    else if (ud.fastener) { const f = current?.fasteners.find((x) => x.id === ud.fastener); text = f ? ({ standoff: "Brass standoff", screw: "M3 screw", bolt: "M3 × 25 bolt", nut: "Nut", tape: "Foam tape", wheel: "Push the wheel on", horn: "Horn screw" } as const)[f.kind] : ""; }
    else { const b = itemOf(hit.object); text = b ? names(b.item.id) : ""; }
    canvas.style.cursor = text ? "pointer" : "";
    ev.hover(text ? { x: e.clientX - r.left, y: e.clientY - r.top, text } : null);
  }
  function onUp(e: PointerEvent) {
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    controls.enabled = true;
    if (!carried) {
      if (state.wiring && e.button === 0) {
        const hit = pick(e, [markerGroup]);
        if (hit?.object.userData.pin) ev.pin(hit.object.userData.pin);
      }
      return;
    }
    const c = carried;
    if (c.snapped || !c.moved) { placeCurrent(true); return; }
    // Not over its place: it goes back to the tray.
    carried = null;
    ev.message(`The holes don't line up there. Bring the ${names(c.item.item.id).toLowerCase()} over the glowing outline until it turns green.`);
    layoutScene();
  }
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("pointerleave", () => ev.hover(null));

  // ---------- highlight (hovering a row of the parts list) ----------
  const hiGroup = new THREE.Group(); scene.add(hiGroup);
  function highlight(id: string | null) {
    hiGroup.children.forEach((h) => (h as THREE.Box3Helper).geometry.dispose());
    hiGroup.clear(); dirty = true;
    const b = id ? byId.get(id) : null;
    if (!b) return;
    // One outline per piece: a step's parts can lie in different places on the mat.
    for (const o of b.objects) {
      const box = new THREE.Box3().setFromObject(o);
      if (!box.isEmpty()) hiGroup.add(new THREE.Box3Helper(box.expandByScalar(2), 0xffd23f));
    }
  }
  // ---------- labels ----------
  let lastLabels = "";
  function emitLabels() {
    const r = canvas.getBoundingClientRect();
    const out: { id: string; text: string; x: number; y: number }[] = [];
    if (!state.wiring && view === "top") for (const b of robot.items) {
      if (isPlaced(b.item.id) || (b === current && stage !== "place")) continue;
      const box = new THREE.Box3();
      b.objects.forEach((o) => { if (o.parent === trayGroup) box.expandByObject(o); });
      if (box.isEmpty()) continue;
      const top = box.getCenter(new THREE.Vector3()); top.y = box.max.y + 4;
      const q = top.project(camera);
      if (q.z > 1) continue;
      out.push({ id: b.item.id, text: names(b.item.id), x: Math.round((q.x + 1) / 2 * r.width), y: Math.round((1 - q.y) / 2 * r.height) });
    }
    const key = JSON.stringify(out);
    if (key !== lastLabels) { lastLabels = key; ev.labels(out); }
  }
  // ---------- camera ----------
  const under = new THREE.DirectionalLight(0xffffff, 2.2); under.position.set(120, -300, -160); under.visible = false; scene.add(under);
  let camTween: { from: THREE.Vector3; to: THREE.Vector3; tf: THREE.Vector3; tt: THREE.Vector3; t0: number } | null = null;
  function setView(v: "top" | "under") {
    view = v;
    studio.bench.visible = v === "top";
    under.visible = v === "under";
    const to = v === "top" ? HOME.cam.clone() : new THREE.Vector3(-170, -250, -280);
    const tt = v === "top" ? HOME.target.clone() : new THREE.Vector3(0, PLATE_Y - 10, 0);
    camTween = { from: camera.position.clone(), to, tf: controls.target.clone(), tt, t0: performance.now() };
    controls.maxPolarAngle = v === "top" ? Math.PI * 0.48 : Math.PI;
    ev.view(v);
  }

  // ---------- loop ----------
  // Draw only when something changes: tweens, camera moves, layout. An idle bench costs nothing.
  let raf = 0, visible = true, dirty = true;
  const invalidate = () => { dirty = true; };
  controls.addEventListener("change", invalidate);
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) loop(); });
  io.observe(host);
  const ro = new ResizeObserver(() => resize()); ro.observe(host);
  function resize() {
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight);
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); dirty = true;
  }
  resize();
  function loop() {
    cancelAnimationFrame(raf);
    if (!visible || document.hidden) return;
    raf = requestAnimationFrame(loop);
    const now = performance.now();
    const busy = tweens.length > 0 || !!camTween || !!carried;
    controls.update();
    if (!busy && !dirty) return;
    dirty = false;
    for (let i = tweens.length - 1; i >= 0; i--) {
      const t = tweens[i];
      if (now < t.t0) continue;
      const k = Math.min(1, (now - t.t0) / t.dur), e = ease(k);
      t.obj.position.lerpVectors(t.from, t.to, e);
      if (t.spin) t.obj.quaternion.copy(new THREE.Quaternion().setFromAxisAngle(t.spin.axis, -(1 - e) * t.spin.turns * Math.PI * 2).multiply(t.spin.base));
      if (k >= 1) { tweens.splice(i, 1); t.done?.(); }
    }
    if (camTween) {
      const k = Math.min(1, (now - camTween.t0) / 700), e = ease(k);
      camera.position.lerpVectors(camTween.from, camTween.to, e);
      controls.target.lerpVectors(camTween.tf, camTween.tt, e);
      if (k >= 1) camTween = null;
    }
    renderer.render(scene, camera);
    emitLabels();
  }
  // ---------- drive mode: the assembled robot moves as the arena (or the learner's sketch) says ----------
  // Arena units are centimetres with heading 0 facing +Z; the bench is millimetres and the robot's
  // front is −Z, so the robot turns by heading + π. Wheels spin at their commanded speed.
  const WHEEL_MM_S = 200, WHEEL_R = 32.5;
  let drive: null | {
    root: THREE.Group; arena: THREE.Group; arenaKey: string; dyn: THREE.Group; dynKey: string;
    wheels: { ob: THREE.Object3D; q: THREE.Quaternion; side: number; angle: number }[];
    pivots: { base: THREE.Group; shoulder: THREE.Group; elbow: THREE.Group; jaws: THREE.Object3D[] } | null;
    last: number;
  } = null;
  const isArm = robot.items.some((b) => b.item.id === "servoBase");
  const allPlaced = () => !state.next && order.every((id) => state.placed.includes(id));
  function enterDrive() {
    const root = new THREE.Group(); root.name = "Driving robot"; scene.add(root);
    for (const b of robot.items) for (const ob of b.objects) { toHome(ob); root.attach(ob); }
    root.attach(fixGroup); root.attach(wireGroup);
    const wheels = robot.items.flatMap((b) => b.objects.filter((_, i) => b.item.models[i]?.kind === "wheel").map((ob) => ({ ob, q: ob.quaternion.clone(), side: Math.sign(ob.position.x) || 1, angle: 0 })));
    let pivots: NonNullable<typeof drive>["pivots"] = null;
    if (isArm) {
      // Joints: everything above the base turns with the base; above the shoulder with the shoulder, and so on.
      const p = armPivots();
      const base = new THREE.Group(), shoulder = new THREE.Group(), elbow = new THREE.Group();
      base.position.set(p.base.x, 0, p.base.z); root.add(base);
      shoulder.position.set(p.base.x, p.shoulder.y, p.shoulder.z); root.add(shoulder);
      elbow.position.set(p.base.x, p.elbow.y, p.elbow.z); root.add(elbow);
      root.updateMatrixWorld(true);
      const take = (id: string, to: THREE.Group, models?: number[]) => {
        const b = byId.get(id); if (!b) return [] as THREE.Object3D[];
        const obs = b.objects.filter((_, i) => !models || models.includes(i));
        obs.forEach((ob) => to.attach(ob));
        b.fasteners.filter((x) => x.kind === "horn").forEach((x) => to.attach(x.object));
        return obs;
      };
      take("servoBase", base, [1]);          // the turntable turns; the servo body stays in the plate
      take("servoShoulder", base);
      take("servoElbow", shoulder);
      const grip = take("servoGrip", elbow);
      base.attach(shoulder); shoulder.attach(elbow);
      pivots = { base, shoulder, elbow, jaws: grip.slice(2) };
    }
    const arena = new THREE.Group(); scene.add(arena);
    const dyn = new THREE.Group(); scene.add(dyn);
    drive = { root, arena, arenaKey: "", dyn, dynKey: "", wheels, pivots, last: performance.now() };
    controls.maxDistance = 4200;
    camTween = { from: camera.position.clone(), to: isArm ? new THREE.Vector3(-260, 300, -380) : new THREE.Vector3(-700, 1500, 1500), tf: controls.target.clone(), tt: isArm ? new THREE.Vector3(0, 80, 20) : new THREE.Vector3(0, 0, 0), t0: performance.now() };
    markerGroup.visible = false;
    ev.labels([]);
  }
  function exitDrive() {
    if (!drive) return;
    scene.attach(fixGroup); scene.attach(wireGroup);
    fixGroup.position.set(0, 0, 0); fixGroup.quaternion.identity(); wireGroup.position.set(0, 0, 0); wireGroup.quaternion.identity();
    for (const b of robot.items) for (const ob of b.objects) { scene.add(ob); toHome(ob); }
    for (const b of robot.items) for (const fx of b.fasteners) if (fx.kind !== "wheel" && fx.object.parent !== fixGroup) { fixGroup.add(fx.object); toHome(fx.object); }
    for (const g of [drive.root, drive.arena, drive.dyn]) { scene.remove(g); }
    disposeTree(drive.arena); disposeTree(drive.dyn);
    drive = null;
    controls.maxDistance = 1100;
    markerGroup.visible = true;
    layoutScene();
    dirty = true;
  }
  function disposeTree(g: THREE.Object3D) { g.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((mm) => mm.dispose()); } }); }
  const flat = (geo: THREE.BufferGeometry, colour: number, y = 0.6) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.85 })); m.rotation.x = -Math.PI / 2; m.position.y = y; m.receiveShadow = true; return m; };
  function walls(g: THREE.Group) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x59606b, roughness: 0.7 });
    for (const [w, d, x, z] of [[2040, 30, 0, -1015], [2040, 30, 0, 1015], [30, 2000, -1015, 0], [30, 2000, 1015, 0]] as number[][]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 100, d), mat); m.position.set(x, 50, z); m.castShadow = m.receiveShadow = true; g.add(m); }
  }
  /** The arena's fixed parts, drawn once: the line track, the sumo ring, the walls. */
  function buildArena(a: ArenaScene) {
    const g = drive!.arena;
    disposeTree(g); g.clear();
    if (a.kind === "line") {
      const band = new THREE.Shape(); band.absellipse(0, 0, (a.rx + a.half) * 10, (a.rz + a.half) * 10, 0, Math.PI * 2, false, 0);
      const hole = new THREE.Path(); hole.absellipse(0, 0, (a.rx - a.half) * 10, (a.rz - a.half) * 10, 0, Math.PI * 2, true, 0); band.holes.push(hole);
      g.add(flat(new THREE.ShapeGeometry(band, 96), 0x0b0b0b));
      const floor = flat(new THREE.PlaneGeometry(2000, 2000), 0xece6da, 0.3); g.add(floor); walls(g);
    } else if (a.kind === "sumo") {
      g.add(flat(new THREE.CircleGeometry(a.r * 10, 96), 0x141414, 0.4));
      g.add(flat(new THREE.RingGeometry((a.r - a.edge) * 10, a.r * 10, 96), 0xf1f1f1, 0.7));
    } else if (a.kind === "arm") {
      // Nothing fixed: the cup and block are drawn each frame.
    } else { g.add(flat(new THREE.PlaneGeometry(2000, 2000), 0xdfe5ec, 0.3)); walls(g); }
  }
  /** The arena's moving parts: the sumo rival, the lamp, the obstacle blocks, the arm's block and cup. */
  function buildDyn(a: ArenaScene) {
    const g = drive!.dyn; disposeTree(g); g.clear();
    if (a.kind === "sumo") { const m = new THREE.Mesh(new THREE.BoxGeometry(200, 110, 200), new THREE.MeshStandardMaterial({ color: 0xc62828, roughness: 0.5 })); m.position.set(a.opponent.x * 10, 55, a.opponent.z * 10); m.castShadow = true; g.add(m); }
    if (a.kind === "light") {
      const lamp = new THREE.Group(); lamp.position.set(a.light.x * 10, 0, a.light.z * 10); g.add(lamp);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(6, 10, 160, 16), new THREE.MeshStandardMaterial({ color: 0x333333 })); pole.position.y = 80; lamp.add(pole);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(32, 24, 16), new THREE.MeshStandardMaterial({ color: 0xffe08a, emissive: 0xffc23d, emissiveIntensity: 2.2 })); bulb.position.y = 180; lamp.add(bulb);
      const light = new THREE.PointLight(0xffd27a, 4, 1600, 1.2); light.position.y = 180; lamp.add(light);
    }
    if (a.kind === "blocks") for (const b of a.blocks) { const m = new THREE.Mesh(new THREE.BoxGeometry(b.size * 10, 180, b.size * 10), new THREE.MeshStandardMaterial({ color: 0xda7650, roughness: 0.6 })); m.position.set(b.x * 10, 90, b.z * 10); m.castShadow = m.receiveShadow = true; g.add(m); }
    if (a.kind === "arm") {
      // The arena's reach (cm) is mapped onto this arm's links; positions are shown at that scale.
      const k = 6, p = armPivots();
      const at = (r: number, yaw: number) => new THREE.Vector3(p.base.x - r * k * Math.sin((yaw * Math.PI) / 180), 0, p.base.z - r * k * Math.cos((yaw * Math.PI) / 180));
      const cupAt = at(a.cup.r, a.cup.yaw);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(26, 22, 40, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0x2f7dd1, roughness: 0.4, side: THREE.DoubleSide })); cup.position.copy(cupAt).setY(PLATE_Y + 3 + 20); g.add(cup);
      const block = new THREE.Mesh(new THREE.BoxGeometry(18, 18, 18), new THREE.MeshStandardMaterial({ color: 0xf2b31b, roughness: 0.5 }));
      if (a.block.held && drive!.pivots) { const jp = new THREE.Vector3(); drive!.pivots.jaws[0]?.getWorldPosition(jp); block.position.copy(jp).add(new THREE.Vector3(-3, -4, -30)); }
      else block.position.copy(at(a.block.r, a.block.yaw)).setY(PLATE_Y + 3 + 9);
      block.castShadow = true; g.add(block);
    }
  }
  function applyDrive(f: DriveFrame3D) {
    if (!drive) return;
    const now = performance.now(), dt = Math.min(0.05, (now - drive.last) / 1000); drive.last = now;
    if (f.pose) { drive.root.position.set(f.pose.x * 10, 0, f.pose.z * 10); drive.root.rotation.set(0, f.pose.heading + Math.PI, 0); }
    for (const w of drive.wheels) {
      const speed = w.side < 0 ? f.left ?? 0 : f.right ?? 0;
      w.angle += (speed * WHEEL_MM_S / WHEEL_R) * dt * (w.side < 0 ? 1 : -1);
      w.ob.quaternion.copy(w.q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), w.angle));
    }
    if (f.angles && drive.pivots) {
      const r = (d: number) => (d * Math.PI) / 180;
      drive.pivots.base.rotation.y = r(f.angles[0] - 90);
      drive.pivots.shoulder.rotation.x = r(f.angles[1] - 90);
      drive.pivots.elbow.rotation.x = -r(f.angles[2] - 90);
      drive.pivots.jaws.forEach((j, i) => { j.rotation.y = (i ? -1 : 1) * r((f.angles![3] - 90) * 0.25); });
    }
    const fixedKey = JSON.stringify(f.arena.kind === "sumo" ? { k: "sumo", r: f.arena.r } : f.arena.kind === "light" || f.arena.kind === "blocks" ? { k: f.arena.kind } : f.arena);
    if (fixedKey !== drive.arenaKey && f.arena.kind !== "arm") { drive.arenaKey = fixedKey; buildArena(f.arena); }
    if (f.arena.kind === "arm" && drive.arenaKey !== "arm") { drive.arenaKey = "arm"; buildArena(f.arena); }
    // Moving parts are rebuilt only when they move (a held block follows the gripper every frame).
    const dynKey = JSON.stringify(f.arena, (_k, v) => (typeof v === "number" ? Math.round(v * 2) / 2 : v));
    if (dynKey !== drive.dynKey || (f.arena.kind === "arm" && f.arena.block.held)) { drive.dynKey = dynKey; buildDyn(f.arena); }
    dirty = true;
  }

  // Where things are on screen, for automated tests that click in the 3D view like a learner.
  const screen = (p: THREE.Vector3) => { const q = p.clone().project(camera); const r = canvas.getBoundingClientRect(); return { x: r.left + (q.x + 1) / 2 * r.width, y: r.top + (1 - q.y) / 2 * r.height }; };
  (host as HTMLElement & { benchTest?: unknown }).benchTest = {
    targets: () => [
      ...markerGroup.children.map((m) => ({ kind: m.userData.pin ? "pin" : "ring", id: (m.userData.pin ?? m.userData.fastener) as string, ...screen(m.getWorldPosition(new THREE.Vector3())) })),
      ...(ghost ? [{ kind: "ghost", id: current?.item.id ?? "", ...screen(new THREE.Box3().setFromObject(ghost).getCenter(new THREE.Vector3())) }] : []),
    ],
    tray: (id: string) => { const b = byId.get(id); if (!b) return null; const box = new THREE.Box3(); bodyObjects(b).forEach((o) => box.expandByObject(o)); return box.isEmpty() ? null : screen(box.getCenter(new THREE.Vector3())); },
    busy: () => tweens.length > 0 || !!camTween,
    hint: () => state.hint,
    driving: () => drive ? { x: drive.root.position.x, z: drive.root.position.z, wheel: drive.wheels[0]?.angle ?? 0 } : null,
  };
  const onVis = () => loop();
  document.addEventListener("visibilitychange", onVis);
  loop();
  void TOP;

  return {
    sync(s) {
      const prevNext = state.next, prevWires = state.wires;
      const prevPlaced = state.placed.join();
      state = s;
      if (drive && (!s.wiring || s.placed.join() !== prevPlaced || s.wires.length < prevWires.length)) exitDrive();
      const nextItem = s.next ? byId.get(s.next) ?? null : null;
      if (s.next !== prevNext || s.placed.join() !== prevPlaced || current !== nextItem) {
        current = nextItem;
        beginCurrent();
      } else refreshMarkers();
      if (s.wires !== prevWires) drawWires();
      if (s.wiring && view !== "top") setView("top");
      report();
    },
    setView,
    resetCamera() { setView(view); },
    zoom(factor) { const d = camera.position.clone().sub(controls.target); const len = THREE.MathUtils.clamp(d.length() * factor, controls.minDistance, controls.maxDistance); camera.position.copy(controls.target).addScaledVector(d.normalize(), len); dirty = true; },
    highlight,
    drive(f) {
      if (!f) { exitDrive(); return; }
      if (!drive) { if (!state.wiring || !allPlaced()) return; enterDrive(); }
      applyDrive(f);
    },
    dispose() {
      if (drive) { disposeTree(drive.arena); disposeTree(drive.dyn); }
      cancelAnimationFrame(raf); io.disconnect(); ro.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      controls.removeEventListener("change", invalidate); controls.dispose(); robot.dispose(); ringGeo.dispose(); pinGeo.dispose();
      [ringMat, nextMat, pendMat, pinMat, ghostMat, hitMat].forEach((m) => m.dispose()); hitGeo.dispose();
      wireGroup.traverse((x) => { const m = x as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
      studio.dispose(); canvas.remove();
    },
  };
}
