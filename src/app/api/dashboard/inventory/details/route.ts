import { NextResponse } from "next/server";
import { requireSeller } from "@/lib/authz";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
import { financeUuid } from "@/domain/financeLedger";
import { parseBusinessDetails } from "@/domain/productBusinessDetails";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const seller = await requireSeller();
  if (!seller.ok) return apiErrorResponse(seller.code, "Acceso requerido", seller.status);
  const id = new URL(request.url).searchParams.get("productId");
  if (!id || !financeUuid.test(id))
    return apiErrorResponse("VALIDATION_ERROR", "Producto inválido", 400);
  try {
    const db = getSupabaseAdmin();
    const product = await db
      .from("products")
      .select("id")
      .eq("id", id)
      .eq("seller_id", seller.value.id)
      .maybeSingle();
    if (product.error) throw product.error;
    if (!product.data) return apiErrorResponse("NOT_FOUND", "Producto no disponible", 404);
    const [details, history] = await Promise.all([
      db
        .from("product_business_details")
        .select("sku,unit_cost,condition,low_stock_threshold,provenance,revision,import_batch_id")
        .eq("seller_id", seller.value.id)
        .eq("product_id", id)
        .maybeSingle(),
      db
        .from("product_business_history")
        .select("id,revision,created_at,before_data,after_data")
        .eq("seller_id", seller.value.id)
        .eq("product_id", id)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(10),
    ]);
    if (details.error || history.error) throw Error("Private details unavailable");
    return NextResponse.json({ details: details.data, history: history.data ?? [] }, { headers });
  } catch {
    return apiErrorResponse(
      "INTERNAL_ERROR",
      "No pudimos consultar los datos privados de este producto",
      500,
    );
  }
}
export async function POST(request: Request) {
  const seller = await requireSeller();
  if (!seller.ok) return apiErrorResponse(seller.code, "Acceso requerido", seller.status);
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return apiErrorResponse("FORBIDDEN", "Solicitud no permitida", 403);
  let body;
  try {
    body = parseBusinessDetails(await readPublicJson(request));
  } catch (e) {
    return publicRequestError(e) ?? apiErrorResponse("VALIDATION_ERROR", "Datos inválidos", 400);
  }
  if (!body)
    return apiErrorResponse(
      "VALIDATION_ERROR",
      "Revisa SKU, costo, condición, procedencia y alerta de existencias",
      400,
    );
  try {
    const { data, error } = await getSupabaseAdmin().rpc("save_product_business_details", {
      p_seller: seller.value.id,
      p_actor: seller.value.userId,
      p_client: body.clientId,
      p_product: body.productId,
      p_revision: body.revision,
      p_values: body.values,
    });
    if (error) {
      if (error.code === "23505")
        return apiErrorResponse(
          "CONFLICT",
          "Ese SKU ya pertenece a otro producto de tu tienda. Elige una clave diferente.",
          409,
        );
      throw error;
    }
    if (data === null)
      return apiErrorResponse(
        "CONFLICT",
        "Los datos cambiaron en otra ventana o el producto no está disponible. Recarga antes de guardar; conserva tu borrador.",
        409,
      );
    return NextResponse.json({ revision: data }, { headers });
  } catch {
    return apiErrorResponse(
      "INTERNAL_ERROR",
      "No pudimos confirmar el guardado. Reintenta con los mismos datos.",
      500,
    );
  }
}
