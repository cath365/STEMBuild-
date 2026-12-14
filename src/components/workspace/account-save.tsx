"use client";

// Save engineering projects (Workshop, PCB Studio, …) to the signed-in account, open them on any
// device, keep and restore versions, and autosave linked projects. The browser copy stays the working
// copy: if the server cannot be reached, nothing is lost. The lab passes its kind, the open document's
// id, name and text, and a summary used to compare versions; it gets documents back through onOpen.

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { deleteAccountProject, listAccountProjects, listAccountVersions, loadAccountProject, restoreAccountVersion, saveAccountProject, type AccountProjectSummary, type AccountVersion } from "@/lib/engineering-project-actions";
import { AUTOSAVE_DELAY_MS, compareSummaries, linksKey, parseAccountLinks, retryDelayMs, type AccountLink, type AccountLinks, type VersionSummary } from "@/lib/workshop/account-save";

type Note = (kind: "info" | "warn" | "error", text: string) => void;
/** A document from the account (already checked by the server), with the link to record for it. */
type OnOpen = (doc: object, link: AccountLink) => void;
type Status =
  | { kind: "off" }
  | { kind: "saving" }
  | { kind: "saved"; at: string }
  | { kind: "conflict" | "signed-out"; message: string }
  /** retry: the server could not be reached (tried again later); otherwise it refused the save. */
  | { kind: "error"; message: string; retry: boolean };

const OFFLINE = "Could not reach the server. Check your connection and try again.";

function readLinks(kind: string): AccountLinks {
  try { return parseAccountLinks(localStorage.getItem(linksKey(kind))); } catch { return {}; }
}
function writeLink(kind: string, docId: string, link: AccountLink | null) {
  try {
    const links = readLinks(kind);
    if (link) links[docId] = link; else delete links[docId];
    localStorage.setItem(linksKey(kind), JSON.stringify(links));
  } catch { /* storage full or blocked: the link is kept for this page only */ }
}

/**
 * Open an account project by its id (from a link such as /workshop?open=<id>): load it, record the
 * link so later changes autosave to the same account copy, and return it.
 */
export async function openFromAccount(kind: string, id: string): Promise<{ ok: true; doc: object } | { ok: false; message: string }> {
  try {
    const r = await loadAccountProject(kind, id);
    if (!r.ok) return { ok: false, message: r.reason === "signed-out" ? "Sign in to open projects from your account." : "That project is not in your account." };
    writeLink(kind, r.docId, { id: r.id, revision: r.revision });
    return { ok: true, doc: r.doc };
  } catch {
    return { ok: false, message: OFFLINE };
  }
}

const time = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const contents = (s: VersionSummary) => s.counts.slice(0, 2).map(([label, n]) => `${n} ${label}`).join(", ");

/** The list of projects of one kind in the account, with Open and Delete. Loads when first shown. */
function AccountList({ kind, label, onOpen, note, current }: { kind: string; label: string; onOpen: OnOpen; note: Note; current?: string }) {
  const [state, setState] = useState<{ loading: true } | { loading: false; signedIn: boolean; projects: AccountProjectSummary[]; error?: string }>({ loading: true });
  const [reloads, setReloads] = useState(0);
  useEffect(() => {
    let live = true;
    listAccountProjects(kind).then((r) => { if (live) setState({ loading: false, ...r }); }, () => { if (live) setState({ loading: false, signedIn: true, projects: [], error: OFFLINE }); });
    return () => { live = false; };
  }, [kind, reloads]);
  const load = () => { setState({ loading: true }); setReloads((n) => n + 1); };
  if (state.loading) return <p className="muted small">Loading your projects…</p>;
  if (state.error) return <p className="muted small" role="alert">{state.error}</p>;
  if (!state.signedIn) return <p className="muted small"><Link href="/login">Sign in</Link> to save {label} projects to your account and open them on any device.</p>;
  if (!state.projects.length) return <p className="muted small">No {label} projects in your account yet. Use “Save to my account”.</p>;
  return <ul className="ws-account-list" data-testid="account-projects">
    {state.projects.map((p) => <li key={p.id}>
      <span><strong>{p.name}</strong><span className="muted small"> · {contents(p.summary)} · saved {time(p.updatedAt)}{p.docId === current ? " · open now" : ""}</span></span>
      <span className="inline">
        <button type="button" className="btn btn-small" onClick={() => {
          loadAccountProject(kind, p.id).then((r) => {
            if (r.ok) { const l = { id: r.id, revision: r.revision }; writeLink(kind, r.docId, l); onOpen(r.doc, l); note("info", `Opened ${p.name} from your account.`); }
            else note("error", r.reason === "signed-out" ? "Sign in again to open projects from your account." : "That project is no longer in your account.");
          }, () => note("error", OFFLINE));
        }}>Open</button>
        <button type="button" className="btn btn-small" aria-label={`Delete ${p.name} from your account`} onClick={() => {
          if (!window.confirm(`Delete “${p.name}” and its saved versions from your account? A copy open in this browser is kept.`)) return;
          deleteAccountProject(kind, p.id).then((r) => { if (r.ok) { writeLink(kind, p.docId, null); note("info", `Deleted ${p.name} from your account.`); load(); } else note("error", "Could not delete that project."); }, () => note("error", OFFLINE));
        }}>Delete</button>
      </span>
    </li>)}
  </ul>;
}

/** The saved versions of the open project, each with what differs from now and a Restore button. */
function VersionList({ kind, link, summary, unsaved, note, onRestored }: { kind: string; link: AccountLink; summary: VersionSummary; unsaved: boolean; note: Note; onRestored: OnOpen }) {
  const [state, setState] = useState<{ loading: true } | { loading: false; versions: AccountVersion[]; error?: string }>({ loading: true });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    listAccountVersions(kind, link.id).then(
      (r) => setState(r.ok ? { loading: false, versions: r.versions } : { loading: false, versions: [], error: r.reason === "signed-out" ? "Sign in to see versions." : "This project is no longer in your account." }),
      () => setState({ loading: false, versions: [], error: OFFLINE }));
  }, [kind, link.id, link.revision]);
  if (state.loading) return <p className="muted small">Loading versions…</p>;
  if (state.error) return <p className="muted small" role="alert">{state.error}</p>;
  if (!state.versions.length) return <p className="muted small">No versions yet. “Save to my account now” keeps one.</p>;
  return <>
    {unsaved ? <p className="muted small" role="note">Save to your account first: the version restored replaces the project, and only what is saved in your account is kept as a version.</p> : null}
    <ul className="ws-account-list" data-testid="version-list">
      {state.versions.map((v) => <li key={v.id}>
        <span><strong>{time(v.createdAt)}</strong><span className="muted small"> · {v.note} · {compareSummaries(v.summary, summary).join(", ")}</span></span>
        <button type="button" className="btn btn-small" disabled={busy || unsaved} onClick={() => {
          if (!window.confirm(`Restore the version from ${time(v.createdAt)}? The project as it is now is kept as a version first, so you can come back to it.`)) return;
          setBusy(true);
          restoreAccountVersion(kind, link.id, v.id, link.revision).then((r) => {
            if (r.ok) { onRestored(r.doc, { id: r.id, revision: r.revision }); note("info", `Restored the version from ${time(v.createdAt)}.`); }
            else note(r.reason === "conflict" ? "warn" : "error", r.message);
          }, () => note("error", OFFLINE)).finally(() => setBusy(false));
        }}>Restore</button>
      </li>)}
    </ul>
  </>;
}

/** Start screen: open a project of this kind saved in the account. */
export function AccountOpen({ kind, label, onOpen, note }: { kind: string; label: string; onOpen: OnOpen; note: Note }) {
  const [open, setOpen] = useState(false);
  return <div className="ws-account-open">
    <button type="button" className="btn" onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid="open-from-account">Open from my account</button>
    {open ? <AccountList kind={kind} label={label} onOpen={onOpen} note={note} /> : null}
  </div>;
}

/** Whether the browser says it is online; re-renders when that changes. */
function useOnline(): boolean {
  return useSyncExternalStore(
    (on) => { window.addEventListener("online", on); window.addEventListener("offline", on); return () => { window.removeEventListener("online", on); window.removeEventListener("offline", on); }; },
    () => navigator.onLine,
    () => true,
  );
}

type SaveProps = { kind: string; label: string; docId: string; name: string; raw: string; summary: VersionSummary; onOpen: OnOpen; note: Note };

/**
 * Toolbar control for the open document: save to the account, autosave once linked, versions, open
 * another account project. `raw` is the document's JSON as kept in this browser. A new instance per
 * document, so its link and saved state always belong to the document on screen.
 */
export function AccountSave(props: SaveProps) {
  return <AccountSaveFor key={`${props.kind}:${props.docId}`} {...props} />;
}

function AccountSaveFor({ kind, label, docId, name, raw, summary, onOpen, note }: SaveProps) {
  const [initial] = useState(() => readLinks(kind)[docId] ?? null);
  const [link, setLink] = useState<AccountLink | null>(() => (initial ? { id: initial.id, revision: initial.revision } : null));
  /** The document text last saved to (or opened from) the account. Null: changes from before this page
   *  opened are still waiting to be sent (made offline, or a save failed), so autosave sends them. */
  const [savedText, setSavedText] = useState<string | null>(() => (initial?.pending ? null : raw));
  const [status, setStatus] = useState<Status>({ kind: "off" });
  const [listOpen, setListOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const online = useOnline();
  const busy = useRef(false);
  const failures = useRef(0);
  /** Text a server-side refusal (too large, invalid, limit) was about: not retried until it changes. */
  const refused = useRef<string | null>(null);
  const wasOnline = useRef(online);
  const latest = useRef(raw);
  useEffect(() => { latest.current = raw; });

  const dirty = raw !== savedText;
  // Changes not yet in the account are marked in storage, so a reload or closed tab still sends them.
  useEffect(() => {
    if (link && dirty) writeLink(kind, docId, { ...link, pending: true });
  }, [kind, docId, link, dirty]);

  /** A document came from the account (opened, reopened or restored): it is the saved state now. */
  const adopt: OnOpen = (doc, l) => { setSavedText(JSON.stringify(doc)); setLink(l); setStatus({ kind: "off" }); onOpen(doc, l); };

  const save = async (base: number | undefined, manual = false) => {
    if (busy.current) return;
    busy.current = true;
    const text = raw;
    setStatus({ kind: "saving" });
    try {
      const r = await saveAccountProject(kind, text, base, manual ? "Saved by hand" : undefined);
      if (r.ok) {
        failures.current = 0; refused.current = null;
        const l = { id: r.id, revision: r.revision };
        // Still pending if the document changed while this save was on its way.
        writeLink(kind, docId, latest.current === text ? l : { ...l, pending: true });
        setLink(l); setSavedText(text);
        setStatus({ kind: "saved", at: r.savedAt });
        if (base === undefined) note("info", `${name} is saved to your account. Changes now save automatically.`);
      } else {
        if (r.reason !== "conflict" && r.reason !== "signed-out") refused.current = text;
        setStatus({ kind: r.reason === "conflict" ? "conflict" : r.reason === "signed-out" ? "signed-out" : "error", message: r.message, retry: false });
        note(r.reason === "conflict" ? "warn" : "error", r.message);
      }
    } catch {
      failures.current += 1;
      setStatus({ kind: "error", retry: true, message: navigator.onLine
        ? `Could not reach the server. Your work is kept in this browser; trying again in ${Math.round(retryDelayMs(failures.current) / 1000)} s.`
        : "You are offline. Your work is kept in this browser and saves to your account when you reconnect." });
    } finally {
      busy.current = false;
    }
  };

  // Autosave: a linked document saves a few seconds after the last change. Offline, nothing is tried;
  // back online, waiting changes go at once. A failed save retries with growing waits. A conflict or a
  // signed-out session stops autosaving until the learner decides what to do.
  useEffect(() => {
    const resumed = online && !wasOnline.current;
    wasOnline.current = online;
    if (!link || !online || !dirty || status.kind === "saving" || status.kind === "conflict" || status.kind === "signed-out") return;
    if (status.kind === "error" && !status.retry && refused.current === raw) return;
    const delay = resumed || savedText === null ? 300 : status.kind === "error" && status.retry ? retryDelayMs(failures.current) : AUTOSAVE_DELAY_MS;
    const t = window.setTimeout(() => { void save(link.revision); }, delay);
    return () => window.clearTimeout(t);
    // Only these restart the wait (not every re-render: the labs re-render many times a second while a
    // simulation runs). `save` reads the latest props when it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [raw, link, status, online, dirty, savedText]);

  const statusLabel = status.kind === "saving" ? "Saving…"
    : link && dirty && !online ? "Offline: changes kept"
    : status.kind === "saved" && !dirty ? `Saved ${new Date(status.at).toLocaleTimeString(undefined, { timeStyle: "short" })}`
    : status.kind === "conflict" ? "Not saved: conflict"
    : status.kind === "signed-out" ? "Not saved: signed out"
    : status.kind === "error" ? (status.retry ? "Not saved yet: retrying" : "Not saved")
    : link ? (dirty ? "Unsaved changes" : "Saved to account") : "Only in this browser";

  return <details className="pcb-menu" onToggle={(e) => { if (!(e.currentTarget as HTMLDetailsElement).open) { setListOpen(false); setVersionsOpen(false); } }}>
    <summary className="ws-icon-btn" data-testid="account-status" title="Save this project to your account and open it on any device">☁ {statusLabel}</summary>
    <div className="pcb-menu-body ws-account-menu" role="menu">
      {link && dirty && !online ? <p className="muted small" role="status">You are offline. Changes are kept in this browser, even if you close it, and save to your account when you reconnect.</p> : null}
      {status.kind === "conflict" || status.kind === "error" || status.kind === "signed-out" ? <p className="muted small" role="alert">{status.message}</p> : null}
      {status.kind === "signed-out" ? <p className="small"><Link href="/login">Sign in</Link>, then save again.</p> : null}
      <button type="button" role="menuitem" data-testid="save-to-account" disabled={status.kind === "saving" || !online} onClick={() => { void save(link?.revision, true); }}>
        {link ? "Save to my account now" : "Save to my account"}
      </button>
      {status.kind === "conflict" && link ? <button type="button" role="menuitem" onClick={() => {
        if (!window.confirm("Open the copy saved in your account? Changes here that were not saved will be replaced. Save a copy as a file first to keep them.")) return;
        loadAccountProject(kind, link.id).then((r) => {
          if (r.ok) { const l = { id: r.id, revision: r.revision }; writeLink(kind, r.docId, l); adopt(r.doc, l); }
          else note("error", "That project is no longer in your account.");
        }, () => note("error", OFFLINE));
      }}>Open the account copy</button> : null}
      {link ? <button type="button" role="menuitem" onClick={() => setVersionsOpen((o) => !o)} aria-expanded={versionsOpen} data-testid="version-history">Version history…</button> : null}
      {link && versionsOpen ? <VersionList kind={kind} link={link} summary={summary} unsaved={dirty} note={note} onRestored={(doc, l) => {
        writeLink(kind, docId, l); setVersionsOpen(false); adopt(doc, l);
      }} /> : null}
      <button type="button" role="menuitem" onClick={() => setListOpen((o) => !o)} aria-expanded={listOpen}>Open from my account…</button>
      {listOpen ? <AccountList kind={kind} label={label} current={docId} note={note} onOpen={(doc, l) => {
        if (!link && !window.confirm("Replace the project open now? It is not saved to your account: save it as a file first if you want to keep it.")) return;
        adopt(doc, l);
      }} /> : null}
      <p className="muted small">{link ? "Changes save to your account automatically, a few seconds after you stop." : "Right now this project is kept only in this browser."}</p>
    </div>
  </details>;
}
