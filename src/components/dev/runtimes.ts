"use client";

// The language engines, each downloaded only when first used and then cached by the browser:
// Pyodide (CPython on WebAssembly), the TypeScript compiler, sql.js (SQLite on WebAssembly), and
// for C++ the avr-gcc compiler plus the ATmega328P emulator the Virtual Arduino uses.

import { WORKER_SOURCE, type TestCase, type TestResult } from "@/lib/equipment/coding";
import { cppHarness, readCppResults, type CppTest } from "@/lib/dev/exercises";
import { NODE_WORKER_SOURCE } from "@/lib/dev/shell";
import { CI_WORKER_SOURCE } from "@/lib/dev/hub";
import { SQLJS_BASE } from "@/lib/dev/sql";

/** Adds a script tag; on a failed download it tries once more (mobile and school networks drop requests). */
async function loadScript(src: string, check: () => boolean): Promise<void> {
  try { await loadScriptOnce(src, check); }
  catch { await new Promise((r) => setTimeout(r, 1500)); await loadScriptOnce(src, check); }
}
function loadScriptOnce(src: string, check: () => boolean): Promise<void> {
  if (check()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => (check() ? resolve() : reject(new Error(`${src} loaded but did not start`)));
    s.onerror = () => { s.remove(); reject(new Error(`Could not download ${src.split("/").slice(2, 3)[0]}. Check your internet connection and try again.`)); };
    document.head.appendChild(s);
  });
}

// ---- Python ---------------------------------------------------------------------------------
export const PYODIDE_URL = "https://cdn.jsdelivr.net/pyodide/v0.26.4/full/";
export type Pyodide = { runPythonAsync: (code: string) => Promise<unknown>; loadPackage: (names: string[], o?: { messageCallback?: (m: string) => void; errorCallback?: (m: string) => void }) => Promise<unknown> };
const PY_PACKAGES = ["numpy", "pandas", "matplotlib", "scipy", "scikit-learn"];
const IMPORT_NAME: Record<string, string> = { sklearn: "scikit-learn" };
/** The Pyodide packages a program imports (only the big scientific ones need downloading). */
export function packagesFor(code: string): string[] {
  const found = new Set<string>();
  for (const m of code.matchAll(/^\s*(?:import|from)\s+([A-Za-z_]\w*)/gm)) { const name = IMPORT_NAME[m[1]] ?? m[1]; if (PY_PACKAGES.includes(name)) found.add(name); }
  return [...found];
}
type PyWindow = { loadPyodide?: (opts: { indexURL: string }) => Promise<Pyodide> };
let pyodide: Promise<Pyodide> | null = null;
export function loadPython(): Promise<Pyodide> {
  pyodide ??= loadScript(`${PYODIDE_URL}pyodide.js`, () => !!(window as unknown as PyWindow).loadPyodide)
    .then(() => (window as unknown as PyWindow).loadPyodide!({ indexURL: PYODIDE_URL }))
    .catch((e) => { pyodide = null; throw e; });
  return pyodide;
}

/** Runs a Python program, returning what it printed (and the error, if it failed). */
export async function runPython(code: string, onStatus?: (s: string) => void): Promise<{ out: string; error?: string }> {
  onStatus?.("Starting Python…");
  const py = await loadPython();
  const pkgs = packagesFor(code);
  if (pkgs.length) {
    onStatus?.(`Downloading ${pkgs.join(", ")} (once, then cached)…`);
    for (let attempt = 1; ; attempt++) {
      const errors: string[] = [];
      await py.loadPackage(pkgs, { errorCallback: (m) => errors.push(m), messageCallback: () => undefined });
      if (!errors.length) break;
      if (attempt >= 2) throw new Error(`Could not download the Python package${pkgs.length > 1 ? "s" : ""} ${pkgs.join(", ")}. Check your internet connection and run again.\n${errors.join("\n")}`);
      onStatus?.("Download failed, trying again…");
    }
  }
  onStatus?.("Running…");
  const json = await py.runPythonAsync(`
import sys, io, json, traceback, warnings
# pandas 2.2 warns about a future dependency on every import; it is not about the learner's code.
warnings.filterwarnings('ignore', message='(?s).*Pyarrow will become a required dependency')
_buf = io.StringIO()
_old = sys.stdout, sys.stderr
sys.stdout = sys.stderr = _buf
_err = None
try:
    exec(compile(${JSON.stringify(code)}, 'main.py', 'exec'), {'__name__': '__main__'})
except SystemExit:
    pass
except BaseException:
    _tb = traceback.format_exc().splitlines()
    _err = '\\n'.join([_tb[0]] + [l for l in _tb[1:] if 'File "<exec>"' not in l and '_pyodide' not in l])
finally:
    sys.stdout, sys.stderr = _old
json.dumps({'out': _buf.getvalue(), 'error': _err})
`);
  const r = JSON.parse(String(json)) as { out: string; error: string | null };
  return { out: r.out, error: r.error ?? undefined };
}

// ---- JavaScript (Web Workers with a time limit) ----------------------------------------------
function inWorker<T>(source: string, message: unknown, timeoutMs: number): Promise<T | { timeout: true }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    const worker = new Worker(url);
    const end = () => { clearTimeout(timer); worker.terminate(); URL.revokeObjectURL(url); };
    const timer = setTimeout(() => { end(); resolve({ timeout: true }); }, timeoutMs);
    worker.onmessage = (e) => { end(); resolve(e.data as T); };
    worker.onerror = (e) => { end(); resolve({ error: e.message } as T); };
    worker.postMessage(message);
  });
}
export type TestRun = { results: TestResult[]; logs: string[]; note?: string };
export async function runJsTests(code: string, tests: TestCase[]): Promise<TestRun> {
  const r = await inWorker<TestRun & { error?: string }>(WORKER_SOURCE, { code, tests }, 4000);
  if ("timeout" in r) return { results: [], logs: [], note: "Stopped after 4 seconds: does your code have an infinite loop?" };
  if (r.error) return { results: [], logs: [], note: r.error };
  return r;
}
export async function runNode(files: Record<string, string>, entry: string, args: string[] = []): Promise<{ out: string; code: number }> {
  const r = await inWorker<{ out: string; code: number; error?: string }>(NODE_WORKER_SOURCE, { files, entry, args }, 5000);
  if ("timeout" in r) return { out: "Stopped after 5 seconds (an infinite loop?)", code: 124 };
  if (r.error) return { out: r.error, code: 1 };
  return r;
}
export async function runCi(tree: Record<string, string>): Promise<{ file: string; pass: boolean; output: string }[]> {
  const r = await inWorker<{ file: string; pass: boolean; output: string }[]>(CI_WORKER_SOURCE, { tree }, 8000);
  if ("timeout" in r) return [{ file: "(all tests)", pass: false, output: "✗ The test run was stopped after 8 seconds (an infinite loop?)" }];
  if (!Array.isArray(r)) return [{ file: "(all tests)", pass: false, output: `✗ ${(r as { error?: string }).error ?? "The test runner crashed"}` }];
  return r;
}

// ---- TypeScript ------------------------------------------------------------------------------
export const TS_VERSION = "5.8.3";
const TS_BASE = `https://cdn.jsdelivr.net/npm/typescript@${TS_VERSION}/lib/`;
const TS_LIBS = ["lib.es5.d.ts", "lib.decorators.d.ts", "lib.decorators.legacy.d.ts", "lib.es2015.core.d.ts", "lib.es2015.collection.d.ts", "lib.es2015.iterable.d.ts", "lib.es2015.symbol.d.ts", "lib.es2015.symbol.wellknown.d.ts", "lib.es2015.generator.d.ts", "lib.es2015.promise.d.ts", "lib.es2016.array.include.d.ts", "lib.es2017.object.d.ts", "lib.es2017.string.d.ts", "lib.es2019.array.d.ts", "lib.es2019.object.d.ts", "lib.es2022.array.d.ts"];
const PRELUDE = "declare var console: { log(...data: any[]): void; error(...data: any[]): void; warn(...data: any[]): void; table(data: any): void };\n";
type TsApi = {
  createSourceFile: (n: string, t: string, target: number, setParents?: boolean) => unknown;
  createProgram: (o: { rootNames: string[]; options: Record<string, unknown>; host: unknown }) => { getSemanticDiagnostics(): Diag[]; getSyntacticDiagnostics(): Diag[] };
  transpileModule: (src: string, o: { compilerOptions: Record<string, unknown> }) => { outputText: string };
  flattenDiagnosticMessageText: (m: unknown, nl: string) => string;
  ScriptTarget: { ES2022: number }; ModuleKind: { None: number };
};
type Diag = { file?: { fileName: string; getLineAndCharacterOfPosition(p: number): { line: number; character: number } }; start?: number; messageText: unknown; code: number };
let tsLoad: Promise<{ ts: TsApi; libs: Record<string, string> }> | null = null;
function loadTs() {
  tsLoad ??= (async () => {
    await loadScript(`${TS_BASE}typescript.js`, () => !!(window as unknown as { ts?: TsApi }).ts);
    const libs = Object.fromEntries(await Promise.all(TS_LIBS.map(async (n) => { const r = await fetch(TS_BASE + n); if (!r.ok) throw new Error(`Could not download ${n}`); return [n, await r.text()] as const; })));
    return { ts: (window as unknown as { ts: TsApi }).ts, libs };
  })().catch((e) => { tsLoad = null; throw e; });
  return tsLoad;
}
/** Type-checks with the real TypeScript compiler and returns the JavaScript it emits. */
export async function compileTs(code: string): Promise<{ js: string; errors: string[] }> {
  const { ts, libs } = await loadTs();
  const files: Record<string, string> = { ...libs, "prelude.d.ts": PRELUDE, "main.ts": code };
  const options = { noLib: true, strict: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, noEmit: true, types: [] };
  const cache = new Map<string, unknown>();
  const host = {
    getSourceFile: (n: string) => { if (!(n in files)) return undefined; if (!cache.has(n) || n === "main.ts") cache.set(n, ts.createSourceFile(n, files[n], ts.ScriptTarget.ES2022, true)); return cache.get(n); },
    getDefaultLibFileName: () => "lib.es5.d.ts", writeFile: () => undefined, getCurrentDirectory: () => "", getDirectories: () => [],
    fileExists: (n: string) => n in files, readFile: (n: string) => files[n], getCanonicalFileName: (n: string) => n, useCaseSensitiveFileNames: () => true, getNewLine: () => "\n",
  };
  const program = ts.createProgram({ rootNames: Object.keys(files), options, host });
  const diags = [...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics()].filter((d) => d.file?.fileName === "main.ts");
  const errors = diags.map((d) => { const p = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start) : null; return `main.ts${p ? `:${p.line + 1}:${p.character + 1}` : ""} - error TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`; });
  const js = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  return { js, errors };
}

// ---- SQLite ------------------------------------------------------------------------------------
export type SqlDb = { exec(sql: string, params?: unknown[]): { columns: string[]; values: unknown[][] }[]; close(): void; getRowsModified(): number };
type SqlJs = { Database: new () => SqlDb };
type SqlWindow = { initSqlJs?: (o: { locateFile: (f: string) => string }) => Promise<SqlJs> };
let sqlLoad: Promise<SqlJs> | null = null;
export function loadSql(): Promise<SqlJs> {
  sqlLoad ??= loadScript(`${SQLJS_BASE}sql-wasm.js`, () => !!(window as unknown as SqlWindow).initSqlJs)
    .then(() => (window as unknown as SqlWindow).initSqlJs!({ locateFile: (f) => SQLJS_BASE + f }))
    .catch((e) => { sqlLoad = null; throw e; });
  return sqlLoad;
}

// ---- C++ on the emulated ATmega328P -------------------------------------------------------------
/** Compiles a sketch with avr-gcc and runs it, returning everything it printed on Serial. */
export async function runSketch(source: string, o: { until?: RegExp; seconds: number; onStatus?: (s: string) => void; onSerial?: (all: string) => void; signal?: { stop: boolean } }): Promise<{ serial: string; flashBytes: number; compileMs: number }> {
  const { compileUnoFirmware, startUnoBoard } = await import("@/lib/avr-browser-engine");
  o.onStatus?.("Compiling with avr-gcc…");
  const fw = await compileUnoFirmware(source);
  o.onStatus?.("Running on the emulated ATmega328P…");
  let serial = "";
  let resolveDone: () => void = () => undefined;
  const done = new Promise<void>((r) => { resolveDone = r; });
  const sim = await startUnoBoard(fw.hex, {
    onFrame: () => { if (o.signal?.stop) resolveDone(); },
    onSerial: (t) => { serial += t; o.onSerial?.(serial); if (o.until?.test(serial)) resolveDone(); },
    analogVolts: [], inputs: {},
  });
  const timer = setTimeout(resolveDone, o.seconds * 1000);
  await done;
  clearTimeout(timer);
  sim.stop();
  return { serial, flashBytes: fw.flashBytes, compileMs: fw.compileMs };
}
/** When GCC rejected the code, show just its messages about the learner's file (not the follow-on link errors). */
export function compileErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const cc = msg.split("\n").filter((l) => l.includes("[cc1plus]")).map((l) => l.replace(/^.*?\[cc1plus\]\s*/, ""));
  return cc.length ? `The compiler (avr-gcc) found a problem:\n${cc.join("\n")}` : msg;
}
export async function runCppTests(code: string, tests: CppTest[], onStatus?: (s: string) => void): Promise<TestRun & { flashBytes?: number }> {
  try {
    const r = await runSketch(cppHarness(code, tests), { until: /@@DONE/, seconds: 10, onStatus });
    const res = readCppResults(r.serial, tests);
    return { results: res.results, logs: res.logs, flashBytes: r.flashBytes, note: res.done ? undefined : "The program did not finish within 10 seconds (an infinite loop?)" };
  } catch (e) {
    return { results: [], logs: [], note: compileErrorText(e) };
  }
}
