// Mesh export: binary STL (80-byte header, triangle count, 50 bytes per triangle, little-endian).

import { zip } from "@/lib/zip";
import type { MeshData } from "./cad";

export function toBinaryStl(mesh: MeshData, name = "STEMBuild part"): Uint8Array {
  const n = mesh.indices.length / 3;
  const out = new Uint8Array(84 + n * 50);
  const dv = new DataView(out.buffer);
  const header = new TextEncoder().encode(`STEMBuild ${name}`.slice(0, 79));
  out.set(header, 0);
  dv.setUint32(80, n, true);
  const p = mesh.positions;
  for (let t = 0; t < n; t++) {
    const a = mesh.indices[t * 3] * 3, b = mesh.indices[t * 3 + 1] * 3, c = mesh.indices[t * 3 + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const o = 84 + t * 50;
    [nx, ny, nz, p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], p[c], p[c + 1], p[c + 2]].forEach((v, i) => dv.setFloat32(o + i * 4, v, true));
    dv.setUint16(o + 48, 0, true);
  }
  return out;
}

/** 3MF (3D Manufacturing Format): a ZIP with the model in millimetres; most slicers open it. */
export function toThreeMf(mesh: MeshData, name = "STEMBuild part"): Uint8Array {
  const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]!);
  const p = mesh.positions, idx = mesh.indices;
  const verts: string[] = [], tris: string[] = [];
  for (let i = 0; i < p.length; i += 3) verts.push(`<vertex x="${+p[i].toFixed(4)}" y="${+p[i + 1].toFixed(4)}" z="${+p[i + 2].toFixed(4)}"/>`);
  for (let i = 0; i < idx.length; i += 3) tris.push(`<triangle v1="${idx[i]}" v2="${idx[i + 1]}" v3="${idx[i + 2]}"/>`);
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
 <metadata name="Title">${esc(name)}</metadata>
 <metadata name="Application">STEMBuild 3D Engineering Workshop</metadata>
 <resources><object id="1" type="model" name="${esc(name)}"><mesh><vertices>${verts.join("")}</vertices><triangles>${tris.join("")}</triangles></mesh></object></resources>
 <build><item objectid="1"/></build>
</model>`;
  return zip([
    { name: "[Content_Types].xml", content: `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>` },
    { name: "_rels/.rels", content: `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>` },
    { name: "3D/3dmodel.model", content: model },
  ]);
}
