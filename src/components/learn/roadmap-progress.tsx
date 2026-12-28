"use client";

import Link from "next/link";
import { currentStage, stageProgress } from "@/lib/learn/roadmap";
import { LEVEL_INFO, suitsLevel } from "@/lib/learn/levels";
import { useLearned, useLevel } from "@/components/learn/use-learning";
import { useIsClient } from "@/lib/use-stored-value";
import { fill } from "@/lib/i18n/locales";
import { levelText, stageText, type StartText } from "@/lib/i18n/start-text";

export function RoadmapProgress({ names, studioReady, t }: { names: Record<string, string>; studioReady: string[]; t: StartText }) {
  const [learned] = useLearned();
  const [level] = useLevel();
  const isClient = useIsClient();
  const progress = stageProgress(learned);
  const total = progress.reduce((n, p) => n + p.stage.core.length, 0);
  const done = progress.reduce((n, p) => n + p.learned, 0);
  const current = currentStage(learned);
  const nextSlug = current.core.find((c) => !learned.has(c));
  const simulated = new Set(studioReady);
  const stageNumber = Object.fromEntries(progress.map((p, i) => [p.stage.id, i + 1]));
  const stageN = (id: string) => fill(t.stageN, { n: stageNumber[id] });
  const short = (level: keyof typeof LEVEL_INFO) => levelText(t, level)?.short ?? LEVEL_INFO[level].short;

  return <div className="roadmap">
    <div className="roadmap-summary card" aria-live="polite">
      <div>
        <div className="eyebrow">{t.progressEyebrow}</div>
        <h2 style={{ marginTop: 6 }}>{isClient ? fill(t.progressDone, { done, total }) : fill(t.progressTotal, { total })}</h2>
        <div className="roadmap-meter" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={t.progressLabel}><span style={{ width: `${(done / total) * 100}%` }} /></div>
        <p className="small muted">{t.progressNote}</p>
      </div>
      {nextSlug ? <Link className="btn btn-primary" href={`/components/${nextSlug}`}>{fill(done ? t.continueWith : t.startWith, { name: names[nextSlug] })}</Link> : <span className="badge badge-green">{t.allDone}</span>}
    </div>

    <ol className="roadmap-stages">
      {progress.map(({ stage, learned: stageDone, status, missing }, index) => {
        const st = stageText(t, stage);
        const beyond = isClient && level !== null && !suitsLevel(stage.level, level) && status !== "done";
        return <li key={stage.id} id={`stage-${stage.id}`} className="card roadmap-stage" data-current={stage.id === current.id && isClient ? "true" : undefined} data-status={isClient ? status : undefined} data-beyond={beyond ? "true" : undefined}>
          <div className="roadmap-stage-head">
            <span className="roadmap-number" aria-hidden="true">{index + 1}</span>
            <div>
              <h3>{fill(t.stageTitle, { n: index + 1, title: st.title })}</h3>
              <p className="small muted">{st.goal}</p>
              <p className="small muted roadmap-stage-meta">
                <span className="badge" title={levelText(t, stage.level)?.who ?? LEVEL_INFO[stage.level].who}>{fill(t.from, { level: short(stage.level) })}</span>
                {stage.requires.length ? <span> {fill(t.buildsOn, { list: stage.requires.map(stageN).join(t.and) })}</span> : <span> {t.noPrereq}</span>}
                {beyond && level ? <span> {fill(t.beyond, { level: short(level).toLowerCase() })}</span> : null}
                {isClient && status === "locked" ? <span> {fill(t.lookAhead, { list: missing.map((s) => `${stageN(s.id)} (${stageText(t, s).title})`).join(t.and) })}</span> : null}
              </p>
            </div>
            <span className="roadmap-count">{stageDone}/{stage.core.length}</span>
          </div>
          <ul className="roadmap-parts" aria-label={fill(t.partsOf, { title: st.title })}>
            {stage.core.map((slug) => <li key={slug}>
              <Link href={`/components/${slug}`} className={learned.has(slug) ? "roadmap-part is-learned" : "roadmap-part"}>
                <span aria-hidden="true">{learned.has(slug) ? "✓" : "○"}</span>{names[slug]}
                {simulated.has(slug) ? <small title={t.simTitle}>sim</small> : null}
                <span className="sr-only">{learned.has(slug) ? t.learnedSr : ""}</span>
              </Link>
            </li>)}
          </ul>
          <details className="roadmap-more">
            <summary>{fill(t.alsoExplore, { count: stage.more.length })}</summary>
            <ul className="roadmap-parts">{stage.more.map((slug) => <li key={slug}><Link href={`/components/${slug}`} className={learned.has(slug) ? "roadmap-part is-learned" : "roadmap-part"}><span aria-hidden="true">{learned.has(slug) ? "✓" : "·"}</span>{names[slug]}</Link></li>)}</ul>
          </details>
          <div className="roadmap-stage-grid">
            <div><h4>{t.ableTo}</h4><ul>{st.skills.map((s) => <li key={s}>{s}</li>)}</ul></div>
            <div>
              <h4>{t.proveIt}</h4>
              <p><Link className="text-link" href={`/build/${stage.project.slug}`}>{t.projectTitles[stage.project.slug] ?? stage.project.title} →</Link></p>
              <h4>{t.whyCareer}</h4>
              <p className="small muted">{st.career}</p>
            </div>
          </div>
        </li>;
      })}
    </ol>
  </div>;
}
