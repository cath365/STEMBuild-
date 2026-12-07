"use server";

// A learner deleting their own account (a right under data-protection law). Teachers and administrators
// carry records others rely on (classes, marking), so they ask their school administrator instead.

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { audit } from "@/lib/admin-scope";
import { destroySession, requireUser } from "@/lib/session";

export type SelfState = { error?: string };

export async function deleteMyAccount(_: SelfState, formData: FormData): Promise<SelfState> {
  const me = await requireUser();
  if (me.role !== "STUDENT") return { error: "Teacher and administrator accounts are deleted by a school administrator, because classes and marked work depend on them." };
  if (String(formData.get("confirm") ?? "").trim() !== "DELETE") return { error: "Type DELETE in capitals to confirm." };
  try {
    await db.user.delete({ where: { id: me.id } });
  } catch {
    return { error: "Your account is linked to records your school must keep. Ask your teacher to remove it." };
  }
  await audit(null, "self.delete", { targetLabel: me.displayName, schoolId: me.schoolId, details: { role: me.role } });
  await destroySession().catch(() => undefined);
  redirect("/?deleted=1");
}
