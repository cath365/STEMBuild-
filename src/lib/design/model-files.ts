import { triangleNormal, type Mesh } from "@/lib/design/mesh";

/** Largest model file accepted in the browser. */
export const MAX_MODEL_BYTES = 60 * 1024 * 1024;

export type ImportedModel = { name: string; mesh: Mesh; unitNote?: string };

// ---------- STL ----------

export function writeStl(mesh: Mesh, name = "stembuild-part"): Uint8Array {
  const count = mesh.triangles.length / 9;
  const buffer = new ArrayBuffer(84 + count * 50);
  const view = new DataView(buffer);
  const header = `STEMBuild Design Studio: ${name} (millimetres)`.slice(0, 80);
  for (let i = 0; i < header.length; i++) view.setUint8(i, header.charCodeAt(i) & 0x7f);
  view.setUint32(80, count, true);
  let o = 84;
  for (let i = 0; i < mesh.triangles.length; i += 9) {
    const { n } = triangleNormal(mesh.triangles, i);
    for (const value of n) { view.setFloat32(o, value, true); o += 4; }
    for (let k = 0; k < 9; k++) { view.setFloat32(o, mesh.triangles[i + k], true); o += 4; }
    view.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buffer);
}

export function parseStl(bytes: Uint8Array): Mesh {
  if (bytes.length >= 84) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const count = view.getUint32(80, true);
    if (84 + count * 50 === bytes.length) {
      const t = new Float32Array(count * 9);
      let o = 84;
      for (let i = 0; i < count; i++) {
        o += 12;
        for (let k = 0; k < 9; k++) { t[i * 9 + k] = view.getFloat32(o, true); o += 4; }
        o += 2;
      }
      return { triangles: t };
    }
  }
  const text = new TextDecoder().decode(bytes);
  if (!/^\s*solid/i.test(text) || !/vertex/i.test(text)) throw new Error("This STL file could not be read. Export it again as a binary or ASCII STL.");
  const values: number[] = [];
  const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) values.push(Number(m[1]), Number(m[2]), Number(m[3]));
  if (values.length % 9 !== 0 || values.some((n) => !Number.isFinite(n))) throw new Error("This STL file is damaged: its triangles are incomplete.");
  return { triangles: new Float32Array(values) };
}

// ---------- OBJ ----------

export function parseObj(text: string): Mesh {
  const verts: number[][] = [];
  const out: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("v ")) {
      const [, x, y, z] = line.split(/\s+/).map(Number);
      verts.push([x, y, z]);
    } else if (line.startsWith("f ")) {
      const ids = line.slice(2).trim().split(/\s+/).map((token) => {
        const n = parseInt(token.split("/")[0], 10);
        return n < 0 ? verts.length + n : n - 1;
      });
      for (let k = 1; k + 1 < ids.length; k++) {
        for (const id of [ids[0], ids[k], ids[k + 1]]) {
          const p = verts[id];
          if (!p) throw new Error("This OBJ file refers to a point that does not exist.");
          out.push(p[0], p[1], p[2]);
        }
      }
    }
  }
  if (!out.length) throw new Error("No faces were found in this OBJ file.");
  return { triangles: new Float32Array(out) };
}

// ---------- ZIP (for 3MF) ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  return table;
})();

export function crc32(data: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A minimal ZIP writer using "stored" (uncompressed) entries. */
export function writeZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = enc.encode(file.name);
    const crc = crc32(file.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(8, 0, true);
    local.setUint32(14, crc, true); local.setUint32(18, file.data.length, true); local.setUint32(22, file.data.length, true);
    local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, file.data);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true);
    entry.setUint32(16, crc, true); entry.setUint32(20, file.data.length, true); entry.setUint32(24, file.data.length, true);
    entry.setUint16(28, name.length, true); entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + file.data.length;
  }
  const centralSize = central.reduce((n, p) => n + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const result = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of all) { result.set(p, o); o += p.length; }
  return result;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") throw new Error("This browser cannot open compressed 3MF files. Export the model as STL instead.");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Read every file in a ZIP archive (stored or deflate). */
export async function readZip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (view.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("This file is not a valid 3MF/ZIP archive.");
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error("This 3MF archive is damaged.");
    const method = view.getUint16(p + 10, true);
    const compressed = view.getUint32(p + 20, true);
    const nameLength = view.getUint16(p + 28, true), extra = view.getUint16(p + 30, true), comment = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLength));
    const localName = view.getUint16(localOffset + 26, true), localExtra = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + localName + localExtra;
    const raw = bytes.subarray(start, start + compressed);
    if (method === 0) files.set(name, raw);
    else if (method === 8) files.set(name, await inflateRaw(raw));
    p += 46 + nameLength + extra + comment;
  }
  return files;
}

// ---------- 3MF ----------

const UNIT_TO_MM: Record<string, number> = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };

export function write3mf(mesh: Mesh, name = "STEMBuild part"): Uint8Array {
  const enc = new TextEncoder();
  const index = new Map<string, number>();
  const vertices: string[] = [];
  const triangles: string[] = [];
  const t = mesh.triangles;
  const vid = (i: number) => {
    const key = `${t[i].toFixed(4)} ${t[i + 1].toFixed(4)} ${t[i + 2].toFixed(4)}`;
    let id = index.get(key);
    if (id === undefined) { id = vertices.length; index.set(key, id); vertices.push(`<vertex x="${t[i].toFixed(4)}" y="${t[i + 1].toFixed(4)}" z="${t[i + 2].toFixed(4)}"/>`); }
    return id;
  };
  for (let i = 0; i < t.length; i += 9) {
    const a = vid(i), b = vid(i + 3), c = vid(i + 6);
    if (a !== b && b !== c && a !== c) triangles.push(`<triangle v1="${a}" v2="${b}" v3="${c}"/>`);
  }
  const safeName = name.replace(/[<>&"]/g, "");
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">${safeName}</metadata><metadata name="Application">STEMBuild Design Studio</metadata><resources><object id="1" type="model" name="${safeName}"><mesh><vertices>${vertices.join("")}</vertices><triangles>${triangles.join("")}</triangles></mesh></object></resources><build><item objectid="1"/></build></model>`;
  return writeZip([
    { name: "[Content_Types].xml", data: enc.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`) },
    { name: "_rels/.rels", data: enc.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`) },
    { name: "3D/3dmodel.model", data: enc.encode(model) },
  ]);
}

function attr(tag: string, name: string) {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return m ? m[1] : null;
}

/** Read the meshes of a 3MF model (all objects placed on the build plate, transforms applied). */
export function parse3mfModel(xml: string): { mesh: Mesh; unit: string } {
  const unit = attr(/<model\b[^>]*>/.exec(xml)?.[0] ?? "", "unit") ?? "millimeter";
  const k = UNIT_TO_MM[unit] ?? 1;
  const objects = new Map<string, number[]>();
  const objectRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/g;
  for (let m = objectRe.exec(xml); m; m = objectRe.exec(xml)) {
    const id = attr(m[1], "id") ?? "";
    const verts: number[][] = [];
    const vRe = /<vertex\b[^>]*\/>/g;
    for (let v = vRe.exec(m[2]); v; v = vRe.exec(m[2])) verts.push([Number(attr(v[0], "x")), Number(attr(v[0], "y")), Number(attr(v[0], "z"))]);
    const tris: number[] = [];
    const tRe = /<triangle\b[^>]*\/>/g;
    for (let t = tRe.exec(m[2]); t; t = tRe.exec(m[2])) {
      for (const key of ["v1", "v2", "v3"]) { const p = verts[Number(attr(t[0], key))]; if (p) tris.push(...p); }
    }
    objects.set(id, tris);
  }
  const items = [...xml.matchAll(/<item\b[^>]*\/?>/g)].map((m) => m[0]);
  const used = items.length ? items : [...objects.keys()].map((id) => `<item objectid="${id}"/>`);
  const out: number[] = [];
  for (const item of used) {
    const tris = objects.get(attr(item, "objectid") ?? "") ?? [];
    const transform = attr(item, "transform")?.trim().split(/\s+/).map(Number);
    for (let i = 0; i < tris.length; i += 3) {
      let [x, y, z] = [tris[i], tris[i + 1], tris[i + 2]];
      if (transform?.length === 12) {
        const m = transform;
        [x, y, z] = [x * m[0] + y * m[3] + z * m[6] + m[9], x * m[1] + y * m[4] + z * m[7] + m[10], x * m[2] + y * m[5] + z * m[8] + m[11]];
      }
      out.push(x * k, y * k, z * k);
    }
  }
  if (!out.length) throw new Error("No printable mesh was found in this 3MF file.");
  return { mesh: { triangles: new Float32Array(out) }, unit };
}

export async function importModelFile(name: string, bytes: Uint8Array): Promise<ImportedModel> {
  if (bytes.length > MAX_MODEL_BYTES) throw new Error("This file is larger than 60 MB. Simplify the model or export it with fewer triangles.");
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "stl") return { name, mesh: parseStl(bytes) };
  if (ext === "obj") return { name, mesh: parseObj(new TextDecoder().decode(bytes)), unitNote: "OBJ files do not store units. STEMBuild assumes millimetres; check the size below." };
  if (ext === "3mf") {
    const files = await readZip(bytes);
    const modelEntry = [...files.entries()].find(([path]) => /\.model$/i.test(path));
    if (!modelEntry) throw new Error("This 3MF file has no 3D model inside.");
    const { mesh, unit } = parse3mfModel(new TextDecoder().decode(modelEntry[1]));
    return { name, mesh, unitNote: unit !== "millimeter" ? `Converted from ${unit}s to millimetres.` : undefined };
  }
  if (ext === "step" || ext === "stp" || ext === "f3d" || ext === "sldprt") throw new Error("CAD source files (STEP, Fusion, SolidWorks) cannot be opened here. Export the part as STL or 3MF from your CAD program first.");
  throw new Error("Choose an STL, OBJ or 3MF file.");
}
