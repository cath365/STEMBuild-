// "Download my data": a signed-in person's own data, as JSON.
import { db } from "@/lib/db";
import { audit } from "@/lib/admin-scope";
import { getCurrentUser } from "@/lib/session";
import { USER_EXPORT_SELECT, exportResponse } from "@/lib/user-export";

export const dynamic = "force-dynamic";

export async function GET() {
  const me = await getCurrentUser();
  if (!me) return new Response("Sign in first.", { status: 401 });
  const user = await db.user.findUnique({ where: { id: me.id }, select: USER_EXPORT_SELECT });
  if (!user) return new Response("Not found", { status: 404 });
  await audit(me.id, "self.export", { targetUserId: me.id, targetLabel: user.displayName, schoolId: user.schoolId });
  return exportResponse(user);
}
