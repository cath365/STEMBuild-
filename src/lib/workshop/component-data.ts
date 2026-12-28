// Component data files (data/components/*.json): outline, mounting holes, ports and where each number
// comes from. Kept apart from rendering code. Components without a data file have no port data yet,
// so the enclosure generator cannot cut openings for them.

import uno from "../../../data/components/arduino-uno.json";
import pi4 from "../../../data/components/raspberry-pi-4.json";
import esp32c from "../../../data/components/esp32-devkitc-v4.json";
import dht22 from "../../../data/components/dht22.json";
import button from "../../../data/components/tactile-switch-6x6.json";
import stepper from "../../../data/components/stepper-28byj48.json";
import pico from "../../../data/components/pi-pico.json";
import pi5 from "../../../data/components/raspberry-pi-5.json";
import lcd from "../../../data/components/lcd-1602.json";
import oled from "../../../data/components/oled-096-i2c.json";
import sg90 from "../../../data/components/sg90.json";
import hcsr04 from "../../../data/components/hc-sr04.json";
import l298n from "../../../data/components/l298n.json";
import nano from "../../../data/components/arduino-nano.json";
import mega from "../../../data/components/arduino-mega.json";
import microbit from "../../../data/components/microbit-v2.json";
import { fromComponentData, type EnclosureComponent, type MatingPlug } from "./enclosure";

type Checked<T> = T & { verified: boolean; note?: string };
export type ComponentData = {
  id: string; name: string; category: string;
  outline: Checked<{ length: number; width: number }>;
  board: Checked<{ thickness: number }>;
  height: Checked<{ value: number }>;
  /** `z`: height of the hole's face above the part's underside (servo tabs); 0 when left out. */
  holes: { name: string; x: number; y: number; z?: number; d: number }[];
  holesVerified: boolean;
  headers?: { height: number; verified: boolean; note?: string; jumperAllowance: number; jumperVerified: boolean; jumperNote?: string };
  pinRows?: { count: number; pins: number; pitch: number; rowSpacing: number; edgeToRow: number; endToFirstPin: number; verified: boolean; note?: string };
  keepOut?: { name: string; x: number; y: number; length: number; width: number; verified: boolean; note?: string }[];
  ports: { id: string; name: string; side: string; face?: string; from: number; to: number; overhang: number; height: number; heightVerified: boolean; verified: boolean; note?: string; matingPlug?: MatingPlug & { note?: string };
    /** Something taken in and out through the opening (a memory card), for the removal check. */
    removable?: { name: string; width: number; thickness: number; length: number; verified: boolean; note?: string } }[];
  cableHeader?: { name: string; x0: number; y0: number; x1: number; y1: number; verified: boolean; note?: string };
  pinsBelow?: { length: number; spacer: number; verified: boolean; note?: string };
  /** Enclosure options this board starts with (e.g. vents for a Pi). */
  enclosureDefaults?: { vents?: boolean; headerSlot?: boolean; mount?: string };
  /** Why a part has no ports listed. */
  portsNote?: string;
  sources: { title: string; url: string }[];
  /** False for parts that are not boards to build a box round (sensors, buttons, motors). */
  enclosable?: boolean;
  holesNote?: string;
  /** Pins as the maker numbers them: name, kind (power, ground, digital, analog, PWM, I2C, SPI, UART, coil, switch…). */
  pins?: { n: number; name: string; type: string; voltage?: string; note?: string }[];
  pinsNote?: string;
  electrical?: Record<string, string | boolean>;
  /** The connector on the real part, so the guide can say which wire to use. */
  connector?: string;
  shaft?: { x: number; y: number; d: number; flats?: number; length?: number; offsetFromCentre?: number; verified: boolean; note?: string };
  plunger?: { d: number; verified: boolean };
  /** The part of a display that must stay visible, from the outline's lower-left corner. */
  window?: { name: string; x: number; y: number; length: number; width: number; verified: boolean; note?: string };
  pcbPattern?: { x: number; y: number; holeD: number; verified: boolean; note?: string };
};

const FILES: ComponentData[] = [uno, pi4, esp32c, dht22, button, stepper, pico, pi5, lcd, oled, sg90, hcsr04, l298n, nano, mega, microbit];
export const COMPONENT_DATA: Record<string, ComponentData> = Object.fromEntries(FILES.map((d) => [d.id, d]));
export const ENCLOSABLE: Record<string, EnclosureComponent> = Object.fromEntries(FILES.filter((d) => d.enclosable !== false).map((d) => [d.id, fromComponentData(d)]));

/** Values in a component's data that are not from an official drawing, for the warning badge. */
export function unverified(d: ComponentData): string[] {
  const out: string[] = [];
  if (!d.outline.verified) out.push("board outline");
  if (!d.board.verified) out.push("board thickness");
  if (!d.height.verified) out.push("component height");
  if (!d.holesVerified) out.push("mounting holes");
  if (d.headers && !d.headers.verified) out.push("header height");
  for (const k of d.keepOut ?? []) if (!k.verified) out.push(`${k.name.split(" (")[0]} position`);
  if (d.window && !d.window.verified) out.push("screen window");
  if (d.shaft && !d.shaft.verified) out.push("output shaft");
  for (const p of d.ports) {
    if (!p.verified) out.push(`${p.name} size/position`);
    if (!p.heightVerified) out.push(`${p.name} height`);
    if (p.matingPlug && !p.matingPlug.verified) out.push(`${p.name} plug body`);
  }
  return out;
}
