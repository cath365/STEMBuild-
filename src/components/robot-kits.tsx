"use client";

// Robot Builder garage: choose a robot, assemble it with guided steps, wire it with the next
// connection highlighted, then test it in an arena that matches the robot.
import Image from "next/image";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { RobotArena } from "@/components/robot-arena";
import { RobotBench } from "@/components/robot-bench/robot-bench";
import { BuildGuide, StepStrip } from "@/components/robot-bench/build-guide";
import { buildSheetHtml, openBuildSheet } from "@/components/robot-bench/build-sheet";
import { openRobotInWorkshop } from "@/components/robot-bench/open-in-workshop";
import { robotLayout } from "@/lib/parts3d/robot-layout";
import { ARM, CUP, JOINTS, KIT_BY_ID, LINE_START, RING, ROBOT_KITS, TRACK, advanceOnTrack, armFollow, armStart, armTip, canJoin, checkKitWiring, driveStep, edgeSensors, eyeReading, lineSensors, pidSensors, pidStart, pinName, sonarCm, stepArm, sumoWorld, stepLightSeeker, stepLineFollower, stepPidFollower, stepRemote, stepSumo, sumoStart, type ArmState, type DriveFrame, type KitId, type Pose, type RemoteCommand, type RobotKit } from "@/lib/robot-kits";
import { useStoredValue } from "@/lib/use-stored-value";
import { useRealSketch, type RealSketch } from "@/components/robot-bench/use-real-sketch";
import { RealCodeSwitch } from "@/components/robot-bench/real-code-switch";
import { useAccountSync } from "@/components/robot-bench/use-account-sync";
import { createDriveBus, type ArenaScene, type DriveBus } from "@/components/robot-bench/drive-bus";
import { motorSpeed, servoAngle, type Uno } from "@/lib/uno-core";
import { recordActivity } from "@/lib/activity-actions";

type Choice = "obstacle" | KitId;
type Saved = { placed: string[]; wires: { a: string; b: string }[] };
const CHOICE_KEY = "stembuild-robot-kit-choice-v1";
const LESSON: Record<string, string> = { uno: "arduino-uno", driver: "l298n", motorL: "dc-motor", battery: "battery-pack", irL: "line-sensor", ldrL: "ldr", bt: "hc05", chassis: "robot-chassis", wheels: "robot-wheels", sonar: "hc-sr04", edgeL: "line-sensor", servoBase: "servo", stickL: "joystick", supply: "regulated-5v-supply" };

const CHOICES: { id: Choice; title: string; level: string; summary: string; image: string }[] = [
  { id: "obstacle", title: "Obstacle-avoiding robot", level: "Beginner", summary: "An ultrasonic sensor spots blocks; the robot turns before it hits them.", image: "/images/cad/hcsr04.webp" },
  ...ROBOT_KITS.map((k) => ({ id: k.id, title: k.title, level: k.level, summary: k.summary, image: k.cover })),
];
const OPPONENT_START = { x: 0, z: -25 };

export function RobotGarage({ active = true }: { active?: boolean }) {
  const [raw, setRaw] = useStoredValue(CHOICE_KEY);
  const choice: Choice = raw && CHOICES.some((c) => c.id === raw) ? (raw as Choice) : "obstacle";
  // Assignment links open a particular robot: /3d-lab?robot=line-follower#robot-arena
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("robot");
    if (wanted && CHOICES.some((c) => c.id === wanted)) setRaw(wanted);
  }, [setRaw]);
  return <div className="robot-garage">
    <div className="rk-choices" role="radiogroup" aria-label="Choose a robot to build">
      {CHOICES.map((c) => <button key={c.id} type="button" role="radio" aria-checked={choice === c.id} className="rk-choice" onClick={() => setRaw(c.id)}>
        <Image src={c.image} alt="" width={72} height={54} unoptimized />
        <span><strong>{c.title}</strong><small>{c.level}</small><em>{c.summary}</em></span>
      </button>)}
    </div>
    {choice === "obstacle" ? <RobotArena active={active} onStart={() => void recordActivity("ROBOT_BUILD", "obstacle", true).catch(() => undefined)} /> : <KitWorkshop key={choice} kit={KIT_BY_ID[choice]} active={active} />}
  </div>;
}

function parseSaved(raw: string | null, kit: RobotKit): Saved {
  try {
    const data = raw ? JSON.parse(raw) : null;
    const partIds = new Set(kit.parts.map((p) => p.id));
    const pins = new Set(kit.parts.flatMap((p) => p.pins.map((pin) => `${p.id}:${pin}`)));
    return {
      placed: Array.isArray(data?.placed) ? data.placed.filter((id: unknown) => typeof id === "string" && partIds.has(id)) : [],
      wires: Array.isArray(data?.wires) ? data.wires.filter((w: { a?: unknown; b?: unknown }) => typeof w?.a === "string" && typeof w?.b === "string" && pins.has(w.a) && pins.has(w.b)) : [],
    };
  } catch { return { placed: [], wires: [] }; }
}

function startPose(kit: RobotKit): Pose {
  if (kit.arena === "line" || kit.arena === "pid-line") return { ...LINE_START };
  if (kit.arena === "sumo") return sumoStart().pose;
  return { x: 0, z: 60, heading: Math.PI };
}

/** "forward 63%" for a wheel speed from −1 to 1. */
function motorText(speed: number) {
  if (Math.abs(speed) < 0.01) return "stopped";
  const share = Math.abs(speed) < 0.995 ? ` ${Math.round(Math.abs(speed) * 100)}%` : "";
  return `${speed > 0 ? "forward" : "reverse"}${share}`;
}

function KitWorkshop({ kit, active }: { kit: RobotKit; active: boolean }) {
  const [raw, setRaw] = useStoredValue(`stembuild-robot-kit-${kit.id}-v1`);
  const saved = useMemo(() => parseSaved(raw, kit), [raw, kit]);
  const save = (next: Saved) => setRaw(JSON.stringify(next));
  // Also kept in the learner's account when signed in.
  const accountStatus = useAccountSync(kit.id, saved, (doc) => setRaw(JSON.stringify(doc)), (doc) => parseSaved(JSON.stringify(doc), kit));
  const [selected, setSelected] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [highlight, setHighlight] = useState<string | null>(null);
  const [driveBus] = useState(createDriveBus);
  // A real build has an order: chassis, motors, wheels, battery, driver, Uno, then sensors.
  const layout = useMemo(() => robotLayout(kit.parts.map((p) => p.id)), [kit]);
  const order = layout.items.map((i) => i.id);
  const remaining = order.filter((id) => !saved.placed.includes(id)).map((id) => kit.parts.find((p) => p.id === id)!);
  const nextPart = remaining[0] ?? null;
  const target = nextPart?.id ?? null;
  const endpoints = useMemo(() => kit.parts.flatMap((p) => p.pins.map((pin) => `${p.id}:${pin}`)), [kit]);
  const partName = (id: string) => kit.parts.find((p) => p.id === id)?.name ?? id;
  const wiring = checkKitWiring(kit, saved.wires);
  const assembled = remaining.length === 0;
  const ready = assembled && wiring.ok;
  const nextWire = assembled ? wiring.next : null;

  function place(id: string) {
    if (saved.placed.includes(id)) return;
    if (!saved.placed.length) void recordActivity("ROBOT_BUILD", kit.id, false).catch(() => undefined);   // started
    save({ ...saved, placed: [...saved.placed, id] });
    setSelected(null);
    const part = kit.parts.find((p) => p.id === id)!;
    setMessage(`${part.name} fitted.${remaining.length === 1 ? " All parts are on. Now connect the wires." : ""}`);
  }

  function clickPin(endpoint: string) {
    if (!pending) { setPending(endpoint); setMessage(`Now choose where ${pinName(kit, endpoint)} connects to.`); return; }
    if (pending === endpoint) { setPending(null); setMessage(""); return; }
    const a = pending;
    setPending(null);
    if (!canJoin(kit, a, endpoint)) {
      setMessage(`${pinName(kit, a)} and ${pinName(kit, endpoint)} must not be joined: on a real robot that would ${/5V|VCC|\+/.test(a + endpoint) && /GND|−/.test(a + endpoint) ? "short the power supply" : "send the signal to the wrong place"}.${nextWire ? ` Try the highlighted pins: ${pinName(kit, nextWire.a)} → ${pinName(kit, nextWire.b)}.` : ""}`);
      return;
    }
    if (saved.wires.some((w) => (w.a === a && w.b === endpoint) || (w.a === endpoint && w.b === a))) { setMessage("Those two are already connected."); return; }
    save({ ...saved, wires: [...saved.wires, { a, b: endpoint }] });
    const reason = kit.connections.find((c) => (c.a === a && c.b === endpoint) || (c.a === endpoint && c.b === a))?.why;
    setMessage(`Connected ${pinName(kit, a)} → ${pinName(kit, endpoint)}.${reason ? ` ${reason}` : ""}`);
  }

  const center = (id: string) => { const p = kit.parts.find((q) => q.id === id)!; return { x: p.x, y: p.y }; };
  const pinActive = (endpoint: string) => nextWire && (nextWire.a === endpoint || nextWire.b === endpoint);

  return <section className="robot-lab rk-workshop" id={`robot-kit-${kit.id}`} aria-label={kit.title}>
    <div className="eyebrow">Robotics · {kit.level}</div>
    <h2>{kit.title}</h2>
    <p>{kit.summary} <span className="muted">You will learn: {kit.learn.join(" · ")}.</span></p>
    {accountStatus ? <p className="small muted rk-account" role="status">{accountStatus}</p> : null}

    <Journey kitId={kit.id} stages={[
      { id: "build", label: <>1. Assemble <strong>{kit.parts.length - remaining.length}/{kit.parts.length}</strong></>, done: assembled },
      { id: "wire", label: <>2. Wire <strong>{kit.connections.length - wiring.missing.length}/{kit.connections.length}</strong></>, done: wiring.ok },
      { id: "test", label: <>3. Test it in the arena</>, done: false },
      { id: "code", label: <>4. Upload the code</>, done: false },
    ]} current={!assembled ? 0 : !wiring.ok ? 1 : 2} />
    {message ? <p className="rk-message" role="status">{message}</p> : null}

    <div className={layout.plate ? "rk-bench-grid" : "rk-grid"}>
      {layout.plate ? <div className="rk-bench-col"><RobotBench layout={layout} layoutKey={kit.id} label={`${kit.title}: 3D assembly bench`} names={partName}
        placed={saved.placed} next={target} wires={saved.wires} endpoints={endpoints} pending={pending} hint={nextWire ? { a: nextWire.a, b: nextWire.b } : null} wiring={assembled}
        onPlaced={place} onPin={clickPin} onMessage={setMessage} highlight={highlight} driveBus={driveBus} /><StepStrip layout={layout} placed={saved.placed} next={target} names={partName} wired={wiring.ok} onJump={(id) => document.getElementById(id === "wire" ? `kit-wire-${kit.id}` : `kit-test-${kit.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" })} /></div> : null}
      <div className={layout.plate ? "rk-side" : "rk-grid-cols"}>
      <div className="card rk-build" id={`kit-build-${kit.id}`}>
        <h3>1. Build it <span className="rk-count">{kit.parts.length - remaining.length}/{kit.parts.length}</span></h3>
        {layout.plate ? <BuildGuide layout={layout} placed={saved.placed} next={target} names={partName} jumpers={kit.connections.length} onHighlight={setHighlight} />
          : nextPart ? <p className="small"><strong>{partName(target!)}.</strong></p> : null}
        {!nextPart ? <p className="small">Every part is fitted and fastened.</p> : null}
        <ol className="rk-tray" aria-label="Build order" hidden={layout.plate}>{order.map((id, i) => { const p = kit.parts.find((q) => q.id === id)!; return <li key={p.id}><button type="button" className={saved.placed.includes(p.id) ? "rk-part placed" : target === p.id ? "rk-part next" : "rk-part"} disabled={saved.placed.includes(p.id)} aria-current={target === p.id ? "step" : undefined} onClick={() => { setSelected(p.id); if (p.id !== target && target) setMessage(`The ${p.name.toLowerCase()} is step ${i + 1}. Fit the ${partName(target).toLowerCase()} first: a real build goes in this order so nothing blocks a screw you still need.`); }}>
          <span className="rk-step-no">{i + 1}</span><span>{p.name}</span>
        </button></li>; })}</ol>
        <div className="inline">
          {target ? <button type="button" className="btn btn-primary" onClick={() => place(target)}>Fit the {partName(target).toLowerCase()}</button> : null}
          {remaining.length > 1 ? <button type="button" className="btn" onClick={() => { save({ ...saved, placed: [...order] }); setMessage("All parts fitted for you. Now connect the wires."); }}>Fit all parts for me</button> : null}
        </div>
        {layout.plate ? null : <svg className="rk-assembly" viewBox="0 0 400 300" role="group" aria-label={`${kit.title} assembly`}>
          <rect width={400} height={300} rx={12} fill="#edf3f8" />
          {kit.parts.map((p) => {
            const isPlaced = saved.placed.includes(p.id);
            return <g key={p.id}>
              {isPlaced ? <image href={p.image} x={p.x - p.w / 2} y={p.y - p.h / 2} width={p.w} height={p.h} opacity={p.id === "chassis" ? 0.55 : 1} preserveAspectRatio="xMidYMid meet" />
                : <rect x={p.x - p.w / 2} y={p.y - p.h / 2} width={p.w} height={p.h} rx={6} className={target === p.id ? "rk-zone next" : "rk-zone"} role="button" tabIndex={0} aria-label={`Fit ${p.name} here`}
                  onClick={() => (target === p.id ? place(p.id) : setMessage(`That spot is for the ${p.name.toLowerCase()}.`))}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (target === p.id) place(p.id); } }} />}
              {!isPlaced && p.id !== "chassis" ? <text x={p.x} y={p.y + 4} textAnchor="middle" className="rk-zone-label">{p.name}</text> : null}
            </g>;
          })}
          {saved.wires.map((w, i) => { const a = center(w.a.split(":")[0]), b = center(w.b.split(":")[0]); return <path key={i} d={`M${a.x} ${a.y} Q${(a.x + b.x) / 2} ${Math.min(a.y, b.y) - 30} ${b.x} ${b.y}`} fill="none" stroke={/GND|−/.test(w.a + w.b) ? "#1f2937" : /5V|VCC|VS|\+/.test(w.a + w.b) ? "#d93025" : "#1a73e8"} strokeWidth={1.8} opacity={0.75} />; })}
        </svg>}
      </div>

      <div className="card rk-wire" id={`kit-wire-${kit.id}`}>
        <h3>2. Wire it <span className="rk-count">{kit.connections.length - wiring.missing.length}/{kit.connections.length}</span></h3>
        {!assembled ? <p className="small muted">Fit every part first; then the pins appear on the bench.</p> : wiring.ok ? <p className="small">All {kit.connections.length} connections are correct.</p> : <>
          <p className="small">Next: <strong>{pinName(kit, nextWire!.a)}</strong> to <strong>{pinName(kit, nextWire!.b)}</strong>. <span className="muted">{nextWire!.why}</span></p>
          <div className="inline">
            <button type="button" className="btn btn-primary" onClick={() => { save({ ...saved, wires: [...saved.wires, { a: nextWire!.a, b: nextWire!.b }] }); setMessage(`Connected for you: ${pinName(kit, nextWire!.a)} → ${pinName(kit, nextWire!.b)}. ${nextWire!.why}`); }}>Connect this one for me</button>
            <button type="button" className="btn" onClick={() => { save({ ...saved, wires: [...saved.wires, ...wiring.missing.map((c) => ({ a: c.a, b: c.b }))] }); setMessage("All wires connected for you. Read the list below to see why each one is there."); }}>Wire everything for me</button>
          </div>
        </>}
        {assembled ? <details className="rk-pin-list" open={!layout.plate}><summary>Pins by part (keyboard)</summary><div className="rk-pins">
          {kit.parts.filter((p) => p.pins.length).map((p) => <div key={p.id}><strong>{p.name}</strong><div>
            {p.pins.map((pin) => { const endpoint = `${p.id}:${pin}`; return <button key={pin} type="button" className={pinActive(endpoint) ? "rk-pin next" : pending === endpoint ? "rk-pin pending" : "rk-pin"} aria-pressed={pending === endpoint} aria-label={pinName(kit, endpoint)} onClick={() => clickPin(endpoint)}>{pin}</button>; })}
          </div></div>)}
        </div></details> : null}
        {saved.wires.length ? <details className="rk-wire-list"><summary>{saved.wires.length} wires · why each one is there</summary><ol>{saved.wires.map((w, i) => {
          const why = kit.connections.find((c) => (c.a === w.a && c.b === w.b) || (c.a === w.b && c.b === w.a))?.why ?? "Joins pins that belong to the same circuit.";
          return <li key={i}>{pinName(kit, w.a)} → {pinName(kit, w.b)} <span className="muted">· {why}</span> <button type="button" className="kit-clear" onClick={() => save({ ...saved, wires: saved.wires.filter((_, n) => n !== i) })}>Remove</button></li>;
        })}</ol></details> : null}
        <button type="button" className="btn rk-reset" onClick={() => { save({ placed: [], wires: [] }); setPending(null); setMessage("Kit taken apart. Start again from step 1."); }}>Take it apart and start again</button>
      </div>
      </div>
    </div>

    <div id={`kit-test-${kit.id}`} />
    {kit.arena === "arm" ? <ArmArena kit={kit} ready={ready} active={active} bus={driveBus} /> : <KitArena kit={kit} ready={ready} active={active} bus={driveBus} />}

    <div className="card rk-code" id={`kit-code-${kit.id}`}>
      <h3>4. Build the real one</h3>
      <p className="small muted">This is the Arduino sketch for the robot you just wired, with the same pins. Upload it to your Uno, lift the wheels off the table for the first test, then put it on the floor.</p>
      <div className="inline">
        <button type="button" className="btn" onClick={() => { const url = URL.createObjectURL(new Blob([kit.sketch], { type: "text/plain" })); const a = document.createElement("a"); a.href = url; a.download = `stembuild-${kit.id}.ino`; a.click(); URL.revokeObjectURL(url); }}>Download {kit.id}.ino</button>
        <button type="button" className="btn" onClick={() => openBuildSheet(buildSheetHtml({ title: kit.title, summary: kit.summary, layout, names: partName, code: kit.sketch, wires: kit.connections.map((c) => ({ from: pinName(kit, c.a), to: pinName(kit, c.b), why: c.why })) }))}>Print build sheet</button>
        <button type="button" className="btn" onClick={() => void openRobotInWorkshop(layout, kit.title)}>Open in 3D Workshop (CAD)</button>
        {kit.parts.filter((p) => LESSON[p.id]).map((p) => <Link key={p.id} className="text-link small" href={`/components/${LESSON[p.id]}`}>{p.name} lesson</Link>)}
      </div>
      <details><summary>View the code</summary><pre className="robot-code">{kit.sketch}</pre></details>
    </div>
  </section>;
}

/** What the 3D bench draws around a driving robot for this arena. */
function arenaScene(kit: RobotKit, light: { x: number; z: number }, opponent: { x: number; z: number }): ArenaScene {
  if (kit.arena === "line" || kit.arena === "pid-line") return { kind: "line", rx: TRACK.rx, rz: TRACK.rz, half: TRACK.halfWidth };
  if (kit.arena === "sumo") return { kind: "sumo", r: RING.r, edge: RING.edge, opponent };
  if (kit.arena === "light") return { kind: "light", light };
  return { kind: "floor" };
}

function KitArena({ kit, ready, active, bus }: { kit: RobotKit; ready: boolean; active: boolean; bus: DriveBus }) {
  const [running, setRunning] = useState(false);
  const [frame, setFrame] = useState<DriveFrame>({ pose: startPose(kit), left: 0, right: 0, status: "Waiting to start", readings: {} });
  const [light, setLight] = useState({ x: 55, z: -55 });
  const [command, setCommand] = useState<RemoteCommand>("S");
  const [log, setLog] = useState<string[]>([]);
  const [opponent, setOpponent] = useState(OPPONENT_START);
  const [finished, setFinished] = useState(false);   // a sumo bout ended: keep its result on show
  const loop = useRef({ pose: startPose(kit), travelled: 0, light, command, pid: pidStart(), sumo: sumoStart(OPPONENT_START) });
  const draggingLight = useRef(false);
  const draggingOpponent = useRef(false);
  const lineArena = kit.arena === "line" || kit.arena === "pid-line";
  // HC-05 TX idles HIGH; sumo edge sensors read HIGH on the black ring.
  const real = useRealSketch(kit.sketch, (u) => { if (kit.arena === "remote") u.setDigital(10, true); if (kit.arena === "sumo") { u.setDigital(2, true); u.setDigital(3, true); } });
  const realRef = useRef<RealSketch>(real);
  useEffect(() => { realRef.current = real; });
  useEffect(() => { loop.current.light = light; loop.current.command = command; }, [light, command]);
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) { setWasActive(active); if (!active) setRunning(false); }
  if (running && !ready) setRunning(false);

  useEffect(() => {
    if (!running) return;
    let raf = 0, last = 0;
    const tick = (t: number) => {
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
      last = t;
      if (dt > 0) {
        const s = loop.current;
        let next: DriveFrame;
        const uno = realRef.current.mode === "on" ? realRef.current.uno.current : null;
        if (uno) next = firmwareStep(kit, s, uno, dt, (o) => setOpponent(o), () => { setRunning(false); setFinished(true); });
        else if (kit.arena === "line") { const f = stepLineFollower(s.pose, dt, s.travelled); s.travelled = f.travelled; next = f; }
        else if (kit.arena === "pid-line") { const f = stepPidFollower(s.pid, dt); s.pid = f.state; next = f; }
        else if (kit.arena === "sumo") { const f = stepSumo(s.sumo, dt); s.sumo = f.state; next = f; if (f.opponent) setOpponent(f.opponent); if (f.state.outcome) { setRunning(false); setFinished(true); } }
        else if (kit.arena === "light") next = stepLightSeeker(s.pose, s.light, dt);
        else next = stepRemote(s.pose, s.command, dt);
        s.pose = next.pose;
        setFrame(next);
        // The assembled robot on the bench drives the same way.
        bus.publish({ pose: next.pose, left: next.left, right: next.right, arena: arenaScene(kit, s.light, next.opponent ?? s.sumo.opponent) });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, kit, bus]);

  function send(c: RemoteCommand) {
    setCommand(c); setLog((l) => [c, ...l].slice(0, 8));
    // With the real sketch running, the letter travels over the HC-05's serial line into D10.
    if (real.mode === "on") real.uno.current?.sendSerialToPin(10, c);
  }
  function reset(placeOpponent = OPPONENT_START) {
    setRunning(false);
    setFinished(false);
    Object.assign(loop.current, { pose: startPose(kit), travelled: 0, pid: pidStart(), sumo: sumoStart(placeOpponent) });
    void real.restart();
    setOpponent(placeOpponent);
    setFrame({ pose: startPose(kit), left: 0, right: 0, status: "Back at the start", readings: {} });
    bus.publish({ pose: startPose(kit), left: 0, right: 0, arena: arenaScene(kit, light, placeOpponent) });
    if (kit.arena === "remote") send("S");
  }
  function start() {
    // A finished sumo bout starts again from the starting positions.
    if (kit.arena === "sumo" && loop.current.sumo.outcome) reset(opponent.x ** 2 + opponent.z ** 2 > RING.r ** 2 ? OPPONENT_START : opponent);
    setRunning(true);
    void recordActivity("ROBOT_BUILD", kit.id, true).catch(() => undefined);
  }
  function arenaPoint(e: React.PointerEvent<SVGSVGElement>) { const m = e.currentTarget.getScreenCTM(); if (!m) return null; const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse()); return { x: Math.max(-88, Math.min(88, p.x)), z: Math.max(-88, Math.min(88, p.y)) }; }

  const { pose } = frame;
  const sensorX = lineArena ? 3 : 4, sensorY = lineArena ? 10 : 9;
  const sensorOn = (key: string) => (frame.readings[key] ?? "").startsWith("HIGH");
  const sensorDots: [number, number, string][] = kit.arena === "line" ? [[sensorX, sensorY, "Left sensor (D2)"], [-sensorX, sensorY, "Right sensor (D3)"]]
    : kit.arena === "pid-line" ? [[3, 10, "Left (D2)"], [0, 10, "Centre (D3)"], [-3, 10, "Right (D8)"]]
    : kit.arena === "sumo" ? [[6, 11, "Left edge (D2)"], [-6, 11, "Right edge (D3)"]]
    : kit.arena === "light" ? [[sensorX, sensorY, ""], [-sensorX, sensorY, ""]] : [];
  const dotColour = (key: string) => kit.arena === "light" ? "#ffd54f" : kit.arena === "sumo" ? (sensorOn(key) ? "#30d158" : "#ff3b30") : sensorOn(key) ? "#ff3b30" : "#30d158";

  return <div className="card rk-arena-card">
    <h3>3. Test it</h3>
    {!ready ? <p className="small muted">Finish steps 1 and 2 to switch the robot on.</p> : null}
    <div className="inline">
      <button type="button" className="btn btn-primary" disabled={!ready || running} onClick={start}>Start robot</button>
      <button type="button" className="btn" disabled={!running} onClick={() => setRunning(false)}>Stop robot</button>
      <button type="button" className="btn" onClick={() => reset()}>Reset robot</button>
    </div>
    <RealCodeSwitch real={real} disabled={running} />
    <div className="rk-arena-layout">
      <svg className="rk-arena" viewBox="-100 -100 200 200" role="img" aria-label={`${kit.title} test arena`} tabIndex={kit.arena === "remote" ? 0 : -1}
        onKeyDown={(e) => { if (kit.arena !== "remote" || !running) return; const map: Record<string, RemoteCommand> = { ArrowUp: "F", ArrowDown: "B", ArrowLeft: "L", ArrowRight: "R", " ": "S" }; const c = map[e.key]; if (c) { e.preventDefault(); send(c); } }}
        onPointerMove={(e) => {
          const p = draggingLight.current || draggingOpponent.current ? arenaPoint(e) : null;
          if (!p) return;
          if (draggingLight.current) setLight(p);
          // The opponent stays inside the ring while it is placed.
          else { const d = Math.hypot(p.x, p.z), max = RING.r - 12, placed = d > max ? { x: (p.x / d) * max, z: (p.z / d) * max } : p; loop.current.sumo = { ...loop.current.sumo, opponent: placed }; setOpponent(placed); }
        }}
        onPointerUp={() => { draggingLight.current = false; draggingOpponent.current = false; }}>
        <rect x={-99} y={-99} width={198} height={198} fill={kit.arena === "sumo" ? "#d9dee5" : lineArena ? "#f4f1ea" : "#edf2f7"} stroke="#64748b" />
        {lineArena ? <ellipse cx={0} cy={0} rx={TRACK.rx} ry={TRACK.rz} fill="none" stroke="#111" strokeWidth={TRACK.halfWidth * 2} /> : null}
        {kit.arena === "sumo" ? <g>
          <circle cx={0} cy={0} r={RING.r} fill="#1b1b1b" />
          <circle cx={0} cy={0} r={RING.r - RING.edge / 2} fill="none" stroke="#f4f4f4" strokeWidth={RING.edge} />
          <line x1={-10} y1={-8} x2={10} y2={-8} stroke="#7a5a3a" strokeWidth={1.5} /><line x1={-10} y1={8} x2={10} y2={8} stroke="#7a5a3a" strokeWidth={1.5} />
          <g data-opponent={`${opponent.x.toFixed(1)},${opponent.z.toFixed(1)}`} style={{ cursor: running ? "default" : "grab" }}
            onPointerDown={(e) => { if (running) return; draggingOpponent.current = true; e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId); }}>
            <rect x={opponent.x - 10} y={opponent.z - 10} width={20} height={20} rx={3} fill="#c62828" stroke="#5f0f0f" />
            <text x={opponent.x} y={opponent.z + 3} textAnchor="middle" fontSize={7} fill="#fff">rival</text>
          </g>
        </g> : null}
        {kit.arena === "light" ? <g style={{ cursor: "grab" }} onPointerDown={(e) => { draggingLight.current = true; e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId); }}>
          <circle cx={light.x} cy={light.z} r={26} fill="#ffd54f" opacity={0.25} /><circle cx={light.x} cy={light.z} r={9} fill="#ffb300" stroke="#e65100" />
          <text x={light.x} y={light.z + 20} textAnchor="middle" fontSize={7} fill="#7a4b00">drag the lamp</text>
        </g> : null}
        <g transform={`translate(${pose.x} ${pose.z}) rotate(${(-pose.heading * 180) / Math.PI})`} data-robot-position={`${pose.x.toFixed(1)},${pose.z.toFixed(1)}`} className="rk-robot">
          <rect x={-8} y={-12} width={16} height={24} rx={3} fill="#1d4f91" stroke="#0e2a4f" />
          {[-10, 10].map((x) => <rect key={x} x={x - 2} y={-5} width={4} height={10} rx={1} fill="#26303a" />)}
          <path d="M-4 6 L0 11 L4 6" fill="#e8f0f8" />
          {kit.arena === "remote" ? <rect x={-4} y={4} width={8} height={4} fill="#00838f" /> : null}
          {kit.arena === "sumo" ? <><path d="M0 12 L-9 40 L9 40 Z" fill="#7cc4ff" opacity={0.15} /><rect x={-5} y={9} width={10} height={4} rx={1} fill="#c7ccd3" stroke="#111" strokeWidth={0.4} /></> : null}
          {sensorDots.map(([x, y, key]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={1.8} fill={dotColour(key)} stroke="#111" strokeWidth={0.4} />)}
        </g>
      </svg>
      <div className="rk-telemetry" aria-live="polite">
        <p><strong>{running || finished ? frame.status : ready ? "Ready: press Start robot" : "Not wired yet"}</strong>{real.mode === "on" ? <span className="rk-real-tag">your sketch</span> : null}</p>
        <dl>
          <div><dt>Left motor</dt><dd>{motorText(frame.left)}</dd></div>
          <div><dt>Right motor</dt><dd>{motorText(frame.right)}</dd></div>
          {Object.entries(frame.readings).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          {lineArena ? <div><dt>Laps</dt><dd>{frame.laps ?? 0}</dd></div> : null}
        </dl>
        {kit.arena === "remote" ? <div className="rk-remote" aria-label="Phone remote">
          <p className="small muted">Phone app: tap a button to send its letter over Bluetooth (or use the arrow keys on the arena).</p>
          <div className="rk-pad">
            <span /><button type="button" className="btn" disabled={!running} onClick={() => send("F")}>F ▲</button><span />
            <button type="button" className="btn" disabled={!running} onClick={() => send("L")}>◀ L</button><button type="button" className="btn" disabled={!running} onClick={() => send("S")}>S ■</button><button type="button" className="btn" disabled={!running} onClick={() => send("R")}>R ▶</button>
            <span /><button type="button" className="btn" disabled={!running} onClick={() => send("B")}>B ▼</button><span />
          </div>
          <p className="small">Received on D10: <code>{log.join(" ") || "nothing yet"}</code></p>
        </div> : null}
        {kit.arena === "light" ? <p className="small muted">Drag the lamp anywhere. The robot compares its two light readings and turns toward the brighter side.</p> : null}
        {kit.arena === "line" ? <p className="small muted">Red sensor dot = it sees the black line. Watch how the robot turns toward whichever sensor sees the line.</p> : null}
        {kit.arena === "pid-line" ? <p className="small muted">The error says how far the line is from the centre sensor. The bigger the error, the bigger the difference between the wheel speeds: compare its smooth path with the two-sensor robot’s zig-zag.</p> : null}
        {kit.arena === "sumo" ? <p className="small muted">Drag the red rival anywhere in the ring before you start. Edge dots turn red over the white edge. The robot waits 5 seconds, as sumo rules require.</p> : null}
      </div>
    </div>
  </div>;
}

// Joystick directions for each joint: [label, which stick, direction].
const ARM_CONTROLS: { joint: number; label: string; dir: 1 | -1; key: string }[] = [
  { joint: 0, label: "◀ Base left", dir: 1, key: "ArrowLeft" }, { joint: 0, label: "Base right ▶", dir: -1, key: "ArrowRight" },
  { joint: 1, label: "▲ Shoulder up", dir: 1, key: "ArrowUp" }, { joint: 1, label: "▼ Shoulder down", dir: -1, key: "ArrowDown" },
  { joint: 2, label: "▲ Elbow up", dir: 1, key: "w" }, { joint: 2, label: "▼ Elbow down", dir: -1, key: "s" },
  { joint: 3, label: "Open gripper", dir: 1, key: "a" }, { joint: 3, label: "Close gripper", dir: -1, key: "d" },
];
const rad = (deg: number) => (deg * Math.PI) / 180;
/** Top view: forward is up the page and positive yaw swings to the left. */
const topPoint = (r: number, yaw: number) => ({ x: -r * Math.sin(rad(yaw)), y: -r * Math.cos(rad(yaw)) });

function ArmArena({ kit, ready, active, bus }: { kit: RobotKit; ready: boolean; active: boolean; bus: DriveBus }) {
  const [running, setRunning] = useState(false);
  const [arm, setArm] = useState<{ state: ArmState; status: string; readings: Record<string, string> }>(() => ({ state: armStart(), status: "Waiting to start", readings: {} }));
  const [held, setHeld] = useState<string | null>(null);
  const stateRef = useRef(armStart());
  const sticks = useRef([0, 0, 0, 0]);
  const real = useRealSketch(kit.sketch, (u) => { for (let ch = 0; ch < 4; ch++) u.setAnalog(ch, 2.5); });
  const realRef = useRef<RealSketch>(real);
  useEffect(() => { realRef.current = real; });
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) { setWasActive(active); if (!active) setRunning(false); }
  if (running && !ready) setRunning(false);

  useEffect(() => {
    if (!running) return;
    let raf = 0, last = 0;
    const tick = (t: number) => {
      const dt = last ? Math.min(0.05, (t - last) / 1000) : 0;
      last = t;
      if (dt > 0) {
        const uno = realRef.current.mode === "on" ? realRef.current.uno.current : null;
        if (uno) {
          // The joysticks are potentiometers: centred 2.5 V, pushed 0 V or 5 V on A0–A3.
          sticks.current.forEach((d, ch) => uno.setAnalog(ch, 2.5 + d * 2.5));
          const step = uno.run(dt * 1000);
          const targets = [3, 5, 6, 9].map((pin) => servoAngle(step.pulseUs[pin]));
          const state = armFollow(stateRef.current, targets);
          stateRef.current = state;
          bus.publish({ angles: state.angles, arena: { kind: "arm", block: state.block, cup: { r: CUP.r, yaw: CUP.yaw } } });
          const tip = armTip(state.angles);
          setArm({ state, status: state.delivered ? "The block is in the cup. Well done!" : "Your sketch is moving the servos", readings: Object.fromEntries([...JOINTS.map((name, i) => [name, targets[i] === null ? "no signal" : `${Math.round(targets[i]!)}° (${Math.round(step.pulseUs[[3, 5, 6, 9][i]])} µs)`]), ["Gripper height", `${tip.y.toFixed(1)} cm`]]) });
        } else {
          const next = stepArm(stateRef.current, sticks.current, dt);
          stateRef.current = next.state;
          setArm(next);
          bus.publish({ angles: next.state.angles, arena: { kind: "arm", block: next.state.block, cup: { r: CUP.r, yaw: CUP.yaw } } });
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, bus]);

  function press(control: (typeof ARM_CONTROLS)[number] | null) {
    sticks.current = [0, 0, 0, 0];
    if (control) sticks.current[control.joint] = control.dir;
    setHeld(control?.label ?? null);
  }
  function reset() { setRunning(false); press(null); stateRef.current = armStart(); setArm({ state: armStart(), status: "Back at the start", readings: {} }); void real.restart(); bus.publish({ angles: armStart().angles, arena: { kind: "arm", block: armStart().block, cup: { r: CUP.r, yaw: CUP.yaw } } }); }

  const { angles, block, delivered } = arm.state;
  const tip = armTip(angles);
  const jaw = 0.6 + ((angles[3] - ARM.lowest[3]) / (ARM.highest[3] - ARM.lowest[3])) * 2.6;
  const sideAngle = Math.atan2(tip.y - tip.elbow.y, tip.r - tip.elbow.r);
  const near = (yaw: number) => Math.abs(yaw - tip.yaw) < 8;
  const tipTop = topPoint(tip.r, tip.yaw), blockTop = topPoint(block.r, block.yaw), cupTop = topPoint(CUP.r, CUP.yaw);

  return <div className="card rk-arena-card">
    <h3>3. Test it</h3>
    {!ready ? <p className="small muted">Finish steps 1 and 2 to switch the arm on.</p> : null}
    <div className="inline">
      <button type="button" className="btn btn-primary" disabled={!ready || running} onClick={() => { setRunning(true); void recordActivity("ROBOT_BUILD", kit.id, true).catch(() => undefined); }}>Switch the arm on</button>
      <button type="button" className="btn" disabled={!running} onClick={() => { setRunning(false); press(null); }}>Switch off</button>
      <button type="button" className="btn" onClick={reset}>Reset arm</button>
    </div>
    <RealCodeSwitch real={real} disabled={running} />
    <div className="rk-arena-layout">
      <div className="rk-arm-views" tabIndex={running ? 0 : -1} aria-label="Robotic arm. Arrow keys move the base and shoulder, W and S the elbow, A and D the gripper."
        onKeyDown={(e) => { const c = ARM_CONTROLS.find((k) => k.key === e.key); if (c && running) { e.preventDefault(); press(c); } }}
        onKeyUp={(e) => { if (ARM_CONTROLS.some((k) => k.key === e.key)) press(null); }}>
        <svg className="rk-arena" viewBox="-8 -32 44 36" role="img" aria-label="Side view of the arm">
          <rect x={-8} y={-32} width={44} height={36} fill="#edf2f7" />
          <rect x={-8} y={0} width={44} height={4} fill="#c9b79c" />
          {near(CUP.yaw) ? <path d={`M${CUP.r - CUP.radius} -5 L${CUP.r - CUP.radius + 0.8} 0 L${CUP.r + CUP.radius - 0.8} 0 L${CUP.r + CUP.radius} -5`} fill="none" stroke="#0172e5" strokeWidth={0.6} /> : null}
          {!block.held ? <rect x={block.r - 1.5} y={-block.y - 1.5} width={3} height={3} fill="#f29200" opacity={near(block.yaw) ? 1 : 0.25} data-arm-block={delivered ? "delivered" : "table"} /> : null}
          <rect x={-3} y={-ARM.h0 + 2} width={6} height={ARM.h0 - 2} rx={1} fill="#26303a" />
          <line x1={0} y1={-ARM.h0} x2={tip.elbow.r} y2={-tip.elbow.y} stroke="#1d4f91" strokeWidth={1.6} strokeLinecap="round" />
          <line x1={tip.elbow.r} y1={-tip.elbow.y} x2={tip.r} y2={-tip.y} stroke="#2f6fe0" strokeWidth={1.3} strokeLinecap="round" />
          {[{ r: 0, y: ARM.h0 }, tip.elbow].map((joint, i) => <circle key={i} cx={joint.r} cy={-joint.y} r={0.9} fill="#ffcc00" stroke="#9a7400" strokeWidth={0.2} />)}
          <g transform={`translate(${tip.r} ${-tip.y}) rotate(${(-sideAngle * 180) / Math.PI})`} data-arm-tip={`${tip.r.toFixed(1)},${tip.y.toFixed(1)}`}>
            <line x1={0} y1={-jaw / 2} x2={2} y2={-jaw / 2} stroke="#374151" strokeWidth={0.5} />
            <line x1={0} y1={jaw / 2} x2={2} y2={jaw / 2} stroke="#374151" strokeWidth={0.5} />
          </g>
          {block.held ? <rect x={tip.r - 1.5} y={-tip.y - 1.5} width={3} height={3} fill="#f29200" data-arm-block="held" /> : null}
          <text x={-7} y={-29} fontSize={1.6} fill="#45566b">Side view</text>
        </svg>
        <svg className="rk-arena" viewBox="-30 -30 60 34" role="img" aria-label="Top view of the arm">
          <rect x={-30} y={-30} width={60} height={34} fill="#f4f1ea" />
          <circle cx={cupTop.x} cy={cupTop.y} r={CUP.radius} fill={delivered ? "#cfe8ff" : "#ffffff"} stroke="#0172e5" strokeWidth={0.5} strokeDasharray={delivered ? undefined : "1 0.8"} />
          <text x={cupTop.x} y={cupTop.y + CUP.radius + 2.6} textAnchor="middle" fontSize={1.6} fill="#0172e5">cup</text>
          <rect x={blockTop.x - 1.5} y={blockTop.y - 1.5} width={3} height={3} fill="#f29200" stroke="#9a5a00" strokeWidth={0.2} />
          <line x1={0} y1={0} x2={tipTop.x} y2={tipTop.y} stroke="#1d4f91" strokeWidth={1.4} strokeLinecap="round" />
          <circle cx={0} cy={0} r={3.2} fill="#26303a" />
          <circle cx={tipTop.x} cy={tipTop.y} r={0.9} fill={angles[3] <= ARM.closedAt ? "#374151" : "#ffcc00"} />
          <text x={-29} y={-27.5} fontSize={1.6} fill="#45566b">Top view</text>
        </svg>
      </div>
      <div className="rk-telemetry" aria-live="polite">
        <p><strong>{running ? arm.status : ready ? "Ready: switch the arm on" : "Not wired yet"}</strong></p>
        <dl>{(Object.keys(arm.readings).length ? Object.entries(arm.readings) : JOINTS.map((name, i) => [name, `${angles[i]}°`])).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <div className="rk-sticks" aria-label="Joysticks: hold a button to move a joint">
          {ARM_CONTROLS.map((c) => <button key={c.label} type="button" className={held === c.label ? "btn btn-primary" : "btn"} disabled={!running}
            onPointerDown={() => press(c)} onPointerUp={() => press(null)} onPointerLeave={() => { if (held === c.label) press(null); }} onPointerCancel={() => press(null)}>{c.label}</button>)}
        </div>
        <p className="small muted">Hold a button (or use the arrow keys, W/S and A/D on the arm) the way you would push a joystick. Lower the open gripper around the orange block, close it, lift, swing over the cup and open it.</p>
      </div>
    </div>
  </div>;
}

/**
 * One arena step driven by the real firmware: the arena sets the sensor pins, the emulated Uno runs
 * the sketch for the same time, and its motor-driver outputs move the robot.
 */
function firmwareStep(kit: RobotKit, s: { pose: Pose; travelled: number; light: { x: number; z: number }; sumo: ReturnType<typeof sumoStart> }, uno: Uno, dt: number, onOpponent: (o: { x: number; z: number }) => void, onFinished: () => void): DriveFrame {
  const level = (on: boolean) => (on ? "HIGH · black" : "LOW · floor");
  if (kit.arena === "line" || kit.arena === "pid-line") {
    const readings: Record<string, string> = {};
    if (kit.arena === "line") { const se = lineSensors(s.pose); uno.setDigital(2, se.left); uno.setDigital(3, se.right); readings["Left sensor (D2)"] = level(se.left); readings["Right sensor (D3)"] = level(se.right); }
    else { const se = pidSensors(s.pose); uno.setDigital(2, se.left); uno.setDigital(3, se.centre); uno.setDigital(8, se.right); Object.assign(readings, { "Left (D2)": level(se.left), "Centre (D3)": level(se.centre), "Right (D8)": level(se.right) }); }
    const step = uno.run(dt * 1000);
    const pid = kit.arena === "pid-line";
    const l = motorSpeed(step, 4, 5, pid ? 9 : undefined), r = motorSpeed(step, 6, 7, pid ? 10 : undefined);
    const a = advanceOnTrack(s.pose, l, r, dt, s.travelled);
    s.travelled = a.travelled;
    if (pid) readings["Speed L/R (PWM)"] = `${Math.round(l * 255)} / ${Math.round(r * 255)}`;
    return { pose: a.pose, left: l, right: r, laps: a.laps, status: a.bumped ? "Bumped the wall" : "Your sketch is steering", readings };
  }
  if (kit.arena === "light") {
    const left = eyeReading(s.pose, 1, s.light), right = eyeReading(s.pose, -1, s.light);
    uno.setAnalog(0, (left / 1023) * 5); uno.setAnalog(1, (right / 1023) * 5);
    const step = uno.run(dt * 1000);
    const l = motorSpeed(step, 4, 5), r = motorSpeed(step, 6, 7);
    const moved = driveStep(s.pose, l, r, dt);
    return { pose: moved.pose, left: l, right: r, status: step.serial ? `Serial: ${step.serial.trim().split("\n").pop()}` : "Your sketch is steering", readings: { "Left eye (A0)": String(left), "Right eye (A1)": String(right) } };
  }
  if (kit.arena === "sumo") {
    const st = s.sumo, edge = edgeSensors(st.pose), distance = sonarCm(st.pose, st.opponent);
    uno.setDigital(2, !edge.left); uno.setDigital(3, !edge.right);
    uno.setUltrasonic(8, 9, distance >= 999 ? null : distance);
    const step = uno.run(dt * 1000);
    const l = motorSpeed(step, 4, 5), r = motorSpeed(step, 6, 7);
    const w = st.outcome ? { pose: st.pose, opponent: st.opponent, outcome: st.outcome } : sumoWorld(st, l, r, dt);
    s.sumo = { ...st, pose: w.pose, opponent: w.opponent, outcome: w.outcome, time: st.time + dt };
    onOpponent(w.opponent);
    if (w.outcome && !st.outcome) onFinished();
    const status = w.outcome === "won" ? "Pushed the opponent out of the ring! You win." : w.outcome === "lost" ? "Drove out of the ring: the opponent wins." : "Your sketch is fighting";
    return { pose: w.pose, left: l, right: r, status, opponent: w.opponent, readings: { "Distance (D8/D9)": distance >= 999 ? "no echo" : `${distance} cm`, "Left edge (D2)": edge.left ? "LOW · white edge" : "HIGH · black ring", "Right edge (D3)": edge.right ? "LOW · white edge" : "HIGH · black ring" } };
  }
  // Bluetooth car: commands arrive over serial (sent when a button is pressed).
  const step = uno.run(dt * 1000);
  const l = motorSpeed(step, 4, 5), r = motorSpeed(step, 6, 7);
  const moved = driveStep(s.pose, l, r, dt);
  return { pose: moved.pose, left: l, right: r, status: moved.bumped ? "Bumped the wall: turn or reverse" : "Your sketch is driving", readings: {} };
}

/** The build journey across the top: each stage jumps to its section; Back and Next step through them. */
function Journey({ kitId, stages, current }: { kitId: string; stages: { id: string; label: React.ReactNode; done: boolean }[]; current: number }) {
  const [at, setAt] = useState<number | null>(null);
  const here = at ?? current;
  const go = (i: number) => {
    const n = Math.max(0, Math.min(stages.length - 1, i));
    setAt(n);
    document.getElementById(`kit-${stages[n].id}-${kitId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  return <nav className="rk-journey" aria-label="Build journey">
    <button type="button" className="btn" onClick={() => go(here - 1)} disabled={here === 0}>← Back</button>
    <ol className="rk-progress" aria-label="Build progress">
      {stages.map((s, i) => <li key={s.id} data-done={s.done} aria-current={i === here ? "step" : undefined}><button type="button" onClick={() => go(i)}>{s.label}</button></li>)}
    </ol>
    <button type="button" className="btn btn-primary" onClick={() => go(here + 1)} disabled={here === stages.length - 1}>Next →</button>
  </nav>;
}
