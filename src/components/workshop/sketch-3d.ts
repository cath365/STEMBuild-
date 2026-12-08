// The 3D side of the drawing board: shows the solid the CAD kernel made from the sketch, standing on
// the plan it was drawn from (the plan lines lie on the ground under it), with feature edges drawn
// like a CAD program. A newly added shape makes the model rise out of the plan.

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { MeshData } from "@/lib/workshop/cad";
import type { SkPt } from "@/lib/workshop/sketch";

export class SketchPreview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 1, 100000);
  private orbit: OrbitControls;
  private root = new THREE.Group();
  private solid: THREE.Group | null = null;
  private plan: THREE.Group | null = null;
  private grid: THREE.GridHelper | null = null;
  private ro: ResizeObserver;
  private rise = 1;
  private fitted = false;
  private bounds = new THREE.Box3();

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.setAttribute("aria-label", "3D model from the sketch: drag to turn, scroll to zoom");
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color("#1b2230");
    this.camera.up.set(0, 0, 1);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enableDamping = true;
    this.scene.add(new THREE.HemisphereLight("#dfe8ff", "#30343c", 1.6));
    const sun = new THREE.DirectionalLight("#ffffff", 1.6); sun.position.set(-1, -2, 3); this.scene.add(sun);
    this.scene.add(this.root);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.fit();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  private resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  private frame() {
    if (this.solid && this.rise < 1) {
      this.rise = Math.min(1, this.rise + 1 / 36);
      const e = 1 - (1 - this.rise) ** 3;
      this.solid.scale.z = Math.max(0.001, e);
    }
    this.orbit.update();
    this.renderer.render(this.scene, this.camera);
  }

  /** The solid (null clears it); `grow` replays the rising animation. */
  setSolid(mesh: MeshData | null, colour: string, grow: boolean) {
    if (this.solid) { this.root.remove(this.solid); dispose(this.solid); this.solid = null; }
    if (!mesh || !mesh.indices.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(mesh.positions, 3));
    g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    const flat = g.toNonIndexed(); flat.computeVertexNormals();
    const group = new THREE.Group();
    group.add(new THREE.Mesh(flat, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
    group.add(new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), new THREE.LineBasicMaterial({ color: "#0b1220" })));
    g.dispose();
    this.solid = group;
    this.root.add(group);
    this.bounds.setFromObject(group);
    if (grow) { this.rise = 0; group.scale.z = 0.001; }
    if (!this.fitted) { this.fit(); this.fitted = true; }
  }

  /** The plan lines on the ground (add shapes blue, cut shapes red) and a grid under them. */
  /** The plan drawn on the ground: closed outlines, and open lines (`open`); flat drawing lines in grey. */
  setPlan(outlines: { polys: SkPt[][]; cut: boolean; open?: boolean; flat?: boolean }[], grid: number) {
    if (this.plan) { this.root.remove(this.plan); dispose(this.plan); }
    if (this.grid) { this.root.remove(this.grid); this.grid.geometry.dispose(); (this.grid.material as THREE.Material).dispose(); }
    const plan = new THREE.Group();
    const box = new THREE.Box2();
    for (const o of outlines) for (const p of o.polys) {
      if (p.length < 2) continue;
      const pts = (o.open ? p : [...p, p[0]]).map(([x, y]) => { box.expandByPoint(new THREE.Vector2(x, y)); return new THREE.Vector3(x, y, 0.05); });
      plan.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: o.flat ? "#b8c0cc" : o.cut ? "#ff6b6b" : "#6cb6ff" })));
    }
    this.plan = plan; this.root.add(plan);
    const size = box.isEmpty() ? 200 : Math.max(box.max.x - box.min.x, box.max.y - box.min.y) * 1.6 + 40;
    const step = grid > 0 ? grid * Math.max(1, Math.ceil(size / grid / 60)) : 10;
    const div = Math.max(2, Math.min(200, Math.round(size / step)));
    const gh = new THREE.GridHelper(div * step, div, "#4a5568", "#2d3748");
    gh.rotation.x = Math.PI / 2;
    const c = box.isEmpty() ? new THREE.Vector2() : box.getCenter(new THREE.Vector2());
    gh.position.set(Math.round(c.x / step) * step, Math.round(c.y / step) * step, -0.05);
    this.grid = gh; this.root.add(gh);
    if (!this.solid && !box.isEmpty()) this.bounds.set(new THREE.Vector3(box.min.x, box.min.y, 0), new THREE.Vector3(box.max.x, box.max.y, 1));
  }

  /** Looks at the model from the front-left corner, above (the usual CAD "iso" view). */
  fit() {
    const b = this.bounds.isEmpty() ? new THREE.Box3(new THREE.Vector3(-50, -50, 0), new THREE.Vector3(50, 50, 20)) : this.bounds;
    const c = b.getCenter(new THREE.Vector3()), r = Math.max(10, b.getSize(new THREE.Vector3()).length() / 2);
    const d = r / Math.sin((this.camera.fov * Math.PI) / 360) * 1.1;
    this.camera.position.copy(c).add(new THREE.Vector3(-0.55, -1, 0.75).normalize().multiplyScalar(d));
    this.camera.near = d / 100; this.camera.far = d * 20; this.camera.updateProjectionMatrix();
    this.orbit.target.copy(c); this.orbit.update();
  }

  destroy() {
    this.renderer.setAnimationLoop(null);
    this.ro.disconnect(); this.orbit.dispose();
    dispose(this.root);
    this.renderer.dispose(); this.renderer.domElement.remove();
  }
}

function dispose(o: THREE.Object3D) {
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((q) => q.dispose()); else mat?.dispose();
  });
}
