// Compiles an Arduino sketch for the Uno with the real AVR GCC toolchain (the WebAssembly build the
// site uses in the browser), from Node. Needs TOOLCHAIN_DIR = the @horang-corp/avr-gcc-wasm package.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { injectSimLibraries } from "../../../src/lib/studio/sim-libraries";

export const TOOLCHAIN = process.env.TOOLCHAIN_DIR;

let installed = false;
function serveLocalFiles() {
  if (installed) return;
  installed = true;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("file:")) {
      // WebAssembly streaming compilation needs the right content type.
      try { return new Response(fs.readFileSync(new URL(url)), { headers: { "content-type": url.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" } }); }
      catch { return new Response("", { status: 404 }); }
    }
    return realFetch(input, init);
  }) as typeof fetch;
}

/** The sketch as the Arduino IDE would build it: Arduino.h included, missing libraries from the simulator. */
export function prepare(sketch: string) {
  const withCore = /#\s*include\s*[<"]Arduino\.h[>"]/.test(sketch) ? sketch : `#include <Arduino.h>\n${sketch}`;
  return injectSimLibraries(withCore);
}

const cache = new Map<string, Promise<{ hex: string; flashBytes: number; fitsTarget: boolean }>>();
export function compileSketch(sketch: string) {
  if (!TOOLCHAIN) throw new Error("TOOLCHAIN_DIR is not set");
  serveLocalFiles();
  let job = cache.get(sketch);
  if (!job) {
    const base = pathToFileURL(path.resolve(TOOLCHAIN) + path.sep);
    job = import(new URL("firmware-builder.js", base).href).then((b) => b.buildFirmware({ source: prepare(sketch), assetsBase: base.href }));
    cache.set(sketch, job);
  }
  return job;
}
