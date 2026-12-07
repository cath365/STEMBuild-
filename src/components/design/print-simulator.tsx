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
    const metal = new THREE.MeshStandardMaterial({ color: 0x3d4652, roughness: 0.5, metalness: 0.4 });
    const alu = new THREE.MeshStandardMaterial({ color: 0xc3ccd6, roughness: 0.4, metalness: 0.6 });
    const bedMat = new THREE.MeshStandardMaterial({ color: printer.technology === "FDM" ? 0x2b2f36 : 0x9aa5b1, roughness: 0.7, metalness: 0.2 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.4 });
    const box = (w: number, d: number, h: number, mat: Any) => new THREE.Mesh(new THREE.BoxGeometry(w, d, h), mat);
    const frameEdges = (w: number, d: number, h: number, color = 0x5b6673) => { const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(w, d, h)), new THREE.LineBasicMaterial({ color })); return e; };
    const beam = Math.max(8, Math.max(vx, vy) * 0.04);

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

    const machine: Any = { update: () => undefined };
    // Keep the part below height z (in its own coordinates) and hide the rest, wherever the part has moved.
    // Nothing exists before the first layer; a hair of slack stops the bottom face flickering against the bed.
    const setClip = (z: number) => {
      partHolder.visible = z > 0;
      partHolder.updateWorldMatrix(true, false);
      clip.set(new THREE.Vector3(0, 0, -1), z - 0.01).applyMatrix4(partHolder.matrixWorld);
    };
    const head = new THREE.Group();
    const hotend = box(Math.max(30, vx * 0.12), Math.max(30, vx * 0.12), Math.max(36, vz * 0.12), headMat);
    hotend.position.z = Math.max(36, vz * 0.12) / 2 + 4;
    const nozzle = new THREE.Mesh(new THREE.ConeGeometry(3, 8, 12), new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.8, roughness: 0.3 }));
    nozzle.rotation.x = -Math.PI / 2; nozzle.position.z = 2;
    head.add(hotend, nozzle);

    // Zig-zag path over the part outline for the current layer (an illustration, not a real toolpath).
    const pathAt = (t: number) => {
      const lines = 8, line = Math.floor(t * lines) % lines, along = (t * lines) % 1;
      const x = bounds.min[0] + (bounds.max[0] - bounds.min[0]) * (line % 2 ? 1 - along : along);
      const y = bounds.min[1] + (bounds.max[1] - bounds.min[1]) * (line / (lines - 1));
      return [x, y];
    };

    if (printer.kinematics === "bedslinger") {
      const baseSlab = box(vx + 120, vy * 0.9, 30, metal); baseSlab.position.z = -45; world.add(baseSlab);
      const bedGroup = new THREE.Group();
      const bed = box(vx + 10, vy + 10, 6, bedMat); bed.position.z = -3; bedGroup.add(bed, partHolder);
      world.add(bedGroup);
      const column = box(beam, beam * 1.6, vz + 120, metal); column.position.set(vx / 2 + 50, 0, (vz + 120) / 2 - 30); world.add(column);
      const xBeam = box(vx + 120, beam, beam, alu); world.add(xBeam);
      world.add(head);
      machine.update = (p: number, t: number) => {
        const z = p * partHeight;
        const [x, y] = pathAt((t * 0.6) % 1);
        const moving = p > 0 && p < 1;
        bedGroup.position.y = moving ? -y : 0; // the bed moves under a head fixed in Y
        head.position.set(moving ? x : vx / 2, 0, z + 1);
        xBeam.position.set(15, 0, z + 1 + Math.max(36, vz * 0.12) / 2 + 4);
        setClip(z);
      };
    } else if (printer.kinematics === "corexy" || printer.kinematics === "gantry") {
      const isGantry = printer.kinematics === "gantry";
      const H = vz + 40;
      const frame = frameEdges(vx + 80, vy + 80, H + 60); frame.position.z = (H + 60) / 2 - 30; world.add(frame);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) { const post = box(beam, beam, H + 60, isGantry ? alu : metal); post.position.set(sx * (vx / 2 + 40), sy * (vy / 2 + 40), (H + 60) / 2 - 30); world.add(post); }
      const bedGroup = new THREE.Group();
      const bed = box(vx + 10, vy + 10, 8, bedMat); bed.position.z = -4; bedGroup.add(bed, partHolder);
      world.add(bedGroup);
      const yBeam = box(vx + 80, beam, beam, alu); world.add(yBeam);
      world.add(head);
      machine.update = (p: number, t: number) => {
        const z = p * partHeight;
        const [x, y] = pathAt((t * 0.9) % 1);
        const moving = p > 0 && p < 1;
        if (isGantry) {
          bedGroup.position.z = 0; // bed fixed; gantry rises
          head.position.set(moving ? x : 0, moving ? y : -vy / 2, z + 1);
        } else {
          bedGroup.position.z = vz - z; // bed drops so the top layer stays at the nozzle
          head.position.set(moving ? x : 0, moving ? y : 0, vz + 1);
        }
        yBeam.position.set(0, head.position.y, head.position.z + Math.max(36, vz * 0.12) / 2 + 4);
        setClip(z);
      };
    } else if (printer.kinematics === "msla") {
      const base = box(vx + 80, vy + 80, 90, metal); base.position.z = -45; world.add(base);
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(vx, vy), new THREE.MeshBasicMaterial({ color: 0x1b2a3a })); screen.position.z = 0.5; world.add(screen);
      const vat = new THREE.Mesh(new THREE.BoxGeometry(vx + 20, vy + 20, 22), new THREE.MeshStandardMaterial({ color: 0xf4b740, transparent: true, opacity: 0.35 })); vat.position.z = 12; world.add(vat);
      const plateGroup = new THREE.Group();
      const plate = box(vx * 0.95, vy * 0.95, 8, alu); plate.position.z = 4; plateGroup.add(plate);
      const arm = box(beam, beam * 2, 40, alu); arm.position.set(-vx / 2 - 20, 0, 24); plateGroup.add(arm);
      // The part hangs upside down: its first layer is stuck to the plate.
      partHolder.rotation.x = Math.PI; plateGroup.add(partHolder);
      world.add(plateGroup);
      const tower = box(beam, beam * 2, vz + 120, metal); tower.position.set(-vx / 2 - 40, 0, (vz + 120) / 2); world.add(tower);
      const lid = new THREE.Mesh(new THREE.BoxGeometry(vx + 80, vy + 80, vz + 80), new THREE.MeshStandardMaterial({ color: 0xff8a00, transparent: true, opacity: 0.12 })); lid.position.z = (vz + 80) / 2; world.add(lid);
      machine.update = (p: number, t: number) => {
        const z = p * partHeight;
        const peel = p > 0 && p < 1 ? Math.max(0, Math.sin(t * 4)) * 6 : 0;
        plateGroup.position.z = 2 + z + peel; // plate lifts the cured part out of the vat
        (screen.material as Any).color.setHex(p > 0 && p < 1 && Math.sin(t * 4) < 0 ? 0x7c3aed : 0x1b2a3a); // UV layer exposure
        setClip(z); // the part's first layers are the ones stuck to the plate
      };
    } else {
      const chamber = frameEdges(vx + 40, vy + 40, vz + 40, 0x8a96a3); chamber.position.z = (vz + 40) / 2 - 20; world.add(chamber);
      const cabinet = box(vx + 160, vy + 120, 40, metal); cabinet.position.z = -40; world.add(cabinet);
      world.add(partHolder);
      const powder = new THREE.Mesh(new THREE.BoxGeometry(vx, vy, 1), new THREE.MeshStandardMaterial({ color: 0xf3f1ea, transparent: true, opacity: 0.55, roughness: 1 }));
      world.add(powder);
      const roller = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, vx, 16), alu); roller.rotation.z = Math.PI / 2; world.add(roller);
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
    const size = Math.max(vx, vy, vz) + 160;
    s.camera.position.set(size * 0.95, size * 0.9, size * 1.25);
    s.camera.near = Math.max(1, size / 500); s.camera.far = size * 30; s.camera.updateProjectionMatrix();
    s.controls.target.set(0, vz * 0.35, 0);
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
