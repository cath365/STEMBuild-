import { test } from "node:test";
import assert from "node:assert/strict";
import { PART_TEMPLATES } from "../../src/lib/workshop/catalog";
import { decodePart, encodePart, shareUrl } from "../../src/lib/workshop/share";

test("share links carry a part's full definition and come back identical; bad links are refused", () => {
  const dog = { ...PART_TEMPLATES.find((t) => t.id === "toy-dog")!.make(), id: "p-123", name: "Rex 🐶" };
  const payload = encodePart(dog)!;
  assert.match(payload, /^[A-Za-z0-9_-]+$/, "URL-safe");
  const back = decodePart(payload)!;
  assert.deepEqual({ ...back, id: dog.id, revision: dog.revision }, dog);
  assert.equal(back.revision, 1);
  assert.match(shareUrl("https://stembuild.vercel.app", payload), /^https:\/\/stembuild\.vercel\.app\/workshop#print=/);
  assert.equal(decodePart("not-base64!!"), null);
  assert.equal(decodePart(Buffer.from('{"evil":true}').toString("base64url")), null);
});
