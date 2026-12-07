// A printable build sheet for a robot: the parts list, every step with the fixings it uses,
// the wiring table with the reason for each wire, and the Arduino sketch. Opens in a new tab
// ready for the browser's Print (or Save as PDF).

import { billOfMaterials, itemNeeds, type RobotLayout } from "@/lib/parts3d/robot-layout";

export type SheetWire = { from: string; to: string; why: string };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function buildSheetHtml(o: { title: string; summary: string; layout: RobotLayout; names: (id: string) => string; wires: SheetWire[]; code: string }) {
  const bom = billOfMaterials(o.layout, o.wires.length);
  const steps = o.layout.items.map((it, i) => `<li><h3>${i + 1}. ${esc(o.names(it.id))}${it.side === "under" ? " <small>(underneath)</small>" : ""}</h3><p>${esc(it.how)}</p><p class="need">${itemNeeds(it).map((n) => `${n.qty}× ${esc(n.name)}`).join(" · ")}</p></li>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(o.title)} · build sheet</title><style>
body{font:13px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#111;margin:24px auto;max-width:820px;padding:0 16px}
h1{font-size:24px;margin:0 0 4px}h2{font-size:16px;margin:22px 0 8px;border-bottom:2px solid #111;padding-bottom:3px}h3{font-size:14px;margin:0}
table{width:100%;border-collapse:collapse}td,th{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top}th{background:#eee}
ol.steps{padding-left:0;list-style:none}ol.steps li{break-inside:avoid;border:1px solid #ccc;border-radius:4px;padding:8px 10px;margin:0 0 6px}
.need{color:#444;font-size:12px;margin:4px 0 0}pre{font:11px/1.4 ui-monospace,Consolas,monospace;background:#f6f6f6;border:1px solid #ddd;padding:10px;white-space:pre-wrap;break-inside:auto}
.tick{width:16px}.note{font-size:12px;color:#444}@media print{body{margin:0}a{display:none}}
</style></head><body>
<h1>${esc(o.title)}</h1><p>${esc(o.summary)}</p>
<p class="note">From STEMBuild. Check every part against this list before you start. Lift the wheels off the table for the first power-on test. The code is checked by compiling it for the Arduino Uno; your own robot may still need tuning (motor direction, sensor trimmers).</p>
<h2>Parts and fixings</h2><table><tr><th class="tick">✓</th><th>Qty</th><th>Item</th></tr>${bom.map((n) => `<tr><td></td><td>${n.qty}</td><td>${esc(n.name)}</td></tr>`).join("")}</table>
<h2>Build steps</h2><ol class="steps">${steps}</ol>
<h2>Wiring</h2><table><tr><th class="tick">✓</th><th>From</th><th>To</th><th>Why</th></tr>${o.wires.map((w) => `<tr><td></td><td>${esc(w.from)}</td><td>${esc(w.to)}</td><td>${esc(w.why)}</td></tr>`).join("")}</table>
<h2>Arduino sketch</h2><pre>${esc(o.code)}</pre>
<script>window.addEventListener("load",()=>setTimeout(()=>window.print(),300));</script>
</body></html>`;
}

export function openBuildSheet(html: string) {
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const w = window.open(url, "_blank");
  if (w) w.opener = null;
  if (!w) { const a = document.createElement("a"); a.href = url; a.download = "build-sheet.html"; a.click(); }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
