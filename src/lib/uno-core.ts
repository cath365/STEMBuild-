// A headless Arduino Uno (ATmega328P at 16 MHz, emulated by avr8js) that a caller steps by an amount of
// emulated time. The robot arena steps it in time with its own physics, so a robot behaves the same on
// a fast or a slow computer; unit tests run it the same way in Node.
//
// Inputs: digital pins, analog volts, an HC-SR04 echo, and serial bytes sent bit by bit to a pin (an
// HC-05 Bluetooth module's TX). Outputs: each pin's duty over the step (0–1, PWM included), and the
// latest servo pulse width per pin.

import { AVRADC, AVRIOPort, AVRTimer, AVRUSART, CPU, PinState, adcConfig, avrInstruction, portBConfig, portCConfig, portDConfig, timer0Config, timer1Config, timer2Config, usart0Config } from "avr8js";

const HZ = 16_000_000;
const US = HZ / 1_000_000;

export type UnoStep = { duty: number[]; pulseUs: number[]; serial: string };
export type Uno = {
  setDigital(pin: number, high: boolean): void;
  /** Analog input A0–A5 in volts (0–5). */
  setAnalog(channel: number, volts: number): void;
  /** HC-SR04 on `trig`/`echo`: after each trigger pulse the echo goes HIGH for the round-trip time. null = no echo. */
  setUltrasonic(trig: number, echo: number, cm: number | null): void;
  /** Serial text arriving on a pin (8N1, idle HIGH), as an HC-05 module's TX would send it. */
  sendSerialToPin(pin: number, text: string, baud?: number): void;
  /** Run the sketch for `ms` of emulated time. */
  run(ms: number): UnoStep;
  cycles(): number;
};

function parseHex(hex: string): Uint16Array {
  const program = new Uint16Array(0x4000), bytes = new Uint8Array(program.buffer);
  let upper = 0;
  for (const line of hex.split(/\r?\n/)) {
    if (!line.startsWith(":")) continue;
    const n = parseInt(line.slice(1, 3), 16), addr = parseInt(line.slice(3, 7), 16), type = parseInt(line.slice(7, 9), 16);
    if (type === 4) upper = parseInt(line.slice(9, 13), 16) << 16;
    if (type !== 0) continue;
    for (let i = 0; i < n; i++) bytes[upper + addr + i] = parseInt(line.slice(9 + i * 2, 11 + i * 2), 16);
  }
  return program;
}

export function createUno(hex: string): Uno {
  const cpu = new CPU(parseHex(hex));
  new AVRTimer(cpu, timer0Config); new AVRTimer(cpu, timer1Config); new AVRTimer(cpu, timer2Config);
  const portB = new AVRIOPort(cpu, portBConfig), portD = new AVRIOPort(cpu, portDConfig);
  new AVRIOPort(cpu, portCConfig);   // A0–A5 (read through the ADC)
  const usart = new AVRUSART(cpu, usart0Config, HZ);
  const adc = new AVRADC(cpu, adcConfig);
  adc.avcc = 5;
  let serial = "";
  usart.onByteTransmit = (b) => { serial += String.fromCharCode(b); };

  const portOf = (pin: number): [AVRIOPort, number] => (pin < 8 ? [portD, pin] : [portB, pin - 8]);
  const level = new Array<boolean>(14).fill(false), highCycles = new Array<number>(14).fill(0), since = new Array<number>(14).fill(0);
  const riseAt = new Array<number>(14).fill(-1), pulseUs = new Array<number>(14).fill(0), lastRise = new Array<number>(14).fill(-1);
  let sonar: { trig: number; echo: number; cm: number | null } | null = null;
  let stepStart = 0;

  const watch = (port: AVRIOPort, offset: number, count: number) => port.addListener(() => {
    for (let i = 0; i < count; i++) {
      const pin = offset + i, s = port.pinState(i), high = s === PinState.High;
      if (high === level[pin]) continue;
      if (high) { riseAt[pin] = cpu.cycles; lastRise[pin] = cpu.cycles; since[pin] = cpu.cycles; }
      else {
        highCycles[pin] += cpu.cycles - Math.max(since[pin], stepStart);
        if (riseAt[pin] >= 0) pulseUs[pin] = (cpu.cycles - riseAt[pin]) / US;
        // HC-SR04: a falling trigger pulse of at least 10 µs starts a measurement.
        if (sonar && pin === sonar.trig && cpu.cycles - riseAt[pin] >= 9 * US) echo();
      }
      level[pin] = high;
    }
  });
  watch(portD, 0, 8); watch(portB, 8, 6);

  const set = (pin: number, high: boolean) => { const [p, i] = portOf(pin); p.setPin(i, high); };
  function echo() {
    if (!sonar || sonar.cm === null) return;
    const e = sonar.echo, width = Math.round(sonar.cm * 58 * US);
    cpu.addClockEvent(() => { set(e, true); cpu.addClockEvent(() => set(e, false), width); }, 460 * US);
  }

  return {
    setDigital: set,
    setAnalog(ch, volts) { adc.channelValues[ch] = Math.max(0, Math.min(5, volts)); },
    setUltrasonic(trig, echoPin, cm) { if (!sonar || sonar.echo !== echoPin) set(echoPin, false); sonar = { trig, echo: echoPin, cm }; },
    sendSerialToPin(pin, text, baud = 9600) {
      const bit = Math.round(HZ / baud);
      let at = 0;
      for (const ch of text) {
        const b = ch.charCodeAt(0) & 0xff;
        const frame = [false, ...Array.from({ length: 8 }, (_, i) => ((b >> i) & 1) === 1), true];
        frame.forEach((v, i) => cpu.addClockEvent(() => set(pin, v), at + i * bit + 1));
        at += 12 * bit;
      }
    },
    run(ms) {
      stepStart = cpu.cycles;
      for (let p = 0; p < 14; p++) { highCycles[p] = 0; since[p] = cpu.cycles; }
      const stop = cpu.cycles + Math.round(ms * 1000 * US);
      while (cpu.cycles < stop) { avrInstruction(cpu); cpu.tick(); }
      const total = Math.max(1, cpu.cycles - stepStart);
      const duty = level.map((high, p) => Math.min(1, (highCycles[p] + (high ? cpu.cycles - Math.max(since[p], stepStart) : 0)) / total));
      // A servo pulse older than 50 ms is no longer a live signal.
      const pulses = pulseUs.map((us, p) => (lastRise[p] >= 0 && cpu.cycles - lastRise[p] < 50_000 * US ? us : 0));
      const out = serial; serial = "";
      return { duty, pulseUs: pulses, serial: out };
    },
    cycles: () => cpu.cycles,
  };
}

/** Wheel speed (−1…1) from an L298N's two direction inputs and optional enable duty. */
export function motorSpeed(step: UnoStep, a: number, b: number, enable?: number) {
  const dir = step.duty[a] - step.duty[b];
  return Math.max(-1, Math.min(1, dir * (enable === undefined ? 1 : step.duty[enable])));
}
/** Servo angle from its pulse width (Arduino Servo library: 544 µs = 0°, 2400 µs = 180°). */
export function servoAngle(us: number) { return us ? Math.max(0, Math.min(180, ((us - 544) / (2400 - 544)) * 180)) : null; }
