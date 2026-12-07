# STEMBuild 3D Engineering Workshop — audit and plan

Branch: `workshop` (from `447bba4`, tagged `rollback-before-workshop`). Nothing here reaches
production until each milestone is tested and the owner approves the deployment.

## Milestone 1 — audit of what exists

| System | Where | What it really does | Reuse in the Workshop |
|---|---|---|---|
| Maker Studio circuit engine | `src/lib/studio/circuit.ts`, `parts.ts`, `doc.ts` | ~40 parts with real pin definitions; nets by union-find over wires, breadboard strips and inserted legs; `simulate()` gives LED brightness, servo angle (from the real pulse width), motor direction/speed (H-bridge + PWM), relay, displays, sensor voltages | **Electrical layer as-is.** A Workshop project embeds a `StudioDoc`; 3D bodies reference its part ids. No second wiring engine. |
| AVR runtime | `src/lib/avr-browser-engine.ts` | Real avr-gcc (WASM) compile, avr8js ATmega328P at 16 MHz, PWM, pulse widths, HC-SR04 echo timing, DHT, I²C LCD/OLED, UART in and out | **Firmware layer as-is** (the learner's own code). Runtime loop currently lives inside `maker-studio.tsx`: extract a `StudioRuntime` module so both UIs share it. |
| Experiment framework + virtual builds | `src/lib/studio/experiments/*` | Wiring rules checked against nets, sketches generated for the learner's pins, "working" judged from recorded simulation samples, test-bench assessments | Reuse rules and the dustbin / obstacle-robot definitions for the reference projects' checks. |
| ESP32 MicroPython | `public/micropython/*`, `src/lib/hwlab/esp32-runtime.ts` | Official MicroPython WASM in a sandboxed worker, `machine` shim | Later milestone (Uno first; ESP32 controller in the Workshop after M8). |
| 3D Hardware Lab | `src/lib/hwlab/*`, `components/hwlab/scene.ts` | Real board footprints, slot/footprint/net checks, owner-scoped `HardwareAssembly` table | Footprint data for boards; storage pattern for Workshop projects. |
| Maker Studio 3D bench | `components/studio/bench-scene.ts` | three.js scene of the circuit at real size (mm) | Component 3D models (Uno, HC-SR04, servo…) reused as electronics bodies. |
| 3D Lab robot / arena | `src/lib/robot-*.ts`, `components/robot-*.tsx` | Fixed kit, cm units, **scripted** arena behaviour (not the learner's code) | Not reused for simulation (it is a demonstration). Its learning content stays. |
| 3D printing lab | `src/lib/equipment/print3d.ts`, `components/tools/print-lab.tsx` | 4 parametric part kinds, analytic cross-sections, STL, G-code, design checks | Material table and print checks reused; slicing generalised to any mesh (below). |
| PCB Studio | `src/lib/pcb/*` | Schematic, layout, DRC, Gerbers, 3D, zip writer | `src/lib/zip.ts` for exports; later: a custom PCB as a Workshop body. |
| Persistence | Prisma: `StudioProject`, `HardwareAssembly`, `ActivityProgress`… | Owner-scoped JSON documents with revisions | Same pattern: `EngineeringProject`, `EngineeringPart` tables (**needs an approved migration**; until then: browser storage + project files). |
| Offline | `public/sw.js`, `src/lib/offline-labs.ts` | Labs and compiler saved on request, fingerprint-checked | Workshop page added to the offline set. |

## Decisions

- **Geometry kernel: manifold-3d** (Apache-2.0, maintained): robust booleans, always-watertight meshes, extrude/revolve, 2-D cross-sections with offset. Runs in a Web Worker.
- **Slicer: STEMBuild's own**, built on manifold cross-sections (owner's decision, 2026-11-19): perimeters by inward offset, rectilinear infill, top/bottom solid layers, overhang and support detection, bed and build-volume checks. G-code checked in tests by an independent parser that re-simulates extrusion. Labelled as STEMBuild's slicer, not an industry one.
- **No new wiring or firmware engine**: StudioDoc + `simulate()` + the AVR runtime.
- **Physics: purpose-built and stated**: kinematic joints (revolute, prismatic, fixed) driven by actuator outputs; differential-drive car with wheel speed from the simulated motor driver, wheel slip ignored; collisions by bounding volumes; ultrasonic distance by ray-cast against the scene. Each model lists what it does not model.
- **Audio**: Web Audio synthesis driven by simulated speed (servo, DC motor, printer axes); silent when motion stops.

## Milestones (each tested before the next)

1. Audit and plan (this document). ✔
2. Workshop workspace: empty project, 3D viewport in mm, library / properties / bottom panels, selection and transform, browser autosave, project file.
3. Parametric part editor (primitives, sketch + extrude, holes, fillets/chamfers via rounded profiles, booleans, mirror, patterns, parameters), mounting points, fit checks with measured explanations.
4. Mesh checks, STEMBuild slicer, toolpath viewer, virtual print driven by the G-code, **Save to My Parts**.
5. Electronic bodies linked to StudioDoc parts; 3D wiring to real pins; existing electrical checks.
6. Shared runtime: firmware → nets → actuators → joints / drive physics → sensors → firmware; audio.
7. Smart dustbin end to end. 8. Robot car end to end. 9. Diagnostics, build documentation, account storage (approved migration). 10. Performance, security and full validation report.
