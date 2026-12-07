"use client";

import { useState } from "react";
import { TRACKS, type Tab } from "@/lib/dev/careers";
import { useProgress } from "./progress";
import { Btn, DocHead, Icon, IdeLayout, Section, Tree, type IconName } from "./ide";

const TRACK_ICON: Record<string, IconName> = { web: "globe", mobile: "mobile", games: "gamepad", data: "chart", security: "shield", devops: "cloud", embedded: "chip" };
const TAB_NAME: Record<Tab, string> = { careers: "Paths", code: "Code", web: "Web", sql: "Data", terminal: "Git", api: "API", debug: "Debug" };

export function CareersPanel({ onOpen, initial }: { onOpen: (tab: Tab, open?: string) => void; initial?: string }) {
  const progress = useProgress();
  const [id, setId] = useState(TRACKS.some((t) => t.id === initial) ? initial! : null);
  const track = TRACKS.find((t) => t.id === id) ?? null;
  const count = (t: (typeof TRACKS)[number]) => t.steps.filter((s) => progress.has(s.key)).length;

  const explorer = <>
    <Section title="Learning paths">
      <Tree label="Learning paths" active={id ?? "home"} onPick={(x) => setId(x === "home" ? null : x)} items={[
        { id: "home", label: "Overview", icon: "home", testId: "paths-home" },
        ...TRACKS.map((t) => ({ id: t.id, label: t.title, icon: TRACK_ICON[t.id], status: count(t) === t.steps.length ? "done" as const : null, testId: `path-${t.id}`, hint: `${count(t)}/${t.steps.length} tasks` })),
      ]} />
    </Section>
    <Section title="Quick start">
      <Tree label="Quick start" active="" onPick={(x) => onOpen(x as Tab)} items={[
        { id: "code", label: "Write and test code", icon: "code" }, { id: "web", label: "Build a web page", icon: "globe" },
        { id: "sql", label: "Query a database", icon: "database" }, { id: "terminal", label: "Use the terminal and Git", icon: "terminal" },
      ]} />
    </Section>
  </>;

  const main = !track ? <>
    <DocHead crumbs={["Learning paths", "Overview"]} />
    <div className="ide-doc ide-welcome" data-testid="careers-panel">
      <h2>Developer Studio</h2>
      <p className="ide-lead">Real software development in your browser: real compilers and interpreters, a real database engine, real HTTP. Choose a path to work through the tasks of a software job, or open any tool from the bar on the left.</p>
      <div className="ide-tracks">{TRACKS.map((t) => { const done = count(t); return <button key={t.id} type="button" className="ide-track" onClick={() => setId(t.id)} data-testid={`track-${t.id}`}>
        <span className="ide-track-head"><Icon name={TRACK_ICON[t.id]} size={18} /><b>{t.title}</b></span>
        <span className="ide-track-job">{t.job}</span>
        <span className="ide-meter" aria-label={`${done} of ${t.steps.length} tasks done`}><i style={{ width: `${(done / t.steps.length) * 100}%` }} /></span>
        <span className="ide-track-foot"><span>{done}/{t.steps.length} tasks</span><span>{t.languages.slice(0, 4).join(" · ")}</span></span>
      </button>; })}</div>
      <p className="ide-muted">Progress is saved on this device and counts only work that was really done: tests passing, a pull request merged, a bug fixed.</p>
    </div>
  </> : (() => {
    const done = count(track);
    return <>
      <DocHead crumbs={["Learning paths", track.title]} meta={[`${done}/${track.steps.length} tasks`]}><Btn onClick={() => setId(null)} testId="paths-back">All paths</Btn></DocHead>
      <div className="ide-doc" data-testid="careers-panel">
        <h2 className="ide-track-title"><Icon name={TRACK_ICON[track.id]} size={22} />{track.title} <span className="ide-muted" data-testid="track-progress">{done}/{track.steps.length}</span></h2>
        <p className="ide-lead">{track.job}</p>
        <dl className="ide-facts"><dt>Job titles</dt><dd>{track.roles.join(" · ")}</dd><dt>Languages</dt><dd>{track.languages.join(" · ")}</dd></dl>
        {track.honest ? <p className="ide-note">{track.honest}</p> : null}
        <ol className="ide-steps">{track.steps.map((s, i) => <li key={s.key} className={progress.has(s.key) ? "done" : ""} data-testid={`step-${s.key}`}>
          <span className="ide-step-n">{progress.has(s.key) ? <Icon name="check" size={14} /> : i + 1}</span>
          <div><b>{s.title}</b><span className="ide-muted">{s.task}</span></div>
          <span className="ide-step-where">{TAB_NAME[s.tab]}</span>
          <Btn onClick={() => onOpen(s.tab, s.open)}>{progress.has(s.key) ? "Open again" : "Start"}</Btn>
        </li>)}</ol>
        {done === track.steps.length ? <p className="ide-ok" data-testid="track-complete">Path complete: you have done the core tasks of a {track.title.toLowerCase()} for real.</p> : null}
        <div className="ide-label">Next steps outside STEMBuild (all free)</div>
        <ul className="ide-list">{track.next.map((n) => <li key={n}>{n}</li>)}</ul>
      </div>
    </>;
  })();

  return <div className="ide-panel"><IdeLayout title="Explorer" explorer={explorer} main={main} /></div>;
}
