// Component markings: resistor colour bands (IEC 60062) and EIA capacitor codes.

function ohms(value: string): number | null {
  const m = value.trim().match(/^(\d+(?:\.\d+)?)([RrKkMm]?)(\d*)$/);
  if (!m) return null;
  const mult = { "": 1, r: 1, k: 1e3, m: 1e6 }[m[2].toLowerCase()] ?? 1;
  return Number(`${m[1]}${m[3] ? "." + m[3] : ""}`) * mult;
}
const BAND_ORDER = ["black", "brown", "red", "orange", "yellow", "green", "blue", "violet", "grey", "white"];
/** Four-band colour code (2 digits, multiplier, gold 5 %), or null if the value is not a plain resistance. */
export function resistorBands(value: string): string[] | null {
  const v = ohms(value);
  if (v === null || v < 10 || v >= 1e10) return null;
  const exp = Math.floor(Math.log10(v)) - 1;
  const two = Math.round(v / 10 ** exp);
  const digits = String(two).padStart(2, "0");
  return [BAND_ORDER[Number(digits[0])], BAND_ORDER[Number(digits[1])], BAND_ORDER[exp], "gold"];
}
/** EIA three-digit capacitor code in pF ("100n" → "104"). */
export function capCode(value: string): string {
  const m = value.trim().match(/^(\d+(?:\.\d+)?)\s*([pnuµ])F?$/i);
  if (!m) return value;
  const pf = Number(m[1]) * { p: 1, n: 1e3, u: 1e6, "µ": 1e6 }[m[2].toLowerCase() as "p"]!;
  if (pf < 100) return String(Math.round(pf));
  const exp = Math.floor(Math.log10(pf)) - 1;
  return `${Math.round(pf / 10 ** exp)}${exp}`;
}
