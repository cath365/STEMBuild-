"use client";

import { useEffect, useRef, useState } from "react";
import { NetworkScene, type NetProps } from "@/components/tools/network-scene";
import { webglAvailable } from "@/components/three/primitives";
import type { Endpoint } from "@/lib/equipment/network";

type Props = Omit<NetProps, "labels"> & {
  onSelectDevice: (id: string) => void;
  onClickPort: (e: Endpoint) => void;
  /** Device sequence of the last ping and whether it got through; changes trigger the animation. */
  ping: { seq: number; devices: string[]; ok: boolean } | null;
};

export function Network3D(p: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const scene = useRef<NetworkScene | null>(null);
  const cb = useRef(p);
  const [webgl] = useState(webglAvailable);
  const [hover, setHover] = useState("");
  const [labels, setLabels] = useState(true);
  useEffect(() => { cb.current = p; });
  useEffect(() => {
    if (!webgl || !wrap.current) return;
    const s = new NetworkScene(wrap.current, { selectDevice: (id) => cb.current.onSelectDevice(id), clickPort: (e) => cb.current.onClickPort(e), hover: setHover });
    scene.current = s;
    (wrap.current as HTMLDivElement & { netScene?: NetworkScene }).netScene = s;
    return () => { s.dispose(); scene.current = null; };
  }, [webgl]);
  const { net, selected, pendingPort, storm, ping } = p;
  useEffect(() => { scene.current?.update({ net, selected, pendingPort, storm, labels }); }, [net, selected, pendingPort, storm, labels]);
  useEffect(() => { if (ping) scene.current?.animatePacket(ping.devices, ping.ok); }, [ping]);
  if (!webgl) return <p className="small muted" role="alert">3D view needs WebGL, which this browser does not offer. The 2D topology has every feature.</p>;
  return <div className="net3d">
    <div ref={wrap} className="net3d-stage" role="application" aria-label="3D network: routers, switches and computers with their real ports. Click a port, then another, to patch a cable." />
    <div className="bench-tools"><button type="button" className="ws-icon-btn" onClick={() => scene.current?.frame()}>Fit</button><button type="button" className="ws-icon-btn" aria-pressed={labels} onClick={() => setLabels((v) => !v)}>Port labels</button></div>
    <div className="bench-hud" aria-live="polite">{pendingPort ? `Patching from ${pendingPort.iface}: click the port at the other end, or the same port again to cancel.` : hover || "Drag to orbit · scroll to zoom · click a port, then another port, to patch a cable · ping from the terminal to watch the packet"}</div>
  </div>;
}
