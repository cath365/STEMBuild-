// A small single-stroke font for silkscreen text. Gerber silkscreen is drawn with a round pen, so
// text must be line strokes, not filled outlines. Glyphs sit on a 4 × 6 grid (y down); each
// polyline is a list of two-digit "xy" points. Lower-case is drawn as capitals.

const G: Record<string, string> = {
  A: "06 20 46|13 33", B: "06 00 30 41 42 33 03|33 44 45 36 06", C: "41 30 10 01 05 16 36 45", D: "00 30 41 45 36 06 00", E: "40 00 06 46|03 33",
  F: "40 00 06|03 33", G: "41 30 10 01 05 16 36 45 43 23", H: "00 06|40 46|03 43", I: "10 30|20 26|16 36", J: "40 45 36 16 05",
  K: "00 06|40 03|12 46", L: "00 06 46", M: "06 00 23 40 46", N: "06 00 46 40", O: "10 30 41 45 36 16 05 01 10", P: "06 00 30 41 42 33 03",
  Q: "10 30 41 45 36 16 05 01 10|24 46", R: "06 00 30 41 42 33 03|23 46", S: "41 30 10 01 02 13 33 44 45 36 16 05", T: "00 40|20 26",
  U: "00 05 16 36 45 40", V: "00 26 40", W: "00 16 23 36 40", X: "00 46|40 06", Y: "00 23 40|23 26", Z: "00 40 06 46",
  "0": "10 30 41 45 36 16 05 01 10|14 32", "1": "11 20 26|16 36", "2": "01 10 30 41 42 06 46", "3": "01 10 30 41 42 33 13|33 44 45 36 16 05",
  "4": "30 04 44|30 36", "5": "40 00 02 32 43 45 36 16 05", "6": "41 30 10 01 05 16 36 45 44 33 13 04", "7": "00 40 16",
  "8": "10 30 41 42 33 13 02 01 10|13 04 05 16 36 45 44 33", "9": "42 33 13 02 01 10 30 41 45 36 16 05",
  "-": "03 43", "+": "03 43|21 25", ".": "26 25", ",": "25 16", "/": "06 40", "(": "30 11 15 36", ")": "10 31 35 16", ":": "21 22|24 25",
  "_": "06 46", "#": "10 16|30 36|02 42|04 44", "=": "02 42|04 44", "%": "00 01|06 40|45 46", "'": "20 21", "!": "20 24|25 26",
  "?": "01 10 30 41 42 23 24|25 26", ">": "01 43 05", "<": "41 03 45", "*": "13 33|22 24|12 34|32 14", " ": "",
};
const GLYPHS: Record<string, [number, number][][]> = Object.fromEntries(Object.entries(G).map(([k, v]) => [k, v ? v.split("|").map((s) => s.split(" ").map((p) => [Number(p[0]), Number(p[1])] as [number, number])) : []]));

export const supportedChar = (c: string) => c.toUpperCase() in GLYPHS;
/** Text width in mm for a given cap height. */
export const textWidth = (text: string, size: number) => (text.length ? (text.length * 6 - 2) * (size / 6) : 0);
export const strokeWidthFor = (size: number, min = 0.15) => Math.max(min, Math.round((size / 8) * 100) / 100);

/**
 * Polylines (board mm) for `text` centred on (x, y), cap height `size`, rotated `rot` degrees.
 * `mirror` flips it for the bottom silkscreen, so it reads correctly when the board is turned over.
 */
export function textStrokes(text: string, x: number, y: number, size: number, rot = 0, mirror = false): { x: number; y: number }[][] {
  const u = size / 6, w = textWidth(text, size);
  const r = (rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const out: { x: number; y: number }[][] = [];
  [...text.toUpperCase()].forEach((ch, i) => {
    const glyph = GLYPHS[ch] ?? GLYPHS["?"];
    for (const line of glyph) out.push(line.map(([gx, gy]) => {
      let lx = i * 6 * u + gx * u - w / 2;
      const ly = gy * u - size / 2;
      if (mirror) lx = -lx;
      return { x: x + lx * c - ly * s, y: y + lx * s + ly * c };
    }));
  });
  return out;
}
