"use client";

// Choose the printer the Workshop slices for and prints on: the real filament machines of the Design
// Studio (manufacturer's build volume, speed and temperature limits) and the STEMBuild learning printers.
// Cards say whether the part being printed fits, so the choice is made with the part in mind.

import { useState } from "react";
import { PRINTERS, type PrinterProfile } from "@/lib/workshop/slicer";

const MOTION: Record<NonNullable<PrinterProfile["kinematics"]>, string> = {
  "bed-slinger": "Bed-slinger",
  corexy: "Core-XY",
  gantry: "Flying gantry",
};
const ENCLOSURE = { open: "Open frame", enclosed: "Enclosed", heated: "Heated chamber" } as const;

/** How a part of this size (mm) sits on the machine: flat, only on its side, or not at all. */
export function fitOn(p: PrinterProfile, size: [number, number, number] | null) {
  if (!size) return null;
  const lim = [p.bed[0], p.bed[1], p.height];
  if (size.every((v, i) => v <= lim[i])) return { kind: "ok" as const, text: "Your part fits" };
  const s = [...size].sort((a, b) => b - a), l = [...lim].sort((a, b) => b - a);
  if (s.every((v, i) => v <= l[i])) return { kind: "warn" as const, text: "Fits only turned" };
  return { kind: "fail" as const, text: "Too big" };
}

type Props = {
  printer: PrinterProfile;
  disabled?: boolean;
  /** Size of the part as it will lie on the bed, when known. */
  partSize?: [number, number, number] | null;
  onChoose: (id: string) => void;
};

export function MachineChooser({ printer, disabled, partSize = null, onChoose }: Props) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState<"real" | "learning">(printer.real ? "real" : "learning");
  const r = printer.real;
  const fit = fitOn(printer, partSize);
  const list = PRINTERS.filter((p) => (group === "real" ? !!p.real : !p.real));
  return <section className="ws-machine-chooser" aria-label="Printer" data-testid="machine-chooser" data-value={printer.id}>
    <div className="ws-machine-now">
      <div>
        <span className="ws-machine-brand">{r ? r.brand : "STEMBuild learning printer"}</span>
        <strong data-testid="machine-name">{r ? r.model : printer.name.replace(/ \(generic\)$/, "")}</strong>
        <span className="ws-machine-facts">{printer.bed[0]} × {printer.bed[1]} × {printer.height} mm · {MOTION[printer.kinematics ?? "bed-slinger"]}{r ? ` · ${ENCLOSURE[r.enclosure]}` : ""}</span>
      </div>
      <button type="button" onClick={() => setOpen(!open)} disabled={disabled} aria-expanded={open} aria-controls="ws-machine-grid" data-testid="choose-machine">{open ? "Close" : "Choose machine"}</button>
    </div>
    {fit ? <span className={`ws-fit is-${fit.kind}`}>{fit.text}</span> : null}
    {r ? <p className="pcb-muted">{r.description} <b>Good for:</b> {r.goodFor}. <b>Limits:</b> {r.limits}</p> : null}
    {open ? <div id="ws-machine-grid" className="ws-machine-pick">
      <div className="ws-seg" role="tablist" aria-label="Kind of printer">
        <button type="button" role="tab" aria-selected={group === "real"} className={group === "real" ? "active" : ""} onClick={() => setGroup("real")}>Real printers</button>
        <button type="button" role="tab" aria-selected={group === "learning"} className={group === "learning" ? "active" : ""} onClick={() => setGroup("learning")}>Learning printers</button>
      </div>
      {group === "learning" ? <p className="pcb-muted">Generic machines with every motor, belt and screw drawn, to learn how a printer works.</p> : null}
      <div className="ws-machine-grid">{list.map((p) => {
        const f = fitOn(p, partSize);
        const active = p.id === printer.id;
        return <button key={p.id} type="button" className={`ws-machine${active ? " is-active" : ""}`} aria-pressed={active} disabled={disabled}
          onClick={() => { setOpen(false); if (!active) onChoose(p.id); }} data-testid={`machine-${p.id}`}>
          <span className="ws-machine-brand">{p.real?.brand ?? "Learning printer"}</span>
          <strong>{p.real?.model ?? p.name.replace(/ \(generic\)$/, "")}</strong>
          <span className="ws-machine-size">{p.bed[0]} × {p.bed[1]} × {p.height} mm</span>
          <span className="ws-machine-facts">{MOTION[p.kinematics ?? "bed-slinger"]}{p.real ? ` · ${ENCLOSURE[p.real.enclosure]}` : ""} · up to {p.maxSpeed} mm/s</span>
          {p.real ? <span className="ws-machine-facts">Nozzle {p.real.maxNozzleC ?? "?"} °C · bed {p.real.maxBedC ?? "?"} °C{p.real.colours > 1 ? ` · ${p.real.colours} colours` : ""}</span> : null}
          {f ? <span className={`ws-fit is-${f.kind}`}>{f.text}</span> : null}
        </button>;
      })}</div>
      <p className="pcb-muted">Build volumes, speeds and temperatures are the makers&apos; published figures (see the Design Studio for sources). Resin and powder printers are in the Design Studio: they do not use G-code filament printing.</p>
    </div> : null}
  </section>;
}
