// Data export for a privacy request: everything STEMBuild stores about one person, as JSON.
import { db } from "@/lib/db";
import { audit, canManageUser, requireAdmin } from "@/lib/admin-scope";
import { USER_EXPORT_SELECT, exportResponse } from "@/lib/user-export";

export const dynamic = "force-dynamic";

export async function GET(_: Request, { params }: { params: Promise<{ userId: string }> }) {
  const scope = await requireAdmin();
  const { userId } = await params;
  const user = await db.user.findUnique({ where: { id: userId }, select: USER_EXPORT_SELECT });
  if (!user || !canManageUser(scope, user)) return new Response("Not found", { status: 404 });
  await audit(scope.user.id, "user.export", { targetUserId: user.id, targetLabel: `${user.displayName} <${user.email}>` });
  return exportResponse(user);
}
