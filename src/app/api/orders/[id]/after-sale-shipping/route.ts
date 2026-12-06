import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { resolveOrderAudience } from "@/lib/orderAudience";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { apiErrorResponse } from "@/lib/apiResponse";
import { financeUuid } from "@/domain/financeLedger";
import { readPublicJson, publicRequestError } from "@/lib/publicRequestGuard";
import {
  afterSaleShippingInput,
  quoteAfterSale,
  createAfterSaleLabel,
} from "@/services/afterSaleShipping";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
type Context = { params: Promise<{ id: string }> };
export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!financeUuid.test(id)) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const a = await resolveOrderAudience(request, id);
    if (!a) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const db = getSupabaseAdmin(),
      jobId = new URL(request.url).searchParams.get("label");
    if (jobId) {
      if (!financeUuid.test(jobId))
        return apiErrorResponse("NOT_FOUND", "Etiqueta no disponible", 404);
      const job = await db
        .from("after_sale_shipments")
        .select("label_path,entity_type")
        .eq("id", jobId)
        .eq("order_id", id)
        .eq("seller_id", a.order.sellerId)
        .eq("state", "CREATED")
        .maybeSingle();
      if (job.error) throw job.error;
      if (!job.data?.label_path || (a.audience === "buyer" && job.data.entity_type !== "return"))
        return apiErrorResponse("NOT_FOUND", "Etiqueta no disponible", 404);
      const file = await db.storage.from("shipping-labels").download(job.data.label_path);
      if (file.error || !file.data)
        return apiErrorResponse("NOT_FOUND", "Etiqueta no disponible", 404);
      return new Response(await file.data.arrayBuffer(), {
        headers: {
          ...headers,
          "Content-Type": "application/pdf",
          "Content-Disposition": 'attachment; filename="routeflow-guia.pdf"',
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    const jobs = await db
      .from("after_sale_shipments")
      .select(
        "id,entity_type,entity_id,state,service_code,tracking_number,tracking_status,tracking_checked_at,label_path",
      )
      .eq("order_id", id)
      .eq("seller_id", a.order.sellerId);
    if (jobs.error) throw jobs.error;
    return NextResponse.json(
      {
        shipments: (jobs.data ?? []).map(({ label_path, ...job }) => ({
          ...job,
          hasLabel:
            !!label_path &&
            job.state === "CREATED" &&
            (a.audience === "seller" || job.entity_type === "return"),
        })),
      },
      { headers },
    );
  } catch {
    return apiErrorResponse("INTERNAL_ERROR", "No pudimos consultar los envíos de posventa", 500);
  }
}
export async function POST(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!financeUuid.test(id)) return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const b = await readPublicJson(request, 4096);
    if (
      !["return", "replacement"].includes(String(b.type)) ||
      typeof b.entityId !== "string" ||
      !financeUuid.test(b.entityId) ||
      !["quote", "create"].includes(String(b.action))
    )
      return apiErrorResponse("VALIDATION_ERROR", "Operación inválida", 400);
    const a = await resolveOrderAudience(
      request,
      id,
      b.type === "return" ? "returns.manage" : "orders.dispatch",
    );
    if (!a || a.audience !== "seller")
      return apiErrorResponse("NOT_FOUND", "Pedido no disponible", 404);
    const kind = b.type as "return" | "replacement",
      input = await afterSaleShippingInput(a.order, a.access, kind, b.entityId);
    const fingerprint = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    if (b.action === "quote")
      return NextResponse.json(
        {
          rates: await quoteAfterSale(input),
          testMode: true,
          fingerprint,
          package: input.packageDetails,
          route: {
            origin: `${input.sender.city}, ${input.sender.postalCode}`,
            destination: `${input.recipient.city}, ${input.recipient.postalCode}`,
          },
        },
        { headers },
      );
    if (
      typeof b.serviceCode !== "string" ||
      !/^[A-Z0-9_]{2,100}$/.test(b.serviceCode) ||
      b.confirmPackage !== true
    )
      return apiErrorResponse(
        "VALIDATION_ERROR",
        "Selecciona el servicio y confirma los datos del paquete",
        400,
      );
    input.serviceCode = b.serviceCode;
    if (b.fingerprint !== fingerprint) {
      const existing = await getSupabaseAdmin()
        .from("after_sale_shipments")
        .select("id")
        .eq("order_id", id)
        .eq("seller_id", a.order.sellerId)
        .eq("entity_type", kind)
        .eq("entity_id", b.entityId)
        .eq("service_code", b.serviceCode)
        .eq("state", "CREATED")
        .maybeSingle();
      if (existing.error) throw existing.error;
      if (!existing.data)
        return apiErrorResponse(
          "CONFLICT",
          "Los datos del paquete o la dirección cambiaron. Cotiza nuevamente antes de generar.",
          409,
        );
    }
    return NextResponse.json(
      {
        shipment: await createAfterSaleLabel(a.order, a.access, kind, b.entityId, input),
        testMode: true,
      },
      { headers },
    );
  } catch (e) {
    return (
      publicRequestError(e) ??
      apiErrorResponse(
        "INTERNAL_ERROR",
        "No pudimos consultar FedEx. No generes otro envío sin revisar el estado.",
        500,
      )
    );
  }
}
