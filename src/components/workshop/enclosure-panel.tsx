"use client";

// Auto-enclosure: tick the placed boards, set wall, clearance and how the board is held, and press
// Make enclosure. The base is built round the boards where they stand, with standoffs under the holes
// and openings where the ports meet a wall; the lid is placed beside it.

import { useState } from "react";
import { COMPONENT_DATA, unverified } from "@/lib/workshop/component-data";
import { encloseBodies } from "@/lib/workshop/enclose-project";
import { ENCLOSURE_DEFAULTS, screwFor, type CableSlot, type HolderlessMount, type Mount, type PortSide } from "@/lib/workshop/enclosure";
import type { WorkshopProject } from "@/lib/workshop/project";

type Props = { project: WorkshopProject; onProject: (next: WorkshopProject, msg: string, warnings: string[]) => void };

export function EnclosurePanel({ project, onProject }: Props) {
  const boards = project.bodies.filter((b) => b.kind === "stock" && COMPONENT_DATA[b.stockId]);
  const [ticked, setTicked] = useState<string[] | null>(null);
  const ids = (ticked ?? boards.map((b) => b.id)).filter((id) => boards.some((b) => b.id === id));
  const [o, setO] = useState({ wall: ENCLOSURE_DEFAULTS.wall, clearance: ENCLOSURE_DEFAULTS.clearance, mount: ENCLOSURE_DEFAULTS.mount as Mount, jumpers: ENCLOSURE_DEFAULTS.jumpers });
  const [slot, setSlot] = useState<{ on: boolean } & CableSlot>({ on: false, side: "+x", at: 30, width: 12, height: 6 });
  const [holderless, setHolderless] = useState<HolderlessMount>("cradle");
  const [fan, setFan] = useState<0 | 30 | 40>(0);
  // Vents and the header slot start from the ticked boards' data (on for a Pi 4) until the user changes them.
  const [ventsSet, setVents] = useState<boolean | null>(null);
  const [headerSet, setHeader] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const num = (v: string, lo: number) => Math.max(lo, Number(v) || 0);
  const tickedData = ids.map((id) => boards.find((b) => b.id === id)).map((b) => (b?.kind === "stock" ? COMPONENT_DATA[b.stockId] : undefined)).filter((d) => d !== undefined);
  const vents = ventsSet ?? tickedData.some((d) => d.enclosureDefaults?.vents);
  const hasHeader = tickedData.some((d) => d.cableHeader), headerSlot = hasHeader && (headerSet ?? tickedData.some((d) => d.enclosureDefaults?.headerSlot));
  const hasHoles = tickedData.some((d) => d.holes.length), hasHoleless = tickedData.some((d) => !d.holes.length);
  const screws = [...new Set(tickedData.flatMap((d) => d.holes.map((h) => screwFor(h.d) ?? "pin")))].join(" / ");

  const make = () => {
    const r = encloseBodies(project, ids, { ...o, holderless, fan, vents, headerSlot, cableSlot: slot.on ? { side: slot.side, at: slot.at, width: slot.width, height: slot.height } : null });
    if ("error" in r) { setError(r.error); return; }
    setError("");
    const e = r.enclosure;
    const cut = e.ports.filter((p) => p.wall).map((p) => p.port);
    const nVents = e.lidOpenings.filter((x) => x.kind === "vent").length;
    const lidBits = [nVents ? `${nVents} vent slots` : "", e.lidOpenings.some((x) => x.kind === "fan") ? `a ${fan} mm fan mount` : "", e.lidOpenings.some((x) => x.kind === "header") ? "a GPIO cable slot" : ""].filter(Boolean);
    onProject(r.project, `Enclosure made: base and lid, ${e.standoffs.length} standoffs${cut.length ? `, openings for ${cut.join(", ")}` : ""}${lidBits.length ? `; lid with ${lidBits.join(", ")}` : ""}. The boards are held in the base.`, e.warnings);
  };

  return <details className="ws-fit" open={boards.length > 0} data-testid="enclosure-panel">
    <summary>Enclosure (auto)</summary>
    {boards.length === 0
      ? <p className="pcb-muted small">Place a board that has port data (today: <b>Arduino Uno R3</b>, <b>Raspberry Pi 4</b>, <b>ESP32-DevKitC V4</b>) to make an enclosure round it. More boards are being added from their official drawings.</p>
      : <>
        <ul style={{ listStyle: "none", padding: 0 }}>{boards.map((b) => {
          const d = b.kind === "stock" ? COMPONENT_DATA[b.stockId] : undefined;
          const u = d ? unverified(d) : [];
          return <li key={b.id}><label className="pcb-check"><input type="checkbox" checked={ids.includes(b.id)} onChange={() => setTicked(ids.includes(b.id) ? ids.filter((x) => x !== b.id) : [...ids, b.id])} /> {b.name}</label>
            {u.length ? <span className="pcb-warn small" title={`Not from the official drawing: ${u.join(", ")}. Measure before printing.`} data-testid="unverified-badge"> ⚠ not verified: {u.join(", ")}</span> : null}</li>;
        })}</ul>
        <div className="ws-row">
          <label className="pcb-field"><span title="Thickness of the walls and lid. 1.2 mm is the thinnest that prints reliably.">Wall (mm)</span><input type="number" step={0.1} min={1.2} value={o.wall} onChange={(e) => setO({ ...o, wall: num(e.target.value, 0.4) })} data-testid="enc-wall" /></label>
          <label className="pcb-field"><span title="Gap between the boards and the walls, so they fit after printing. Sides with a port get 0.5 mm so the plug reaches.">Clearance (mm)</span><input type="number" step={0.5} min={0} value={o.clearance} onChange={(e) => setO({ ...o, clearance: num(e.target.value, 0) })} data-testid="enc-clearance" /></label>
          {hasHoles ? <label className="pcb-field"><span title="The screw size is picked from each hole: Ø3 mm and up takes M3, Ø2.5–3 mm takes M2.5. M2.5 sizes are starting values: verify with a test print.">Boards with holes held by ({screws})</span><select value={o.mount} onChange={(e) => setO({ ...o, mount: e.target.value as Mount })} data-testid="enc-mount">
            <option value="screw">Screws (self-tap: M3 Ø2.8, M2.5 Ø2.2)</option><option value="insert">Heat-set inserts (M3 Ø4.0, M2.5 Ø3.5)</option><option value="pin">Snap pins (no screws)</option></select></label> : null}
          {hasHoleless ? <label className="pcb-field"><span title="For boards without mounting holes, like the ESP32-DevKitC.">Boards without holes held by</span><select value={holderless} onChange={(e) => setHolderless(e.target.value as HolderlessMount)} data-testid="enc-holderless">
            <option value="cradle">Cradle with edge clips</option><option value="socket">Female-header sockets</option></select></label> : null}
        </div>
        <div className="ws-row">
          <label className="pcb-check"><input type="checkbox" checked={vents} onChange={(e) => setVents(e.target.checked)} data-testid="enc-vents" /> Vent slots in the lid</label>
          <label className="pcb-field"><span>Fan in the lid</span><select value={fan} onChange={(e) => setFan(Number(e.target.value) as 0 | 30 | 40)} data-testid="enc-fan">
            <option value={0}>None</option><option value={30}>30 mm</option><option value={40}>40 mm</option></select></label>
          {hasHeader ? <label className="pcb-check" title="A slot in the lid over the header, for a ribbon cable."><input type="checkbox" checked={headerSlot} onChange={(e) => setHeader(e.target.checked)} data-testid="enc-header-slot" /> GPIO cable slot</label> : null}
        </div>
        <label className="pcb-check" title="Makes the box tall enough for jumper wires plugged into the headers (header height + 20 mm)."><input type="checkbox" checked={o.jumpers} onChange={(e) => setO({ ...o, jumpers: e.target.checked })} data-testid="enc-jumpers" /> Room for jumper wires on the headers</label>
        <label className="pcb-check"><input type="checkbox" checked={slot.on} onChange={(e) => setSlot({ ...slot, on: e.target.checked })} data-testid="enc-slot" /> Cable exit slot</label>
        {slot.on ? <div className="ws-row">
          <label className="pcb-field"><span>Wall</span><select value={slot.side} onChange={(e) => setSlot({ ...slot, side: e.target.value as PortSide })} data-testid="enc-slot-side">
            <option value="-x">Left (−X)</option><option value="+x">Right (+X)</option><option value="-y">Front (−Y)</option><option value="+y">Back (+Y)</option></select></label>
          <label className="pcb-field"><span title="Centre of the slot, measured along that wall from the box's corner.">Centre at (mm)</span><input type="number" value={slot.at} onChange={(e) => setSlot({ ...slot, at: num(e.target.value, 0) })} data-testid="enc-slot-at" /></label>
          <label className="pcb-field"><span>Width (mm)</span><input type="number" value={slot.width} onChange={(e) => setSlot({ ...slot, width: num(e.target.value, 1) })} /></label>
          <label className="pcb-field"><span title="From the floor up.">Height (mm)</span><input type="number" value={slot.height} onChange={(e) => setSlot({ ...slot, height: num(e.target.value, 1) })} /></label>
        </div> : null}
        <button type="button" className="btn btn-primary" disabled={!ids.length} onClick={make} data-testid="make-enclosure">Make enclosure</button>
        {error ? <p className="error small" role="alert">{error}</p> : null}
        <p className="pcb-muted small">Lid: locates on a lip with a 0.25 mm snug fit, no screws. Standoffs 5 mm, floor 2 mm. Port openings pass the plug body, not just the socket. Boards must lie flat, turned 0/90/180/270°.</p>
      </>}
  </details>;
}
