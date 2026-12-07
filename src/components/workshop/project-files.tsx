"use client";

// Project files: every file this project can produce, listed where it can be seen (not hidden in a
// menu): the project file itself, each part as STL and 3MF for a slicer, its 2D drawing (SVG), and the
// G-code made in the 3D print tab. Sizes are the real byte counts of the files that will be saved.

import { partDrawing } from "@/lib/workshop/drawing";
import type { EvalResult, PartDef } from "@/lib/workshop/cad";
import { toBinaryStl, toThreeMf } from "@/lib/workshop/mesh-export";
import type { WorkshopProject } from "@/lib/workshop/project";

export type GcodeFile = { name: string; text: string; printer: string; at: number };

const safe = (s: string) => s.replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60) || "part";
const kb = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`);
const save = (data: BlobPart, type: string, name: string) => {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

type Props = {
  project: WorkshopProject;
  meshes: Record<string, { result?: EvalResult; error?: string }>;
  gcodes: GcodeFile[];
  onSaveProject: () => void;
  onLog: (text: string) => void;
};

export function ProjectFiles({ project, meshes, gcodes, onSaveProject, onLog }: Props) {
  const projectBytes = new TextEncoder().encode(JSON.stringify(project, null, 1)).length;
  const row = (part: PartDef) => {
    const r = meshes[part.id]?.result, err = meshes[part.id]?.error;
    const tris = r ? r.mesh.indices.length / 3 : 0;
    const base = `${safe(part.name)}_rev${part.revision}`;
    const size = r ? r.bbox.max.map((v, i) => v - r.bbox.min[i]).map((v) => v.toFixed(1)).join(" × ") : "";
    return <li key={part.id} className="ws-file-part" data-testid={`files-part-${part.id}`}>
      <div><b>{part.name}</b> <small>rev {part.revision}{size ? ` · ${size} mm` : ""}</small></div>
      {r ? <div className="ws-file-buttons">
        <button type="button" onClick={() => { save(toBinaryStl(r.mesh, part.name) as BlobPart, "model/stl", `${base}.stl`); onLog(`Saved ${base}.stl`); }} title="For any slicer (Cura, PrusaSlicer, Bambu Studio, OrcaSlicer)">STL <small>{kb(84 + tris * 50)}</small></button>
        <button type="button" onClick={() => { const d = toThreeMf(r.mesh, part.name); save(d as BlobPart, "model/3mf", `${base}.3mf`); onLog(`Saved ${base}.3mf`); }} title="Keeps millimetres; opens in every modern slicer">3MF</button>
        <button type="button" onClick={() => { const d = partDrawing(r.mesh, { name: part.name, material: part.material, revision: part.revision, project: project.name }); save(d.svg, "image/svg+xml", `${base}_drawing.svg`); onLog(`Saved ${base}_drawing.svg (${d.scale})`); }} title="Front, top and side views with sizes (A4)">Drawing SVG</button>
      </div> : <small className={err ? "pcb-bad" : "pcb-muted"}>{err ? `Cannot build: ${err}` : "Building…"}</small>}
    </li>;
  };
  return <section className="ws-files" aria-label="Project files" data-testid="project-files">
    <h3>Project files</h3>
    <ul>
      <li className="ws-file-part"><div><b>{safe(project.name)}.stembuild-workshop.json</b> <small>project · {kb(projectBytes)}</small></div>
        <div className="ws-file-buttons"><button type="button" onClick={onSaveProject} data-testid="files-save-project">Save</button></div></li>
      {project.parts.map(row)}
      {gcodes.map((g) => <li key={g.at} className="ws-file-part"><div><b>{g.name}</b> <small>G-code for {g.printer} · {kb(g.text.length)}</small></div>
        <div className="ws-file-buttons"><button type="button" onClick={() => { save(g.text, "text/plain", g.name); onLog(`Saved ${g.name}`); }}>Save</button></div></li>)}
    </ul>
    {!project.parts.length ? <p className="pcb-muted">No parts yet: design one (Design part) or add a ready-made design, and its STL, 3MF and drawing appear here.</p> : null}
    {!gcodes.length && project.parts.length ? <p className="pcb-muted">G-code appears here after you slice a part in 3D print.</p> : null}
  </section>;
}
