"use client";

// Test card for the CAD robot template: checks assembly and wiring, then drives the robot in a
// small top-view arena with the same obstacle-avoidance model as the Robot Builder.
import { useEffect, useState } from "react";
import { checkCADRobot, wireCADRobot } from "@/lib/cad-robot-test";
import { initialRobot, robotSketch, stepRobot, type Obstacle } from "@/lib/robot-arena";
import type { CADAssembly } from "@/lib/robot-cad";

const BLOCKS: Obstacle[] = [{ id: 1, x: 0, z: 0, size: 22 }, { id: 2, x: 55, z: -55, size: 22 }];

export function CADRobotTest({ assembly, active, onWire }: { assembly: CADAssembly; active: boolean; onWire: (next: CADAssembly) => void }) {
  const check = checkCADRobot(assembly);
  const [running, setRunning] = useState(false);
  const [robot, setRobot] = useState(initialRobot);
  const [threshold, setThreshold] = useState(25);
  const playing = running && active && check.ready;
  if (running && !playing) setRunning(false);

  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = 0;
    const frame = (t: number) => {
      if (last) { const dt = (t - last) / 1000; setRobot((s) => stepRobot(s, BLOCKS, dt, threshold)); }
      last = t;
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [playing, threshold]);

  return <div className="cad-test card cad-robot-test">
    <h3>Test · Obstacle-avoiding robot</h3>
    <p>The robot template is a complete two-wheel robot. When every part is on its mount and wired, it drives in the arena and turns away from blocks using its HC-SR04 sensor.</p>
    <p role="status" className={check.ready ? "cad-robot-ok" : undefined}>{check.message}</p>
    <div className="inline">
      <button className="btn" disabled={check.ready} onClick={() => onWire(wireCADRobot(assembly))}>Wire the robot for me</button>
      <button className="btn btn-primary" disabled={!check.ready || !active || running} onClick={() => setRunning(true)}>Run robot test</button>
      <button className="btn" disabled={!running} onClick={() => setRunning(false)}>Stop robot test</button>
      <button className="btn" onClick={() => { setRunning(false); setRobot(initialRobot); }}>Reset robot</button>
    </div>
    <div className="cad-robot-arena-wrap">
      <svg className="cad-robot-arena" viewBox="-100 -100 200 200" role="img" aria-label="CAD robot test arena">
        <rect x={-99} y={-99} width={198} height={198} fill="#edf2f7" stroke="#64748b" />
        {BLOCKS.map((b) => <rect key={b.id} x={b.x - b.size / 2} y={b.z - b.size / 2} width={b.size} height={b.size} fill="#da7650" />)}
        <g transform={`translate(${robot.x} ${robot.z}) rotate(${(-robot.heading * 180) / Math.PI})`} data-robot-position={`${robot.x.toFixed(1)},${robot.z.toFixed(1)}`} className="cad-robot">
          <rect x={-8} y={-12} width={16} height={24} rx={3} fill="#1d4f91" stroke="#0e2a4f" />
          {[-10, 10].map((x) => <rect key={x} x={x - 2} y={-5} width={4} height={10} rx={1} fill="#26303a" />)}
          <rect x={-5} y={10} width={10} height={4} fill="#9aa5b1" />
          <path d={`M0 14V${Math.min(robot.distance + 12, 75)}`} stroke="#177c55" strokeWidth={1.5} strokeDasharray="3 2" />
        </g>
      </svg>
      <div className="cad-robot-readout">
        <p><strong>{playing ? robot.action : "Robot stopped"}</strong></p>
        <p className="small">Sensor distance: {robot.distance.toFixed(0)} cm</p>
        <label className="small">Turn away below {threshold} cm<input type="range" min={15} max={50} value={threshold} disabled={running} onChange={(e) => setThreshold(Number(e.target.value))} /></label>
        <details><summary>Arduino sketch for this robot</summary><pre className="robot-code">{robotSketch(threshold)}</pre></details>
      </div>
    </div>
    <p className="small muted">The arena tests the robot&apos;s logic and wiring, simplified: it does not model motor speed differences, wheel slip or sensor noise.</p>
  </div>;
}
