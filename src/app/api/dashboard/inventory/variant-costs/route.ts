import { NextResponse } from "next/server";
import { requireSeller } from "@/lib/authz";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
import { financeUuid } from "@/domain/financeLedger";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: Request) {
  const a = await requireSeller();
  if (!a.ok) return apiErrorResponse(a.code, "Acceso requerido", a.status);
  const id = new URL(request.url).searchParams.get("productId") ?? "";
  if (!financeUuid.test(id)) return apiErrorResponse("VALIDATION_ERROR", "Producto inválido", 400);
  try {
    const db = getSupabaseAdmin();
    const product = await db
      .from("products")
      .select("id,currency")
      .eq("id", id)
      .eq("seller_id", a.value.id)
      .maybeSingle();
    if (product.error) throw product.error;
    if (!product.data) return apiErrorResponse("NOT_FOUND", "Producto no disponible", 404);
    const variants = await db
      .from("product_variants")
      .select("id,label,is_active")
      .eq("product_id", id)
      .order("label");
    if (variants.error) throw variants.error;
    const ids = (variants.data ?? []).map((v) => v.id);
    const costs = ids.length
      ? await db
          .from("variant_business_costs")
          .select("variant_id,unit_cost,revision")
          .eq("seller_id", a.value.id)
          .in("variant_id", ids)
      : { data: [], error: null };
    if (variants.error || costs.error) throw Error("Storage unavailable");
    return NextResponse.json(
      {
        currency: product.data.currency,
        variants: (variants.data ?? []).map((v) => {
          const cost = costs.data?.find((c) => c.variant_id === v.id);
          return {
            ...v,
            cost:
              cost?.unit_cost === null || cost?.unit_cost === undefined
                ? null
                : Number(cost.unit_cost),
            revision: cost?.revision ?? 0,
          };
        }),
      },
      { headers },
    );
  } catch {
    return apiErrorResponse("INTERNAL_ERROR", "No pudimos consultar los costos de variantes", 500);
  }
}
export async function POST(request: Request) {
  const a = await requireSeller();
  if (!a.ok) return apiErrorResponse(a.code, "Acceso requerido", a.status);
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return apiErrorResponse("FORBIDDEN", "Solicitud no permitida", 403);
  try {
    const b = await readPublicJson(request);
    if (
      typeof b.variantId !== "string" ||
      !financeUuid.test(b.variantId) ||
      typeof b.clientId !== "string" ||
      !financeUuid.test(b.clientId) ||
      !Number.isSafeInteger(b.revision) ||
      Number(b.revision) < 0 ||
      (b.cost !== null &&
        (typeof b.cost !== "number" ||
          !Number.isFinite(b.cost) ||
          b.cost < 0 ||
          b.cost > 500000 ||
          Math.abs(b.cost * 100 - Math.round(b.cost * 100)) > 0.00001))
    )
      return apiErrorResponse("VALIDATION_ERROR", "Revisa variante, costo y versión", 400);
    const { data, error } = await getSupabaseAdmin().rpc("set_variant_business_cost", {
      p_seller: a.value.id,
      p_actor: a.value.userId,
      p_variant: b.variantId,
      p_client: b.clientId,
      p_revision: b.revision,
      p_cost: b.cost,
    });
    if (error || data === null)
      return apiErrorResponse(
        "CONFLICT",
        "El costo cambió o la variante no está disponible. Actualiza antes de reintentar.",
        409,
      );
    return NextResponse.json({ revision: data }, { headers });
  } catch (e) {
    return (
      publicRequestError(e) ??
      apiErrorResponse("INTERNAL_ERROR", "No pudimos guardar el costo", 500)
    );
  }
}
