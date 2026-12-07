"use client";

import { useEffect, useState } from "react";
import { LOAD_LIMITS, SOURCES, SOURCE_BY_ID, createLoadSim, maxPowerPoint, stepLoad, withSettings, type LoadMode, type LoadSim, type SourceId } from "@/lib/equipment/eload";
import { TrainingPanel, downloadText } from "@/components/tools/training-panel";

const UNITS: Record<LoadMode, string> = { CC: "A", CR: "Ω", CV: "V", CP: "W" };
const MODE_HELP: Record<LoadMode, string> = {
  CC: "Constant current: sinks the set amps whatever the voltage. Battery and PSU testing.",
  CR: "Constant resistance: behaves like a resistor. Simulates a real load such as a heater or LED string.",
  CV: "Constant voltage: draws whatever current holds the voltage at the set value. Tests current-limited sources and chargers.",
  CP: "Constant power: draws the set watts. Simulates a DC-DC converter or a device that uses fixed power.",
};
const SPEEDS = [1, 10, 60, 300];

type State = { sim: LoadSim; done: ReadonlySet<string> };

/** Training milestones reached by moving from `prev` to `next`. Pure, so it can run inside state updates. */
function milestones(prev: LoadSim, next: LoadSim): string[] {
  const out: string[] = [];
  const on = next.settings.inputOn, p = next.point, s = next.settings;
  if (on && next.sourceId === "liion" && s.mode === "CC" && p.current >= 0.99) out.push("cc");
  if (on && p.current >= 0.5 && prev.settings.remoteSense !== s.remoteSense) out.push("sense");
  if (on && next.sourceId === "psu" && s.mode === "CC" && s.setpoint > 3) out.push("limit");
  if (on && next.sourceId === "solar") {
    const mpp = maxPowerPoint(SOURCE_BY_ID.solar, next);
    if (mpp.power > 0.2 && p.loadPower >= mpp.power * 0.97) out.push("mpp");
  }
  if (next.protection === "OTP") out.push("otp");
  if (next.batteryTest.finished && !prev.batteryTest.finished) out.push("capacity");
  return out;
}

function advance(st: State, next: LoadSim, extra: string[] = []): State {
  const reached = [...milestones(st.sim, next), ...extra].filter((m) => !st.done.has(m));
  return { sim: next, done: reached.length ? new Set([...st.done, ...reached]) : st.done };
}

function Chart({ log }: { log: LoadSim["log"] }) {
  if (log.length < 2) return <p className="small">The chart fills in while the input is on.</p>;
  const t0 = log[0][0], t1 = log[log.length - 1][0] || 1;
  const vMax = Math.max(1, ...log.map((p) => p[1])) * 1.1, iMax = Math.max(0.1, ...log.map((p) => p[2])) * 1.1;
  const x = (t: number) => ((t - t0) / Math.max(1e-9, t1 - t0)) * 600;
  const path = (k: 1 | 2, max: number) => log.map((p, i) => `${i ? "L" : "M"}${x(p[0]).toFixed(1)},${(180 - (p[k] / max) * 170).toFixed(1)}`).join("");
  return <svg viewBox="0 0 600 190" className="eq-svg" role="img" aria-label={`Voltage and current over the last ${Math.round(t1 - t0)} seconds`}>
    {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={0} x2={600} y1={180 - f * 170} y2={180 - f * 170} stroke="#2b3743" />)}
    <path d={path(1, vMax)} fill="none" stroke="#7dff9b" strokeWidth={2} />
    <path d={path(2, iMax)} fill="none" stroke="#ffb347" strokeWidth={2} />
    <text x={6} y={14} fill="#7dff9b" fontSize={12}>V (max {vMax.toFixed(1)})</text>
    <text x={150} y={14} fill="#ffb347" fontSize={12}>A (max {iMax.toFixed(2)})</text>
    <text x={594} y={186} fill="#c4cfda" fontSize={11} textAnchor="end">{Math.round(t1 - t0)} s</text>
  </svg>;
}

export function ElectronicLoad() {
  const [st, setSt] = useState<State>(() => ({ sim: createLoadSim("liion"), done: new Set() }));
  const [speed, setSpeed] = useState(1);
  const [rGuess, setRGuess] = useState("");
  const { sim, done } = st;
  const source = SOURCE_BY_ID[sim.sourceId];
  const { point, settings } = sim;

  useEffect(() => {
    if (!settings.inputOn) return;
    const id = setInterval(() => setSt((s) => advance(s, stepLoad(s.sim, 0.25 * speed))), 250);
    return () => clearInterval(id);
  }, [settings.inputOn, speed]);

  const update = (patch: Parameters<typeof withSettings>[1]) => setSt((s) => advance(s, withSettings(s.sim, patch)));
  const setBatteryTest = (patch: Partial<LoadSim["batteryTest"]>, inputOn?: boolean) =>
    setSt((s) => advance(s, withSettings({ ...s.sim, batteryTest: { ...s.sim.batteryTest, ...patch } }, inputOn === undefined ? {} : { settings: { inputOn } })));
  const guessOk = Math.abs(Number(rGuess) / 1000 - 0.06) <= 0.012;

  const steps = [
    { id: "cc", title: "Draw a constant current from a cell", task: "Device: 18650 cell. Mode CC, set 1 A or more, press INPUT ON. Watch the voltage drop below 4.2 V.", realLife: "CC mode is how battery datasheets are measured: discharge at a fixed current and log the voltage.", done: done.has("cc") },
    { id: "sense", title: "Switch to 4-wire (remote sense)", task: "With current flowing, turn REMOTE SENSE on (or off) and compare the voltage. The difference is the drop across the test leads.", realLife: "At high current the leads drop real voltage. Separate sense wires measure right at the device terminals.", done: done.has("sense") },
    { id: "rint", title: "Measure the cell's internal resistance", task: "With sense on, note the voltage at two currents (e.g. 0.5 A and 2.5 A). R = ΔV ÷ ΔI. Enter it in milliohms below.", realLife: "Internal resistance shows a cell's health: worn cells rise from ~50 mΩ to 150 mΩ and more.", done: done.has("rint") },
    { id: "capacity", title: "Run a battery capacity test", task: "CC 3 A (1C), cut-off 3.0 V, press START TEST and speed up time. Read the measured mAh and Wh.", realLife: "Real tests take hours; the load stops itself at the cut-off so the cell is not over-discharged.", done: done.has("capacity") },
    { id: "limit", title: "Find a power supply's current limit", task: "Device: bench PSU. CC 4 A, INPUT ON. The supply cannot deliver it: watch the voltage collapse.", realLife: "Checking that a supply's current limit works protects the circuits you will power from it.", done: done.has("limit") },
    { id: "mpp", title: "Find a solar panel's maximum power point", task: "Device: solar panel. Use CV mode and adjust the voltage until the power is as high as it will go.", realLife: "MPPT charge controllers do exactly this all day, because panel power peaks at one voltage.", done: done.has("mpp") },
    { id: "otp", title: "See over-temperature protection", task: "Bench PSU, CC 2.9 A, ambient 70 °C (a hot cabinet). Speed up time until OTP trips.", realLife: "Loads turn every watt into heat. Blocked fans or a hot room trip protection; never defeat it.", done: done.has("otp") },
  ];

  return <div className="eq-layout">
    <div className="eq-main">
      <section className="eq-instrument" aria-label="Electronic load front panel">
        <div className="calc-head"><h2>DC electronic load · 150 V / 30 A / 150 W</h2>{sim.protection ? <span className="eq-badge fault">{sim.protection} TRIPPED</span> : <span className={settings.inputOn ? "eq-badge ok" : "eq-badge"}>{settings.inputOn ? "INPUT ON" : "INPUT OFF"}</span>}</div>
        <div className="eq-display" aria-live="polite">
          <div><span>Voltage {settings.remoteSense ? "(sense)" : "(terminals)"}</span><strong>{point.measuredVoltage.toFixed(3)} V</strong></div>
          <div><span>Current</span><strong>{point.current.toFixed(3)} A</strong></div>
          <div><span>Power</span><strong>{(point.measuredVoltage * point.current).toFixed(2)} W</strong></div>
          <div><span>Heatsink</span><strong className={sim.heatsinkC > 70 ? "eq-warn" : undefined}>{sim.heatsinkC.toFixed(1)} °C</strong></div>
          {source.battery ? <div><span>Cell charge</span><strong>{(sim.soc * 100).toFixed(1)} %</strong></div> : null}
          {sim.batteryTest.running || sim.batteryTest.finished ? <div><span>Capacity{sim.batteryTest.finished ? " (final)" : ""}</span><strong>{(sim.batteryTest.ah * 1000).toFixed(0)} mAh</strong></div> : null}
          {sim.batteryTest.running || sim.batteryTest.finished ? <div><span>Energy</span><strong>{sim.batteryTest.wh.toFixed(2)} Wh</strong></div> : null}
        </div>
        {point.message ? <p className="small" role="status" style={{ color: "#ffb347" }}>{point.message}</p> : null}
        {sim.protection ? <p className="small" role="alert" style={{ color: "#ff8a80" }}>{sim.protection === "OTP" ? "Over-temperature: the heatsink passed 85 °C, so the input switched off. Let it cool, lower the power or the ambient, then switch on again." : `${sim.protection} protection tripped. Reduce the setting before switching on again.`}</p> : null}

        <div className="eq-controls">
          <label className="field">Device under test<select className="select" value={sim.sourceId} onChange={(e) => update({ sourceId: e.target.value as SourceId, settings: { inputOn: false } })}>{SOURCES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <div role="group" aria-label="Mode" className="eq-controls">{(["CC", "CR", "CV", "CP"] as LoadMode[]).map((m) => <button key={m} type="button" className="eq-key" aria-pressed={settings.mode === m} onClick={() => update({ settings: { mode: m, inputOn: false, setpoint: m === "CC" ? 0.5 : m === "CR" ? 10 : m === "CV" ? Number(Math.max(0.5, source.voltage(0, sim) * 0.8).toFixed(2)) : 2 } })}>{m}</button>)}</div>
          <label className="field">Set ({UNITS[settings.mode]})<input className="input" type="number" step={settings.mode === "CR" ? 0.5 : 0.05} min={0} value={Number(settings.setpoint.toFixed(3))} onChange={(e) => update({ settings: { setpoint: Math.max(0, Number(e.target.value)) } })} /></label>
          <button type="button" className={settings.inputOn ? "eq-key danger" : "eq-key on"} onClick={() => update({ settings: { inputOn: !settings.inputOn } })}>{settings.inputOn ? "INPUT OFF" : "INPUT ON"}</button>
          <button type="button" className="eq-key" aria-pressed={settings.remoteSense} onClick={() => update({ settings: { remoteSense: !settings.remoteSense } })}>REMOTE SENSE</button>
        </div>
        <p className="small">{MODE_HELP[settings.mode]}</p>

        <div className="eq-controls">
          {source.battery ? <>
            <label className="field">Cut-off (V)<input className="input" type="number" step={0.05} min={2.5} max={4.2} value={sim.batteryTest.cutoffV} onChange={(e) => setBatteryTest({ cutoffV: Number(e.target.value) })} /></label>
            <button type="button" className="eq-key" onClick={() => setBatteryTest({ running: true, ah: 0, wh: 0, seconds: 0, finished: false }, true)}>START TEST</button>
            <button type="button" className="eq-key" onClick={() => update({ soc: 1, batteryTest: { ...sim.batteryTest, running: false, finished: false, ah: 0, wh: 0, seconds: 0 } })}>Fresh cell</button>
          </> : null}
          {sim.sourceId === "solar" ? <label className="field">Sunlight (W/m²)<input className="input" type="number" step={50} min={0} max={1200} value={sim.irradiance} onChange={(e) => update({ irradiance: Number(e.target.value) })} /></label> : null}
          <label className="field">Ambient (°C)<input className="input" type="number" min={0} max={80} value={sim.ambientC} onChange={(e) => update({ ambientC: Number(e.target.value) })} /></label>
          <label className="field">Time speed<select className="select" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>{SPEEDS.map((s) => <option key={s} value={s}>{s}×</option>)}</select></label>
        </div>
        <p className="small">{source.what}</p>
        <Chart log={sim.log} />
        <div className="inline"><button type="button" className="eq-key" disabled={sim.log.length < 2} onClick={() => downloadText("eload-log.csv", ["seconds,volts,amps", ...sim.log.map((p) => p.map((n) => n.toFixed(4)).join(","))].join("\r\n"), "text/csv")}>Export CSV log</button></div>
      </section>

      <section className="card stack">
        <h3>Measure internal resistance</h3>
        <p className="small muted">Two readings with remote sense on: R = (V₁ − V₂) ÷ (I₂ − I₁).</p>
        <div className="inline"><label className="field" style={{ maxWidth: 200 }}>Your answer (mΩ)<input className="input" inputMode="decimal" value={rGuess} onChange={(e) => setRGuess(e.target.value)} /></label>
          <button type="button" className="btn" onClick={() => { if (guessOk) setSt((s) => advance(s, s.sim, ["rint"])); }}>Check</button>
          {done.has("rint") ? <span className="badge badge-green">Correct: about 60 mΩ</span> : rGuess && !guessOk ? <span className="small muted">Not yet. Did you use remote sense and two clearly different currents?</span> : null}
        </div>
        <p className="small muted">Limits: {LOAD_LIMITS.maxVoltage} V, {LOAD_LIMITS.maxCurrent} A, {LOAD_LIMITS.maxPower} W, over-temperature at {LOAD_LIMITS.otpC} °C.</p>
      </section>
    </div>
    <TrainingPanel title="Use an electronic load" intro="Electronic loads test anything that supplies power. Work through the tasks on the front panel; each one ticks itself when you have done it." steps={steps}
      safety={["Check polarity before connecting: reverse connection can destroy the load.", "Never exceed the voltage rating: an electronic load cannot protect itself from overvoltage.", "Use thick, short leads at high current, and tighten the terminals.", "Li-ion cells can burn if shorted or over-discharged: always set a cut-off voltage."]} />
  </div>;
}
