# Project Vision — read this before every task

## What we are building
A browser-based CAD tool (in the spirit of AutoCAD / Fusion 360, but simpler) for **makers, engineers and developers building embedded-systems projects**.

The core problem: a user has an idea (e.g. "ESP32 weather station with an OLED and a DHT22 sensor") but no enclosure, mounts or frame to hold the parts. Our tool lets them:
1. Pick their real electronic components from a library.
2. Arrange them in 3D.
3. Auto-generate printable parts around them (enclosure, mounts, brackets, frames).
4. Print the parts on an FDM printer.
5. Assemble the printed parts like building blocks — no glue, minimal screws.

If a feature does not help this journey, it is not a priority.

## The user journey (build the product around these 6 steps)
1. **Start from the user's idea** — three ways in, all on the first screen:
   - **Describe the idea** in plain words ("a robot arm that picks up small objects", "a box that shows temperature on a screen"). An AI assistant suggests a template, the components needed, and a wiring plan. The user can accept, change or ignore each suggestion.
   - **Pick a template** (robot arm, robot car, weather station, plant monitor) or start empty.
   - **Upload their own model** (see "Importing models" below) and build on it.
2. **Pick real components** from the library (Arduino Uno, ESP32, LCD, OLED, button, servo, sensor…). Each one is a real, dimension-verified part.
3. **Wire it** — the system helps connect components to the right pins and checks the wiring is safe.
4. **Shape it** — the system generates the printable parts (blocks, mounts, arm links, enclosures). The user can adjust them or draw simple extra parts (bot body, frame, bracket) with easy tools.
5. **Print** — every part laid flat, print time per part, export.
6. **Assemble + connect** — step-by-step guide: which printed part goes where, which component mounts where, which wire goes to which pin, then upload the starter code.

## Real components and real wiring
Every component in the library is a real product with:
- Verified dimensions, mounting holes and port positions (with datasheet source).
- **Pins**: name, type (digital, analog, PWM, I2C SDA/SCL, SPI, UART, power, ground), voltage level (3.3 V or 5 V), current limits.
- Connector type on the real part (male header, female header, JST, servo 3-pin, screw terminal) so the guide says which wire to use (male-female Dupont, etc.).

### Wiring workspace
- A **wiring view** (2D schematic-style, like Fritzing) showing components and wires, in sync with the 3D project.
- **Auto-wire suggestion:** when a component is added, suggest which pins to use (e.g. LCD I2C → A4/A5 on Uno, GPIO21/22 on ESP32). User can change any wire.
- **Safety checks with plain-language warnings:**
  - 5 V part on a 3.3 V-only pin (e.g. ESP32 GPIO) → warn, suggest level shifter or 3.3 V part.
  - Two parts on the same pin, or a pin that cannot do the job (servo on a non-PWM pin).
  - Too much current: servos/motors powered from the board's 5 V pin → warn and suggest an external supply (important for robot arms).
  - Missing common ground between supplies.
- **Wire routing in 3D:** wires go through the block wire tunnels; the system checks each wire has a path and estimates wire length.
- **Outputs:** pin table, wiring diagram (PNG/PDF), shopping list (components + wires + screws), and **starter code** (Arduino sketch / MicroPython) with the chosen pins already filled in.

## Mechanical templates (multi-part builds)
Some projects are made of many moving printed parts. Provide parametric templates:
- **Robot arm:** base (with turntable), shoulder, upper arm, elbow, forearm, wrist, gripper. Each joint has a servo mount for a chosen servo (SG90, MG90S, MG996R) and a matching horn coupling; links have adjustable length; bearing or pin options at joints.
- **Robot car:** chassis blocks, motor mounts (TT gear motor / N20), wheel hubs, caster mount.
- **Pan-tilt mount, sensor tower, plant monitor stand.**
- Each template is a set of separate printable parts that connect with the standard block connectors or joints.
- In 3D, joints can be moved (rotate the arm's shoulder, elbow, etc.) to check range of motion and collisions before printing.
- User picks which parts to print — e.g. reprint only the gripper.

## Importing models (users bring their own designs)
Users can upload a model they made elsewhere or downloaded, and print it or build on it.
- **Formats:** STL, 3MF, OBJ (mesh) and STEP (exact CAD solid). STEP imports as real editable geometry through the CAD kernel. Mesh files (STL/OBJ/3MF) import as fixed shapes: they can be moved, scaled, cut, have holes and connectors added (boolean operations), but not edited step by step.
- **On upload, check and fix automatically, with a plain-language report:**
  - Units: detect if the model looks like it was made in inches or is tiny/huge, and offer to rescale.
  - Broken meshes: holes in the surface, flipped faces, not watertight → try to repair, and tell the user what was fixed.
  - Fits the print bed? If not, offer to scale down or split it into parts with connectors.
  - Printability: thin walls, overhangs, best flat face to put on the bed.
- **Build on an imported model:** add component mounts (e.g. put an Arduino inside an uploaded robot body), add holes from the hole presets, add block connectors so it joins the block system, add wire tunnels.
- **Licence field:** when a user uploads a downloaded model, ask for its source and licence (e.g. from Printables/Thingiverse, CC-BY) and keep it with the project. Warn before sharing a project if the licence does not allow it.
- File size limit and a progress bar for big files; processing runs in a web worker so the app does not freeze.

## Printing
- Export each part as STL or 3MF (3MF keeps units and multiple parts on one plate) for the user's slicer (Cura, PrusaSlicer, Bambu Studio, OrcaSlicer).
- Show estimated print time and filament per part (rough estimate is fine; label it as an estimate).
- Later (not now): send directly to a printer via OctoPrint/Klipper/Bambu, and a school print queue.

## Easy drawing tools (for non-CAD users)
For custom parts like a bot body, a frame or a bracket:
- **Shape blocks:** box, cylinder, plate, L-bracket, tube, rounded box — drag and resize with numbers.
- **Frame builder:** draw a frame from straight beams (like aluminium-extrusion style) with automatic joints at the corners.
- **Plate with holes:** draw an outline, click to add holes from the hole presets.
- **Snap to the grid and to the block standard**, so drawn parts can connect to blocks.
- The full sketcher is still available for advanced users.

## Who the user is
- Engineers, students, hobbyists, embedded developers, teachers and researchers.
- They know (or are learning) electronics. They are NOT necessarily CAD experts.
- They think in components ("I need to mount an Arduino Uno and a servo"), not in sketches and extrusions.
- They want exact numbers they can trust, and parts that fit the first time.

**Design rule:** every common task must be possible WITHOUT sketching. Sketching is the advanced/escape-hatch path.

## User modes — one tool, four experiences
The user picks a mode at sign-up (changeable anytime in Settings). The same engine runs underneath. Modes change what is shown, how much help is given, and which extra features appear. Never hide a feature completely — less-used tools go into a "More" menu.

### 1. Student mode (learning)
Goal: build a first working project and understand WHY it works.
- **Guided project wizard:** "What are you building?" → choose a starter (robot car, weather station, smart plant pot, line follower) → components preloaded → step-by-step guide to enclosure, print, assemble.
- **Explain-as-you-go:** short tooltips on every tool ("Clearance is the gap between parts so they fit after printing").
- **Friendly warnings** in plain language with the fix: "This wall is 0.8 mm — too thin to print. Make it 1.2 mm? [Fix]".
- **Simplified toolbar:** core tools only; advanced tools in "More".
- **Printable assembly guide:** auto-generated step-by-step pictures (exploded view → step 1, step 2…).
- Free starter templates; projects can be shared with a teacher.

### 2. Teacher / lecturer mode (classroom)
Goal: teach design + embedded systems to a class and assess the work.
- **Classes:** create a class, invite students with a code, see all student projects.
- **Assignments:** publish a starter project with locked parts (e.g. the board position is fixed) and a brief, a due date and requirements ("must fit a 9V battery", "max print time 3 h").
- **Auto-check against requirements:** the system checks each submission (fits print bed? all components enclosed? printability passes?) and shows a checklist per student.
- **Review:** open any student design, leave comments pinned to a 3D spot, give a mark.
- **Lesson packs:** ready-made lessons (tolerances, snap-fits, enclosure design) with a matching project.
- **Print queue for the school lab:** students submit, teacher approves, files go to the lab printer list.

### 3. Professional engineer mode (speed + precision)
Goal: go from idea to working prototype enclosure as fast as possible.
- Full toolbar, keyboard shortcuts, command input (type `hole m3` or `wall 2.5`).
- Every value editable numerically; named parameters (`wall = 2`, `clearance = 0.25`) usable in any field.
- **Revisions:** save versions (v1, v2…), compare two versions, roll back.
- **Exports:** STL, 3MF, STEP (for other CAD tools), PDF drawing with dimensions, Bill of Materials (CSV with components, screws, inserts, print time, filament).
- Team sharing with edit/view permissions.
- Custom component library per team.

### 4. Researcher / PhD mode (custom + reproducible)
Goal: build lab fixtures, sensor housings and experimental rigs that others can reproduce.
- Everything in Professional mode, plus:
- **Custom components** from datasheet values, including non-standard sensors and lab equipment; import STEP/STL of existing hardware as a reference body.
- **Parametric scripting:** a code panel (JavaScript or Python-like) to generate geometry from parameters, e.g. an array of 12 sensor mounts at 30° spacing.
- **Parameter studies:** generate variants from a table (e.g. wall 1.5/2/2.5 mm) and export each.
- **Reproducibility pack:** one-click export of all files, parameters, component list, print settings and assembly guide as a ZIP with a README — ready for a paper's supplementary material or an open-hardware repository.
- Citation/licence fields on projects (e.g. CC-BY, CERN-OHL).

### Rules that apply to every mode
- Same file format in every mode — a student project opens fine in Professional mode and the other way round.
- Mode only changes the UI and the level of help, never the accuracy of the geometry.
- Warnings are always shown in every mode; only the wording changes (plain language for students, technical for engineers).

## Architecture (how the engine works — modelled on Fusion 360)
- **Geometry kernel:** use a real B-rep CAD kernel (OpenCascade via `opencascade.js`/`replicad`) or Manifold for solids. Three.js is ONLY for display. Never treat display meshes as the source of truth.
- **Parametric history:** a project is stored as an ordered list of steps (place component, generate enclosure, add hole, add connector, …) with their parameters. The 3D model is rebuilt by replaying the steps. Changing any value rebuilds everything after it.
- **Timeline UI:** show the steps at the bottom of the screen (like Fusion's timeline); click a step to edit it.
- **Components → features → parts → joints:** components drive generated features (standoffs, cutouts), features build parts, and connectors act as joints between parts.
- **Project file:** JSON (steps + parameters + component references), versioned, so it can be saved, shared, diffed and reopened in any mode.

## UI layout (professional CAD style)
- **Top bar:** workspace switcher + main tools for the active workspace.
- **Left panel:** two tabs — *Component Library* and *Project Tree* (parts, components, connectors, holes, groups).
- **Center:** 3D viewport with view cube (top/front/side/iso), grid, print-bed outline, orbit/pan/zoom.
- **Right panel:** Properties of the selection — every value editable as a number in mm/degrees.
- **Bottom:** status bar (units, snap on/off, grid size, selection info) and an optional command input.
- Dark theme, compact, information-dense. Icons + tooltips. Keyboard shortcuts for everything common.

### Workspaces (top-bar switcher)
1. **Design** — sketcher, extrude/cut, holes, fillets, primitives.
2. **Electronics** — place components from the library, auto-enclosure, standoffs, port cutouts, wire channels.
3. **Assemble** — connectors (studs, pegs, dovetails, snap-fits), move parts in any direction, exploded view, collision check.
4. **Print** — split into printable parts, auto-orient flat, fit-test strip, export STL/3MF, bill of materials.

## Component library (the heart of the product)
- Each component is a JSON entry: name, category, board outline (L×W×H), mounting-hole positions + diameters, port/connector cutout positions (USB, barrel jack, headers, SD slot, buttons, screen window), keep-out zones, and a **source link to the official datasheet/mechanical drawing**.
- Starter set: Arduino Uno, Arduino Nano, ESP32 DevKit, ESP8266 NodeMCU, Raspberry Pi 4/5, Raspberry Pi Pico, 0.96" OLED, 16×2 LCD, HC-SR04, DHT22, SG90 servo, 28BYJ-48 stepper, L298N, breadboard (half), 18650 holder, 9V battery, tactile button, toggle switch.
- **Never guess dimensions.** Take them from official mechanical drawings. If a value cannot be verified, mark it `"verified": false` and show a warning badge in the UI.
- Components render as simple accurate blocks (board + key ports), not detailed models.
- Users can add custom components with a form (outline, holes, ports).

## Auto-generation features (Electronics workspace)
- **Auto-enclosure:** select components → generate a box around them with user-set wall thickness (default 2 mm), clearance (default 3 mm), and split line (base + lid).
- **Standoffs:** auto-placed under each mounting hole, choice of screw / heat-set insert / snap pin.
- **Port cutouts:** automatically cut where a component's port touches a wall (USB, power, headers), with clearance.
- **Screen/sensor windows, button holes, vent slots, cable/wire channels, cable-tie points.**
- Changing a component's position updates the enclosure automatically (parametric).

## Engineering standards (always apply)
- Units: millimetres. Precision: 0.01 mm display.
- Min wall 1.2 mm. Flat bottom on bed. Overhangs ≤ 45° or flagged.
- Hole presets (FDM-compensated clearance): M2 2.4 · M2.5 2.9 · M3 3.4 · M4 4.5 · M5 5.5 · M3 heat-set 4.0 · M3 self-tap 2.8. Global hole compensation setting (default +0.2 mm). Horizontal holes may use teardrop shape.
- Fit/clearance setting: Tight 0.15 · Snug 0.25 (default) · Loose 0.4 mm, applied to the female side only.
- Connectors: LEGO-style studs (8 mm pitch, Ø4.8 stud), pegs, dovetails, snap-fit clips.
- Every part must pass a printability check before export.

## How to work on this codebase
- Before coding a feature, check it against this file. If my request conflicts with this file, ask me.
- Work in small steps. Finish and verify one feature before starting the next.
- Do not rewrite working features unless asked.
- Every feature needs a concrete acceptance test (e.g. "Arduino Uno enclosure: USB-B cutout lines up with the port within 0.5 mm").
- After each task: list changed files, how to test it in the browser, and anything that is still unverified or incomplete. Be honest about what does not work yet.
- Keep component data in `/data/components/*.json`, separate from rendering code.

## Decisions (agreed with the owner, 2026-11-29)
- **Scope:** this vision is for the **3D Workshop** (`/workshop`). Lessons, robot kits, Maker Studio and the school system stay and keep working; new effort goes mainly into the Workshop.
- **Modes:** a mode switch inside the Workshop (saved in the browser, and on the account when signed in), defaulting from the account role (pupils → Student, teachers → Teacher). Not chosen at sign-up; no database change for it. (The vision text above says "at sign-up"; this decision overrides it until the owner says otherwise.)
- **First step:** auto-enclosure — component data moved to `/data/components/*.json` with `verified` flags and source links, then base + lid generation with wall, clearance, standoffs and port cutouts. Acceptance: Arduino Uno enclosure — USB-B and barrel-jack cutouts line up with the ports within 0.5 mm; standoffs on all 4 mounting holes.
- **Scale models (2026-12-07):** houses, lodges, cars, drones and engines are in scope only as printable scale models that can hold electronics (a smart house with sensors, an RC car, a drone, an engine model turned by a motor), not as full-size building or automotive engineering.
- **Precise 2D drawing (2026-12-07), Workshop drawing board:** AutoCAD-style typed commands (`L`, `PL`, `REC`, `C`, `CO`, … then Enter) with buttons for mouse users; typed points `20,10` (absolute), `@20,10` (relative), `@50<30` (length<angle). Holes are drawn exactly as typed; FDM hole compensation is a visible print setting, on by default for print export, off for exact measurement. Closed shapes inside another become holes automatically, and each can be switched between hole and solid; sketches saved before this keep building exactly as they did. Undo and redo: one command = one step, including part edits not yet saved.
- **Enclosure follow-ups (2026-11-29):** openings sized for the mating plug body (`matingPlug` per port), cable exit slot, room for jumper wires above headers; deploy to a **preview URL only** until the owner has print-tested. Regeneration plan: `docs/plans/enclosure-regeneration.md` (plan only, not built).
