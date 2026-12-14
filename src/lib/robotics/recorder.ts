// Remembers what the sensors and motors did during a run, for the chart and the CSV file. One sample every
// 50 ms of the robot's own time (not of the computer's), the last two minutes kept.

export type Sample = {
  /** Seconds since the run started. */
  t: number;
  /** By circuit part: distance (cm), line sensor (1 = black), motor speed (rpm) and current (A). */
  cm: Record<string, number>; black: Record<string, number>; rpm: Record<string, number>; amps: Record<string, number>;
  /** The robot: forward speed (cm/s) and whether it touches something; null when its wheels are off the ground. */
  speed: number | null; touching: boolean;
};
export const SAMPLE_S = 0.05, KEEP = 2400;

export class Recorder {
  private list: Sample[] = [];
  /** Adds a sample unless the last one is too recent. `force` keeps it anyway (the end of a debugging step). */
  add(s: Sample, force = false) {
    const last = this.list[this.list.length - 1];
    if (last && (s.t <= last.t || (!force && s.t - last.t < SAMPLE_S - 1e-9))) return;
    this.list.push(s);
    if (this.list.length > KEEP) this.list.splice(0, this.list.length - KEEP);
  }
  samples(): readonly Sample[] { return this.list; }
  clear() { this.list = []; }
}

const cell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
/** The recording as a table for a spreadsheet. `name` gives each circuit part's name. */
export function samplesCsv(list: readonly Sample[], name: (id: string) => string): string {
  const ids = (k: "cm" | "black" | "rpm" | "amps") => [...new Set(list.flatMap((s) => Object.keys(s[k])))];
  const cols: [string, (s: Sample) => number | undefined, number][] = [
    ...ids("cm").map((id): [string, (s: Sample) => number | undefined, number] => [`${name(id)} (cm)`, (s) => s.cm[id], 1]),
    ...ids("black").map((id): [string, (s: Sample) => number | undefined, number] => [`${name(id)} (1 = black)`, (s) => s.black[id], 0]),
    ...ids("rpm").map((id): [string, (s: Sample) => number | undefined, number] => [`${name(id)} (rpm)`, (s) => s.rpm[id], 0]),
    ...ids("amps").map((id): [string, (s: Sample) => number | undefined, number] => [`${name(id)} (A)`, (s) => s.amps[id], 3]),
  ];
  const drove = list.some((s) => s.speed !== null);
  const head = ["Time (s)", ...cols.map((c) => c[0]), ...(drove ? ["Robot speed (cm/s)", "Touching something"] : [])];
  const rows = list.map((s) => [s.t.toFixed(3), ...cols.map(([, f, dp]) => f(s)?.toFixed(dp) ?? ""), ...(drove ? [s.speed?.toFixed(1) ?? "", s.touching ? "yes" : "no"] : [])]);
  return ["# Simulated by STEMBuild, not measured on a real robot", head.map(cell).join(","), ...rows.map((r) => r.join(","))].join("\r\n") + "\r\n";
}
