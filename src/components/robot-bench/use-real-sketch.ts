"use client";

// Runs a robot's own Arduino sketch in the arena: compiled with AVR GCC in the browser (the same
// compiler as the Virtual Arduino; the first time it downloads about 50 MB, then works offline),
// then executed on an emulated ATmega328P that the arena steps in time with its physics.

import { useRef, useState } from "react";
import type { Uno } from "@/lib/uno-core";

export type RealSketch = {
  mode: "off" | "compiling" | "on" | "error";
  message: string;
  uno: React.RefObject<Uno | null>;
  enable: () => Promise<void>;
  disable: () => void;
  /** Start the program again from the beginning (power cycle), keeping the compiled firmware. */
  restart: () => Promise<void>;
};

export function useRealSketch(sketch: string, setup?: (u: Uno) => void): RealSketch {
  const [state, setState] = useState<{ mode: RealSketch["mode"]; message: string; source?: string }>({ mode: "off", message: "" });
  const uno = useRef<Uno | null>(null);
  const hex = useRef<{ source: string; hex: string } | null>(null);
  async function boot() {
    const { createUno } = await import("@/lib/uno-core");
    uno.current = createUno(hex.current!.hex);
    setup?.(uno.current);
  }
  // The sketch changed (a setting was edited) since it was compiled: fall back until it is rebuilt.
  const stale = state.mode === "on" && state.source !== sketch;
  return {
    ...state, uno,
    ...(stale ? { mode: "off" as const, message: "The sketch changed: choose My compiled sketch again to compile the new version." } : {}),
    async enable() {
      setState({ mode: "compiling", message: "Compiling your sketch with AVR GCC for the Uno… The first time, this downloads the compiler (about 50 MB)." });
      try {
        if (hex.current?.source !== sketch) {
          const { compileUnoFirmware } = await import("@/lib/avr-browser-engine");
          const r = await compileUnoFirmware(sketch);
          hex.current = { source: sketch, hex: r.hex };
        }
        await boot();
        setState({ source: sketch, mode: "on", message: "Your compiled sketch is running on an emulated ATmega328P: the motors do exactly what your code tells them." });
      } catch (e) {
        uno.current = null;
        setState({ mode: "error", message: `Could not run the sketch: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}` });
      }
    },
    disable() { uno.current = null; setState({ mode: "off", message: "" }); },
    async restart() { if (hex.current && uno.current) await boot(); },
  };
}
