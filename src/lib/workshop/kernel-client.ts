"use client";

// Talks to the geometry worker. One worker per page, created on first use.

import type { EvalResult, PartDef } from "./cad";
import type { CompareOptions, Estimate, Process } from "../print/compare";
import type { PowderPlan, PowderSettings } from "../print/powder";
import type { ResinPlan, ResinSettings } from "../print/resin";
import type { GcodeResult, Material, PrinterProfile, SliceResult, SliceSettings } from "./slicer";

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./kernel.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; result?: unknown; error?: string }>) => {
    const p = pending.get(e.data.id);
    if (!p) return;
    pending.delete(e.data.id);
    if (e.data.ok) p.resolve(e.data.result); else p.reject(new Error(e.data.error ?? "Geometry error"));
  };
  worker.onerror = (e) => {
    for (const p of pending.values()) p.reject(new Error(`The geometry engine stopped: ${e.message || "unknown error"}`));
    pending.clear();
    worker?.terminate(); worker = null;
  };
  return worker;
}
function request<T>(msg: Record<string, unknown>): Promise<T> {
  const id = nextId++;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ ...msg, id });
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
