"use client";

import { useMemo, useState } from "react";
import { BATTERIES, DEFAULT_DESIGN, PERIOD_LABEL, SUN_SHAPE, loadProfile, simulate, sizeSystem, type Appliance, type Chemistry, type Design, type Period } from "@/lib/equipment/solar";
import { TrainingPanel, downloadText } from "@/components/tools/training-panel";

const kwh = (wh: number) => `${(wh / 1000).toFixed(2)} kWh`;
const zmw = (n: number) => `K${Math.round(n).toLocaleString("en-ZM")}`;
let next = 100;

function Num({ label, value, onChange, step = 1, min = 0, max, suffix }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; suffix?: string }) {
  return <label className="field"><span>{label}{suffix ? ` (${suffix})` : ""}</span>
    <input className="input" type="number" step={step} min={min} max={max} value={value} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(Math.max(min, max === undefined ? v : Math.min(max, v))); }} /></label>;
}

function WeekChart({ hours, outage }: { hours: ReturnType<typeof simulate>["hours"]; outage: Set<number> }) {
  const w = 700, h = 160, n = hours.length;
  const x = (i: number) => (i / (n - 1)) * w;
  const soc = hours.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${(h - (p.socPct / 100) * (h - 10)).toFixed(1)}`).join("");
  return <svg viewBox={`0 0 ${w} ${h + 18}`} className="eq-svg" role="img" aria-label={`Battery charge over ${n / 24} days`}>
    {hours.map((p, i) => (outage.has(p.hour) ? <rect key={i} x={x(i)} y={0} width={w / n + 0.5} height={h} fill="#3b2a12" opacity={0.6} /> : null))}
    {hours.map((p, i) => (p.unmetWh > 0.5 ? <rect key={`u${i}`} x={x(i)} y={h - 6} width={w / n + 0.5} height={6} fill="#ff5c5c" /> : null))}
    <path d={soc} fill="none" stroke="#7dff9b" strokeWidth={2} />
    {Array.from({ length: n / 24 }, (_, d) => <text key={d} x={x(d * 24) + 4} y={h + 14} fill="#c4cfda" fontSize={11}>Day {d + 1}</text>)}
    <text x={w - 4} y={14} fill="#c4cfda" fontSize={11} textAnchor="end">battery charge %, shaded = grid off, red = no power</text>
  </svg>;
}

export function SolarDesigner() {
  const [d, setD] = useState<Design>(DEFAULT_DESIGN);
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const mark = (...ids: string[]) => setDone((s) => (ids.every((i) => s.has(i)) ? s : new Set([...s, ...ids])));
  const set = (patch: Partial<Design>, milestone?: string) => {
    const nextDesign = { ...d, ...patch };
    setD(nextDesign);
    if (milestone) mark(milestone);
    // Remember that the learner has seen the cold-morning controller error at least once.
    if (sizeSystem(nextDesign).issues.some((i) => i.level === "error" && /controller/.test(i.message))) mark("voc-fail");
  };

  const s = useMemo(() => sizeSystem(d), [d]);
  const sim = useMemo(() => simulate(d, s, 7), [d, s]);
  const outage = useMemo(() => new Set(d.outageHours), [d.outageHours]);
  const load = useMemo(() => loadProfile(d.appliances), [d.appliances]);
  const peakLoad = Math.max(1, ...load);
  const hasVocError = s.issues.some((i) => i.level === "error" && /controller/.test(i.message));

  const editApp = (id: string, patch: Partial<Appliance>) => set({ appliances: d.appliances.map((a) => (a.id === id ? { ...a, ...patch } : a)) }, "loads");
  const exportReport = () => downloadText("solar-design.csv", [
    "Item,Value", `Daily energy (kWh),${(s.dailyWh / 1000).toFixed(2)}`, `Array (Wp),${s.arrayWp}`, `Panels,${s.panels}`, `Battery (kWh),${s.batteryKwh.toFixed(2)}`, `Battery (Ah @ ${d.systemVoltage} V),${s.batteryAh.toFixed(0)}`,
    `Charge controller (A),${s.controllerA}`, `Inverter (W),${s.inverterW}`, `Battery fuse (A),${s.batteryFuseA}`, `DC cable (mm²),${s.cable.sizeMm2 ?? "none"}`, `Total cost (ZMW),${Math.round(s.totalCost)}`,
    `Payback (years),${s.paybackYears?.toFixed(1) ?? "n/a"}`, `Hours without power in worst-month week,${sim.darkHours}`,
    "", "Appliance,Watts,Qty,Hours/day,Period,Essential", ...d.appliances.map((a) => `"${a.name}",${a.watts},${a.qty},${a.hours},${a.period},${a.essential}`),
  ].join("\r\n"), "text/csv");

  const steps = [
    { id: "loads", title: "Survey the household's loads", task: "Edit the appliance list to match a real home: wattage from the label, how many, hours a day, and when they run. Mark what must keep running during load-shedding.", realLife: "Every installation starts with a load survey. Read the rating plate on each appliance; guesses here make every later number wrong.", done: done.has("loads") },
    { id: "outage", title: "Enter your area's load-shedding schedule", task: "Click the hours when your area has no grid power.", realLife: "Utilities publish load-shedding schedules by area. A backup system is sized for the longest outage, not the average day.", done: done.has("outage") },
    { id: "voltage", title: "Choose the system voltage", task: "Pick 12, 24 or 48 V so there is no system-voltage warning.", realLife: "Higher voltage means lower current, thinner cables and smaller fuses for the same power. Above ~3 kW, 48 V is normal.", done: !s.issues.some((i) => /usual choice/.test(i.message)) && done.has("loads") },
    { id: "voc", title: "Check the string voltage on a cold morning", task: "Try 3 panels in series and see the controller error, then fix it.", realLife: "Panel voltage rises in the cold. Exceeding the charge controller's maximum PV voltage is one of the commonest ways installers destroy equipment.", done: done.has("voc-fail") && !hasVocError },
    { id: "chem", title: "Compare battery chemistries", task: "Switch between lithium (LiFePO₄) and lead-acid and compare size, cost and lifetime.", realLife: "Lead-acid is cheaper today but only half of it is usable and it wears out years sooner; total cost per kWh delivered usually favours lithium.", done: done.has("chem") },
    { id: "survive", title: "Survive a worst-month week", task: "Adjust the design until the 7-day simulation shows zero hours without power.", realLife: "Design for the rainy season, not the sunny average, or the lights go out exactly when people need them.", done: sim.darkHours === 0 && done.has("loads") && done.has("outage") },
    { id: "cost", title: "Price it and work out the payback", task: "Enter real local prices and what the household pays now per kWh (generator fuel or tariff). Download the design.", realLife: "Customers decide on cost and payback. Always quote from current supplier prices, not old lists.", done: done.has("prices") && done.has("export") },
  ];

  return <div className="eq-layout">
    <div className="eq-main">
      <section className="card stack">
        <div className="calc-head"><h2>1 · Load survey</h2><span className="badge">{kwh(s.dailyWh)} / day</span></div>
        <div className="table-wrap">
          <table className="logic-table" style={{ minWidth: 640 }}>
            <thead><tr><th>Appliance</th><th>Watts</th><th>Qty</th><th>Hours/day</th><th>When</th><th>Essential</th><th>Surge ×</th><th /></tr></thead>
            <tbody>{d.appliances.map((a) => <tr key={a.id}>
              <td><input className="input" aria-label="Appliance name" value={a.name} onChange={(e) => editApp(a.id, { name: e.target.value })} /></td>
              <td><input className="input" type="number" min={0} aria-label={`${a.name} watts`} value={a.watts} onChange={(e) => editApp(a.id, { watts: Math.max(0, Number(e.target.value)) })} style={{ width: 80 }} /></td>
              <td><input className="input" type="number" min={0} aria-label={`${a.name} quantity`} value={a.qty} onChange={(e) => editApp(a.id, { qty: Math.max(0, Math.round(Number(e.target.value))) })} style={{ width: 60 }} /></td>
              <td><input className="input" type="number" min={0} max={24} step={0.5} aria-label={`${a.name} hours per day`} value={a.hours} onChange={(e) => editApp(a.id, { hours: Math.min(24, Math.max(0, Number(e.target.value))) })} style={{ width: 70 }} /></td>
              <td><select className="select" aria-label={`${a.name} usage period`} value={a.period} onChange={(e) => editApp(a.id, { period: e.target.value as Period })}>{(Object.keys(PERIOD_LABEL) as Period[]).map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}</select></td>
              <td><input type="checkbox" aria-label={`${a.name} essential during load-shedding`} checked={a.essential} onChange={(e) => editApp(a.id, { essential: e.target.checked })} /></td>
              <td><input className="input" type="number" min={1} max={8} aria-label={`${a.name} start-up surge multiple`} value={a.surge} onChange={(e) => editApp(a.id, { surge: Math.max(1, Number(e.target.value)) })} style={{ width: 56 }} /></td>
              <td><button type="button" className="btn" aria-label={`Remove ${a.name}`} onClick={() => set({ appliances: d.appliances.filter((x) => x.id !== a.id) }, "loads")}>✕</button></td>
            </tr>)}</tbody>
          </table>
        </div>
        <div className="inline">
          <button type="button" className="btn" onClick={() => set({ appliances: [...d.appliances, { id: `a${next++}`, name: "New appliance", watts: 100, qty: 1, hours: 2, period: "evening", essential: false, surge: 1 }] }, "loads")}>+ Add appliance</button>
          <button type="button" className="btn" onClick={() => set({ appliances: [...d.appliances, { id: `a${next++}`, name: "Borehole pump (0.75 kW)", watts: 750, qty: 1, hours: 2, period: "daytime", essential: false, surge: 3 }] }, "loads")}>+ Borehole pump</button>
          <button type="button" className="btn" onClick={() => setD(DEFAULT_DESIGN)}>Reset example</button>
        </div>
        <svg viewBox="0 0 480 90" className="eq-svg" style={{ background: "#fff" }} role="img" aria-label="Load by hour of day">
          {load.map((wh, h) => <rect key={h} x={h * 20 + 1} y={80 - (wh / peakLoad) * 70} width={18} height={(wh / peakLoad) * 70} fill={outage.has(h) ? "#d97706" : "#1f6fd1"} />)}
          {[0, 6, 12, 18].map((h) => <text key={h} x={h * 20 + 2} y={89} fontSize={9} fill="#52606d">{String(h).padStart(2, "0")}:00</text>)}
          <text x={478} y={10} fontSize={9} fill="#52606d" textAnchor="end">load by hour (orange = during load-shedding)</text>
        </svg>
      </section>

      <section className="card stack">
        <div className="calc-head"><h2>2 · Site and grid</h2></div>
        <div className="calc-grid">
          <label className="field"><span>System type</span><select className="select" value={d.mode} onChange={(e) => set({ mode: e.target.value as Design["mode"] })}><option value="backup">Backup for load-shedding (grid-tied)</option><option value="offgrid">Off-grid (no grid at all)</option></select></label>
          <Num label="Peak sun hours, worst month" value={d.pshWorst} step={0.1} max={8} onChange={(v) => set({ pshWorst: v })} />
          <Num label="Peak sun hours, average" value={d.pshAverage} step={0.1} max={8} onChange={(v) => set({ pshAverage: v })} />
          <Num label="Coldest morning" suffix="°C" value={d.coldestC} min={-20} max={30} onChange={(v) => set({ coldestC: v })} />
        </div>
        <p className="small muted">Typical Zambian values: about 5–6 peak sun hours a year on average, falling to around 4.5 in the cloudiest rainy-season months. For a real job, use the exact site from the Global Solar Atlas or a local irradiance dataset.</p>
        {d.mode === "backup" ? <>
          <div className="eq-ladder-edit" role="group" aria-label="Load-shedding hours">
            <span className="small">Grid off at:</span>
            {Array.from({ length: 24 }, (_, h) => <button key={h} type="button" className={outage.has(h) ? "chip active" : "chip"} aria-pressed={outage.has(h)} onClick={() => set({ outageHours: outage.has(h) ? d.outageHours.filter((x) => x !== h) : [...d.outageHours, h].sort((a, b) => a - b) }, "outage")}>{String(h).padStart(2, "0")}</button>)}
          </div>
          <p className="small muted">{d.outageHours.length} hours a day without grid power.</p>
          <label className="ms-check"><input type="checkbox" checked={d.gridCharging} onChange={(e) => set({ gridCharging: e.target.checked })} /> Charge the battery from the grid when it is on</label>
        </> : null}
      </section>

      <section className="card stack">
        <div className="calc-head"><h2>3 · Equipment</h2></div>
        <div className="calc-grid">
          <label className="field"><span>Battery</span><select className="select" value={d.chemistry} onChange={(e) => set({ chemistry: e.target.value as Chemistry }, e.target.value === "agm" ? "chem" : undefined)}>{(Object.keys(BATTERIES) as Chemistry[]).map((c) => <option key={c} value={c}>{BATTERIES[c].label}</option>)}</select></label>
          <label className="field"><span>System voltage</span><select className="select" value={d.systemVoltage} onChange={(e) => set({ systemVoltage: Number(e.target.value) as Design["systemVoltage"] })}><option value={12}>12 V</option><option value={24}>24 V</option><option value={48}>48 V</option></select></label>
          <Num label="Days of autonomy" value={d.autonomyDays} step={0.5} max={5} onChange={(v) => set({ autonomyDays: Math.max(0.5, v) })} />
          <Num label="Performance ratio" value={d.performanceRatio} step={0.01} max={1} onChange={(v) => set({ performanceRatio: Math.max(0.5, v) })} />
          <Num label="Panel rating" suffix="Wp" value={d.panelWatts} step={10} onChange={(v) => set({ panelWatts: Math.max(10, v) })} />
          <Num label="Panel Voc" suffix="V" value={d.panelVoc} step={0.1} onChange={(v) => set({ panelVoc: v })} />
          <Num label="Panel Vmp" suffix="V" value={d.panelVmp} step={0.1} onChange={(v) => set({ panelVmp: v })} />
          <Num label="Voc temperature coefficient" suffix="%/°C" value={d.panelTempCoeffVoc} step={0.01} min={-1} max={0} onChange={(v) => set({ panelTempCoeffVoc: v })} />
          <Num label="Panels in series" value={d.panelsInSeries} max={6} onChange={(v) => set({ panelsInSeries: Math.max(1, Math.round(v)) })} />
          <Num label="Controller max PV voltage" suffix="V" value={d.controllerMaxVoc} step={10} onChange={(v) => set({ controllerMaxVoc: v })} />
          <Num label="Inverter efficiency" value={d.inverterEfficiency} step={0.01} max={1} onChange={(v) => set({ inverterEfficiency: Math.max(0.5, v) })} />
          <Num label="Battery–inverter cable length" suffix="m" value={d.cableLengthM} step={0.5} onChange={(v) => set({ cableLengthM: Math.max(0.5, v) })} />
        </div>
        <p className="small muted">{s.battery.note} Lifetime: {s.battery.cycles}.</p>
      </section>

      <section className="eq-instrument" aria-label="Design results">
        <div className="calc-head"><h2>Design</h2><span className={sim.darkHours ? "eq-badge fault" : "eq-badge ok"}>{sim.darkHours ? `${sim.darkHours} h without power` : "Keeps the lights on"}</span></div>
        <div className="eq-display" aria-live="polite">
          <div><span>Solar array</span><strong>{s.panels} × {d.panelWatts} W</strong></div>
          <div><span>Array total</span><strong>{(s.arrayWp / 1000).toFixed(2)} kWp</strong></div>
          <div><span>Battery</span><strong>{s.batteryKwh.toFixed(1)} kWh</strong></div>
          <div><span>= at {d.systemVoltage} V</span><strong>{Math.ceil(s.batteryAh)} Ah</strong></div>
          <div><span>MPPT controller</span><strong>{s.controllerA} A</strong></div>
          <div><span>Inverter</span><strong>{s.inverterW} W</strong></div>
          <div><span>Surge needed</span><strong>{s.surgeW} W</strong></div>
          <div><span>Battery cable</span><strong>{s.cable.sizeMm2 ? `${s.cable.sizeMm2} mm²` : "none fits"}</strong></div>
          <div><span>Battery fuse</span><strong>{s.batteryFuseA} A</strong></div>
          <div><span>Cold-morning string Voc</span><strong className={s.coldVocString > d.controllerMaxVoc ? "eq-fault" : undefined}>{s.coldVocString.toFixed(0)} V</strong></div>
        </div>
        <h3 className="small">Worst-month week, hour by hour</h3>
        <WeekChart hours={sim.hours} outage={d.mode === "backup" ? outage : new Set()} />
        <p className="small">Lowest battery charge: {sim.minSoc.toFixed(0)} %. Energy not delivered: {kwh(sim.unmetWh)}. Sun shape peaks at noon ({(SUN_SHAPE[12] * 100).toFixed(0)} % of the day&apos;s energy in that hour).</p>
        <ul className="eq-issues">{s.issues.map((i) => <li key={i.message} className={i.level} style={{ color: "var(--ide-fg-2, #1f2933)" }}><strong>{i.level === "error" ? "Error" : i.level === "warning" ? "Warning" : "Note"}:</strong> {i.message}</li>)}</ul>
      </section>

      <section className="card stack">
        <div className="calc-head"><h2>4 · Cost and payback</h2><span className="badge">Example prices: replace with real quotes</span></div>
        <div className="calc-grid">
          <Num label="Price per panel" suffix="ZMW" value={d.prices.perPanel} step={50} onChange={(v) => set({ prices: { ...d.prices, perPanel: v } }, "prices")} />
          <Num label="Battery per kWh" suffix="ZMW" value={d.prices.perBatteryKwh} step={100} onChange={(v) => set({ prices: { ...d.prices, perBatteryKwh: v } }, "prices")} />
          <Num label="Controller per amp" suffix="ZMW" value={d.prices.controllerPerAmp} step={5} onChange={(v) => set({ prices: { ...d.prices, controllerPerAmp: v } }, "prices")} />
          <Num label="Inverter per kW" suffix="ZMW" value={d.prices.inverterPerKw} step={100} onChange={(v) => set({ prices: { ...d.prices, inverterPerKw: v } }, "prices")} />
          <Num label="Installation and cabling" suffix="ZMW" value={d.prices.installation} step={100} onChange={(v) => set({ prices: { ...d.prices, installation: v } }, "prices")} />
          <Num label="What 1 kWh costs you now" suffix="ZMW" value={d.costPerKwhNow} step={0.1} onChange={(v) => set({ costPerKwhNow: v }, "prices")} />
        </div>
        <p className="small muted">&ldquo;What 1 kWh costs you now&rdquo; is the cost of the energy this system replaces: generator fuel during load-shedding, or the grid tariff for an off-grid comparison. Check current ZESCO tariffs and fuel prices.</p>
        <div className="calc-grid">
          {Object.entries(s.cost).map(([k, v]) => <div key={k} className="calc-result"><span>{k[0].toUpperCase() + k.slice(1)}</span><strong>{zmw(v)}</strong></div>)}
          <div className="calc-result strong"><span>Total</span><strong>{zmw(s.totalCost)}</strong></div>
          <div className="calc-result"><span>Energy supplied per year</span><strong>{s.kwhPerYear.toFixed(0)} kWh</strong></div>
          <div className="calc-result strong"><span>Simple payback</span><strong>{s.paybackYears ? `${s.paybackYears.toFixed(1)} years` : "n/a"}</strong></div>
        </div>
        <div className="inline"><button type="button" className="btn btn-primary" onClick={() => { exportReport(); mark("export"); }}>Download design (CSV)</button></div>
      </section>
    </div>
    <TrainingPanel title="Design a solar home system" intro="Size a real system the way an installer does: load survey, sun, battery, controller, inverter, cables, protection, then prove it survives load-shedding in the worst month." steps={steps}
      safety={["Battery banks can deliver thousands of amps into a short: fuse at the battery, insulated tools, remove rings and watches.", "PV arrays produce dangerous DC voltage whenever there is light; covering panels or using the DC isolator is the only way to make them safe.", "Connecting to a building's wiring must be done by a qualified electrician, following the national wiring rules.", "Lithium batteries must have a BMS and be charged only with a profile set for their chemistry."]} />
  </div>;
}
