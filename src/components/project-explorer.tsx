"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { BuildProject, LearningLevel } from "@/lib/build-catalog";
import { fill } from "@/lib/i18n/locales";
import type { Messages } from "@/lib/i18n/messages";
import { componentName, ownedBoardNames, projectReadiness, useOwnedComponents } from "@/lib/my-components";

const levels: LearningLevel[] = ["Beginner", "Intermediate", "Advanced"];
type LengthFilter = "any" | "short" | "medium" | "long";
const lengths: { value: LengthFilter; test: (minutes: number) => boolean }[] = [
  { value: "any", test: () => true },
  { value: "short", test: (minutes) => minutes < 60 },
  { value: "medium", test: (minutes) => minutes >= 60 && minutes <= 120 },
  { value: "long", test: (minutes) => minutes > 120 },
];
const ANY = "";

function matchesQuery(project: BuildProject, q: string) {
  if (!q) return true;
  return [project.title, project.summary, project.area, project.outcome, ...project.skills].join(" ").toLowerCase().includes(q);
}

/** Projects come with their title, summary and skills already in the visitor's language; areas and levels are keys. */
export function ProjectExplorer({ projects: buildProjects, t }: { projects: BuildProject[]; t: Messages["projects"] }) {
  const areas = [ANY, ...Array.from(new Set(buildProjects.map((project) => project.area)))];
  const boards = Array.from(new Set(buildProjects.flatMap((project) => project.boards)));
  const [query, setQuery] = useState("");
  const [area, setArea] = useState(ANY);
  const [board, setBoard] = useState(ANY);
  const [length, setLength] = useState<LengthFilter>("any");
  const [owned] = useOwnedComponents();
  const [readyOnly, setReadyOnly] = useState(false);

  const readiness = useMemo(() => {
    const ownedBoards = ownedBoardNames(owned);
    return new Map(buildProjects.map((project) => [project.slug, projectReadiness(project, owned, ownedBoards)]));
  }, [owned, buildProjects]);

  const lengthTest = lengths.find((item) => item.value === length)?.test ?? (() => true);
  const q = query.trim().toLowerCase();
  const filtered = buildProjects.filter((project) =>
    matchesQuery(project, q)
    && (area === ANY || project.area === area)
    && (board === ANY || project.boards.includes(board))
    && lengthTest(project.minutes)
    && (!readyOnly || readiness.get(project.slug)?.ready));
  const filtersActive = Boolean(q) || area !== ANY || board !== ANY || length !== "any" || readyOnly;

  function reset() {
    setQuery("");
    setArea(ANY);
    setBoard(ANY);
    setLength("any");
    setReadyOnly(false);
  }

  return <div className="stack">
    <section className="card project-filters" aria-label={t.filters}>
      <div className="project-filter-row">
        <label className="field"><span>{t.search}</span><input className="input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.searchPlaceholder}/></label>
        <label className="field"><span>{t.board}</span><select className="select" value={board} onChange={(event) => setBoard(event.target.value)}><option value={ANY}>{t.anyBoard}</option>{boards.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label className="field"><span>{t.time}</span><select className="select" value={length} onChange={(event) => setLength(event.target.value as LengthFilter)}>{lengths.map((item) => <option key={item.value} value={item.value}>{{ any: t.anyLength, short: t.short, medium: t.medium, long: t.long }[item.value]}</option>)}</select></label>
      </div>
      <div className="project-area-chips" role="group" aria-label={t.areaGroup}>{areas.map((item) => <button key={item} type="button" aria-pressed={area === item} className={area === item ? "chip active" : "chip"} onClick={() => setArea(item)}>{item === ANY ? t.all : t.areas[item as keyof typeof t.areas] ?? item}</button>)}</div>
      <div className="project-filter-foot">
        {owned.length
          ? <label className="project-ready-toggle"><input type="checkbox" checked={readyOnly} onChange={(event) => setReadyOnly(event.target.checked)}/> {t.readyOnly}</label>
          : <span className="small muted">{t.tickBefore} <Link className="text-link" href="/components">{t.tickLink}</Link> {t.tickAfter}</span>}
        <span className="small muted" role="status">{fill(t.count, { shown: filtered.length, total: buildProjects.length })}{filtersActive ? <> · <button type="button" className="kit-clear" onClick={reset}>{t.reset}</button></> : null}</span>
      </div>
    </section>

    {levels.map((level) => {
      const projects = filtered.filter((project) => project.level === level);
      if (!projects.length) return null;
      return <section id={level} key={level} className="project-level-section">
        <div className="section-title"><div><div className="eyebrow">{t.levels[level]}</div><h2>{t.levelHeadings[level]}</h2></div><span className="badge">{projects.length === 1 ? t.one : fill(t.many, { count: projects.length })}</span></div>
        <div className="project-library-grid">{projects.map((project) => {
          const status = owned.length ? readiness.get(project.slug) : undefined;
          return <article className="card project-library-card" key={project.slug}>
            <div className="inline"><span className="badge">{t.areas[project.area]}</span><span className="badge">{fill(t.minutes, { count: project.minutes })}</span>{status?.ready ? <span className="badge badge-green">{t.ready}</span> : null}</div>
            <h3>{project.title}</h3>
            <p className="muted">{project.summary}</p>
            <div className="small"><strong>{t.learn}</strong> {project.skills.join(" · ")}</div>
            <div className="small muted" style={{marginTop:8}}><strong>{t.boards}</strong> {project.boards.join(", ")}</div>
            {status && !status.ready && status.missing.length ? <div className="small muted" style={{marginTop:8}}><strong>{t.stillNeed}</strong> {status.missing.slice(0, 3).map(componentName).join(", ")}{status.missing.length > 3 ? ` ${fill(t.more, { count: status.missing.length - 3 })}` : ""}</div> : null}
            <div className="project-card-actions"><Link className="btn btn-primary" href={`/build/${project.slug}`}>{t.start}</Link></div>
          </article>;
        })}</div>
      </section>;
    })}

    {!filtered.length ? <div className="card empty"><h3>{t.emptyTitle}</h3><p>{t.emptyBody}</p><button type="button" className="btn" onClick={reset}>{t.showAll}</button></div> : null}
  </div>;
}
