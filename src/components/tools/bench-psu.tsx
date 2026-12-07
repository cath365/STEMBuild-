"use client";

import { useState } from "react";
import { LOADS, PSU_LIMITS, operate, type LoadKind, type PsuSettings } from "@/lib/equipment/benchpsu";
import { TrainingPanel } from "@/components/tools/training-panel";

export function BenchPsu() {
  const [s, setS] = useState<PsuSettings>({ vSet: 5, iSet: 1, ovp: 31, on: false });
  const [load, setLoad] = useState<{ kind: LoadKind; ohms: number }>({ kind: "resistor", ohms: 100 });
  const [burnt, setBurnt] = useState(false);
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const [rGuess, setRGuess] = useState("");
  const mark = (...ids: string[]) => setDone((d) => new Set([...d, ...ids]));

  const st = operate(s, load);
  const isLed = load.kind === "led-bare" || load.kind === "led-resistor";

  function apply(nextS: PsuSettings, nextLoad = load) {
    setS(nextS); setLoad(nextLoad);
    const r = operate(nextS, nextLoad);
    if (r.ledBurnt) { setBurnt(true); mark("burnt"); }
    if (nextLoad.kind === "led-bare" && r.mode === "CC" && !r.ledBurnt && nextS.on && r.i >= 0.015) mark("cc-led");
    if (nextLoad.kind === "short" && r.mode === "CC" && nextS.on) mark("short");
    if (nextLoad.kind === "motor-stall" && nextS.on && r.mode === "CC") mark("stall");
    if (r.mode === "OVP") mark("ovp");
    if (nextS.on && !s.on && nextS.iSet <= 0.1) mark("limit-first");
  }

  const ohmsOk = load.kind === "resistor" && s.on && st.mode === "CV" && Math.abs(Number(rGuess) - load.ohms) <= load.ohms * 0.02;
  const steps = [
    { id: "limit-first", title: "Set the current limit before switching on", task: "With the output OFF, set the current limit to 100 mA or less, then switch on.", realLife: "Professionals set the limit first on every new circuit, so a wiring mistake costs nothing instead of a burnt part.", done: done.has("limit-first") },
    { id: "ohm", title: "Measure a resistor with Ohm's law", task: "Power the resistor in CV, read V and I, and enter R = V ÷ I.", realLife: "Reading volts and amps together tells you what a load is really doing.", done: done.has("ohm") },
    { id: "burnt", title: "See why LEDs need a resistor", task: "Connect the bare LED with a high current limit and switch on. (It burns.)", realLife: "An LED's current rises steeply above its forward voltage; without a resistor or current limit it destroys itself in milliseconds.", done: done.has("burnt") },
    { id: "cc-led", title: "Drive an LED with constant current", task: "Replace the LED, set a 20 mA limit and 5 V, and switch on: the supply crosses over to CC and protects it.", realLife: "LED drivers in torches and street lights are constant-current supplies for exactly this reason.", done: done.has("cc-led") },
    { id: "stall", title: "Find a motor's stall current", task: "Stall the motor with a 1 A limit and watch the supply go into CC.", realLife: "Stall current sizes the motor driver and fuse. A stalled motor overheats quickly.", done: done.has("stall") },
    { id: "short", title: "Survive a short circuit", task: "Connect the short with a modest current limit and switch on.", realLife: "A current-limited supply turns a short into a harmless, visible CC reading instead of smoke.", done: done.has("short") },
    { id: "ovp", title: "Use over-voltage protection", task: "Set OVP below the voltage setting and switch on: the output trips.", realLife: "OVP protects sensitive 3.3 V and 5 V boards from a slip of the voltage knob.", done: done.has("ovp") },
  ];

  return <div className="eq-layout">
    <div className="eq-main">
      <section className="eq-instrument" aria-label="Bench power supply front panel">
        <div className="calc-head"><h2>Bench power supply · 0–{PSU_LIMITS.maxV} V / 0–{PSU_LIMITS.maxA} A</h2>
          <span className={st.mode === "CC" ? "eq-badge fault" : st.mode === "CV" ? "eq-badge ok" : "eq-badge"}>{st.mode}</span></div>
        <div className="eq-display" aria-live="polite">
          <div><span>Voltage</span><strong>{st.v.toFixed(2)} V</strong></div>
          <div><span>Current</span><strong>{st.i < 1 ? `${(st.i * 1000).toFixed(1)} mA` : `${st.i.toFixed(3)} A`}</strong></div>
          <div><span>Power</span><strong>{st.powerW.toFixed(2)} W</strong></div>
          <div><span>Set V / I</span><strong>{s.vSet.toFixed(1)} V / {s.iSet.toFixed(3)} A</strong></div>
        </div>
        <div className="eq-controls">
          <label className="field">Voltage (V)<input className="input" type="number" min={0} max={PSU_LIMITS.maxV} step={0.1} value={s.vSet} onChange={(e) => apply({ ...s, vSet: Number(e.target.value) })} /></label>
          <label className="field">Current limit (A)<input className="input" type="number" min={0} max={PSU_LIMITS.maxA} step={0.005} value={s.iSet} onChange={(e) => apply({ ...s, iSet: Number(e.target.value) })} /></label>
          <label className="field">OVP (V)<input className="input" type="number" min={1} max={31} step={0.5} value={s.ovp} onChange={(e) => apply({ ...s, ovp: Number(e.target.value) })} /></label>
          <button type="button" className={s.on ? "eq-key danger" : "eq-key on"} onClick={() => apply({ ...s, on: !s.on })}>{s.on ? "OUTPUT OFF" : "OUTPUT ON"}</button>
        </div>
        {st.mode === "OVP" ? <p className="small" role="alert" style={{ color: "#ff8a80" }}>Over-voltage protection: the set voltage is above the OVP level, so the output is disabled.</p> : null}
        <div className="eq-controls">
          <label className="field">Connected load<select className="select" value={load.kind} onChange={(e) => apply(s, { ...load, kind: e.target.value as LoadKind })}>{(Object.keys(LOADS) as LoadKind[]).map((k) => <option key={k} value={k}>{LOADS[k].label}</option>)}</select></label>
          {load.kind === "resistor" || load.kind === "led-resistor" ? <label className="field">Resistance (Ω)<input className="input" type="number" min={1} max={100000} value={load.ohms} onChange={(e) => apply(s, { ...load, ohms: Math.max(1, Number(e.target.value)) })} /></label> : null}
          {isLed && burnt ? <button type="button" className="eq-key" onClick={() => setBurnt(false)}>Replace the LED</button> : null}
        </div>
        <p className="small">{LOADS[load.kind].note}</p>
        {isLed ? <div className="inline" aria-live="polite">
          <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="14" fill={burnt ? "#3b3b3b" : st.i > 0.001 ? `rgba(255,59,48,${Math.min(1, 0.25 + st.i / 0.02)})` : "#5b2020"} stroke="#999" /></svg>
          <span className="small">{burnt ? "The LED is burnt out (it drew more than 30 mA). Replace it and set a current limit first." : st.i > 0.001 ? `LED lit at ${(st.i * 1000).toFixed(1)} mA` : "LED off"}</span>
        </div> : null}
        {load.kind === "board" && s.on ? <p className="small">{st.boardBrownout ? "The board keeps resetting: brown-out below 4.5 V." : "The board is running."}</p> : null}
      </section>

      <section className="card stack">
        <h3>Ohm&apos;s law check</h3>
        <div className="inline"><label className="field" style={{ maxWidth: 220 }}>R = V ÷ I (Ω)<input className="input" inputMode="decimal" value={rGuess} onChange={(e) => setRGuess(e.target.value)} /></label>
          <button type="button" className="btn" onClick={() => { if (ohmsOk) mark("ohm"); }}>Check</button>
          {done.has("ohm") ? <span className="badge badge-green">Correct</span> : rGuess && !ohmsOk ? <span className="small muted">Power the resistor in CV mode and divide the displayed volts by amps.</span> : null}</div>
      </section>
    </div>
    <TrainingPanel title="Use a bench power supply" intro="Every electronics lab starts with a bench supply. Learn the habits that protect your parts: current limit first, read V and I together, understand CV and CC." steps={steps}
      safety={["Set the current limit before connecting a new circuit.", "Switch the output off before changing wiring.", "Bench supplies above about 50 V DC, or with large capacitors, can give dangerous shocks.", "Batteries and capacitors can push current back into a supply: check the manual before charging anything."]} />
  </div>;
}
