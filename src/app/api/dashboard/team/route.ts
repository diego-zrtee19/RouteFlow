import { NextResponse } from "next/server";
import { requireSeller } from "@/lib/authz";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
import { financeUuid } from "@/domain/financeLedger";
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  const a = await requireSeller();
  if (!a.ok) return apiErrorResponse(a.code, "Acceso requerido", a.status);
  try {
    const db = getSupabaseAdmin();
    const [members, invites, activity] = await Promise.all([
      db
        .from("seller_team_members")
        .select("user_id,role,revoked,created_at")
        .eq("seller_id", a.value.id)
        .order("created_at", { ascending: false })
        .limit(100),
      db
        .from("seller_team_invites")
        .select("id,email,role,status,expires_at")
        .eq("seller_id", a.value.id)
        .order("created_at", { ascending: false })
        .limit(100),
      db
        .from("seller_team_activity")
        .select("id,action,subject,created_at")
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
    if (!["invite", "revoke", "cancel"].includes(String(b.action)))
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
