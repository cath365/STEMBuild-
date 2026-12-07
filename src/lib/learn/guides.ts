import { basicGuides } from "@/lib/learn/guides-basics";
import { conceptGuides } from "@/lib/learn/guides-concepts";
import { motionGuides } from "@/lib/learn/guides-motion";
import { moduleGuides } from "@/lib/learn/guides-modules";
import { sensorGuides } from "@/lib/learn/guides-sensors";
import type { ComponentGuide } from "@/lib/learn/types";

// Maker Studio parts whose pin ids match the guide's pin ids one-to-one.
const SAME_PINS: Record<string, ComponentGuide["studio"]> = {
  "ir-obstacle": { type: "ir-obstacle", pins: { vcc: "vcc", gnd: "gnd", out: "out" } },
  "line-sensor": { type: "line-sensor", pins: { vcc: "vcc", gnd: "gnd", do: "do" } },
  "flame-sensor": { type: "flame-sensor", pins: { vcc: "vcc", gnd: "gnd", do: "do" } },
  "sound-sensor": { type: "sound-sensor", pins: { vcc: "vcc", gnd: "gnd", do: "do" } },
  "hall-sensor": { type: "hall-sensor", pins: { vcc: "vcc", gnd: "gnd", s: "s" } },
  "soil-moisture": { type: "soil-moisture", pins: { vcc: "vcc", gnd: "gnd", aout: "aout" } },
  "gas-sensor": { type: "gas-sensor", pins: { vcc: "vcc", gnd: "gnd", ao: "ao" } },
  joystick: { type: "joystick", pins: { gnd: "gnd", vcc: "vcc", vrx: "vrx", vry: "vry", sw: "sw" } },
  "relay-module": { type: "relay", pins: { vcc: "vcc", gnd: "gnd", in: "in" } },
  "vibration-motor": { type: "vibration-motor", pins: { in: "in", vcc: "vcc", gnd: "gnd" } },
  "lcd-1602": { type: "lcd1602", pins: { gnd: "gnd", vcc: "vcc", sda: "sda", scl: "scl" } },
  "oled-i2c": { type: "oled", pins: { gnd: "gnd", vcc: "vcc", scl: "scl", sda: "sda" } },
  "dht11-dht22": { type: "dht22", pins: { vcc: "vcc", data: "data", gnd: "gnd" } },
  "keypad-4x4": { type: "keypad", pins: Object.fromEntries(["r1", "r2", "r3", "r4", "c1", "c2", "c3", "c4"].map((pin) => [pin, pin])) },
  "rotary-encoder": { type: "rotary-encoder", pins: { clk: "clk", dt: "dt", sw: "sw", vcc: "vcc", gnd: "gnd" } },
  "stepper-motor": { type: "stepper", pins: { in1: "in1", in2: "in2", in3: "in3", in4: "in4", vcc: "vcc", gnd: "gnd" } },
  uln2003: { type: "stepper", pins: { in1: "in1", in2: "in2", in3: "in3", in4: "in4", vcc: "vcc", gnd: "gnd" } },
  // The guide's third "pin" is the 10 kΩ resistor's far end, which the studio adds as a pull-down.
  ldr: { type: "ldr", pins: { top: "a", node: "b" }, pullDown: { pin: "b", ohms: 10_000 } },
};

export const COMPONENT_GUIDES: ComponentGuide[] = [...basicGuides, ...sensorGuides, ...motionGuides, ...moduleGuides, ...conceptGuides]
  .map((guide) => (SAME_PINS[guide.slug] && !guide.studio ? { ...guide, studio: SAME_PINS[guide.slug] } : guide));

const BY_SLUG = new Map(COMPONENT_GUIDES.map((guide) => [guide.slug, guide]));

export function guideFor(slug: string) {
  return BY_SLUG.get(slug);
}
