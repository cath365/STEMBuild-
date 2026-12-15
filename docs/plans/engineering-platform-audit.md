# Phase 0 audit: STEMBuild against the Engineering Platform plan

Date: 2026-12-11. Read-only audit of `main` at `0a12f04` (132 commits). No code was changed for it.

**Summary:** STEMBuild already has a real engineering engine for most of the plan:

- a real geometry kernel
- its own slicer, with G-code that the virtual printer follows
- an MNA circuit solver
- an AVR emulator that runs the compiled Arduino firmware
- PCB design-rule checks, with Gerber and drill export

The main gaps are not missing engines. They are:

1. **Fragmentation:** the same jobs are done by several separate tools, and work is saved in several unrelated ways.
2. **No physics engine** for robotics.
3. **No version history and no teacher access** to engineering projects.
4. **No real non-FDM printing** (SLA, SLS and the other technologies in the plan).

The plan's first instruction, to connect the tools instead of adding more, matches what the code needs most.

---

## 1. What exists, module by module

Each section lists what is real, what is partial, and what is missing.

### A. Learning and education

**Real today:**
- Courses, modules and lessons, with prerequisites and learning outcomes.
- Quizzes, rubrics, practical tasks with evidence uploads, assessments, badges and certificates.
- Classes, enrolments and assignments, plus teacher analytics and reviews.
- An AI Lab Coach.
- Offline lesson downloads.

All of this is stored in PostgreSQL through Prisma. Pages: `/dashboard/student/*` and `/dashboard/teacher/*`.

**Missing:** engineering projects are not connected to it. A teacher cannot assign a Workshop, PCB or robot project, see a student's design or mark it. Assignments today cover lessons and `Project` records, not lab documents.

### B. CAD Studio

**Real today:** the Workshop (`/workshop`, `src/lib/workshop/*`).

- Parametric parts built with **manifold-3d** in a Web Worker. Features can be driven by expressions.
- A 2D drawing board with typed AutoCAD-style commands: L, PL, REC, C, offset, fillet, object snaps, real component footprints and PLATE.
- Assembly with joints, kinematics, interference checks, blueprints (front, side and top views with dimensions, SVG/PDF), and STL / 3MF / OBJ import and export.

**Partial:**
- Dimensions exist on blueprints, but not as constraints you can edit.
- No layers on the drawing board.

**Missing:**
- STEP export (STEP import was added in Phase 2 step 5).
- DXF export.
- General 3D edge fillets. This limit is already stated in the app.

**Duplicates:**
- *Design & 3D Print Studio* (`/tools/design-studio`, `src/lib/design/*`) is a second sketch → 3D → print tool.
- *CAD & 3D Printing Lab* (`/tools/3d-printing`, `src/lib/equipment/print3d.ts`) has its own parametric parts and its own slicer.
- `/3d-lab` and Maker Studio (`/studio`) have 3D benches as well.

### C. Electronics and PCB

**Real today:**
- Circuit simulator (`src/lib/circuit-sim/engine.ts`): modified nodal analysis. Covers sources, R, L, C, diodes, LEDs, Zeners, NPN transistors and op-amps.
- Maker Studio (`/studio`):
  - breadboard wiring with validation
  - **avr8js**, which runs the compiled Arduino firmware
  - an in-browser avr-gcc compiler that also works offline
  - an ESP32 MicroPython runtime
- PCB Studio (`/pcb-studio`, `src/lib/pcb/*`):
  - schematic with ERC and forward annotation
  - copper layers and pours
  - a DRC driven by fab presets
  - Gerber RS-274X X2, Excellon drill files, BOM and pick-and-place in a zip

**Partial:**
- PCB Studio saves only in the browser (`stembuild-pcb-studio-v1`), not to the account.
- The breadboard simulator and the MNA simulator are separate engines.

**Missing:** SPICE netlist import and export, and KiCad file exchange.

### D. Robotics

**Real today:**
- Robot builder and robot CAD workspace.
- Robot kits with a real L298N and HC-SR04 sensor model.
- Robot arena: differential drive from the wheel speeds, a distance sensor, and obstacles.
- Workshop joints driven by the servos and motors in the circuit.
- Saved to the account (`RobotBuild`).

**Partial:** movement is kinematic. There is no mass, friction, torque limits or collision response.

**Missing:** a physics engine. Rapier, as the plan suggests, is not a dependency.

### E. Virtual manufacturing (FDM)

**Real today:**
- Workshop slicer (`src/lib/workshop/slicer.ts`): walls, skin, ±45° infill, support columns, multi-colour, and Marlin G-code.
- An independent G-code interpreter that checks the file: bounds, homing, heating and layer order.
- A virtual printer controller that executes exactly those moves in simulated time.
- Printer profiles, filament settings, print time and material estimates, and material warnings (for example, ABS warping on an open printer).
- A first-layer check in the printer panel, and print-failure lessons in the Printing Lab.

This already meets the plan's test: *"observe the printer following the actual toolpath"*.

**Partial:**
- The failure simulation is teaching material, not physical.
- It has no adaptive layers, bridging detection, tree supports or seam control. These limits are already stated in the app.

**Missing:**
- CuraEngine / PrusaSlicer. Not needed for learning; possible later as an optional server job.
- **SLA / MSLA / DLP / SLS / metal / binder jetting**: none. Each needs its own workflow, as the plan says.

### F. AI Engineering Coach

**Real today:**
- AI Lab Coach sessions, steps and logs, stored in the database. It goes through Vercel AI Gateway (`openai/gpt-6-luna`).
- "Describe it, AI designs it" in the Workshop. It produces a parametric part, which is validated and then built by the kernel before it is accepted.

**Missing:** the coach cannot read lab documents (a Workshop project, a PCB DRC report, a slicer warning), so it cannot explain *this* project's failure.

### G. Offline, mobile and PWA

**Real today:**
- A service worker and installable PWA.
- "Make available offline" for the labs, including the 53 MB compiler.
- Offline lesson checkpoints, and sync status for lessons.

**Missing:**
- Offline sync for engineering projects. The new account save keeps the browser copy, but it does not queue saves made while offline.
- Touch controls in the Workshop and on the drawing board have not been checked on Android.

---

## 2. Persistence: the most important finding

Engineering work is saved in **four server tables** and **about 15 browser-only keys**, each with its own format:

| Saved to the account | Saved only in the browser |
|---|---|
| `StudioProject` (Maker Studio) | PCB Studio, Design Studio, Printing Lab |
| `HardwareAssembly` (hardware lab) | 3D lab, circuit simulator, virtual Arduino |
| `RobotBuild` (robot builder) | Workshop My Parts, developer studio |
| `EngineeringProject` (Workshop, added today, with a `kind` column) | |

The plan asks for *"a shared project identity and typed module-specific data rather than unrelated project systems for each laboratory"*.

`EngineeringProject` (`ownerId`, `kind`, `docId`, `doc`, `revision`) was built for exactly that. It is the natural shared table. What it still needs:

- a **version history** table: snapshots on manual save, with the revision and a note
- **members and permissions**, so a teacher can read a student's project
- links to **files**: large meshes and exports in the existing private Blob store
- links to **assignments**
- **simulation runs and results**, later

## 3. Duplication to resolve before adding anything

| Job | Tools doing it today | Suggested owner |
|---|---|---|
| Sketch → 3D part → print | Workshop, Design Studio, Printing Lab | Workshop |
| Slicing / G-code | `workshop/slicer.ts`, `equipment/print3d.ts` | `workshop/slicer.ts` |
| Circuit simulation | MNA engine, Maker Studio simulation | keep both: they teach different things. Document which is which. |
| 3D bench / assembly | 3D lab, Maker Studio 3D, Workshop | Workshop for design; 3D lab as guided lessons |

Retiring a tool means redirecting its route and moving its lessons. No working feature should be removed without your approval (`docs/PRODUCT-VISION.md`).

## 4. Risks noticed

- **Production deploy path.** `vercel.json` runs `prisma migrate deploy` in every build, so a migration that fails stops the release. That is good, but it is the only migration gate.
- **Scale of client bundles.** The Workshop UI is about 3,400 lines across many components. Low-end Android performance has not been measured.
- **No physics engine yet.** Adding one later should go in a worker so the UI never blocks (the plan's "browser-first, not browser-only" rule).
- **Scope.** `docs/PRODUCT-VISION.md` (decision of 2026-11-29) says new effort goes mainly into the Workshop, and enclosure work deploys to a **preview URL only** until it has been print-tested. The new plan widens the scope (PCB, robotics physics, non-FDM printing). That decision needs updating by the owner.

## 5. How the reference images map to the code

| Reference | Closest existing feature | Gap |
|---|---|---|
| Breadboard + Uno circuit editors | Maker Studio, circuit simulator | multimeter probes on the breadboard view |
| Robot work-cell simulators | Workshop joints, kinematics, scenarios | conveyors, pick-and-place targets, physics |
| Chassis drawing → 3D → print → build | drawing board + PLATE + footprints → Workshop → slicer → assembly guide | a robot-car chassis template that runs the whole chain |
| Print failures (warping, extrusion, first layer) | slicer warnings, Printing Lab lessons | showing the failure *on the virtual print* when the settings would cause it |

## 6. Recommended Phase 1: Engineering Workspace foundation

Do this in small, separately tested steps.

1. **One project list.** *My engineering projects* in the student dashboard, listing every `EngineeringProject` with kind, name, updated time and an Open button.
2. **Version history.** A new `EngineeringProjectVersion` table: a snapshot on manual save and before restoring, with restore and a simple comparison.
3. **Teacher access.** Read-only for teachers of the student's class, enforced on the server.
4. **Move PCB Studio and Maker Studio** onto `EngineeringProject` (kinds `pcb` and `studio`), keeping the old data readable.
5. **Offline save queue.** Saves made while offline are kept and sent when the connection returns, with visible status.

**Acceptance test:** a student creates a Workshop project and a PCB project, edits them offline, reconnects, finds both in one list on another device, and restores an earlier version. Their teacher can open them read-only; another student cannot.

Phases 2 to 7 should follow the plan's order, each starting from this audit's gaps rather than a fresh build.

## 7. Phase 2: CAD Studio (2026-12-11)

Most of the plan's 3D list already exists in the Workshop and is kept as it is: primitive solids, parametric dimensions (expressions), extrusion, booleans, transforms, camera controls, inspection (volume, watertight, measure tool) and STL / 3MF export. The gaps are on the 2D side, so Phase 2 works on the Workshop drawing board, in small steps:

1. **DXF and SVG export of the plan.** *Done.* `src/lib/workshop/plan-export.ts`. R12 DXF in millimetres, exact (true circles and arcs, fillets as bulges), with layers OUTLINE, HOLES, LINES (and GUIDES only when asked). Holes are exactly as drawn: FDM compensation is a print setting, not part of a cutting file. Checked with ezdxf (0 audit errors), the unit tests and `tests/e2e/workshop-plan-export.spec.ts`.
2. **Regular polygons and typed edits.** *Done.* `src/lib/workshop/transform.ts` and the board commands. `POL` (sides, centre, radius to the corners, or with F to the middle of a side, as a nut is measured; typed sizes sit on a flat side); `M` move, `CO` copy (repeats), `RO` rotate, `SC` scale (factor, or R: a measured length and the length it should be), `E` erase. Pick by clicking, or choose a shape first. Each edit is one undo step. A placed part acts as a whole, turns only in 90° steps and never scales. Checked by `tests/unit/workshop-sketch-edits.test.ts` and `tests/e2e/workshop-board-edits.spec.ts`.
3. **Dimensions.** *Done.* `src/lib/workshop/dims.ts`. `DIM`: click an edge (aligned, or H / V for horizontal / vertical), a circle (diameter, or R for radius) or an arc (radius), then click where the line goes. The value is always measured from the geometry, and the dimension moves with its shape. Driving: type a new value right after placing, or later in the Dimensions list, and the shape stretches to it (the left or bottom end stays put; points beyond the other end move, so an L-bracket's leg gets longer). A placed part's size cannot be driven. Dimensions save with the sketch, show in the SVG, and go in the DXF on a DIMS layer only when *Dims* is ticked, so a laser cutter never cuts them. Checked by `tests/unit/workshop-dims.test.ts`, ezdxf (0 errors) and `tests/e2e/workshop-dims.spec.ts`.
4. **Layers.** *Done.* `src/lib/workshop/layers.ts`. `LA name` (or the Layers panel) makes a layer current; new shapes go on it, copies and offsets keep their source's layer, and a placed part's pieces share one. Hidden: off the plan, not picked or snapped to, and left out of the DXF and SVG, but still built in 3D, so hiding never changes the part. Locked: shown and snapped to, but nothing on it can be picked, moved, erased, filleted or driven. Each shape's layer can be changed in the shape list. In the DXF, a layer other than Default prefixes the role (e.g. `LID_OUTLINE`, `LID_HOLES`). Saved with the sketch. Checked by `tests/unit/workshop-layers.test.ts`, ezdxf (0 errors) and `tests/e2e/workshop-layers.spec.ts`.
5. **STEP import.** *Done* (approved by the owner, 2026-12-12). `src/lib/workshop/step-import.ts` with Open CASCADE (`occt-import-js` 0.0.23, LGPL-2.1, served unmodified from `public/workshop`, 8 MB, loaded only when a STEP file is opened, in its own worker). Each solid body becomes one fixed shape with its name and colour, in millimetres, curves within 0.02 mm where the 40,000-triangle limit allows; it can be moved, cut and drilled, but the original CAD steps and exact surfaces are not kept, so there is no STEP export. Open surfaces, assemblies kept in several files, and shapes the reader gets wrong (a CATIA sample: wrong side of a sphere) are refused with the reason. manifold-3d stays the kernel for printing. Acceptance test: `tests/e2e/workshop-step-import.spec.ts`.

**Acceptance test:** a student draws a dimensioned bracket on the board, makes it 3D, and exports both an STL that passes the printability check and a DXF that opens in other CAD with the same dimensions.

## 8. Phase 3: Electronics and PCB Laboratory (2026-12-11)

What exists is kept: the schematic circuit lab (`/tools/circuit-simulator`, a real MNA solver with meters), Maker Studio (`/studio`: breadboard, avr8js running the compiled sketch, ESP32 MicroPython) and PCB Studio (ERC, DRC, Gerber / Excellon). The gap the plan's acceptance test exposes is Maker Studio's breadboard: its LEDs, dividers and warnings come from per-part rules (a path search and `(V − Vf) / (R + 15)`), not from a solved circuit, so it cannot show true voltages and currents, two LEDs sharing a resistor are wrong, and a pin's total current is never known. Phase 3 steps:

1. **Solve the breadboard.** A DC operating-point solver (modified nodal analysis, piecewise-linear LEDs) in `src/lib/circuit-sim/dc.ts`, cross-checked against the circuit lab's engine; Maker Studio's circuit mapped onto it (pins as sources with the ATmega328P's output resistance, INPUT_PULLUP as its pull-up, rails, batteries, resistors, LDRs, potentiometers, LEDs). The Inspector shows each part's simulated voltage, current and power; parts modelled by behaviour only are labelled as such. The existing part behaviour is not rewritten. **Done (2026-12-11):** `src/lib/studio/solve.ts`; Inspector "Simulated (DC solve)" section; tests `tests/unit/studio-solve.test.ts` (hand-calculated cases + agreement with `engine.ts` within 10 nA) and `tests/e2e/maker-studio-solve.spec.ts` (5V → 220 Ω → red LED reads 12.8 mA / 2.81 V / 35.8 mW, follows a change to 1 kΩ, servo labelled). Limits: PWM pins are solved at their HIGH level (not averaged); LED forward voltages are typical values; parts with their own electronics (servos, sensors, displays, the traffic-light module) are not in the solve.
2. **Multimeter.** Probes on any two pins or holes: volts (DC), and current and power of the part between them, from the solve. **Done (2026-12-11):** `meter()` in `src/lib/studio/solve.ts`; Multimeter button in the Maker Studio toolbar, display at the top of Properties, probes marked on the board (2D view). Black starts on GND; probes can be swapped; works while the sketch runs. Tests: `tests/unit/studio-solve.test.ts` (rail, resistor, LED via a breadboard hole, reversed probes, battery, floating pin) and `tests/e2e/maker-studio-solve.spec.ts`. The current shown is the solved current of the part between the probes; the panel says a real meter must be put in series for that.
3. **Errors from the solved circuit.** Pin current over 20 mA (recommended) and 40 mA (absolute maximum), the 5 V supply over its limit, LEDs over their rating: the real computed mA, what it means and how to fix it, with the part highlighted. **Done (2026-12-11):** `solveWarnings()` and `LIMITS` in `src/lib/studio/solve.ts`, sources in the code: ATmega328P 20 mA recommended / 40 mA absolute maximum per pin and 200 mA total; Uno 5V 500 mA (USB, fuse) and 3V3 50 mA; typical 5 mm LED 20 mA continuous / 30 mA maximum, with the resistor to use worked out from the solve; ¼ W resistors. Shown in the Check tab (counted), in the Inspector, and as a red/amber outline on the part. For solved LEDs these replace the per-part rule's estimate. The Phase 3 acceptance test runs in the browser (`tests/e2e/maker-studio-solve.spec.ts`) on the 5V pin; the same with a sketch running needs the online compiler, not available in the test environment.
4. **Breadboard → PCB.** Send a Maker Studio circuit to PCB Studio as a schematic with the same nets, so one project goes from breadboard to board. **Done (2026-12-11):** `src/lib/studio/to-pcb.ts`; Maker Studio File → Send to PCB Studio, received once by PCB Studio (`/pcb-studio?from=maker`, undoable). Resistor, LED, push button, battery (screw terminal) and the IRLZ44N MOSFET get their verified footprints; the Arduino's used pins and every part without a verified footprint become off-board pin headers (no footprint is made up). Nets are net labels on each pin (GND, +5V, +3V3 as power labels; Arduino nets by pin name); unwired part pins stay unconnected so PCB Studio's check reports them; spare header pins are flagged no-connect. The board is synced from the schematic on arrival. Tests: `tests/unit/studio-to-pcb.test.ts` (checked with PCB Studio's own netlister and file validation) and `tests/e2e/maker-studio-solve.spec.ts`.
5. **SPICE netlist export** of both labs, for checking in other simulators. **Done (2026-12-11):** writer `src/lib/circuit-sim/spice.ts`; Maker Studio (`src/lib/studio/spice.ts`, File → Export SPICE netlist: exactly the elements the DC solve uses, via `breadboardElements()`) and the circuit lab (`src/lib/circuit-sim/spice-lab.ts`, Export SPICE: the engine's values; `.tran` when capacitors, inductors or AC are present). LEDs and diodes are written as exponential diodes matched to our straight-line model at 10 mA. Op-amp, 555 timer, relay and Maker Studio's behaviour-only parts are listed in the file, not faked. Verified by an independent Newton re-solve of the exported netlists in `tests/unit/spice.test.ts` (resistive circuits equal; LED circuits within 3 %) and downloads in `tests/e2e/spice-export.spec.ts`. **Not verified in ngspice itself**: running the ngspice engine package was not permitted in this environment.

**Acceptance test:** a student wires an LED with a too-small resistor to a pin, runs it, reads the LED current and pin current on the multimeter, sees the error explained with the real numbers, fixes the resistor and sees the values fall into the safe range.

## 9. Phase 4: Virtual 3D Printing Laboratory (2026-12-11)

What exists (section 1E): the Workshop's own FDM slicer on manifold-3d (`src/lib/workshop/slicer.ts`: walls, skin, ±45° infill, support columns, multi-colour, Marlin G-code), an independent G-code check, and a virtual printer that executes exactly those moves. It is a real slicer (geometry → toolpaths → G-code), so the plan's "use an actual slicing engine" is met without CuraEngine/PrusaSlicer (both AGPL; possible later as an optional server job, an owner decision). Nothing exists for resin or powder printing.

Steps:

1. **FDM, proven end to end from an imported model.** **Done (2026-12-11):** `tests/e2e/printing-fdm-import.spec.ts` builds a binary STL of a hexagonal prism, imports it into a blank part (the kernel reports a closed solid, 30.0 × 26.0 × 12.0 mm), powers on and homes the default printer, slices (59–61 layers), and reads the downloaded G-code independently: every outer-wall point of layer 31 lies within 0.05 mm of the hexagon moved inward by half a line, and the top extruded layer is at 12 mm. It then inspects layer 31 in the printer and watches the printer heat and print layer after layer. No app change was needed.
2. **Resin: SLA, MSLA, DLP.** **Done (2026-12-12):** `src/lib/print/resin.ts` (profiles, supports, slicing, masks and laser paths, time, resin), `resin-hollow.ts` (hollowing, vent and drain holes, trapped resin, suction), `resin-machine.ts` (virtual printer) and the Workshop's resin panel; acceptance test `tests/e2e/printing-resin.spec.ts`. Not checked against a real printer; exposure, lift, wash and cure times are typical values; no .ctb/.form export. The plan for this step was: its own workflow and engine, not FDM's: real resin printer profiles (laser SLA, LCD MSLA, projector DLP: XY resolution, build volume, layer heights, exposure, lift); tilted orientation and resin supports (tip contacts, raft); hollowing with drain holes, and a warning for sealed cavities (suction, trapped resin); slicing each layer to what the machine exposes (MSLA/DLP: the pixel mask at the screen or projector resolution; SLA: the laser's outline and hatch vectors); print time from layer count × (exposure + lift/retract), not toolpath length; resin volume; wash and cure steps; a virtual printer that shows each layer's exposure and the peel.
3. **Powder bed: SLS, metal powder-bed fusion, binder jetting.** **Done (2026-12-12):** `src/lib/print/powder.ts` (three printer profiles, packing, metal supports, shrinkage, laser paths, time, powder use), `powder-machine.ts` (virtual printer) and the Workshop's powder panel; acceptance test `tests/e2e/printing-powder.spec.ts`. Not checked against real machines; laser settings, spreading time and shrinkage are typical values; packing uses each part's bounding box; no heat or stress simulation. The plan for this step was: its own workflow: parts nested in the build volume; SLS needs no supports (the powder holds the part), metal needs supports and anchors to the build plate (heat and residual stress), binder jetting prints a binder mask per layer and the green part shrinks when sintered; laser scan vectors with the hatch rotated each layer (SLS, metal); time dominated by build height and recoating; post-processing (depowdering, stress relief and removal from the plate, sintering).
4. **One choice of technology.** **Done (2026-12-12):** `src/lib/print/compare.ts` (five processes, each sliced by its own engine; suggestion rules), the Workshop's "Compare all" tab (`compare-lab.tsx`); acceptance test `tests/e2e/printing-compare.spec.ts` checks that the table's times equal each tab's own. Also made the resin, metal and line-fill slicing fast enough for enclosure-sized parts. Limits: cost is material only, at typical prices the user can change; strength, heat and work after printing are typical statements, not calculated; the thin-wall check finds upright walls only. The plan for this step was: in the Workshop's Print workspace, so one model goes to any process, with a comparison (time, material, accuracy, post-processing) computed from the real slices.

**Phase 4 acceptance test (from the plan):** a student can import a model, configure a supported printer, slice it, inspect the generated layers and observe the printer following the actual toolpath. FDM: passes (step 1). Resin: passes (step 2). Powder: passes (step 3). Comparison: passes (step 4).

## 10. Phase 5: Robotics Laboratory (2026-12-12)

What exists (section 1D): the 3D Workshop already runs the learner's own compiled sketch on an emulated ATmega328P, with a circuit, an HC-SR04 that measures the real 3D scene, servo joints, and saved test scenarios with reports. The Robot Builder has robot kits and arenas, but they move robots at a fixed speed, with no mass, grip, motor limits or collision response. Phase 5 is built in the Workshop on that engine; the Robot Builder stays as it is.

Steps:

1. **Motors with real electricity.** **Done (2026-12-12):** `src/lib/robotics/drivetrain.ts` (battery → L298N → TT motor → shaft), an L298N part in the circuit engine and in Maker Studio, wiring pins for the TT motor and L298N in the Workshop, and wheel joints driven by a motor. Tests: `tests/unit/robotics-drivetrain.test.ts` (hand-worked numbers) and `tests/e2e/robotics-motor.spec.ts`. The model is fitted to published figures for one motor at 6 V (Adafruit 3777), the ST L298 datasheet and typical AA cells; wheel inertia and braking loss are assumptions. Wheels are off the ground. Not checked against a real motor.
2. **A robot that drives.** A physics engine moves the robot in an arena: mass, wheel grip and slip, caster, walls and obstacles that push back, motors that slow under load and stall against a wall. The plan suggests Rapier (Apache-2.0), tried first in an isolated proof of concept. Acceptance: straight-line speed, turning circle and stopping distance agree with hand calculations, and a robot pushed against a wall stalls its motors or slips its wheels, whichever comes first by hand calculation. **Done (2026-12-13):** Rapier 2D (`@dimforge/rapier2d-compat` 0.21.0, Apache-2.0, tried first in a separate proof of concept) keeps solid things apart in `src/lib/robotics/arena.ts`; the robot's own tyres, caster, weight and motors are `src/lib/robotics/rover.ts`, solved together every millisecond. `src/lib/robotics/robot.ts` finds the robot in the learner's assembly (which wheels, which motor drives each, mass from the parts, one ball caster) and explains what stops it driving. A ready-made robot car (`src/lib/robotics/robot-car.ts`), an arena with walls and the purple test cubes as 100 g cardboard boxes, the robot drawn moving in the 3D view, and the HC-SR04 measuring the arena as it moves. Tests: `tests/unit/robotics-rover.test.ts` (weight on each wheel, top speed, turning circle, coasting distance, slip on ice, a wall stalling the motors or slipping the wheels, all against hand calculations), `tests/unit/robotics-arena.test.ts` (the car in its arena: driving into a wall, a swapped motor, pushing a box, the sensor, what stops it driving), `tests/e2e/robotics-drive.spec.ts`. Assumed, not measured: tyre grip 0.7, caster drag 0.1, plastic on cardboard 0.3, box mass 100 g. Limits: flat level floor, nothing tips or climbs, exactly one ball caster. Not checked against a real robot.
3. **Robot car template and sensors.** A robot car that opens ready assembled, wired and programmed; the HC-SR04 and line sensors read the arena as the robot moves; live readouts and a chart of sensor and motor values; pause and step to debug the control logic. Acceptance: the stock obstacle sketch drives the robot round obstacles without touching them, and a wiring or code fault shows as the fault it is. **Done (2026-12-14):** two ready cars (`src/lib/robotics/robot-car.ts`), one that avoids obstacles and one that follows a line; the line and its sensors (`src/lib/robotics/track.ts`); a chart of sensors and motors that can be saved as a CSV file marked as simulated (`src/lib/robotics/recorder.ts`); a table of what the program does with each pin, with code that does not match the wiring pointed out (`src/lib/workshop/pin-watch.ts`); pause, and step on by 20 ms, 0.1 s or 1 s of the robot's own time. Tests: `tests/unit/robotics-sketches.test.ts` (the compiled sketches on the emulated Uno: two minutes round the boxes without touching one, once right round the line, and three faults), `tests/unit/robotics-track.test.ts`, `tests/e2e/robotics-line.spec.ts`. Assumed, not measured: the size of the spot a line sensor sees and the darkness at which it switches. Limits: the line is one fixed shape; sunlight and shiny floors are not modelled. Not checked against a real robot.
4. **Tests and the real robot.** Arena scenarios in the Testing Lab (reach the goal, do not touch the wall), reports that say what was simulated and what was assumed, and the hand-over to a real robot: wiring list, sketch, wheels-off-the-ground checklist. Uploading to a real board stays a separate, explicit action. **Done (2026-12-14):** driving steps for the Testing Lab (reach a goal, go once round the line, drive a distance, touch nothing), judged by a referee that watches every emulator frame (`src/lib/robotics/referee.ts`) and by contacts looked for every 4 ms, so a short knock is not missed. Both ready-made cars come with a test. The obstacle car's goal is placed where it only gets by using its sensor: the same sketch made to ignore its sensor fails. Reports list what was simulated, what was assumed (read from the constants the simulation uses) and what the test does not show, and go out of date when the arena changes (`src/lib/workshop/evidence.ts`). The hand-over (`src/lib/robotics/handover.ts`) gives a wiring list, the sketch, a checklist (battery off, wheels off the ground, floor), the numbers to adjust, and one document with room for what the real robot did. The existing USB upload is offered there only after the first checks are ticked, behind two clicks and the browser's own board chooser. Tests: `tests/unit/robotics-tests.test.ts`, `tests/unit/robotics-arena.test.ts`, `tests/unit/robotics-sketches.test.ts` (the good and the blind sketch, at 17 ms and 50 ms frames), `tests/e2e/robotics-tests.spec.ts`. Where the screen draws slowly the emulator now runs several slices between two pictures (`keepUp` in `src/lib/avr-browser-engine.ts`): on the test computer, with software graphics, the same 25 s run went from over 24 minutes to under 8. Limits: how often the sensors are read depends on the computer, so the route and the times differ a little between computers (the goal was reached after 25 s at 17 ms frames and 31 s at 50 ms); the ready-made cars have no supply for the Uno once USB is unplugged, which the checklist points out but the kit does not solve; plug types in the wiring list are those of the usual modules. Not checked on a real robot, and the upload from this panel was not tried with a real board.

**Phase 5 acceptance test (from the plan):** a student can construct a supported robot, program it and observe behaviour based on the configured physics and sensor inputs. Met in simulation by steps 1 to 4 (2026-12-14). What is left is a real robot: build one from the hand-over and write down where it differs.
