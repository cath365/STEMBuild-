"use client";

import { useState, useSyncExternalStore } from "react";
import { compileUnoFirmware } from "@/lib/avr-browser-engine";
import { uploadToUno, webSerialAvailable, type UploadProgress } from "@/lib/arduino-upload";

const noop = () => () => undefined;

/** Compile the sketch and flash it to a real Arduino Uno over USB (Chrome / Edge on a computer). */
export function UploadToUno({ code }: { code: string }) {
  const supported = useSyncExternalStore(noop, webSerialAvailable, () => false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "info" | "ok" | "error"; text: string } | null>(null);
  const [pct, setPct] = useState(0);
  if (!supported) return <p className="small muted upload-uno-note">To upload to a real Arduino Uno, open Maker Studio in Chrome or Edge on a computer.</p>;

  const upload = async () => {
    setBusy(true); setPct(0);
    try {
      setMsg({ kind: "info", text: "Compiling your sketch…" });
      const { hex } = await compileUnoFirmware(code);
      setMsg({ kind: "info", text: "Pick your Arduino Uno in the list (plug it in with a USB data cable first)…" });
      await uploadToUno(hex, (p: UploadProgress) => {
        setPct(p.stage === "write" ? Math.round((p.done / p.total) * 50) : p.stage === "verify" ? 50 + Math.round((p.done / p.total) * 50) : p.stage === "done" ? 100 : 0);
        setMsg({ kind: p.stage === "done" ? "ok" : "info", text: p.message });
      });
    } catch (e) {
      setMsg({ kind: "error", text: (e as Error).message || String(e) });
    } finally { setBusy(false); }
  };

  return <div className="upload-uno" data-testid="upload-uno">
    <button type="button" className="btn" disabled={busy || !code.trim()} onClick={() => void upload()} title="Compile and upload to an Arduino Uno connected by USB">⇪ Upload to my Arduino Uno</button>
    {busy && pct > 0 ? <span className="offline-bar" aria-hidden="true"><span style={{ width: `${pct}%` }} /></span> : null}
    {msg ? <p className={`small upload-uno-msg ${msg.kind}`} role={msg.kind === "error" ? "alert" : "status"}>{msg.text}</p> : null}
    <p className="small muted">This replaces the program on the board. Close the Arduino IDE&apos;s Serial Monitor first. Wire the real circuit exactly as on the bench, with USB unplugged.</p>
  </div>;
}
