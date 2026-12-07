"use client";

// Maker Studio's 3D bench view. It renders the same circuit document as the 2D canvas, so the two
// views can never disagree: wiring and moving here go through the same editor functions.

import { useEffect, useRef, useState } from "react";
import { BenchScene, type BenchProps, type BenchTarget } from "@/components/studio/bench-scene";
import { webglAvailable } from "@/components/three/primitives";

type Props = Omit<BenchProps, "labels"> & {
  onClickPin: (endpoint: string) => void;
  onSelect: (t: BenchTarget | null) => void;
  onMovePart: (id: string, x: number, y: number) => void;
  onNoWebgl: () => void;
};

export function StudioBench3D(props: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const scene = useRef<BenchScene | null>(null);
  const cb = useRef(props);
  const [webgl] = useState(webglAvailable);
  const [hover, setHover] = useState("");
  const [labels, setLabels] = useState(true);

  useEffect(() => { cb.current = props; });
  useEffect(() => {
    if (!webgl || !wrap.current) return;
    const s = new BenchScene(wrap.current, {
      hover: (_t, label) => setHover(label),
      clickPin: (e) => cb.current.onClickPin(e),
      select: (t) => cb.current.onSelect(t),
      movePart: (id, x, y) => cb.current.onMovePart(id, x, y),
    });
    scene.current = s;
    // Lets automated browser tests find pins on screen and click them like a user.
    (wrap.current as HTMLDivElement & { bench?: BenchScene }).bench = s;
    return () => { s.dispose(); scene.current = null; };
  }, [webgl]);
  const { doc, views, l13, running, selectedParts, selectedWire, pending, highlight } = props;
  useEffect(() => { scene.current?.update({ doc, views, l13, running, selectedParts, selectedWire, pending, highlight, labels }); }, [doc, views, l13, running, selectedParts, selectedWire, pending, highlight, labels]);

  if (!webgl) return <div className="bench-nowebgl" role="alert"><strong>3D view unavailable on this device</strong><p>WebGL is turned off or not supported. The 2D view has every feature.</p><button type="button" className="btn btn-primary" onClick={props.onNoWebgl}>Back to 2D</button></div>;

  return <div className="bench-wrap">
    <div ref={wrap} className="bench-stage" tabIndex={0} role="application" aria-label={`3D bench: ${doc.parts.length} parts, ${doc.wires.length} wires. Click a pin or hole, then another, to add a jumper wire.`} />
    <div className="bench-tools" role="group" aria-label="3D view">
      <button type="button" className="ws-icon-btn" onClick={() => scene.current?.frame("iso")}>3D</button>
      <button type="button" className="ws-icon-btn" onClick={() => scene.current?.frame("top")}>Top</button>
      <button type="button" className="ws-icon-btn" onClick={() => scene.current?.frame("front")}>Front</button>
      <button type="button" className="ws-icon-btn" aria-pressed={labels} onClick={() => setLabels((v) => !v)}>Pin labels</button>
    </div>
    <div className="bench-hud" aria-live="polite">{pending ? "Now click the pin or hole to connect to. Esc cancels." : hover || "Drag to orbit · right-drag to pan · scroll to zoom · click a pin, then another, to add a jumper wire"}</div>
  </div>;
}
