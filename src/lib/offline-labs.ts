"use client";

// "Make available offline": downloads, once and only when the learner asks, everything the labs need
// to work without internet: the Arduino compiler (avr-gcc built for WebAssembly, ~53 MB, fetched from
// the public npm CDNs exactly as an online compile would), the lab pages with their scripts and
// styles, and the ESP32 MicroPython runtime. Everything goes into the browser's Cache Storage, which
// the service worker (public/sw.js) answers from when the network is missing.
// Cache names must match public/sw.js (a unit test checks this).

import { buildProjects } from "@/lib/build-catalog";

export const TOOLCHAIN_CACHE = "stembuild-toolchain-avr-gcc-0.2.0";
export const STATIC_CACHE = "stembuild-static-v7";
export const LAB_CACHE = "stembuild-labs-v1";
export const TOOLCHAIN_BASE = "https://cdn.jsdelivr.net/npm/@horang-corp/avr-gcc-wasm@0.2.0/";
const TOOLCHAIN_MIRROR = "https://unpkg.com/@horang-corp/avr-gcc-wasm@0.2.0/";
const READY_KEY = "/__offline/ready-v1";

/** Pages that must open with no network. */
export function offlinePages() {
  return [
    "/studio", "/projects", "/pcb-studio", "/hardware-lab", "/offline",
    ...buildProjects.flatMap((p) => [`/build/${p.slug}`, `/studio/build/${p.slug}`]),
  ];
}
const MICROPYTHON = ["/micropython/micropython.mjs", "/micropython/micropython.wasm", "/micropython/esp32-worker.js"];

export type OfflineState = { ready: boolean; toolchainFiles: number; toolchainTotal: number };
export type Progress = { stage: "compiler" | "pages" | "done"; doneBytes: number; totalBytes: number; message: string };

export function offlineSupported() {
  return typeof window !== "undefined" && "caches" in window && "serviceWorker" in navigator;
}

export async function offlineState(): Promise<OfflineState> {
  if (!offlineSupported()) return { ready: false, toolchainFiles: 0, toolchainTotal: 0 };
  const labs = await caches.open(LAB_CACHE);
  const marker = await labs.match(READY_KEY);
  if (!marker) return { ready: false, toolchainFiles: 0, toolchainTotal: 0 };
  const info = (await marker.json()) as { files: number; build: string };
  // A new deployment changes the page scripts: refresh once online, but the compiler stays valid.
  return { ready: true, toolchainFiles: info.files, toolchainTotal: info.files };
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>, signal?: AbortSignal) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      const item = items[next++];
      await fn(item);
    }
  }));
}

/** Labs whose main code loads after the page opens: each is opened once so its own scripts are saved. */
const WARM_PAGES = ["/studio", "/studio/build/smart-dustbin", "/build/smart-dustbin", "/pcb-studio", "/hardware-lab"];

/** Open a page in a hidden frame long enough for its on-demand code to load; returns the script files it used. */
function warmInFrame(path: string, signal?: AbortSignal): Promise<string[]> {
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    frame.style.cssText = "position:fixed;left:-10000px;top:0;width:1200px;height:800px;border:0;visibility:hidden";
    const done = () => {
      let used: string[] = [];
      try { used = frame.contentWindow!.performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((p) => p.startsWith("/_next/static/")); } catch { /* cross-origin or gone */ }
      frame.remove();
      resolve(used);
    };
    const timer = window.setTimeout(done, 20000);
    frame.addEventListener("load", () => { window.clearTimeout(timer); window.setTimeout(done, 6000); }, { once: true });
    signal?.addEventListener("abort", () => { window.clearTimeout(timer); done(); }, { once: true });
    frame.src = path;
    document.body.appendChild(frame);
  });
}

type ToolchainList = { version: string; total: number; files: [path: string, size: number, sha256: string][] };
/** The compiler's file list with sizes and SHA-256 fingerprints (shipped with the site, so it is the trusted reference). */
async function toolchainList(signal?: AbortSignal): Promise<ToolchainList> {
  return (await (await fetch("/offline/avr-gcc-wasm-0.2.0.json", { signal })).json()) as ToolchainList;
}
export async function sha256(data: ArrayBuffer | Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", data instanceof Uint8Array ? data.slice().buffer : data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const contentType = (path: string) => (path.endsWith(".wasm") ? "application/wasm" : /\.m?js$/.test(path) ? "text/javascript" : path.endsWith(".json") ? "application/json" : "application/octet-stream");

/** Whether every compiler file is saved on this device. */
export async function compilerSaved(): Promise<boolean> {
  if (!offlineSupported()) return false;
  const list = await toolchainList();
  const cache = await caches.open(TOOLCHAIN_CACHE);
  for (const [path] of list.files) if (!(await cache.match(TOOLCHAIN_BASE + path))) return false;
  return true;
}

/**
 * One file with the saved compiler (≈53 MB), to copy to the other computers in a classroom with a
 * USB stick instead of downloading it on each. Pages are not included: they are small, and code for
 * this website should only ever come from the website itself.
 */
export async function exportOfflinePack(): Promise<Blob> {
  const { zip } = await import("@/lib/zip");
  const list = await toolchainList();
  const cache = await caches.open(TOOLCHAIN_CACHE);
  const files: { name: string; content: Uint8Array }[] = [{ name: "stembuild-offline-pack.json", content: new TextEncoder().encode(JSON.stringify({ kind: "stembuild-offline-pack", toolchain: `avr-gcc-wasm@${list.version}`, files: list.files.length })) }];
  for (const [path] of list.files) {
    const res = await cache.match(TOOLCHAIN_BASE + path);
    if (!res) throw new Error("The compiler is not fully saved on this computer yet: press “Use offline” first.");
    files.push({ name: `avr-gcc-wasm/${path}`, content: new Uint8Array(await res.arrayBuffer()) });
  }
  return new Blob([zip(files) as BlobPart], { type: "application/zip" });
}

/**
 * Load a pack made by `exportOfflinePack` on another computer. Every file must match the SHA-256
 * fingerprint STEMBuild ships, so a damaged or tampered pack cannot put anything else in place.
 */
export async function importOfflinePack(file: Blob, onProgress: (done: number, total: number) => void = () => undefined): Promise<number> {
  const { unzip } = await import("@/lib/zip");
  if (file.size > 120 * 1024 * 1024) throw new Error("That file is too large to be a STEMBuild offline pack.");
  const entries = unzip(new Uint8Array(await file.arrayBuffer()));
  const header = entries.find((e) => e.name === "stembuild-offline-pack.json");
  if (!header) throw new Error("That file is not a STEMBuild offline pack.");
  const list = await toolchainList();
  const byPath = new Map(entries.filter((e) => e.name.startsWith("avr-gcc-wasm/")).map((e) => [e.name.slice("avr-gcc-wasm/".length), e.data]));
  const cache = await caches.open(TOOLCHAIN_CACHE);
  let done = 0;
  for (const [path, size, sha] of list.files) {
    const data = byPath.get(path);
    if (!data || data.length !== size || (await sha256(data)) !== sha) throw new Error(`The pack is incomplete or has been changed (${path}). Make a new pack on a computer where the labs work offline.`);
    await cache.put(TOOLCHAIN_BASE + path, new Response(data.slice(), { headers: { "content-type": contentType(path), "access-control-allow-origin": "*" } }));
    onProgress(++done, list.files.length);
  }
  return done;
}

/** Same-origin script and style files referenced by an HTML page. */
export function assetsIn(html: string) {
  const out = new Set<string>();
  for (const m of html.matchAll(/(?:src|href)="(\/_next\/static\/[^"#?]+)"/g)) out.add(m[1]);
  return [...out];
}

export async function prepareOffline(onProgress: (p: Progress) => void, signal?: AbortSignal): Promise<void> {
  if (!offlineSupported()) throw new Error("This browser cannot store the labs for offline use.");
  await navigator.serviceWorker.register("/sw.js").catch(() => undefined);

  // 1. The compiler: every file of the version-pinned package.
  const list = await toolchainList(signal);
  const toolchain = await caches.open(TOOLCHAIN_CACHE);
  const pageBudget = 6 * 1024 * 1024;   // rough size of pages and scripts, for the progress bar
  const totalBytes = list.total + pageBudget;
  let doneBytes = 0;
  const report = (stage: Progress["stage"], message: string) => onProgress({ stage, doneBytes, totalBytes, message });
  report("compiler", "Saving the Arduino compiler…");
  await pool(list.files, 6, async ([path, size, sha]) => {
    const url = TOOLCHAIN_BASE + path;
    if (!(await toolchain.match(url))) {
      // Slow or patchy connections drop big files: try each mirror, up to 4 rounds, waiting longer each time.
      // Every file is stored as soon as it arrives, so pressing the button again resumes, never restarts.
      let res: Response | null = null;
      for (let attempt = 0; attempt < 4 && !res; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
        for (const base of [TOOLCHAIN_BASE, TOOLCHAIN_MIRROR]) {
          try {
            const r = await fetch(base + path, { mode: "cors", signal });
            // Read the whole body now, so a connection that drops half-way counts as a failure here.
            // Only a file whose SHA-256 matches the fingerprint shipped with STEMBuild is kept.
            if (r.ok) { const body = await r.arrayBuffer(); if (await sha256(body) === sha) { res = new Response(body, { status: 200, headers: r.headers }); break; } }
          } catch (e) { if (signal?.aborted) throw e; }
        }
      }
      if (!res) throw new Error(`The connection dropped while saving ${path}. Press “Use offline” again to continue: everything already saved is kept.`);
      await toolchain.put(url, res);
    }
    doneBytes += size;
    report("compiler", "Saving the Arduino compiler…");
  }, signal);

  // 2. Code the labs load on demand (after the page opens): the AVR simulator, the 3D bench,
  // PCB Studio and its 3D view, and the Hardware Lab. Loading each once saves its script files.
  report("pages", "Saving the lab pages…");
  await Promise.allSettled([
    import("avr8js"), import("@/components/studio/studio-bench-3d"),
    import("@/components/pcb/pcb-studio"), import("@/components/pcb/pcb-3d"),
    import("@/components/hwlab/hardware-lab"),
  ]);

  // 3. Lab pages, the scripts and styles they reference, and every script this page has loaded.
  const labs = await caches.open(LAB_CACHE), statics = await caches.open(STATIC_CACHE);
  const assets = new Set<string>(performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname).filter((p) => p.startsWith("/_next/static/")));
  for (const path of WARM_PAGES) {
    if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    for (const a of await warmInFrame(path, signal)) assets.add(a);
  }
  const pages = offlinePages();
  const perPage = pageBudget / 2 / pages.length;
  await pool(pages, 4, async (path) => {
    const res = await fetch(path, { signal, credentials: "same-origin" });
    if (res.ok) { const html = await res.clone().text(); for (const a of assetsIn(html)) assets.add(a); await labs.put(path, res); }
    doneBytes += perPage;
    report("pages", "Saving the lab pages…");
  }, signal);
  const assetList = [...assets];
  const perAsset = pageBudget / 2 / Math.max(1, assetList.length);
  await pool(assetList, 6, async (path) => {
    if (!(await statics.match(path))) { const res = await fetch(path, { signal }); if (res.ok) await statics.put(path, res); }
    doneBytes += perAsset;
    report("pages", "Saving the lab pages…");
  }, signal);
  await pool([...MICROPYTHON, "/offline/avr-gcc-wasm-0.2.0.json"], 3, async (path) => { const res = await fetch(path, { signal }); if (res.ok) await labs.put(path, res); }, signal);

  await labs.put(READY_KEY, new Response(JSON.stringify({ files: list.files.length, at: Date.now() }), { headers: { "content-type": "application/json" } }));
  doneBytes = totalBytes;
  report("done", "Ready: the labs and the compiler work without internet on this device.");
}

/** Remove everything saved for offline use (frees about 60 MB). */
export async function clearOffline() {
  await Promise.all([caches.delete(TOOLCHAIN_CACHE), caches.delete(LAB_CACHE)]);
}
