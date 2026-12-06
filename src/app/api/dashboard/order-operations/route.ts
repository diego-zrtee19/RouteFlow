import { NextResponse } from "next/server";
import { requireStoreAccess } from "@/lib/storeAccess";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
import { operationId, parseOperation } from "@/domain/orderOperations";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const a = await requireStoreAccess(request, "orders.read");
  if (!a.ok) return apiErrorResponse(a.code, "Acceso requerido", a.status);
  const id = new URL(request.url).searchParams.get("orderId");
  if (!operationId(id)) return apiErrorResponse("VALIDATION_ERROR", "Pedido inválido", 400);
  try {
    const db = getSupabaseAdmin(),
      o = await db
        .from("orders")
        .select(
          "id,status,payment_status,delivery_method,stock_reservation_confirmed,stock_released_at",
        )
        .eq("id", id)
        .eq("seller_id", a.value.id)
        .maybeSingle();
    if (o.error) throw o.error;
    if (!o.data) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const [dispatch, cases, items, activity] = await Promise.all([
      db
        .from("order_local_dispatch")
        .select("responsible,planned_at,note,out_for_delivery,revision")
        .eq("order_id", id)
        .eq("seller_id", a.value.id)
        .maybeSingle(),
      db
        .from("order_return_cases")
        .select(
          "id,order_item_id,kind,quantity,reason,inspection,state,restocked,revision,created_at,updated_at,requested_by,return_method,return_instructions,buyer_update",
        )
        .eq("seller_id", a.value.id)
        .eq("order_id", id)
        .order("created_at", { ascending: false })
        .limit(50),
      db.from("order_items").select("id,title,quantity").eq("order_id", id),
      db
        .from("order_operation_activity")
        .select("id,action,detail,created_at")
        .eq("seller_id", a.value.id)
        .eq("order_id", id)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    if (dispatch.error || cases.error || items.error || activity.error)
      throw Error("Storage unavailable");
    return NextResponse.json(
      {
        dispatch: dispatch.data,
        cases: cases.data ?? [],
        items: items.data ?? [],
        activity: activity.data ?? [],
        canManageReturns: a.value.isOwner || a.value.permissions.includes("returns.manage"),
        canDispatch:
          (a.value.isOwner || a.value.permissions.includes("orders.dispatch")) &&
          o.data.delivery_method !== "shipping" &&
          o.data.payment_status === "SUCCEEDED" &&
          ["PAID", "READY_TO_SHIP"].includes(o.data.status),
        canReturn:
          (a.value.isOwner || a.value.permissions.includes("returns.manage")) &&
          ["SUCCEEDED", "REFUNDED"].includes(o.data.payment_status) &&
          ["SHIPPED", "DELIVERED", "COMPLETED", "DISPUTED", "REFUNDED"].includes(o.data.status),
        canRestock: o.data.stock_reservation_confirmed && !o.data.stock_released_at,
      },
      { headers },
    );
  } catch {
    return apiErrorResponse("INTERNAL_ERROR", "No pudimos consultar la operación", 500);
  }
}
export async function POST(request: Request) {
  const a = await requireStoreAccess(request, "orders.read");
  if (!a.ok) return apiErrorResponse(a.code, "Acceso requerido", a.status);
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return apiErrorResponse("FORBIDDEN", "Solicitud no permitida", 403);
  let b;
  try {
    b = parseOperation(await readPublicJson(request));
  } catch (e) {
    return publicRequestError(e) ?? apiErrorResponse("VALIDATION_ERROR", "Datos inválidos", 400);
  }
  if (!b) return apiErrorResponse("VALIDATION_ERROR", "Revisa los datos y el motivo", 400);
  if (
    !a.value.isOwner &&
    !a.value.permissions.includes(b.action === "dispatch" ? "orders.dispatch" : "returns.manage")
  )
    return apiErrorResponse("FORBIDDEN", "No tienes permiso para esta operación", 403);
  try {
    const db = getSupabaseAdmin();
    // Verify order ownership even for case transitions, before resolving the private case.
    const o = await db
      .from("orders")
      .select("id")
      .eq("id", b.orderId)
      .eq("seller_id", a.value.id)
      .maybeSingle();
    if (o.error) throw o.error;
    if (!o.data) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    let result;
    if (b.action === "dispatch")
      result = await db.rpc("save_local_dispatch", {
        p_seller: a.value.id,
        p_actor: a.value.actorUserId,
        p_order: b.orderId,
        p_revision: b.revision,
        p_responsible: b.responsible,
        p_planned: b.plannedAt,
        p_note: b.note,
        p_out: b.out,
      });
    else if (b.action === "request")
      result = await db.rpc("create_return_case", {
        p_seller: a.value.id,
        p_actor: a.value.actorUserId,
        p_order: b.orderId,
        p_item: b.itemId,
        p_client: b.clientId,
        p_kind: b.kind,
        p_quantity: b.quantity,
        p_reason: b.reason,
      });
    else {
      const c = await db
        .from("order_return_cases")
        .select("id")
        .eq("id", b.caseId)
        .eq("order_id", b.orderId)
        .eq("seller_id", a.value.id)
        .maybeSingle();
      if (c.error) throw c.error;
      if (!c.data) return apiErrorResponse("NOT_FOUND", "Caso no disponible", 404);
      result = await db.rpc("transition_return_case", {
        p_seller: a.value.id,
        p_actor: a.value.actorUserId,
        p_case: b.caseId,
        p_revision: b.revision,
        p_state: b.state,
        p_inspection: b.inspection,
        p_restock: b.restock,
      });
    }
    if (result.error || result.data === null)
      return apiErrorResponse(
        "CONFLICT",
        "No se aplicó el cambio. Revisa el estado actual, la cantidad y la recepción física antes de reintentar.",
        409,
      );
    return NextResponse.json({ result: result.data }, { headers });
  } catch {
    return apiErrorResponse("INTERNAL_ERROR", "No pudimos guardar. Tu borrador se conserva.", 500);
  }
}
