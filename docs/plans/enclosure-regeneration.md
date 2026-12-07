# Plan: enclosure regenerates when a component moves (not built yet)

Goal (CLAUDE.md, "Parametric history"): the project is an ordered list of steps replayed to build the
model; changing any value rebuilds everything after it. Today the enclosure is generated once and stored
as plain numbers, so moving the Uno leaves the box behind.

## Where we are today
- A project stores `parts` (each a parametric feature list: already a per-part history), `bodies`
  (placed instances with a transform), `joints`, `revisions`.
- `makeEnclosure(placed, options)` is pure: same inputs → same base and lid. That makes it a natural
  *step* that can be replayed.
- "Make enclosure" fastens each board to the base with a fixed joint (board = child of base), so moving
  the base carries the boards (`moveBody` → `descendants`). If the base were regenerated from the
  boards, that joint would make a loop: board moves → base moves → board is carried. This must change.

## Design
1. **Generator step on the part.** `PartDef` gains an optional
   `generator: { kind: "enclosure"; inputs: string[] /* body ids */; options: EnclosureOptions; dataVersions: Record<componentId, string> }`.
   Generated features keep stable ids derived from their source (`standoff-<bodyId>-<holeIndex>`,
   `port-<bodyId>-<portId>`, `cable-slot`, `shell`, `cavity`), so later steps can refer to them.
   Features the user adds after the generated ones (a vent, a logo, a fillet) are kept and replayed after
   regeneration, as Fusion keeps timeline features after a changed one.
2. **Inputs replace the joint.** The boards are not children of the base any more; the generator's
   `inputs` is the link. Moving the base (or the group) moves its inputs with it; moving an input
   regenerates the base. One direction only, so no loop.
3. **`regenerate(project)`**, pure, run on every commit: for each part with a generator, in dependency
   order, rebuild the generated features from the current input transforms; if the result differs, write
   the new features, bump the part's `revision`, and set the base body's transform to the new `baseAt`
   **without** moving the inputs. The lid's features update; its own position stays where the user put it.
4. **When it runs.** On drag *end* and on numeric edits, not every animation frame (the kernel already
   runs in a worker); debounced ~150 ms. Undo/redo restore the whole project, so they undo regeneration too.
5. **Timeline strip** at the bottom: one chip per step (Place Uno · Enclosure · Vent holes …). Clicking
   Enclosure opens its options (wall, clearance, mount, slot) and editing them regenerates.
6. **Safety for printed parts.** Print records already store the revision printed. After regeneration the
   manifest shows "printed revision 2, current revision 3" so nobody fits an out-of-date print. If a
   component's data file changes (`dataVersions` differs), show "Component data updated: regenerate?"
   instead of changing a printed design silently.
7. **File format.** Project `version` 1 → 2 with a migration: old baked enclosures open unchanged (no
   generator); a "Link to components" button converts one (re-derives inputs from the joints, removes them).
   `parseProject` validates the generator block (known kind, existing body ids, option ranges).
8. **Failure handling.** If an input is deleted, or turned to an angle the generator does not support,
   the step shows a red chip with the reason and keeps the last good geometry (it does not vanish).

## Acceptance tests (to write before building)
- Move the Uno 10 mm in X: the base regenerates; the USB-B and jack openings still clear the plug bodies
  (the existing probe test) and stay within 0.5 mm of the ports.
- Turn the Uno 90°: the openings move to the new wall; standoff centres equal the turned hole positions.
- A vent added by the user after "Enclosure" is still there after regeneration (same position in base coordinates).
- Undo after a move restores both the board and the old base exactly.
- Save → reopen keeps the generator; a version-1 project with a baked enclosure still opens unchanged.
- Moving the base moves the Uno with it, and does **not** trigger a regeneration loop (one rebuild at most).
- Regeneration of one enclosure completes in < 300 ms on the test laptop (kernel worker).

## Order of work (small steps, each verified)
1. `generator` field + validation + version-2 migration (no behaviour change). Tests: round-trip, old files.
2. `regenerate()` pure function + tests above (unit, no UI).
3. Replace the board→base joint with the input link; move-base-moves-inputs. Tests: no loop, undo.
4. Hook into commit (debounced) + "printed revision is out of date" badge.
5. Timeline strip UI + editing enclosure options. Browser test: drag the Uno, see the box follow.
