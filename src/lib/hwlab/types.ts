// 3D Hardware Lab: shared types. Units are millimetres. Board origin is the board centre;
// x runs right, z runs toward the viewer (down the page in top view) and y is up, off the board.

/** The physical shape of the holes or socket a part plugs into. A part fits a slot only if they match. */
export type Footprint =
  | "axial-10" // resistor / wire link, leads 10.16 mm apart
  | "radial-2" // 2.54 mm two-lead parts: LEDs, buzzers, ceramic caps, crystals
  | "radial-5" // 5.08 mm electrolytic capacitors
  | "tactile-4" // 6 × 6 mm push button
  | "to220-3" // voltage regulator
  | "dip-28" // ATmega328P in its socket
  | "header-2" | "header-3" | "header-4" | "header-6" // female headers that modules plug into
  | "devkit-38" // ESP32 DevKitC on two 19-pin female headers
  | "usb-b" | "usb-c" | "dc-jack" // power inputs
  | "microsd" | "csi-15" | "heatsink-soc"
  | "din-1" | "din-2" // DIN-rail devices: one module (18 mm) or two
  | "cable-te";        // a circuit's twin-and-earth cable terminated in the consumer unit

/**
 * What a pin is for. Supply pins must land on a supply net in the part's voltage range, ground on
 * ground, bus pins on the matching bus net; "any" accepts whatever the slot provides.
 */
export type PinRole = "supply" | "ground" | "anode" | "cathode" | "positive" | "negative" | "any"
  | "digital-in" | "digital-out" | "analog-out" | "pwm-in" | "sda" | "scl" | "uart-rx" | "uart-tx"
  | "reg-in" | "reg-out";

export type PartCategory = "Sensors" | "LEDs" | "Resistors" | "Capacitors" | "Buzzers" | "Switches" | "Modules"
  | "Connectors" | "Motors" | "Communication" | "Power" | "Chips" | "Boards" | "Cooling" | "Storage" | "Protection" | "Cables";

export type PartPin = { id: string; label: string; role: PinRole };

export type PartDef = {
  type: string;
  name: string;
  category: PartCategory;
  footprint: Footprint;
  /** Pins in footprint order: pin i lands on slot hole i when the part is not turned. */
  pins: PartPin[];
  summary: string;
  /** Datasheet supply range, for parts with a supply pin. */
  supply?: { min: number; max: number };
  /** Voltage on its output pins (5 V HC-SR04 echo, for example), checked against 3.3 V boards. */
  outputVolts?: number;
  /** Resistance for resistors and wire links. */
  ohms?: number;
  /** Rated current of a protective device (MCB In, RCD and switch rating), amps. */
  ratingA?: number;
  /** Conductor cross-section of a cable, mm². */
  csa?: number;
  /** Physically keyed: only one orientation fits (USB plugs, DC plugs, ribbon cables). */
  keyed?: boolean;
  /** Turning the part 180° swaps pin order; parts with symmetric pins (resistors, crystals) do not care. */
  polarized?: boolean;
  keywords?: string;
};

/** A net is a named electrical node on the board. Supplies carry a voltage. */
export type NetDef = { id: string; label: string; volts?: number; ground?: boolean; bus?: "sda" | "scl" | "uart-rx" | "uart-tx"; gpio?: boolean; logicVolts?: number };

export type SlotDef = {
  id: string;
  /** Reference designator printed on the silkscreen, e.g. R1, LED1, J3. */
  ref: string;
  label: string;
  footprint: Footprint;
  /** Centre of the footprint on the board, mm. */
  x: number;
  z: number;
  /** Footprint rotation on the board in degrees (0 = pins run along +x). */
  angle?: number;
  /** Net under each hole, in footprint order. */
  nets: string[];
  /** Which part types belong here in the reference design (the lesson checks this; free build allows any fitting part). */
  intended?: string[];
  hint?: string;
  /** Slots that share holes with this one (overlapping header positions): only one can be used. */
  conflicts?: string[];
  /** Mounting height above the board's top surface, mm (negative: on a board underneath). */
  y?: number;
};

/** A fixed feature drawn on the board: chips, connectors, headers. Purely visual plus labels for inspection. */
export type FeatureDef = {
  id: string;
  label: string;
  detail: string;
  kind: "chip" | "header-male" | "header-female" | "usb-b" | "usb-a" | "usb-c" | "micro-hdmi" | "ethernet" | "dc-jack" | "crystal" | "led-smd" | "button" | "ribbon" | "can" | "antenna" | "module" | "regulator" | "mount-hole" | "smd";
  x: number; z: number; w: number; d: number; h: number;
  colour?: string;
  /** Pin labels along the feature, for headers: shown when labels are on. */
  pinLabels?: string[];
  pinAxis?: "x" | "z";
  /** Two rows of pins (40-pin GPIO header); labels alternate row by row. */
  rows?: number;
};

export type Placement = { id: string; part: string; slot: string; rot: 0 | 180; props?: Record<string, string | number | boolean> };

export type HwInputs = { celsius: number; humidity: number; distanceCm: number; light: number; button: boolean };

export type FunctionState = "working" | "not-working" | "no-power" | "damaged" | "warning";
export type FunctionResult = {
  id: string;
  /** The slot whose part shows this output in 3D (the LED that lights, the servo that turns). */
  slot?: string;
  label: string;
  state: FunctionState;
  reason: string;
  /** Live values for the instruments panel and the 3D view. */
  output?: { ledOn?: boolean; ledColour?: string; buzzer?: boolean; servoAngle?: number; reading?: string; screen?: string[]; relay?: boolean; fan?: boolean; bitmap?: Uint8Array; bitmapVersion?: number };
};

export type LessonStep = {
  id: string;
  title: string;
  instruction: string;
  /** The slot to highlight. */
  slot?: string;
  /** The part to suggest in the library. */
  part?: string;
  /** Done only when the assembly actually satisfies this. */
  done: (a: Assembly) => boolean;
};

export type Lesson = { id: string; title: string; summary: string; steps: LessonStep[] };

export type BoardDef = {
  id: string;
  name: string;
  short: string;
  summary: string;
  level: string;
  /** Board outline, mm. */
  width: number;
  depth: number;
  thickness: number;
  colour: string;
  silk: string;
  /** 3.3 V or 5 V GPIO. */
  logicVolts: number;
  nets: NetDef[];
  slots: SlotDef[];
  features: FeatureDef[];
  lessons: Lesson[];
  /** What works, given the assembly and the learner's inputs. Lightweight logic-level model, not SPICE. */
  evaluate: (a: Assembly, inputs: HwInputs, timeMs: number, fw?: FirmwareView) => { powered: boolean; powerNote: string; functions: FunctionResult[] };
  /** Slots filled in a complete reference build (for "missing parts" in free build). */
  required: string[];
  /** A second board underneath (an Uno below a shield), drawn for context and shown in exploded view. */
  base?: { name: string; width: number; depth: number; thickness: number; colour: string; gap: number; features: FeatureDef[] };
};

export type Assembly = { boardId: string; placements: Placement[] };

/** What the learner's own program is doing (MicroPython on the ESP32), when it runs. */
export type FirmwareView = { running: boolean; pins: Record<number, number>; oled: Uint8Array | null; oledOn: boolean; oledVersion: number };
