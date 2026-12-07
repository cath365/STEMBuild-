import { graphicsMode } from "@/lib/graphics-setting";
// A photographic studio for the hardware models: physically based rendering with tone mapping,
// image-based reflections (a neutral room), a key light with soft shadows, and a bench surface.

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export type Studio = { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; key: THREE.DirectionalLight; bench: THREE.Mesh; dispose: () => void };

export function createStudio(canvas: HTMLCanvasElement, o: { background?: number | null; bench?: "mat" | "wood" | "none"; lowPower?: boolean; preserve?: boolean } = {}): Studio {
  // Software rendering (no graphics card) is slow: drop shadows and anti-aliasing there.
  const mode = graphicsMode();
  if (mode === "light" || (mode === "auto" && !o.lowPower && softwareGl())) o = { ...o, lowPower: true };
  else if (mode === "full") o = { ...o, lowPower: false };
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !o.lowPower, alpha: o.background === null, preserveDrawingBuffer: !!o.preserve, powerPreference: o.lowPower ? "low-power" : "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, o.lowPower ? 1 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.82;
  renderer.shadowMap.enabled = !o.lowPower;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  if (o.background !== null) scene.background = new THREE.Color(o.background ?? 0x1b1d21);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.5;
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(32, 1, 1, 6000);
  const key = new THREE.DirectionalLight(0xfff6ea, 2.9);
  key.position.set(-180, 320, 220);
  key.castShadow = !o.lowPower;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.6;
  key.shadow.radius = 4;
  const sc = key.shadow.camera; sc.left = -260; sc.right = 260; sc.top = 260; sc.bottom = -260; sc.near = 10; sc.far = 1200;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.5); fill.position.set(260, 140, -120); scene.add(fill);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x2a2622, 0.18));
  // Bench: a dark-green self-healing cutting mat with a grid, or plain wood.
  const benchMat = o.bench === "wood" ? woodMaterial() : matMaterial();
  const bench = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1000), benchMat);
  bench.rotation.x = -Math.PI / 2; bench.receiveShadow = true; bench.name = "bench";
  bench.visible = o.bench !== "none";
  scene.add(bench);
  return {
    renderer, scene, camera, key, bench,
    dispose: () => { env.dispose(); benchMat.map?.dispose(); benchMat.dispose(); bench.geometry.dispose(); renderer.dispose(); },
  };
}

function matMaterial(): THREE.MeshStandardMaterial {
  if (typeof document === "undefined") return new THREE.MeshStandardMaterial({ color: 0x24443a, roughness: 0.9 });
  const c = document.createElement("canvas"); c.width = c.height = 1024;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#1d3b32"; ctx.fillRect(0, 0, 1024, 1024);
  // Fine noise for the rubbery surface.
  const img = ctx.getImageData(0, 0, 1024, 1024);
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 10; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  ctx.putImageData(img, 0, 0);
  // 10 mm grid with heavier lines every 50 mm (texture covers 200 mm).
  ctx.strokeStyle = "rgba(220,236,226,0.22)";
  for (let i = 0; i <= 20; i++) { ctx.lineWidth = i % 5 === 0 ? 2.2 : 1; const p = (i / 20) * 1024; ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 1024); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(1024, p); ctx.stroke(); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(7, 5); tex.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88, metalness: 0 });
}
function woodMaterial(): THREE.MeshStandardMaterial {
  if (typeof document === "undefined") return new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: 0.7 });
  const c = document.createElement("canvas"); c.width = 1024; c.height = 512;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#9a7148"; ctx.fillRect(0, 0, 1024, 512);
  for (let i = 0; i < 160; i++) {
    ctx.strokeStyle = `rgba(${60 + Math.random() * 40},${40 + Math.random() * 20},20,${0.08 + Math.random() * 0.12})`;
    ctx.lineWidth = 1 + Math.random() * 3; const y = Math.random() * 512;
    ctx.beginPath(); ctx.moveTo(0, y); for (let x = 0; x <= 1024; x += 64) ctx.lineTo(x, y + Math.sin(x / 90 + i) * 6); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(2, 2);
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62 });
}

/** Point the camera at a box from a three-quarter view, filling the frame. */
export function frame(camera: THREE.PerspectiveCamera, target: THREE.Object3D, o: { azimuth?: number; elevation?: number; margin?: number } = {}) {
  const b = new THREE.Box3().setFromObject(target);
  const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
  const r = s.length() * 0.5 * (o.margin ?? 1.0);
  const dist = r / Math.tan((camera.fov * Math.PI) / 360) / Math.min(1, camera.aspect);
  const az = o.azimuth ?? -0.6, el = o.elevation ?? 0.62;
  camera.position.set(c.x + dist * Math.cos(el) * Math.sin(az), c.y + dist * Math.sin(el), c.z + dist * Math.cos(el) * Math.cos(az));
  camera.lookAt(c);
  camera.near = Math.max(0.5, dist / 50); camera.far = dist * 20; camera.updateProjectionMatrix();
  return c;
}

/** True when WebGL runs on the CPU (SwiftShader, llvmpipe, Microsoft Basic Render Driver). */
function softwareGl(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch { return false; }
}
