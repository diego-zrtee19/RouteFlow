import { NextResponse } from "next/server";
import { requireSeller } from "@/lib/authz";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
import { financeUuid } from "@/domain/financeLedger";
import { parseTeamPermissions } from "@/domain/teamPermissions";
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  const a = await requireSeller();
  if (!a.ok) return apiErrorResponse(a.code, "Acceso requerido", a.status);
  try {
    const db = getSupabaseAdmin();
    const [members, invites, activity] = await Promise.all([
      db
        .from("seller_team_members")
        .select("user_id,role,permissions,display_email,access_revision,revoked,created_at")
        .eq("seller_id", a.value.id)
        .order("created_at", { ascending: false })
        .limit(100),
      db
        .from("seller_team_invites")
        .select("id,email,role,permissions,status,expires_at")
        .eq("seller_id", a.value.id)
        .order("created_at", { ascending: false })
        .limit(100),
      db
        .from("seller_team_activity")
        .select("id,action,subject,detail,created_at")
        .eq("seller_id", a.value.id)
        .order("created_at", { ascending: false })
        .limit(30),
    ]);
    if (members.error || invites.error || activity.error) throw Error();
    return NextResponse.json(
      { members: members.data, invites: invites.data, activity: activity.data },
      { headers },
    );
  } catch {
    return apiErrorResponse("INTERNAL_ERROR", "No pudimos consultar tu equipo", 500);
  }
}
export async function POST(req: Request) {
  const a = await requireSeller();
  if (!a.ok) return apiErrorResponse(a.code, "Acceso requerido", a.status);
  if (req.headers.get("origin") !== new URL(req.url).origin)
    return apiErrorResponse("FORBIDDEN", "Solicitud no permitida", 403);
  try {
    const b = await readPublicJson(req);
    if (!["invite", "revoke", "cancel", "permissions"].includes(String(b.action)))
      return apiErrorResponse("VALIDATION_ERROR", "Acción inválida", 400);
    if (
      b.action === "invite" &&
      (typeof b.email !== "string" ||
        b.email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email.trim()) ||
        !["support", "operations"].includes(String(b.role)) ||
        typeof b.clientId !== "string" ||
        !financeUuid.test(b.clientId))
    )
      return apiErrorResponse("VALIDATION_ERROR", "Revisa correo y permiso", 400);
    if (
      b.action !== "invite" &&
      (typeof b.target !== "string" || b.target.length > 100 || !b.target)
    )
      return apiErrorResponse("VALIDATION_ERROR", "Destino inválido", 400);
    const permissions = parseTeamPermissions(b.permissions ?? []);
    if ((b.action === "invite" || b.action === "permissions") && !permissions)
      return apiErrorResponse("VALIDATION_ERROR", "Revisa los permisos y sus dependencias", 400);
    if (b.action === "permissions") {
      if (!Number.isSafeInteger(b.revision) || Number(b.revision) < 1)
        return apiErrorResponse("VALIDATION_ERROR", "Actualiza la versión del acceso", 400);
      const { data, error } = await getSupabaseAdmin().rpc("set_team_permissions", {
        p_seller: a.value.id,
        p_actor: a.value.userId,
        p_user: b.target,
        p_revision: b.revision,
        p_permissions: permissions,
      });
      if (error || !data)
        return apiErrorResponse(
          "CONFLICT",
          "El acceso cambió o fue revocado. Actualiza antes de guardar.",
          409,
        );
      return NextResponse.json({ saved: true }, { headers });
    }
    if (b.action === "invite") {
      const { data, error } = await getSupabaseAdmin().rpc("create_team_invite", {
        p_seller: a.value.id,
        p_actor: a.value.userId,
        p_client: b.clientId,
        p_email: String(b.email).trim().toLowerCase(),
        p_role: b.role,
        p_permissions: permissions,
      });
      if (error)
        return apiErrorResponse(
          "CONFLICT",
          "No se creó la invitación. Revisa si ya existe o si cambió el intento.",
          409,
        );
      return NextResponse.json(data, { headers });
    }
    const { data, error } = await getSupabaseAdmin().rpc("manage_seller_team", {
      p_seller: a.value.id,
      p_actor: a.value.userId,
      p_action: b.action,
      p_client: b.clientId ?? null,
      p_email: typeof b.email === "string" ? b.email.trim().toLowerCase() : null,
      p_role: b.role ?? null,
      p_target: b.target ?? null,
    });
    if (error)
      return apiErrorResponse(
        "CONFLICT",
        "No se guardó. Revisa si ya existe una invitación pendiente para ese correo.",
        409,
      );
    return NextResponse.json(data, { headers });
  } catch (e) {
    return (
      publicRequestError(e) ??
      apiErrorResponse("INTERNAL_ERROR", "No pudimos confirmar el cambio", 500)
    );
  }
}
