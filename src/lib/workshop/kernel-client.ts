"use client";

// Talks to the geometry worker. One worker per page, created on first use.

import type { EvalResult, PartDef } from "./cad";
import type { CompareOptions, Estimate, Process } from "../print/compare";
import type { PowderPlan, PowderSettings } from "../print/powder";
import type { ResinPlan, ResinSettings } from "../print/resin";
import type { GcodeResult, Material, PrinterProfile, SliceResult, SliceSettings } from "./slicer";

type Pending = { msg: Record<string, unknown>; resolve: (v: unknown) => void; reject: (e: Error) => void };
let worker: Worker | null = null;
let nextId = 1;
/** How often the engine failed before it ever answered: usually a download that dropped. */
let failedStarts = 0;
let restart: ReturnType<typeof setTimeout> | null = null;
const MAX_STARTS = 3;
const pending = new Map<number, Pending>();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./kernel.worker.ts", import.meta.url), { type: "module" });
  let answered = false;
  worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
    answered = true; failedStarts = 0;
    const p = pending.get(e.data.id);
    if (!p) return;
    pending.delete(e.data.id);
    if (e.data.ok) p.resolve(e.data.result); else p.reject(new Error(e.data.error ?? "Geometry error"));
  };
  worker.onerror = (e) => {
    // It never started: a weak connection dropped one of its files. Start again and repeat the waiting work.
    if (!answered && ++failedStarts < MAX_STARTS) {
      worker?.terminate(); worker = null;
      restart = setTimeout(() => { restart = null; const w = getWorker(); for (const p of pending.values()) w.postMessage(p.msg); }, 1000 * failedStarts);
      return;
    }
    failedStarts = 0;
    for (const p of pending.values()) p.reject(new Error(`The geometry engine stopped: ${e.message || "unknown error"}`));
    pending.clear();
    worker?.terminate(); worker = null;
  };
  return worker;
}
function request<T>(msg: Record<string, unknown>): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    const full = { ...msg, id };
    pending.set(id, { msg: full, resolve: resolve as (v: unknown) => void, reject });
    if (!restart) getWorker().postMessage(full);   // otherwise it is sent when the engine restarts
  });
}

export const buildPart = (part: PartDef) => request<EvalResult>({ op: "evaluate", part });
export type SliceOutput = { sliced: SliceResult; gcode: GcodeResult | null; volume: number; mesh: EvalResult["mesh"] };
/** Slice a part, optionally turned (degrees about X, Y, Z) before it is laid on the bed. */
export const slicePart = (part: PartDef, printer: PrinterProfile, settings: SliceSettings, material: Material, rot?: [number, number, number]) => request<SliceOutput>({ op: "slice", part, printer, settings, material, rot });

export type { Clash, SolidSpec } from "./interference";
/** Plan a resin print of a part (tilt, supports, raft, layers, time) in the worker. */
export const planResinPrint = (part: PartDef, printerId: string, settings: ResinSettings) => request<{ plan: ResinPlan; watertight: boolean }>({ op: "resin", part, printerId, settings });
/** Slice a part for one process and sum it up, to compare processes. */
export const estimatePrint = (part: PartDef, process: Process, options: CompareOptions) => request<Estimate>({ op: "estimate", part, process, options });
/** Plan a powder-bed print of a part (packing, supports for metal, layers, laser path, time) in the worker. */
export const planPowderPrint = (part: PartDef, printerId: string, settings: PowderSettings) => request<{ plan: PowderPlan; watertight: boolean }>({ op: "powder", part, printerId, settings });
import type { Clash, SolidSpec } from "./interference";
import type { WorkshopProject } from "./project";
/** Parts sharing volume in the assembly (real geometry for custom parts, outline boxes for stock parts). */
export const checkInterference = (project: WorkshopProject, specs: SolidSpec[], values?: Record<string, number>) => request<Clash[]>({ op: "interference", project, specs, values });
export const measureClearance = (project: WorkshopProject, specs: SolidSpec[], a: string, b: string) => request<number | null>({ op: "clearance", project, specs, a, b });
export const sweepJointMotion = (project: WorkshopProject, specs: SolidSpec[], joint: string) => request<{ blocked: { value: number; with: string; volume: number }[]; free: number[]; firstBlocked: { value: number; with: string; volume: number } | null }>({ op: "sweep", project, specs, joint });
