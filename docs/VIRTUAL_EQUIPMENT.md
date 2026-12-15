# Virtual equipment lab

**Audience:** engineers maintaining STEMBuild's virtual instruments, and teachers deciding how to use them.

Six browser-based instruments give every learner access to equipment most schools and many universities cannot afford. Each one has three parts:

1. **A model** in `src/lib/equipment/` — plain TypeScript, no framework, unit tested in `tests/unit/equipment.test.ts` against hand calculations and known real-world behaviour.
2. **An instrument UI** in `src/components/tools/` — runs in any modern browser on Windows, macOS, Linux, ChromeOS, Android or iOS. No plug-ins, no installs, no server calls.
3. **Hands-on training** (`TrainingPanel`) — tasks that tick themselves only when the instrument's state shows the learner actually did them.

| Instrument | Route | Replaces | Level |
|---|---|---|---|
| Sensor test bench | `/tools/sensor-bench` | Sensor kits, reference meters, calibration weights | Secondary → University |
| DC electronic load | `/tools/electronic-load` | Programmable electronic load | TVET → University |
| Thermal camera | `/tools/thermal-camera` | Infrared thermal imaging camera | TVET → University |
| PCB design & prototyping | `/tools/pcb-designer` | PCB CAD, fab DRC, prototyping workshop | TVET → University |
| CAD & 3D printing lab | `/tools/3d-printing` | Parametric CAD, slicer, FDM printer | Secondary → University |
| PLC training rig & HMI | `/tools/plc-trainer` | PLC trainer, I/O panel, HMI touch screen | TVET → University |

## What each model does, and its limits

**Sensor bench** (`sensors.ts`). Twelve sensors with datasheet transfer functions: NTC (β equation), LM35, type K thermocouple with cold-junction compensation, LDR, HC-SR04 (temperature-dependent speed of sound), load cell + HX711, A1324 Hall, ACS712, MQ-2 (Rs/R0 curve, heater warm-up), MPU-6050, BMP280 (barometric formula), capacitive soil probe. Includes noise, offsets, tolerance and real calibration procedures (tare/span, R0, level, known altitude, dry/wet). *Limits:* thermocouple uses a linear 41.276 µV/°C model (±2 °C to 500 °C), not the full NIST polynomial; no response-time dynamics.

**Electronic load** (`eload.ts`). CC/CR/CV/CP operating points solved by bisection against real source curves: Li-ion OCV table with 60 mΩ internal resistance and protection cut-off, bench PSU with current limit, single-diode solar model with a maximum power point, USB charger with fold-back. Models test-lead drop (2-wire vs 4-wire sense), OVP/OCP/OPP/OTP, a first-order heatsink and a capacity test with cut-off. *Limits:* no transient response, no slew-rate settings, no battery temperature effects.

**Thermal camera** (`thermal.ts`). A steady-state 2-D heat-spreading solve of a 12 V → 5 V regulator board (SOR, 48 × 36 cells), exponential warm-up, and a radiometric camera: displayed T from ε·σT⁴ + (1−ε)·σTr⁴ using the camera's emissivity and reflected-temperature settings. Shiny metal reads cold, tape fixes it, binning shows resolution limits, three diagnosable faults. *Limits:* broadband σT⁴ rather than an 8–14 µm band integral; no vertical heat flow through components.

**PCB designer** (`pcb.ts`, `gerber.ts`). Real footprints (axial, DO-41, 5 mm LED, radial cap, headers, terminal blocks, TO-220, DIP-8, 0805), netlists, two copper layers and vias. DRC: unrouted nets, shorts, clearance (exact capsule/rectangle geometry), IPC-2221 current-based width, drill, annular ring, board edge, courtyard overlap, and per-method rules for a fab house, CNC isolation milling and toner-transfer etching. Exports Gerber RS-274X with X2 attributes (copper, mask, silkscreen outlines, edge), Excellon drill and a BOM. *Limits:* no schematic editor (the netlist is given), no copper pours, no silkscreen text, no length matching or impedance control.

**CAD & 3D printing** (`print3d.ts`). Parametric enclosure (board presets with fit clearance), lid with locating lip, standoff and L-bracket. Exports watertight, outward-facing ASCII STL (checked in tests). Slices into perimeters, infill and solid top/bottom layers, writes Marlin G-code (temperatures, homing, prime line, retraction, fan, absolute E) and estimates time, filament, mass and cost. Design-for-printing checks cover wall thickness, layer height, build volume, clearances, screw-hole sizes and orientation. *Limits:* four part families, not free-form CAD; no supports, bridging or seam placement; time estimates ignore acceleration.

**PLC trainer** (`plc.ts`). A ladder-logic scan engine with real scan semantics (input image, rung-by-rung evaluation with immediate updates, output image), NO/NC/rising-edge contacts, coils, set/reset, TON, TOF, CTU and RES. Four plants: motor start/stop with an NC stop and an overload relay, traffic lights, conveyor batch counting with a photo-eye, and tank level with hysteresis. An HMI writes memory bits. Each scenario has an automated commissioning test, which fails on classic mistakes: no seal-in, wrong stop logic, double coils, chattering. *Limits:* ladder only (no structured text or function blocks), 8 I/O per type, no analogue I/O or PID.

**3D Hardware Lab** (`/hardware-lab`; `src/lib/hwlab/`, `src/components/hwlab/`). Four boards drawn to real size from data with three.js (bundled, works offline; no model downloads): an Arduino Uno R3 with a training shield, an ESP32 DevKitC trainer (3.3 V logic), a Raspberry Pi–style computer (ports, the 40-pin header pin by pin, SD boot, CSI camera, cooling) and the STEMBuild Trainer PCB (build an Arduino-compatible board from a 7805, ATmega328P, crystal and reset circuit). 30 parts, each with its real pin order and datasheet supply range.
- *How checking works:* every slot hole carries a net (5V, GND, D13, SDA…); every part pin has a role (supply, ground, anode, SDA, UART RX…). Footprint shape decides whether a part fits; keyed plugs only go one way; the generic checker then reports reverse polarity, shorts, a supply on a signal line, I²C and UART mistakes (RX/TX must cross), 5 V outputs into 3.3 V pins, overlapping header positions, duplicates, and (in free build) missing parts.
- *Behaviour:* each board's `evaluate` runs a fixed training firmware at logic level: power path (USB, 9 V via regulator), LED current by Ohm's law (dim, normal, burnt with a wire link), sensors return the learner's input values, OLED shows readings, servo sweeps, relay clicks, the ESP32 echo divider gives working / unseen / damaging, the Pi boots only with an SD card and throttles above 80 °C without cooling, the Trainer's MCU runs only with its crystal and correct orientation.
- *Learning mode:* guided steps that complete only when the assembly really satisfies them (right part, right slot, right way round, no fault); free build reports every fault.
- *Saving:* autosaves in the browser; signed-in users save to their account (`HardwareAssembly`, owner-scoped queries, revision check against two-tab overwrites); export/import JSON, re-validated on load.
- *Limits:* not an analogue (SPICE) simulation; parts snap to predefined positions rather than any hole; modules stand upright on their headers rather than being wired with jumpers. The Uno, Pi-style and Trainer boards run fixed training firmware (run your own Arduino code in Maker Studio).

**ESP32 runs your MicroPython** (`public/micropython/`, `src/lib/hwlab/esp32-runtime.ts`). On the ESP32 board, the Code tab runs the learner's program on the official MicroPython WebAssembly interpreter (v1.29, MIT; provenance in `public/micropython/PROVENANCE.md`) inside a Web Worker. `machine.Pin`, `PWM`, `I2C`/`SoftI2C`, `time_pulse_us`, `time`, `dht` and the standard `ssd1306` driver are provided and connected to the board model: GPIO2 drives the LED, GPIO15 reads the button (internal pull-up), GPIO4 is the DHT22, GPIO5/GPIO18 the HC-SR04 through the divider, GPIO21/22 the OLED's I²C bus (the program's real SSD1306 commands and framebuffer are decoded and shown in 3D), GPIO26 the active-LOW relay. Inputs are live through a SharedArrayBuffer (the page is cross-origin isolated with COOP/COEP headers). Parts that are missing or fitted wrongly behave as on a real board: `OSError: ENODEV` from I²C, `ETIMEDOUT` from the DHT, `-2` from `time_pulse_us`.
- *Real board:* "Run it on a real ESP32" sends the same program over Web Serial (Chrome/Edge) through MicroPython's raw REPL, or saves it as `main.py`.
- *Limits:* the ESP32 chip is not emulated: no Wi-Fi, Bluetooth, timers, interrupts (`Pin.irq` raises NotImplementedError) or ADC; timing is real time, not cycle-accurate. Arduino C++ for the ESP32 is not compiled in the browser.

**Consumer unit** (`board consumer-unit`): main switch, 30 mA / 100 mA RCDs, type-B MCBs and twin-and-earth cables, every circuit checked with `lib/equipment/electrical.ts` (Ib ≤ In ≤ Iz, voltage drop, Zs, RCD protection for sockets). Pending review by a registered electrician.

**Distribution board designer** (`/tools/board-designer`; `lib/equipment/board-design.ts`, `board-schedule.ts`). The user's own installation: a main board and the sub-boards it feeds (up to 20 boards, 60 circuits each), single- or three-phase, TN-S / TN-C-S / TT, MCBs (B, C, D, to 125 A) and RCBOs, RCD groups and an incoming RCD. Each circuit is checked for Ib ≤ In ≤ Iz with ambient and grouping factors, minimum conductor size, voltage drop, Zs (or RA × IΔn), breaking capacity, the adiabatic equation, 30 mA protection, RCD type and motor starting; the board for maximum demand with diversity, phase balance, RCD overload cover and selectivity, and space. A sub-main carries the sub-board's demand back to the board that feeds it, and its Ze, fault level and used voltage drop forward; breaker and RCD selectivity between boards is checked, and a sub-board can have its own earth rod (with a warning when a TN-C-S earth is taken to another building). Auto-size picks the smallest breaker and cable that pass. Saves in the browser or to a JSON file; exports CSV and a printable schedule with blank test-result columns.
- *Status:* pending review by a registered electrician. Checked against published copies: current-carrying capacity and voltage drop of PVC singles, twin-and-earth and armoured cable (Eland Cables reproductions of BS 7671:2018 tables 4D1, 4D4, 4D5); ground temperature, soil and buried grouping (Siemens SIMARIS guide to IEC 60364-5-52); the 0.9 factor for buried cable (IET Wiring Matters, Autumn 2011). Armour resistance and area come from one maker's BS 5467 sheet. Not checked against a printed copy: regulation numbers, diversity allowances, k values and RCD rules. ZS 791 has not been compared.
  - *Limits:* copper and 70 °C ratings only: twin-and-earth and single cores up to 25 mm², steel wire armoured up to 95 mm² (XLPE armoured is sized at 70 °C because of the terminals). No ring final circuits, aluminium, or parallel cables; no let-through energy or selectivity tables from breaker makers; the fault level at the supply is entered, and is calculated only after each sub-main; bathroom zones are not modelled.

**Network lab 3D view**: the same topology as real equipment with RJ45 ports per interface; cables are patched between specific ports; pings animate along the forwarding engine's route.

## Running the checks

```bash
npm test               # includes tests/unit/equipment.test.ts (30 tests)
npm run test:e2e       # includes tests/e2e/equipment.spec.ts
```

## What comes next

The next steps are in `docs/ROADMAP_ALL_LEVELS.md` (tickets E1–E6): analogue I/O and PID for the PLC, a schematic editor and copper pours for PCB, free-form sketch-and-pad CAD, more thermal scenes, oscilloscope FFT, and exporting results from these instruments as assessable evidence.
