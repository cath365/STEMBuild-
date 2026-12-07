import { test } from "node:test";
import assert from "node:assert/strict";
import { boardPayload, ESP32_USB_VENDORS } from "../../src/lib/hwlab/serial-repl";
import { ESP32_EXAMPLES } from "../../src/lib/hwlab/esp32-runtime";

test("run sends the program unchanged", () => {
  assert.equal(boardPayload("run", "print('hi')"), "print('hi')");
});

test("save never destroys an existing main.py: it is renamed to the first free main.bakN.py first", () => {
  const p = boardPayload("save", "print(1)");
  const backup = p.indexOf('os.rename("main.py", name)');
  const write = p.indexOf('open("main.py", "w")');
  assert.ok(backup > 0 && write > backup, "backup happens before the new file is written");
  assert.match(p, /main\.bak%d\.py/);
  assert.match(p, /previous main\.py is kept as/);
});

test("program text with quotes, backslashes, newlines and Unicode is embedded as a valid literal", () => {
  const tricky = 'print("a\\"b")\nx = \'é ° 😀\'\n# """ end\n';
  const p = boardPayload("save", tricky);
  const literal = p.match(/f\.write\((.*)\)\n/)![1];
  assert.equal(JSON.parse(literal), tricky, "the JSON literal decodes back to exactly the program");
});

test("disable-main only renames; it never deletes", () => {
  const p = boardPayload("disable-main", "");
  assert.ok(!/os\.remove|os\.unlink|rmdir/.test(p));
  assert.match(p, /os\.rename\("main\.py", name\)/);
});

test("the device chooser is limited to ESP32 USB-serial bridges, and five examples exist", () => {
  assert.deepEqual(ESP32_USB_VENDORS, [0x10c4, 0x1a86, 0x0403, 0x303a]);
  assert.equal(ESP32_EXAMPLES.length, 5);
});
