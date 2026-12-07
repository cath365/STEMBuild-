"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { KITS, PRICE_KEY, kitTotal, parsePrices } from "@/lib/equipment/kits";
import { useStoredValue } from "@/lib/use-stored-value";
import { downloadText } from "@/components/tools/training-panel";

export function RealKits() {
  const [raw, setRaw] = useStoredValue(PRICE_KEY);
  const prices = useMemo(() => parsePrices(raw), [raw]);
  const [kitId, setKitId] = useState(KITS[0].id);
  const kit = KITS.find((k) => k.id === kitId)!;
  const total = kitTotal(kit, prices);
  const setPrice = (part: string, value: string) => {
    const next = { ...prices };
    const n = Number(value);
    if (value === "" || !Number.isFinite(n) || n < 0) delete next[`${kit.id}:${part}`]; else next[`${kit.id}:${part}`] = n;
    setRaw(JSON.stringify(next));
  };

  return <div className="stack">
    <section className="card stack">
      <div className="calc-head"><h2>Choose a field</h2></div>
      <div className="project-area-chips" role="group" aria-label="Field">{KITS.map((k) => <button key={k.id} type="button" className={k.id === kitId ? "chip active" : "chip"} aria-pressed={k.id === kitId} onClick={() => setKitId(k.id)}>{k.field}</button>)}</div>
      <p>{kit.summary}</p>
    </section>

    <section className="card stack" aria-labelledby="kit-title">
      <div className="calc-head"><h2 id="kit-title">{kit.field} kit</h2><span className="badge">{total.priced ? `K${total.total.toLocaleString("en-ZM")}` : "Enter local prices"}{total.missing && total.priced ? ` (+${total.missing} unpriced)` : ""}</span></div>
      <p className="small muted">Prices are not built in: enter what your local supplier charges (ZMW, per item). They are saved in this browser only, so each school keeps its own.</p>
      <div className="table-wrap">
        <table className="logic-table" style={{ minWidth: 560 }}>
          <thead><tr><th>Part</th><th>Qty</th><th>Notes</th><th>Price each (ZMW)</th><th>Line total</th></tr></thead>
          <tbody>{kit.items.map((item) => {
            const p = prices[`${kit.id}:${item.part}`];
            return <tr key={item.part}><td>{item.part}</td><td>{item.qty}</td><td className="small">{item.note}</td>
              <td><input className="input" type="number" min={0} step={1} aria-label={`Price for ${item.part}`} value={p ?? ""} placeholder="quote" onChange={(e) => setPrice(item.part, e.target.value)} style={{ width: 110 }} /></td>
              <td>{p !== undefined ? `K${(p * item.qty).toLocaleString("en-ZM")}` : "—"}</td></tr>;
          })}</tbody>
        </table>
      </div>
      <div className="inline"><button type="button" className="btn" onClick={() => downloadText(`${kit.id}-kit.csv`, ["Part,Quantity,Notes,Price each (ZMW),Line total (ZMW)", ...kit.items.map((i) => { const p = prices[`${kit.id}:${i.part}`]; return `"${i.part}",${i.qty},"${i.note}",${p ?? ""},${p !== undefined ? p * i.qty : ""}`; })].join("\r\n"), "text/csv")}>⬇ Download as a shopping list (CSV)</button></div>
      <p className="eq-note small"><strong>Safety:</strong> {kit.safety}</p>
    </section>

    {kit.tasks.map((t) => <section key={t.title} className="card stack">
      <div className="calc-head"><h3>Do it for real: {t.title}</h3><Link className="btn" href={t.lab}>Practise first in the virtual lab →</Link></div>
      <ol className="small">{t.steps.map((s) => <li key={s}>{s}</li>)}</ol>
      <p className="small"><strong>Evidence to record</strong> (attach it to your practical submission so your teacher can assess it):</p>
      <ul className="small">{t.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
    </section>)}
  </div>;
}
