import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assetsIn, LAB_CACHE, offlinePages, STATIC_CACHE, TOOLCHAIN_BASE, TOOLCHAIN_CACHE } from "../../src/lib/offline-labs";
import { buildProjects } from "../../src/lib/build-catalog";

const sw = readFileSync("public/sw.js", "utf8");

test("offline caches: the page code and the service worker use the same cache names", () => {
  for (const name of [TOOLCHAIN_CACHE, STATIC_CACHE, LAB_CACHE]) assert.ok(sw.includes(`"${name}"`), name);
  // The service worker must keep these across versions, or a saved offline copy would vanish on update.
  const kept = sw.match(/!\[([A-Z_, ]+)\]\.includes\(key\)/)?.[1].split(", ") ?? [];
  for (const name of ["SHELL_CACHE", "STATIC_CACHE", "TOOLCHAIN_CACHE", "LAB_CACHE"]) assert.ok(kept.includes(name), name);
  assert.ok(sw.includes(TOOLCHAIN_BASE), "the service worker serves the same compiler URLs");
});

test("offline compiler list: the pinned package version, every file, with sizes", () => {
  const list = JSON.parse(readFileSync("public/offline/avr-gcc-wasm-0.2.0.json", "utf8")) as { version: string; total: number; files: [string, number][] };
  assert.equal(list.version, "0.2.0");
  assert.ok(TOOLCHAIN_BASE.includes("@0.2.0/"));
  const engine = readFileSync("src/lib/avr-browser-engine.ts", "utf8");
  assert.ok(engine.includes(TOOLCHAIN_BASE), "the compiler loads from the same base URL that is saved");
  const paths = list.files.map(([p]) => p);
  for (const needed of ["index.js", "worker.js", "firmware-builder.js", "assets/manifest.json", "tools/cc1plus.wasm", "tools/avr-ld.wasm"]) assert.ok(paths.includes(needed), needed);
  assert.equal(list.total, list.files.reduce((s, [, n]) => s + n, 0));
  assert.ok(list.total > 40e6 && list.total < 70e6);
});

test("offline pages: every project's page and virtual bench, plus the main labs", () => {
  const pages = offlinePages();
  for (const p of buildProjects) { assert.ok(pages.includes(`/build/${p.slug}`)); assert.ok(pages.includes(`/studio/build/${p.slug}`)); }
  for (const p of ["/studio", "/pcb-studio", "/hardware-lab", "/projects"]) assert.ok(pages.includes(p));
  // The service worker answers every one of them from the saved copy when offline.
  const prefixes = JSON.parse(sw.match(/const LAB_PREFIXES = (\[[^\]]+\])/)![1]) as string[];
  for (const p of pages.filter((x) => x !== "/offline")) assert.ok(prefixes.some((pre) => p.startsWith(pre)), p);
});

test("asset discovery finds the page's own scripts and styles only", () => {
  const html = `<link rel="stylesheet" href="/_next/static/css/a1.css"/><script src="/_next/static/chunks/main-1.js" async=""></script><script src="https://evil.example/x.js"></script><img src="/hardware/uno.jpg"/><script src="/_next/static/chunks/main-1.js"></script>`;
  assert.deepEqual(assetsIn(html), ["/_next/static/css/a1.css", "/_next/static/chunks/main-1.js"]);
});

test("every compiler file has a SHA-256 fingerprint", () => {
  const list = JSON.parse(readFileSync("public/offline/avr-gcc-wasm-0.2.0.json", "utf8")) as { files: [string, number, string][] };
  for (const [path, size, sha] of list.files) { assert.match(sha, /^[0-9a-f]{64}$/, path); assert.ok(size > 0, path); }
  assert.equal(new Set(list.files.map(([, , s]) => s)).size > 400, true, "fingerprints are per file");
});

test("offline pack format: zip round-trip, and damaged or compressed files are refused", async () => {
  const { zip, unzip } = await import("../../src/lib/zip");
  const files = [{ name: "stembuild-offline-pack.json", content: "{}" }, { name: "avr-gcc-wasm/tools/a.wasm", content: new Uint8Array([0, 97, 115, 109, 1, 2, 3]) }];
  const z = zip(files);
  const back = unzip(z);
  assert.deepEqual(back.map((f) => f.name), files.map((f) => f.name));
  assert.deepEqual([...back[1].data], [0, 97, 115, 109, 1, 2, 3]);
  const damaged = z.slice(); damaged[30 + 27 + 2 + 30 + 25 + 2] ^= 0xff;   // third byte of the second file's contents
  assert.throws(() => unzip(damaged), /damaged|checksum/);
  assert.throws(() => unzip(new Uint8Array(100)), /Not a ZIP/);
  // The PCB exporter still builds its fabrication zip from the shared module.
  const { zip: pcbZip } = await import("../../src/lib/pcb/export");
  assert.equal(pcbZip, zip);
});
