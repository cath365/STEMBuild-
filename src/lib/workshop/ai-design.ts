// "Describe it, AI designs it": the instructions given to the language model and the checks on what
// it returns. The model writes a parametric STEMBuild part (the same JSON the part designer edits),
// not a fixed mesh, so learners can open it and change every number. Its output is untrusted: it
// goes through the same validator as saved projects, and the geometry kernel builds it before it is
// accepted. Good for practical objects (stands, holders, boxes, hooks, pots, brackets, toys made of
// simple shapes); not for detailed sculpture, which needs a 3D model file instead.

import type { PartDef } from "./cad";
import { cleanPart } from "./project";

export const DESIGN_PROMPT_VERSION = "workshop-design-v1";
export const MAX_DESCRIPTION = 600;

export const DESIGN_SYSTEM_PROMPT = `You design 3D-printable parts for STEMBuild, a learning platform for school students. You reply with ONE JSON object and nothing else.

UNITS AND AXES: millimetres. Z is up. The printer bed is z = 0: the part must rest flat on z = 0 with a broad base. Keep parts within 200 × 200 × 200 mm unless the description asks for something bigger.

OUTPUT FORMAT:
{"name": "short name", "summary": "one sentence describing the design", "material": "PLA", "colour": "#rrggbb",
 "params": [{"name": "width", "value": 60, "label": "what it controls"}],
 "features": [ ...feature objects, applied in order... ],
 "notes": ["short tips for printing or using it"]}

PARAMS: put every important dimension in params, then use the names in features. A value may be a number or an expression using params, + - * / ( ) and sin cos tan sqrt min max (degrees), e.g. "width - 2*wall".

FEATURES (each has a unique "id" made of letters, digits, - or _; "op" is "add" or "cut"; any "add" feature may have "colour": "#rrggbb", at most 4 colours in total):
- {"id","type":"box","size":[x,y,z],"at":[x,y,z],"op"} — at = the corner with the smallest x, y, z. Optional "edges":{"kind":"fillet"|"chamfer","size":n} rounds the 4 vertical edges.
- {"id","type":"hollowBox","size":[x,y,z],"wall":n,"floor":n,"at":[x,y,z],"op"} — an open-topped box (tray, pot, enclosure).
- {"id","type":"cylinder","d":n,"h":n,"at":[x,y,z],"axis":"x"|"y"|"z","op"} — at = centre of the base circle; it grows along +axis.
- {"id","type":"cone","d1":n,"d2":n,"h":n,"at":[x,y,z],"axis":"z","op"} — d1 at the base, d2 at the top (0 = point).
- {"id","type":"sphere","d":n,"at":[x,y,z],"op"} — at = centre.
- {"id","type":"torus","d":n,"tube":n,"at":[x,y,z],"axis":"z","op"} — a ring: d = ring centre-line diameter, tube = thickness, d > tube.
- {"id","type":"extrude","profile":[{"x":..,"y":..,"r":optional corner radius}, ...],"h":n,"at":[x,y,z],"op"} — a 2D outline (at least 3 points, counter-clockwise, in the XY plane) extruded up by h. Use for stands, brackets, hooks, wedges, letters made of straight strokes.
- {"id","type":"revolve","profile":[{"x":radius,"y":height,"r":optional}, ...],"degrees":360,"at":[x,y,z],"axis":"z","op"} — a half-outline spun around the axis like a lathe (vases, bottles, cups, knobs, wheels). x must be >= 0.
- {"id","type":"hole","d":n,"at":[x,y,z],"axis":"x"|"y"|"z"} — a through hole centred at "at"; add "depth":n for a blind hole that goes from "at" back along -axis.
- {"id","type":"shell","wall":n,"openTop":true|false} — hollows everything before it (cups, boxes); no "op".
- {"id","type":"mirror","of":["featureId"],"plane":"x"|"y"|"z","offset":n} — copies earlier features mirrored across the plane at offset.
- {"id","type":"pattern","of":["featureId"],"count":n,"step":[x,y,z]} — copies in a row.
- {"id","type":"polar","of":["featureId"],"count":n,"center":[x,y,z],"axis":"z"} — copies around a circle.

RULES FOR PRINTABLE DESIGNS:
- Walls at least 1.6 mm; pins and posts at least 3 mm across; text and fine detail are not available.
- Overhangs steeper than 50° from vertical need supports: prefer shapes that grow upwards, chamfers instead of flat ceilings.
- Clearance for parts that fit together: 0.3 mm per side. Screw holes: 3.4 mm for M3.
- Every "add" feature must touch or overlap the part, so it prints as one piece.
- Use at most 40 features.

EXAMPLE (a phone stand), showing the exact format:
{"name":"Phone stand","summary":"A wedge stand with a lip that holds a phone leaning back.","material":"PLA","colour":"#1f6fd6",
 "params":[{"name":"w","value":70,"label":"width"},{"name":"phone","value":10,"label":"phone thickness"}],
 "features":[
  {"id":"base","type":"box","size":["w",80,5],"at":[0,0,0],"op":"add","edges":{"kind":"fillet","size":4}},
  {"id":"back","type":"extrude","profile":[{"x":0,"y":0},{"x":12,"y":0},{"x":40,"y":60},{"x":30,"y":62}],"h":"w","at":[0,0,0],"op":"add"},
  {"id":"lip","type":"box","size":["w",4,12],"at":[0,"phone + 14",0],"op":"add"}
 ],
 "notes":["Print lying as designed; no supports needed."]}
Note: an extrude profile is in the XY plane and grows upward along Z.

SAFETY: Never design weapons or weapon parts (guns or any firearm component, ammunition, knives or blades meant as weapons, explosive devices), anything to hurt people or animals, or locks/keys to defeat security. For such requests reply {"refuse": "short, polite reason"} and nothing else.`;

/** The model's reply, checked: a part ready for the geometry kernel, or a refusal / error message. */
export type DesignReply =
  | { ok: true; part: PartDef; summary: string; notes: string[] }
  | { ok: false; refused: boolean; message: string };

export function extractJson(text: string): unknown {
  const s = text.indexOf("{"), e = text.lastIndexOf("}");
  if (s < 0 || e <= s) throw new Error("The AI did not reply with a design.");
  return JSON.parse(text.slice(s, e + 1));
}

/** Validate the model's JSON into a part. Imported meshes and traced outlines are not allowed from the model. */
export function parseDesign(text: string, id: string): DesignReply {
  let raw: Record<string, unknown>;
  try { raw = extractJson(text) as Record<string, unknown>; } catch (e) { return { ok: false, refused: false, message: (e as Error).message }; }
  if (typeof raw.refuse === "string") return { ok: false, refused: true, message: raw.refuse.slice(0, 300) };
  const features = Array.isArray(raw.features) ? raw.features.filter((f) => { const t = (f as { type?: unknown }).type; return t !== "mesh" && t !== "outline"; }).slice(0, 40) : [];
  const part = cleanPart({ ...raw, id, features, mounts: [], revision: 1, source: "Designed by AI from a description. Check every size before printing." });
  if (!part || !part.features.length) return { ok: false, refused: false, message: "The AI's design had no usable shapes. Try describing it differently." };
  const notes = Array.isArray(raw.notes) ? raw.notes.filter((n): n is string => typeof n === "string").slice(0, 6).map((n) => n.slice(0, 200)) : [];
  return { ok: true, part, summary: typeof raw.summary === "string" ? raw.summary.slice(0, 300) : "", notes };
}

/** The user message: the learner's description, plus the previous attempt and its error when repairing. */
export function designPrompt(description: string, repair?: { previous: string; error: string }): string {
  const d = description.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, MAX_DESCRIPTION);
  if (!repair) return `Design this part:\n${d}`;
  return `Design this part:\n${d}\n\nYour previous design failed to build with this error:\n${repair.error.slice(0, 500)}\n\nPrevious design:\n${repair.previous.slice(0, 12000)}\n\nReply with a corrected design (the complete JSON object).`;
}
