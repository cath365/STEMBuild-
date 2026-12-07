// Run MicroPython on a real ESP32 over USB, from the browser (Web Serial: Chrome / Edge on a
// computer). Uses MicroPython's raw REPL, the same protocol as Thonny and mpremote:
//   Ctrl-C (stop the running program), Ctrl-A (raw REPL), send the code, Ctrl-D (execute).
// The board must already have MicroPython firmware (micropython.org/download/ESP32_GENERIC).
//
// Safety: nothing runs on hardware without an explicit click; the browser's own port chooser asks
// the user to pick the device every time a session starts; saving never destroys an existing
// main.py (it is renamed to the first free main.bakN.py first).

type SerialPortLike = {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
};
type SerialLike = { requestPort(o?: { filters?: { usbVendorId: number }[] }): Promise<SerialPortLike> };

/** USB-serial bridges found on ESP32 boards: Silicon Labs CP210x, WCH CH340/CH9102, FTDI, Espressif native USB. */
export const ESP32_USB_VENDORS = [0x10c4, 0x1a86, 0x0403, 0x303a];
export const webSerialAvailable = () => typeof navigator !== "undefined" && "serial" in navigator;

export type BoardAction = "run" | "save" | "disable-main";
export type BoardSession = { stop: () => Promise<void> };

/** Python run on the board for each action (exported for tests). */
export function boardPayload(action: BoardAction, code: string) {
  if (action === "run") return code;
  const keep = `import os
def _stembuild_backup():
    try:
        os.stat("main.py")
    except OSError:
        return None
    n = 1
    while True:
        name = "main.bak%d.py" % n
        try:
            os.stat(name)
            n += 1
        except OSError:
            os.rename("main.py", name)
            return name
_b = _stembuild_backup()
`;
  if (action === "disable-main") return `${keep}print("main.py disabled and kept as " + _b if _b else "There is no main.py on this board.")\n`;
  return `${keep}f = open("main.py", "w")
f.write(${JSON.stringify(code)})
f.close()
print("Saved main.py." + (" Your previous main.py is kept as " + _b + "." if _b else ""))
print("Press the board's EN/RST button: it now runs at every power-up.")
`;
}

/**
 * Connect to a board the user picks and perform one action, streaming the board's output.
 * `onClose` fires when the session ends for any reason (stopped, unplugged, error).
 */
export async function runOnRealBoard(code: string, onOut: (text: string) => void, opts: { action?: BoardAction; onClose?: () => void } = {}): Promise<BoardSession> {
  if (!webSerialAvailable()) throw new Error("Running on a real board needs Web Serial: use Chrome or Edge on a computer.");
  const serial = (navigator as unknown as { serial: SerialLike }).serial;
  // The browser shows its own permission dialog listing the matching USB devices; the user picks one.
  let port: SerialPortLike;
  try { port = await serial.requestPort({ filters: ESP32_USB_VENDORS.map((usbVendorId) => ({ usbVendorId })) }); }
  catch (err) {
    if (err instanceof DOMException && err.name === "NotFoundError") throw new Error("No board selected. If your board was not listed, check the USB cable (some are charge-only) and the USB-serial driver (CP210x or CH340).");
    throw err;
  }
  try { await port.open({ baudRate: 115200 }); }
  catch { throw new Error("Could not open the port: close Thonny, the Arduino IDE or any serial monitor using it, then try again."); }
  const writer = port.writable!.getWriter();
  const reader = port.readable!.getReader();
  const enc = new TextEncoder(), dec = new TextDecoder();
  let buf = "", closed = false, streaming = false;
  const write = (s: string) => writer.write(enc.encode(s));
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const close = async (message?: string) => {
    if (closed) return;
    closed = true;
    try { await reader.cancel(); } catch { /* already gone */ }
    try { reader.releaseLock(); writer.releaseLock(); await port.close(); } catch { /* unplugged */ }
    if (message) onOut(message);
    opts.onClose?.();
  };
  void (async () => {
    try {
      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        const text = dec.decode(value);
        buf += text;
        if (streaming) onOut(text.replace(/\x04>?/g, "\n").replace(/\r/g, ""));
      }
    } catch {
      if (!closed) await close("\nThe board was disconnected (USB unplugged or reset). Plug it back in and press Run again.\n");
    }
  })();
  const waitFor = async (needle: string, ms: number) => {
    const end = Date.now() + ms;
    while (Date.now() < end && !closed) { if (buf.includes(needle)) return true; await pause(30); }
    return false;
  };
  await write("\r\x03\x03");
  await pause(200);
  buf = "";
  await write("\r\x01");
  if (!(await waitFor("raw REPL; CTRL-B to exit", 3000))) {
    await close();
    throw new Error("The board did not answer. Check that it runs MicroPython (not Arduino firmware), press its EN/RST button, close other programs using the port, and try again.");
  }
  buf = "";
  const payload = boardPayload(opts.action ?? "run", code);
  for (let i = 0; i < payload.length; i += 256) { await write(payload.slice(i, i + 256)); await pause(10); }
  streaming = true;
  await write("\x04");
  onOut(opts.action === "save" ? "Writing main.py to the board…\n" : opts.action === "disable-main" ? "Disabling main.py…\n" : "Running on the real ESP32. Press Stop to interrupt it.\n");
  return {
    stop: async () => {
      // Ctrl-C interrupts the program; Ctrl-B leaves raw REPL so the board is in its normal state.
      try { await write("\x03"); await pause(100); await write("\x02"); await pause(100); } catch { /* already gone */ }
      await close("\nStopped and disconnected from the board.\n");
    },
  };
}
