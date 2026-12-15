"use client";

// Carries out a test scenario on the running virtual machine and writes its report. A test of a driving
// robot always starts a new run, with the robot and the boxes back in their places, and leaves the run
// paused where the test ended. Everything happens on the virtual machine: nothing here can reach a real board.

import { evidenceFor } from "@/lib/workshop/evidence";
import { wid, type WorkshopProject } from "@/lib/workshop/project";
import { arenaRev, describeStep, designRev, firmwareRev, isDriveStep, isDrivingTest, judge, judgeDrive, type StepResult, type TestReport, type TestScenario } from "@/lib/workshop/scenarios";
import { SERVO_DEG_PER_S } from "@/lib/workshop/run";
import type { MachineRunner } from "./machine-runner";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Wait until `done` says so; give up if the machine stops or its own clock stands still. */
async function waitFor(runner: MachineRunner, done: () => boolean) {
  // A slow computer only makes the wait longer.
  let last = runner.getSnapshot().seconds, lastMove = performance.now();
  while (!done()) {
    const snap = runner.getSnapshot();
    if (snap.state === "error" || snap.state === "idle") throw new Error("The simulation stopped.");
    if (snap.state === "paused" || snap.seconds > last) { last = snap.seconds; lastMove = performance.now(); }
    else if (performance.now() - lastMove > 20_000) throw new Error("The simulated controller stopped advancing (no emulated time for 20 s).");
    await sleep(50);
  }
}

export async function runScenario(o: {
  runner: MachineRunner; scenario: TestScenario; project: WorkshopProject;
  place: (mm: number) => void; onStep: (n: number) => void;
}): Promise<TestReport> {
  const { runner, scenario: sc, project } = o;
  const jointName = (id: string) => project.joints.find((j) => j.id === id)?.name ?? id;
  const bodyName = (id: string) => project.bodies.find((b) => b.id === id)?.name ?? id;
  const driving = isDrivingTest(sc);
  const results: StepResult[] = [];
  let error: string | undefined;
  let robot = driving ? null : runner.drivingRobot();
  const measured: { name: string; value: string }[] = [];
  try {
    if (driving) {
      if (!project.arena) throw new Error("This test needs the robot on the arena floor (Robot → On the arena floor).");
      if (project.arena.goal === undefined && sc.steps.some((s) => s.kind === "reach-goal")) throw new Error("There is no goal in the arena. Tick “Goal” under Robot first.");
      if (!project.arena.line && sc.steps.some((s) => s.kind === "follow-line")) throw new Error("There is no line on the floor. Tick “Black line” under Robot first.");
      await runner.run();   // always from the start
    } else {
      if (runner.getSnapshot().state === "paused") runner.resume();
      if (runner.getSnapshot().state !== "running") await runner.run();
    }
    if (runner.getSnapshot().state !== "running") throw new Error(runner.getSnapshot().message || "The firmware did not start.");
    robot = runner.drivingRobot();
    const mark = runner.serialMark(), clock0 = driving ? 0 : runner.getSnapshot().seconds;
    const now = () => (driving ? runner.referee.journey().t : runner.getSnapshot().seconds);
    // How far the test has come, in the robot's own seconds. The machine runs a little ahead of it.
    let clock = clock0;
    let stopped = false;
    for (const [i, step] of sc.steps.entries()) {
      o.onStep(i + 1);
      const text = describeStep(step, jointName), add = (ok: boolean | null, observed: string) => results.push({ step: i + 1, text, ok, observed });
      if (step.kind === "place") { o.place(step.mm); await sleep(120); clock = Math.max(clock, now()); add(null, "done"); continue; }
      if (step.kind === "wait") { clock = (driving ? clock : now()) + step.s; await waitFor(runner, () => now() >= clock); add(null, "done"); continue; }
      if (isDriveStep(step)) {
        if (stopped && step.kind !== "no-touch") { add(null, "not judged: the test had already failed"); continue; }
        // A later "touch nothing" has failed at the first touch: no need to wait for the time limit.
        const touchLater = step.kind !== "no-touch" && sc.steps.slice(i + 1).some((x) => x.kind === "no-touch");
        let v = judgeDrive(step, runner.referee.journey(), clock, bodyName);
        await waitFor(runner, () => (v ??= judgeDrive(step, runner.referee.journey(), clock, bodyName)) !== null || (touchLater && runner.referee.journey().touches.length > 0));
        if (!v) {
          const first = runner.referee.journey().touches[0];
          stopped = true; clock = Math.max(clock, first.t);
          add(null, `not judged: the robot touched ${bodyName(first.id)} at ${first.t.toFixed(1)} s, so the test stopped there`);
          continue;
        }
        clock = Math.max(clock, v.at); add(v.ok, v.observed);
        continue;
      }
      if (stopped) { add(null, "not judged: the test had already failed"); continue; }
      const snap = runner.getSnapshot();
      const joints = Object.fromEntries(project.joints.map((j) => [j.id, snap.joints[j.id] ?? j.value]));
      const v = judge(step, { joints, serialSinceStart: runner.serialSince(mark) })!;
      add(v.ok, v.observed);
    }
  } catch (e) { error = (e as Error).message; }
  if (driving && robot) {
    runner.pause();
    const j = runner.referee.journey();
    measured.push({ name: "Time driven", value: `${j.t.toFixed(1)} s` }, { name: "Distance driven", value: `${(j.mm / 10).toFixed(0)} cm` });
    if (j.goalAt) measured.push({ name: "Goal reached after", value: `${j.goalAt.toFixed(1)} s` });
    if (project.arena?.line && j.off) measured.push({ name: "Furthest from the line", value: `${j.off.mm.toFixed(0)} mm` }, { name: "Way round the line", value: `${Math.min(100, Math.floor(Math.abs(j.round) * 100))}%` });
    measured.push({ name: "Times it touched something", value: j.touches.length ? `${j.touches.length} (${[...new Set(j.touches.map((t) => bodyName(t.id)))].slice(0, 4).join(", ")})` : "0" });
    if (j.looks > 1) measured.push({ name: "Sensors and motors worked out every", value: `${((j.t / (j.looks - 1)) * 1000).toFixed(0)} ms on average` });
  }
  const failed = results.some((r) => r.ok === false), has = (t: string) => project.circuit.parts.some((x) => x.type === t);
  const sensors = [has("ultrasonic") ? "HC-SR04: ±7.5° beam, 2–400 cm" : "", has("line-sensor") ? "IR line sensors" : ""].filter(Boolean).join(", ");
  const actuators = [has("servo") ? `Servo: ${SERVO_DEG_PER_S} °/s, no load` : "", has("dc-motor") ? "TT gear motors, modelled from a bench test" : ""].filter(Boolean).join(", ");
  return {
    id: wid("r"), scenarioId: sc.id, scenarioName: sc.name, at: Date.now(),
    projectId: project.id, projectName: project.name, designRev: designRev(project), firmwareRev: firmwareRev(project),
    config: { sensorModel: sensors || "No sensors", servoSpeed: actuators || "No motors or servos", controller: "Arduino Uno (emulated ATmega328P, 16 MHz)" },
    results, status: error ? "error" : failed ? "fail" : "pass", ...(error ? { error } : {}),
    ...evidenceFor(project, robot), ...(driving ? { arenaRev: arenaRev(project) } : {}), ...(measured.length ? { measured } : {}),
  };
}
