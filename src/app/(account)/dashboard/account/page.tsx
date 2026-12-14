import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { GraphicsSetting } from "@/components/graphics-setting";
import { SelfDeleteForm } from "@/components/self-delete-form";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const me = await requireUser();
  const user = await db.user.findUnique({ where: { id: me.id }, select: { displayName: true, email: true, username: true, role: true, createdAt: true, school: { select: { name: true } } } });
  if (!user) return null;
  return <>
    <div className="topbar"><div className="page-title"><div className="eyebrow">Account</div><h1 style={{ fontSize: 38 }}>My account &amp; data</h1></div></div>
    <section className="card section">
      <h2 style={{ fontSize: 22 }}>Your account</h2>
      <p><strong>{user.displayName}</strong> · {user.role.toLowerCase()}{user.school ? ` · ${user.school.name}` : ""}</p>
      <p className="muted">Sign in with: {user.username ? <>username <code>{user.username}</code> (no email is stored)</> : user.email}</p>
    </section>
    <section className="card section">
      <h2 style={{ fontSize: 22 }}>Computer settings</h2>
      <GraphicsSetting />
    </section>
    <section className="card section">
      <h2 style={{ fontSize: 22 }}>Your data</h2>
      <p className="muted">Download everything STEMBuild keeps about you: your account, classes, progress and saved builds. Read how we use it in the <Link className="text-link" href="/privacy">privacy and safety notice</Link>.</p>
      <a className="btn" href="/dashboard/account/export" download data-testid="download-data">Download my data</a>
    </section>
    <section className="card section">
      <h2 style={{ fontSize: 22 }}>Delete your account</h2>
      {user.role === "STUDENT"
        ? <><p className="muted">This removes your account, progress and saved work from STEMBuild for ever. Download your data first if you want a copy. Projects kept only in this browser (the 3D Workshop) are not affected.</p><SelfDeleteForm /></>
        : <p className="muted">Teacher and administrator accounts are deleted by a school administrator, because classes and marked work depend on them. Ask yours, or move your classes to another teacher first.</p>}
    </section>
  </>;
}
