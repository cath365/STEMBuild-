import { test } from "node:test";
import assert from "node:assert/strict";
import { COUNTRY_CODES, countryOptions, nameKey, possibleDuplicates, readSchoolRequest, whatsappLink } from "../../src/lib/school-requests";

const good: Record<string, string> = {
  schoolName: "  Kabulonga  Boys Secondary School ", town: "Lusaka", country: "zm", language: "en", timeZone: "Africa/Lusaka",
  schoolType: "secondary", learnerEstimate: "450", contactName: "Mary Banda", contactRole: "ICT teacher", email: "Mary@Example.org", phone: "+260 97 123 4567",
};
const read = (over: Record<string, string> = {}) => readSchoolRequest((k) => ({ ...good, ...over })[k]);

test("a complete request is cleaned up and accepted", () => {
  const r = read();
  assert.ok("data" in r);
  assert.equal(r.data.schoolName, "Kabulonga Boys Secondary School");
  assert.equal(r.data.country, "ZM");
  assert.equal(r.data.email, "mary@example.org");
  assert.equal(r.data.learnerEstimate, 450);
});

test("each wrong or missing value gives its own plain message", () => {
  const cases: [Record<string, string>, RegExp][] = [
    [{ schoolName: "A" }, /school's full name/], [{ town: "" }, /town/], [{ country: "XX" }, /country/], [{ language: "de" }, /language/],
    [{ timeZone: "Mars/Olympus" }, /time zone/], [{ schoolType: "nursery" }, /type of school/], [{ learnerEstimate: "2.5" }, /whole number/],
    [{ learnerEstimate: "0" }, /whole number/], [{ contactName: "" }, /your name/], [{ contactRole: "" }, /role/], [{ email: "mary" }, /valid email/],
    [{ phone: "12345" }, /country code/], [{ phone: "call me +260971234567" }, /country code/],
  ];
  for (const [over, message] of cases) {
    const r = read(over);
    assert.ok("error" in r, JSON.stringify(over));
    assert.match(r.error, message);
  }
});

test("every country can be chosen, with Zambia first and readable names", () => {
  const options = countryOptions();
  assert.equal(options.length, COUNTRY_CODES.size);
  assert.equal(COUNTRY_CODES.size, 249);
  assert.deepEqual(options[0], ["ZM", "Zambia"]);
  assert.ok(options.some(([c, n]) => c === "MZ" && n === "Mozambique"));
});

test("WhatsApp links need the country code", () => {
  assert.equal(whatsappLink("+260 97 123-4567"), "https://wa.me/260971234567");
  assert.equal(whatsappLink("097 123 4567"), null);
});

test("possible duplicates: the same school written differently, in the same country only", () => {
  assert.equal(nameKey("St. Mary's Secondary School"), "st marys");
  const schools = [
    { name: "St Marys Secondary", country: "ZM" }, { name: "St Mary's School", country: "MW" },
    { name: "Kabulonga Boys", country: null }, { name: "Lusaka Girls Academy", country: "ZM" }, { name: "The School", country: "ZM" },
  ];
  assert.deepEqual(possibleDuplicates({ schoolName: "St. Mary's Secondary School", country: "ZM" }, schools).map((s) => s.name), ["St Marys Secondary"]);
  assert.deepEqual(possibleDuplicates({ schoolName: "Kabulonga Boys Secondary School", country: "ZM" }, schools).map((s) => s.name), ["Kabulonga Boys"]);
  assert.deepEqual(possibleDuplicates({ schoolName: "Lusaka Girls", country: "ZM" }, schools).map((s) => s.name), ["Lusaka Girls Academy"]);
  assert.deepEqual(possibleDuplicates({ schoolName: "Lusaka", country: "ZM" }, schools), []);   // "Lusaka" alone is not "Lusaka Girls"
  assert.deepEqual(possibleDuplicates({ schoolName: "Secondary School", country: "ZM" }, schools), []);   // no distinctive words
});
