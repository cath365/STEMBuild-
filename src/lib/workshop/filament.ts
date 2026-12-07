// Filament colours: the common spools a school or maker space stocks. Any #rrggbb also works.

export const FILAMENTS: { name: string; hex: string }[] = [
  { name: "White", hex: "#f2f2f0" }, { name: "Black", hex: "#222222" }, { name: "Grey", hex: "#8a8f98" }, { name: "Silver", hex: "#c3c8cf" },
  { name: "Red", hex: "#d62828" }, { name: "Orange", hex: "#ff7a1a" }, { name: "Yellow", hex: "#f6c90e" }, { name: "Green", hex: "#2e9e44" },
  { name: "Teal", hex: "#06be99" }, { name: "Blue", hex: "#1f6fd6" }, { name: "Navy", hex: "#0e3462" }, { name: "Purple", hex: "#7b3fbf" },
  { name: "Pink", hex: "#f06aa8" }, { name: "Brown", hex: "#7a4a2a" }, { name: "Gold", hex: "#c9a14a" }, { name: "Skin", hex: "#e8b996" },
];

/** A spool's name for a colour ("Red"), or the hex code for a custom colour. */
export function filamentName(hex: string): string {
  const h = hex.toLowerCase();
  return FILAMENTS.find((f) => f.hex === h)?.name ?? h;
}

/** Multi-material printers in schools have up to four spools loaded at once (AMS / MMU class). */
export const MAX_TOOLS = 4;
