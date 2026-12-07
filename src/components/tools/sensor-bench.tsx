"use client";

import { useEffect, useState } from "react";
import { DEFAULT_ENV, SENSORS, SENSOR_BY_ID, calibrate, type Calibration, type Reading, type SensorEnv } from "@/lib/equipment/sensors";
import { mulberry32 } from "@/lib/equipment/random";
import { TrainingPanel } from "@/components/tools/training-panel";

type St = {
  sensorId: string;
  x: Record<string, number>;
  options: Record<string, string[]>;
  cal: Record<string, Calibration>;
  env: SensorEnv;
  heaterS: number;
  tick: number;
  reading: Reading | null;
  history: { truth: number; value: number }[];
  range: Record<string, [number, number]>;
  done: ReadonlySet<string>;
};

const fmt = (n: number, digits = 2) => (Math.abs(n) >= 1000 ? n.toFixed(0) : n.toFixed(digits));

function initial(): St {
  return {
    sensorId: "ntc",
    x: Object.fromEntries(SENSORS.map((s) => [s.id, s.initial])),
    options: Object.fromEntries(SENSORS.map((s) => [s.id, s.id === "thermocouple" ? ["cjc"] : []])),
    cal: Object.fromEntries(SENSORS.map((s) => [s.id, s.defaultCalibration])),
    env: DEFAULT_ENV, heaterS: 0, tick: 0, reading: null, history: [], range: {}, done: new Set(),
  };
}

/** Milestones are computed from state, so they work the same for every way of reaching them. */
function withMilestones(s: St): St {
  const add: string[] = [];
  const spanOf = (id: string) => { const r = s.range[id]; const d = SENSOR_BY_ID[id]; return r ? (r[1] - r[0]) / (d.max - d.min) : 0; };
  if (SENSORS.some((d) => spanOf(d.id) >= 0.5)) add.push("sweep");
  if (s.options.ntc.includes("steinhart")) add.push("ntc");
  if (s.sensorId === "thermocouple" && s.options.thermocouple.includes("cjc") && s.done.has("cjc-off")) add.push("cjc");
  if (s.sensorId === "thermocouple" && !s.options.thermocouple.includes("cjc")) add.push("cjc-off");
  if (s.sensorId === "hcsr04" && s.env.ambientC <= 5 && s.options.hcsr04.includes("tempcomp")) add.push("sound");
  if (s.cal.loadcell.tare !== 0 && s.cal.loadcell.scale !== 1) add.push("loadcell");
  if (s.options.acs712.includes("avg")) add.push("noise");
  if (s.cal.mq2.r0 !== SENSOR_BY_ID.mq2.defaultCalibration.r0 && s.heaterS >= 180) add.push("gas");
  if (s.cal.bmp280.p0 !== SENSOR_BY_ID.bmp280.defaultCalibration.p0) add.push("baro");
  const fresh = add.filter((m) => !s.done.has(m));
  return fresh.length ? { ...s, done: new Set([...s.done, ...fresh]) } : s;
}

function sample(s: St): St {
  const sensor = SENSOR_BY_ID[s.sensorId];
  const truth = s.x[s.sensorId];
  const reading = sensor.read(truth, { env: s.env, rng: mulberry32(s.tick + 1), options: new Set(s.options[s.sensorId]), cal: s.cal[s.sensorId], warmupS: s.heaterS });
  const r = s.range[s.sensorId] ?? [truth, truth];
  return { ...s, tick: s.tick + 1, heaterS: s.heaterS + 0.4 * 30, reading, history: [...s.history, { truth, value: reading.valid ? reading.value : NaN }].slice(-80), range: { ...s.range, [s.sensorId]: [Math.min(r[0], truth), Math.max(r[1], truth)] } };
}

function Chart({ history, min, max, unit }: { history: St["history"]; min: number; max: number; unit: string }) {
  if (history.length < 2) return null;
  const lo = Math.min(min, ...history.map((h) => h.value).filter(Number.isFinite)), hi = Math.max(max, ...history.map((h) => h.value).filter(Number.isFinite));
  const y = (v: number) => 150 - ((v - lo) / Math.max(1e-9, hi - lo)) * 140;
  const x = (i: number) => (i / 79) * 600;
  const line = (k: "truth" | "value") => history.map((h, i) => (Number.isFinite(h[k]) ? `${i && Number.isFinite(history[i - 1][k]) ? "L" : "M"}${x(i).toFixed(1)},${y(h[k]).toFixed(1)}` : "")).join("");
  return <svg viewBox="0 0 600 160" className="eq-svg" role="img" aria-label={`Measured value against the true value, in ${unit}`}>
    <path d={line("truth")} fill="none" stroke="#7aa7d9" strokeWidth={2} strokeDasharray="6 4" />
    <path d={line("value")} fill="none" stroke="#7dff9b" strokeWidth={2} />
    <text x={6} y={14} fill="#7aa7d9" fontSize={12}>true value</text>
    <text x={90} y={14} fill="#7dff9b" fontSize={12}>what your code reads</text>
  </svg>;
}

export function SensorBench() {
  const [st, setSt] = useState<St>(initial);
  const sensor = SENSOR_BY_ID[st.sensorId];
  const truth = st.x[st.sensorId];
  const options = new Set(st.options[st.sensorId]);
  const set = (fn: (s: St) => St) => setSt((s) => withMilestones(fn(s)));

  useEffect(() => {
    const id = setInterval(() => setSt((s) => withMilestones(sample(s))), 400);
    return () => clearInterval(id);
  }, []);

  const r = st.reading;
  const err = r && r.valid ? r.value - truth : null;
  const categories = [...new Set(SENSORS.map((s) => s.category))];

  const steps = [
    { id: "sweep", title: "Sweep a sensor across its range", task: "Pick any sensor and move the physical quantity across at least half of its range. Watch signal, raw value and reading change together.", realLife: "Characterising a sensor over its whole range shows where it is linear, where it saturates and where it is noisy.", done: st.done.has("sweep") },
    { id: "ntc", title: "Fix a non-linear sensor in code", task: "NTC thermistor: set the temperature to 80 °C and compare the naive straight-line map with the β equation (tick the option).", realLife: "Many sensors are non-linear; the datasheet gives the equation or a lookup table to use in firmware.", done: st.done.has("ntc") },
    { id: "cjc", title: "Understand cold-junction compensation", task: "Thermocouple: turn compensation OFF, see the reading drop by the room temperature, then turn it back ON.", realLife: "A thermocouple measures a temperature difference. Every thermocouple instrument measures its own terminal temperature.", done: st.done.has("cjc") },
    { id: "sound", title: "Correct for the environment", task: "Ultrasonic: set the room to 5 °C or colder, note the error, then enable temperature compensation.", realLife: "Outdoor robots and tank-level sensors read wrong in winter unless they correct for air temperature.", done: st.done.has("sound") },
    { id: "loadcell", title: "Tare and calibrate a scale", task: "Load cell: with 0 kg press Tare; put a known mass on (e.g. 1 kg), press 'Calibrate with known mass'. Check other masses.", realLife: "Every scale, from kitchen to industrial, is tared and span-calibrated with certified test weights.", done: st.done.has("loadcell") },
    { id: "noise", title: "Reduce noise by averaging", task: "Current sensor: watch the jitter at 0 A, then enable 64-sample averaging.", realLife: "Averaging (or a low-pass filter) trades speed for a steadier reading.", done: st.done.has("noise") },
    { id: "gas", title: "Warm up and calibrate a gas sensor", task: "MQ-2: wait at least 3 minutes of heater time (it counts up), then in clean air (0 ppm) press 'Calibrate R0'.", realLife: "MQ sensors read wrongly while cold. New ones need a 24–48 h burn-in before calibration.", done: st.done.has("gas") },
    { id: "baro", title: "Calibrate a barometric altimeter", task: "BMP280: note the altitude error, set the slider to a known altitude and press 'Set known altitude'.", realLife: "Pilots set the local sea-level pressure (QNH) before every flight for exactly this reason.", done: st.done.has("baro") },
  ];

  return <div className="eq-layout">
    <div className="eq-main">
      <section className="card stack">
        <div className="calc-head"><h2>Choose a sensor</h2><span className="badge">{SENSORS.length} sensors</span></div>
        {categories.map((c) => <div key={c} className="inline"><strong className="small" style={{ minWidth: 110 }}>{c}</strong><div className="project-area-chips" role="group" aria-label={c}>{SENSORS.filter((s) => s.category === c).map((s) => <button key={s.id} type="button" className={st.sensorId === s.id ? "chip active" : "chip"} aria-pressed={st.sensorId === s.id} onClick={() => set((x) => ({ ...x, sensorId: s.id, history: [] }))}>{s.name}</button>)}</div></div>)}
      </section>

      <section className="eq-instrument" aria-label={`${sensor.name} test bench`}>
        <div className="calc-head"><h2>{sensor.name}</h2><span className="eq-badge">{sensor.interface}</span></div>
        <p className="small">{sensor.part}</p>
        <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>{sensor.chain.map((c) => <li key={c}>{c}</li>)}</ol>
        <label className="field"><span>{sensor.measures}: <strong>{fmt(truth)} {sensor.unit}</strong> (the true, physical value)</span>
          <input type="range" min={sensor.min} max={sensor.max} step={sensor.step} value={truth} onChange={(e) => set((s) => ({ ...s, x: { ...s.x, [s.sensorId]: Number(e.target.value) } }))} aria-label={`${sensor.measures} in ${sensor.unit}`} />
        </label>
        <div className="eq-display" aria-live="polite">
          <div><span>Signal</span><strong>{r ? `${fmt(r.signal, 3)} ${r.signalUnit}` : "…"}</strong></div>
          <div><span>{r?.rawLabel ?? "Raw"}</span><strong>{r ? fmt(r.raw, 1) : "…"}</strong></div>
          <div><span>Reading</span><strong className={r && !r.valid ? "eq-fault" : undefined}>{r ? (r.valid ? `${fmt(r.value)} ${sensor.unit}` : "NO READING") : "…"}</strong></div>
          <div><span>Error</span><strong className={err !== null && Math.abs(err) > (sensor.max - sensor.min) * 0.02 ? "eq-warn" : undefined}>{err === null ? "—" : `${err >= 0 ? "+" : ""}${fmt(err)} ${sensor.unit}`}</strong></div>
        </div>
        <Chart history={st.history} min={sensor.min} max={sensor.max} unit={sensor.unit} />
        {sensor.options.length ? <div className="eq-controls">{sensor.options.map((o) => <button key={o.id} type="button" className="eq-key" aria-pressed={options.has(o.id)} title={o.help} onClick={() => set((s) => { const cur = new Set(s.options[s.sensorId]); if (cur.has(o.id)) cur.delete(o.id); else cur.add(o.id); return { ...s, options: { ...s.options, [s.sensorId]: [...cur] } }; })}>{o.label}</button>)}</div> : null}
        {sensor.calibration.length ? <div className="stack">
          <div className="eq-controls">{sensor.calibration.map((a) => <button key={a.id} type="button" className="eq-key" disabled={!r} onClick={() => r && set((s) => ({ ...s, cal: { ...s.cal, [s.sensorId]: calibrate(sensor, a.id, r.raw, truth, s.cal[s.sensorId], r.value) } }))}>{a.label}</button>)}
            <button type="button" className="eq-key" onClick={() => set((s) => ({ ...s, cal: { ...s.cal, [s.sensorId]: sensor.defaultCalibration } }))}>Reset calibration</button></div>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{sensor.calibration.map((a) => <li key={a.id}><strong>{a.label}:</strong> {a.help}</li>)}</ul>
        </div> : null}
        <div className="eq-controls">
          <label className="field">Room temperature (°C)<input className="input" type="number" min={-20} max={50} value={st.env.ambientC} onChange={(e) => set((s) => ({ ...s, env: { ...s.env, ambientC: Number(e.target.value) } }))} /></label>
          {sensor.id === "bmp280" ? <label className="field">Today&apos;s sea-level pressure (hPa)<input className="input" type="number" min={950} max={1050} value={st.env.seaLevelHpa} onChange={(e) => set((s) => ({ ...s, env: { ...s.env, seaLevelHpa: Number(e.target.value) } }))} /></label> : null}
          {sensor.id === "mq2" ? <span className="small">Heater on for {Math.floor(st.heaterS / 60)} min {Math.floor(st.heaterS % 60)} s (simulated, 30× speed)</span> : null}
        </div>
        <p className="small"><strong>In the real world:</strong> {sensor.realWorld}</p>
      </section>
    </div>
    <TrainingPanel title="Work with real sensors" intro="Every sensor turns something physical into a number, imperfectly. Learn the chain, the errors and the calibration that real engineers use." steps={steps}
      safety={["Check the sensor's supply voltage: many modules are 3.3 V only.", "Gas sensors are indicators, not certified alarms. Never use one to decide whether a space is safe.", "Thermocouples in furnaces and mains-powered heaters need proper insulation and enclosures."]} />
  </div>;
}
