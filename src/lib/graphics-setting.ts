// The learner's graphics choice for every 3D view: "light" for old or shared school computers (no
// shadows, reflections or smoothing; lower resolution), "full" to force the best look, "auto" to decide
// from the computer. Stored in this browser only.

export type GraphicsMode = "auto" | "light" | "full";
export const GRAPHICS_KEY = "stembuild-graphics";

export function graphicsMode(): GraphicsMode {
  try {
    const v = localStorage.getItem(GRAPHICS_KEY);
    return v === "light" || v === "full" ? v : "auto";
  } catch { return "auto"; }
}

export function setGraphicsMode(m: GraphicsMode) {
  try { if (m === "auto") localStorage.removeItem(GRAPHICS_KEY); else localStorage.setItem(GRAPHICS_KEY, m); } catch { /* storage blocked */ }
}
