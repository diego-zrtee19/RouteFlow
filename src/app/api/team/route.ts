import { currentUser } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { requireUserId } from "@/lib/authz";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
import { financeUuid } from "@/domain/financeLedger";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(req: Request) {
  const a = await requireUserId();
  if (!a.ok) return apiErrorResponse(a.code, "Inicia sesión", a.status);
  try {
    const db = getSupabaseAdmin();
    const sellerId = new URL(req.url).searchParams.get("sellerId");
    if (sellerId) {
      if (!financeUuid.test(sellerId))
        return apiErrorResponse("VALIDATION_ERROR", "Tienda inválida", 400);
      const member = await db
        .from("seller_team_members")
        .select("role,permissions")
        .eq("seller_id", sellerId)
        .eq("user_id", a.value)
        .eq("revoked", false)
        .maybeSingle();
      if (member.error) throw member.error;
      if (!member.data) return apiErrorResponse("FORBIDDEN", "No tienes acceso a este equipo", 403);
      const canOperateTasks = member.data.role === "operations";
      const tasks = await db
        .from("seller_tasks")
        .select("id,title,detail,due_at,done,revision,assigned_to")
        .eq("seller_id", sellerId)
        .eq("done", false)
        .order("due_at", { ascending: true, nullsFirst: false })
        .limit(50);
      if (tasks.error) throw tasks.error;
      return NextResponse.json(
        {
          role: member.data.role,
          permissions: member.data.permissions,
          tasks: (tasks.data ?? []).map((t) => ({
            ...t,
            canComplete: canOperateTasks && (!t.assigned_to || t.assigned_to === a.value),
          })),
        },
        { headers },
      );
    }
    const user = await currentUser();
    if (!user || user.id !== a.value)
      return apiErrorResponse("UNAUTHENTICATED", "Inicia sesión", 401);
    const emails = user.emailAddresses
      .filter((e) => e.verification?.status === "verified")
      .map((e) => e.emailAddress.trim().toLowerCase());
    const [members, invites] = await Promise.all([
      db
        .from("seller_team_members")
        .select("seller_id,role,permissions,sellers(store_name)")
        .eq("user_id", a.value)
        .eq("revoked", false)
        .limit(100),
      emails.length
        ? db
            .from("seller_team_invites")
            .select("id,role,permissions,expires_at,sellers(store_name)")
            .in("email", emails)
            .eq("status", "PENDING")
            .gt("expires_at", new Date().toISOString())
            .limit(100)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (members.error || invites.error) throw Error();
    return NextResponse.json({ members: members.data, invites: invites.data }, { headers });
  } catch {
    return apiErrorResponse("INTERNAL_ERROR", "No pudimos consultar tus equipos", 500);
  }
}
export async function POST(req: Request) {
  const a = await requireUserId();
  if (!a.ok) return apiErrorResponse(a.code, "Inicia sesión", a.status);
  if (req.headers.get("origin") !== new URL(req.url).origin)
    return apiErrorResponse("FORBIDDEN", "Solicitud no permitida", 403);
  try {
    const b = await readPublicJson(req);
    const db = getSupabaseAdmin();
    if (b.action === "accept" && typeof b.inviteId === "string" && financeUuid.test(b.inviteId)) {
      const user = await currentUser();
      if (!user || user.id !== a.value)
        return apiErrorResponse("UNAUTHENTICATED", "Inicia sesión", 401);
      const emails = user.emailAddresses
        .filter((e) => e.verification?.status === "verified")
        .map((e) => e.emailAddress.trim().toLowerCase());
      const { data, error } = await db.rpc("accept_seller_team_invite", {
        p_invite: b.inviteId,
        p_user: a.value,
        p_verified_emails: emails,
      });
      if (error) throw error;
      if (!data)
        return apiErrorResponse(
          "FORBIDDEN",
          "Invitación vencida, cancelada o dirigida a otro correo",
          403,
        );
      return NextResponse.json({ sellerId: data }, { headers });
    }
    if (
      b.action === "task" &&
      typeof b.sellerId === "string" &&
      financeUuid.test(b.sellerId) &&
      typeof b.taskId === "string" &&
      financeUuid.test(b.taskId) &&
      Number.isSafeInteger(b.revision) &&
      Number(b.revision) > 0 &&
      typeof b.done === "boolean"
    ) {
      const { data, error } = await db.rpc("team_set_task_done", {
        p_seller: b.sellerId,
        p_user: a.value,
        p_task: b.taskId,
        p_revision: b.revision,
        p_done: b.done,
      });
      if (error) throw error;
      if (data === null)
        return apiErrorResponse(
          "CONFLICT",
          "El permiso o la tarea cambió. Actualiza la lista.",
          409,
        );
      return NextResponse.json({ revision: data }, { headers });
    }
    return apiErrorResponse("VALIDATION_ERROR", "Datos inválidos", 400);
  } catch (e) {
    return (
      publicRequestError(e) ??
      apiErrorResponse("INTERNAL_ERROR", "No pudimos confirmar la operación", 500)
    );
  }
}
