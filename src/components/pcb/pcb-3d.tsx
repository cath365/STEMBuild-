"use client";

import { useEffect, useRef, useState } from "react";
import { webglAvailable } from "@/components/three/primitives";
import { LIB_BY_ID } from "@/lib/pcb/library";
import type { PcbDoc } from "@/lib/pcb/model";
import { PcbScene, type Layers3D, type View3D } from "./pcb-scene";

export function Pcb3D({ doc, onStatus }: { doc: PcbDoc; onStatus: (s: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<PcbScene | null>(null);
  const [ok] = useState(() => (typeof window === "undefined" ? true : webglAvailable()));
  const [layers, setLayers] = useState<Layers3D>({ components: true, silk: true, mask: true, copper: true });
  const [explode, setExplode] = useState(0);
  const [info, setInfo] = useState<{ models: number; placeholders: number; holes: number } | null>(null);

  useEffect(() => {
    if (!ok || !host.current) return;
    const s = new PcbScene(host.current);
    scene.current = s;
    return () => { s.dispose(); scene.current = null; };
  }, [ok]);
  useEffect(() => {
    const s = scene.current;
    if (!s) return;
    const t = window.setTimeout(() => { s.setLayers(layers); s.setDoc(doc); setInfo(s.info()); }, 30);
    return () => window.clearTimeout(t);
  }, [doc, layers]);
  useEffect(() => { scene.current?.setExplode(explode); }, [explode]);

  if (!ok) return <div className="pcb-3d-fallback" role="status"><b>3D view needs WebGL.</b> This browser or computer has WebGL switched off. The schematic, board editor, checks and all manufacturing exports still work.</div>;

  const placed = doc.parts.filter((p) => p.pcb);
  const exportGlb = async () => {
    const s = scene.current;
    if (!s) return;
    const buf = await s.exportGlb();
    const url = URL.createObjectURL(new Blob([buf], { type: "model/gltf-binary" }));
    const a = document.createElement("a"); a.href = url; a.download = `${(doc.name || "board").replace(/[^\w-]+/g, "_")}.glb`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    onStatus("3D model exported as binary glTF (.glb).");
  };

  return <div className="pcb-3d" data-testid="pcb-3d">
    <div ref={host} className="pcb-3d-host" />
    <div className="pcb-3d-bar" role="toolbar" aria-label="3D view controls">
      {(["iso", "top", "bottom", "front", "side"] as View3D[]).map((v) => <button key={v} type="button" onClick={() => scene.current?.setView(v)}>{v === "iso" ? "Isometric" : v[0].toUpperCase() + v.slice(1)}</button>)}
      <span className="pcb-sep" />
      {(Object.keys(layers) as (keyof Layers3D)[]).map((k) => <label key={k} className="pcb-check"><input type="checkbox" checked={layers[k]} onChange={(e) => setLayers({ ...layers, [k]: e.target.checked })} /> {k === "mask" ? "Solder mask" : k[0].toUpperCase() + k.slice(1)}</label>)}
      <span className="pcb-sep" />
      <label className="pcb-check">Exploded <input type="range" min={0} max={1} step={0.05} value={explode} onChange={(e) => setExplode(Number(e.target.value))} aria-label="Exploded view" /></label>
      <button type="button" onClick={() => void exportGlb()}>Export 3D (.glb)</button>
    </div>
    <div className="pcb-3d-info" data-testid="pcb-3d-info">
      {info ? <>{info.models} component model{info.models === 1 ? "" : "s"} · {info.holes} drilled holes · {doc.board.thickness} mm FR-4 · {doc.board.maskColour} mask · {doc.board.finish}</> : "Building…"}
      <details><summary>About these models</summary>
        <p>The board, copper, solder mask, silkscreen and holes are generated from your layout. Component bodies are procedural models built from each part&apos;s datasheet body dimensions; they are not manufacturer STEP files.</p>
        <ul>{[...new Set(placed.map((p) => p.libId))].map((id) => <li key={id}>{LIB_BY_ID[id]?.name ?? id}: {LIB_BY_ID[id] ? `${LIB_BY_ID[id].footprint.body.w} × ${LIB_BY_ID[id].footprint.body.h} mm body, ${LIB_BY_ID[id].height} mm tall` : "no verified 3D model (placeholder box)"}</li>)}</ul>
      </details>
    </div>
  </div>;
}
