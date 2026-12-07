"use client";

// Teacher tools for pupil accounts without email: paste the class list to make accounts, then print
// one login card per pupil (cut them out and hand them round). Passwords are shown only once.

import { useActionState } from "react";
import type { PupilCard, PupilState } from "@/lib/account-actions";

type Action = (state: PupilState, formData: FormData) => Promise<PupilState>;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Opens a print-ready page of login cards (8 to an A4 sheet). */
export function printLoginCards(cards: PupilCard[], className: string) {
  const w = window.open("", "_blank", "width=900,height=700");
  if (!w) { alert("Allow pop-ups for STEMBuild to print the login cards."); return; }
  const site = `${location.origin}/login`;
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Login cards: ${esc(className)}</title><style>
    body{font-family:system-ui,Arial,sans-serif;margin:12mm}h1{font-size:14pt;margin:0 0 6mm}
    .grid{display:grid;grid-template-columns:1fr 1fr;gap:6mm}.card{border:1.5px dashed #666;border-radius:4mm;padding:5mm;break-inside:avoid}
    .card b{font-size:13pt}.row{margin-top:2mm;font-size:12pt}.v{font-family:ui-monospace,Consolas,monospace;font-size:14pt;font-weight:700}
    .small{color:#555;font-size:9pt;margin-top:3mm}@media print{button{display:none}}
  </style></head><body><button onclick="print()">Print</button><h1>STEMBuild login cards · ${esc(className)}</h1><div class="grid">${cards.map((c) => `<div class="card"><b>${esc(c.name)}</b>
    <div class="row">Username: <span class="v">${esc(c.username)}</span></div><div class="row">Password: <span class="v">${esc(c.password)}</span></div>
    <div class="small">Sign in at ${esc(site)}. Keep this card private. Lost it? Ask your teacher for a new password.</div></div>`).join("")}</div></body></html>`);
  w.document.close();
}

function Cards({ state, className }: { state: PupilState; className: string }) {
  if (!state.cards?.length) return null;
  return <div className="notice" role="status" data-testid="pupil-cards" style={{ marginTop: 12 }}>
    <p><strong>{state.message}</strong></p>
    <div className="table-wrap"><table><thead><tr><th>Pupil</th><th>Username</th><th>Password</th></tr></thead>
      <tbody>{state.cards.map((c) => <tr key={c.username}><td>{c.name}</td><td><code>{c.username}</code></td><td><code>{c.password}</code></td></tr>)}</tbody></table></div>
    <button type="button" className="btn btn-primary" style={{ marginTop: 10 }} onClick={() => printLoginCards(state.cards!, className)} data-testid="print-cards">Print login cards</button>
  </div>;
}

export function AddPupilsForm({ action, className }: { action: Action; className: string }) {
  const [state, submit, pending] = useActionState(action, {});
  return <div>
    <form action={submit} className="form">
      <div className="field"><label htmlFor="pupil-names">Pupils&apos; names (one per line)</label>
        <textarea id="pupil-names" name="names" className="input" rows={6} placeholder={"Amina Phiri\nChanda Mulenga\nJoseph Banda"} required data-testid="pupil-names" /></div>
      <button className="btn btn-primary" disabled={pending} data-testid="add-pupils">{pending ? "Making accounts…" : "Add pupils"}</button>
    </form>
    {state.error ? <div className="error small" role="alert">{state.error}</div> : null}
    <Cards state={state} className={className} />
  </div>;
}

export function PupilPasswordButton({ action, className }: { action: Action; className: string }) {
  const [state, submit, pending] = useActionState(action, {});
  return <div>
    <form action={submit}><button className="btn" disabled={pending}>{pending ? "Making…" : "New password"}</button></form>
    {state.error ? <div className="error small" role="alert">{state.error}</div> : null}
    {state.cards?.[0] ? <div className="small" role="status"><code>{state.cards[0].password}</code> <button type="button" className="btn" onClick={() => printLoginCards(state.cards!, className)}>Print card</button></div> : null}
  </div>;
}
