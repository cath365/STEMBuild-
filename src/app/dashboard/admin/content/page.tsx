import Link from "next/link";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-scope";
import { ACTIVITIES, KIND_LABEL } from "@/lib/activities";
import { setActivityHidden } from "@/lib/admin-user-actions";

export default async function AdminContent() {
  const scope = await requireAdmin();
  const hidden = await db.hiddenActivity.findMany({ where: scope.platform ? { schoolId: null } : { OR: [{ schoolId: null }, { schoolId: scope.schoolId }] } });
  const state = (kind: string, ref: string) => {
    const rows = hidden.filter((h) => h.kind === kind && h.ref === ref);
    return { everywhere: rows.some((h) => h.schoolId === null), here: rows.some((h) => h.schoolId !== null) };
  };
  const groups = [...new Set(ACTIVITIES.map((a) => a.group))];
  const hiddenCount = ACTIVITIES.filter((a) => { const s = state(a.kind, a.ref); return s.everywhere || s.here; }).length;

  return <>
    <div className="topbar"><div className="page-title"><div className="eyebrow">Content</div><h1 style={{fontSize:38}}>What teachers can assign</h1><div className="muted">Hide lessons, challenges or robots that are not ready for {scope.platform ? "any school" : "your school"}. Hidden activities disappear from teachers&apos; “Assign work” list; work already assigned stays, and the public pages stay open to everyone.</div></div></div>
    <p className="small muted">{hiddenCount} of {ACTIVITIES.length} activities hidden.</p>
    {groups.map((group) => <section key={group} className="section card content-group">
      <h2 style={{fontSize:18}}>{group}</h2>
      <ul>{ACTIVITIES.filter((a) => a.group === group).map((a) => {
        const s = state(a.kind, a.ref);
        const lockedByPlatform = !scope.platform && s.everywhere;
        const isHidden = scope.platform ? s.everywhere : s.here || s.everywhere;
        return <li key={`${a.kind}:${a.ref}`} className={isHidden ? "is-hidden" : undefined}>
          <span><Link className="text-link" href={a.href}>{a.title}</Link> <span className="small muted">· {KIND_LABEL[a.kind]}{isHidden ? " · hidden" : ""}{lockedByPlatform ? " by the site administrator" : ""}</span></span>
          {lockedByPlatform ? null : <form action={setActivityHidden.bind(null, a.kind, a.ref, !isHidden)}><button className="btn btn-small">{isHidden ? "Show" : "Hide"}</button></form>}
        </li>;
      })}</ul>
    </section>)}
  </>;
}
