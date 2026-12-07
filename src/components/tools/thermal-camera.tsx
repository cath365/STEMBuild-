"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CELL_MM, DEFAULT_CAMERA, FAULTS, GRID_H, GRID_W, WARMUP_TAU_S, boardParts, cameraImage, imageStats, isFaultLocation, paletteColour, partAt, steadyState, warmedUp, withTape, type CameraSettings, type FaultId } from "@/lib/equipment/thermal";
import { gaussian, mulberry32 } from "@/lib/equipment/random";
import { TrainingPanel } from "@/components/tools/training-panel";

const PX = 10;
const ROOM_C = 25;

type Diagnosis = { fault: FaultId; correct: boolean; answer: string } | null;

export function ThermalCamera() {
  const [fault, setFault] = useState<FaultId>("none");
  const [loadA, setLoadA] = useState(0.5);
  const [powered, setPowered] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [speed, setSpeed] = useState(10);
  const [cam, setCam] = useState<CameraSettings>(DEFAULT_CAMERA);
  const [taped, setTaped] = useState<ReadonlySet<string>>(new Set());
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const [outline, setOutline] = useState(true);
  const [diagnosis, setDiagnosis] = useState<Diagnosis>(null);
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const canvas = useRef<HTMLCanvasElement>(null);
  const mark = (...ids: string[]) => setDone((d) => (ids.every((i) => d.has(i)) ? d : new Set([...d, ...ids])));

  const parts = useMemo(() => withTape(boardParts(fault), taped), [fault, taped]);
  const steady = useMemo(() => steadyState(boardParts(fault), loadA, ROOM_C), [fault, loadA]);
  const trueTemps = useMemo(() => (powered ? warmedUp(steady, ROOM_C, seconds) : new Float64Array(steady.length).fill(ROOM_C)), [powered, steady, seconds]);
  const image = useMemo(() => {
    const rng = mulberry32(Math.floor(seconds * 4) + 1);
    return cameraImage(trueTemps, parts, ROOM_C, cam, () => gaussian(rng) * 0.08);
  }, [trueTemps, parts, cam, seconds]);
  const stats = imageStats(image);
  const lo = cam.autoRange ? stats.min : cam.rangeMinC, hi = cam.autoRange ? Math.max(stats.max, stats.min + 2) : cam.rangeMaxC;

  useEffect(() => {
    if (!powered) return;
    const id = setInterval(() => setSeconds((s) => s + 0.5 * speed), 500);
    return () => clearInterval(id);
  }, [powered, speed]);

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    for (let y = 0; y < GRID_H; y++) for (let x = 0; x < GRID_W; x++) {
      const [r, g, b] = paletteColour(cam.palette, (image[y * GRID_W + x] - lo) / Math.max(0.01, hi - lo));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x * PX, y * PX, PX, PX);
    }
    if (outline) {
      ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.lineWidth = 1;
      for (const p of parts) if (p.w) ctx.strokeRect(p.x * PX + 0.5, p.y * PX + 0.5, p.w * PX - 1, p.h * PX - 1);
    }
    const marker = (x: number, y: number, colour: string, label: string) => {
      const cx = x * PX + PX / 2, cy = y * PX + PX / 2;
      ctx.strokeStyle = colour; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx - 9, cy); ctx.lineTo(cx + 9, cy); ctx.moveTo(cx, cy - 9); ctx.lineTo(cx, cy + 9); ctx.stroke();
      ctx.fillStyle = colour; ctx.font = "bold 12px sans-serif"; ctx.fillText(label, Math.min(cx + 10, GRID_W * PX - 70), Math.max(cy - 6, 12));
    };
    marker(stats.maxAt.x, stats.maxAt.y, "#ff3b30", `MAX ${stats.max.toFixed(1)}`);
    if (spot) marker(spot.x, spot.y, "#ffffff", `${image[spot.y * GRID_W + spot.x].toFixed(1)} °C`);
  }, [image, cam.palette, lo, hi, outline, parts, spot, stats.maxAt.x, stats.maxAt.y, stats.max]);

  function pick(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(GRID_W - 1, Math.max(0, Math.floor(((e.clientX - rect.left) / rect.width) * GRID_W)));
    const y = Math.min(GRID_H - 1, Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * GRID_H)));
    setSpot({ x, y });
    const id = partAt(parts, x, y).id;
    if (powered && seconds >= 3 * WARMUP_TAU_S) {
      if (id === "u2") mark("spot");
      if (id === "u1" && (taped.has("u1") || cam.emissivity <= 0.15)) mark("shiny");
      if (id === "r5" && cam.binning > 1) mark("resolution");
    }
  }
  const spotPart = spot ? partAt(parts, spot.x, spot.y) : null;
  const spotTrue = spot ? trueTemps[spot.y * GRID_W + spot.x] : null;
  const fault0 = FAULTS.find((f) => f.id === fault)!;

  const diagnose = () => {
    if (!spot || fault === "none") return;
    const correct = isFaultLocation(fault, parts, spot.x, spot.y);
    setDiagnosis({ fault, correct, answer: fault0.answer });
    if (correct) mark(`fault-${fault}`);
  };
  const warm = powered && seconds >= 3 * WARMUP_TAU_S;

  const steps = [
    { id: "warm", title: "Power up and wait for equilibrium", task: `Switch the board on and speed up time until it has run at least ${(3 * WARMUP_TAU_S / 60).toFixed(1)} minutes (three time constants).`, realLife: "Thermal readings taken too soon are meaningless: let the device reach a steady temperature first.", done: done.has("warm") || warm },
    { id: "spot", title: "Use the spot meter", task: "Click the microcontroller (U2) to place the spot meter and read its temperature.", realLife: "The spot reads one pixel. Make sure the target fills several pixels, or the reading is averaged with its surroundings.", done: done.has("spot") },
    { id: "shiny", title: "Measure shiny metal correctly", task: "The regulator's bare aluminium heatsink (U1) reads cold. Fix it with emissivity ≈ 0.1, or 'Apply matt tape' to U1, then click it.", realLife: "Shiny metal reflects the room instead of glowing. Electricians stick matt tape (ε 0.95) on busbars before measuring.", done: done.has("shiny") },
    { id: "range", title: "Set level and span manually", task: "Turn auto-range off and narrow the range to make small differences visible.", realLife: "Auto-range is dominated by the hottest object. Manual span is how you find subtle faults.", done: done.has("range") },
    { id: "resolution", title: "See the effect of resolution", task: "Choose a 4× lower-resolution sensor, then click the small sense resistor R5. Compare with full resolution.", realLife: "Cheap cameras have few pixels, so small hot parts read low. Get closer, or use a higher-resolution camera.", done: done.has("resolution") },
    ...(["shorted-cap", "bad-joint", "overloaded-reg"] as FaultId[]).map((f, i) => ({ id: `fault-${f}`, title: `Diagnose mystery fault ${"ABC"[i]}`, task: `Select mystery fault ${"ABC"[i]}, compare with the healthy board, place the spot on the faulty part and press "This part is faulty".`, realLife: "Thermal imaging finds failing parts without touching a live circuit: compare against a known-good board.", done: done.has(`fault-${f}`) })),
  ];

  return <div className="eq-layout">
    <div className="eq-main">
      <section className="eq-instrument" aria-label="Thermal camera">
        <div className="calc-head"><h2>Thermal camera · {GRID_W / cam.binning} × {GRID_H / cam.binning} px</h2><span className={powered ? "eq-badge ok" : "eq-badge"}>{powered ? `Board ON · ${Math.floor(seconds / 60)} min ${Math.floor(seconds % 60)} s` : "Board OFF"}</span></div>
        <canvas ref={canvas} width={GRID_W * PX} height={GRID_H * PX} className="eq-canvas" onPointerDown={pick} role="img" aria-label={`Thermal image of a ${GRID_W * CELL_MM} by ${GRID_H * CELL_MM} mm board. Hottest point ${stats.max.toFixed(1)} °C.${spot ? ` Spot meter ${image[spot.y * GRID_W + spot.x].toFixed(1)} °C on ${spotPart?.label}.` : ""}`} />
        <div className="inline small" aria-hidden="true">
          <span>{lo.toFixed(1)} °C</span>
          <span style={{ flex: 1, height: 10, borderRadius: 4, background: `linear-gradient(90deg, ${[0, 0.25, 0.5, 0.75, 1].map((t) => `rgb(${paletteColour(cam.palette, t).join(",")})`).join(",")})` }} />
          <span>{hi.toFixed(1)} °C</span>
        </div>
        <div className="eq-display" aria-live="polite">
          <div><span>Spot</span><strong>{spot ? `${image[spot.y * GRID_W + spot.x].toFixed(1)} °C` : "click image"}</strong></div>
          <div><span>Max</span><strong>{stats.max.toFixed(1)} °C</strong></div>
          <div><span>Min</span><strong>{stats.min.toFixed(1)} °C</strong></div>
          <div><span>ε / reflected</span><strong>{cam.emissivity.toFixed(2)} / {cam.reflectedC} °C</strong></div>
        </div>
        {spotPart ? <p className="small">Spot is on <strong>{spotPart.label}</strong> ({spotPart.material}, real ε ≈ {spotPart.emissivity}).{spotTrue !== null ? <> True surface temperature in this simulation: {spotTrue.toFixed(1)} °C.</> : null}</p> : null}

        <div className="eq-controls">
          <button type="button" className={powered ? "eq-key danger" : "eq-key on"} onClick={() => { if (warm) mark("warm"); setPowered(!powered); setSeconds(0); }}>{powered ? "Power OFF" : "Power ON"}</button>
          <label className="field">Load current (A)<input className="input" type="number" step={0.05} min={0} max={1} value={loadA} onChange={(e) => setLoadA(Math.min(1, Math.max(0, Number(e.target.value))))} /></label>
          <label className="field">Time speed<select className="select" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>{[1, 10, 30].map((s) => <option key={s} value={s}>{s}×</option>)}</select></label>
          <label className="field">Board<select className="select" value={fault} onChange={(e) => { setFault(e.target.value as FaultId); setDiagnosis(null); }}>{FAULTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
        </div>
        <div className="eq-controls">
          <label className="field">Emissivity ε<input className="input" type="number" step={0.05} min={0.05} max={1} value={cam.emissivity} onChange={(e) => setCam({ ...cam, emissivity: Math.min(1, Math.max(0.05, Number(e.target.value))) })} /></label>
          <label className="field">Reflected temp (°C)<input className="input" type="number" step={1} value={cam.reflectedC} onChange={(e) => setCam({ ...cam, reflectedC: Number(e.target.value) })} /></label>
          <label className="field">Palette<select className="select" value={cam.palette} onChange={(e) => setCam({ ...cam, palette: e.target.value as CameraSettings["palette"] })}><option value="iron">Iron</option><option value="rainbow">Rainbow</option><option value="grey">White-hot</option></select></label>
          <label className="field">Sensor<select className="select" value={cam.binning} onChange={(e) => setCam({ ...cam, binning: Number(e.target.value) as CameraSettings["binning"] })}><option value={1}>Full resolution</option><option value={2}>2× lower</option><option value={4}>4× lower (budget camera)</option></select></label>
        </div>
        <div className="eq-controls">
          <button type="button" className="eq-key" aria-pressed={!cam.autoRange} onClick={() => { setCam({ ...cam, autoRange: !cam.autoRange, rangeMinC: Math.floor(stats.min), rangeMaxC: Math.ceil(stats.max) }); if (cam.autoRange) mark("range"); }}>{cam.autoRange ? "Auto range" : "Manual range"}</button>
          {!cam.autoRange ? <>
            <label className="field">Level min (°C)<input className="input" type="number" value={cam.rangeMinC} onChange={(e) => setCam({ ...cam, rangeMinC: Number(e.target.value) })} /></label>
            <label className="field">Span max (°C)<input className="input" type="number" value={cam.rangeMaxC} onChange={(e) => setCam({ ...cam, rangeMaxC: Number(e.target.value) })} /></label>
          </> : null}
          <button type="button" className="eq-key" aria-pressed={outline} onClick={() => setOutline(!outline)}>Part outlines</button>
          <button type="button" className="eq-key" disabled={!spotPart || spotPart.id === "pcb"} onClick={() => spotPart && setTaped(new Set([...taped, spotPart.id]))}>Apply matt tape to spot</button>
          {taped.size ? <button type="button" className="eq-key" onClick={() => setTaped(new Set())}>Remove tape</button> : null}
        </div>
        {fault !== "none" ? <div className="inline">
          <button type="button" className="eq-key danger" disabled={!spot || !warm} onClick={diagnose}>This part is faulty</button>
          <span className="small">{fault0.hint}{!warm ? " Let the board warm up first." : ""}</span>
        </div> : null}
        {diagnosis ? <p role="status" className="small" style={{ color: diagnosis.correct ? "#7dff9b" : "#ffb347" }}>{diagnosis.correct ? `Correct. ${diagnosis.answer}` : "Not that part. Compare with the healthy board at the same load and look for what changed."}</p> : null}
      </section>
      <p className="small muted">The board is a 12 V → 5 V supply: the linear regulator wastes (12 − 5) V × the load current as heat. Temperatures come from a heat-spreading model of the PCB; the camera converts radiation using the emissivity you set, just like a real one.</p>
    </div>
    <TrainingPanel title="Use a thermal camera" intro="A thermal camera shows heat, not temperature: it calculates temperature from radiation using settings you choose. Learn when to trust it." steps={steps}
      safety={["Thermal cameras let you inspect live equipment without touching it, but keep the safe approach distances for the voltage.", "Glass and clear plastic block thermal infrared: you cannot measure through a window or a plastic cover.", "Never rely on one reading: compare with similar parts, and confirm with a contact probe when it matters."]} />
  </div>;
}
