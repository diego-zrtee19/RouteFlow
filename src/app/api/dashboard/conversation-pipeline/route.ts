import { NextResponse } from "next/server";
import { requireStoreAccess } from "@/lib/storeAccess";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
import { pipelineIdentity, parsePipeline } from "@/domain/conversationPipeline";
const headers = { "Cache-Control": "private, no-store" };
async function connection(seller: string, channel: "instagram" | "whatsapp", sender: string) {
  const db = getSupabaseAdmin();
  const c = await db
    .from(channel === "instagram" ? "seller_instagram_connections" : "seller_whatsapp_connections")
    .select("id")
    .eq("seller_id", seller)
    .not("connected_at", "is", null)
    .maybeSingle();
  if (c.error) throw c.error;
  if (!c.data) return null;
  const m = await db
    .from(channel === "instagram" ? "seller_instagram_messages" : "seller_whatsapp_messages")
    .select("message_id")
    .eq("connection_id", c.data.id)
    .eq("sender_id", sender)
    .limit(1)
    .maybeSingle();
  if (m.error) throw m.error;
  return m.data ? (c.data.id as string) : null;
}
export async function GET(request: Request) {
  const owner = await requireStoreAccess(request, "messages.read");
  if (!owner.ok) return apiErrorResponse(owner.code, "Acceso requerido", owner.status);
  const p = new URL(request.url).searchParams,
    channel = p.get("channel"),
    sender = p.get("sender");
  if (!pipelineIdentity(channel, sender))
    return apiErrorResponse("VALIDATION_ERROR", "Conversación inválida", 400);
  try {
    const c = await connection(owner.value.id, channel as "instagram" | "whatsapp", sender!);
    if (!c) return apiErrorResponse("NOT_FOUND", "Conversación no disponible", 404);
    const db = getSupabaseAdmin();
    const [state, history, metrics, members] = await Promise.all([
      db
        .from("conversation_pipeline")
        .select("stage,note,revision,updated_at,assigned_to,follow_up_at")
        .eq("seller_id", owner.value.id)
        .eq("channel", channel)
        .eq("connection_id", c)
        .eq("sender_id", sender)
        .maybeSingle(),
      db
        .from("conversation_pipeline_activity")
        .select("stage,note,revision,created_at,assigned_to,follow_up_at")
        .eq("seller_id", owner.value.id)
        .eq("channel", channel)
        .eq("connection_id", c)
        .eq("sender_id", sender)
        .order("created_at", { ascending: false })
        .limit(10),
      db.rpc("conversation_conversion", {
        p_seller: owner.value.id,
        p_channel: channel,
        p_connection: c,
      }),
      db
        .from("seller_team_members")
        .select("user_id,display_email")
        .eq("seller_id", owner.value.id)
        .eq("revoked", false)
        .contains("permissions", ["messages.write"]),
    ]);
    if (state.error || history.error || metrics.error || members.error)
      throw Error("Storage unavailable");
    return NextResponse.json(
      {
        state: state.data ?? { stage: "inquiry", note: "", revision: 0, updated_at: null },
        history: history.data ?? [],
        metrics: metrics.data,
        assignees: [
          { user_id: owner.value.userId, display_email: "Responsable de la tienda" },
          ...(members.data ?? []),
        ],
      },
      { headers },
    );
  } catch {
    return apiErrorResponse("INTERNAL_ERROR", "No pudimos consultar el seguimiento", 500);
  }
}
export async function POST(request: Request) {
  const owner = await requireStoreAccess(request, "messages.write");
  if (!owner.ok) return apiErrorResponse(owner.code, "Acceso requerido", owner.status);
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return apiErrorResponse("FORBIDDEN", "Solicitud no permitida", 403);
  let b;
  try {
    b = parsePipeline(await readPublicJson(request));
  } catch (e) {
    return publicRequestError(e) ?? apiErrorResponse("VALIDATION_ERROR", "Datos inválidos", 400);
  }
  if (!b) return apiErrorResponse("VALIDATION_ERROR", "Revisa la etapa y la nota", 400);
  try {
    const c = await connection(owner.value.id, b.channel, b.sender);
    if (!c) return apiErrorResponse("NOT_FOUND", "Conversación no disponible", 404);
    const { data, error } = await getSupabaseAdmin().rpc(
      "assignedTo" in b ? "set_conversation_followup" : "set_conversation_stage",
      {
        p_seller: owner.value.id,
        p_actor: owner.value.actorUserId,
        p_channel: b.channel,
        p_connection: c,
        p_sender: b.sender,
        p_revision: b.revision,
        p_stage: b.stage,
        p_note: b.note,
        ...("assignedTo" in b ? { p_assignee: b.assignedTo, p_followup: b.followUpAt } : {}),
      },
    );
    if (error) throw error;
    if (data === null)
      return apiErrorResponse(
        "CONFLICT",
        "La conversación cambió. Actualiza antes de guardar; tu nota sigue aquí.",
        409,
      );
    return NextResponse.json({ revision: data }, { headers });
  } catch {
    return apiErrorResponse(
      "INTERNAL_ERROR",
      "No pudimos guardar la etapa. Conservamos tu borrador.",
      500,
    );
  }
}
