// G-code interpreter: reads G-code the way printer firmware does (independently of the code that
// wrote it) and produces the machine's moves. The virtual printer animates exactly these moves, and
// the same reading checks a file before "printing": bounds, homing and heating before extrusion,
// extrusion without motion, and layer order.

/** `colour`: the filament in the nozzle (from ;COLOUR: markers, as multi-colour slicers write). */
export type Move = { x: number; y: number; z: number; e: number; f: number; extrude: boolean; line: number; layer: number; type: string; colour: string };
/** One instruction for the virtual machine, in file order: a motion, or a command that changes its state. */
export type Step =
  | { k: "move"; i: number }
  | { k: "heat"; heater: "nozzle" | "bed"; target: number; wait: boolean; line: number }
  | { k: "home"; axes: ("x" | "y" | "z")[]; line: number }
  | { k: "fan"; value: number; line: number }
  | { k: "motors-off"; line: number }
  /** M600: pause so the operator can swap the spool for the next colour. */
  | { k: "filament-change"; colour: string; line: number }
  /** Tn: a multi-material unit switches to spool n. */
  | { k: "tool"; tool: number; colour: string; line: number };
export type GcodeCheck = {
  moves: Move[];
  /** Every motion and machine command in file order (moves refer to `moves` by index). */
  steps: Step[];
  layers: number;
  firstLayerZ: number | null;
  filamentMm: number;
  depositedMm3: number;
  bounds: { min: [number, number, number]; max: [number, number, number] };
  errors: string[];
  warnings: string[];
  temps: { nozzle: number; bed: number };
  /** Every colour the file prints with, in order of first use. */
  colours: string[];
};

export function readGcode(src: string, opts: { bed: [number, number]; height: number; filament: number }): GcodeCheck {
  const errors: string[] = [], warnings: string[] = [];
  let x = 0, y = 0, z = 0, f = 1500, absolute = true, relE = false, eAbs = 0;
  let homed = false, nozzleTemp = 0, bedTemp = 0, mm = false;
  let layer = -1, type = "", maxZ = 0, firstLayerZ: number | null = null, filament = 0;
  let colour = "#ff7a1a";
  const colours: string[] = [];
  const moves: Move[] = [];
  const steps: Step[] = [];
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  const lines = src.split(/\r?\n/);
  if (lines.length > 3_000_000) return { moves: [], steps: [], layers: 0, firstLayerZ: null, filamentMm: 0, depositedMm3: 0, bounds: { min, max }, errors: ["File too large"], warnings, temps: { nozzle: 0, bed: 0 }, colours: [] };
  lines.forEach((raw, idx) => {
    const lineNo = idx + 1;
    const comment = raw.indexOf(";");
    const meta = comment >= 0 ? raw.slice(comment + 1).trim() : "";
    if (meta.startsWith("LAYER:")) layer = Number(meta.slice(6));
    if (meta.startsWith("TYPE:")) type = meta.slice(5);
    if (/^COLOUR:#[0-9a-fA-F]{6}$/.test(meta)) colour = meta.slice(7).toLowerCase();
    const code = (comment >= 0 ? raw.slice(0, comment) : raw).trim().toUpperCase();
    if (!code) return;
    const words = new Map<string, number>();
    for (const m of code.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) words.set(m[1], Number(m[2]));
    const g = words.get("G"), mc = words.get("M"), tool = words.get("T");
    if (g === undefined && mc === undefined && tool !== undefined) {
      if (!Number.isInteger(tool) || tool < 0 || tool > 7) errors.push(`Line ${lineNo}: T${tool} is not a tool this printer has.`);
      else steps.push({ k: "tool", tool, colour, line: lineNo });
      return;
    }
    if (g === 21) mm = true;
    else if (g === 20) errors.push(`Line ${lineNo}: inches (G20) are not supported by this printer profile.`);
    else if (g === 90) absolute = true;
    else if (g === 91) absolute = false;
    else if (g === 28) {
      // G28 with no axis letters homes all three; "G28 X Y" homes only those.
      // Axis letters on G28 carry no number ("G28 X Y"), so look for the letters themselves.
      const axes = (["x", "y", "z"] as const).filter((a) => new RegExp(`(^|\\s|\\d)${a.toUpperCase()}`).test(code.replace(/^G0*28/, " ")));
      const all = axes.length ? axes : (["x", "y", "z"] as ("x" | "y" | "z")[]);
      if (all.length === 3) homed = true;
      if (all.includes("x")) x = 0; if (all.includes("y")) y = 0; if (all.includes("z")) z = 0;
      steps.push({ k: "home", axes: all, line: lineNo });
    }
    else if (g === 92) { if (words.has("E")) eAbs = words.get("E")!; }
    else if (g === 0 || g === 1) {
      const nx = words.has("X") ? (absolute ? words.get("X")! : x + words.get("X")!) : x;
      const ny = words.has("Y") ? (absolute ? words.get("Y")! : y + words.get("Y")!) : y;
      const nz = words.has("Z") ? (absolute ? words.get("Z")! : z + words.get("Z")!) : z;
      if (words.has("F")) f = words.get("F")!;
      let de = 0;
      if (words.has("E")) { const e = words.get("E")!; de = relE ? e : e - eAbs; eAbs = relE ? eAbs + e : e; }
      const moved = Math.hypot(nx - x, ny - y, nz - z) > 1e-9;
      const extrude = de > 1e-9 && moved;
      if (de > 1e-9 && !moved && de > 1.5) warnings.push(`Line ${lineNo}: ${de.toFixed(2)} mm of filament pushed without moving (a blob).`);
      if (extrude) {
        if (!homed) errors.push(`Line ${lineNo}: extruding before the printer is homed (G28).`);
        if (nozzleTemp < 170) errors.push(`Line ${lineNo}: extruding with the nozzle set to ${nozzleTemp} °C (cold extrusion).`);
        if (nz < maxZ - 1e-6) errors.push(`Line ${lineNo}: printing at z = ${nz} below an earlier layer at z = ${maxZ}.`);
        if (nx < 0 || ny < 0 || nx > opts.bed[0] || ny > opts.bed[1] || nz > opts.height) errors.push(`Line ${lineNo}: move to (${nx.toFixed(1)}, ${ny.toFixed(1)}, ${nz.toFixed(2)}) is outside the ${opts.bed[0]} × ${opts.bed[1]} × ${opts.height} mm build volume.`);
        if (firstLayerZ === null) firstLayerZ = nz;
        maxZ = Math.max(maxZ, nz);
        filament += de;
        for (const [i, v] of [nx, ny, nz].entries()) { min[i] = Math.min(min[i], v); max[i] = Math.max(max[i], v); }
      }
      if (extrude && !colours.includes(colour)) colours.push(colour);
      steps.push({ k: "move", i: moves.length });
      moves.push({ x: nx, y: ny, z: nz, e: de, f, extrude, line: lineNo, layer, type, colour });
      x = nx; y = ny; z = nz;
    }
    else if (mc === 82) relE = false;
    else if (mc === 83) relE = true;
    else if (mc === 104 || mc === 109) { nozzleTemp = words.get("S") ?? nozzleTemp; steps.push({ k: "heat", heater: "nozzle", target: nozzleTemp, wait: mc === 109, line: lineNo }); }
    else if (mc === 140 || mc === 190) { bedTemp = words.get("S") ?? bedTemp; steps.push({ k: "heat", heater: "bed", target: bedTemp, wait: mc === 190, line: lineNo }); }
    else if (mc === 106) steps.push({ k: "fan", value: Math.max(0, Math.min(1, (words.get("S") ?? 255) / 255)), line: lineNo });
    else if (mc === 107) steps.push({ k: "fan", value: 0, line: lineNo });
    else if (mc === 84 || mc === 18) steps.push({ k: "motors-off", line: lineNo });
    else if (mc === 600) steps.push({ k: "filament-change", colour, line: lineNo });
  });
  if (!mm) warnings.push("The file never selects millimetres (G21); most printers default to mm.");
  if (errors.length > 50) errors.splice(50, errors.length - 50, `…and more errors.`);
  const layers = new Set(moves.filter((m) => m.extrude).map((m) => m.z)).size;
  return { moves, steps, layers, firstLayerZ, filamentMm: filament, depositedMm3: filament * Math.PI * (opts.filament / 2) ** 2, bounds: { min, max }, errors, warnings, temps: { nozzle: nozzleTemp, bed: bedTemp }, colours };
}
