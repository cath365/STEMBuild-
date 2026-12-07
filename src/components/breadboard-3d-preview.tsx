"use client";

// Live 3D mirror of the hole-level breadboard editor: a real breadboard and Arduino Uno with the LED,
// resistor and jumper wires in the exact holes the learner chose. The LED lights when the sketch
// turns it on.

import { useEffect, useRef, useState } from "react";
import type { BreadboardDocument } from "@/lib/breadboard-workshop";
import type { BreadboardScene } from "./breadboard-scene";

type Props = { document: BreadboardDocument; ledOn: boolean; onClose: () => void };

export function Breadboard3DPreview({ document: doc, ledOn, onClose }: Props) {
  const mount = useRef<HTMLDivElement>(null);
  const scene = useRef<BreadboardScene | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const latest = useRef({ doc, ledOn });
  useEffect(() => { latest.current = { doc, ledOn }; }, [doc, ledOn]);

  useEffect(() => { scene.current?.paint(doc, ledOn); }, [doc, ledOn, status]);

  useEffect(() => {
    let cancelled = false;
    import("./breadboard-scene").then(({ createBreadboardScene }) => {
      if (cancelled || !mount.current) return;
      try {
        scene.current = createBreadboardScene(mount.current);
        scene.current.paint(latest.current.doc, latest.current.ledOn);
        setStatus("ready");
      } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); setStatus("error"); }
    }).catch((cause) => { if (!cancelled) { setError(cause instanceof Error ? cause.message : String(cause)); setStatus("error"); } });
    return () => { cancelled = true; scene.current?.dispose(); scene.current = null; };
  }, []);

  return <div className="bb-3d-shell">
    <div className="bb-3d-toolbar"><div><strong>Live 3D assembly mirror</strong><p>Rotate, pan and zoom. Place components and change wires in the hole-level editor above; they appear here in the same holes.</p></div>
      <button type="button" className="btn" onClick={onClose}>Close 3D assembly</button></div>
    <div className="bb-3d-stage" aria-label="Interactive 3D breadboard scene">
      <div className="bb-3d-renderer" ref={mount} />
      {status === "loading" ? <span className="bb-3d-overlay">Laying out the breadboard…</span> : null}
      {status === "error" ? <div className="bb-3d-overlay">3D could not load: {error}. Your circuit remains saved in the top-down editor.</div> : null}
    </div>
    <p className="small muted">True-size parts: 2.54 mm hole pitch, 5 mm LED, 330 Ω resistor (orange, orange, brown, gold). Connections are checked with the top-down breadboard&apos;s electrical model, not a physics solver.</p>
  </div>;
}
