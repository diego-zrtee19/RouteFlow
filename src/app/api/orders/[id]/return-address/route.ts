import { NextResponse } from "next/server";
import { resolveOrderAudience } from "@/lib/orderAudience";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
import { financeUuid } from "@/domain/financeLedger";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
type Context = { params: Promise<{ id: string }> };
export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!financeUuid.test(id)) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const a = await resolveOrderAudience(request, id);
    if (!a || a.audience !== "buyer")
      return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const b = await readPublicJson(request, 4096),
      keys = ["name", "phone", "street", "city", "state", "postalCode", "country"];
    if (
      typeof b.caseId !== "string" ||
      !financeUuid.test(b.caseId) ||
      !b.address ||
      typeof b.address !== "object" ||
      Array.isArray(b.address)
    )
      return apiErrorResponse("VALIDATION_ERROR", "Revisa tu dirección de devolución", 400);
    const v = b.address as Record<string, unknown>;
    if (
      keys.some(
        (k) => typeof v[k] !== "string" || !String(v[k]).trim() || String(v[k]).length > 200,
      ) ||
      !/^[A-Z]{2}$/.test(String(v.country))
    )
      return apiErrorResponse(
        "VALIDATION_ERROR",
        "Completa la dirección y el país con dos letras, por ejemplo MX",
        400,
      );
    const address = Object.fromEntries(keys.map((k) => [k, String(v[k]).trim()]));
    const r = await getSupabaseAdmin().rpc("save_return_address", {
      p_order: id,
      p_case: b.caseId,
      p_address: address,
    });
    if (r.error || r.data === null)
      return apiErrorResponse(
        "CONFLICT",
        "No se cambió la dirección. Si ya existe una guía, debe revisarla el vendedor.",
        409,
      );
    return NextResponse.json({ revision: r.data }, { headers });
  } catch (e) {
    return (
      publicRequestError(e) ??
      apiErrorResponse("INTERNAL_ERROR", "No pudimos guardar la dirección", 500)
    );
  }
}
