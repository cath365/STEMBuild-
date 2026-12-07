// Runs a learner's MicroPython program for the virtual ESP32 (official MicroPython WebAssembly
// port in a worker) and connects it to the 3D Hardware Lab: inputs from the fitted parts go in
// through shared memory, pin changes and I²C traffic come back. The ESP32 chip is not emulated.
import { Ssd1306 } from "@/lib/studio/devices";

export type Esp32Inputs = {
  /** GPIO number → external level (0/1), or -1 when nothing drives it. */
  pins: Record<number, number>;
  dht: { pin: number; celsius: number; humidity: number } | null;
  sonar: { trig: number; echo: number; mm: number } | null;
  oled: { sda: number; scl: number } | null;
};
export type FwView = { running: boolean; pins: Record<number, number>; pwm: Record<number, number>; oled: Uint8Array | null; oledOn: boolean; oledVersion: number };
export const IDLE_FW: FwView = { running: false, pins: {}, pwm: {}, oled: null, oledOn: false, oledVersion: 0 };

type Msg =
  | { type: "out"; text: string; err?: boolean }
  | { type: "pin"; pin: number; value: number }
  | { type: "pwm"; pin: number; duty: number }
  | { type: "mode"; pin: number }
  | { type: "i2c"; addr: number; hex: string }
  | { type: "started" } | { type: "done" } | { type: "error"; text: string };

export class Esp32Runtime {
  private worker: Worker | null = null;
  private sab: SharedArrayBuffer | null = null;
  private I: Int32Array | null = null;
  private oled = new Ssd1306();
  private state: FwView = IDLE_FW;
  private paintQueued = false;
  private limit: ReturnType<typeof setTimeout> | null = null;
  /** Programs stop on their own after this long, so a forgotten loop cannot run all day. */
  static readonly MAX_RUN_MS = 30 * 60_000;

  /** Live inputs need cross-origin isolation (SharedArrayBuffer); without it inputs are read once at start. */
  static liveInputs() { return typeof SharedArrayBuffer !== "undefined" && typeof crossOriginIsolated !== "undefined" && crossOriginIsolated; }

  constructor(private onOutput: (text: string, err?: boolean) => void, private onState: (s: FwView) => void, private onStatus: (s: "starting" | "running" | "done" | "error" | "stopped") => void) {}

  start(code: string, inputs: Esp32Inputs) {
    this.stop(false);
    this.oled = new Ssd1306();
    if (Esp32Runtime.liveInputs()) { this.sab = new SharedArrayBuffer(64 * 4); this.I = new Int32Array(this.sab); } else { this.sab = null; this.I = null; }
    this.setInputs(inputs);
    this.state = { ...IDLE_FW, running: true };
    this.onState(this.state);
    this.onStatus("starting");
    this.worker = new Worker("/micropython/esp32-worker.js", { type: "module" });
    this.worker.onmessage = (e: MessageEvent<Msg>) => this.handle(e.data);
    this.worker.onerror = (e) => {
      // A load failure (blocked or missing script) arrives with no message.
      this.onOutput(e.message ? `Worker error: ${e.message}` : "MicroPython could not start in this browser (the worker script was blocked or failed to load). Reload the page; if it persists, try Chrome, Edge or Firefox.", true);
      this.onStatus("error");
      this.state = { ...this.state, running: false };
      this.onState(this.state);
    };
    this.worker.postMessage({ type: "run", code, sab: this.sab, trigPin: inputs.sonar?.trig ?? -1 });
    this.limit = setTimeout(() => { this.onOutput("Stopped automatically after 30 minutes. Press Run to start again."); this.stop(false); this.onStatus("stopped"); }, Esp32Runtime.MAX_RUN_MS);
  }

  stop(report = true) {
    if (this.limit) { clearTimeout(this.limit); this.limit = null; }
    if (this.worker) { this.worker.terminate(); this.worker = null; if (report) { this.onOutput("Stopped."); this.onStatus("stopped"); } }
    if (this.state.running) { this.state = { ...this.state, running: false }; this.onState(this.state); }
  }

  /** Write the current inputs into shared memory (the running program sees them immediately). */
  setInputs(i: Esp32Inputs) {
    const I = this.I;
    if (!I) return;
    for (let n = 0; n <= 39; n++) Atomics.store(I, 1 + n, i.pins[n] ?? -1);
    Atomics.store(I, 41, i.dht ? i.dht.pin : -1);
    Atomics.store(I, 42, Math.round((i.dht?.celsius ?? 0) * 10));
    Atomics.store(I, 43, Math.round((i.dht?.humidity ?? 0) * 10));
    Atomics.store(I, 44, i.sonar ? i.sonar.trig : -1);
    Atomics.store(I, 45, i.sonar ? i.sonar.echo : -1);
    Atomics.store(I, 46, i.sonar ? Math.round(i.sonar.mm) : -1);
    Atomics.store(I, 47, i.oled ? 1 : 0);
    Atomics.store(I, 48, i.oled?.sda ?? 21);
    Atomics.store(I, 49, i.oled?.scl ?? 22);
  }

  private handle(m: Msg) {
    switch (m.type) {
      case "out": this.onOutput(m.text, m.err); break;
      case "started": this.onStatus("running"); break;
      case "done": this.onOutput("Program finished."); this.onStatus("done"); this.state = { ...this.state, running: false }; this.onState(this.state); break;
      case "error": this.onOutput(m.text, true); this.onStatus("error"); this.state = { ...this.state, running: false }; this.onState(this.state); break;
      case "pin": this.state = { ...this.state, pins: { ...this.state.pins, [m.pin]: m.value } }; this.queuePaint(); break;
      case "pwm": this.state = { ...this.state, pwm: { ...this.state.pwm, [m.pin]: m.duty }, pins: { ...this.state.pins, [m.pin]: m.duty > 0 ? 1 : 0 } }; this.queuePaint(); break;
      case "i2c": {
        if (m.addr !== 0x3c) break;
        this.oled.begin();
        for (let k = 0; k < m.hex.length; k += 2) this.oled.write(parseInt(m.hex.slice(k, k + 2), 16));
        this.state = { ...this.state, oled: this.oled.ram.slice(), oledOn: this.oled.on, oledVersion: this.oled.version };
        this.queuePaint();
        break;
      }
      default: break;
    }
  }

  /** Coalesce bursts of pin and display changes into at most one update per frame. */
  private queuePaint() {
    if (this.paintQueued) return;
    this.paintQueued = true;
    requestAnimationFrame(() => { this.paintQueued = false; this.onState(this.state); });
  }
}

export const ESP32_EXAMPLES: { id: string; title: string; code: string }[] = [
  { id: "blink", title: "Blink the LED on GPIO2", code: `from machine import Pin
import time

led = Pin(2, Pin.OUT)       # R1 + LED1 on GPIO2

while True:
    led.value(not led.value())
    print("LED", "on" if led.value() else "off")
    time.sleep(0.5)
` },
  { id: "button", title: "Button on GPIO15 controls the LED", code: `from machine import Pin
import time

led = Pin(2, Pin.OUT)
button = Pin(15, Pin.IN, Pin.PULL_UP)   # pressed = 0 (connects to GND)

last = None
while True:
    pressed = button.value() == 0
    led.value(pressed)
    if pressed != last:
        print("pressed" if pressed else "released")
        last = pressed
    time.sleep_ms(20)
` },
  { id: "oled-dht", title: "DHT22 temperature on the OLED", code: `from machine import Pin, I2C
import ssd1306, dht, time

i2c = I2C(0, scl=Pin(22), sda=Pin(21))
print("I2C devices:", [hex(a) for a in i2c.scan()])
oled = ssd1306.SSD1306_I2C(128, 64, i2c)    # address 0x3C
sensor = dht.DHT22(Pin(4))

while True:
    try:
        sensor.measure()
        t, h = sensor.temperature(), sensor.humidity()
        oled.fill(0)
        oled.text("STEMBuild ESP32", 0, 0)
        oled.hline(0, 11, 128, 1)
        oled.text("Temp: %.1f C" % t, 0, 22)
        oled.text("Hum:  %.0f %%" % h, 0, 36)
        oled.show()
        print("temp:", t, "humidity:", h)
    except OSError as e:
        print("DHT22 not responding:", e)
    time.sleep(2)               # the DHT22 needs 2 s between readings
` },
  { id: "distance", title: "HC-SR04 distance (through the divider)", code: `from machine import Pin, time_pulse_us
import time

trig = Pin(5, Pin.OUT)
echo = Pin(18, Pin.IN)      # ECHO arrives through R2/R3: 5 V divided to 3.3 V

def distance_cm():
    trig.value(0); time.sleep_us(5)
    trig.value(1); time.sleep_us(10)
    trig.value(0)
    us = time_pulse_us(echo, 1, 30000)
    return None if us < 0 else us / 58

while True:
    d = distance_cm()
    print("distance:", "no echo" if d is None else "%.1f cm" % d)
    time.sleep(0.5)
` },
  { id: "relay", title: "Relay on GPIO26 (active-LOW)", code: `from machine import Pin
import time

relay = Pin(26, Pin.OUT, value=1)   # this module energises when IN is LOW

while True:
    relay.value(0); print("relay ON (click)")
    time.sleep(2)
    relay.value(1); print("relay OFF")
    time.sleep(2)
` },
];
