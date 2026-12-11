"use client";

// Save Workshop projects to the signed-in account, open them on any device, and autosave linked
// projects. The browser copy stays the working copy: if the server cannot be reached, nothing is lost.

import { useEffect, useRef, useState } from "react";
import { deleteWorkshopProject, listWorkshopProjects, loadWorkshopProject, saveWorkshopProject, type AccountProjectSummary } from "@/lib/engineering-project-actions";
import { AUTOSAVE_DELAY_MS, LINKS_KEY, parseAccountLinks, type AccountLink, type AccountLinks } from "@/lib/workshop/account-save";
import type { WorkshopProject } from "@/lib/workshop/project";

type Note = (kind: "info" | "warn" | "error", text: string) => void;
type Status =
  | { kind: "off" }
  | { kind: "saving" }
  | { kind: "saved"; at: string }
  | { kind: "error" | "conflict" | "signed-out"; message: string };

function readLinks(): AccountLinks {
  try { return parseAccountLinks(localStorage.getItem(LINKS_KEY)); } catch { return {}; }
}
function writeLink(docId: string, link: AccountLink | null) {
  try {
    const links = readLinks();
    if (link) links[docId] = link; else delete links[docId];
    localStorage.setItem(LINKS_KEY, JSON.stringify(links));
  } catch { /* storage full or blocked: the link is kept for this page only */ }
}
const time = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** The list of projects in the account, with Open (and Delete). Loads when first shown. */
function AccountList({ onOpen, note, current }: { onOpen: (p: WorkshopProject, link: AccountLink) => void; note: Note; current?: string }) {
  const [state, setState] = useState<{ loading: true } | { loading: false; signedIn: boolean; projects: AccountProjectSummary[]; error?: string }>({ loading: true });
  const load = () => {
    setState({ loading: true });
    listWorkshopProjects().then((r) => setState({ loading: false, ...r }), () => setState({ loading: false, signedIn: true, projects: [], error: "Could not reach the server. Check your connection and try again." }));
  };
  useEffect(load, []);
  if (state.loading) return <p className="muted small">Loading your projects…</p>;
  if (state.error) return <p className="muted small" role="alert">{state.error}</p>;
  if (!state.signedIn) return <p className="muted small"><a href="/login">Sign in</a> to save Workshop projects to your account and open them on any device.</p>;
  if (!state.projects.length) return <p className="muted small">No Workshop projects in your account yet. Use “Save to my account”.</p>;
  return <ul className="ws-account-list" data-testid="account-projects">
    {state.projects.map((p) => <li key={p.id}>
      <span><strong>{p.name}</strong><span className="muted small"> · {p.parts} parts, {p.bodies} in the assembly · saved {time(p.updatedAt)}{p.docId === current ? " · open now" : ""}</span></span>
      <span className="inline">
        <button type="button" className="btn btn-small" onClick={() => {
          loadWorkshopProject(p.id).then((r) => {
            if (r.ok) { writeLink(r.project.id, { id: r.id, revision: r.revision }); onOpen(r.project, { id: r.id, revision: r.revision }); note("info", `Opened ${r.project.name} from your account.`); }
            else note("error", r.reason === "signed-out" ? "Sign in again to open projects from your account." : "That project is no longer in your account.");
          }, () => note("error", "Could not reach the server. Check your connection and try again."));
        }}>Open</button>
        <button type="button" className="btn btn-small" aria-label={`Delete ${p.name} from your account`} onClick={() => {
          if (!window.confirm(`Delete “${p.name}” from your account? A copy open in this browser is kept.`)) return;
          deleteWorkshopProject(p.id).then((r) => { if (r.ok) { writeLink(p.docId, null); note("info", `Deleted ${p.name} from your account.`); load(); } else note("error", "Could not delete that project."); }, () => note("error", "Could not reach the server."));
        }}>Delete</button>
      </span>
    </li>)}
  </ul>;
}

/** Start screen: open a project saved in the account. */
export function AccountOpen({ onOpen, note }: { onOpen: (p: WorkshopProject, link: AccountLink) => void; note: Note }) {
  const [open, setOpen] = useState(false);
  return <div className="ws-account-open">
    <button type="button" className="btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid="open-from-account">Open from my account</button>
    {open ? <AccountList onOpen={onOpen} note={note} /> : null}
  </div>;
}

/**
 * Toolbar control for the open project: save to the account, autosave once linked, open another
 * account project. `raw` is the project file as stored in this browser.
 */
export function AccountSave({ project, raw, onOpen, note }: { project: WorkshopProject; raw: string; onOpen: (p: WorkshopProject, link: AccountLink) => void; note: Note }) {
  const [link, setLink] = useState<AccountLink | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "off" });
  const [listOpen, setListOpen] = useState(false);
  const busy = useRef(false);
  /** The project text last saved to (or opened from) the account: no autosave until it changes. */
  const lastSaved = useRef<string | null>(null);
  const rawNow = useRef(raw);
  rawNow.current = raw;

  // A different project was opened or created: pick up its link, if it has one.
  useEffect(() => {
    setLink(readLinks()[project.id] ?? null);
    setStatus({ kind: "off" });
    lastSaved.current = rawNow.current;
  }, [project.id]);

  const save = async (base: number | undefined) => {
    if (busy.current) return;
    busy.current = true;
    const docId = project.id, text = raw;
    setStatus({ kind: "saving" });
    try {
      const r = await saveWorkshopProject(text, base);
      if (r.ok) {
        const l = { id: r.id, revision: r.revision };
        writeLink(docId, l); setLink(l); lastSaved.current = text;
        setStatus({ kind: "saved", at: r.savedAt });
        if (base === undefined) note("info", `${project.name} is saved to your account. Changes now save automatically.`);
      } else {
        setStatus({ kind: r.reason === "conflict" ? "conflict" : r.reason === "signed-out" ? "signed-out" : "error", message: r.message });
        note(r.reason === "conflict" ? "warn" : "error", r.message);
      }
    } catch {
      setStatus({ kind: "error", message: "Could not reach the server. Your work is still saved in this browser; it will try again after your next change." });
    } finally {
      busy.current = false;
    }
  };

  // Autosave: a linked project saves a few seconds after the last change. A conflict or a signed-out
  // session stops autosaving until the learner decides what to do.
  useEffect(() => {
    if (!link || raw === lastSaved.current || status.kind === "saving" || status.kind === "conflict" || status.kind === "signed-out") return;
    const t = window.setTimeout(() => { void save(link.revision); }, AUTOSAVE_DELAY_MS);
    return () => window.clearTimeout(t);
    // Only a change to the project, its link or the save status restarts the wait (not every re-render:
    // the Workshop re-renders many times a second while a simulation runs).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, link, status.kind]);

  const label = status.kind === "saving" ? "Saving…"
    : status.kind === "saved" ? `Saved ${new Date(status.at).toLocaleTimeString(undefined, { timeStyle: "short" })}`
    : status.kind === "conflict" ? "Not saved: conflict"
    : status.kind === "signed-out" ? "Not saved: signed out"
    : status.kind === "error" ? "Not saved"
    : link ? (raw === lastSaved.current ? "Saved to account" : "Unsaved changes") : "Only in this browser";

  return <details className="pcb-menu" onToggle={(e) => { if (!(e.currentTarget as HTMLDetailsElement).open) setListOpen(false); }}>
    <summary className="ws-icon-btn" data-testid="account-status" title="Save this project to your account and open it on any device">☁ {label}</summary>
    <div className="pcb-menu-body ws-account-menu" role="menu">
      {status.kind === "conflict" || status.kind === "error" || status.kind === "signed-out" ? <p className="muted small" role="alert">{status.message}</p> : null}
      {status.kind === "signed-out" ? <p className="small"><a href="/login">Sign in</a>, then save again.</p> : null}
      <button type="button" role="menuitem" data-testid="save-to-account" disabled={status.kind === "saving"} onClick={() => { void save(link?.revision); }}>
        {link ? "Save to my account now" : "Save to my account"}
      </button>
      {status.kind === "conflict" && link ? <button type="button" role="menuitem" onClick={() => {
        if (!window.confirm("Open the copy saved in your account? Changes here that were not saved will be replaced. Use File → Save a copy first to keep them.")) return;
        loadWorkshopProject(link.id).then((r) => { if (r.ok) { const l = { id: r.id, revision: r.revision }; writeLink(r.project.id, l); setLink(l); lastSaved.current = JSON.stringify(r.project); setStatus({ kind: "off" }); onOpen(r.project, l); } else note("error", "That project is no longer in your account."); }, () => note("error", "Could not reach the server."));
      }}>Open the account copy</button> : null}
      <button type="button" role="menuitem" onClick={() => setListOpen((o) => !o)} aria-expanded={listOpen}>Open from my account…</button>
      {listOpen ? <AccountList current={project.id} note={note} onOpen={(p, l) => {
        if (p.id !== project.id && !link && !window.confirm("Replace the project open now? It is not saved to your account: use File → Save project file first if you want to keep it.")) return;
        lastSaved.current = JSON.stringify(p); setLink(l); setStatus({ kind: "off" }); onOpen(p, l);
      }} /> : null}
      <p className="muted small">{link ? "Changes save to your account automatically, a few seconds after you stop." : "Right now this project is kept only in this browser."}</p>
    </div>
  </details>;
}
