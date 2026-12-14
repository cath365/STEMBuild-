"use client";

import { useEffect, useState, useTransition } from "react";
import { deleteArticle, featureArticle, moveArticle, saveArticle, type EditorState } from "@/lib/articles/actions";
import { LABS, LEVELS, LIMITS, SECTIONS, SOURCE_KINDS, STATUS_LABEL, stepsFrom, TOPICS, type ArticleSections, type SourceInput, type Status, type Step } from "@/lib/articles/content";
import css from "./articles.module.css";

export type EditorArticle = {
  id: string; slug: string; status: Status; updatedAt: string; publishedAt: string | null; featured: boolean; reviewer: string | null;
  title: string; intro: string; topic: string; level: string; tags: string[]; byline: string; sections: ArticleSections; sources: SourceInput[];
  projectSlugs: string[]; componentSlugs: string[]; labHrefs: string[]; aiAssisted: boolean; seoTitle: string | null; seoDescription: string | null;
  image: string | null; imageAlt: string | null; imageCredit: string | null; imageLicence: string | null; imageSourceUrl: string | null;
};
type Option = { value: string; name: string };
const DIRTY = "stembuild-article-dirty";

/** Runs a server action from a form without React clearing what was typed when something is wrong. */
function useFormAction(action: (state: EditorState, form: FormData) => Promise<EditorState>) {
  const [state, setState] = useState<EditorState>({});
  const [pending, start] = useTransition();
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const element = e.currentTarget, form = new FormData(element);
    start(async () => {
      let next: EditorState;
      try { next = (await action({}, form)) ?? {}; }
      catch (error) {
        if (typeof (error as { digest?: unknown })?.digest === "string" && (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")) throw error;
        next = { problems: ["It could not be saved. Your text is still here: check the connection and try again."] };
      }
      setState(next);
      // The picture is stored now: the next save must not upload it again.
      if (next.message) element.querySelectorAll<HTMLInputElement>("input[type=file]").forEach((i) => { i.value = ""; });
      if (next.message) window.dispatchEvent(new CustomEvent(DIRTY, { detail: false }));
    });
  };
  return { state, pending, submit };
}

function Outcome({ state }: { state: EditorState }) {
  return <div role="status" aria-live="polite">
    {state.problems?.length ? <div className="error" data-testid="problems"><ul style={{ margin: 0, paddingLeft: 18 }}>{state.problems.map((p) => <li key={p}>{p}</li>)}</ul></div> : null}
    {state.message ? <span data-testid="saved-message">{state.message}</span> : null}
  </div>;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{hint ? <span className={css.hint}>{hint}</span> : null}</label>;
}

function Picks({ legend, name, options, chosen }: { legend: string; name: string; options: readonly Option[]; chosen: string[] }) {
  return <div role="group" aria-label={legend}><p style={{ margin: "0 0 8px" }}>{legend}</p>
    <div className={css.picks}>{options.map((o) => <label key={o.value} className={css.check}><input type="checkbox" name={name} value={o.value} defaultChecked={chosen.includes(o.value)} />{o.name}</label>)}</div></div>;
}

export function ArticleEditor({ article: a, projects, components }: { article: EditorArticle | null; projects: Option[]; components: Option[] }) {
  const { state, pending, submit } = useFormAction(saveArticle.bind(null, a?.id ?? null));
  const [rows, setRows] = useState<{ key: number; s: Partial<SourceInput> }[]>(() => (a?.sources.length ? a.sources : [{}]).map((s, key) => ({ key, s })));
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const change = (e: Event) => setDirty((e as CustomEvent<boolean>).detail);
    window.addEventListener(DIRTY, change);
    return () => window.removeEventListener(DIRTY, change);
  }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const touched = () => { if (!dirty) window.dispatchEvent(new CustomEvent(DIRTY, { detail: true })); };

  return <form onSubmit={submit} onChange={touched} className={css.editor} data-testid="article-editor">
    <input type="hidden" name="updatedAt" value={a?.updatedAt ?? ""} />
    <Field label="Title"><input className="input" name="title" defaultValue={a?.title} required maxLength={LIMITS.title} /></Field>
    <Field label="Introduction" hint="One or two sentences. Shown in lists and under the title."><textarea className="textarea" name="intro" rows={3} defaultValue={a?.intro} maxLength={LIMITS.intro} /></Field>
    <div className={css.pair}>
      <Field label="Topic"><select className="select" name="topic" defaultValue={a?.topic ?? ""} required><option value="" disabled>Choose…</option>{TOPICS.map((t) => <option key={t.slug} value={t.slug}>{t.name}</option>)}</select></Field>
      <Field label="Level"><select className="select" name="level" defaultValue={a?.level ?? "BEGINNER"}>{Object.entries(LEVELS).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>
      <Field label="Author line"><input className="input" name="byline" defaultValue={a?.byline ?? "STEMBuild editorial"} maxLength={100} /></Field>
      <Field label="Tags" hint="Separated by commas"><input className="input" name="tags" defaultValue={a?.tags.join(", ")} /></Field>
    </div>

    <fieldset><legend>The article</legend>
      <p className={css.hint}>Leave a line empty between paragraphs. Use <code>- </code> for a list, <code>### </code> for a small heading, <code>**bold**</code>, <code>[words](https://address)</code> for a link, and three backticks around code.</p>
      {SECTIONS.map((s) => <Field key={s.key} label={`${s.title}${s.required ? " (needed)" : ""}`} hint={s.hint}><textarea className="textarea" name={`section_${s.key}`} rows={s.required ? 7 : 4} defaultValue={a?.sections[s.key]} maxLength={LIMITS.section} /></Field>)}
    </fieldset>

    <fieldset><legend>Sources</legend>
      <p className={css.hint}>Where every fact comes from. Prefer the maker&apos;s own announcement, the datasheet or the research paper over a news report.</p>
      {rows.map(({ key, s }, i) => <div key={key} className={css.source} role="group" aria-label={`Source ${i + 1}`}>
        <Field label="Address"><input className="input" name="source_url" type="url" inputMode="url" placeholder="https://" defaultValue={s.url} /></Field>
        <div className={css.pair}>
          <Field label="Title"><input className="input" name="source_title" defaultValue={s.title} maxLength={300} /></Field>
          <Field label="Published by"><input className="input" name="source_publisher" defaultValue={s.publisher} maxLength={120} /></Field>
          <Field label="Kind"><select className="select" name="source_kind" defaultValue={s.kind ?? "ANNOUNCEMENT"}>{Object.entries(SOURCE_KINDS).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>
          <Field label="Its date, if given"><input className="input" name="source_date" type="date" defaultValue={s.publishedAt ?? ""} /></Field>
        </div>
        <div><button type="button" className="btn" onClick={() => { setRows(rows.filter((r) => r.key !== key)); touched(); }}>Remove source {i + 1}</button></div>
      </div>)}
      <div><button type="button" className="btn" onClick={() => setRows([...rows, { key: Math.max(-1, ...rows.map((r) => r.key)) + 1, s: {} }])} disabled={rows.length >= LIMITS.sources}>Add a source</button></div>
    </fieldset>

    <fieldset><legend>Picture</legend>
      <p className={css.hint}>Only use a picture you are allowed to publish. Press photos usually need permission.</p>
      {/* eslint-disable-next-line @next/next/no-img-element -- a private preview; the optimiser cannot read drafts */}
      {a?.image ? <><img src={a.image} alt={a.imageAlt ?? "The article's picture"} style={{ maxWidth: 320, height: "auto" }} /><label className={css.check}><input type="checkbox" name="removeImage" />Remove this picture</label></> : null}
      <Field label={a?.image ? "Replace it" : "Choose a picture"} hint="JPG, PNG or WEBP, up to 3.5 MB"><input className="input" type="file" name="image" accept="image/jpeg,image/png,image/webp" /></Field>
      <Field label="What it shows" hint="Read aloud to people who cannot see it"><input className="input" name="imageAlt" defaultValue={a?.imageAlt ?? ""} maxLength={220} /></Field>
      <div className={css.pair}>
        <Field label="Credit"><input className="input" name="imageCredit" defaultValue={a?.imageCredit ?? ""} maxLength={200} /></Field>
        <Field label="Licence" hint="For example CC BY 4.0, or “Own photo”"><input className="input" name="imageLicence" defaultValue={a?.imageLicence ?? ""} maxLength={120} /></Field>
        <Field label="Where it is from"><input className="input" name="imageSourceUrl" type="url" placeholder="https://" defaultValue={a?.imageSourceUrl ?? ""} /></Field>
      </div>
    </fieldset>

    <fieldset><legend>Build something with it</legend>
      <Picks legend="STEMBuild projects" name="project" options={projects} chosen={a?.projectSlugs ?? []} />
      <Picks legend="Components" name="component" options={components} chosen={a?.componentSlugs ?? []} />
      <Picks legend="Labs" name="lab" options={LABS.map((l) => ({ value: l.href, name: l.name }))} chosen={a?.labHrefs ?? []} />
    </fieldset>

    <fieldset><legend>Search engines and honesty</legend>
      <Field label="Search title" hint="Empty: the article's title"><input className="input" name="seoTitle" defaultValue={a?.seoTitle ?? ""} maxLength={LIMITS.seoTitle} /></Field>
      <Field label="Search description" hint="Empty: the introduction"><textarea className="textarea" name="seoDescription" rows={2} defaultValue={a?.seoDescription ?? ""} maxLength={LIMITS.seoDescription} /></Field>
      <label className={css.check}><input type="checkbox" name="aiAssisted" defaultChecked={a?.aiAssisted} />AI helped to write this article. Readers are told.</label>
    </fieldset>

    <div className={css.save}>
      <button className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : !a ? "Create draft" : a.status === "PUBLISHED" ? "Save correction" : "Save"}</button>
      <Outcome state={state} />
    </div>
  </form>;
}

const STEP_TEXT: Record<Step, string> = { submit: "Send to review", return: "Return to draft", approve: "Approve", publish: "Publish", unpublish: "Take down (back to draft)", archive: "Archive", restore: "Restore as draft" };

function StepForm({ article: a, step, blocked }: { article: EditorArticle; step: Step; blocked: boolean }) {
  const { state, pending, submit } = useFormAction(moveArticle.bind(null, a.id, step));
  const [when, setWhen] = useState("");
  const main = step === "submit" || step === "approve" || step === "publish";
  return <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
    <input type="hidden" name="updatedAt" value={a.updatedAt} />
    {step === "approve" ? <label className={css.check}><input type="checkbox" name="factsChecked" />I opened every source. The facts, numbers and names in this article match them, and predictions and opinions are in their own sections.</label> : null}
    {step === "publish" ? <Field label="Publish at" hint="Your local time. Empty: now."><input className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} style={{ maxWidth: 260 }} /></Field> : null}
    {step === "publish" ? <input type="hidden" name="publishAt" value={when ? new Date(when).toISOString() : ""} /> : null}
    <div><button className={main ? "btn btn-primary" : "btn"} disabled={pending || blocked} data-testid={`step-${step}`}>{pending ? "Working…" : STEP_TEXT[step]}</button></div>
    <Outcome state={state} />
  </form>;
}

/** Where the article is in Draft → Review → Approved → Published, and what can be done next. */
export function ArticleFlow({ article: a, scheduled, live }: { article: EditorArticle; scheduled: boolean; live: boolean }) {
  const [dirty, setDirty] = useState(false);
  const [, start] = useTransition();
  const removal = useFormAction(deleteArticle.bind(null, a.id));
  useEffect(() => {
    const change = (e: Event) => setDirty((e as CustomEvent<boolean>).detail);
    window.addEventListener(DIRTY, change);
    return () => window.removeEventListener(DIRTY, change);
  }, []);
  return <section className={css.flow} aria-label="Publishing" data-testid="article-flow" data-status={a.status}>
    <ol className={css.stages}>{(["DRAFT", "REVIEW", "APPROVED", "PUBLISHED"] as const).map((s) => <li key={s} aria-current={s === a.status ? "step" : undefined}>{s === "PUBLISHED" && scheduled ? "Scheduled" : STATUS_LABEL[s]}</li>)}</ol>
    {a.status === "ARCHIVED" ? <p className={css.meta}>This article is archived. Readers cannot see it.</p> : null}
    {a.reviewer ? <p className={css.meta}>Facts checked by {a.reviewer}.</p> : null}
    {scheduled && a.publishedAt ? <p className={css.meta}>Readers will see it from <time dateTime={a.publishedAt} suppressHydrationWarning>{new Date(a.publishedAt).toLocaleString()}</time>.</p> : null}
    {live ? <p className={css.meta}><a className="text-link" href={`/tech-intelligence/${a.slug}`}>See the published article</a></p> : null}
    {dirty ? <p className="notice" style={{ margin: 0 }}>Save your changes first. These steps use the saved article.</p> : null}
    {stepsFrom(a.status).map((step) => <StepForm key={step} article={a} step={step} blocked={dirty} />)}
    {a.status === "PUBLISHED" ? <div><button type="button" className="btn" onClick={() => start(() => featureArticle(a.id, !a.featured))}>{a.featured ? "Stop featuring" : "Feature on the front page"}</button></div> : null}
    {a.status === "DRAFT" || a.status === "ARCHIVED" ? <form onSubmit={removal.submit} style={{ display: "grid", gap: 10 }}>
      <label className={css.check}><input type="checkbox" name="sure" />Delete this article for good</label>
      <div><button className="btn btn-danger" disabled={removal.pending}>Delete</button></div>
      <Outcome state={removal.state} />
    </form> : null}
  </section>;
}
