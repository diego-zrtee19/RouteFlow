import { NextResponse } from "next/server";
import { resolveOrderAudience } from "@/lib/orderAudience";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
import { buyerCase, parseBuyerReturn, type AfterSaleCase } from "@/domain/afterSales";
import { financeUuid } from "@/domain/financeLedger";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const columns =
  "id,order_item_id,kind,quantity,reason,state,revision,requested_by,return_method,return_instructions,buyer_update,created_at,updated_at";
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!financeUuid.test(id)) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const a = await resolveOrderAudience(request, id);
    if (!a) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const result = await getSupabaseAdmin()
      .from("order_return_cases")
      .select(columns)
      .eq("order_id", id)
      .eq("seller_id", a.order.sellerId)
      .order("created_at", { ascending: false });
    if (result.error) throw result.error;
    return NextResponse.json(
      {
        cases: (result.data ?? []).map((r) => buyerCase(r as AfterSaleCase)),
        items: a.order.items.map((i) => ({ id: i.id, title: i.title, quantity: i.quantity })),
        canRequest:
          a.audience === "buyer" &&
          ["SUCCEEDED", "REFUNDED"].includes(a.order.paymentStatus) &&
          ["SHIPPED", "DELIVERED", "COMPLETED", "DISPUTED", "REFUNDED"].includes(a.order.status),
      },
      { headers },
    );
  } catch {
    return apiErrorResponse("INTERNAL_ERROR", "No pudimos consultar la posventa", 500);
  }
}
export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!financeUuid.test(id)) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const a = await resolveOrderAudience(request, id, "returns.manage");
    if (!a) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const b = await readPublicJson(request, 8192);
    const db = getSupabaseAdmin();
    let result;
    if (a.audience === "buyer") {
      const parsed = parseBuyerReturn(b);
      if (
        !parsed ||
        !a.order.items.some((i) => i.id === parsed.itemId && parsed.quantity <= i.quantity)
      )
        return apiErrorResponse("VALIDATION_ERROR", "Revisa artículo, unidades y motivo", 400);
      result = await db.rpc("request_buyer_return", {
        p_order: id,
        p_item: parsed.itemId,
        p_client: parsed.clientId,
        p_kind: parsed.kind,
        p_quantity: parsed.quantity,
        p_reason: parsed.reason,
      });
    } else {
      if (
        typeof b.caseId !== "string" ||
        !financeUuid.test(b.caseId) ||
        !Number.isInteger(b.revision) ||
        Number(b.revision) < 1 ||
        !["meetup", "shipping"].includes(String(b.method)) ||
        typeof b.instructions !== "string" ||
        b.instructions.length > 1000 ||
        typeof b.update !== "string" ||
        b.update.length > 1000
      )
        return apiErrorResponse(
          "VALIDATION_ERROR",
          "Revisa las instrucciones para el comprador",
          400,
        );
      const c = await db
        .from("order_return_cases")
        .select("id")
        .eq("id", b.caseId)
        .eq("order_id", id)
        .eq("seller_id", a.order.sellerId)
        .maybeSingle();
      if (c.error) throw c.error;
      if (!c.data) return apiErrorResponse("NOT_FOUND", "Caso no disponible", 404);
      result = await db.rpc("update_return_instructions", {
        p_seller: a.order.sellerId,
        p_actor: a.access.actorUserId,
        p_case: b.caseId,
        p_revision: b.revision,
        p_method: b.method,
        p_instructions: b.instructions.trim(),
        p_update: b.update.trim(),
      });
    }
    if (result.error || result.data === null)
      return apiErrorResponse(
        "CONFLICT",
        "No se aplicó el cambio. Consulta el estado antes de reintentar; tu texto se conserva.",
        409,
      );
    return NextResponse.json({ result: result.data }, { headers });
  } catch (e) {
    return (
      publicRequestError(e) ??
      apiErrorResponse("INTERNAL_ERROR", "No pudimos guardar la solicitud", 500)
    );
  }
}
