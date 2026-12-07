import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanUsername, isPupilEmail, parseClassList, pupilEmail, pupilPassword, uniqueUsername, usernameBase } from "../../src/lib/pupil-accounts";

test("usernames come from the name and never clash", () => {
  assert.equal(usernameBase("Amina Phiri"), "aminap");
  assert.equal(usernameBase("  José  Mwale-Banda "), "joseb");
  assert.equal(usernameBase("Chanda"), "chanda");
  assert.equal(usernameBase("12"), "pupil");
  const taken = new Set(["aminap"]);
  assert.equal(uniqueUsername("Amina Phiri", taken), "aminap2");
  assert.equal(uniqueUsername("Amina Phiri", taken), "aminap3");
});
test("passwords are long enough and easy to type", () => {
  for (let i = 0; i < 50; i++) {
    const p = pupilPassword();
    assert.match(p, /^[a-z]+-[a-z]+-[a-z]+-\d\d$/);
    assert.ok(p.length >= 12, p);
  }
});
test("placeholder emails are on the reserved .invalid domain", () => {
  assert.equal(pupilEmail("aminap"), "aminap@pupils.stembuild.invalid");
  assert.ok(isPupilEmail(pupilEmail("x1")));
  assert.ok(!isPupilEmail("teacher@school.zm"));
});
test("class lists: one name per line, repeats and blanks dropped, limits enforced", () => {
  assert.deepEqual(parseClassList("Amina Phiri\n\n Chanda  Mulenga \nAmina Phiri").names, ["Amina Phiri", "Chanda Mulenga"]);
  assert.ok(parseClassList("").error);
  assert.ok(parseClassList("A").error);
  assert.ok(parseClassList(Array.from({ length: 61 }, (_, i) => `Pupil ${i}`).join("\n")).error);
});
test("typed usernames are cleaned", () => { assert.equal(cleanUsername(" AminaP2 "), "aminap2"); });
