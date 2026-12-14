import Link from "next/link";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-scope";
import { createSchool } from "@/lib/admin-actions";

export default async function Schools() {
  const scope = await requireAdmin();
  const schools = await db.school.findMany({ where: scope.platform ? {} : { id: scope.schoolId! }, include: { _count: { select: { users: true, classrooms: true } } }, orderBy: { name: "asc" } });
  return <>
    <div className="topbar"><div className="page-title"><div className="eyebrow">Schools</div><h1 style={{fontSize:38}}>{scope.platform ? "School records" : "Your school"}</h1></div></div>
    <div className="grid grid-2">
      {scope.platform ? <div className="card"><h2 style={{fontSize:24}}>Add school</h2><form action={createSchool} className="form" style={{marginTop:12}}><div className="field"><label htmlFor="school-name">School name</label><input id="school-name" className="input" name="name" required/></div><button className="btn btn-primary">Create school</button></form>
        <p className="small muted" style={{marginTop:12}}>To give a school its own administrator, create or edit an account with the Administrator role and choose the school. That person manages only their school&apos;s people and classes.</p></div> : null}
      <div className="card"><h2 style={{fontSize:24}}>Privacy principle</h2><p className="muted">Only create real school and learner records after the project has the required permission, data-protection process and deployment controls.</p></div>
    </div>
    <section className="section"><div className="table-wrap"><table><thead><tr><th>School</th><th>Users</th><th>Classes</th><th>Data type</th></tr></thead><tbody>{schools.map((s) => <tr key={s.id}><td><Link className="text-link" href={`/dashboard/admin/users?school=${s.id}`}>{s.name}</Link></td><td>{s._count.users}</td><td>{s._count.classrooms}</td><td>{s.isDemo ? <span className="badge">DEMO</span> : "Production"}</td></tr>)}</tbody></table></div></section>
  </>;
}
