import { NextResponse } from "next/server";
import { requireSeller } from "@/lib/authz";
import { apiErrorResponse } from "@/lib/apiResponse";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
import { financeUuid } from "@/domain/financeLedger";
import { reconcileProcessorCost } from "@/services/processorCostService";
export async function POST(request: Request) {
  const a = await requireSeller();
  if (!a.ok) return apiErrorResponse(a.code, "Acceso requerido", a.status);
  if (request.headers.get("origin") !== new URL(request.url).origin)
    return apiErrorResponse("FORBIDDEN", "Solicitud no permitida", 403);
  try {
    const b = await readPublicJson(request);
    if (typeof b.orderId !== "string" || !financeUuid.test(b.orderId))
      return apiErrorResponse("VALIDATION_ERROR", "Pedido inválido", 400);
    const cost = await reconcileProcessorCost(b.orderId, a.value.id, a.value.userId);
    return NextResponse.json(cost, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    return (
      publicRequestError(e) ??
      apiErrorResponse(
        "CONFLICT",
        "No se pudo conciliar el cargo: revisa el pago, la cuenta y si Stripe ya publicó su costo. No se inventó una tarifa.",
        409,
      )
    );
  }
}
