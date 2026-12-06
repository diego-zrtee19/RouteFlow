import { NextResponse } from "next/server";
import { resolveOrderAudience } from "@/lib/orderAudience";
import { apiErrorResponse } from "@/lib/apiResponse";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { financeUuid } from "@/domain/financeLedger";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!financeUuid.test(id)) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const a = await resolveOrderAudience(request, id);
    if (!a) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    if (new URL(request.url).searchParams.get("catalog") === "1") {
      if (
        a.audience !== "seller" ||
        (!a.access.isOwner && !a.access.permissions.includes("returns.manage"))
      )
        return apiErrorResponse("NOT_FOUND", "Catálogo no disponible", 404);
      const products = await getSupabaseAdmin()
        .from("products")
        .select(
          "id,title,stock,currency,delivery_options,product_variants(id,label,stock,is_active)",
        )
        .eq("seller_id", a.order.sellerId)
        .eq("is_active", true)
        .order("title")
        .limit(201);
      if (products.error) throw products.error;
      return NextResponse.json(
        {
          products: products.data?.slice(0, 200) ?? [],
          truncated: (products.data?.length ?? 0) > 200,
        },
        { headers },
      );
    }
    // Cost and PIN are never fetched for a seller or teammate.
    const result = await getSupabaseAdmin()
      .from("order_replacements")
      .select(
        `id,case_id,title,quantity,delivery_method,status,revision,created_at,delivered_at${a.audience === "buyer" ? ",delivery_pin" : ""}`,
      )
      .eq("order_id", id)
      .eq("seller_id", a.order.sellerId)
      .order("created_at");
    if (result.error) throw result.error;
    return NextResponse.json({ replacements: result.data ?? [] }, { headers });
  } catch {
    return apiErrorResponse("INTERNAL_ERROR", "No pudimos consultar los reemplazos", 500);
  }
}
export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!financeUuid.test(id)) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const b = await readPublicJson(request, 4096);
    if (!["reserve", "cancel", "complete"].includes(String(b.action)))
      return apiErrorResponse("VALIDATION_ERROR", "Acción inválida", 400);
    const a = await resolveOrderAudience(
      request,
      id,
      b.action === "complete" ? "orders.dispatch" : "returns.manage",
    );
    if (!a || a.audience !== "seller")
      return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const db = getSupabaseAdmin();
    let result;
    if (b.action === "reserve") {
      if (
        typeof b.caseId !== "string" ||
        !financeUuid.test(b.caseId) ||
        typeof b.productId !== "string" ||
        !financeUuid.test(b.productId) ||
        typeof b.clientId !== "string" ||
        !financeUuid.test(b.clientId) ||
        (b.variantId !== null &&
          (typeof b.variantId !== "string" || !financeUuid.test(b.variantId))) ||
        !["meetup", "shipping"].includes(String(b.method))
      )
        return apiErrorResponse("VALIDATION_ERROR", "Revisa artículo y entrega", 400);
      const c = await db
        .from("order_return_cases")
        .select("id")
        .eq("id", b.caseId)
        .eq("order_id", id)
        .eq("seller_id", a.order.sellerId)
        .maybeSingle();
      if (c.error) throw c.error;
      if (!c.data) return apiErrorResponse("NOT_FOUND", "Caso no disponible", 404);
      result = await db.rpc("prepare_order_replacement", {
        p_seller: a.order.sellerId,
        p_actor: a.access.actorUserId,
        p_case: b.caseId,
        p_product: b.productId,
        p_variant: b.variantId,
        p_method: b.method,
        p_client: b.clientId,
      });
    } else {
      if (
        typeof b.replacementId !== "string" ||
        !financeUuid.test(b.replacementId) ||
        !Number.isSafeInteger(b.revision) ||
        Number(b.revision) < 1 ||
        (b.action === "complete" && (typeof b.pin !== "string" || !/^\d{6}$/.test(b.pin)))
      )
        return apiErrorResponse(
          "VALIDATION_ERROR",
          "Revisa el reemplazo y el NIP de seis dígitos",
          400,
        );
      const r = await db
        .from("order_replacements")
        .select("id")
        .eq("id", b.replacementId)
        .eq("order_id", id)
        .eq("seller_id", a.order.sellerId)
        .maybeSingle();
      if (r.error) throw r.error;
      if (!r.data) return apiErrorResponse("NOT_FOUND", "Reemplazo no disponible", 404);
      result = await db.rpc("change_order_replacement", {
        p_seller: a.order.sellerId,
        p_actor: a.access.actorUserId,
        p_replacement: b.replacementId,
        p_revision: b.revision,
        p_action: b.action,
        p_pin: b.action === "complete" ? b.pin : null,
      });
    }
    if (result.error || !result.data || result.data.success === false)
      return apiErrorResponse(
        "CONFLICT",
        "No se aplicó. Revisa el estado, inventario y NIP. Cinco NIP incorrectos bloquean los intentos por quince minutos.",
        409,
      );
    return NextResponse.json({ result: result.data }, { headers });
  } catch (e) {
    return (
      publicRequestError(e) ??
      apiErrorResponse("INTERNAL_ERROR", "No pudimos guardar el reemplazo", 500)
    );
  }
}
