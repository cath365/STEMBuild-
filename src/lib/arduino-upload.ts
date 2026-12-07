// Upload a compiled sketch to a real Arduino Uno over USB from the browser (Web Serial: Chrome or
// Edge on a computer). Speaks STK500 v1, the protocol of the Uno's Optiboot bootloader (and of the
// Arduino IDE's avrdude -c arduino): reset the board through DTR, sync, check the chip signature,
// write the flash in 128-byte pages, read every page back to verify, then leave programming mode so
// the sketch starts. Nothing touches hardware without a click, and the browser's own port chooser
// asks the user to pick the board every time.

export const UNO_FLASH_FOR_SKETCH = 32256;     // 32 KB minus Optiboot's 512 bytes
const PAGE = 128;                               // ATmega328P flash page, bytes
const ATMEGA328P = [0x1e, 0x95, 0x0f];
const STK_OK = 0x10, STK_INSYNC = 0x14, CRC_EOP = 0x20;

/** USB vendors on Uno-compatible boards: Arduino, its second ID, WCH CH340, FTDI, Silicon Labs CP210x. */
export const UNO_USB_VENDORS = [0x2341, 0x2a03, 0x1a86, 0x0403, 0x10c4];

/** Intel HEX → flash image (0xFF where nothing is written) and the program length in bytes. */
export function hexToImage(hex: string): { image: Uint8Array; length: number } {
  const image = new Uint8Array(32768).fill(0xff);
  let upper = 0, length = 0;
  for (const raw of hex.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith(":")) continue;
    const bytes = line.slice(1).match(/../g)!.map((b) => parseInt(b, 16));
    const sum = bytes.reduce((s, b) => (s + b) & 0xff, 0);
    if (sum !== 0) throw new Error("The compiled program is corrupt (Intel HEX checksum error).");
    const [count, hi, lo, type] = bytes;
    if (type === 0x01) break;
    if (type === 0x04) { upper = ((bytes[4] << 8) | bytes[5]) << 16; continue; }
    if (type !== 0x00) continue;
    const base = upper + ((hi << 8) | lo);
    for (let i = 0; i < count; i++) {
      if (base + i >= image.length) throw new Error("The program does not fit in an ATmega328P.");
      image[base + i] = bytes[4 + i];
    }
    length = Math.max(length, base + count);
  }
  return { image, length };
}

/** Byte channel to the board: a real Web Serial port, or a simulated bootloader in tests. */
export type Transport = {
  write(bytes: Uint8Array): Promise<void>;
  /** Exactly `n` bytes, or throws after `timeoutMs`. */
  read(n: number, timeoutMs: number): Promise<Uint8Array>;
  /** Throw away anything already received. */
  flush(): void;
  /** Pulse DTR/RTS to reset the board into its bootloader (the Uno's auto-reset capacitor). */
  reset(): Promise<void>;
  close(): Promise<void>;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function command(t: Transport, bytes: number[], replyData = 0, timeoutMs = 500): Promise<Uint8Array> {
  await t.write(new Uint8Array([...bytes, CRC_EOP]));
  const reply = await t.read(replyData + 2, timeoutMs);
  if (reply[0] !== STK_INSYNC || reply[reply.length - 1] !== STK_OK) throw new Error("The board stopped answering the bootloader protocol (lost sync).");
  return reply.slice(1, 1 + replyData);
}

export type UploadProgress = { stage: "reset" | "sync" | "write" | "verify" | "done"; done: number; total: number; message: string };

/** Program the board through an open transport. Returns the number of bytes written. */
export async function uploadImage(t: Transport, hex: string, onProgress: (p: UploadProgress) => void = () => undefined): Promise<number> {
  const { image, length } = hexToImage(hex);
  if (!length) throw new Error("The program is empty.");
  if (length > UNO_FLASH_FOR_SKETCH) throw new Error(`The program is ${length} bytes; an Uno has room for ${UNO_FLASH_FOR_SKETCH}.`);
  const pages = Math.ceil(length / PAGE);

  // Reset into the bootloader and get in sync (Optiboot waits about 1 s after reset).
  onProgress({ stage: "reset", done: 0, total: pages, message: "Resetting the board…" });
  await t.reset();
  let synced = false;
  for (let attempt = 0; attempt < 10 && !synced; attempt++) {
    onProgress({ stage: "sync", done: 0, total: pages, message: "Talking to the bootloader…" });
    t.flush();
    try { await command(t, [0x30], 0, 250); synced = true; } catch { await sleep(50); }
  }
  if (!synced) throw new Error("No answer from the board's bootloader. Check it is an Arduino Uno (or compatible) on this port, close the Arduino IDE's Serial Monitor, and try again.");

  const sig = await command(t, [0x75], 3);
  if (sig[0] !== ATMEGA328P[0] || sig[1] !== ATMEGA328P[1] || sig[2] !== ATMEGA328P[2]) {
    throw new Error(`This board's chip is not an ATmega328P (signature ${[...sig].map((b) => b.toString(16).padStart(2, "0")).join(" ")}). Uploading is for the Arduino Uno and compatible boards.`);
  }
  await command(t, [0x50]);   // enter programming mode
  const setAddress = (byteAddr: number) => command(t, [0x55, (byteAddr >> 1) & 0xff, (byteAddr >> 9) & 0xff]);   // word address

  for (let p = 0; p < pages; p++) {
    await setAddress(p * PAGE);
    await command(t, [0x64, 0x00, PAGE, 0x46, ...image.subarray(p * PAGE, (p + 1) * PAGE)], 0, 1000);
    onProgress({ stage: "write", done: p + 1, total: pages, message: `Writing ${Math.round(((p + 1) / pages) * 100)} %` });
  }
  for (let p = 0; p < pages; p++) {
    await setAddress(p * PAGE);
    const back = await command(t, [0x74, 0x00, PAGE, 0x46], PAGE, 1000);
    for (let i = 0; i < PAGE; i++) if (back[i] !== image[p * PAGE + i]) throw new Error(`Verification failed at address 0x${(p * PAGE + i).toString(16)}: the board holds a different byte. Try the upload again; if it keeps failing, the USB cable or the board may be faulty.`);
    onProgress({ stage: "verify", done: p + 1, total: pages, message: `Checking ${Math.round(((p + 1) / pages) * 100)} %` });
  }
  await command(t, [0x51]);   // leave programming mode: the sketch starts
  onProgress({ stage: "done", done: pages, total: pages, message: `Uploaded and verified (${length} bytes). Your sketch is running on the board.` });
  return length;
}

// ───────────────────────── Web Serial transport ─────────────────────────
type Port = {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  setSignals(s: { dataTerminalReady?: boolean; requestToSend?: boolean }): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
};
export const webSerialAvailable = () => typeof navigator !== "undefined" && "serial" in navigator;

async function serialTransport(port: Port, baudRate: number): Promise<Transport> {
  await port.open({ baudRate });
  const reader = port.readable!.getReader();
  const writer = port.writable!.getWriter();
  let buffer: number[] = [];
  const wake: { fn: (() => void) | null } = { fn: null };
  let closed = false;
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) { buffer.push(...value); wake.fn?.(); }
      }
    } catch { /* port closed or unplugged */ } finally { closed = true; wake.fn?.(); }
  })();
  return {
    write: (bytes) => writer.write(bytes),
    async read(n, timeoutMs) {
      const deadline = Date.now() + timeoutMs;
      while (buffer.length < n) {
        if (closed) throw new Error("The board was disconnected.");
        const left = deadline - Date.now();
        if (left <= 0) throw new Error("Timed out waiting for the board.");
        await new Promise<void>((resolve) => { wake.fn = resolve; setTimeout(resolve, left); });
        wake.fn = null;
      }
      const out = buffer.slice(0, n);
      buffer = buffer.slice(n);
      return new Uint8Array(out);
    },
    flush() { buffer = []; },
    async reset() {
      await port.setSignals({ dataTerminalReady: false, requestToSend: false });
      await sleep(250);
      await port.setSignals({ dataTerminalReady: true, requestToSend: true });
      await sleep(50);
    },
    async close() {
      try { await reader.cancel(); } catch { /* already closed */ }
      reader.releaseLock(); writer.releaseLock();
      await port.close().catch(() => undefined);
    },
  };
}

/**
 * Ask the user to pick their Uno, then upload `hex`. Tries 115200 baud (Optiboot, every Uno since
 * 2011) and then 57600 (older bootloaders on some compatible boards).
 */
export async function uploadToUno(hex: string, onProgress: (p: UploadProgress) => void): Promise<number> {
  if (!webSerialAvailable()) throw new Error("Uploading needs Web Serial: use Chrome or Edge on a computer (not a phone).");
  const serial = (navigator as unknown as { serial: { requestPort(o: { filters: { usbVendorId: number }[] }): Promise<Port> } }).serial;
  let port: Port;
  try { port = await serial.requestPort({ filters: UNO_USB_VENDORS.map((usbVendorId) => ({ usbVendorId })) }); }
  catch { throw new Error("No board chosen. Plug in your Arduino Uno with a USB data cable and pick it in the list."); }
  let lastError: unknown = null;
  for (const baud of [115200, 57600]) {
    let t: Transport | null = null;
    try {
      t = await serialTransport(port, baud);
      return await uploadImage(t, hex, onProgress);
    } catch (e) {
      lastError = e;
      if (!/No answer from the board/.test(String((e as Error).message))) throw e;   // only a sync failure is worth another speed
    } finally { await t?.close(); }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
