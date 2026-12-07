"use client";

// Describe it, AI designs it: the learner types what they want; the server asks the AI for a
// parametric design; the geometry kernel builds it here. If it does not build, the error goes back
// to the AI once to fix. The result replaces the part being edited, and every number stays editable.

import { useState } from "react";
import type { PartDef } from "@/lib/workshop/cad";
import { buildPart } from "@/lib/workshop/kernel-client";
import { MAX_DESCRIPTION } from "@/lib/workshop/ai-design";

const EXAMPLES = [
  "A phone stand for a phone 10 mm thick, leaning back 20°",
  "A pencil holder with three round compartments of different heights",
  "A plant pot 80 mm across with drainage holes and a saucer",
  "A wall hook for a 20 mm wide strap, with two screw holes",
  "A box 60 × 40 × 30 mm with a lid that slides on",
  "A spinning top with a handle",
];

type Reply = { ok: true; part: PartDef; summary: string; notes: string[]; raw?: string } | { ok: false; refused?: boolean; message?: string; error?: string };

export function AiDesigner({ current, onDesign, defaultOpen }: { current: PartDef; onDesign: (p: PartDef) => void; defaultOpen?: boolean }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string; notes?: string[] } | null>(null);

  async function ask(body: Record<string, string>): Promise<Reply> {
    const r = await fetch("/api/workshop/design", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({ ok: false, error: "The AI designer sent an unreadable reply." }));
    return r.ok ? j : { ok: false, message: j.error ?? `The AI designer failed (${r.status}).` };
  }

  async function design() {
    if (current.features.length > 1 && !window.confirm("Replace the part you are editing with a new AI design? (Save it first if you want to keep it.)")) return;
    setMsg(null);
    try {
      setBusy("Designing…");
      let reply = await ask({ description: text });
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!reply.ok) { setMsg({ ok: false, text: reply.message ?? reply.error ?? "No design." }); return; }
        setBusy("Building the design…");
        try {
          const built = await buildPart(reply.part);
          if (!built.watertight) throw new Error("The design is not a closed solid.");
          onDesign({ ...reply.part, id: current.id || reply.part.id, name: reply.part.name || "AI design" });
          setMsg({ ok: true, text: reply.summary || "Design ready.", notes: reply.notes });
          return;
        } catch (e) {
          if (attempt === 1 || !reply.raw) { setMsg({ ok: false, text: `The AI's design did not build: ${(e as Error).message} Try describing it differently.` }); return; }
          setBusy("The design had a problem: asking the AI to fix it…");
          reply = await ask({ description: text, previous: reply.raw, error: (e as Error).message });
        }
      }
    } catch { setMsg({ ok: false, text: "Could not reach the AI designer. Check your internet connection." }); }
    finally { setBusy(""); }
  }

  return <details className="ws-ai" open={defaultOpen} data-testid="ai-designer"><summary>Describe it, AI designs it</summary>
    <p className="pcb-muted">Say what you want and roughly how big. The AI makes an editable design from STEMBuild shapes. Best for practical objects (stands, holders, boxes, hooks, pots, brackets); for detailed figures, import a 3D model file instead.</p>
    <label className="ws-val"><span className="sr-only">Describe the part</span><textarea rows={3} maxLength={MAX_DESCRIPTION} value={text} placeholder="e.g. a stand for my phone, 10 mm thick, leaning back a little" onChange={(e) => setText(e.target.value)} data-testid="ai-description" /></label>
    <div className="ws-ai-examples">{EXAMPLES.map((x) => <button key={x} type="button" className="kit-clear" onClick={() => setText(x)}>{x}</button>)}</div>
    <div className="pcb-row"><button type="button" className="pcb-primary" disabled={!!busy || text.trim().length < 3} onClick={() => void design()} data-testid="ai-design">{busy || "Design it"}</button></div>
    {msg ? <div className={msg.ok ? "pcb-muted" : "pcb-bad"} role={msg.ok ? "status" : "alert"} data-testid="ai-result"><p>{msg.text}</p>{msg.notes?.length ? <ul className="pcb-list">{msg.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
      {msg.ok ? <p className="pcb-muted">AI designs can be wrong: check the sizes and the 3D view before you print. Change any number below.</p> : null}</div> : null}
  </details>;
}
