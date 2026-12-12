"use client";

// Program and test the assembled machine. The Code panel edits the project's own firmware and runs it
// on the virtual Uno. The Testing Lab checks the project before a run, runs it, and shows what the
// machine is doing: what each sensor measures, what each actuator was told and where each joint is,
// the pin levels and the serial output. A test object can be moved in front of the sensor.

import { useMemo, useSyncExternalStore } from "react";
import { CodeEditor } from "@/components/studio/code-editor";
import { STOCK_BY_ID } from "@/lib/workshop/catalog";
import type { Transform, Vec } from "@/lib/workshop/fit";
import { apply, rotateVec, snapTo, toTransform, type Pose } from "@/lib/workshop/kinematics";
import { wid, type Body, type WorkshopProject } from "@/lib/workshop/project";
import { L298, rpm } from "@/lib/robotics/drivetrain";
import { SONAR } from "@/lib/workshop/run";
import { electricalIssues, PINS_3D } from "@/lib/workshop/wiring";
import type { MachineRunner } from "./machine-runner";
import { ScenarioPanel } from "./scenario-panel";
import type { Mode } from "./workshop";

type Props = {
  runner: MachineRunner; project: WorkshopProject; poses: Map<string, Pose>; onProject: (next: WorkshopProject, note: string, merge?: boolean) => void;
  /** Go back to a mode to fix something. */
  onGo: (mode: Mode) => void;
  latest: () => WorkshopProject;
};

export function CodePanel({ runner, project, onProject, onGo }: Pick<Props, "runner" | "project" | "onProject" | "onGo">) {
  const s = useSyncExternalStore(runner.subscribe, runner.getSnapshot, runner.getSnapshot);
  return <div className="pcb-props ws-code" data-testid="code-panel">
    <h3>Code</h3>
    <p className="pcb-muted">Arduino C++ for the Uno in this machine. Its pins are the ones you wired in Wire mode.</p>
    <RunControls runner={runner} state={s.state} />
    {s.message ? <p className={s.state === "error" ? "pcb-bad" : "pcb-muted"} role="status" data-testid="run-message">{s.message}</p> : null}
    <div className="ws-editor"><CodeEditor value={project.circuit.code} diagnostics={s.diagnostics} onChange={(code) => onProject({ ...project, circuit: { ...project.circuit, code } }, "", true)} /></div>
    <button type="button" className="pcb-primary ws-test-my-project" onClick={() => onGo("simulate")} data-testid="test-my-project">Test My Project</button>
    <p className="pcb-muted"><b>Run on virtual controller</b> runs this code on a simulated ATmega328P in your browser. It is not the same as a real board: to put the code on a real Uno, use Upload in Maker Studio (USB, with your permission).</p>
  </div>;
}

function RunControls({ runner, state }: { runner: MachineRunner; state: string }) {
  return <div className="pcb-row ws-run">
    {state === "running" ? <button type="button" onClick={() => runner.pause()} data-testid="run-pause">⏸ Pause</button>
      : state === "paused" ? <button type="button" className="pcb-primary" onClick={() => runner.resume()} data-testid="run-resume">▶ Resume</button>
        : <button type="button" className="pcb-primary" onClick={() => void runner.run()} disabled={state === "compiling"} data-testid="run-virtual">{state === "compiling" ? "Compiling…" : "▶ Run on virtual controller"}</button>}
    {state === "running" || state === "paused" ? <><button type="button" onClick={() => runner.stop()} data-testid="run-stop">■ Stop</button><button type="button" onClick={() => void runner.run()} data-testid="run-reset">↺ Reset</button></> : null}
  </div>;
}

/** Where to put the test object so its near face is `mm` in front of the sensor, square to it. */
function inFrontOf(sensor: Pose, mm: number): Transform {
  const origin = apply(sensor, SONAR.origin), axis = rotateVec(sensor, SONAR.axis);
  const target: Vec = [origin[0] + axis[0] * mm, origin[1] + axis[1] * mm, origin[2] + axis[2] * mm];
  // Same orientation as the sensor: the cube's face z = 0 faces it; its centre (50, 50, 0) on the axis.
  return snapTo({ pos: [0, 0, 0], rot: toTransform(sensor).rot }, [50, 50, 0], target);
}

export function TestLab({ runner, project, poses, onProject, onGo, latest }: Props) {
  const s = useSyncExternalStore(runner.subscribe, runner.getSnapshot, runner.getSnapshot);
  const issues = useMemo(() => electricalIssues(project), [project]);
  const sensors = project.bodies.filter((b): b is Extract<Body, { kind: "stock" }> => b.kind === "stock" && b.stockId === "hc-sr04" && !!b.studioPartId);
  const servos = project.circuit.parts.filter((p) => p.type === "servo");
  const motors = project.circuit.parts.filter((p) => p.type === "dc-motor");
  const driven = project.joints.filter((j) => j.drive);
  const unsupported = project.bodies.filter((b) => b.kind === "stock" && STOCK_BY_ID[b.stockId].studio && !PINS_3D[b.stockId]);
  const target = project.bodies.find((b) => b.kind === "stock" && b.stockId === "test-object") ?? null;
  const name = (id: string | null) => (id ? project.bodies.find((b) => b.id === id)?.name ?? id : "nothing");
  const bodyOfPart = (partId: string) => project.bodies.find((b) => b.kind === "stock" && b.studioPartId === partId)?.name ?? partId;
  const checks: [boolean | "warn", string, Mode?][] = [
    [!issues.some((i) => i.level === "error"), issues.some((i) => i.level === "error") ? `Wiring: ${issues.filter((i) => i.level === "error").map((i) => i.message).join(" ")}` : "Wiring: no short circuits or conflicts.", "wire"],
    [issues.some((i) => i.level === "warning") ? "warn" : true, issues.filter((i) => i.level === "warning").map((i) => i.message).join(" ") || "Every wired module has power and ground.", "wire"],
    [/void\s+loop\s*\(/.test(project.circuit.code) ? true : false, /void\s+loop\s*\(/.test(project.circuit.code) ? "Firmware: a sketch with setup() and loop()." : "Firmware: write the sketch in Code mode (it needs setup() and loop()).", "code"],
    [driven.length ? true : servos.length || motors.length ? "warn" : true, driven.length ? `Mechanism: ${driven.map((j) => `${j.name} is driven by ${bodyOfPart(j.drive!.studioPartId)}`).join("; ")}.` : servos.length || motors.length ? `Mechanism: no joint is driven by the ${servos.length ? "servo" : "motor"} yet (Assemble → select the moving part → Joint → Driven by). The ${servos.length ? "servo" : "motor"} will turn, but nothing will move.` : "Mechanism: no actuators.", "assemble"],
    [unsupported.length ? "warn" : true, unsupported.length ? `Not simulated: ${unsupported.map((b) => b.name).join(", ")} (no electrical model in the Workshop yet).` : "Every electronic part has a simulation model."],
  ];
  const sensorPose = sensors[0] ? poses.get(sensors[0].id) : undefined;
  const distance = target && sensorPose ? Math.round(Math.hypot(...[0, 1, 2].map((i) => apply(poses.get(target.id)!, [50, 50, 0])[i] - apply(sensorPose, SONAR.origin)[i]))) : null;
  const place = (mm: number) => {
    if (!sensorPose) return;
    const t = inFrontOf(sensorPose, mm);
    if (target) onProject({ ...project, bodies: project.bodies.map((b) => (b.id === target.id ? { ...b, t } : b)) }, "", true);
    else onProject({ ...project, bodies: [...project.bodies, { id: wid("b"), kind: "stock", stockId: "test-object", name: "Test object", t }] }, "Test object placed in front of the sensor.");
  };

  return <div className="pcb-props ws-testlab" data-testid="test-lab">
    <h3>Testing Lab</h3>
    <section data-testid="pretest"><h4>Before the test</h4>
      <ul className="ws-checks">{checks.map(([ok, text, route]) => <li key={text} className={ok === true ? "pcb-ok" : ok === "warn" ? "pcb-warn" : "pcb-bad"}>{ok === true ? "✓" : ok === "warn" ? "!" : "✗"} {text}{ok !== true && route ? <> <button type="button" className="kit-clear" onClick={() => onGo(route)} data-testid={`fix-in-${route}`}>Fix in {route === "wire" ? "Wire" : route === "code" ? "Code" : "Assemble"} →</button></> : null}</li>)}</ul>
      <p className="pcb-muted">Warnings do not stop a test: the simulation shows what this wiring and code really do.</p>
    </section>
    <RunControls runner={runner} state={s.state} />
    {s.message ? <p className={s.state === "error" ? "pcb-bad" : "pcb-muted"} role="status" data-testid="lab-message">{s.message}</p> : null}

    <section><h4>Test object</h4>
      {sensors.length ? <>
        {target ? <label className="pcb-field"><span>Distance in front of {sensors[0].name}: {distance ?? "?"} mm</span>
          <input type="range" min={20} max={1000} step={10} value={distance ?? 300} onChange={(e) => place(Number(e.target.value))} data-testid="object-distance" /></label>
          : <button type="button" onClick={() => place(300)} data-testid="add-test-object">Put a test object in front of the sensor</button>}
        <p className="pcb-muted">Or select it in the 3D view and drag it anywhere: the sensor measures whatever is really in front of it.</p>
      </> : <p className="pcb-muted">Add and wire an HC-SR04 to test distance sensing.</p>}
    </section>

    <ScenarioPanel runner={runner} project={project} place={place} latest={latest} onProject={onProject} />

    <section data-testid="monitors" data-heard={s.heard.join(" ")}><h4>What the machine is doing{s.state === "running" ? ` · ${s.seconds.toFixed(1)} s` : ""}</h4>
      <ul className="ws-monitor">
        {sensors.map((b) => { const r = s.sonar[b.studioPartId!]; return <li key={b.id} data-testid="sonar-reading" data-cm={r ? r.cm.toFixed(1) : ""}>{b.name}: {r ? `${r.cm.toFixed(1)} cm (${r.hit ? name(r.hit) : "nothing in range"})` : "–"}</li>; })}
        {servos.map((p) => { const v = s.views[p.id]; const cmd = s.commanded.includes(p.id); return <li key={p.id} data-testid="servo-reading" data-angle={cmd ? v?.angle ?? "" : ""} data-powered={v?.powered ? "yes" : "no"}>{bodyOfPart(p.id)}: {!v ? "–" : !v.powered ? "no power" : cmd ? `${v.angle}° commanded` : "powered, no control signal yet"}</li>; })}
        {motors.map((p) => { const m = s.motors[p.id]; const over = m && Math.abs(m.amps) > L298.maxAmps; return <li key={p.id} data-testid="motor-reading" data-rpm={m ? rpm(m.w).toFixed(0) : ""} data-amps={m ? Math.abs(m.amps).toFixed(2) : ""} className={over ? "pcb-bad" : undefined}>{bodyOfPart(p.id)}: {!m ? "–" : `${rpm(m.w).toFixed(0)} rpm, ${Math.abs(m.amps).toFixed(2)} A${Math.abs(m.w) < 0.05 && Math.abs(m.amps) > 0.5 ? " (stalled)" : ""}`}</li>; })}
        {Object.entries(s.batteries).map(([id, b]) => <li key={id} data-testid="battery-reading" data-volts={b.volts.toFixed(2)}>{bodyOfPart(id)}: {b.volts.toFixed(1)} V, giving {b.amps.toFixed(2)} A</li>)}
        {driven.filter((j) => j.drive!.kind === "servo-angle").map((j) => <li key={j.id} data-testid="joint-reading" data-value={(s.joints[j.id] ?? j.value).toFixed(1)}>{j.name}: {(s.joints[j.id] ?? j.value).toFixed(0)}° {s.sounds.includes(`servo-${j.id}`) ? "(moving)" : ""}</li>)}
      </ul>
      {s.levels.length ? <p className="ws-pins-row" data-testid="pin-levels">{s.levels.map((h, i) => <span key={i} className={h ? "hi" : "lo"} title={`D${i} ${h ? "HIGH" : "LOW"}`}>D{i}</span>)}</p> : null}
      {s.warnings.length ? <ul>{s.warnings.map((w) => <li key={w.message} className="pcb-warn">{w.message}</li>)}</ul> : null}
      <h4>Serial monitor</h4>
      <pre className="ws-serial" data-testid="serial">{s.serial || "(nothing printed yet)"}</pre>
    </section>
    <p className="pcb-muted">A simulation: the firmware runs on an emulated Uno; the HC-SR04 is modelled as a ±7.5° beam with a 2–400 cm range; servos turn at a typical no-load speed; DC motors follow a model of the yellow TT gear motor, with the wheels off the ground (no robot weight, grip or collisions yet). It shows whether your wiring and code do what you intend, not that a physical build will work without testing.</p>
  </div>;
}
