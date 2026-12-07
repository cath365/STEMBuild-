"use client";

// The 3D assembly bench for the Robot Builder. The heavy 3D code loads on demand; every action it
// offers is also available from the buttons beside it, so the build works without WebGL too.

import { useEffect, useRef, useState } from "react";
import type { RobotLayout } from "@/lib/parts3d/robot-layout";
import type { Bench, BenchState } from "./bench-engine";
import type { DriveBus } from "./drive-bus";

export type RobotBenchProps = BenchState & {
  layout: RobotLayout;
  /** A stable key for the layout (the robot's id): the bench is rebuilt when it changes. */
  layoutKey: string;
  names: (id: string) => string;
  onPlaced: (id: string) => void;
  onPin: (endpoint: string) => void;
  onMessage: (text: string) => void;
  label: string;
  /** A part to outline on the bench (hovering its row in the parts list). */
  highlight?: string | null;
  /** When the robot is built and wired, the arena's motion drives the assembled robot on the bench. */
  driveBus?: DriveBus;
};

export function RobotBench(props: RobotBenchProps) {
  const host = useRef<HTMLDivElement>(null);
  const bench = useRef<Bench | null>(null);
  const latest = useRef(props);
  const [status, setStatus] = useState<"idle" | "paused" | "loading" | "ready" | "failed">("idle");
  const startRef = useRef<(() => void) | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number; text: string } | null>(null);
  const [view, setView] = useState<"top" | "under">("top");
  const [labels, setLabels] = useState<{ id: string; text: string; x: number; y: number }[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number; stage: string }>({ done: 0, total: 0, stage: "" });
  useEffect(() => { latest.current = props; });

  // Build the bench when it first comes into view (it is several megabytes of 3D work).
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let disposed = false;
    let started = false;
    const start = () => {
      if (started || disposed) return;
      started = true;
      setStatus("loading");
      import("./bench-engine").then(({ createBench }) => {
        if (disposed || !host.current) return;
        try {
          const gl = document.createElement("canvas").getContext("webgl2");
          if (!gl) throw new Error("no WebGL");
          const lowPower = (navigator as Navigator & { deviceMemory?: number }).deviceMemory !== undefined && (navigator as Navigator & { deviceMemory?: number }).deviceMemory! <= 2;
          bench.current = createBench(host.current, latest.current.layout, (id) => latest.current.names(id), {
            placed: (id) => latest.current.onPlaced(id),
            pin: (e) => latest.current.onPin(e),
            message: (t) => latest.current.onMessage(t),
            hover: setHover,
            view: setView,
            progress: setProgress,
            labels: setLabels,
          }, { lowPower });
          const p = latest.current;
          bench.current.sync({ placed: p.placed, next: p.next, wires: p.wires, endpoints: p.endpoints, pending: p.pending, hint: p.hint, wiring: p.wiring });
          setStatus("ready");
        } catch { setStatus("failed"); }
      }).catch(() => { if (!disposed) setStatus("failed"); });
    };
    startRef.current = start;
    // Without a graphics card, building the 3D scene would freeze the page for a long time:
    // wait until the learner asks for it. Every step also works from the buttons alongside.
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting || started) return;
      if (softwareGraphics()) setStatus((st) => (st === "idle" ? "paused" : st)); else start();
    }, { rootMargin: "200px" });
    io.observe(el);
    return () => { disposed = true; io.disconnect(); bench.current?.dispose(); bench.current = null; };
  }, [props.layoutKey]);

  const { placed, next, wires, endpoints, pending, hint, wiring } = props;
  useEffect(() => { bench.current?.sync({ placed, next, wires, endpoints, pending, hint, wiring }); }, [placed, next, wires, endpoints, pending, hint, wiring, status]);
  const driveBus = props.driveBus;
  useEffect(() => (status === "ready" && driveBus ? driveBus.subscribe((f) => bench.current?.drive(f)) : undefined), [driveBus, status]);
  const highlight = props.highlight ?? null;
  useEffect(() => { bench.current?.highlight(highlight); }, [highlight, status]);

  return <div className="rbench" data-testid="robot-bench" data-status={status}>
    <div className="rbench-stage" ref={host} role="img" aria-label={props.label}>
      {status !== "ready" ? <div className="rbench-loading">{status === "failed" ? "3D view unavailable on this device. Use the build buttons alongside: every step works from them."
        : status === "paused" ? <span>This computer draws 3D without a graphics card, so the bench is off to keep the page quick. Every step works from the buttons alongside.<br /><button type="button" className="btn" onClick={() => startRef.current?.()}>Show 3D bench</button></span>
        : "Laying the kit out on the bench…"}</div> : null}
      {status === "ready" ? labels.map((l) => <span key={l.id} className={l.id === highlight ? "rbench-tag on" : l.id === next ? "rbench-tag next" : "rbench-tag"} style={{ left: l.x, top: l.y }}>{l.text}</span>) : null}
      {hover ? <div className="rbench-tip" style={{ left: hover.x + 14, top: hover.y + 12 }}>{hover.text}</div> : null}
    </div>
    {status === "ready" ? <div className="rbench-bar">
      <div className="rbench-step" data-testid="bench-step" aria-live="polite">
        {wiring ? (hint ? <>Plug a jumper from <b>{props.names(hint.a.split(":")[0])} {hint.a.split(":")[1]}</b> to <b>{props.names(hint.b.split(":")[0])} {hint.b.split(":")[1]}</b>: click one pin, then the other.</> : "Wiring complete.")
          : next ? <><b>{props.names(next)}</b> · {progress.stage}{progress.total ? <span className="rbench-count"> {progress.done}/{progress.total}</span> : null}</> : "Built."}
      </div>
      <div className="rbench-views" role="group" aria-label="View">
        <button type="button" aria-pressed={view === "top"} onClick={() => bench.current?.setView("top")}>Top</button>
        <button type="button" aria-pressed={view === "under"} onClick={() => bench.current?.setView("under")}>Underneath</button>
        <button type="button" aria-label="Zoom in" onClick={() => bench.current?.zoom(0.8)}>+</button>
        <button type="button" aria-label="Zoom out" onClick={() => bench.current?.zoom(1.25)}>−</button>
        <button type="button" onClick={() => bench.current?.resetCamera()}>Reset view</button>
      </div>
    </div> : null}
  </div>;
}

/** True when WebGL runs on the CPU (SwiftShader, llvmpipe, Microsoft Basic Render Driver). */
function softwareGraphics(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch { return false; }
}
