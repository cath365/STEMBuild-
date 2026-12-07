"use client";

// "Make a 2D drawing" of the selected part: opens the A4 drawing sheet (front, top and side views with
// overall sizes) to print or save as an SVG file for other CAD programs and laser cutters.

import { partDrawing } from "@/lib/workshop/drawing";
import type { MeshData, PartDef } from "@/lib/workshop/cad";
import { DRAWING_NOTE } from "@/lib/workshop/tasks";


export function DrawingButton({ part, mesh, projectName, onMade }: { part: PartDef; mesh: MeshData | undefined; projectName: string; onMade: (msg: string, note: string) => void }) {
  const make = () => {
    if (!mesh) return;
    const d = partDrawing(mesh, { name: part.name, material: part.material, revision: part.revision, project: projectName });
    const file = `${part.name.replace(/[^\w-]+/g, "-").slice(0, 40) || "part"}-drawing.svg`;
    const url = URL.createObjectURL(new Blob([d.svg], { type: "image/svg+xml" }));
    const w = window.open("", "_blank", "width=1100,height=820");
    if (w) {
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Drawing: ${part.name.replace(/</g, "&lt;")}</title><style>@page{size:A4 landscape;margin:0}body{margin:0;background:#888}.bar{padding:8px;background:#222;color:#fff;font-family:Arial}.bar a,.bar button{margin-right:8px}svg{display:block;margin:12px auto;background:#fff;width:min(96vw,1100px);height:auto}@media print{.bar{display:none}body{background:#fff}svg{margin:0;width:297mm;height:210mm}}</style></head><body><div class="bar"><button onclick="print()">Print</button><a href="${url}" download="${file}" style="color:#9cf">Download SVG</a> Scale ${d.scale} on A4</div>${d.svg}</body></html>`);
      w.document.close();
    } else {
      const a = document.createElement("a"); a.href = url; a.download = file; a.click();
    }
    onMade(`2D drawing of ${part.name} made at ${d.scale}: ${d.size[0]} × ${d.size[1]} × ${d.size[2]} mm overall, ${d.edges} lines.`, `${DRAWING_NOTE} ${part.name}`);
  };
  return <button type="button" className="btn" disabled={!mesh} onClick={make} data-testid="make-drawing" title={mesh ? "Front, top and side views with sizes, on an A4 sheet" : "Wait for the part to build"}>Make 2D drawing</button>;
}
