// Minimal ZIP (stored, no compression) writer and reader: PCB fabrication bundles and offline packs.
// Only "stored" entries are read, which is all STEMBuild writes; anything else is refused.

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function zip(files: { name: string; content: string | Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [], central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.content === "string" ? enc.encode(f.content) : f.content, crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
    h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, b) => s + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((s, b) => s + b.length, 0));
  let p = 0;
  for (const b of all) { out.set(b, p); p += b.length; }
  return out;
}

/**
 * Read a ZIP from other programs (3MF files from CAD tools and slicers): stored or deflate entries,
 * using the platform's DecompressionStream. Every CRC is checked, and output is capped so a small
 * hostile file cannot expand to fill memory.
 */
export async function unzipAny(bytes: Uint8Array, limits = { entry: 150 * 2 ** 20, total: 300 * 2 ** 20 }): Promise<{ name: string; data: Uint8Array }[]> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("Not a ZIP file.");
  const count = dv.getUint16(end + 10, true);
  let off = dv.getUint32(end + 16, true), total = 0;
  const dec = new TextDecoder();
  const out: { name: string; data: Uint8Array }[] = [];
  for (let k = 0; k < count; k++) {
    if (off + 46 > bytes.length || dv.getUint32(off, true) !== 0x02014b50) throw new Error("The ZIP file is damaged.");
    const method = dv.getUint16(off + 10, true), crc = dv.getUint32(off + 16, true), size = dv.getUint32(off + 20, true), raw = dv.getUint32(off + 24, true);
    const nlen = dv.getUint16(off + 28, true), xlen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true), local = dv.getUint32(off + 42, true);
    const name = dec.decode(bytes.subarray(off + 46, off + 46 + nlen));
    off += 46 + nlen + xlen + clen;
    if (name.endsWith("/")) continue;
    if (method !== 0 && method !== 8) throw new Error(`${name} uses a ZIP compression method (${method}) that cannot be read.`);
    if (raw > limits.entry || total + raw > limits.total) throw new Error("The file expands to more than this importer accepts.");
    const lnl = dv.getUint16(local + 26, true), lxl = dv.getUint16(local + 28, true);
    const start = local + 30 + lnl + lxl;
    if (start + size > bytes.length) throw new Error("The ZIP file is damaged (truncated).");
    const packed = bytes.slice(start, start + size);
    let data: Uint8Array;
    if (method === 0) data = packed;
    else {
      const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      const reader = stream.getReader();
      const chunks: Uint8Array[] = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.length;
        if (got > raw || got > limits.entry) { await reader.cancel(); throw new Error(`${name} is larger than its ZIP header says: refused.`); }
        chunks.push(value);
      }
      data = new Uint8Array(got);
      let p = 0;
      for (const c of chunks) { data.set(c, p); p += c.length; }
    }
    if (data.length !== raw) throw new Error(`The ZIP file is damaged (${name} has the wrong size).`);
    if (crc32(data) !== crc) throw new Error(`The ZIP file is damaged (${name} fails its checksum).`);
    total += data.length;
    out.push({ name, data });
  }
  return out;
}

/** Read a stored (uncompressed) ZIP written by `zip()`. Checks every CRC; refuses compressed entries. */
export function unzip(bytes: Uint8Array): { name: string; data: Uint8Array }[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error("Not a ZIP file.");
  const count = dv.getUint16(end + 10, true);
  let off = dv.getUint32(end + 16, true);
  const dec = new TextDecoder();
  const out: { name: string; data: Uint8Array }[] = [];
  for (let k = 0; k < count; k++) {
    if (off + 46 > bytes.length || dv.getUint32(off, true) !== 0x02014b50) throw new Error("The ZIP file is damaged.");
    const method = dv.getUint16(off + 10, true), crc = dv.getUint32(off + 16, true), size = dv.getUint32(off + 20, true), raw = dv.getUint32(off + 24, true);
    const nlen = dv.getUint16(off + 28, true), xlen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true), local = dv.getUint32(off + 42, true);
    if (method !== 0 || size !== raw) throw new Error("This ZIP uses compression; only STEMBuild's own files can be read.");
    const name = dec.decode(bytes.subarray(off + 46, off + 46 + nlen));
    const lnl = dv.getUint16(local + 26, true), lxl = dv.getUint16(local + 28, true);
    const start = local + 30 + lnl + lxl;
    if (start + size > bytes.length) throw new Error("The ZIP file is damaged (truncated).");
    const data = bytes.subarray(start, start + size);
    if (crc32(data) !== crc) throw new Error(`The ZIP file is damaged (${name} fails its checksum).`);
    out.push({ name, data });
    off += 46 + nlen + xlen + clen;
  }
  return out;
}
