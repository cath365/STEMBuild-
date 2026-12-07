import { test } from "node:test";
import assert from "node:assert/strict";
import { hexToImage, uploadImage, UNO_FLASH_FOR_SKETCH, type Transport } from "../../src/lib/arduino-upload";

/** A simulated Uno running Optiboot (STK500 v1), byte for byte. */
class MockOptiboot implements Transport {
  flash = new Uint8Array(32768).fill(0xff);
  private out: number[] = [];
  private addr = 0;
  inBootloader = false;
  progmode = false;
  left = false;
  constructor(private opts: { signature?: number[]; silent?: boolean; corruptAt?: number; junk?: boolean } = {}) {}
  async reset() { this.inBootloader = !this.opts.silent; if (this.opts.junk) this.out.push(0x00, 0xfe, 0x41); }
  flush() { this.out = []; }
  async close() {}
  async read(n: number) {
    if (this.out.length < n) throw new Error("Timed out waiting for the board.");
    return new Uint8Array(this.out.splice(0, n));
  }
  async write(b: Uint8Array) {
    if (!this.inBootloader) return;
    const ok = (data: number[] = []) => this.out.push(0x14, ...data, 0x10);
    assert.equal(b[b.length - 1], 0x20, "every command ends with CRC_EOP");
    switch (b[0]) {
      case 0x30: ok(); break;
      case 0x75: ok(this.opts.signature ?? [0x1e, 0x95, 0x0f]); break;
      case 0x50: this.progmode = true; ok(); break;
      case 0x51: this.progmode = false; this.left = true; ok(); break;
      case 0x55: this.addr = (b[1] | (b[2] << 8)) * 2; ok(); break;
      case 0x64: {
        assert.ok(this.progmode, "programming before ENTER_PROGMODE");
        const len = (b[1] << 8) | b[2];
        assert.equal(b[3], 0x46, "flash memory type");
        this.flash.set(b.subarray(4, 4 + len), this.addr);
        if (this.opts.corruptAt !== undefined && this.opts.corruptAt >= this.addr && this.opts.corruptAt < this.addr + len) this.flash[this.opts.corruptAt] ^= 0x01;
        ok(); break;
      }
      case 0x74: { const len = (b[1] << 8) | b[2]; ok([...this.flash.subarray(this.addr, this.addr + len)]); break; }
      default: throw new Error(`unexpected command 0x${b[0].toString(16)}`);
    }
  }
}

/** Intel HEX for `data` at address 0, 16 bytes per record, with correct checksums. */
function makeHex(data: number[]) {
  const lines: string[] = [];
  for (let a = 0; a < data.length; a += 16) {
    const chunk = data.slice(a, a + 16);
    const rec = [chunk.length, (a >> 8) & 0xff, a & 0xff, 0, ...chunk];
    const sum = (0x100 - (rec.reduce((s, x) => s + x, 0) & 0xff)) & 0xff;
    lines.push(":" + [...rec, sum].map((x) => x.toString(16).padStart(2, "0").toUpperCase()).join(""));
  }
  return lines.join("\n") + "\n:00000001FF\n";
}
const program = Array.from({ length: 1000 }, (_, i) => (i * 7 + 3) & 0xff);   // 1000 bytes: 8 pages, the last one partial

test("Intel HEX: parsed to a flash image; a bad checksum is refused", () => {
  const { image, length } = hexToImage(makeHex(program));
  assert.equal(length, 1000);
  assert.deepEqual([...image.subarray(0, 1000)], program);
  assert.equal(image[1000], 0xff);
  assert.throws(() => hexToImage(":0400000001020304F0\n"), /checksum/);
});

test("upload: every page is written, read back and verified, then the sketch starts", async () => {
  const board = new MockOptiboot({ junk: true });
  const stages: string[] = [];
  const n = await uploadImage(board, makeHex(program), (p) => stages.push(p.stage));
  assert.equal(n, 1000);
  assert.deepEqual([...board.flash.subarray(0, 1000)], program);
  assert.ok(board.flash.subarray(1000, 1024).every((b) => b === 0xff), "the partial last page is padded with 0xFF");
  assert.ok(board.left, "left programming mode so the sketch runs");
  for (const s of ["reset", "sync", "write", "verify", "done"]) assert.ok(stages.includes(s), s);
});

test("upload refuses the wrong chip, a missing bootloader, and a program that does not fit", async () => {
  await assert.rejects(uploadImage(new MockOptiboot({ signature: [0x1e, 0x98, 0x01] }), makeHex(program)), /not an ATmega328P.*1e 98 01/);
  await assert.rejects(uploadImage(new MockOptiboot({ silent: true }), makeHex(program)), /No answer from the board's bootloader/);
  const big = makeHex(Array.from({ length: UNO_FLASH_FOR_SKETCH + 16 }, () => 0x00));
  await assert.rejects(uploadImage(new MockOptiboot(), big), /an Uno has room for 32256/);
});

test("a flash byte that comes back different is caught by verification", async () => {
  await assert.rejects(uploadImage(new MockOptiboot({ corruptAt: 517 }), makeHex(program)), /Verification failed at address 0x205/);
});
