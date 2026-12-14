// Tech Intelligence: what an article is made of, and the rules that decide when the public may read it.
// No database and no React here, so the same rules run on the server, in forms and in unit tests.

import { buildProjects, componentCatalog } from "@/lib/build-catalog";

export const TOPICS = [
  { slug: "embedded-iot", name: "Embedded systems & IoT" },
  { slug: "robotics", name: "Robotics & automation" },
  { slug: "ai", name: "AI & edge AI" },
  { slug: "electronics", name: "Electronics & microcontrollers" },
  { slug: "fabrication", name: "Digital fabrication & 3D printing" },
  { slug: "pcb", name: "PCB design & engineering" },
  { slug: "agriculture", name: "Agricultural technology" },
  { slug: "industry", name: "Industrial technology" },
  { slug: "research", name: "Engineering research & innovation" },
  { slug: "africa", name: "African technology" },
] as const;
export type TopicSlug = (typeof TOPICS)[number]["slug"];
export const topicBySlug = (slug: string) => TOPICS.find((t) => t.slug === slug);

/** The parts of an article, in reading order. `kind` keeps facts apart from forecasts and from our own advice. */
export const SECTIONS = [
  { key: "changed", title: "What changed?", kind: "fact", required: true, hint: "The development itself: who, what, when. Only what the sources say." },
  { key: "matters", title: "Why does it matter?", kind: "fact", required: true, hint: "Who it helps and what it makes possible." },
  { key: "how", title: "How it works", kind: "fact", required: true, hint: "For a beginner: plain words, one idea at a time." },
  { key: "advanced", title: "How it works, in more depth", kind: "fact", required: false, hint: "For advanced readers: protocols, architecture, numbers with their source." },
  { key: "applications", title: "Practical applications", kind: "fact", required: false, hint: "Where it is used, or can be used." },
  { key: "ideas", title: "Project ideas", kind: "advice", required: false, hint: "What a learner could build." },
  { key: "requirements", title: "What you need", kind: "advice", required: false, hint: "Hardware, software and tools. Only compatibility you have checked." },
  { key: "risks", title: "Risks and limits", kind: "fact", required: false, hint: "Safety, cost, what it cannot do." },
  { key: "outlook", title: "What may come next", kind: "forecast", required: false, hint: "Predictions. Say whose prediction it is." },
  { key: "view", title: "STEMBuild's view", kind: "advice", required: false, hint: "Our opinion or recommendation, not a fact." },
] as const;
export type SectionKey = (typeof SECTIONS)[number]["key"];
export type ArticleSections = Partial<Record<SectionKey, string>>;
export const KIND_LABEL = { fact: null, forecast: "Prediction, not a confirmed fact", advice: "Recommendation from STEMBuild" } as const;

export const SOURCE_KINDS = { ANNOUNCEMENT: "Official announcement", DATASHEET: "Datasheet or documentation", RESEARCH: "Research paper", NEWS: "News report", OTHER: "Other" } as const;
export type SourceKind = keyof typeof SOURCE_KINDS;
export type SourceInput = { title: string; publisher: string; url: string; kind: SourceKind; publishedAt: string | null };

/** STEMBuild's own labs an article may send readers to. A unit test checks that each page exists. */
export const LABS = [
  { href: "/studio", name: "Maker Studio" }, { href: "/hardware-lab", name: "Hardware Lab" }, { href: "/workshop", name: "3D Workshop" },
  { href: "/pcb-studio", name: "PCB Studio" }, { href: "/3d-lab", name: "3D Lab" }, { href: "/tools/virtual-arduino", name: "Virtual Arduino" },
  { href: "/tools/iot-sandbox", name: "IoT sandbox" }, { href: "/tools/sensor-bench", name: "Sensor bench" }, { href: "/tools/oscilloscope", name: "Oscilloscope" },
  { href: "/tools/plc-trainer", name: "PLC trainer" }, { href: "/tools/3d-printing", name: "3D printing" }, { href: "/tools/solar-design", name: "Solar design" },
] as const;

export const LEVELS = { BEGINNER: "Beginner", INTERMEDIATE: "Intermediate", ADVANCED: "Advanced" } as const;
export const LIMITS = { title: 140, intro: 400, section: 8000, tags: 8, sources: 20, refs: 8, seoTitle: 70, seoDescription: 170 };

export type ArticleInput = {
  title: string; intro: string; topic: TopicSlug; level: keyof typeof LEVELS; tags: string[]; byline: string;
  sections: ArticleSections; sources: SourceInput[]; projectSlugs: string[]; componentSlugs: string[]; labHrefs: string[];
  seoTitle: string | null; seoDescription: string | null; aiAssisted: boolean;
};

export function slugify(value: string) {
  return value.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 80).replace(/^-+|-+$/g, "");
}
/** Addresses under /tech-intelligence that are pages of their own, so no article may take them. */
export const RESERVED_SLUGS = new Set(["saved", "image"]);

export function httpsUrl(value: string): string | null {
  try { const u = new URL(value.trim()); return u.protocol === "https:" && u.hostname.includes(".") && !u.username ? u.href : null; } catch { return null; }
}
/** "2026-12-14" as a real calendar day, or null. */
export function dayOf(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value) ? d : null;
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "").replace(/\r\n/g, "\n").trim();
const many = (form: FormData, name: string) => [...new Set(form.getAll(name).map(String).filter(Boolean))];

/** Reads the editor's form. Every problem is listed at once, in words the editor can act on. */
export function readArticleForm(form: FormData, now = new Date()): { input: ArticleInput; problems: string[] } {
  const problems: string[] = [];
  const bounded = (name: string, label: string, max: number) => { const v = text(form, name); if (v.length > max) problems.push(`${label} is ${v.length} characters long; the limit is ${max}.`); return v; };
  const title = bounded("title", "The title", LIMITS.title), intro = bounded("intro", "The introduction", LIMITS.intro);
  if (title.length < 5) problems.push("Give the article a title.");
  const topic = text(form, "topic");
  if (!topicBySlug(topic)) problems.push("Choose a topic.");
  const level = text(form, "level") as ArticleInput["level"];
  if (!Object.hasOwn(LEVELS, level)) problems.push("Choose a level.");
  const tags = [...new Set(text(form, "tags").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean))];
  if (tags.length > LIMITS.tags || tags.some((t) => t.length > 30)) problems.push(`Use at most ${LIMITS.tags} tags of up to 30 characters.`);
  const sections: ArticleSections = {};
  for (const s of SECTIONS) { const v = bounded(`section_${s.key}`, `“${s.title}”`, LIMITS.section); if (v) sections[s.key] = v; }

  const column = (name: string) => form.getAll(name).map((v) => String(v).trim());
  const [titles, publishers, urls, kinds, dates] = ["source_title", "source_publisher", "source_url", "source_kind", "source_date"].map(column);
  const sources: SourceInput[] = [];
  urls.forEach((url, i) => {
    if (!url && !titles[i] && !publishers[i]) return;   // an empty row of the form
    const n = sources.length + 1, href = httpsUrl(url), kind = kinds[i] as SourceKind, date = dates[i] ?? "";
    if (!href) problems.push(`Source ${n}: give its full https:// address.`);
    if (!titles[i] || !publishers[i]) problems.push(`Source ${n}: give its title and who published it.`);
    if (!Object.hasOwn(SOURCE_KINDS, kind)) problems.push(`Source ${n}: choose what kind of source it is.`);
    const day = date ? dayOf(date) : null;
    if (date && !day) problems.push(`Source ${n}: the date is not a real date.`);
    if (day && day.getTime() > now.getTime() + 86_400_000) problems.push(`Source ${n}: its date is in the future.`);
    if (href && sources.some((s) => s.url === href)) problems.push(`Source ${n} is listed twice.`);
    sources.push({ title: (titles[i] ?? "").slice(0, 300), publisher: (publishers[i] ?? "").slice(0, 120), url: href ?? url.slice(0, 500), kind, publishedAt: day ? date : null });
  });
  if (sources.length > LIMITS.sources) problems.push(`Use at most ${LIMITS.sources} sources.`);

  const refs = (name: string, label: string, exists: (v: string) => boolean) => {
    const list = many(form, name);
    if (list.length > LIMITS.refs) problems.push(`Choose at most ${LIMITS.refs} ${label}.`);
    if (!list.every(exists)) problems.push(`One of the chosen ${label} no longer exists.`);
    return list;
  };
  const input: ArticleInput = {
    title, intro, topic: topic as TopicSlug, level, tags, byline: bounded("byline", "The author line", 100) || "STEMBuild editorial", sections, sources,
    projectSlugs: refs("project", "projects", (v) => buildProjects.some((p) => p.slug === v)),
    componentSlugs: refs("component", "components", (v) => componentCatalog.some((c) => c.slug === v)),
    labHrefs: refs("lab", "labs", (v) => LABS.some((l) => l.href === v)),
    seoTitle: bounded("seoTitle", "The search title", LIMITS.seoTitle) || null, seoDescription: bounded("seoDescription", "The search description", LIMITS.seoDescription) || null,
    aiAssisted: form.get("aiAssisted") === "on",
  };
  return { input, problems };
}

/** What is stored as JSON may be older than the code: keep only sections that are known and are text. */
export function sectionsOf(value: unknown): ArticleSections {
  const v = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(SECTIONS.flatMap((s) => (typeof v[s.key] === "string" && v[s.key] ? [[s.key, v[s.key]]] : [])));
}

// ---- Workflow: Draft → Review → Approved → Published ----

export type Status = "DRAFT" | "REVIEW" | "APPROVED" | "PUBLISHED" | "ARCHIVED";
export const STATUS_LABEL: Record<Status, string> = { DRAFT: "Draft", REVIEW: "In review", APPROVED: "Approved", PUBLISHED: "Published", ARCHIVED: "Archived" };
export type Step = "submit" | "return" | "approve" | "publish" | "unpublish" | "archive" | "restore";
const STEPS: Record<Step, { from: Status[]; to: Status }> = {
  submit: { from: ["DRAFT"], to: "REVIEW" },
  return: { from: ["REVIEW", "APPROVED"], to: "DRAFT" },
  approve: { from: ["REVIEW"], to: "APPROVED" },
  publish: { from: ["APPROVED"], to: "PUBLISHED" },
  unpublish: { from: ["PUBLISHED"], to: "DRAFT" },
  archive: { from: ["DRAFT", "REVIEW", "APPROVED", "PUBLISHED"], to: "ARCHIVED" },
  restore: { from: ["ARCHIVED"], to: "DRAFT" },
};
export const isStep = (v: string): v is Step => Object.hasOwn(STEPS, v);
export const nextStatus = (from: Status, step: Step): Status | null => (STEPS[step].from.includes(from) ? STEPS[step].to : null);
export const stepsFrom = (from: Status) => (Object.keys(STEPS) as Step[]).filter((s) => nextStatus(from, s));
/** What was approved is what gets published: changing an approved article sends it back to review. */
export const statusAfterEdit = (from: Status): Status => (from === "APPROVED" ? "REVIEW" : from);

/** What is still missing before an article may be approved, or stay published after a correction. */
export function readyProblems(a: { intro: string; sections: ArticleSections; sources: { url: string }[]; imagePath: string | null; imageAlt: string | null; imageCredit: string | null; imageLicence: string | null }): string[] {
  const out: string[] = [];
  if (a.intro.length < 40) out.push("Write an introduction of at least 40 characters.");
  for (const s of SECTIONS) if (s.required && !a.sections[s.key]) out.push(`Write the section “${s.title}”.`);
  if (!a.sources.length) out.push("Add at least one source.");
  if (a.imagePath && !(a.imageAlt && a.imageCredit && a.imageLicence)) out.push("Describe the picture, and give its credit and licence.");
  return out;
}

/** The one test of whether the public may read an article. Scheduled articles appear when their time comes. */
export const isPublic = (a: { status: Status; publishedAt: Date | null }, now = new Date()) => a.status === "PUBLISHED" && !!a.publishedAt && a.publishedAt <= now;

// ---- Text: a small safe subset of Markdown, parsed to data and never to HTML ----

export type Inline = { t: "text" | "bold" | "code"; v: string } | { t: "link"; v: string; href: string };
export type Block = { t: "p" | "h"; c: Inline[] } | { t: "ul" | "ol"; items: Inline[][] } | { t: "code"; v: string };

export function parseInline(s: string): Inline[] {
  const out: Inline[] = [], re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0;
  for (const m of s.matchAll(re)) {
    if (m.index > at) out.push({ t: "text", v: s.slice(at, m.index) });
    if (m[1]) out.push({ t: "bold", v: m[1] });
    else if (m[2]) out.push({ t: "code", v: m[2] });
    else { const href = /^\/(?![/\\])/.test(m[4]) ? m[4] : httpsUrl(m[4]); out.push(href ? { t: "link", v: m[3], href } : { t: "text", v: m[3] }); }
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ t: "text", v: s.slice(at) });
  return out;
}

export function parseText(source: string): Block[] {
  const out: Block[] = [], lines = source.split("\n");
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (line.startsWith("```")) {
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) code.push(lines[i]);
      i++; out.push({ t: "code", v: code.join("\n") }); continue;
    }
    if (line.startsWith("### ")) { out.push({ t: "h", c: parseInline(line.slice(4)) }); i++; continue; }
    const list = /^- /.test(line) ? { t: "ul" as const, re: /^- / } : /^\d+\. /.test(line) ? { t: "ol" as const, re: /^\d+\. / } : null;
    if (list) {
      const items: Inline[][] = [];
      for (; i < lines.length && list.re.test(lines[i]); i++) items.push(parseInline(lines[i].replace(list.re, "")));
      out.push({ t: list.t, items }); continue;
    }
    const para: string[] = [];
    for (; i < lines.length && lines[i].trim() && !/^(```|### |- |\d+\. )/.test(lines[i]); i++) para.push(lines[i].trim());
    out.push({ t: "p", c: parseInline(para.join(" ")) });
  }
  return out;
}

/** Minutes to read, at 200 words a minute. */
export function readingMinutes(intro: string, sections: ArticleSections) {
  const words = [intro, ...Object.values(sections)].join(" ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}
