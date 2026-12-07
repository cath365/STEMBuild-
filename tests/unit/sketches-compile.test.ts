import { test } from "node:test";
import assert from "node:assert/strict";
import { ROBOT_KITS } from "../../src/lib/robot-kits";
import { robotSketch } from "../../src/lib/robot-arena";
import { circuitProjects } from "../../src/lib/circuit-studio";
import { compileSketch, TOOLCHAIN } from "./helpers/avr-compile";

// Every sketch a learner can download is compiled with the real AVR GCC toolchain for the
// ATmega328P (Arduino Uno), the same compiler the site uses in the browser. A sketch that passes
// here builds a firmware image that fits the Uno. Libraries the toolchain lacks (SoftwareSerial for
// the Bluetooth car) come from the simulator's own versions with the same API; the Arduino IDE
// uses its built-in ones. This proves the code compiles, not that a real robot behaves correctly.
// Needs the toolchain folder: TOOLCHAIN_DIR=<path to @horang-corp/avr-gcc-wasm package>.

const sketches: { name: string; source: string }[] = [
  ...ROBOT_KITS.map((k) => ({ name: k.title, source: k.sketch })),
  { name: "Obstacle-avoiding robot", source: robotSketch(25) },
  ...circuitProjects.filter((p) => /void\s+setup\s*\(/.test(p.code)).map((p) => ({ name: `Circuit: ${p.name}`, source: p.code })),
];

test("there is a sketch for every robot and every Arduino circuit project", () => {
  assert.equal(ROBOT_KITS.length + 1, 7);
  assert.ok(sketches.length >= 11);
  for (const s of sketches) assert.match(s.source, /void\s+setup\s*\(/, `${s.name} has setup()`);
});

test("every downloadable sketch compiles for the Arduino Uno with AVR GCC", { skip: !TOOLCHAIN && "set TOOLCHAIN_DIR to run the real compiler" }, async () => {
  const failures: string[] = [];
  for (const s of sketches) {
    try {
      const r = await compileSketch(s.source);
      if (!r.fitsTarget) failures.push(`${s.name}: does not fit the Uno's flash (${r.flashBytes} bytes)`);
      else console.log(`  compiled ${s.name}: ${r.flashBytes} bytes`);
    } catch (e) {
      failures.push(`${s.name}:\n${String(e instanceof Error ? e.message : e).split("\n").filter((l) => /error|undefined reference/.test(l)).slice(0, 6).join("\n")}`);
    }
  }
  assert.deepEqual(failures, [], failures.join("\n\n"));
});
