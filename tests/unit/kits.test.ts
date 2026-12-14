import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { KITS, kitTotal, parsePrices } from "../../src/lib/equipment/kits";

test("every do-it-for-real task links to a real lab page and asks for evidence", () => {
  for (const kit of KITS) {
    assert.ok(kit.items.length > 0 && kit.safety.length > 0, kit.id);
    for (const t of kit.tasks) {
      assert.ok(existsSync(`src/app/[lang]${t.lab}/page.tsx`), `${kit.id}: ${t.lab} exists`);
      assert.ok(t.steps.length >= 2 && t.evidence.length >= 1, `${kit.id}: ${t.title}`);
    }
  }
});

test("prices come only from the school; totals count only priced items", () => {
  assert.deepEqual(parsePrices('{"a":5,"b":-1,"c":"x"}'), { a: 5 });
  assert.deepEqual(parsePrices("{broken"), {});
  const kit = KITS[0];
  const t = kitTotal(kit, { [`${kit.id}:${kit.items[0].part}`]: 300, [`${kit.id}:${kit.items[2].part}`]: 2 });
  assert.equal(t.total, 300 * kit.items[0].qty + 2 * kit.items[2].qty);
  assert.equal(t.missing, kit.items.length - 2);
});
