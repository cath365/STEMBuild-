"use client";
/* eslint-disable react-hooks/immutability -- Three.js objects are imperative scene resources owned by refs, not React state. */

import { useEffect, useRef, useState } from "react";
import { triangleNormal, type Mesh, type Vec3 } from "@/lib/design/mesh";
import { partById, type PlacedPart } from "@/lib/design/engineering";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function remoteImport(url: string): Promise<Record<string, Any>> {
  const importer = new Function("url", "return import(url)") as (url: string) => Promise<Record<string, Any>>;
  return importer(url);
}

// Same pinned Three.js build the 3D Lab uses, so browsers share the cached copy.
const THREE_URL = "https://esm.sh/three@0.180.0";
const ORBIT_URL = "https://esm.sh/three@0.180.0/examples/jsm/controls/OrbitControls.js";

type Props = {
  mesh: Mesh | null;
  /** Parts drawn on top of the frame (design view only). */
  parts?: PlacedPart[];
  plateTop?: number;
  /** Printer build volume to draw as a box (print view). */
  buildVolume?: Vec3 | null;
  showOverhangs?: boolean;
  label: string;
};

export function DesignViewer({ mesh, parts = [], plateTop = 0, buildVolume = null, showOverhangs = false, label }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const state = useRef<Any>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [THREE, orbit] = await Promise.all([remoteImport(THREE_URL), remoteImport(ORBIT_URL)]);
        if (cancelled || !mountRef.current) return;
        const mount = mountRef.current;
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0xf3f7fb);
        const camera = new THREE.PerspectiveCamera(40, 1, 1, 20000);
        camera.position.set(220, 260, 320);
        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        mount.appendChild(renderer.domElement);
        const controls = new orbit.OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        scene.add(new THREE.HemisphereLight(0xffffff, 0x8090a0, 1.8));
        const key = new THREE.DirectionalLight(0xffffff, 2.2);
        key.position.set(200, 400, 250);
        scene.add(key);
        const content = new THREE.Group();
        scene.add(content);
        const resize = () => {
          const w = mount.clientWidth || 600, h = mount.clientHeight || 420;
          renderer.setSize(w, h);
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
        };
        const ro = new ResizeObserver(resize);
        ro.observe(mount);
        resize();
        let frame = 0;
        const loop = () => { frame = requestAnimationFrame(loop); controls.update(); renderer.render(scene, camera); };
        loop();
        state.current = { THREE, scene, camera, renderer, controls, content, ro, stop: () => cancelAnimationFrame(frame), framed: false };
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
      s.content.traverse((o: Any) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      s.renderer.dispose(); s.renderer.domElement.remove();
      state.current = null;
    };
  }, []);

  // Rebuild the scene contents whenever the model changes.
  useEffect(() => {
    const s = state.current;
    if (status !== "ready" || !s) return;
    const { THREE, content } = s;
    content.traverse((o: Any) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    content.clear();
    // Design coordinates are z-up millimetres; Three.js is y-up. Map (x, y, z) → (x, z, -y).
    content.rotation.x = -Math.PI / 2;

    let maxSize = 120;
    if (mesh && mesh.triangles.length) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(mesh.triangles, 3));
      geometry.computeVertexNormals();
      let material;
      if (showOverhangs) {
        const colors = new Float32Array(mesh.triangles.length);
        let minZ = Infinity;
        for (let i = 2; i < mesh.triangles.length; i += 3) minZ = Math.min(minZ, mesh.triangles[i]);
        for (let i = 0; i < mesh.triangles.length; i += 9) {
          const { n } = triangleNormal(mesh.triangles, i);
          const low = Math.min(mesh.triangles[i + 2], mesh.triangles[i + 5], mesh.triangles[i + 8]) - minZ;
          const over = n[2] < -0.707 && low > 0.2;
          for (let k = 0; k < 3; k++) colors.set(over ? [0.96, 0.45, 0.2] : [0.42, 0.62, 0.86], i + k * 3);
        }
        geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05, side: THREE.DoubleSide });
      } else {
        material = new THREE.MeshStandardMaterial({ color: 0x6b7d91, roughness: 0.55, metalness: 0.1, side: THREE.DoubleSide });
      }
      content.add(new THREE.Mesh(geometry, material));
      geometry.computeBoundingBox();
      const b = geometry.boundingBox;
      maxSize = Math.max(maxSize, b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
    }

    for (const placed of parts) {
      const spec = partById(placed.partId);
      if (!spec) continue;
      const isProp = spec.category === "prop";
      const z = isProp ? plateTop + 22 : plateTop;
      const geo = spec.shape === "circle"
        ? new THREE.CylinderGeometry(spec.w / 2, spec.w / 2, isProp ? 1.2 : spec.h, 32)
        : new THREE.BoxGeometry(spec.w, spec.h, spec.d);
      const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.color), roughness: 0.5, transparent: isProp, opacity: isProp ? 0.35 : 1 });
      const m = new THREE.Mesh(geo, mat);
      // Cylinders/boxes are built y-up; turn them to z-up inside the rotated group.
      m.rotation.x = Math.PI / 2;
      m.rotation.y = 0;
      const holder = new THREE.Group();
      holder.position.set(placed.x, placed.y, z + (isProp ? 0 : spec.h / 2));
      holder.rotation.z = (placed.rotation * Math.PI) / 180;
      holder.add(m);
      content.add(holder);
    }

    if (buildVolume) {
      const [bx, by, bz] = buildVolume;
      const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(bx, by, bz)), new THREE.LineBasicMaterial({ color: 0x0172e5 }));
      box.position.set(0, 0, bz / 2);
      content.add(box);
      const bed = new THREE.Mesh(new THREE.PlaneGeometry(bx, by), new THREE.MeshStandardMaterial({ color: 0xdfe8f1, roughness: 0.9 }));
      bed.position.z = -0.05;
      content.add(bed);
      maxSize = Math.max(maxSize, bx, by, bz);
    } else {
      const grid = new THREE.GridHelper(Math.ceil(maxSize * 1.6 / 10) * 10, Math.ceil(maxSize * 1.6 / 10), 0xa8bac8, 0xd2dde5);
      grid.rotation.x = Math.PI / 2;
      content.add(grid);
    }

    const fit = maxSize * 1.6;
    s.camera.position.set(fit * 0.7, fit * 0.85, fit * 1.0);
    s.camera.near = Math.max(0.5, fit / 1000);
    s.camera.far = fit * 40;
    s.camera.updateProjectionMatrix();
    s.controls.target.set(0, buildVolume ? buildVolume[2] / 4 : 0, 0);
  }, [status, mesh, parts, plateTop, buildVolume, showOverhangs]);

  return <div className="ds-viewer" aria-label={label} role="img">
    <div ref={mountRef} className="ds-viewer-mount" />
    {status === "loading" && <div className="ds-viewer-note">Loading the 3D view…</div>}
    {status === "failed" && <div className="ds-viewer-note">The 3D view could not load (it needs an internet connection the first time). Every check and export below still works.</div>}
    {status === "ready" && <div className="ds-viewer-hint">Drag to orbit · scroll to zoom · right-drag to pan</div>}
  </div>;
}
