// STEMBuild virtual ESP32: runs a learner's MicroPython program with the official MicroPython
// WebAssembly port. The ESP32 chip is not emulated; machine / time / dht and the I²C bus are
// provided here and connected to the 3D Hardware Lab's board model.
//
// Shared memory (Int32Array over a SharedArrayBuffer, written by the page):
//   [1 + n]  external level on GPIO n: 0, 1, or -1 when nothing drives it (floating)
//   [41] DHT data pin (-1 none)    [42] temperature × 10    [43] humidity × 10
//   [44] HC-SR04 TRIG pin          [45] ECHO pin            [46] distance in mm (-1: no echo reaches the pin)
//   [47] I²C devices present: bit 0 = SSD1306 at 0x3C        [48] SDA pin  [49] SCL pin
//   [63] never written: Atomics.wait() on it is a real sleep
let I = null;
const post = (m) => self.postMessage(m);

// Output limits: a print or pin toggle in a tight loop must not flood the page.
const MAX_LINES_PER_S = 200, MAX_PINS_PER_S = 1000;
let win = 0, lines = 0, dropped = 0, pinMsgs = 0;
const pendingPins = new Map();
function rate() {
  const t = performance.now();
  if (t - win >= 1000) {
    if (dropped) post({ type: "out", text: `… ${dropped} lines not shown (more than ${MAX_LINES_PER_S} per second)`, err: true });
    win = t; lines = 0; dropped = 0; pinMsgs = 0;
  }
}
function out(text, err) { rate(); if (++lines > MAX_LINES_PER_S) { dropped++; return; } post({ type: "out", text, err }); }
function postPin(pin, value, t) { rate(); if (++pinMsgs > MAX_PINS_PER_S) { pendingPins.set(pin, value); return; } post({ type: "pin", pin, value, t }); }
function flushPins() { for (const [pin, value] of pendingPins) post({ type: "pin", pin, value }); pendingPins.clear(); }

/** The learner's code runs with no network or storage: nothing it does can reach a server or other data. */
function sandbox() {
  for (const name of ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "indexedDB", "caches", "BroadcastChannel", "Worker", "SharedWorker", "WebTransport", "FileReaderSync", "Request", "Response"]) {
    try { Object.defineProperty(self, name, { value: undefined, configurable: false, writable: false }); } catch { /* not present in this browser */ }
  }
}
const SLEEP_SLOT = 63;

function sleepMs(ms) {
  flushPins();
  const end = performance.now() + Math.max(0, ms);
  if (I) { for (;;) { const left = end - performance.now(); if (left <= 0) return; Atomics.wait(I, SLEEP_SLOT, 0, Math.min(left, 100)); } }
  while (performance.now() < end) { /* no shared memory: busy-wait */ }
}

const PRELUDE = String.raw`
import sys, _hw
from micropython import const
import framebuf

class _Mod:
    pass

# ---------------- time ----------------
_time = _Mod()
_time.sleep = lambda s: _hw.sleep_ms(int(s * 1000))
_time.sleep_ms = lambda ms: _hw.sleep_ms(int(ms))
_time.sleep_us = lambda us: _hw.sleep_ms(us / 1000)
_time.ticks_ms = lambda: _hw.ticks_ms()
_time.ticks_us = lambda: _hw.ticks_us()
_time.ticks_diff = lambda a, b: a - b
_time.ticks_add = lambda a, b: a + b
_time.time = lambda: _hw.ticks_ms() // 1000
sys.modules["time"] = _time
sys.modules["utime"] = _time

# ---------------- machine ----------------
_OUTPUTS = {}

class Pin:
    IN = const(1)
    OUT = const(3)
    OPEN_DRAIN = const(7)
    PULL_UP = const(1)
    PULL_DOWN = const(2)
    IRQ_RISING = const(1)
    IRQ_FALLING = const(2)
    def __init__(self, id, mode=-1, pull=-1, value=None):
        if not isinstance(id, int) or id < 0 or id > 39:
            raise ValueError("invalid pin")
        self.id = id
        self.mode = Pin.IN
        self.pull = None
        self.init(mode, pull, value)
    def init(self, mode=-1, pull=-1, value=None):
        if mode != -1:
            if mode == Pin.OUT and 34 <= self.id <= 39:
                raise ValueError("pin can only be input")
            self.mode = mode
        if pull != -1:
            self.pull = pull
        if self.mode == Pin.OUT:
            _OUTPUTS[self.id] = True
        elif self.id in _OUTPUTS:
            del _OUTPUTS[self.id]
        _hw.pin_mode(self.id, self.mode, self.pull or 0)
        if value is not None:
            self.value(value)
    def value(self, v=None):
        if v is None:
            if self.mode == Pin.OUT:
                return _hw.pin_out(self.id)
            raw = _hw.pin_read(self.id)
            if raw < 0:
                return 1 if self.pull == Pin.PULL_UP else 0
            return raw
        _hw.pin_write(self.id, 1 if v else 0)
    def __call__(self, v=None):
        return self.value(v)
    def on(self):
        self.value(1)
    def off(self):
        self.value(0)
    def irq(self, handler=None, trigger=3):
        raise NotImplementedError("Pin.irq is not simulated: poll the pin in your loop")

class PWM:
    def __init__(self, pin, freq=1000, duty=0, duty_u16=None):
        self.pin = pin
        self._freq = freq
        self.duty_u16(duty_u16 if duty_u16 is not None else duty * 64)
    def freq(self, f=None):
        if f is None:
            return self._freq
        self._freq = f
    def duty(self, d=None):
        if d is None:
            return self._d >> 6
        self.duty_u16(d * 64)
    def duty_u16(self, d=None):
        if d is None:
            return self._d
        self._d = max(0, min(65535, int(d)))
        _hw.pwm(self.pin.id, self._d)
    def deinit(self):
        _hw.pwm(self.pin.id, 0)

def _hexof(b):
    return "".join("%02x" % x for x in b)

class I2C:
    def __init__(self, id=0, scl=None, sda=None, freq=400000):
        self.scl = scl.id if scl is not None else 22
        self.sda = sda.id if sda is not None else 21
    def scan(self):
        return [a for a in (0x3C,) if _hw.i2c_ack(a, self.sda, self.scl)]
    def writeto(self, addr, buf, stop=True):
        if not _hw.i2c_ack(addr, self.sda, self.scl):
            raise OSError(19)  # ENODEV, as on a real ESP32
        _hw.i2c_write(addr, _hexof(buf))
        return len(buf)
    def writevto(self, addr, vector, stop=True):
        if not _hw.i2c_ack(addr, self.sda, self.scl):
            raise OSError(19)
        _hw.i2c_write(addr, "".join(_hexof(b) for b in vector))

SoftI2C = I2C

def time_pulse_us(pin, level, timeout_us=1000000):
    return _hw.pulse_us(pin.id, level, timeout_us)

class ADC:
    def __init__(self, pin):
        raise NotImplementedError("No analogue input is wired on this training board")

_machine = _Mod()
for _k, _v in (("Pin", Pin), ("PWM", PWM), ("I2C", I2C), ("SoftI2C", SoftI2C), ("ADC", ADC), ("time_pulse_us", time_pulse_us)):
    setattr(_machine, _k, _v)
_machine.freq = lambda f=None: 240000000
def _reset():
    raise SystemExit("machine.reset()")
_machine.reset = _reset
sys.modules["machine"] = _machine

# ---------------- dht ----------------
class _DHTBase:
    def __init__(self, pin):
        self.pin = pin
        self._t = None
        self._h = None
    def measure(self):
        t = _hw.dht_t(self.pin.id)
        if t <= -9999:
            raise OSError(116)  # ETIMEDOUT: no sensor answered on this pin
        self._t = t / 10
        self._h = _hw.dht_h(self.pin.id) / 10
    def temperature(self):
        return self._t
    def humidity(self):
        return self._h

class DHT22(_DHTBase):
    pass

class DHT11(_DHTBase):
    def measure(self):
        super().measure()
        self._t = round(self._t)
        self._h = round(self._h)

_dht = _Mod()
_dht.DHT11 = DHT11
_dht.DHT22 = DHT22
sys.modules["dht"] = _dht
`;

// The standard MicroPython SSD1306 driver (micropython-lib, MIT licence), unchanged in behaviour.
const SSD1306 = String.raw`
from micropython import const
import framebuf

SET_CONTRAST = const(0x81)
SET_ENTIRE_ON = const(0xA4)
SET_NORM_INV = const(0xA6)
SET_DISP = const(0xAE)
SET_MEM_ADDR = const(0x20)
SET_COL_ADDR = const(0x21)
SET_PAGE_ADDR = const(0x22)
SET_DISP_START_LINE = const(0x40)
SET_SEG_REMAP = const(0xA0)
SET_MUX_RATIO = const(0xA8)
SET_IREF_SELECT = const(0xAD)
SET_COM_OUT_DIR = const(0xC0)
SET_DISP_OFFSET = const(0xD3)
SET_COM_PIN_CFG = const(0xDA)
SET_DISP_CLK_DIV = const(0xD5)
SET_PRECHARGE = const(0xD9)
SET_VCOM_DESEL = const(0xDB)
SET_CHARGE_PUMP = const(0x8D)

class SSD1306(framebuf.FrameBuffer):
    def __init__(self, width, height, external_vcc):
        self.width = width
        self.height = height
        self.external_vcc = external_vcc
        self.pages = self.height // 8
        self.buffer = bytearray(self.pages * self.width)
        super().__init__(self.buffer, self.width, self.height, framebuf.MONO_VLSB)
        self.init_display()

    def init_display(self):
        for cmd in (
            SET_DISP,
            SET_MEM_ADDR, 0x00,
            SET_DISP_START_LINE,
            SET_SEG_REMAP | 0x01,
            SET_MUX_RATIO, self.height - 1,
            SET_COM_OUT_DIR | 0x08,
            SET_DISP_OFFSET, 0x00,
            SET_COM_PIN_CFG, 0x02 if self.width > 2 * self.height else 0x12,
            SET_DISP_CLK_DIV, 0x80,
            SET_PRECHARGE, 0x22 if self.external_vcc else 0xF1,
            SET_VCOM_DESEL, 0x30,
            SET_CONTRAST, 0xFF,
            SET_ENTIRE_ON,
            SET_NORM_INV,
            SET_IREF_SELECT, 0x30,
            SET_CHARGE_PUMP, 0x10 if self.external_vcc else 0x14,
            SET_DISP | 0x01,
        ):
            self.write_cmd(cmd)
        self.fill(0)
        self.show()

    def poweroff(self):
        self.write_cmd(SET_DISP)

    def poweron(self):
        self.write_cmd(SET_DISP | 0x01)

    def contrast(self, contrast):
        self.write_cmd(SET_CONTRAST)
        self.write_cmd(contrast)

    def invert(self, invert):
        self.write_cmd(SET_NORM_INV | (invert & 1))

    def rotate(self, rotate):
        self.write_cmd(SET_COM_OUT_DIR | ((rotate & 1) << 3))
        self.write_cmd(SET_SEG_REMAP | (rotate & 1))

    def show(self):
        x0 = 0
        x1 = self.width - 1
        if self.width != 128:
            col_offset = (128 - self.width) // 2
            x0 += col_offset
            x1 += col_offset
        self.write_cmd(SET_COL_ADDR)
        self.write_cmd(x0)
        self.write_cmd(x1)
        self.write_cmd(SET_PAGE_ADDR)
        self.write_cmd(0)
        self.write_cmd(self.pages - 1)
        self.write_data(self.buffer)


class SSD1306_I2C(SSD1306):
    def __init__(self, width, height, i2c, addr=0x3C, external_vcc=False):
        self.i2c = i2c
        self.addr = addr
        self.temp = bytearray(2)
        self.write_list = [b"\x40", None]
        super().__init__(width, height, external_vcc)

    def write_cmd(self, cmd):
        self.temp[0] = 0x80
        self.temp[1] = cmd
        self.i2c.writeto(self.addr, self.temp)

    def write_data(self, buf):
        self.write_list[1] = buf
        self.i2c.writevto(self.addr, self.write_list)
`;

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg?.type !== "run") return;
  I = msg.sab ? new Int32Array(msg.sab) : null;
  const t0 = performance.now();
  const outs = new Map();
  let lastTrigFall = -1e9;
  const now = () => performance.now() - t0;
  const read = (i, fallback) => (I ? Atomics.load(I, i) : fallback);
  try {
    const { loadMicroPython } = await import(new URL("./micropython.mjs", import.meta.url).href);
    const mp = await loadMicroPython({
      url: new URL("./micropython.wasm", import.meta.url).href,
      heapsize: 4 * 1024 * 1024,
      linebuffer: true,
      stdout: (line) => out(line),
      stderr: (line) => out(line, true),
    });
    mp.registerJsModule("_hw", {
      ticks_ms: () => Math.floor(now()),
      ticks_us: () => Math.floor(now() * 1000),
      sleep_ms: (ms) => sleepMs(ms),
      pin_mode: (pin, mode, pull) => post({ type: "mode", pin, mode, pull }),
      pin_out: (pin) => outs.get(pin) ?? 0,
      pin_write: (pin, v) => {
        if (outs.get(pin) === v) return;
        if (msg.trigPin === pin || read(44, -1) === pin) { if (outs.get(pin) === 1 && v === 0) lastTrigFall = now(); }
        outs.set(pin, v);
        postPin(pin, v, now());
      },
      pin_read: (pin) => read(1 + pin, -1),
      pwm: (pin, duty) => { outs.set(pin, duty > 0 ? 1 : 0); post({ type: "pwm", pin, duty, t: now() }); },
      i2c_ack: (addr, sda, scl) => {
        const present = read(47, 0), wantSda = read(48, 21), wantScl = read(49, 22);
        return addr === 0x3c && (present & 1) === 1 && sda === wantSda && scl === wantScl ? 1 : 0;
      },
      i2c_write: (addr, hex) => post({ type: "i2c", addr, hex }),
      ssd1306_src: () => SSD1306,
      dht_t: (pin) => (read(41, -1) === pin ? read(42, 0) : -9999),
      dht_h: (pin) => (read(41, -1) === pin ? read(43, 0) : -9999),
      pulse_us: (pin, level, timeout) => {
        // An echo only comes back after a TRIG pulse, from a wired sensor, through to this pin.
        const mm = read(46, -1);
        if (pin !== read(45, -1) || level !== 1 || mm < 0 || now() - lastTrigFall > 50) { sleepMs(Math.min(timeout, 30000) / 1000); return -2; }
        const us = Math.round((mm / 10) * 58);
        if (us > timeout) { sleepMs(timeout / 1000); return -1; }
        sleepMs(us / 1000);
        return us;
      },
    });
    sandbox();
    mp.runPython(PRELUDE);
    // The ssd1306 driver as an importable module (no filesystem needed).
    mp.runPython("_g = {}\nexec(_hw.ssd1306_src(), _g)\n_m = _Mod()\nfor _k in _g:\n    setattr(_m, _k, _g[_k])\nsys.modules['ssd1306'] = _m\ndel _g, _m");
    post({ type: "started" });
    mp.runPython(msg.code);
    post({ type: "done" });
  } catch (err) {
    const text = String(err?.message ?? err);
    post({ type: "error", text: text.replace(/^PythonError:\s*/, "") });
  }
};
