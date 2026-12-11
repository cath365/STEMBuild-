"use client";

// Side-panel pieces for Maker Studio: part library, inspectors and the connection check.

import { useMemo } from "react";
import { buildNets, connectionsOf, type PlacedPart, type StudioDoc, type StudioWire, type WireRoute } from "@/lib/studio/circuit";
import { BATTERY_VOLTS, LED_COLOURS, NEOPIXEL_COUNTS, ldrOhms, PART_BY_TYPE, PART_CATEGORIES, PART_DEFINITIONS, RESISTOR_VALUES, type PartType } from "@/lib/studio/parts";
import { endpointLabel, traceNet, type Issue } from "@/lib/studio/validate";
import { formatSI } from "@/lib/electronics";
import { PartArt } from "@/components/studio/part-art";
import type { Warning } from "@/lib/studio/circuit";
import { reading, SOLVED, unsolvedNote, type BreadboardSolve, type MeterReading } from "@/lib/studio/solve";

export const WIRE_COLOURS: Record<string, string> = { red: "#d32f2f", black: "#1f2933", blue: "#1f6fd1", green: "#2e8b57", yellow: "#d4a800", orange: "#ef7d1a", purple: "#7e3fb8", white: "#c9d1db" };
export const wireHex = (colour: string) => (colour.startsWith("#") ? colour : WIRE_COLOURS[colour] ?? WIRE_COLOURS.blue);
export const PART_DRAG_TYPE = "application/x-stembuild-part";

function PartThumb({ type }: { type: PartType }) {
  const d = PART_BY_TYPE[type];
  return <svg viewBox={`-4 -12 ${d.width + 8} ${d.height + 16}`} aria-hidden="true"><PartArt part={{ id: "palette", type, x: 0, y: 0, props: { ...(d.defaults ?? {}) } }} /></svg>;
}

export function PartLibrary({ query, onQuery, recent, onAdd, featured, featuredTitle }: { query: string; onQuery: (q: string) => void; recent: PartType[]; onAdd: (type: PartType) => void; featured?: PartType[]; featuredTitle?: string }) {
  const q = query.trim().toLowerCase();
  const matches = PART_DEFINITIONS.filter((d) => !q || [d.name, d.category, d.summary, d.keywords ?? "", d.pins.map((p) => p.label).join(" ")].join(" ").toLowerCase().includes(q));
  const item = (type: PartType) => {
    const d = PART_BY_TYPE[type];
    return <li key={type}>
      <button type="button" className="ms-lib-item" title={`${d.summary} Click to add, or drag onto the workbench.`} draggable
        onDragStart={(e) => { e.dataTransfer.setData(PART_DRAG_TYPE, type); e.dataTransfer.effectAllowed = "copy"; }}
        onClick={() => onAdd(type)} aria-label={`Add ${d.name}`}>
        <PartThumb type={type} /><span>{d.name}</span>
      </button>
    </li>;
  };
  return <div className="ms-lib">
    <label className="ms-search"><span className="sr-only">Search components</span>
      <input type="search" className="input" placeholder="Search parts, pins…" value={query} onChange={(e) => onQuery(e.target.value)} />
    </label>
    {!q && featured?.length ? <section className="ms-lib-featured"><h3>{featuredTitle ?? "Parts for this project"}</h3><ul>{featured.map(item)}</ul></section> : null}
    {!q && recent.length ? <section><h3>Recently used</h3><ul>{recent.map(item)}</ul></section> : null}
    {q ? <section><h3>{matches.length} result{matches.length === 1 ? "" : "s"}</h3><ul>{matches.map((d) => item(d.type))}</ul></section>
      : PART_CATEGORIES.map((category) => <section key={category}><h3>{category}</h3><ul>{PART_DEFINITIONS.filter((d) => d.category === category).map((d) => item(d.type))}</ul></section>)}
    {q && !matches.length ? <p className="small muted" style={{ padding: "0 12px" }}>No parts match “{query}”.</p> : null}
  </div>;
}

export function PartInspector({ part, doc, solved, running, warnings = [], onProp, onRotate, onDuplicate, onDelete }: { part: PlacedPart; doc: StudioDoc; solved?: BreadboardSolve; running?: boolean; warnings?: Warning[]; onProp: (key: string, value: string | number | boolean) => void; onRotate: () => void; onDuplicate: () => void; onDelete: () => void }) {
  const def = PART_BY_TYPE[part.type];
  const nets = useMemo(() => buildNets(doc), [doc]);
  const connections = useMemo(() => connectionsOf(doc, nets, part.id), [doc, nets, part.id]);
  const isBoard = part.type === "breadboard";
  return <div className="ms-inspector">
    <h3>{endpointLabel(doc, `${part.id}:`).trim()}</h3>
    <p className="small">{def.summary}</p>
    <p className="small muted"><strong>Wiring:</strong> {def.wiring}</p>
    {def.supply ? <p className="small muted"><strong>Supply:</strong> {def.supply.min}–{def.supply.max} V (datasheet)</p> : null}
    <div className="inline">
      <button type="button" className="btn" onClick={onRotate}>Rotate 90° (R)</button>
      <button type="button" className="btn" onClick={onDuplicate}>Duplicate</button>
      <button type="button" className="btn" onClick={onDelete}>Delete</button>
    </div>
    <p className="small muted">Position {Math.round(part.x)}, {Math.round(part.y)} · rotation {part.rot ?? 0}°</p>
    {part.type === "led" ? <label className="field"><span>Colour</span><select className="select" value={String(part.props.colour ?? "red")} onChange={(e) => onProp("colour", e.target.value)}>{Object.keys(LED_COLOURS).map((c) => <option key={c}>{c}</option>)}</select></label> : null}
    {part.type === "resistor" ? <label className="field"><span>Resistance</span><select className="select" value={Number(part.props.ohms ?? 220)} onChange={(e) => onProp("ohms", Number(e.target.value))}>{RESISTOR_VALUES.map((v) => <option key={v} value={v}>{formatSI(v, "Ω")}</option>)}</select></label> : null}
    {part.type === "dht22" ? <label className="field"><span>Sensor model</span><select className="select" value={String(part.props.model ?? "DHT22")} onChange={(e) => onProp("model", e.target.value)}><option value="DHT22">DHT22 (−40–80 °C, 0.1 ° steps)</option><option value="DHT11">DHT11 (0–50 °C, whole degrees)</option></select></label> : null}
    {part.type === "battery" ? <label className="field"><span>Voltage</span><select className="select" value={Number(part.props.volts ?? 6)} onChange={(e) => onProp("volts", Number(e.target.value))}>{BATTERY_VOLTS.map((v) => <option key={v} value={v}>{v} V ({v === 9 ? "PP3" : `${v / 1.5}×AA`})</option>)}</select></label> : null}
    {part.type === "neopixel" ? <label className="field"><span>LEDs on the ring</span><select className="select" value={Number(part.props.count ?? 12)} onChange={(e) => onProp("count", Number(e.target.value))}>{NEOPIXEL_COUNTS.map((v) => <option key={v} value={v}>{v}</option>)}</select></label> : null}
    {part.type === "ldr" ? <p className="small muted">Now about {formatSI(ldrOhms(Number(part.props.light ?? 0.6)), "Ω")} at this light level.</p> : null}
    {isBoard ? <label className="ms-check"><input type="checkbox" checked={Boolean(part.props.splitRails)} onChange={(e) => onProp("splitRails", e.target.checked)} /> Split power rails (break in the middle, as on many full-size boards)</label> : null}
    {warnings.length ? <ul className="ms-issues" data-testid="ms-part-warnings">{warnings.map((w) => <li key={w.message} className={`studio-warning ${w.level}`}>{w.message}</li>)}</ul> : null}
    {solved ? <SolvedReadout part={part} solved={solved} running={Boolean(running)} /> : null}
    {!isBoard ? <table className="studio-pins-table">
      <thead><tr><th>Pin</th><th>Role</th><th>Connected to</th></tr></thead>
      <tbody>{def.pins.map((pin) => {
        const traced = traceNet(doc, `${part.id}:${pin.id}`).filter((e) => e !== `${part.id}:${pin.id}`);
        return <tr key={pin.id}><td><code>{pin.label || pin.id}</code></td><td className="small">{pin.role}</td>
          <td className="small">{connections[pin.id] || (traced.length ? traced.map((e) => endpointLabel(doc, e)).join(", ") : <span className="muted">not connected</span>)}</td></tr>;
      })}</tbody>
    </table> : <p className="small muted">Select a hole by hovering it to see what that strip connects to. Strips: each column’s a–e and f–j; rails run along the edges{part.props.splitRails ? " (split in the middle)" : ""}.</p>}
  </div>;
}

/** What the DC circuit solve measured for this part, or why it has no numbers. */
function SolvedReadout({ part, solved, running }: { part: PlacedPart; solved: BreadboardSolve; running: boolean }) {
  const r = solved.parts[part.id];
  if (!SOLVED.has(part.type)) {
    return solved.unsolved.includes(part.id) ? <p className="small muted" data-testid="ms-solve-unsolved">{unsolvedNote(part.type)}</p> : null;
  }
  return <section className="ms-solve" data-testid="ms-solve">
    <h4>Simulated (DC solve)</h4>
    {!solved.converged ? <p className="small warn">The circuit solve did not settle; these numbers may be wrong.</p> : null}
    {r ? <table className="studio-pins-table"><tbody>
      <tr><th>{part.type === "potentiometer" ? "Wiper to GND" : "Voltage across"}</th><td data-testid="ms-solve-v">{reading(r.volts, "V")}</td></tr>
      <tr><th>Current</th><td data-testid="ms-solve-i">{reading(r.amps, "A")}</td></tr>
      <tr><th>Power</th><td data-testid="ms-solve-p">{reading(r.watts, "W")}</td></tr>
      {r.channels ? Object.entries(r.channels).map(([c, a]) => <tr key={c}><th>{c}</th><td>{reading(a, "A")}</td></tr>) : null}
    </tbody></table> : <p className="small muted">Not connected into a circuit yet.</p>}
    <p className="small muted">{running ? "From the running sketch: pins it sets HIGH are 5 V sources (PWM pins shown at their HIGH level)." : "Board not running: its pins are inputs, so only the 5V/3V3 pins and batteries drive current. Press Run to include the sketch's outputs."} Calculated by solving the circuit (Kirchhoff&apos;s laws); LEDs use typical datasheet forward voltages.</p>
  </section>;
}

/** The multimeter's display: probe positions, which probe the next click places, and the reading from the circuit solve. */
export function MeterPanel({ doc, probes, placing, onPlacing, onSwap, reading: r, running }: { doc: StudioDoc; probes: { red: string | null; black: string | null }; placing: "red" | "black"; onPlacing: (p: "red" | "black") => void; onSwap: () => void; reading: MeterReading; running: boolean }) {
  const where = (e: string | null) => (e ? endpointLabel(doc, e) : "not placed");
  const name = (id: string) => endpointLabel(doc, `${id}:`).trim();
  return <section className="ms-meter" aria-label="Multimeter" data-testid="ms-meter">
    <div className="inline">
      <fieldset className="ms-fieldset"><legend className="small">Next click places</legend>
        {(["red", "black"] as const).map((c) => <label key={c} className="ms-check"><input type="radio" name="ms-meter-probe" checked={placing === c} onChange={() => onPlacing(c)} /> {c === "red" ? "Red probe (+)" : "Black probe (−)"}</label>)}
      </fieldset>
      <button type="button" className="btn" onClick={onSwap}>Swap probes</button>
    </div>
    <p className="small"><span className="ms-probe-key red">+</span> <span data-testid="ms-meter-red">{where(probes.red)}</span> · <span className="ms-probe-key black">−</span> <span data-testid="ms-meter-black">{where(probes.black)}</span></p>
    <div className="ms-meter-display" data-testid="ms-meter-volts">{r.volts === undefined ? "— V" : reading(r.volts, "V")}</div>
    {r.parts.map((p) => <p key={p.id} className="small" data-testid="ms-meter-part">
      <strong>{name(p.id)}</strong> is between the probes: <span data-testid="ms-meter-amps">{reading(Math.abs(p.amps), "A")}</span>{Math.abs(p.amps) > 1e-9 ? ` flowing from the ${p.amps > 0 ? "red" : "black"} probe side to the ${p.amps > 0 ? "black" : "red"}` : ""}, {reading(p.watts, "W")}.
    </p>)}
    {r.note ? <p className="small muted" data-testid="ms-meter-note">{r.note}</p> : null}
    <p className="small muted">DC volts from the circuit solve{running ? " of the running sketch (PWM pins at their HIGH level)" : "; the board is not running, so its pins are inputs"}. The current shown is the part&apos;s own current; a real meter must be put in series to measure it.</p>
  </section>;
}

export function WireInspector({ wire, doc, onChange, onDelete }: { wire: StudioWire; doc: StudioDoc; onChange: (patch: Partial<StudioWire>) => void; onDelete: () => void }) {
  const net = traceNet(doc, wire.a).filter((e) => e !== wire.a && e !== wire.b);
  return <div className="ms-inspector">
    <h3>Wire</h3>
    <p className="small"><strong>{endpointLabel(doc, wire.a)}</strong> → <strong>{endpointLabel(doc, wire.b)}</strong></p>
    {net.length ? <p className="small muted">Same net also reaches: {net.map((e) => endpointLabel(doc, e)).join(", ")}</p> : null}
    <fieldset className="ms-fieldset"><legend className="small">Colour</legend>
      <div className="studio-wirebar">
        {Object.entries(WIRE_COLOURS).map(([name, hex]) => <button key={name} type="button" className={wire.colour === name ? "active" : ""} style={{ background: hex }} aria-label={`${name} wire`} aria-pressed={wire.colour === name} onClick={() => onChange({ colour: name })} />)}
        <label className="ms-colour"><span className="sr-only">Custom colour</span><input type="color" value={wireHex(wire.colour)} onChange={(e) => onChange({ colour: e.target.value })} /></label>
      </div>
    </fieldset>
    <label className="field"><span>Routing</span>
      <select className="select" value={wire.route ?? "curve"} onChange={(e) => onChange({ route: e.target.value as WireRoute })}>
        <option value="curve">Curved (flexible jumper)</option><option value="orthogonal">Right angles (tidy schematic)</option><option value="straight">Straight lines</option>
      </select></label>
    <div className="inline">
      <button type="button" className="btn" onClick={() => onChange({ route: "orthogonal", points: [] })}>Tidy route</button>
      <button type="button" className="btn" disabled={!wire.points?.length} onClick={() => onChange({ points: [] })}>Clear bend points ({wire.points?.length ?? 0})</button>
      <button type="button" className="btn" onClick={onDelete}>Delete wire</button>
    </div>
    <p className="small muted">Drag the white handles to bend the wire. Double-click the wire to add a bend; double-click a handle to remove it. Drag an end handle onto another pin to reconnect it.</p>
  </div>;
}

export function ConnectionCheck({ issues, bench, running, onFocus }: { issues: Issue[]; bench: Warning[]; running: boolean; onFocus: (partId: string) => void }) {
  const list = (items: { level: string; message: string; partId?: string }[]) => <ul className="ms-issues">{items.map((w) => <li key={w.message} className={`studio-warning ${w.level}`}>
    {w.partId ? <button type="button" className="kit-clear" onClick={() => onFocus(w.partId!)}>{w.message}</button> : w.message}
  </li>)}</ul>;
  return <div className="ms-inspector">
    <h3>Connection check</h3>
    <p className="small muted">A static check of nets, power and ground. It is not a simulation.</p>
    {issues.length ? list(issues) : <p className="small">No connection problems found.</p>}
    <h3>Bench check {running ? "(live)" : ""}</h3>
    <p className="small muted">What the circuit does with the board{running ? " while your code runs" : " at rest"}, from the simulator.</p>
    {bench.length ? list(bench) : <p className="small">No behaviour problems found.</p>}
  </div>;
}
