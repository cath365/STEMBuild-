// Schools registering themselves: the form's choices and checks, and spotting schools that may already exist.
// No database access here, so it can be tested on its own.
import { LOCALES } from "@/lib/i18n/locales";

/** Every assigned ISO 3166-1 two-letter country code. Names come from the browser or Node (Intl.DisplayNames). */
const CODES = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
export const COUNTRY_CODES: ReadonlySet<string> = new Set(CODES);

/** Countries for the form: Zambia and its neighbours first, then everyone else by name. */
export function countryOptions(locale = "en"): [string, string][] {
  const names = new Intl.DisplayNames([locale], { type: "region" });
  const first = ["ZM", "MW", "ZW", "BW", "NA", "AO", "CD", "TZ", "MZ"];
  const rest = CODES.filter((c) => !first.includes(c)).map((c) => [c, names.of(c) ?? c] as [string, string]).sort((a, b) => a[1].localeCompare(b[1], locale));
  return [...first.map((c) => [c, names.of(c) ?? c] as [string, string]), ...rest];
}
export const countryName = (code: string) => { try { return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code; } catch { return code; } };

export const SCHOOL_TYPES = { primary: "Primary school", secondary: "Secondary school", college: "College or university", training: "Training centre", other: "Other" } as const;
export const LANGUAGE_NAMES: Record<(typeof LOCALES)[number], string> = { en: "English", fr: "Français", pt: "Português" };
export const timeZones = () => Intl.supportedValuesOf("timeZone");

export type SchoolRequestInput = {
  schoolName: string; town: string; country: string; language: string; timeZone: string; schoolType: string; learnerEstimate: number;
  contactName: string; contactRole: string; email: string; phone: string;
};

const text = (v: unknown, max: number) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, max);

/** Checks the form. Returns the clean values, or one plain-language problem. Passwords are checked separately. */
export function readSchoolRequest(get: (name: string) => unknown): { data: SchoolRequestInput } | { error: string } {
  const d = {
    schoolName: text(get("schoolName"), 120), town: text(get("town"), 80), country: text(get("country"), 2).toUpperCase(),
    language: text(get("language"), 2), timeZone: text(get("timeZone"), 64), schoolType: text(get("schoolType"), 20),
    learnerEstimate: Number(text(get("learnerEstimate"), 7)),
    contactName: text(get("contactName"), 80), contactRole: text(get("contactRole"), 80),
    email: text(get("email"), 200).toLowerCase(), phone: text(get("phone"), 30),
  };
  if (d.schoolName.length < 3) return { error: "Enter the school's full name." };
  if (d.town.length < 2) return { error: "Enter the town or city of the school." };
  if (!COUNTRY_CODES.has(d.country)) return { error: "Choose the country of the school." };
  if (!(LOCALES as readonly string[]).includes(d.language)) return { error: "Choose the language of the school." };
  if (!timeZones().includes(d.timeZone)) return { error: "Choose the school's time zone." };
  if (!(d.schoolType in SCHOOL_TYPES)) return { error: "Choose the type of school." };
  if (!Number.isInteger(d.learnerEstimate) || d.learnerEstimate < 1 || d.learnerEstimate > 100_000) return { error: "Enter roughly how many learners will use STEMBuild (a whole number)." };
  if (d.contactName.length < 2) return { error: "Enter your name (at least 2 characters)." };
  if (d.contactRole.length < 2) return { error: "Enter your role at the school, for example ICT teacher." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return { error: "Enter a valid email address." };
  const digits = d.phone.replace(/[^\d]/g, "");
  if (!/^\+?[\d\s()-]+$/.test(d.phone) || digits.length < 9 || digits.length > 15) return { error: "Enter a phone or WhatsApp number with the country code, for example +260 97 123 4567." };
  return { data: d };
}

/** A wa.me link for a phone number written with its country code, or null when it has none. */
export function whatsappLink(phone: string) {
  if (!phone.trim().startsWith("+")) return null;
  return `https://wa.me/${phone.replace(/[^\d]/g, "")}`;
}

const NOISE = new Set(["the", "of", "school", "schools", "primary", "secondary", "basic", "high", "college", "academy", "day", "boarding", "combined", "international", "community", "private", "public", "government", "and", "de", "la", "le", "escola", "ecole", "école"]);
/** The words of a school name that tell it apart from others: "St. Mary's Secondary School" → "st marys". */
export function nameKey(name: string) {
  return name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w && !NOISE.has(w)).join(" ");
}

/** Schools that may be the one being registered: the same distinctive words in the name, in the same country. */
export function possibleDuplicates<T extends { name: string; country: string | null }>(request: { schoolName: string; country: string }, schools: T[]): T[] {
  const key = nameKey(request.schoolName);
  if (!key) return [];
  return schools.filter((s) => {
    if (s.country && s.country !== request.country) return false;
    const k = nameKey(s.name);
    if (!k) return false;
    if (k === key) return true;
    // One name inside the other counts only when the shorter one has two distinctive words: "Lusaka" alone is too common.
    const [short, long] = k.length < key.length ? [k, key] : [key, k];
    return short.includes(" ") && ` ${long} `.includes(` ${short} `);
  });
}

/** Decided requests older than this are deleted; the activity log keeps the decision. */
export const KEEP_DECIDED_DAYS = 90;
