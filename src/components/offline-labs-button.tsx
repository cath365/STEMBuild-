"use client";

import { useEffect, useRef, useState } from "react";
import { clearOffline, exportOfflinePack, importOfflinePack, offlineState, offlineSupported, prepareOffline, type Progress } from "@/lib/offline-labs";

/** Lets a learner save the labs and the Arduino compiler on this device, so they work with no internet. */
export function OfflineLabsButton({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<"unknown" | "unsupported" | "idle" | "ready" | "asking" | "working" | "error">("unknown");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    if (!offlineSupported()) { queueMicrotask(() => { if (live) setState("unsupported"); }); return () => { live = false; }; }
    void offlineState().then((s) => { if (live) setState(s.ready ? "ready" : "idle"); }).catch(() => { if (live) setState("idle"); });
    return () => { live = false; abort.current?.abort(); };
  }, []);

  if (state === "unknown" || state === "unsupported") return null;
  const pct = progress ? Math.min(100, Math.round((progress.doneBytes / progress.totalBytes) * 100)) : 0;
  const start = async () => {
    setState("working"); setError(""); setNote("");
    abort.current = new AbortController();
    try {
      await prepareOffline(setProgress, abort.current.signal);
      setState("ready");
    } catch (e) {
      if ((e as Error).name === "AbortError") { setState("idle"); return; }
      setError((e as Error).message || "Could not save everything.");
      setState("error");
    }
  };
  const savePack = async () => {
    setNote("Making the offline pack…");
    try {
      const blob = await exportOfflinePack();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = "stembuild-offline-pack.zip"; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
      setNote(`Saved stembuild-offline-pack.zip (${Math.round(blob.size / 1048576)} MB). Copy it to the other computers with a USB stick, open STEMBuild there and choose “Load offline pack”.`);
    } catch (e) { setNote((e as Error).message); }
  };
  const loadPack = async (file: File) => {
    setState("working"); setError(""); setNote("");
    try {
      await importOfflinePack(file, (done, total) => setProgress({ stage: "compiler", doneBytes: done, totalBytes: total, message: "Checking and loading the compiler from the pack…" }));
      // The compiler came from the pack; the lab pages (≈6 MB) still come from the website itself.
      if (navigator.onLine) { await start(); return; }
      setNote("The compiler is loaded and checked. Connect to the internet once and press “Use offline” to save the lab pages too (about 6 MB).");
      setState("idle");
    } catch (e) { setError((e as Error).message); setState("error"); }
  };

  return <div className={`offline-labs${compact ? " compact" : ""}`} data-testid="offline-labs">
    {state === "ready" ? <span className="offline-ready" title="The labs and the Arduino compiler are saved on this device">✓ Works offline
      <button type="button" className="kit-clear" onClick={() => void savePack()} title="One file with the compiler, to copy to other computers by USB stick">Save offline pack</button>
      <button type="button" className="kit-clear" onClick={() => { if (window.confirm("Remove the offline copy from this device (about 60 MB)? The labs will need internet again.")) void clearOffline().then(() => setState("idle")); }}>Remove</button></span> : null}
    {state === "idle" || state === "error" ? <>
      <button type="button" className="btn" onClick={() => setState("asking")} title="Save the labs and the Arduino compiler on this device">⤓ Use offline</button>
      <button type="button" className="kit-clear" onClick={() => fileInput.current?.click()} title="Load the compiler from a pack copied from another computer">Load offline pack</button>
      <input ref={fileInput} type="file" accept=".zip,application/zip" hidden data-testid="offline-pack-input" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void loadPack(f); }} />
    </> : null}
    {state === "error" ? <span className="offline-error" role="alert">{error}</span> : null}
    {note ? <span className="offline-note" role="status">{note}</span> : null}
    {state === "asking" ? <div className="offline-ask" role="dialog" aria-label="Make the labs available offline">
      <p><strong>Use the labs without internet?</strong> This saves the Arduino compiler and the lab pages on this device: about <strong>60 MB</strong>, downloaded once. Use Wi-Fi if mobile data is expensive. Several computers? Do it on one, then use “Save offline pack” and copy the file to the others.</p>
      <div className="inline"><button type="button" className="btn btn-primary" onClick={() => void start()}>Download (60 MB)</button><button type="button" className="btn" onClick={() => setState("idle")}>Not now</button></div>
    </div> : null}
    {state === "working" ? <span className="offline-progress" role="status">
      <span className="offline-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span>
      {progress?.message ?? "Starting…"} {pct}%
      <button type="button" className="kit-clear" onClick={() => abort.current?.abort()}>Cancel</button>
    </span> : null}
  </div>;
}
