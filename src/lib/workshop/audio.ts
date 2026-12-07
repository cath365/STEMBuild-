"use client";

// Machine sounds synthesised from simulated motion (Web Audio): each source's pitch and level follow
// its actual speed, and it falls silent when the motion stops. No recorded loops are played.
// Kinds: "stepper" (printer axes: pitch rises with feed rate), "servo" (geared whine while moving),
// "dc-motor" (hum + brush noise rising with speed), "fan" (air noise whose level follows the PWM).
// Short signals (beep): the endstop click, start chime, finish melody, alarm and runout alert that
// printer firmware plays through its buzzer.

export type SoundKind = "stepper" | "servo" | "dc-motor" | "fan";
export type Signal = "click" | "start" | "done" | "alarm" | "runout";
type Voice = { osc: OscillatorNode; gain: GainNode; noise?: AudioBufferSourceNode; noiseGain?: GainNode; kind: SoundKind };

export class MachineAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voices = new Map<string, Voice>();
  private volume = 0.5;
  muted = false;

  private ensure() {
    if (this.ctx) return this.ctx;
    const AC = (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext);
    if (!AC) return null;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }
  setVolume(v: number) { this.volume = Math.max(0, Math.min(1, v)); if (this.master && !this.muted) this.master.gain.value = this.volume; }
  setMuted(m: boolean) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : this.volume; if (m) this.stopAll(); }

  /** speed: 0 = still (silent); 1 = full speed for the kind. Call whenever the simulated speed changes. */
  set(id: string, kind: SoundKind, speed: number) {
    if (this.muted || speed <= 0.001) { this.stop(id); return; }
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    if (ctx.state === "suspended") void ctx.resume();
    let v = this.voices.get(id);
    if (!v) {
      const osc = ctx.createOscillator();
      osc.type = kind === "stepper" ? "square" : kind === "servo" ? "sawtooth" : "triangle";
      if (kind === "fan") osc.frequency.value = 0;
      const gain = ctx.createGain(); gain.gain.value = 0;
      const filter = ctx.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.value = kind === "stepper" ? 2500 : 1800;
      osc.connect(filter).connect(gain).connect(this.master);
      osc.start();
      v = { osc, gain, kind };
      if (kind === "dc-motor" || kind === "fan") {
        // Brush noise: filtered white noise.
        const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < ch.length; i++) ch[i] = Math.random() * 2 - 1;
        const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true;
        const ng = ctx.createGain(); ng.gain.value = 0;
        const nf = ctx.createBiquadFilter(); nf.type = kind === "fan" ? "lowpass" : "bandpass"; nf.frequency.value = kind === "fan" ? 1400 : 3000;
        noise.connect(nf).connect(ng).connect(this.master); noise.start();
        v.noise = noise; v.noiseGain = ng;
      }
      this.voices.set(id, v);
    }
    const t = ctx.currentTime, s = Math.min(1, speed);
    const freq = kind === "stepper" ? 180 + 900 * s : kind === "servo" ? 320 + 380 * s : kind === "fan" ? 0 : 90 + 260 * s;
    const level = kind === "stepper" ? 0.05 + 0.05 * s : kind === "servo" ? 0.12 : kind === "fan" ? 0 : 0.06 + 0.1 * s;
    v.osc.frequency.setTargetAtTime(freq, t, 0.03);
    v.gain.gain.setTargetAtTime(level, t, 0.03);
    v.noiseGain?.gain.setTargetAtTime(kind === "fan" ? 0.015 + 0.05 * s : 0.03 + 0.05 * s, t, 0.05);
  }
  /** A short buzzer signal. Ignored when muted. */
  beep(signal: Signal) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    if (ctx.state === "suspended") void ctx.resume();
    const table: Record<Signal, [number, number, number][]> = {   // [frequency Hz, start s, length s]
      click: [[2400, 0, 0.012]],
      start: [[880, 0, 0.09], [1320, 0.11, 0.12]],
      done: [[1046, 0, 0.12], [1318, 0.14, 0.12], [1568, 0.28, 0.25]],
      alarm: [[440, 0, 0.25], [440, 0.35, 0.25], [440, 0.7, 0.25]],
      runout: [[1760, 0, 0.08], [1760, 0.15, 0.08], [1760, 0.3, 0.08]],
    };
    for (const [f, at, len] of table[signal]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = signal === "click" ? "square" : "sine"; o.frequency.value = f;
      const t0 = ctx.currentTime + at;
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(signal === "click" ? 0.25 : 0.18, t0 + 0.005); g.gain.setTargetAtTime(0, t0 + len, 0.02);
      o.connect(g).connect(this.master); o.start(t0); o.stop(t0 + len + 0.2);
    }
    this.signals.push(signal);
  }
  /** Signals played so far (for tests). */
  signals: Signal[] = [];
  stop(id: string) {
    const v = this.voices.get(id);
    if (!v || !this.ctx) return;
    const t = this.ctx.currentTime;
    v.gain.gain.setTargetAtTime(0, t, 0.02);
    v.noiseGain?.gain.setTargetAtTime(0, t, 0.02);
    setTimeout(() => { try { v.osc.stop(); v.noise?.stop(); } catch { /* already stopped */ } }, 150);
    this.voices.delete(id);
  }
  stopAll() { for (const id of [...this.voices.keys()]) this.stop(id); }
  /** For tests and the UI: which sources are currently sounding. */
  active() { return [...this.voices.keys()]; }
  dispose() { this.stopAll(); void this.ctx?.close(); this.ctx = null; }
}
