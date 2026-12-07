"use client";

// Carries out a test scenario on the running virtual machine and writes its report.

import { wid, type WorkshopProject } from "@/lib/workshop/project";
import { describeStep, designRev, firmwareRev, judge, LIMITATIONS, type StepResult, type TestReport, type TestScenario } from "@/lib/workshop/scenarios";
import type { MachineRunner } from "./machine-runner";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until `s` seconds of emulated time have passed (the machine's own clock), or give up. */
async function waitEmulated(runner: MachineRunner, s: number) {
  const start = runner.getSnapshot().seconds;
  // A slow computer only makes the wait longer; give up only if the machine's clock stops moving.
  let last = start, lastMove = performance.now();
  while (runner.getSnapshot().seconds < start + s) {
    const snap = runner.getSnapshot();
    if (snap.state === "error" || snap.state === "idle") throw new Error("The simulation stopped.");
    if (snap.seconds > last) { last = snap.seconds; lastMove = performance.now(); }
    else if (snap.state !== "paused" && performance.now() - lastMove > 20_000) throw new Error("The simulated controller stopped advancing (no emulated time for 20 s).");
    await sleep(50);
  }
}

export async function runScenario(o: {
  runner: MachineRunner; scenario: TestScenario; project: WorkshopProject;
  place: (mm: number) => void; onStep: (n: number) => void;
}): Promise<TestReport> {
  const { runner, scenario: sc, project } = o;
  const jointName = (id: string) => project.joints.find((j) => j.id === id)?.name ?? id;
  const results: StepResult[] = [];
  let error: string | undefined;
  try {
    if (runner.getSnapshot().state === "paused") runner.resume();
    if (runner.getSnapshot().state !== "running") {
      await runner.run();
      if (runner.getSnapshot().state !== "running") throw new Error(runner.getSnapshot().message || "The firmware did not start.");
    }
    const mark = runner.serialMark();
    for (const [i, step] of sc.steps.entries()) {
      o.onStep(i + 1);
      const text = describeStep(step, jointName);
      if (step.kind === "place") { o.place(step.mm); await sleep(120); results.push({ step: i + 1, text, ok: null, observed: "done" }); continue; }
      if (step.kind === "wait") { await waitEmulated(runner, step.s); results.push({ step: i + 1, text, ok: null, observed: "done" }); continue; }
      const snap = runner.getSnapshot();
      const joints = Object.fromEntries(project.joints.map((j) => [j.id, snap.joints[j.id] ?? j.value]));
      const v = judge(step, { joints, serialSinceStart: runner.serialSince(mark) })!;
      results.push({ step: i + 1, text, ok: v.ok, observed: v.observed });
    }
  } catch (e) { error = (e as Error).message; }
  const failed = results.some((r) => r.ok === false);
  return {
    id: wid("r"), scenarioId: sc.id, scenarioName: sc.name, at: Date.now(),
    projectId: project.id, projectName: project.name, designRev: designRev(project), firmwareRev: firmwareRev(project),
    config: { sensorModel: "HC-SR04: ±7.5° beam, 2–400 cm", servoSpeed: "Servo: 600 °/s, no load", controller: "Arduino Uno (emulated ATmega328P, 16 MHz)" },
    results, status: error ? "error" : failed ? "fail" : "pass", ...(error ? { error } : {}), limitations: LIMITATIONS,
  };
}
