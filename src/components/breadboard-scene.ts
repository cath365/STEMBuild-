// The 3D breadboard bench behind the hole-level editor: realistic parts, studio lighting, orbit
// controls, redrawn only when something changes. Loaded on demand.

import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { BreadboardDocument } from "@/lib/breadboard-workshop";
import { breadboardBench } from "@/lib/parts3d/breadboard";
import { createStudio } from "@/lib/parts3d/studio";
import type { PartModel } from "@/lib/parts3d/kit";

export type BreadboardScene = { paint: (doc: BreadboardDocument, ledOn: boolean) => void; dispose: () => void };

export function createBreadboardScene(host: HTMLElement): BreadboardScene {
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "width:100%;height:100%;display:block";
  host.replaceChildren(canvas);
  const studio = createStudio(canvas, { bench: "mat" });
  const { scene, camera, renderer } = studio;
  studio.key.shadow.camera.left = -160; studio.key.shadow.camera.right = 160; studio.key.shadow.camera.top = 160; studio.key.shadow.camera.bottom = -160;
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.minDistance = 60; controls.maxDistance = 520;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.target.set(-30, 0, 0);
  camera.position.set(-40, 170, 190);
  let bench: PartModel | null = null;
  let dirty = true, raf = 0, dead = false;
  controls.addEventListener("change", () => { dirty = true; });
  const resize = () => { const w = Math.max(1, host.clientWidth), h = Math.max(260, host.clientHeight); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); dirty = true; };
  const ro = new ResizeObserver(resize); ro.observe(host); resize();
  const loop = () => { if (dead) return; raf = requestAnimationFrame(loop); controls.update(); if (!dirty) return; dirty = false; renderer.render(scene, camera); };
  loop();
  return {
    paint(doc, ledOn) {
      if (bench) { scene.remove(bench.group); bench.dispose(); }
      bench = breadboardBench(doc, ledOn);
      scene.add(bench.group);
      dirty = true;
    },
    dispose() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); bench?.dispose(); studio.dispose(); canvas.remove(); },
  };
}
