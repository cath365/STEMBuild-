import Link from "next/link";
import { db } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { AUDIT_LABEL, requireAdmin } from "@/lib/admin-scope";

const PAGE_SIZE = 100;

export default async function AdminActivityLog({ searchParams }: { searchParams: Promise<{ action?: string; page?: string }> }) {
  const scope = await requireAdmin();
  const params = await searchParams;
  const action = params.action && params.action in AUDIT_LABEL ? params.action : undefined;
  const page = Math.max(1, Number(params.page) || 1);
  const where = { ...(scope.platform ? {} : { schoolId: scope.schoolId }), ...(action ? { action } : {}) };
  const [entries, total] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { actor: { select: { displayName: true, email: true } } } }),
    db.auditLog.count({ where }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageLink = (p: number) => `/dashboard/admin/activity?${new URLSearchParams({ ...(action ? { action } : {}), page: String(p) })}`;

  return <>
    <div className="topbar"><div className="page-title"><div className="eyebrow">Safeguarding</div><h1 style={{fontSize:38}}>Activity log</h1><div className="muted">Every account change made by administrators{scope.platform ? "" : " in your school"}: who did it, to whom, and when. Entries cannot be edited or deleted.</div></div></div>
    <form className="user-filters" method="get">
      <div className="field"><label htmlFor="action">Show</label><select id="action" className="select" name="action" defaultValue={action ?? ""}><option value="">All actions</option>{Object.entries(AUDIT_LABEL).map(([key, label]) => <option key={key} value={key}>{label[0].toUpperCase() + label.slice(1)}</option>)}</select></div>
      <button className="btn btn-primary">Filter</button>
    </form>
    <div className="table-wrap" style={{marginTop:14}}><table><thead><tr><th>When</th><th>Who</th><th>Did</th><th>About</th><th>Details</th></tr></thead><tbody>
      {entries.map((e) => <tr key={e.id}>
        <td>{formatDate(e.createdAt)} <span className="small muted">{e.createdAt.toISOString().slice(11, 16)} UTC</span></td>
        <td>{e.actor ? <>{e.actor.displayName}<div className="small muted">{e.actor.email}</div></> : <span className="muted">{e.action === "school.request" ? "Someone registering a school" : "A deleted account"}</span>}</td>
        <td>{AUDIT_LABEL[e.action] ?? e.action}</td>
        <td>{e.targetUserId ? <Link className="text-link" href={`/dashboard/admin/users/${e.targetUserId}`}>{e.targetLabel ?? "account"}</Link> : e.targetLabel ?? "—"}</td>
        <td className="small muted">{e.details && typeof e.details === "object" ? Object.entries(e.details as Record<string, unknown>).map(([k, v]) => `${k}: ${String(v)}`).join(", ") : ""}</td>
      </tr>)}
      {entries.length === 0 ? <tr><td colSpan={5} className="muted">Nothing recorded yet.</td></tr> : null}
    </tbody></table></div>
    {pages > 1 ? <nav className="inline pager" style={{marginTop:12}} aria-label="Pages">{page > 1 ? <Link className="btn" href={pageLink(page - 1)}>← Newer</Link> : null}<span className="small muted">Page {page} of {pages}</span>{page < pages ? <Link className="btn" href={pageLink(page + 1)}>Older →</Link> : null}</nav> : null}
  </>;
}
