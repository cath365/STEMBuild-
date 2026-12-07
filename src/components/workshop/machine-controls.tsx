"use client";

// Controls on the printer itself, drawn over the 3D machine like its touchscreen: power, Print…
// (choose what to print: this project's parts, saved parts, ready-made designs, or design your own),
// Start, Pause / Resume, Stop, speed and progress.

import { useState, useSyncExternalStore } from "react";
import type { PartDef } from "@/lib/workshop/cad";
import { PART_TEMPLATES } from "@/lib/workshop/catalog";
import { wid } from "@/lib/workshop/project";
import { filamentName } from "@/lib/workshop/filament";
import { loadMyParts } from "./my-parts";
import type { PrinterRig } from "./printer-rig";

export const SPEEDS = [1, 10, 60, 300, 1000, 3000, 10000];
export const STATE_TEXT: Record<string, string> = { off: "Off", idle: "Ready", jogging: "Moving", heating: "Heating", homing: "Homing", printing: "Printing", pausing: "Pausing…", paused: "Paused", runout: "Filament runout", done: "Finished", cancelled: "Stopped", estop: "EMERGENCY STOP" };

export function MachineControls({ rig, parts, onChoose, onDesign }: { rig: PrinterRig; parts: PartDef[]; onChoose: (def: PartDef) => void; onDesign: () => void }) {
  const m = useSyncExternalStore(rig.subscribe, rig.getSnapshot, rig.getSnapshot);
  const busy = m.preparing, error = m.prepError, loaded = m.loaded && !!m.job, partName = m.job?.partName ?? m.preparing;
  const [open, setOpen] = useState(false);
  const [saved] = useState(() => (typeof window === "undefined" ? [] : loadMyParts()));
  const running = ["heating", "homing", "printing", "pausing"].includes(m.state);
  const pick = (def: PartDef) => { setOpen(false); onChoose(def); };
  const otherSaved = saved.filter((x) => !parts.some((d) => d.id === x.def.id));

  let main: React.ReactNode;
  if (m.state === "off") main = <button type="button" className="ws-mc-go" onClick={() => rig.run("Power", (mm) => mm.powerOn())} data-testid="machine-on">⏻ Turn on</button>;
  else if (m.state === "estop") main = <button type="button" className="ws-mc-go" onClick={() => rig.run("Reset", (mm) => mm.reset())} data-testid="machine-reset">Reset</button>;
  else if (busy) main = <span className="ws-mc-msg" data-testid="machine-busy">Preparing {partName}…</span>;
  else if (running) main = <><button type="button" className="ws-mc-go" onClick={() => rig.run("Pause", (mm) => mm.pause())} data-testid="machine-pause">⏸ Pause</button><button type="button" onClick={() => rig.run("Stop", (mm) => mm.cancel())} data-testid="machine-stop">■ Stop</button></>;
  else if (m.state === "paused" || m.state === "runout") main = <><button type="button" className="ws-mc-go" onClick={() => rig.run("Resume", (mm) => mm.resume())} data-testid="machine-resume">▶ Resume</button><button type="button" onClick={() => rig.run("Stop", (mm) => mm.cancel())} data-testid="machine-stop">■ Stop</button></>;
  else if (loaded && m.state !== "done") main = <><button type="button" className="ws-mc-go" onClick={() => rig.start()} data-testid="machine-start">▶ Start</button><button type="button" onClick={() => setOpen(true)} data-testid="machine-print">Change…</button></>;
  else main = <button type="button" className="ws-mc-go" onClick={() => setOpen(true)} data-testid="machine-print">Print…</button>;

  return <>
    <div className="ws-machine-controls" data-testid="machine-controls" role="group" aria-label="Printer controls">
      <div className="ws-mc-head">
        <button type="button" className={`ws-mc-power${m.state === "off" ? "" : " on"}`} onClick={() => rig.run("Power", (mm) => (mm.state === "off" ? mm.powerOn() : mm.powerOff()))} aria-pressed={m.state !== "off"} data-testid="machine-power" title={m.state === "off" ? "Turn on" : "Turn off"}>⏻</button>
        <b>{STATE_TEXT[m.state]}</b>
        {m.state !== "off" ? <small>{m.temps.nozzle.toFixed(0)}/{m.targets.nozzle.toFixed(0)} °C · bed {m.temps.bed.toFixed(0)}/{m.targets.bed.toFixed(0)} °C</small> : null}
      </div>
      {m.loaded && m.state !== "off" && partName ? <div className="ws-mc-job"><span>{partName}</span>{running || m.state === "paused" || m.state === "done" ? <span>{(m.progress * 100).toFixed(0)} %</span> : null}</div> : null}
      {m.loaded && m.state !== "off" ? <div className="ws-mc-bar"><i style={{ width: `${Math.min(100, m.progress * 100)}%` }} /></div> : null}
      <div className="ws-mc-actions">{main}
        {m.loaded && m.state !== "off" ? <select value={m.speed} onChange={(e) => rig.setSpeed(Number(e.target.value))} aria-label="Speed" data-testid="machine-speed">{SPEEDS.map((v) => <option key={v} value={v}>{v === 1 ? "1× real" : `${v}×`}</option>)}</select> : null}
      </div>
      {m.awaitingColour ? <p className="ws-mc-colour" data-testid="machine-colour-change"><i style={{ background: m.awaitingColour }} />Colour change: load the {filamentName(m.awaitingColour)} filament, then Resume.</p>
        : m.loaded && m.state !== "off" && m.colours.length > 0 ? <p className="ws-mc-spools" data-testid="machine-spools">{m.colours.map((c) => <i key={c} title={filamentName(c)} className={c === m.colour ? "on" : ""} style={{ background: c }} />)}<span>{m.colours.length > 1 ? `${m.colours.length} colours` : filamentName(m.colour)}</span></p> : null}
      {error ? <p className="ws-mc-error">{error}</p> : null}
    </div>
    {open ? <div className="ws-chooser" role="dialog" aria-label="What do you want to print?" data-testid="print-chooser">
      <div className="ws-chooser-box">
        <div className="ws-chooser-head"><b>What do you want to print?</b><button type="button" className="kit-clear" onClick={() => setOpen(false)} aria-label="Close">✕</button></div>
        {parts.length ? <section><h4>In this project</h4><div className="ws-choices">{parts.map((d) => <button type="button" key={d.id} onClick={() => pick(d)} data-testid={`choose-project-${d.name}`}><b>{d.name}</b><small>rev {d.revision}</small></button>)}</div></section> : null}
        {otherSaved.length ? <section><h4>My Engineering Parts</h4><div className="ws-choices">{otherSaved.map((x) => <button type="button" key={x.def.id} onClick={() => pick(structuredClone(x.def))}><b>{x.def.name}</b><small>rev {x.def.revision}{x.printed ? " · printed before" : ""}</small></button>)}</div></section> : null}
        <section><h4>Ready-made designs (you can edit them later)</h4><div className="ws-choices">{PART_TEMPLATES.map((t) => <button type="button" key={t.id} onClick={() => pick({ ...t.make(), id: wid("p") })} title={t.summary} data-testid={`choose-template-${t.id}`}><b>{t.title}</b><small>{t.summary.split(".")[0]}</small></button>)}</div></section>
        <section><div className="ws-choices"><button type="button" onClick={() => { setOpen(false); onDesign(); }} data-testid="choose-design"><b>Design my own…</b><small>Shapes, 3D text, a file, a photo, or describe it to the AI</small></button></div></section>
      </div>
    </div> : null}
  </>;
}
