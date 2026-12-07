# STEMBuild roadmap: from a first LED to PhD research

**Audience:** engineers planning and building STEMBuild's next phases.
**Status date:** 2026-11-16.

This document says where STEMBuild is today, what each education level needs, and the tickets that get it there. Tickets are in build order. Each one names the files it touches and how we will know it is done.

---

## 1. Where we are

STEMBuild is a Next.js 16 + Prisma 7 + PostgreSQL platform that measures **practical** robotics and IoT skill, not just quiz completion.

| Area | What exists |
|---|---|
| Content | ~74 component and concept guides (`src/lib/learn/guides-*.ts`), a 6-stage roadmap (`src/lib/learn/roadmap.ts`), a 10-module beginner path, the LED journey, the First Robot path, and the Smart Environment Monitor showcase |
| Simulation | MNA circuit simulator (`src/lib/circuit-sim/engine.ts`), a virtual Arduino running real AVR code (avr8js), Maker Studio with challenges LO1–LO6, logic analyzer, oscilloscope, multimeter, calculators, breadboard workshop, 3D WebGL lab, robot CAD and robot arena |
| Real hardware | Web Serial hardware monitor; serial captures attach to submissions |
| Boards | Uno, Nano, Mega, ESP32, Pico, micro:bit, STM32 via `LessonHardwareVariant` |
| Assessment | Quizzes, practical tasks, private evidence, rubrics, teacher review; knowledge and practical mastery kept separate |
| Data | `LearningEvent` stream, 12-skill taxonomy, deterministic analytics (`docs/LEARNING_DATA.md`) |
| AI | Evidence-grounded AI Lab Coach with a rules-based fallback; never grades |
| Access | Offline PWA, low-bandwidth mode, shared robotics kits |

**Today's sweet spot:** secondary school through first-year TVET/university.
**Ceiling:** the roadmap ends at "power and products"; the hardest outcome is LO6 (registers and interrupts); the simulator has no op-amp, MOSFET or inductor.

---

## 2. What each level needs

| Level (`EducationLevel`) | Who | Today | Biggest gaps |
|---|---|---|---|
| `PRIMARY` | ~8–12 years | Stage 1 content, simulator | Block coding, picture-first lessons, audio, local languages, no-login play |
| `SECONDARY` | ~12–18 years | **Strong** | Syllabus mapping, physics/maths links, competition mode |
| `TVET` | Diploma / vocational | Stages 4–6, real hardware | Protocol decoding, datasheet drills, lab reports, MicroPython emulation |
| `UNDERGRAD_LOWER` | University years 1–2 | Partial | Op-amp/MOSFET/inductor/AC in simulator, equations (KaTeX), LMS integration |
| `UNDERGRAD_UPPER` | University years 3–4 | Little | Control (PID), signals (FFT), RTOS, PCB export, team capstones |
| `POSTGRAD` | Master's / PhD | Research-ready event design only | Consent, pseudonymised export, experiments, xAPI, data acquisition, ROS 2, TinyML |

Two kinds of postgraduate users:
- **Research on learning** (engineering-education PhDs) — use the event stream as research data.
- **Research with the platform** (engineering PhDs) — use the tools for experiments and data acquisition.

---

## 3. Non-negotiable: it must work on every computer

Schools run old Windows PCs, Chromebooks, Macs, Linux lab machines and cheap Android phones. Every ticket must respect these rules:

1. **Learners need only a browser.** No installs. Any modern Chrome, Edge, Firefox or Safari on Windows, macOS, Linux, ChromeOS, Android or iOS.
2. **Graceful degradation.** Features needing Web Serial / WebUSB (Chromium only) or WebGL must detect support and offer the simulator or a 2D view instead, never a blank page.
3. **Low-end hardware.** Target a 4 GB RAM Chromebook / budget Android phone: no feature may need more than ~300 MB of tab memory; heavy work (simulation, FFT, compilation) runs in Web Workers.
4. **Offline and slow networks.** New lesson content must work in the offline package (`docs/LOW_BANDWIDTH_PWA.md`).
5. **Developers on any OS.** Scripts are Node, not bash. Use `node:path` and `os.tmpdir()`, never `/tmp` or hard-coded separators. Spawn `npm`/`npx` through `scripts/lib/cross-platform.mjs`.
6. **CI proves it.** The `portability` job runs typecheck, lint and unit tests on Ubuntu, Windows and macOS for every push.

---

## 4. Tickets

Legend: ✅ done · ⬜ to do. Sizes: S ≈ days, M ≈ 1–2 weeks, L ≈ 3+ weeks.

### Phase A — Foundation (unlocks every level)

#### ✅ A1. Education level + prerequisite graph — M
- **Done:** `EducationLevel` enum on `Course` and `Lesson`; `LessonPrerequisite` table (migration `20261116090000_education_levels`); pure graph module `src/lib/learn/prerequisites.ts` (topological order, cycle detection, done/ready/locked); roadmap stages carry `level` and `requires`; roadmap UI shows level and what a stage builds on; admin can set levels and add/remove lesson prerequisites (cycles rejected in a serializable transaction); student lesson page shows "Before this lesson" guidance. Tests: `tests/unit/prerequisites.test.ts`.
- **Rule:** prerequisites guide, they never lock a learner out.

#### ✅ A2. Cross-platform developer tooling — S
- **Done:** `scripts/lib/cross-platform.mjs`; verify scripts no longer use `/tmp`, POSIX process groups or shell-less `npm` spawns (all broke on Windows); `verify-local` now applies **every** migration instead of only the first; `engines.node >=22`, `.nvmrc`, `.gitattributes`; CI `portability` matrix; README setup for Windows and macOS/Linux.

#### ✅ A3. Level filter and placement — M
- **Done:** `/start` has a "Find your starting point" panel (`src/components/learn/placement-check.tsx`): the learner picks one of the six levels, and can take a six-question check (one per stage, `src/lib/learn/placement.ts`). A correct answer only passes a stage if its prerequisite stages also passed, so a lucky guess cannot skip foundations. The result names a starting stage and offers, never forces, marking the passed stages' parts as learned. The roadmap flags stages above the learner's level without hiding them. `/components` has a Level filter and a level badge on every card (`levelOf()` in `roadmap.ts`). The DEMO seed now tags lessons with levels (modules 1–3 Primary, the rest Secondary) and a branching prerequisite graph. Tests: `tests/unit/placement.test.ts`, `tests/e2e/placement.spec.ts`.
- **Follow-up (A3b, S):** the level is stored per device, like roadmap progress. For signed-in learners, add `User.level` and sync it, so it follows them to school computers.

#### ⬜ A4. Hierarchical skills taxonomy — M
- Extend the 12 skills to `Skill → SubSkill` with level descriptors per `EducationLevel` (e.g. "Ohm's law" at Primary = "more resistance, dimmer LED"; at UG1 = "solve a mesh with KVL").
- Files: `prisma/schema.prisma`, `prisma/seed.ts`, `src/lib/analytics.ts`, `docs/LEARNING_DATA.md`.
- Done when: rubric criteria and quiz items can target a sub-skill and analytics roll up correctly; existing events still count.

#### ⬜ A5. Maths rendering (KaTeX) — S
- Render `$…$` and `$$…$$` in lesson theory, guides and quiz prompts. Server-render to HTML so it works offline and without client JS.
- Done when: an equation renders identically in the online lesson and the offline package.

#### ⬜ A6. Simulator: op-amp, MOSFET, inductor, AC sweep — L
- Add `opamp` (ideal with rails), `nmos`/`pmos` (square-law), `inductor` (companion model), and an AC frequency-sweep/Bode mode.
- Files: `src/lib/circuit-sim/engine.ts`, `src/lib/circuit-sim/examples.ts`, `src/components/tools/circuit-bench.tsx`, `tests/unit/circuit-sim.test.ts`.
- Done when: unit tests match hand-calculated values (inverting amp gain, RL time constant, RC low-pass −3 dB point) within 1 %; simulation runs in a Web Worker.

#### ⬜ A7. Block coding for young learners — L
- Blockly workspace that generates Arduino C and MicroPython; learners can flip to the text view. Works with the virtual Arduino and micro:bit.
- Done when: a Primary learner completes "Blink" and "Button light" without typing code, on a tablet.

### Equipment access (all levels)

#### ✅ E0. Virtual equipment lab — L
- **Done:** sensor bench (12 sensors), DC electronic load, thermal camera, PCB design & prototyping (Gerber/Excellon export), CAD & 3D printing (STL + Marlin G-code), and a PLC training rig with HMI and commissioning tests. Each has a tested model, a browser instrument and self-checking training. See `docs/VIRTUAL_EQUIPMENT.md`.

#### ⬜ E1. PLC: analogue I/O, PID and structured text — L
#### ⬜ E2. PCB: schematic editor, copper pours, silkscreen text — L
#### ⬜ E3. CAD: free-form sketch → pad/pocket with constraints, STEP import — L
#### ⬜ E4. Thermal: more scenes (motor drive, battery pack, building envelope) — M
#### ⬜ E5. Instrument results as assessable evidence (attach DRC report, G-code, commissioning results, e-load CSV to a practical submission) — M
#### ⬜ E6. Bench power supply, function generator and spectrum analyser — M

### Fields of study: IoT, networking, electronics, power & electrical, software

**Goal:** STEMBuild should be one of the best practical engineering platforms in Zambia and Africa: everyone, at every level, does the real work.

#### The realism standard (applies to every ticket below)

A lab is only "done" when someone who later meets the real thing recognises it. Every lab must meet all of these:

1. **Real numbers.** Behaviour comes from datasheets, standards or measured data, never invented. Each model cites its source in code comments and docs.
2. **Real procedure.** Steps happen in the order a professional does them, including safety steps that cannot be skipped (isolate, test-before-touch, tare, warm-up, commissioning).
3. **Real faults.** Learners meet the faults that actually happen (loose neutral, wrong subnet mask, cold solder joint, flat battery, IP conflict) with the same symptoms.
4. **Real outputs.** Where possible, output real files or commands that work on real equipment (Gerber, G-code, Arduino sketches, router configs, MQTT messages, Python code).
5. **Verified against reality.** Each model has unit tests against hand calculations or measured benches, and at least one practising professional (electrician, network engineer, firmware engineer) reviews the lab before release.
6. **Honest limits.** Each lab states what it simplifies, and ends with a "do it for real" task using affordable local hardware or a shared school kit.
7. **Works for Africa.** Runs offline after one download, on a budget Android phone or an old PC, at 50 KB/s.

#### Local fit (Zambia first, then Africa)

- **Electrical context:** 230 V / 400 V, 50 Hz; the national grid and load-shedding; ZESCO tariffs for cost calculations; wiring rules as adopted by ZABS (confirm the exact standard numbers with ZABS and practising electricians before release).
- **Curriculum:** map outcomes to ECZ (school) and TEVETA (technical and vocational) syllabuses so teachers can use labs in class and learners can show certified skills.
- **Prices and parts:** component and solar-system costs in ZMW (and other local currencies later), using parts actually sold locally.
- **Languages:** English first, then Bemba, Nyanja, Tonga and Lozi; Swahili and French for wider Africa.
- **Connectivity:** offline packages and data-light pages are mandatory, not optional.

#### Status (2026-11-17)
- ✅ **F1 IoT cloud sandbox** — `/tools/iot-sandbox`: MQTT 3.1.1 broker (wildcards, retained, QoS 0/1, auth, ACL, TLS on the wire), Wi-Fi/BLE/LoRa link budgets, Semtech LoRa airtime, battery life, irrigation automation, ESP32 sketch export. Tests: `tests/unit/iot.test.ts`.
- ✅ **F2 Network lab** — `/tools/network-lab`: 8 fault scenarios, hop-by-hop IPv4 forwarding, ARP, VLANs, STP/loops, ACLs, DHCP, DNS; Linux-style `ping`, `traceroute`, `nslookup`, `ip`, `dhclient`. Tests: `tests/unit/network.test.ts`.
- 🟡 **F3 Electronics depth** — ✅ bench power supply `/tools/bench-psu` (CV/CC, OVP, real loads). ⬜ Still to do: op-amp/MOSFET/inductor/AC analysis in the circuit simulator (A6), function generator as a separate instrument, soldering guides.
- 🟡 **F4 Power & electrical** — ✅ solar designer `/tools/solar-design`; ✅ installation lab `/tools/electrical-lab` (safe isolation, inspection & testing, 7 fault jobs, circuit design, motors) **pending review by a registered electrician and confirmation of ZABS-adopted values**.
- ✅ **F5 Software lab** — `/tools/software-lab`: 7 exercises with hidden tests in a sandboxed worker, Python via Pyodide (loads on demand), Git simulator with real conflicts, export runnable files. Tests: `tests/unit/software-lab.test.ts`.
- ✅ **F6 Real-hardware bridge** — `/tools/real-kits`: kit lists per field priced by each school, do-it-for-real tasks with evidence. Next: attach instrument results directly to practical submissions (E5).

#### ⬜ F1. IoT cloud sandbox — L
- A built-in MQTT broker and dashboard. Virtual or real devices (ESP32, Pico W) publish topics; learners build dashboards, alerts and data logging.
- Simulated radio links (Wi-Fi, BLE, LoRa) with distance, walls, interference, packet loss and retries; battery drain linked to the electronic load.
- Security basics: passwords, TLS, device identity, safe over-the-air updates.
- **Real:** the same sketch and topic names work unchanged on a real ESP32 with a public MQTT broker.
- **Projects:** smart farm (soil, pump control), cold-chain tracker, borehole and water-tank alerts.

#### ⬜ F2. Virtual network lab — L
- Drag PCs, switches, routers, access points and servers onto a canvas; cable them; configure IP, subnet, gateway, DHCP, DNS, NAT, VLANs and firewall rules.
- Packets are actually routed hop by hop: ping, traceroute, ARP and DNS lookups show real outputs and real failure messages ("Destination host unreachable", "Request timed out").
- Configuration through forms and a terminal using standard commands (Linux `ip`, `ping`, `traceroute`, `nslookup`), in an original STEMBuild interface, not a copy of any vendor's product.
- Troubleshooting scenarios: wrong mask, duplicate IP, missing gateway, DNS down, VLAN mismatch, a looped switch.
- **Real:** every scenario ends with the same task on a real home or school router, or a Raspberry Pi.
- **Careers:** IT support, network technician; prepares for industry certifications.

#### ⬜ F3. Electronics depth — L
- Op-amps, MOSFETs, inductors, transformers and AC analysis in the circuit simulator (overlaps A6), with Bode plots and filter design.
- A bench power supply (CV/CC, current limit) and a function generator, wired to the existing oscilloscope and multimeter.
- Soldering and assembly guides with photo-evidence rubrics; component identification from real photos.
- **Real:** simulated values must match a real bench build within normal component tolerance.
- **Projects:** audio amplifier, phone charger repair diagnosis, a designed PCB ordered from a fab.

#### ⬜ F4. Power and electrical installation lab — L
- **House wiring:** lighting circuits (one-way, two-way, intermediate), socket ring and radial circuits, consumer unit, MCBs and RCDs, earthing. Faults: loose neutral, reversed polarity, missing earth, nuisance RCD trips, overloaded circuit.
- **Testing:** continuity, insulation resistance, polarity, earth-loop impedance and RCD trip time, in the correct order, with safe isolation (lock-out/tag-out) required before any work.
- **Solar home systems:** size panels, charge controller, battery bank and inverter from a real household's loads and local sun hours; model load-shedding schedules, battery days of autonomy and cost in ZMW; payback against ZESCO tariffs.
- **Motors and transformers:** 3-phase basics, direct-on-line and star-delta starters (links to the PLC trainer), power factor and its correction.
- **Cable sizing and protection:** voltage drop and current-carrying capacity with installation-method correction factors.
- **Real:** every calculation is checked against the adopted standard and reviewed by a registered electrician; virtual practice comes before (never instead of) supervised real work on live installations.
- **Careers:** electrician, solar installer (high local demand), maintenance technician, power engineer.

#### ⬜ F5. Software engineering lab — L
- An offline browser sandbox for HTML/CSS/JavaScript and Python (Python via WebAssembly), with a real file tree, console and debugger.
- Automated tests: learners' code runs against hidden test cases with clear pass/fail feedback, like real CI.
- Git basics in a guided simulator: commit, branch, merge, resolve a conflict, open a pull request.
- Team projects that connect fields: build the web dashboard for your own IoT device (F1), or a network-status page (F2).
- Debugging challenges: failing tests and real error messages to fix.
- **Real:** projects export as normal files that run unchanged in VS Code, Python and a real browser; Git lessons transfer directly to GitHub.
- **Careers:** junior web/software developer, embedded developer, IoT application developer.

#### ⬜ F6. Real-hardware bridge for every field — M
- Each field gets an affordable local kit list (in ZMW) and "do it for real" tasks whose results (readings, photos, test results, configs) attach to the learner's submission as evidence.
- Shared-kit booking for schools with few kits (builds on the existing shared-kit support).

#### Suggested order for the fields
1. **F4 solar home systems** and **F1 IoT sandbox**: highest local demand; both reuse existing tools (electronic load, sensors, ESP32).
2. **F2 network lab**: the largest missing field.
3. **F5 software lab**: connects every other field.
4. **F4 house wiring and motors**, after review by registered electricians.
5. **F3 electronics depth** and **F6 hardware bridge**, alongside A6.

### Phase B — University (UG1–UG4)

#### ⬜ B1. LTI 1.3 integration (Moodle, Canvas, Blackboard) — L
- LTI launch, roster sync (Names and Roles), grade passback (Assignment and Grade Services) of **teacher-approved** practical scores only.
- Done when: a lecturer adds STEMBuild to a Moodle course, students launch without a separate password, and approved rubric scores appear in the Moodle gradebook.

#### ⬜ B2. MicroPython / RP2040 emulation — L
- Run MicroPython in the browser (WebAssembly port) with a virtual Pico pin model, alongside the AVR engine.
- Done when: the Pico variants of Stage 1–2 lessons run in the browser.

#### ⬜ B3. Protocol decoding in the logic analyzer — M
- I2C, SPI and UART decoders over captured or simulated signals.
- Files: `src/lib/studio/analyzer.ts`, `src/components/studio/logic-analyzer.tsx`.
- Done when: decoding a recorded BME280 transaction shows address, R/W, register and data bytes.

#### ⬜ B4. Structured lab reports — M
- Report template: aim, method, results (with attached serial captures and charts), analysis, error sources, conclusion. Scored with the existing rubric system.

#### ⬜ B5. Control systems in the robot arena — M
- PID line-follower and wall-follower with live plots of error, overshoot, rise and settling time; learners tune Kp/Ki/Kd.
- Files: `src/lib/robot-arena.ts`, `src/components/robot-arena.tsx`.

#### ⬜ B6. Signals and DSP on the oscilloscope — M
- FFT view, windowing, sampling/aliasing demonstrator, simple FIR/IIR filters. Computation in a Web Worker.
- Files: `src/lib/scope.ts`, `src/components/tools/oscilloscope.tsx`.

#### ⬜ B7. Embedded depth: interrupts, timers, RTOS, low power — L
- New challenges beyond LO6: timer interrupts, DMA concepts, FreeRTOS tasks and queues (on ESP32/STM32 real hardware), sleep modes with measured current.

#### ⬜ B8. PCB export — M
- Export a CAD workspace design to a KiCad netlist so students continue to PCB layout.
- Files: `src/lib/robot-cad.ts`, `src/lib/cad-component-library.ts`.

#### ⬜ B9. Team capstones and peer review — M
- Team projects with roles, project versions, peer review against a rubric, and individual contribution evidence.

#### ⬜ B10. Lecturer authoring — M
- Teachers (not only admins) can author draft lessons, challenges and rubrics in their school, with review before publishing.

### Phase C — Postgraduate and research

#### ⬜ C1. Consent and governance — M
- Per-learner consent records (learner/guardian/school), purpose, expiry and withdrawal; access log for every research export. Required before C2.

#### ⬜ C2. Pseudonymised research export — M
- Export events with stable pseudonymous IDs, a data dictionary and `schemaVersion`, as CSV and Parquet. Excludes withdrawn learners. Follows the ten requirements in `docs/LEARNING_DATA.md`.

#### ⬜ C3. Experiment cohorts (A/B) — M
- Assign classes or learners to conditions (e.g. hints on/off), record condition in events, report outcomes per condition with sample sizes.

#### ⬜ C4. xAPI output — S
- Emit `LearningEvent`s as xAPI statements to a configurable Learning Record Store.

#### ⬜ C5. Learner models — L
- Knowledge tracing per sub-skill and item response theory calibration for quiz items. Shown to teachers as estimates with uncertainty, never as grades.

#### ⬜ C6. Data acquisition for experiments — M
- Long-running, timestamped multi-channel serial logging with metadata (device, sensor, calibration), export to CSV/Parquet and a Jupyter starter notebook.

#### ⬜ C7. ROS 2 bridge — L
- A bridge (rosbridge/WebSocket) so the arena robot and real robots publish and subscribe to ROS 2 topics.

#### ⬜ C8. TinyML on ESP32 — M
- Collect sensor data, train a small model, deploy to ESP32, measure accuracy and latency on the device.

### Cross-cutting (any phase)

- ⬜ **X1. Translations** — externalise UI and lesson strings; start with the languages of the first pilot schools.
- ⬜ **X2. Accessibility audit** — WCAG 2.2 AA; keyboard use of simulators; screen-reader text for circuit state.
- ⬜ **X3. Open Badges 3.0** — verifiable credentials on top of existing certificates and badges.
- ⬜ **X4. Syllabus mapping** — map `LearningOutcome.code` to national syllabus codes so teachers can report coverage.
- ⬜ **X5. Low-end device budget** — a Playwright run with CPU throttling and a 4 GB memory profile in CI.

---

## 5. Suggested order

0. **First:** verify and launch what exists, then offline support (X-series and `docs/LOW_BANDWIDTH_PWA.md`), because learners on slow connections must be able to use it at all. Then the field tickets F1–F6 in their own order (see above), interleaved with the phases below.

1. **Now:** A5, A4, A3b (A1–A3 done; every later ticket depends on levels and skills). A5 adds the first new npm dependency (KaTeX), so run it on a machine with Node to update `package-lock.json`.
2. **Next:** A6 and A7 (open the bottom and the top of the range).
3. **University push:** B1 first (adoption), then B3, B5, B6, B2.
4. **Research push:** C1 → C2 → C3 → C4, then C5–C8 as partners need them.

Do not publish learning-impact claims until a designed study supports them (see `src/app/how-it-helps/page.tsx` and `docs/LEARNING_DATA.md`).
