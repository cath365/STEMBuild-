"use client";

// Keeps a robot build in the learner's account as well as in this browser: when a signed-in learner
// opens the robot, the account copy (if any) is restored; each change is saved a moment later.
// Signed-out learners keep working from this browser only.

import { useEffect, useRef, useState } from "react";
import { loadRobotBuild, saveRobotBuild } from "@/lib/robot-build-actions";

/** JSON with object keys sorted: the database (JSONB) does not keep key order. */
function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]])) : x));
}

/**
 * `normalize` turns a build from the account into the form this page keeps it in, so a restored build
 * is recognised as already saved (only real changes are written back).
 */
export function useAccountSync<T>(robotId: string, doc: T, restore: (doc: T) => void, normalize: (doc: unknown) => T) {
  const [status, setStatus] = useState("");
  const revision = useRef(0);
  const loaded = useRef(false);
  const lastSaved = useRef("");
  const restoreRef = useRef(restore), normalizeRef = useRef(normalize);
  useEffect(() => { restoreRef.current = restore; normalizeRef.current = normalize; });

  useEffect(() => {
    let cancelled = false;
    loaded.current = false;
    // Retried twice: a request can be cut off while the page is still settling (or on a poor connection).
    const load = (tries: number): Promise<Awaited<ReturnType<typeof loadRobotBuild>>> => loadRobotBuild(robotId).catch((e) => (tries > 0 && !cancelled ? new Promise((ok) => window.setTimeout(ok, 800)).then(() => load(tries - 1)) : Promise.reject(e)));
    load(2).then((r) => {
      if (cancelled) return;
      if (!r.signedIn) { setStatus("Saved in this browser. Sign in to keep it in your account."); return; }
      revision.current = r.revision;
      if (r.doc) { const d = normalizeRef.current(r.doc); lastSaved.current = canonical(d); restoreRef.current(d); setStatus("Restored from your account."); }
      else setStatus("Saving to your account.");
      loaded.current = true;
    }).catch(() => { if (!cancelled) setStatus("Saved in this browser (your account could not be reached)."); });
    return () => { cancelled = true; };
  }, [robotId]);

  const key = canonical(doc);
  useEffect(() => {
    if (!loaded.current || key === lastSaved.current) return;
    const timer = window.setTimeout(() => {
      saveRobotBuild(robotId, JSON.parse(key), revision.current).then((r) => {
        if (r.ok) { revision.current = r.revision; lastSaved.current = key; setStatus("Saved to your account."); }
        else if (r.reason === "conflict") {
          // Another device saved a newer build: take that one.
          void loadRobotBuild(robotId).then((n) => { if (n.signedIn && n.doc) { const d = normalizeRef.current(n.doc); revision.current = n.revision; lastSaved.current = canonical(d); restoreRef.current(d); setStatus("A newer build from another device was loaded."); } });
        } else setStatus(r.message);
      }).catch(() => setStatus("Saved in this browser (your account could not be reached)."));
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [key, robotId]);

  return status;
}
