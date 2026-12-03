# Robotics CAD assembly workspace

The `/3d-lab#robot-cad` section adds a mechanical assembly editor separate from the obstacle arena. Launch CAD workspace loads Three.js, OrbitControls and TransformControls only when requested. If WebGL or CDN access fails, numeric editing, device saving and assembly import/export remain available.

## Editing

- Select a model from the assembly tree or click its mesh in the 3D scene.
- Move it with X/Y/Z translation handles; rotate with the rotation gizmo.
- Enter position offsets in millimetres (default) or centimetres; rotations are in degrees. Saved coordinates remain in centimetres.
- Optional 0.5 cm translation and 15-degree rotation snapping.
- Top, front, side and perspective camera positions; orbit and zoom.
- Snap to reference mount restores the model's default mounting pose. It does not find physical mounting holes or validate fasteners.
- Hide/show parts, undo/redo up to 50 edits.
- Save/load on the device, export/import a validated version-1 or version-2 STEMBuild assembly JSON file. Fresh projects are empty; saved legacy templates remain importable. Import rejects malformed parts, nonfinite numbers, unsupported versions and coordinates outside ±360.
- Rendered model bounding dimensions omit labels. Electronics overlap checks use bounding boxes for Uno, driver, battery holder and sensor, omitting chassis/wheels/motors because their reference assemblies intentionally contact.

## Accuracy boundaries

This is a focused component assembly editor, not an AutoCAD replacement. Models, transforms and measurement units are real scene data, but generic kit shapes are illustrative. Camera presets use a perspective camera. There is no custom solid modelling, manufacturing constraint solver, shaft/hole attachment solver, precise collision mesh, DWG/STEP export or firmware-controlled CAD simulation. Electrical validation and robot-control testing remain in the separate builder/arena. CAD edits do not modify that arena's model or certify a physical assembly.

The Uno PCB footprint follows published dimensions. Component envelopes include ports/headers and other geometry, so rendered bounds differ from PCB-only measurements. Exact physical twins require the chosen kit's datasheets, dimensions and bench checks.

## Verification

Unit checks exercise immutable edits and invalid import rejection. Browser checks use actual Three.js and TransformControls with matching local bundles and software WebGL: numeric edits alter the actual selected model position, undo/redo restore it, device saves load correctly, camera views and overlap checks work, and closing releases the canvas. Existing robot wiring/movement and LED/firmware lifecycle suites remain included. Physical mobile performance and manufacturing fit have not been validated.

## Expandable component library

The CAD editor now supports 40 searchable representative component types, repeated instances, labelled terminal pairs and removable assembly wires. Saved legacy seven-part assemblies remain valid. Library instances append to the assembly; files and autosaves retain each type, transform and wire endpoint. The renderer adds/releases instance geometry when undo/redo or imports change the list.

The library covers controllers, prototyping, passive parts, inputs, sensors, actuators, drivers, outputs, displays, communications and power. Pin lists are a selected educational subset, not full pinouts. Models use distinct procedural hardware geometry: connector housings, headers, PCB markings, breadboard holes, resistor bands, motor shafts and sensor housings. They load without third-party image downloads. The catalogue uses lazy-loaded WebP previews rendered from the same models, so browsing requires no WebGL engine. These are representative models, not scanned or manufacturer-certified digital twins. Dimensions remain approximate for generic variants. Breadboard layout models expose rail labels only; the separate hole workshop provides its supported electrical hole topology. CAD wire curves route between model origins, not precise physical connector positions. Colours identify layout routes; these new wires have no electrical solver or firmware behaviour. The existing guided LED and obstacle robot simulations remain separate.

An assembly supports 100 total parts and 300 wires to bound import size and rendering work on phones. This is an expandable catalogue, not a claim of unlimited components or universal simulation. Add a catalogue definition and model adapter for further types, followed by manufacturer pinout review, physical validation and simulation implementation as required.

## Empty projects and supported testing

Fresh CAD sessions now start with an empty version-2 assembly. New empty project clears the current table as an undoable edit; Load robot template explicitly adds the legacy seven-part version-1 preset. Existing autosaves and manual backups still restore without being discarded. Version-2 projects can remove individual components; incident wires are removed and remaining endpoints reindexed. Both versions retain import/export and device saving.

Check circuit / Run circuit preview support only one visible Arduino Uno, one red LED and one 330 Ω resistor with direct-terminal series wiring on D8. Connections, LED polarity, component bypass, power-to-ground shorts and starter sketch compatibility are checked. Numeric delay changes affect the blink and the 3D LED glows when enabled. Edits, Stop, and leaving the CAD workspace stop the preview. No arbitrary code, breadboard bus topology, analogue electrical solver, or free-form robot physics is provided by this CAD test. Other parts remain design-only; the dedicated builders retain their supported simulations.

## Precision workspace — December 2026

The first precision-editing milestone is implemented in the existing workspace:

- **Display units** defaults to millimetres, with a centimetre option. Position values convert only at the UI boundary; saved coordinates, model geometry and v1/v2 backups remain in centimetres. Position limits remain ±360 cm (±3600 mm); rotations remain ±360°. Rendered bounds are labelled in mm.
- **Move step** offers 1, 2, 5 and 10 mm; **Rotation step** offers 1, 5, 15, 45 and 90 degrees. These control the actual Three.js translation/rotation gizmo snapping. Numeric fields use these step sizes; nudges and batch translations use the move step even when gizmo snapping is off. The visual reference grid remains 10 mm, independent of the selected snapping interval.
- **Assembly (count)** opens the assembly tree in the left panel. Clicking a name selects the active inspector/gizmo component. Checkboxes form a separate batch selection, with Select all/Clear controls. Batch selection clears on assembly edits, imports, reloads and undo/redo to avoid stale index selections. It is not a persistent group or a multi-object gizmo.
- **Duplicate selected parts** clones library instances with a +10 mm X/Z offset, retains rotations/visibility, creates unlocked copies outside saved groups, and copies only wires with both ends selected. External wires are not copied. Legacy template groups cannot be duplicated. Part/wire/coordinate limits are validated before committing any changes.
- **Move selection** translates checked components together. **Align X/Y/Z origins** matches checked components to the active component's model origin along one axis. Include the active component in the checkbox selection. Legacy reference mounting offsets are included. Alignment does not match faces, shafts or mounting holes.
- **Measure between model origins** reports Euclidean distance and signed X/Y/Z differences in mm, from the active component to the selected destination. It works without WebGL, includes legacy reference mounts and does not measure surfaces or minimum clearance.
- All geometry edits use the existing undo/redo, device autosave and circuit-preview stopping lifecycle. Units and step settings are session UI preferences, not project metadata, and reset on reload.

### Validation of this milestone

The production build, TypeScript checks and 141 unit tests pass, including six new precision-editing tests. Browser coverage includes mm/cm conversions, legacy mounting-origin measurements, duplication with wires, atomic batch movement, alignment, undo/redo, save/reload, circuit-preview stopping and phone-width overflow checks. Software-WebGL tests use matching local Three.js bundles to verify actual rendered transforms after mm edits, batch operations, duplication and undo; existing CAD wire dragging and alarm model-click tests are retained. Browser checks do not validate physical manufacturing tolerances or performance on real mobile hardware.

## Saved groups, geometry locks and selection feedback

The next assembly milestone adds persistent flat groups and geometry locks to v1/v2 assembly files using optional `groups` and per-part `locked` fields. Older files without these fields still load unchanged.

### Using groups

1. Tick at least two components in the assembly tree.
2. Open **Groups** under the assembly tree, enter a name and choose **Group selected parts**.
3. **Select group: …** checks those members and makes the first member active. Switch to **Transform** to move or align them together.
4. Rename the group with **Save name**, or **Ungroup** to remove its membership without deleting components, locks or wires.

Groups have unique, trimmed names of 1–60 characters and unique IDs; at most 50 groups are accepted. Each component belongs to at most one group. Regrouping transfers selected members out of previous groups and removes emptied groups. Version-2 part removal reindexes group members alongside wire endpoints; singleton groups remain valid. Duplicating parts does not duplicate group membership, and duplicates start unlocked. Groups are selection sets, not mechanical joints, nested assemblies or a shared rotation pivot.

### Locking

- Lock/unlock one component from its tree row or inspector, a checked selection, or all members of a saved group.
- Locked parts reject position/rotation edits and removal in model helpers, not just the UI. Numeric fields, nudges and reference-pose reset are disabled; the real Three.js transform gizmo detaches.
- Batch movement rejects a selection containing locked parts atomically. Alignment can use a locked active component as the fixed reference; non-reference locked parts must be unlocked in the UI.
- Wiring, visibility, measurements, grouping and duplication remain available. Locks are editing aids, not access controls: undo/redo, explicit unlock, imports, manual load and new/example project replacement can restore different geometry.
- Group membership, names and locks participate in undo/redo, device saves, autosaves and validated JSON import/export. These are still local projects, not cloud collaboration.

Batch-selected rows are highlighted, and visible checked models receive blue bounding-box outlines in 3D. Hidden parts remain selectable but have no visible outline. Outlines are selection feedback, not collision/clearance indicators. Helpers are released when selection shrinks and when the renderer closes. Selection is tied to the history revision, so undo cannot accidentally revive stale checked indices. Camera presets now update the picking matrix immediately; clicking a model directly after changing views does not use the previous camera matrix.

### Validation

148 unit tests pass, including seven new group/lock cases covering malformed imports, immutable edits, lock enforcement, member reindexing and duplication. 21 targeted CAD browser checks pass with real Three.js/software WebGL, including group creation/rename, save/reload, export/import, lock undo/redo, invalid-import retention, phone-width layout, 3D selection outlines, gizmo detachment and existing circuit/wiring workflows. These do not establish real-device mobile performance or manufacturing accuracy.

### Remaining roadmap

1. Multi-object rotation gizmos and shared pivots (groups, locks and batch-selection feedback are now implemented).
2. 2D sketch entities, dimension constraints and a reviewed geometry-kernel prototype for extrusion/cuts.
3. Surface/hole mating, joints and clearance calculations on validated mechanical models.
4. Shared schematic/CAD electrical data and broader supported firmware/simulation adapters.
5. Authenticated cloud project storage/versioning, followed by dimensioned drawing/BOM exports and suitable manufacturing formats.

These remain separate phases; origin measurements and illustrative kit models do not make this an AutoCAD-equivalent or a manufacturing-certified CAD system.


## Compact application layout — December 2026

The CAD workspace is a bounded application frame rather than a long page of expanded forms. `/3d-lab#robot-cad` and `#cad` open it in the full workspace automatically; **Back to lab page** (or Escape outside a menu) returns to the surrounding lab. The embedded editor is also height-bounded.

- **Project setup** contains the robot template, LED example, circuit-project selector and empty-circuit action. It closes after an action, outside click or Escape. Replacement projects remain undoable.
- **New / Undo / Redo / Save / Open / Export / Import assembly** stay in the top command bar. Save/Open retain the existing manual snapshot slot. Device autosave, the file format and project limits are unchanged. Failed/corrupt storage is reported in the visible status bar; original corrupt data is not silently replaced.
- The left browser switches between **Components** and **Assembly (count)**. The component catalogue scrolls independently; the assembly tree and its **Transform / Groups / Measure** tools have their own bounded regions.
- The canvas takes the central column. View presets and Wire mode stay above it; Check, Run preview and Stop remain immediately below it, in view without scrolling the page. WebGL is still opt-in and numeric editing works without it.
- The right inspector switches between **Inspect / Wiring / Test & code**. Position/rotation fields, units, snapping, locks and fit checks are under Inspect. Terminal selection and cable lists are under Wiring. Supported preview instructions, test-button/audio controls and sketch editing/downloads are under Test & code. Turning on Wire mode reveals Wiring automatically.
- On phones, the canvas stays above a single switchable bottom panel (**Components & assembly / Inspector & testing**), instead of stacking all three desktop columns. Narrow toolbars scroll horizontally. The tree's part-name and lock buttons stay within each row.
- Panel tabs support Left/Right/Home/End keys, selected-state semantics and a single tab stop per strip. Panels remain mounted when hidden, so tab changes do not clear a pending wire, group draft, selection or assembly. Native disclosure summaries participate in the full-workspace focus trap.

### Deployment/version distinction

The public `stembuild.vercel.app` deployment was checked during this change. Vercel reports production commit `a3aba8ed320f04af1547f32f70d3fe7098ddb721` (CLI source), not this branch's base `2f758728288d268712b6dd2df3c3f044a334c140`. That explains why surrounding headings and features differ between production and this preview. This change is scoped to CAD and its workspace navigation/tests; it does not copy production-only source, promote a deployment, change a domain, or alter the database schema. Reconcile production's source before any later production promotion.

### Layout verification

Browser coverage checks the bounded frame at 1366×768, 1024×768, 390×844 and 320×640; tab/menu keyboard controls; readable, non-overflowing tree rows; corrupt-save warnings; and the retained CAD workflows. Existing software-WebGL checks still exercise actual transforms, gizmo locking, all 40 models, terminal dragging and the alarm-model click, alongside save/import/export, groups, precision, undo/redo and circuit-preview lifecycle coverage. These are desktop Chromium/software-rendering checks, not real-phone performance measurements.


Final checks: **148 unit tests and 29 targeted CAD/browser checks pass**, together with TypeScript, lint (four existing image warnings) and a 124-page Next.js production build. The local build used a placeholder database URL and a schema-engine-path override to avoid the sandbox-blocked Prisma binary download; it did not run migrations or validate a live database connection. Preview deployment uses the project's existing deployment pipeline and environment.
