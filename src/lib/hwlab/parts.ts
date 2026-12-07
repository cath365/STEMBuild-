// 3D Hardware Lab parts. Pin orders and supply ranges follow the common modules' datasheets and
// silkscreens, so a part that fits physically can still be electrically wrong, as on a real bench.
import type { PartCategory, PartDef } from "@/lib/hwlab/types";

const resistor = (type: string, ohms: number, name: string, bands: string): PartDef => ({
  type, name, category: "Resistors", footprint: "axial-10", ohms,
  pins: [{ id: "1", label: "lead 1", role: "any" }, { id: "2", label: "lead 2", role: "any" }],
  summary: `${name} carbon-film resistor, ¼ W, 5 %. Colour bands ${bands}. Not polarised: either way round works.`,
  keywords: `resistor ${bands}`,
});

export const HW_PARTS: PartDef[] = [
  resistor("res-220", 220, "220 Ω resistor", "red red brown gold"),
  resistor("res-1k", 1000, "1 kΩ resistor", "brown black red gold"),
  resistor("res-2k", 2000, "2 kΩ resistor", "red black red gold"),
  resistor("res-10k", 10_000, "10 kΩ resistor", "brown black orange gold"),
  {
    type: "link-0", name: "Wire link (0 Ω)", category: "Resistors", footprint: "axial-10", ohms: 0,
    pins: [{ id: "1", label: "end 1", role: "any" }, { id: "2", label: "end 2", role: "any" }],
    summary: "A bare wire bridge. Useful as a jumper, dangerous in place of a current-limiting resistor.", keywords: "jumper bridge short",
  },
  {
    type: "led-red", name: "Red LED, 5 mm", category: "LEDs", footprint: "radial-2", polarized: true,
    pins: [{ id: "a", label: "anode (+, long leg)", role: "anode" }, { id: "k", label: "cathode (−, flat side)", role: "cathode" }],
    summary: "Forward voltage about 2.0 V, 20 mA maximum. The long leg is the anode; the flat on the rim marks the cathode.", keywords: "light diode",
  },
  {
    type: "led-green", name: "Green LED, 5 mm", category: "LEDs", footprint: "radial-2", polarized: true,
    pins: [{ id: "a", label: "anode (+, long leg)", role: "anode" }, { id: "k", label: "cathode (−, flat side)", role: "cathode" }],
    summary: "Forward voltage about 2.2 V, 20 mA maximum. Often used as a power indicator.", keywords: "light diode power",
  },
  {
    type: "cap-22p", name: "22 pF ceramic capacitor", category: "Capacitors", footprint: "radial-2",
    pins: [{ id: "1", label: "lead 1", role: "any" }, { id: "2", label: "lead 2", role: "any" }],
    summary: "C0G ceramic, marked 220. Not polarised. Two of them load a crystal so it oscillates at the right frequency.", keywords: "crystal load capacitor 220",
  },
  {
    type: "cap-100n", name: "100 nF ceramic capacitor", category: "Capacitors", footprint: "radial-2",
    pins: [{ id: "1", label: "lead 1", role: "any" }, { id: "2", label: "lead 2", role: "any" }],
    summary: "Marked 104. Decoupling: placed right next to a chip's supply pins, it supplies the fast current spikes the chip draws.", keywords: "decoupling bypass 104",
  },
  {
    type: "cap-10u", name: "10 µF electrolytic capacitor, 25 V", category: "Capacitors", footprint: "radial-5", polarized: true,
    pins: [{ id: "p", label: "+ (long leg)", role: "positive" }, { id: "n", label: "− (stripe)", role: "negative" }],
    summary: "Polarised: the stripe marks the negative leg. Fitted backwards it leaks, heats and can vent.", keywords: "electrolytic bulk",
  },
  {
    type: "xtal-16m", name: "16 MHz crystal (HC-49)", category: "Chips", footprint: "radial-2",
    pins: [{ id: "1", label: "lead 1", role: "any" }, { id: "2", label: "lead 2", role: "any" }],
    summary: "Quartz crystal that sets the ATmega328P's clock. Not polarised.", keywords: "clock oscillator quartz",
  },
  {
    type: "buzzer-active", name: "Active buzzer, 5 V", category: "Buzzers", footprint: "radial-2", polarized: true, supply: { min: 3.3, max: 5.5 },
    pins: [{ id: "p", label: "+ (long leg)", role: "positive" }, { id: "n", label: "−", role: "negative" }],
    summary: "Has its own oscillator: apply DC and it beeps at about 2.3 kHz. Polarised; reversed, it stays silent.", keywords: "beeper sound alarm",
  },
  {
    type: "button", name: "Push button, 6 × 6 mm", category: "Switches", footprint: "tactile-4",
    pins: [{ id: "1", label: "1", role: "any" }, { id: "2", label: "2", role: "any" }, { id: "3", label: "3", role: "any" }, { id: "4", label: "4", role: "any" }],
    summary: "Momentary tactile switch. Pins 1–2 and 3–4 are joined inside; pressing joins the two pairs.", keywords: "switch tactile reset",
  },
  {
    type: "dht22", name: "DHT22 temperature & humidity module", category: "Sensors", footprint: "header-3", polarized: true, supply: { min: 3.3, max: 6 },
    pins: [{ id: "vcc", label: "+ / VCC", role: "supply" }, { id: "data", label: "OUT / DATA", role: "digital-out" }, { id: "gnd", label: "− / GND", role: "ground" }],
    summary: "−40 to 80 °C ±0.5 °C, 0–100 % RH. One-wire data line with a 10 kΩ pull-up on the module. Read at most every 2 s.", keywords: "temperature humidity am2302",
  },
  {
    type: "hcsr04", name: "HC-SR04 ultrasonic sensor", category: "Sensors", footprint: "header-4", polarized: true, supply: { min: 4.5, max: 5.5 }, outputVolts: 5,
    pins: [{ id: "vcc", label: "VCC", role: "supply" }, { id: "trig", label: "TRIG", role: "digital-in" }, { id: "echo", label: "ECHO", role: "digital-out" }, { id: "gnd", label: "GND", role: "ground" }],
    summary: "2–400 cm. A 10 µs pulse on TRIG starts a ping; ECHO goes HIGH for the round-trip time (58 µs per cm). ECHO is a 5 V signal.", keywords: "distance sonar range",
  },
  {
    type: "ldr-module", name: "Light sensor module (LDR)", category: "Sensors", footprint: "header-3", polarized: true, supply: { min: 3.3, max: 5.5 },
    pins: [{ id: "s", label: "S (signal)", role: "analog-out" }, { id: "vcc", label: "+", role: "supply" }, { id: "gnd", label: "−", role: "ground" }],
    summary: "Photoresistor in a divider with 10 kΩ. Signal voltage rises with light; read it on an analogue pin.", keywords: "photoresistor light ldr",
  },
  {
    type: "oled-i2c", name: "0.96″ OLED display, I²C (SSD1306)", category: "Modules", footprint: "header-4", polarized: true, supply: { min: 3.3, max: 5.5 },
    pins: [{ id: "gnd", label: "GND", role: "ground" }, { id: "vcc", label: "VCC", role: "supply" }, { id: "scl", label: "SCL", role: "scl" }, { id: "sda", label: "SDA", role: "sda" }],
    summary: "128 × 64 pixels at I²C address 0x3C. Pin order GND-VCC-SCL-SDA; some clones swap GND and VCC, so always read the silkscreen.", keywords: "screen display ssd1306",
  },
  {
    type: "relay-module", name: "1-channel relay module, 5 V", category: "Modules", footprint: "header-3", polarized: true, supply: { min: 4.5, max: 5.5 },
    pins: [{ id: "vcc", label: "VCC", role: "supply" }, { id: "gnd", label: "GND", role: "ground" }, { id: "in", label: "IN", role: "digital-in" }],
    summary: "Opto-isolated driver and a 10 A / 250 VAC relay. Switching mains needs a qualified electrician; on the bench, switch low-voltage loads only.", keywords: "switch mains load",
  },
  {
    type: "servo-sg90", name: "SG90 micro servo (3-pin lead)", category: "Motors", footprint: "header-3", polarized: true, supply: { min: 4.8, max: 6 },
    pins: [{ id: "gnd", label: "brown (GND)", role: "ground" }, { id: "vcc", label: "red (+5 V)", role: "supply" }, { id: "sig", label: "orange (signal)", role: "pwm-in" }],
    summary: "0–180°, driven by a 50 Hz pulse of 1–2 ms. Draws up to 650 mA when stalled; brown wire to GND.", keywords: "motor servo pwm",
  },
  {
    type: "fan-5v", name: "5 V cooling fan, 30 mm", category: "Cooling", footprint: "header-2", polarized: true, supply: { min: 4.5, max: 5.5 },
    pins: [{ id: "red", label: "red (+5 V)", role: "supply" }, { id: "black", label: "black (GND)", role: "ground" }],
    summary: "Brushless fan, about 0.1 A at 5 V. On a Raspberry Pi–style header: red to pin 4 (5 V), black to pin 6 (GND).", keywords: "fan cooling",
  },
  {
    type: "hc05", name: "HC-05 Bluetooth module", category: "Communication", footprint: "header-6", polarized: true, supply: { min: 3.6, max: 6 },
    pins: [{ id: "state", label: "STATE", role: "any" }, { id: "rxd", label: "RXD", role: "uart-rx" }, { id: "txd", label: "TXD", role: "uart-tx" }, { id: "gnd", label: "GND", role: "ground" }, { id: "vcc", label: "VCC", role: "supply" }, { id: "en", label: "EN", role: "any" }],
    summary: "Bluetooth Classic serial link, 9600 baud by default. Its RXD goes to the microcontroller's TX and its TXD to RX: the lines cross.", keywords: "bluetooth serial uart wireless",
  },
  {
    type: "reg-7805", name: "LM7805 5 V regulator (TO-220)", category: "Power", footprint: "to220-3", polarized: true,
    pins: [{ id: "in", label: "IN", role: "reg-in" }, { id: "gnd", label: "GND", role: "ground" }, { id: "out", label: "OUT", role: "reg-out" }],
    summary: "Linear regulator: 7–25 V in, 5 V out, up to 1 A with a heatsink. Pin order IN-GND-OUT, metal tab facing the back. Needs capacitors on input and output.", keywords: "regulator linear 7805 power supply",
  },
  {
    type: "atmega328p", name: "ATmega328P-PU (DIP-28)", category: "Chips", footprint: "dip-28", polarized: true,
    pins: [{ id: "1", label: "pin 1 (notch end)", role: "any" }],
    summary: "The Uno's microcontroller: 32 KB flash, 2 KB RAM, 16 MHz. The notch and dot mark pin 1 and must match the notch on the socket.", keywords: "microcontroller avr arduino chip",
  },
  {
    type: "esp32-devkit", name: "ESP32 DevKitC (38-pin)", category: "Boards", footprint: "devkit-38", polarized: true,
    pins: [{ id: "usb", label: "USB end", role: "any" }],
    summary: "Dual-core 240 MHz with Wi-Fi and Bluetooth. 3.3 V logic: its pins are not 5 V tolerant. The USB end faces the board edge.", keywords: "esp32 wifi bluetooth microcontroller",
  },
  {
    type: "usb-b-cable", name: "USB-B cable from a computer", category: "Connectors", footprint: "usb-b", keyed: true,
    pins: [{ id: "vbus", label: "VBUS", role: "any" }],
    summary: "Powers the Uno with 5 V (up to 500 mA from a USB 2.0 port) and carries the serial link for uploading.", keywords: "usb power cable upload",
  },
  {
    type: "usb-c-cable", name: "USB-C power supply, 5 V 3 A", category: "Power", footprint: "usb-c", keyed: true,
    pins: [{ id: "vbus", label: "VBUS", role: "any" }],
    summary: "A 5.1 V / 3 A USB-C supply, as a Raspberry Pi–style board needs. Phone chargers often sag under load and cause undervoltage warnings.", keywords: "usb-c power supply charger",
  },
  {
    type: "dc-plug-9v", name: "9 V DC adapter (2.1 mm, centre +)", category: "Power", footprint: "dc-jack", keyed: true,
    pins: [{ id: "vin", label: "centre +", role: "any" }],
    summary: "9 V wall adapter with a 2.1 mm barrel plug, centre positive. Feeds the board's regulator.", keywords: "barrel jack adapter power supply",
  },
  {
    type: "microsd", name: "microSD card with an OS image", category: "Storage", footprint: "microsd", keyed: true,
    pins: [{ id: "c", label: "contacts", role: "any" }],
    summary: "16 GB card flashed with a Linux OS image. Contacts face the board; it only goes in one way.", keywords: "sd card storage boot os",
  },
  {
    type: "camera-ribbon", name: "Camera module on a 15-way ribbon", category: "Connectors", footprint: "csi-15", polarized: true,
    pins: [{ id: "c", label: "contacts", role: "any" }],
    summary: "MIPI CSI-2 camera. Lift the connector latch, insert the ribbon with the contacts facing the HDMI ports, close the latch.", keywords: "camera csi ribbon flex",
  },
  {
    type: "heatsink", name: "Aluminium heatsink with thermal pad", category: "Cooling", footprint: "heatsink-soc",
    pins: [{ id: "pad", label: "thermal pad", role: "any" }],
    summary: "Stick-on heatsink for the main processor. Peel the backing and press it centred on the chip.", keywords: "cooling heat thermal",
  },
  { type: "main-switch", name: "Main switch, 2-pole 100 A", category: "Protection", footprint: "din-2", ratingA: 100, pins: [{ id: "l", label: "line", role: "any" }], summary: "Double-pole isolator for the whole board (two modules). Off: line and neutral both disconnected so every circuit can be worked on safely.", keywords: "isolator main switch" },
  { type: "rcd-40-30", name: "RCD 2-pole 40 A, 30 mA, Type A", category: "Protection", footprint: "din-2", ratingA: 40, pins: [{ id: "l", label: "line", role: "any" }], summary: "Residual current device: trips within 300 ms (40 ms at 5 ×) when 30 mA leaks to earth, the additional protection against electric shock required for socket outlets. Press T monthly to test.", keywords: "rcd rccb earth leakage 30ma" },
  { type: "rcd-63-100", name: "RCD 2-pole 63 A, 100 mA", category: "Protection", footprint: "din-2", ratingA: 63, pins: [{ id: "l", label: "line", role: "any" }], summary: "100 mA RCD: fire protection, but NOT the 30 mA additional protection that socket circuits need.", keywords: "rcd 100ma" },
  { type: "mcb-b6", name: "Type B MCB 6 A", category: "Protection", footprint: "din-1", ratingA: 6, pins: [{ id: "l", label: "line", role: "any" }], summary: "Miniature circuit breaker, type B (trips magnetically at 3–5 × In), 6 A, 6 kA breaking capacity, one 18 mm module. Protects the cable from overload and short circuit.", keywords: "breaker mcb 6a" },
  { type: "mcb-b10", name: "Type B MCB 10 A", category: "Protection", footprint: "din-1", ratingA: 10, pins: [{ id: "l", label: "line", role: "any" }], summary: "Miniature circuit breaker, type B (trips magnetically at 3–5 × In), 10 A, 6 kA breaking capacity, one 18 mm module. Protects the cable from overload and short circuit.", keywords: "breaker mcb 10a" },
  { type: "mcb-b16", name: "Type B MCB 16 A", category: "Protection", footprint: "din-1", ratingA: 16, pins: [{ id: "l", label: "line", role: "any" }], summary: "Miniature circuit breaker, type B (trips magnetically at 3–5 × In), 16 A, 6 kA breaking capacity, one 18 mm module. Protects the cable from overload and short circuit.", keywords: "breaker mcb 16a" },
  { type: "mcb-b20", name: "Type B MCB 20 A", category: "Protection", footprint: "din-1", ratingA: 20, pins: [{ id: "l", label: "line", role: "any" }], summary: "Miniature circuit breaker, type B (trips magnetically at 3–5 × In), 20 A, 6 kA breaking capacity, one 18 mm module. Protects the cable from overload and short circuit.", keywords: "breaker mcb 20a" },
  { type: "mcb-b32", name: "Type B MCB 32 A", category: "Protection", footprint: "din-1", ratingA: 32, pins: [{ id: "l", label: "line", role: "any" }], summary: "Miniature circuit breaker, type B (trips magnetically at 3–5 × In), 32 A, 6 kA breaking capacity, one 18 mm module. Protects the cable from overload and short circuit.", keywords: "breaker mcb 32a" },
  { type: "mcb-b40", name: "Type B MCB 40 A", category: "Protection", footprint: "din-1", ratingA: 40, pins: [{ id: "l", label: "line", role: "any" }], summary: "Miniature circuit breaker, type B (trips magnetically at 3–5 × In), 40 A, 6 kA breaking capacity, one 18 mm module. Protects the cable from overload and short circuit.", keywords: "breaker mcb 40a" },
  { type: "cable-1_5", name: "1.5 mm² twin & earth cable", category: "Cables", footprint: "cable-te", csa: 1.5, pins: [{ id: "c", label: "cores", role: "any" }], summary: "PVC flat twin and earth (brown line, blue neutral, bare/green-yellow CPC). 20 A clipped direct. Lighting circuits.", keywords: "cable wire 1.5mm" },
  { type: "cable-2_5", name: "2.5 mm² twin & earth cable", category: "Cables", footprint: "cable-te", csa: 2.5, pins: [{ id: "c", label: "cores", role: "any" }], summary: "PVC flat twin and earth (brown line, blue neutral, bare/green-yellow CPC). 27 A clipped direct. Socket radials up to 20 A, water heaters.", keywords: "cable wire 2.5mm" },
  { type: "cable-4", name: "4 mm² twin & earth cable", category: "Cables", footprint: "cable-te", csa: 4, pins: [{ id: "c", label: "cores", role: "any" }], summary: "PVC flat twin and earth (brown line, blue neutral, bare/green-yellow CPC). 37 A clipped direct. 32 A radials, small cookers.", keywords: "cable wire 4mm" },
  { type: "cable-6", name: "6 mm² twin & earth cable", category: "Cables", footprint: "cable-te", csa: 6, pins: [{ id: "c", label: "cores", role: "any" }], summary: "PVC flat twin and earth (brown line, blue neutral, bare/green-yellow CPC). 47 A clipped direct. Cookers and showers up to 40 A.", keywords: "cable wire 6mm" },
  { type: "cable-10", name: "10 mm² twin & earth cable", category: "Cables", footprint: "cable-te", csa: 10, pins: [{ id: "c", label: "cores", role: "any" }], summary: "PVC flat twin and earth (brown line, blue neutral, bare/green-yellow CPC). 64 A clipped direct. Large showers, sub-mains.", keywords: "cable wire 10mm" },
];

export const HW_PART_BY_TYPE: Record<string, PartDef> = Object.fromEntries(HW_PARTS.map((p) => [p.type, p]));

export const HW_CATEGORIES: PartCategory[] = ["Boards", "Chips", "Resistors", "Capacitors", "LEDs", "Buzzers", "Switches", "Sensors", "Modules", "Motors", "Cooling", "Communication", "Connectors", "Power", "Storage", "Protection", "Cables"];

/** "Notch" parts: turning them 180° is a real fault even though they still fit the holes. */
export const REVERSE_EFFECT: Record<string, { level: "damage" | "dead"; message: string }> = {
  atmega328p: { level: "damage", message: "The chip is in backwards: pin 1 is at the wrong end, so 5 V lands on a ground pin. A reversed chip gets hot and is usually destroyed. Match the notch on the chip to the notch on the socket." },
  "esp32-devkit": { level: "damage", message: "The DevKit is turned round: its 5 V pin now meets a 3.3 V GPIO line. Unplug it at once. The USB end must face the board edge." },
  "camera-ribbon": { level: "dead", message: "The ribbon is in backwards: the contacts face away from the connector's pins, so the camera is not detected. Contacts should face the HDMI ports." },
};
