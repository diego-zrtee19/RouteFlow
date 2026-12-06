import { NextResponse } from "next/server";
import { requireStoreAccess } from "@/lib/storeAccess";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { conversationStages } from "@/domain/conversationPipeline";
export async function GET(request: Request) {
  const a = await requireStoreAccess(request, "messages.read");
  if (!a.ok) return apiErrorResponse(a.code, "Acceso requerido", a.status);
  const p = new URL(request.url).searchParams,
    channel = p.get("channel"),
    stage = p.get("stage"),
    scope = p.get("scope") ?? "all",
    due = p.get("due") ?? "all";
  const page = Number(p.get("page") ?? 0);
  if (
    !["instagram", "whatsapp"].includes(channel ?? "") ||
    (stage && !Object.hasOwn(conversationStages, stage)) ||
    !["all", "mine", "unassigned"].includes(scope) ||
    !["all", "overdue", "next24h"].includes(due) ||
    !Number.isSafeInteger(page) ||
    page < 0 ||
    page > 10000
  )
    return apiErrorResponse("VALIDATION_ERROR", "Filtros inválidos", 400);
  try {
    const db = getSupabaseAdmin(),
      connection = await db
        .from(
          channel === "instagram" ? "seller_instagram_connections" : "seller_whatsapp_connections",
        )
        .select("id")
        .eq("seller_id", a.value.id)
        .not("connected_at", "is", null)
        .maybeSingle();
    if (connection.error) throw connection.error;
    if (!connection.data)
      return NextResponse.json(
        { rows: [], count: 0 },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    let q = db
      .from("conversation_pipeline")
      .select("channel,sender_id,stage,note,revision,assigned_to,follow_up_at,updated_at", {
        count: "exact",
      })
      .eq("seller_id", a.value.id)
      .eq("channel", channel)
      .eq("connection_id", connection.data.id);
    if (stage) q = q.eq("stage", stage);
    if (scope === "mine") q = q.eq("assigned_to", a.value.actorUserId);
    if (scope === "unassigned") q = q.is("assigned_to", null);
    const now = new Date();
    if (due === "overdue") q = q.lt("follow_up_at", now.toISOString()).neq("stage", "lost");
    if (due === "next24h")
      q = q
        .gte("follow_up_at", now.toISOString())
        .lte("follow_up_at", new Date(now.getTime() + 86400000).toISOString())
        .neq("stage", "lost");
    const result = await q
      .order("follow_up_at", { ascending: true, nullsFirst: false })
      .order("sender_id")
      .range(page * 30, page * 30 + 29);
    if (result.error) throw result.error;
    return NextResponse.json(
      { rows: result.data ?? [], count: result.count ?? 0 },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return apiErrorResponse("INTERNAL_ERROR", "No pudimos consultar los seguimientos", 500);
  }
}
