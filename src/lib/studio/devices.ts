// Behaviour of the "smart" Maker Studio parts, as pure functions and small state machines the
// emulator drives: an SSD1306 OLED and an I2C (PCF8574) character LCD decoded from I2C traffic, the
// DHT22 reply waveform, NeoPixel colours, stepper position and a multiplexed 4-digit display.

// ---------- SSD1306 128×64 OLED (I2C) ----------

/** Number of parameter bytes that follow each SSD1306 command. */
function commandArgs(cmd: number) {
  if ([0x20, 0x81, 0x8d, 0xa8, 0xd3, 0xd5, 0xd9, 0xda, 0xdb].includes(cmd)) return 1;
  if (cmd === 0x21 || cmd === 0x22) return 2;
  if (cmd === 0x26 || cmd === 0x27) return 6;   // scroll setup
  if (cmd === 0x29 || cmd === 0x2a) return 5;
  if (cmd === 0xa3) return 2;
  return 0;
}

export class Ssd1306 {
  /** 8 pages × 128 columns; bit n of a byte is row page*8+n. */
  readonly ram = new Uint8Array(1024);
  on = false;
  inverted = false;
  /** Changes whenever the picture may have changed, so the screen is only redrawn when needed. */
  version = 0;
  private col = 0; private page = 0;
  private colStart = 0; private colEnd = 127; private pageStart = 0; private pageEnd = 7;
  private horizontal = true;
  private expectControl = true; private data = false; private single = false;
  private cmd: number[] = [];

  /**
   * Called at the start of each I2C write transaction to this address. A command and its parameters
   * may arrive in separate transactions (the Adafruit library splits them), so `cmd` carries over.
   */
  begin() { this.expectControl = true; }

  write(byte: number) {
    if (this.expectControl) {
      this.data = (byte & 0x40) !== 0;
      this.single = (byte & 0x80) !== 0;   // Co bit: one byte follows, then another control byte
      this.expectControl = false;
      return;
    }
    if (this.data) this.writeData(byte); else this.writeCommand(byte);
    if (this.single) this.expectControl = true;
    this.version++;
  }

  /** SVG path of the lit pixels (one unit per pixel), as horizontal runs. */
  path() {
    let d = "";
    for (let y = 0; y < 64; y++) {
      let start = -1;
      for (let x = 0; x <= 128; x++) {
        const lit = x < 128 && this.pixel(x, y) !== this.inverted;
        if (lit && start < 0) start = x;
        if (!lit && start >= 0) { d += `M${start} ${y}h${x - start}v1h${start - x}z`; start = -1; }
      }
    }
    return d;
  }

  private writeData(byte: number) {
    this.ram[this.page * 128 + this.col] = byte;
    if (this.horizontal) {
      this.col++;
      if (this.col > this.colEnd) { this.col = this.colStart; this.page = this.page >= this.pageEnd ? this.pageStart : this.page + 1; }
    } else this.col = Math.min(127, this.col + 1);
  }

  private writeCommand(byte: number) {
    this.cmd.push(byte);
    const [c, ...args] = this.cmd;
    if (args.length < commandArgs(c)) return;
    this.cmd = [];
    if (c === 0xae) this.on = false;
    else if (c === 0xaf) this.on = true;
    else if (c === 0xa6) this.inverted = false;
    else if (c === 0xa7) this.inverted = true;
    else if (c === 0x20) this.horizontal = (args[0] & 3) === 0;
    else if (c === 0x21) { this.colStart = args[0] & 127; this.colEnd = args[1] & 127; this.col = this.colStart; }
    else if (c === 0x22) { this.pageStart = args[0] & 7; this.pageEnd = args[1] & 7; this.page = this.pageStart; }
    else if (c >= 0xb0 && c <= 0xb7) this.page = c & 7;
    else if (c <= 0x0f) this.col = (this.col & 0xf0) | c;
    else if (c >= 0x10 && c <= 0x1f) this.col = ((c & 0x0f) << 4) | (this.col & 0x0f);
  }

  pixel(x: number, y: number) { return ((this.ram[(y >> 3) * 128 + x] >> (y & 7)) & 1) === 1; }
}

// ---------- 16×2 character LCD behind a PCF8574 I2C backpack ----------

// PCF8574 bits on the common backpack: P0 = RS, P1 = RW, P2 = EN, P3 = backlight, P4–P7 = D4–D7.
export class I2cLcd {
  readonly ddram = new Array<number>(128).fill(32);
  backlight = false;
  displayOn = false;
  version = 0;
  private addr = 0;
  private fourBit = false;
  private high: number | null = null;
  private lastEn = false;
  private increment = true;

  begin() { /* each I2C transaction is just a stream of port values */ }

  write(port: number) {
    this.backlight = (port & 0x08) !== 0;
    const en = (port & 0x04) !== 0, rs = (port & 0x01) !== 0, nibble = port >> 4;
    if (this.lastEn && !en) this.latch(rs, nibble);   // data is taken on EN's falling edge
    this.lastEn = en;
    this.version++;
  }

  private latch(rs: boolean, nibble: number) {
    if (!this.fourBit) {
      // Power-up 8-bit mode: only D7–D4 are wired, so each pulse is a whole (high-nibble) command;
      // "function set, 4-bit" (0x2_) switches the interface to two pulses per byte.
      if (!rs && nibble === 0x2) this.fourBit = true;
      return;
    }
    if (this.high === null) { this.high = nibble; return; }
    const byte = (this.high << 4) | nibble;
    this.high = null;
    if (rs) this.writeChar(byte); else this.command(byte);
  }

  private writeChar(byte: number) {
    if (this.cgram) return;   // custom character bitmaps are not drawn
    this.ddram[this.addr & 127] = byte;
    this.addr = (this.addr + (this.increment ? 1 : -1)) & 127;
  }

  private cgram = false;

  private command(cmd: number) {
    if (cmd === 0x01) { this.ddram.fill(32); this.addr = 0; this.cgram = false; }
    else if ((cmd & 0xfe) === 0x02) { this.addr = 0; this.cgram = false; }
    else if ((cmd & 0xfc) === 0x04) this.increment = (cmd & 0x02) !== 0;
    else if ((cmd & 0xf8) === 0x08) this.displayOn = (cmd & 0x04) !== 0;
    else if (cmd & 0x80) { this.addr = cmd & 0x7f; this.cgram = false; }
    else if (cmd & 0x40) this.cgram = true;
    else if ((cmd & 0xe0) === 0x20 && (cmd & 0x10) !== 0) this.fourBit = false;   // back to 8-bit mode
  }

  lines(): [string, string] {
    const row = (start: number) => String.fromCharCode(...this.ddram.slice(start, start + 16).map((c) => (c >= 32 && c < 127 ? c : 32)));
    return [row(0), row(0x40)];
  }
}

// ---------- DHT22 / DHT11 reply ----------

/** The level/duration pairs (µs) a DHT sends after the host's start signal, ending released high. */
export function dhtReply(model: "DHT22" | "DHT11", celsius: number, humidity: number): [boolean, number][] {
  const h = Math.max(0, Math.min(100, humidity)), t = Math.max(-40, Math.min(80, celsius));
  let bytes: number[];
  if (model === "DHT11") bytes = [Math.round(h), 0, Math.round(Math.max(0, t)), 0];
  else {
    const hh = Math.round(h * 10), tt = Math.round(Math.abs(t) * 10) | (t < 0 ? 0x8000 : 0);
    bytes = [hh >> 8, hh & 0xff, (tt >> 8) & 0xff, tt & 0xff];
  }
  bytes.push(bytes.reduce((a, b) => a + b, 0) & 0xff);
  const pulses: [boolean, number][] = [[false, 80], [true, 80]];
  for (const byte of bytes) for (let bit = 7; bit >= 0; bit--) pulses.push([false, 50], [true, (byte >> bit) & 1 ? 70 : 26]);
  pulses.push([false, 50], [true, 0]);
  return pulses;
}

// ---------- NeoPixel ----------

/**
 * The r, g, b bytes the simulated Adafruit_NeoPixel library sends per LED → CSS colours ("" = off).
 * The eye sees LED brightness roughly as a power law, so a dimmed LED is drawn brighter than its
 * raw PWM level (gamma 1/2.2), as it looks in real life.
 */
export function neopixelColours(bytes: number[], count: number) {
  const seen = (value: number) => Math.round(255 * (value / 255) ** (1 / 2.2));
  return Array.from({ length: count }, (_, i) => {
    const r = bytes[i * 3] ?? 0, g = bytes[i * 3 + 1] ?? 0, b = bytes[i * 3 + 2] ?? 0;
    return r + g + b === 0 ? "" : `rgb(${seen(r)},${seen(g)},${seen(b)})`;
  });
}

// ---------- Pin edges (stepper, multiplexed display) ----------

export type Edge = { pin: number; high: boolean; cycle: number };

// Full-step and half-step coil patterns (IN1..IN4 as bits 0..3), in rotation order.
const HALF_STEPS = [0b0001, 0b0011, 0b0010, 0b0110, 0b0100, 0b1100, 0b1000, 0b1001];

/**
 * Follows a ULN2003 + 28BYJ-48 stepper through pin edges. Each change of the coil pattern to the
 * neighbouring half-step (or two half-steps for full-step drive) moves the shaft one way or the other.
 */
export class StepperTracker {
  halfSteps = 0;
  private levels = [false, false, false, false];
  private index = -1;
  constructor(private pins: number[]) {}

  feed(edges: Edge[]) {
    for (const edge of edges) {
      const coil = this.pins.indexOf(edge.pin);
      if (coil < 0) continue;
      this.levels[coil] = edge.high;
      const pattern = this.levels.reduce((acc, on, i) => acc | (on ? 1 << i : 0), 0);
      const next = HALF_STEPS.indexOf(pattern);
      if (next < 0) continue;   // transient pattern between two edges, or coils off
      if (this.index >= 0) {
        let delta = next - this.index;
        if (delta > 4) delta -= 8;
        if (delta < -4) delta += 8;
        if (Math.abs(delta) <= 2) this.halfSteps += delta;
      }
      this.index = next;
    }
  }

  /** 28BYJ-48: 4096 half-steps per output-shaft turn. */
  degrees() { return ((((this.halfSteps / 4096) * 360) % 360) + 360) % 360; }
}

/** A display pin wired to an Arduino pin (its number), straight to GND or 5V, or not wired. */
export type DisplayPin = number | "gnd" | "5v" | null;

/**
 * Brightness (0..1) of each segment of each digit of a multiplexed common-cathode display, from the
 * pin edges in one frame: a segment is lit while its digit pin is LOW and its segment pin HIGH.
 */
export function multiplexedDigits(edges: Edge[], startLevels: boolean[], from: number, to: number, segmentPins: DisplayPin[], digitPins: DisplayPin[]) {
  const levels = startLevels.slice();
  const lit = digitPins.map(() => segmentPins.map(() => 0));
  const isHigh = (pin: DisplayPin) => pin === "5v" || (typeof pin === "number" && levels[pin]);
  const isLow = (pin: DisplayPin) => pin === "gnd" || (typeof pin === "number" && !levels[pin]);
  let t = from;
  const accumulate = (until: number) => {
    const span = until - t;
    if (span <= 0) return;
    digitPins.forEach((dp, d) => {
      if (!isLow(dp)) return;   // a digit is selected while its common pin is LOW
      segmentPins.forEach((sp, s) => { if (isHigh(sp)) lit[d][s] += span; });
    });
    t = until;
  };
  for (const edge of edges) {
    if (edge.cycle < from || edge.cycle > to) continue;
    accumulate(edge.cycle);
    levels[edge.pin] = edge.high;
  }
  accumulate(to);
  const total = Math.max(1, to - from);
  // A digit scanned 1/4 of the time looks fully bright, as the eye averages the flicker.
  const scanned = Math.max(1, digitPins.filter((pin) => typeof pin === "number").length);
  return lit.map((segs) => segs.map((on) => Math.min(1, (on / total) * scanned)));
}
