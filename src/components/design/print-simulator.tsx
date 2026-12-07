"use client";

import { useEffect, useRef, useState } from "react";
import { meshBounds, triangleNormal, type Mesh } from "@/lib/design/mesh";
import { printerName, type PrinterProfile } from "@/lib/design/printers";

type Any = any;

function remoteImport(url: string): Promise<Record<string, Any>> {
  const importer = new Function("url", "return import(url)") as (url: string) => Promise<Record<string, Any>>;
  return importer(url);
}
const THREE_URL = "https://esm.sh/three@0.180.0";
const ORBIT_URL = "https://esm.sh/three@0.180.0/examples/jsm/controls/OrbitControls.js";

type Props = { mesh: Mesh | null; printer: PrinterProfile; hours: number; showOverhangs: boolean };

const MOTION_NOTE: Record<PrinterProfile["kinematics"], string> = {
  bedslinger: "Bed-slinger: the bed slides front-to-back while the head moves left-right, and the whole gantry climbs one layer at a time.",
  corexy: "Core-XY: the head flies in X and Y on belts at the top; the bed drops one layer at a time. Nothing heavy shakes the part.",
  gantry: "Flying gantry: the huge bed stays still; the gantry travels over it and rises one layer at a time.",
  msla: "Resin (MSLA): the screen under the vat cures a whole layer at once. The plate lifts, peels and lowers, pulling the part up out of the resin upside down.",
  sls: "Powder (SLS): a roller spreads a thin layer of nylon powder, a laser traces the cross-section, and the bed drops. The part stays buried in powder until it cools.",
};

/** Which real machine body to draw. */
function machineStyle(p: PrinterProfile): "bambu-a1" | "prusa" | "ender" | "ad5x" | "enclosed" | "gantry" | "resin" | "sls" {
  if (p.kinematics === "msla") return "resin";
  if (p.kinematics === "sls") return "sls";
  if (p.kinematics === "gantry") return "gantry";
  if (p.kinematics === "bedslinger") return p.brand === "Bambu Lab" ? "bambu-a1" : p.brand.startsWith("Prusa") ? "prusa" : "ender";
  return p.enclosure === "open" ? "ad5x" : "enclosed";
}

function fmtTime(h: number) {
  const m = Math.round(h * 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
}

export function PrintSimulator({ mesh, printer, hours, showOverhangs }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const state = useRef<Any>(null);
  const progressRef = useRef(0);
  const playingRef = useRef(false);
  const speedRef = useRef(1);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);

  // Renderer, camera and animation loop.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [THREE, orbit] = await Promise.all([remoteImport(THREE_URL), remoteImport(ORBIT_URL)]);
        if (cancelled || !mountRef.current) return;
        const mount = mountRef.current;
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0xeef3f8);
        const camera = new THREE.PerspectiveCamera(38, 1, 1, 50000);
        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.localClippingEnabled = true;
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        mount.appendChild(renderer.domElement);
        const controls = new orbit.OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        scene.add(new THREE.HemisphereLight(0xffffff, 0x7d8a99, 1.9));
        const key = new THREE.DirectionalLight(0xffffff, 2.0);
        key.position.set(300, 600, 400);
        scene.add(key);
        const world = new THREE.Group();
        world.rotation.x = -Math.PI / 2; // z-up machine coordinates
        scene.add(world);
        const resize = () => { const w = mount.clientWidth || 640, h = mount.clientHeight || 440; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
        const ro = new ResizeObserver(resize); ro.observe(mount); resize();
        let frame = 0, last = performance.now(), lastUi = 0;
        const loop = (now: number) => {
          frame = requestAnimationFrame(loop);
          const dt = Math.min(0.1, (now - last) / 1000); last = now;
          if (playingRef.current) {
            // A whole print plays in about 40 s at 1×.
            progressRef.current = Math.min(1, progressRef.current + (dt / 40) * speedRef.current);
            if (progressRef.current >= 1) { playingRef.current = false; setPlaying(false); }
            if (now - lastUi > 120) { lastUi = now; setProgress(progressRef.current); }
          }
          state.current?.machine?.update?.(progressRef.current, now / 1000);
          controls.update();
          renderer.render(scene, camera);
        };
        frame = requestAnimationFrame(loop);
        state.current = { THREE, scene, camera, renderer, controls, world, ro, stop: () => cancelAnimationFrame(frame), machine: null };
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("failed");
      }
    })();
    return () => {
      cancelled = true;
      const s = state.current;
      if (!s) return;
      s.stop(); s.ro.disconnect(); s.controls.dispose();
      s.world.traverse((o: Any) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      s.renderer.dispose(); s.renderer.domElement.remove();
      state.current = null;
    };
  }, []);

  // Build the machine and the part whenever the printer or part changes.
  useEffect(() => {
    const s = state.current;
    if (status !== "ready" || !s) return;
    const { THREE, world } = s;
    world.traverse((o: Any) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    world.clear();
    const [vx, vy, vz] = printer.volume;
    // No environment map here, so real metalness renders dark: keep it low and let the colour carry the "aluminium".
    const mat = (color: number, o: Record<string, unknown> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...o, metalness: Math.min(0.25, Number(o.metalness ?? 0.1)) });
    const box = (w: number, d: number, h: number, m: Any, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), m); o.position.set(x, y, z); return o; };
    // Cylinder whose axis lies along x, y or z.
    const cyl = (r: number, len: number, m: Any, axis: "x" | "y" | "z") => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 32), m); if (axis === "x") o.rotation.z = Math.PI / 2; if (axis === "z") o.rotation.x = Math.PI / 2; return o; };

    // The part, revealed by a clipping plane as layers are added.
    const clip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
    const partHolder = new THREE.Group();
    let partHeight = 1;
    if (mesh && mesh.triangles.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(mesh.triangles, 3));
      g.translate(0, 0, 0.2); // a hair above the bed/plate surface, so the two never flicker
      g.computeVertexNormals();
      const colors = new Float32Array(mesh.triangles.length);
      const base = printer.technology === "FDM" ? [0.95, 0.62, 0.2] : printer.technology === "RESIN" ? [0.55, 0.62, 0.72] : [0.93, 0.93, 0.9];
      for (let i = 0; i < mesh.triangles.length; i += 9) {
        const { n } = triangleNormal(mesh.triangles, i);
        const low = Math.min(mesh.triangles[i + 2], mesh.triangles[i + 5], mesh.triangles[i + 8]);
        const over = showOverhangs && n[2] < -0.707 && low > 0.2;
        for (let k = 0; k < 3; k++) colors.set(over ? [0.86, 0.2, 0.12] : base, i + k * 3);
      }
      g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.FrontSide, clippingPlanes: [clip], transparent: printer.technology === "RESIN", opacity: printer.technology === "RESIN" ? 0.92 : 1 });
      // Inside faces seen through the cut are drawn flat, so the newest layer reads as a solid top surface.
      const cut = new THREE.MeshBasicMaterial({ color: new THREE.Color(base[0] * 0.82, base[1] * 0.82, base[2] * 0.82), side: THREE.BackSide, clippingPlanes: [clip] });
      partHolder.add(new THREE.Mesh(g, mat), new THREE.Mesh(g, cut));
      partHeight = Math.max(0.5, meshBounds(mesh).size[2]);
    }
    const bounds = mesh ? meshBounds(mesh) : { min: [-20, -20, 0], max: [20, 20, 20] };

    // Keep the part below height z (in its own coordinates) and hide the rest, wherever the part has moved.
    // Nothing exists before the first layer; a hair of slack stops the bottom face flickering against the bed.
    const setClip = (z: number) => {
      partHolder.visible = z > 0;
      partHolder.updateWorldMatrix(true, false);
      clip.set(new THREE.Vector3(0, 0, -1), z - 0.01).applyMatrix4(partHolder.matrixWorld);
    };
    // Zig-zag path over the part outline for the current layer (an illustration, not a real toolpath).
    const pathAt = (t: number) => {
      const lines = 8, line = Math.floor(t * lines) % lines, along = (t * lines) % 1;
      const x = bounds.min[0] + (bounds.max[0] - bounds.min[0]) * (line % 2 ? 1 - along : along);
      const y = bounds.min[1] + (bounds.max[1] - bounds.min[1]) * (line / (lines - 1));
      return [x, y];
    };

    // ---- Look of each real machine (front of the machine faces -y) ----
    const style = machineStyle(printer);
    const spools: Any[] = [];
    // A spool of filament: two flanges, the coloured filament and a hub, turning about `axis`.
    const spool = (color: number, axis: "x" | "y") => {
      const g = new THREE.Group();
      const fil = cyl(78, 52, mat(color, { roughness: 0.45 }), "y");
      const hub = cyl(26, 62, mat(0x9aa3ad, { metalness: 0.4 }), "y");
      g.add(fil, hub);
      for (const s of [-1, 1]) { const f = cyl(100, 4, mat(0x15171a), "y"); f.position.y = s * 30; g.add(f); }
      const holder = new THREE.Group(); holder.add(g);
      if (axis === "x") holder.rotation.z = Math.PI / 2;
      spools.push(g);
      return holder;
    };
    const SPOOL_COLOURS = [0xf5c518, 0xd62828, 0x1b1b1b, 0x1e5fd8, 0xf2f2f2, 0x2a9d8f, 0xf28c28, 0x7b8a99];
    const tube = (pts: number[][], color = 0xdfe6ee) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([a, b, c]) => new THREE.Vector3(a, b, c))), 40, 2.2, 8), mat(color, { roughness: 0.3 }));
    const screen = (w: number, h: number) => {
      const g = new THREE.Group();
      g.add(box(w, 6, h, mat(0x15171a)));
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.86, h * 0.8), new THREE.MeshBasicMaterial({ color: 0x2f7dd1 }));
      glow.rotation.x = Math.PI / 2; glow.position.y = -3.2; g.add(glow);
      return g;
    };
    // A rod between two points (extrusions, braces).
    const rod = (a: number[], b: number[], r: number, m: Any) => {
      const A = new THREE.Vector3(a[0], a[1], a[2]), B = new THREE.Vector3(b[0], b[1], b[2]);
      const len = A.distanceTo(B);
      const o = new THREE.Mesh(new THREE.BoxGeometry(r, len, r), m);
      o.position.copy(A.clone().add(B).multiplyScalar(0.5));
      o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
      return o;
    };
    // Tool head: Bambu-style white head with a round fan, or a generic head.
    const makeHead = (body: number, accent: number) => {
      const g = new THREE.Group();
      const hb = box(48, 44, 58, mat(body)); hb.position.z = 38; g.add(hb);
      const fan = cyl(15, 3, mat(accent), "y"); fan.position.set(0, -23, 40); g.add(fan);
      const fanHub = cyl(5, 4, mat(0xd9a400), "y"); fanHub.position.set(0, -24.5, 40); g.add(fanHub);
      const block = box(30, 30, 10, mat(0x2a2d31)); block.position.z = 6; g.add(block);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(3, 8, 12), mat(0xc9a227, { metalness: 0.8, roughness: 0.3 }));
      tip.rotation.x = -Math.PI / 2; tip.position.z = 0; g.add(tip);
      return g;
    };

    const machine: Any = { update: () => undefined };
    const turnSpools = (p: number, t: number) => { const on = p > 0 && p < 1; spools.forEach((s, i) => { if (on && i === 0) s.rotation.y = t * 0.6; }); };

    if (style === "bambu-a1") {
      // Bambu Lab A1 / A1 mini: white base, one aluminium Z column on the right, cantilever X arm, AMS lite on top.
      const white = mat(0xe8eaed, { roughness: 0.55 }), grey = mat(0xb8bfc7, { roughness: 0.5 }), alu = mat(0xe3e8ed, { metalness: 0.75, roughness: 0.3 });
      const colX = vx / 2 + 70;
      world.add(box(vx * 0.7, vy + 150, 46, white, -10, 0, -54));
      world.add(box(vx * 0.12, vy + 110, 6, mat(0x2a2d31), -10, 0, -30)); // Y rail slot
      world.add(box(110, vy * 0.9, 66, white, colX, -vy * 0.05, -44));
      const scr = screen(70, 48); scr.position.set(colX - 5, -vy * 0.05 - vy * 0.45 - 4, -40); scr.rotation.x = -0.35; world.add(scr);
      const colH = vz + 170;
      world.add(box(44, 44, colH, alu, colX, 26, colH / 2 - 30));
      world.add(box(56, 56, 36, grey, colX, 26, colH - 30 + 4));
      const bedGroup = new THREE.Group();
      bedGroup.add(box(vx + 6, vy + 6, 5, mat(0x1d1f22, { roughness: 0.85 }), 0, 0, -2.6), partHolder);
      world.add(bedGroup);
      const carriage = new THREE.Group();
      carriage.add(box(vx + 150, 22, 24, alu, (colX - vx / 2 - 80) / 2, 26, 60));
      carriage.add(box(78, 58, 92, white, colX, 4, 66)); // X motor box ("Bambu Lab A1")
      carriage.add(box(26, 30, 40, mat(0x2a2d31), -vx / 2 - 76, 26, 56));
      world.add(carriage);
      const h = makeHead(0xeef0f2, 0x23262b); world.add(h);
      if (printer.maxColours > 1) {
        // AMS lite: four spools on an arm above the column.
        const top = colH - 30 + 22;
        world.add(box(28, 28, 110, grey, colX, 26, top + 55));
        const armLen = 4 * 72;
        world.add(box(armLen + 40, 18, 18, grey, colX - armLen / 2 - 10, 26, top + 120));
        for (let i = 0; i < 4; i++) { const sp = spool(SPOOL_COLOURS[i], "x"); sp.position.set(colX - 50 - i * 72, 26, top + 120); world.add(sp); }
        world.add(tube([[colX - 120, 10, top + 40], [colX - 60, -10, top - 20], [colX, -20, 160]], 0x2a2d31));
      } else {
        const sp = spool(0x9aa3ad, "x"); sp.position.set(colX, 110, colH - 60); world.add(sp);
      }
      machine.update = (p: number, t: number) => {
        const z = p * partHeight, [x, y] = pathAt((t * 0.6) % 1), moving = p > 0 && p < 1;
        bedGroup.position.y = moving ? -y : 0;
        h.position.set(moving ? x : vx / 2 - 20, 0, z + 1);
        carriage.position.z = z;
        setClip(z); turnSpools(p, t);
      };
    } else if (style === "prusa" || style === "ender") {
      // Prusa MK4S / Creality Ender-3: two Z uprights joined at the top, gantry rides up, bed slides in Y.
      const frame = mat(0x202327, { metalness: 0.35 }), accent = mat(style === "prusa" ? 0xf26b1d : 0x2b2f35), alu = mat(0xdde2e7, { metalness: 0.7, roughness: 0.35 });
      const ux = vx / 2 + 48, upH = vz + 130;
      world.add(box(vx + 110, vy + 120, 50, frame, 0, 0, -56));
      for (const sx of [-1, 1]) world.add(box(40, 30, upH, frame, sx * ux, 30, upH / 2 - 30));
      world.add(box(ux * 2 + 40, 30, 30, frame, 0, 30, upH - 30));
      const scr = screen(80, 50); scr.position.set(vx / 2 - 30, -(vy + 120) / 2 - 4, -52); scr.rotation.x = -0.25; world.add(scr);
      const bedGroup = new THREE.Group();
      bedGroup.add(box(vx + 8, vy + 8, 6, mat(style === "prusa" ? 0x3b3f2c : 0x1d1f22, { roughness: 0.8 }), 0, 0, -3), partHolder);
      world.add(bedGroup);
      const carriage = new THREE.Group();
      carriage.add(box(ux * 2, 22, 22, alu, 0, 22, 58));
      for (const sx of [-1, 1]) carriage.add(box(64, 54, 56, accent, sx * ux, 30, 58));
      world.add(carriage);
      const h = makeHead(style === "prusa" ? 0xf26b1d : 0x2b2f35, 0x15171a); world.add(h);
      const sp = spool(style === "prusa" ? 0xf26b1d : 0x8d99a6, "x"); sp.position.set(0, 60, upH + 80); world.add(sp);
      world.add(box(16, 16, 60, frame, 0, 60, upH + 10));
      machine.update = (p: number, t: number) => {
        const z = p * partHeight, [x, y] = pathAt((t * 0.6) % 1), moving = p > 0 && p < 1;
        bedGroup.position.y = moving ? -y : 0;
        h.position.set(moving ? x : 0, 0, z + 1);
        carriage.position.z = z;
        setClip(z); turnSpools(p, t);
      };
    } else if (style === "ad5x" || style === "enclosed") {
      // Core-XY cube: the head flies in X/Y at the top, the bed drops one layer at a time.
      const enclosed = style === "enclosed";
      const shell = mat(printer.id.includes("x1c") ? 0x16181b : 0x26292e, { metalness: 0.3 }), alu = mat(0xdde2e7, { metalness: 0.7, roughness: 0.35 });
      const fx = vx / 2 + 45, fy = vy / 2 + 45, H = vz + 110, base = 70;
      world.add(box(fx * 2 + 20, fy * 2 + 20, base, shell, 0, 0, -base / 2 - 40));
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) world.add(box(28, 28, H + base, shell, sx * fx, sy * fy, (H - base) / 2 - 40 + base / 2 - 35));
      const topZ = H - 40;
      for (const sy of [-1, 1]) world.add(box(fx * 2, 26, 26, shell, 0, sy * fy, topZ));
      for (const sx of [-1, 1]) world.add(box(26, fy * 2, 26, shell, sx * fx, 0, topZ));
      if (!enclosed) {
        // AD5X: front crossbar, the touch screen on top, and the IFS four-spool rack on the right side.
        world.add(box(fx * 2, 30, 60, shell, 0, -fy, topZ - 30));
        const scr = screen(130, 80); scr.position.set(0, -fy - 10, topZ + 40); scr.rotation.x = -0.25; world.add(scr);
        if (printer.maxColours > 1) {
          const rx = fx + 70;
          world.add(box(14, fy * 1.5, H * 0.85, shell, fx + 18, 0, H * 0.4 - 40));
          let i = 0;
          for (const zz of [H * 0.2 - 10, H * 0.62 - 10]) for (const yy of [-fy * 0.42, fy * 0.42]) { const sp = spool([0x2fa4d9, 0xf2f2f2, 0xd9773a, 0x6b7378][i++], "x"); sp.position.set(rx, yy, zz); world.add(sp); }
          world.add(box(70, 90, 70, mat(0xc5cad0), rx, fy * 0.42, H * 0.62 + 100));
          world.add(tube([[rx, fy * 0.42 - 30, H * 0.62 + 135], [rx - 40, 0, topZ + 160], [0, 0, topZ + 120], [0, 0, topZ + 40]], 0x8fd3f4));
        }
      } else {
        // P1S / X1C / K2 Plus: closed box with glass door and lid, AMS / CFS spool box on top.
        const glass = mat(0x8fa6bd, { transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0, depthWrite: false });
        const tint = mat(0x1c1f24, { transparent: true, opacity: 0.55, depthWrite: false });
        world.add(box(fx * 2, 6, H + 35, tint, 0, fy + 14, (H - 75) / 2));           // back
        for (const sx of [-1, 1]) world.add(box(6, fy * 2, H + 35, sx < 0 ? tint : glass, sx * (fx + 14), 0, (H - 75) / 2));
        world.add(box(fx * 2, 6, H + 35, glass, 0, -fy - 14, (H - 75) / 2));          // glass door
        world.add(box(fx * 2 + 30, fy * 2 + 30, 6, glass, 0, 0, topZ + 16));          // glass lid
        const scr = screen(90, 56); scr.position.set(-fx + 60, -fy - 18, -60); world.add(scr);
        if (printer.maxColours > 1) {
          const amsW = Math.min(fx * 2, 400), amsZ = topZ + 20 + 70;
          world.add(box(amsW, 190, 120, mat(printer.brand === "Creality" ? 0xd8dde2 : 0x2b2e33), 0, 0, amsZ));
          world.add(box(amsW - 10, 180, 4, glass, 0, 0, amsZ + 62));
          for (let i = 0; i < 4; i++) { const sp = spool(SPOOL_COLOURS[i], "y"); sp.position.set(-amsW / 2 + amsW / 8 + i * amsW / 4, 0, amsZ + 40); sp.scale.setScalar(0.42); world.add(sp); }
        }
      }
      const bedGroup = new THREE.Group();
      bedGroup.add(box(vx + 10, vy + 10, 8, mat(0x7a5c3a, { roughness: 0.7 }), 0, 0, -4), partHolder);
      for (const sx of [-1, 1]) bedGroup.add(box(14, vy * 0.6, 10, alu, sx * (vx / 2 + 12), 0, -10));
      world.add(bedGroup);
      for (const sx of [-1, 1]) world.add(box(10, 10, H + 30, alu, sx * (fx - 30), fy - 30, H / 2 - 50)); // Z rods
      const xBeam = box(fx * 2 - 40, 20, 20, alu); world.add(xBeam);
      for (const sx of [-1, 1]) world.add(box(16, fy * 2 - 30, 16, alu, sx * (fx - 22), 0, topZ - 40));
      const h = makeHead(enclosed && printer.brand === "Bambu Lab" ? 0x2b2e33 : 0xe3e6ea, 0x15171a); world.add(h);
      machine.update = (p: number, t: number) => {
        const z = p * partHeight, [x, y] = pathAt((t * 0.9) % 1), moving = p > 0 && p < 1;
        const nozzleZ = topZ - 100;
        bedGroup.position.z = nozzleZ - z; // the bed drops so the newest layer stays under the nozzle
        h.position.set(moving ? x : 0, moving ? y : 0, nozzleZ + 1);
        xBeam.position.set(0, h.position.y + 28, topZ - 40);
        setClip(z); turnSpools(p, t);
      };
    } else if (style === "gantry") {
      // Large-format machine (like the aluminium frame in the photo): silver extrusions, cross braces,
      // castors, a control box; the bed stays still and the gantry climbs.
      const alu = mat(0xe6eaee, { metalness: 0.75, roughness: 0.32 }), dark = mat(0x23262b);
      const fx = vx / 2 + 80, fy = vy / 2 + 80, z0 = -160, z1 = vz + 160, e = 40;
      const corners = [[-fx, -fy], [fx, -fy], [fx, fy], [-fx, fy]];
      for (const [cx, cy] of corners) {
        world.add(rod([cx, cy, z0], [cx, cy, z1], e, alu));
        const castor = cyl(22, 18, dark, "x"); castor.position.set(cx, cy, z0 - 30); world.add(castor);
      }
      for (const zz of [z0, -24, z1, z1 - 120]) for (let i = 0; i < 4; i++) world.add(rod([corners[i][0], corners[i][1], zz], [corners[(i + 1) % 4][0], corners[(i + 1) % 4][1], zz], e * 0.8, alu));
      // X braces on the two sides and the back
      for (const sx of [-1, 1]) { world.add(rod([sx * fx, -fy, -24], [sx * fx, fy, z1 - 120], 18, alu)); world.add(rod([sx * fx, fy, -24], [sx * fx, -fy, z1 - 120], 18, alu)); }
      world.add(rod([-fx, fy, -24], [fx, fy, z1 - 120], 18, alu)); world.add(rod([fx, fy, -24], [-fx, fy, z1 - 120], 18, alu));
      const ctrl = box(240, 40, 150, mat(0xf1f3f5), fx * 0.35, -fy - 10, z1 - 60); world.add(ctrl);
      const scr = screen(110, 70); scr.position.set(fx * 0.35 - 40, -fy - 34, z1 - 50); world.add(scr);
      world.add(box(vx + 20, vy + 20, 10, mat(0xeef1f4, { roughness: 0.6 }), 0, 0, -5));
      world.add(partHolder);
      const gantry = new THREE.Group();
      for (const sx of [-1, 1]) gantry.add(box(30, fy * 2, 30, alu, sx * (fx - 40), 0, 90));
      const yBeam = box(fx * 2 - 60, 34, 34, alu); gantry.add(yBeam);
      world.add(gantry);
      const h = makeHead(0x2b2e33, 0x15171a); world.add(h);
      const sp = spool(0xf2f2f2, "x"); sp.position.set(fx + 160, -fy * 0.3, 60); sp.scale.setScalar(1.4); world.add(sp);
      machine.update = (p: number, t: number) => {
        const z = p * partHeight, [x, y] = pathAt((t * 0.9) % 1), moving = p > 0 && p < 1;
        h.position.set(moving ? x : 0, moving ? y : -vy / 2, z + 1);
        gantry.position.z = z;
        yBeam.position.set(0, h.position.y + 30, 90);
        setClip(z); turnSpools(p, t);
      };
    } else if (style === "resin") {
      // Elegoo Saturn: black base, orange lid. Formlabs Form 4: grey base, orange lid.
      const formlabs = printer.brand === "Formlabs";
      const baseMat = mat(formlabs ? 0xd9dde1 : 0x1e2125, { metalness: 0.2 }), alu = mat(0xdde2e7, { metalness: 0.7, roughness: 0.35 });
      world.add(box(vx + 90, vy + 110, 110, baseMat, 0, 0, -56));
      const scr = screen(90, 56); scr.position.set(vx / 2 - 30, -(vy + 110) / 2 - 4, -50); scr.rotation.x = -0.3; world.add(scr);
      const lcd = new THREE.Mesh(new THREE.PlaneGeometry(vx, vy), new THREE.MeshBasicMaterial({ color: 0x1b2a3a })); lcd.position.z = 0.5; world.add(lcd);
      world.add(new THREE.Mesh(new THREE.BoxGeometry(vx + 24, vy + 24, 24), mat(0xf4b740, { transparent: true, opacity: 0.35 })).translateZ(12));
      const plateGroup = new THREE.Group();
      plateGroup.add(box(vx * 0.95, vy * 0.95, 8, alu, 0, 0, 4));
      plateGroup.add(box(36, 60, 40, alu, -vx / 2 - 24, 0, 24));
      partHolder.rotation.x = Math.PI; plateGroup.add(partHolder);
      world.add(plateGroup);
      world.add(box(34, 60, vz + 120, baseMat, -vx / 2 - 48, 0, (vz + 120) / 2));
      world.add(box(vx + 90, vy + 110, vz + 90, mat(0xff7a00, { transparent: true, opacity: 0.2, depthWrite: false }), 0, 0, (vz + 90) / 2));
      machine.update = (p: number, t: number) => {
        const z = p * partHeight, on = p > 0 && p < 1;
        const peel = on ? Math.max(0, Math.sin(t * 4)) * 6 : 0;
        plateGroup.position.z = 2 + z + peel;
        lcd.material.color.setHex(on && Math.sin(t * 4) < 0 ? 0x7c3aed : 0x1b2a3a);
        setClip(z);
      };
    } else {
      // Formlabs Fuse: a tall white cabinet with a window onto the powder bed.
      const white = mat(0xe8ebee), glass = mat(0x8fa6bd, { transparent: true, opacity: 0.18, depthWrite: false });
      world.add(box(vx + 220, vy + 160, 60, white, 0, 0, -60));
      world.add(box(vx + 220, 20, vz + 160, white, 0, vy / 2 + 80, (vz + 100) / 2));
      world.add(box(20, vy + 160, vz + 160, white, -(vx / 2 + 110), 0, (vz + 100) / 2));
      world.add(box(vx + 240, vy + 180, 30, white, 0, 0, vz + 145));
      world.add(box(20, vy + 160, vz + 160, glass, vx / 2 + 110, 0, (vz + 100) / 2));
      world.add(box(vx + 220, 10, vz + 160, glass, 0, -(vy / 2 + 80), (vz + 100) / 2));
      world.add(partHolder);
      const powder = new THREE.Mesh(new THREE.BoxGeometry(vx, vy, 1), mat(0xf3f1ea, { transparent: true, opacity: 0.55, roughness: 1 }));
      world.add(powder);
      const roller = cyl(6, vx, mat(0xc7ced6, { metalness: 0.7 }), "x"); world.add(roller);
      const laser = new THREE.Mesh(new THREE.SphereGeometry(3, 12, 12), new THREE.MeshBasicMaterial({ color: 0xff2020 })); world.add(laser);
      machine.update = (p: number, t: number) => {
        const z = p * partHeight;
        setClip(z);
        powder.scale.z = Math.max(0.5, z + 2); powder.position.z = (z + 2) / 2 - 1;
        const [x, y] = pathAt((t * 1.5) % 1);
        laser.visible = p > 0 && p < 1; laser.position.set(x, y, z + 2);
        roller.position.set(0, ((t * 0.7) % 1) * vy - vy / 2, z + 8);
      };
    }

    s.machine = machine;
    machine.update(progressRef.current, 0);
    // Frame the whole machine, spool racks included.
    world.updateMatrixWorld(true);
    const fit = new THREE.Box3().setFromObject(world);
    const centre = fit.getCenter(new THREE.Vector3()), radius = fit.getSize(new THREE.Vector3()).length() / 2;
    const dir = new THREE.Vector3(0.62, 0.42, 1).normalize();
    s.camera.position.copy(centre.clone().add(dir.multiplyScalar(radius * 2.95)));
    s.camera.near = Math.max(1, radius / 200); s.camera.far = radius * 40; s.camera.updateProjectionMatrix();
    s.controls.target.copy(centre);
  }, [status, mesh, printer, showOverhangs]);

  const elapsed = progress * hours;
  return <div className="ds-sim">
    <div className="ds-viewer" role="img" aria-label={`Animation of the part printing on the ${printerName(printer)}`}>
      <div ref={mountRef} className="ds-viewer-mount" />
      {status === "loading" && <div className="ds-viewer-note">Loading the printer…</div>}
      {status === "failed" && <div className="ds-viewer-note">The 3D view could not load (it needs an internet connection the first time). The checks and downloads still work.</div>}
    </div>
    <div className="ds-sim-controls">
      <button type="button" className="btn btn-sm btn-primary" disabled={!mesh} onClick={() => {
        if (progressRef.current >= 1) { progressRef.current = 0; setProgress(0); }
        playingRef.current = !playing; setPlaying(!playing);
      }}>{playing ? "Pause" : progress >= 1 ? "Print again" : progress > 0 ? "Resume" : "Start print"}</button>
      <input type="range" min={0} max={1000} value={Math.round(progress * 1000)} aria-label="Print progress" onChange={(e) => { progressRef.current = Number(e.target.value) / 1000; setProgress(progressRef.current); }} />
      <select className="select" value={speed} aria-label="Playback speed" onChange={(e) => { speedRef.current = Number(e.target.value); setSpeed(Number(e.target.value)); }}>
        <option value={0.5}>½×</option><option value={1}>1×</option><option value={3}>3×</option>
      </select>
      <span className="small"><strong>{Math.round(progress * 100)}%</strong> · {fmtTime(elapsed)} of about {fmtTime(hours)}</span>
    </div>
    <p className="small muted">{MOTION_NOTE[printer.kinematics]} This shows how the machine moves; it is not the real tool path.</p>
  </div>;
}
