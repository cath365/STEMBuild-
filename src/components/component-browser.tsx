"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { buildProjects, componentCatalog, componentCategories } from "@/lib/build-catalog";
import { componentName, ownedBoardNames, projectReadiness, useOwnedComponents } from "@/lib/my-components";
import { ComponentVisualCard } from "@/components/component-visual-card";
import { useLevel } from "@/components/learn/use-learning";
import { EDUCATION_LEVELS, LEVEL_INFO, isEducationLevel, suitsLevel, type EducationLevel } from "@/lib/learn/levels";
import { levelOf } from "@/lib/learn/roadmap";
import { fill } from "@/lib/i18n/locales";
import type { LibraryText } from "@/lib/i18n/library-text";

const INITIAL_MATCHES = 8;
/** "**3** parts" → <strong>3</strong> parts. */
const bold = (text: string) => text.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
/** "mine" follows the level chosen on /start; "all" shows everything. */
type LevelFilter = "all" | "mine" | EducationLevel;

export function ComponentBrowser({ t }: { t: LibraryText }) {
  const named = (map: object, key: string) => (map as Record<string, string>)[key] ?? key;
  const level = (id: EducationLevel) => (t.levels as Record<string, { label: string; short: string; who: string }>)[id] ?? LEVEL_INFO[id];
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [owned, setOwned] = useOwnedComponents();
  const [showMine, setShowMine] = useState(false);
  const [showAllMatches, setShowAllMatches] = useState(false);
  const [myLevel] = useLevel();
  const [levelFilter, setLevelFilter] = useState<LevelFilter>("all");
  const activeLevel: EducationLevel | null = levelFilter === "all" ? null : levelFilter === "mine" ? myLevel : levelFilter;

  function toggle(slug: string) {
    setOwned(owned.includes(slug) ? owned.filter((item) => item !== slug) : [...owned, slug]);
  }

  function clearOwned() {
    if (!window.confirm(fill(t.clearConfirm, { count: owned.length }))) return;
    setOwned([]);
    setShowMine(false);
  }

  function resetFilters() {
    setQuery("");
    setCategory("All");
    setShowMine(false);
    setLevelFilter("all");
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return componentCatalog.filter((item) => {
      if (showMine && !owned.includes(item.slug)) return false;
      if (category !== "All" && item.category !== category) return false;
      if (activeLevel && !suitsLevel(levelOf(item.slug), activeLevel)) return false;
      if (!q) return true;
      return [item.name, item.category, item.summary, item.interface, item.voltage].join(" ").toLowerCase().includes(q);
    });
  }, [query, category, owned, showMine, activeLevel]);

  const matchedProjects = useMemo(() => {
    const boards = ownedBoardNames(owned);
    return buildProjects.map((project) => ({ project, ...projectReadiness(project, owned, boards) })).sort((a, b) => {
      const aScore = a.missing.length + (a.hasBoard ? 0 : 1);
      const bScore = b.missing.length + (b.hasBoard ? 0 : 1);
      return aScore - bScore || a.project.title.localeCompare(b.project.title);
    });
  }, [owned]);
  const readyCount = matchedProjects.filter((item) => item.ready).length;
  const visibleMatches = showAllMatches ? matchedProjects : matchedProjects.slice(0, INITIAL_MATCHES);
  const filtersActive = Boolean(query.trim()) || category !== "All" || showMine || levelFilter !== "all";

  return <div className="stack">
    <section className="card component-toolbox">
      <div>
        <div className="eyebrow">{t.myEyebrow}</div>
        <h2>{t.myTitle}</h2>
        <p className="muted">{t.myText}</p>
        {owned.length ? <div className="inline"><a className="text-link" href="#kit-matches">{t.seeProjects}</a><button type="button" className="kit-clear" onClick={clearOwned}>{t.clearParts}</button></div> : null}
      </div>
      <div className="component-toolbox-count"><strong>{owned.length}</strong><span>{t.partsSelected}</span>{owned.length ? <span className="kit-ready-count">{fill(t.projectsReady, { count: readyCount })}</span> : null}</div>
    </section>

    <section className="card">
      <div className="component-search-row">
        <label className="field component-search"><span>{t.find}</span><input className="input" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.findPlaceholder}/></label>
        <label className="field component-filter"><span>{t.category}</span><select className="select" value={category} onChange={(event) => setCategory(event.target.value)}><option value="All">{t.all}</option>{componentCategories.map((item) => <option key={item} value={item}>{named(t.categories, item)}</option>)}</select></label>
        <label className="field component-filter"><span>{t.levelLabel}</span><select className="select" value={levelFilter} onChange={(event) => { const v = event.target.value; setLevelFilter(v === "mine" || isEducationLevel(v) ? v : "all"); }}>
          <option value="all">{t.allLevels}</option>
          {myLevel ? <option value="mine">{fill(t.myLevel, { level: level(myLevel).short })}</option> : null}
          {EDUCATION_LEVELS.map((id) => <option key={id} value={id}>{fill(t.upTo, { level: level(id).label })}</option>)}
        </select></label>
        <button type="button" className={showMine ? "btn btn-primary" : "btn"} aria-pressed={showMine} disabled={!owned.length && !showMine} onClick={() => setShowMine((value) => !value)}>{showMine ? t.showingMine : t.showMine}</button>
      </div>
      <div className="inline small muted" style={{marginTop:12}}><span role="status">{fill(t.shown, { shown: filtered.length, total: componentCatalog.length })}</span>{filtersActive ? <button type="button" className="kit-clear" onClick={resetFilters}>{t.reset}</button> : null}</div>
    </section>

    <section className="component-grid" aria-label={t.listLabel}>
      {filtered.map((item) => {
        const selected = owned.includes(item.slug);
        return <article className={selected ? "card component-card owned" : "card component-card"} key={item.slug}>
          <ComponentVisualCard slug={item.slug} compact />
          <div className="component-card-top"><span className="badge">{named(t.categories, item.category)}</span><span className="badge" title={level(levelOf(item.slug)).who}>{level(levelOf(item.slug)).short}</span><button type="button" className={selected ? "component-own selected" : "component-own"} aria-pressed={selected} onClick={() => toggle(item.slug)}>{selected ? t.have : t.add}</button></div>
          <h3>{item.name}</h3>
          <p className="muted">{item.summary}</p>
          <dl className="component-facts"><div><dt>{t.voltage}</dt><dd>{item.voltage}</dd></div><div><dt>{t.interface}</dt><dd>{item.interface}</dd></div></dl>
          <div className="component-safety"><strong>{t.safety}</strong> {item.safety}</div>
          <Link className="text-link" href={`/components/${item.slug}`}>{t.learn}</Link>
        </article>;
      })}
    </section>
    {!filtered.length ? <div className="card empty"><h3>{t.noneTitle}</h3><p>{t.noneText}</p><button type="button" className="btn" onClick={resetFilters}>{t.showAll}</button></div> : null}

    {owned.length ? <div className="kit-bar" aria-label={t.kitLabel}>
      <span>{bold(fill(t.kitSummary, { parts: owned.length, ready: readyCount }))}</span>
      <a className="btn btn-primary" href="#kit-matches">{t.seeMatches}</a>
    </div> : null}

    <section className="card kit-matches" id="kit-matches">
      <div className="eyebrow">{t.matchEyebrow}</div>
      <h2 style={{marginTop:8}}>{t.matchTitle}</h2>
      <p className="muted">{t.matchLead}</p>
      {!owned.length ? <div className="notice">{t.selectFew}</div> : <>
        <div className="project-match-grid">{visibleMatches.map(({project, missing, hasBoard, ready}) => <div className="card card-muted" key={project.slug}>
          <div className="inline"><span className="badge">{named(t.projectLevels, project.level)}</span><span className="badge">{named(t.projectAreas, project.area)}</span>{ready ? <span className="badge badge-green">{t.readyBadge}</span> : null}</div>
          <h3 style={{marginTop:12}}>{t.projectTitles[project.slug] ?? project.title}</h3>
          {ready ? <p>{t.haveAll}</p> : <div className="small muted kit-missing">
            {!hasBoard ? <p>{fill(t.addBoard, { list: project.boards.join(", ") })}</p> : null}
            {missing.length ? <p>{fill(t.missing, { count: missing.length, list: missing.slice(0, 4).map(componentName).join(", ") + (missing.length > 4 ? fill(t.andMore, { count: missing.length - 4 }) : "") })}</p> : null}
          </div>}
          <Link className="text-link" href={`/build/${project.slug}`}>{ready ? t.startBuilding : t.seeNeed} →</Link>
        </div>)}</div>
        {matchedProjects.length > INITIAL_MATCHES ? <button type="button" className="btn" style={{marginTop:16}} onClick={() => setShowAllMatches((value) => !value)}>{showAllMatches ? t.fewer : fill(t.allProjects, { count: matchedProjects.length })}</button> : null}
      </>}
    </section>
  </div>;
}
