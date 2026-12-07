"use client";

import type { RealSketch } from "./use-real-sketch";

/** Choose what drives the robot: the behaviour model, or the learner's own sketch on an emulated Uno. */
export function RealCodeSwitch({ real, disabled }: { real: RealSketch; disabled: boolean }) {
  return <div className="rk-real">
    <div className="rk-real-toggle" role="group" aria-label="What drives the robot">
      <button type="button" aria-pressed={real.mode !== "on" && real.mode !== "compiling"} disabled={disabled} onClick={() => real.disable()}>Behaviour model</button>
      <button type="button" aria-pressed={real.mode === "on" || real.mode === "compiling"} disabled={disabled || real.mode === "compiling"} onClick={() => void real.enable()}>My compiled sketch</button>
    </div>
    {real.message ? <p className={real.mode === "error" ? "small rk-real-msg error" : "small rk-real-msg"} role="status">{real.message}</p> : null}
  </div>;
}
