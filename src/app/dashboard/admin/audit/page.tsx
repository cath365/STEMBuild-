import Link from "next/link";
import { db } from "@/lib/db";
import { requireRole } from "@/lib/session";

const PAGE_SIZE = 100;
const AREAS = [
  ["", "All changes"],
  ["assessment.", "Assessments"],
  ["user.", "Users"],
  ["account.", "Invites and password resets"],
  ["auth.", "Sign-in lockouts"],
  ["class.", "Classes"],
  ["course.", "Courses"],
  ["lesson", "Lessons and board variants"],
  ["project", "Projects and board variants"],
  ["media.", "Component media"],
] as const;

function first(value: string | string[] | undefined) { return Array.isArray(value) ? value[0] : value; }

export default async function AuditLogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("ADMIN");
  const params = await searchParams;
  const area = AREAS.some(([value]) => value === first(params.area)) ? first(params.area)! : "";
  const before = first(params.before);
  const beforeDate = before && !Number.isNaN(Date.parse(before)) ? new Date(before) : null;

  const entries = await db.auditLog.findMany({
    where: { ...(area ? { action: { startsWith: area } } : {}), ...(beforeDate ? { createdAt: { lt: beforeDate } } : {}) },
    include: { actor: { select: { displayName: true, email: true } } },
    orderBy: { createdAt: "desc" },
    take: PAGE_SIZE + 1,
  });
  const more = entries.length > PAGE_SIZE;
  const shown = entries.slice(0, PAGE_SIZE);
  const olderHref = more ? `/dashboard/admin/audit?${new URLSearchParams({ ...(area ? { area } : {}), before: shown[shown.length - 1].createdAt.toISOString() })}` : null;

  return <>
    <div className="topbar"><div className="page-title"><div className="eyebrow">Audit log</div><h1 style={{fontSize:38}}>Sensitive changes</h1><div className="muted">Who changed accounts, grades, curriculum status and media, and when. Entries are written together with the change and cannot be edited here. Network addresses are stored only as one-way hashes.</div></div></div>
    <form className="form" method="get" style={{display:"flex",gap:12,alignItems:"end",flexWrap:"wrap"}}>
      <div className="field"><label htmlFor="audit-area">Show</label><select id="audit-area" className="select" name="area" defaultValue={area}>{AREAS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
      <button className="btn">Filter</button>
      {(area || beforeDate) && <Link className="btn" href="/dashboard/admin/audit">Newest, all changes</Link>}
    </form>
    <section className="section"><div className="table-wrap"><table>
      <thead><tr><th>When (UTC)</th><th>Who</th><th>Action</th><th>What happened</th></tr></thead>
      <tbody>{shown.length === 0 ? <tr><td colSpan={4} className="muted">No audit entries yet.</td></tr> : shown.map((entry) => <tr key={entry.id}>
        <td className="small" style={{whiteSpace:"nowrap"}}>{entry.createdAt.toISOString().slice(0, 16).replace("T", " ")}</td>
        <td>{entry.actor ? <>{entry.actor.displayName}<div className="small muted">{entry.actor.email} · {entry.actorRole?.toLowerCase()}</div></> : <span className="muted">{entry.actorRole ? "Account since deleted" : "No signed-in user"}</span>}</td>
        <td><code className="small">{entry.action}</code></td>
        <td>{entry.summary}{entry.metadata ? <details className="small muted"><summary>Details</summary><pre style={{whiteSpace:"pre-wrap",maxWidth:520}}>{JSON.stringify(entry.metadata, null, 2)}</pre></details> : null}</td>
      </tr>)}</tbody>
    </table></div>
    {olderHref && <p style={{marginTop:12}}><Link className="btn" href={olderHref}>Older entries</Link></p>}
    </section>
  </>;
}
