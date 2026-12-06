import { randomUUID } from "node:crypto";
import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { ShippingRegistry } from "@/providers/shipping";
import type { CreateShipmentInput, ShipmentResult } from "@/providers/shipping/types";
import type { Order, Address } from "@/domain/types";
import type { StoreAccess } from "@/lib/storeAccess";
import { AppError } from "@/lib/errors";
type Kind = "return" | "replacement";
function address(value: Address | null | undefined): CreateShipmentInput["sender"] {
  if (
    !value ||
    [
      value.fullName,
      value.phone,
      value.street,
      value.city,
      value.state,
      value.postalCode,
      value.country,
    ].some((v) => typeof v !== "string" || !v.trim())
  )
    throw new AppError(
      "VALIDATION_ERROR",
      "Completa la dirección y teléfono de origen y destino antes de generar la guía.",
      400,
    );
  return {
    name: value.fullName,
    phone: value.phone,
    street: value.street,
    city: value.city,
    state: value.state,
    postalCode: value.postalCode,
    country: value.country,
  };
}
/** A distinct durable claim for the physical return/replacement; never changes payment or original shipment. */
export async function afterSaleShippingInput(
  order: Order,
  access: StoreAccess,
  kind: Kind,
  entityId: string,
) {
  const db = getSupabaseAdmin();
  const entity = await db
    .from(kind === "return" ? "order_return_cases" : "order_replacements")
    .select(
      kind === "return"
        ? "order_item_id,quantity,state,return_method,return_address"
        : "product_id,quantity,status,delivery_method,title",
    )
    .eq("id", entityId)
    .eq("order_id", order.id)
    .eq("seller_id", access.id)
    .maybeSingle();
  if (entity.error || !entity.data) throw new AppError("NOT_FOUND", "Operación no disponible", 404);
  const e = entity.data as unknown as {
    product_id?: string;
    order_item_id?: string;
    quantity: number;
    state?: string;
    status?: string;
    return_method?: string;
    delivery_method?: string;
    return_address?: Record<string, string>;
  };
  if (
    kind === "return"
      ? e.state !== "APPROVED" || e.return_method !== "shipping"
      : !["READY", "IN_TRANSIT"].includes(e.status ?? "") || e.delivery_method !== "shipping"
  )
    throw new AppError(
      "CONFLICT",
      "Revisa la aprobación y la forma de entrega antes de cotizar.",
      409,
    );
  const productId = e.product_id ?? order.items.find((i) => i.id === e.order_item_id)?.productId;
  const product = await db
    .from("products")
    .select("weight_kg,package_dimensions,title")
    .eq("id", productId ?? "")
    .eq("seller_id", access.id)
    .maybeSingle();
  const weight = Number(product.data?.weight_kg) * e.quantity,
    dimensions = product.data?.package_dimensions;
  if (
    product.error ||
    !product.data ||
    !Number.isFinite(weight) ||
    weight <= 0 ||
    weight > 1000 ||
    !dimensions ||
    [dimensions.length, dimensions.width, dimensions.height].some(
      (v: unknown) => typeof v !== "number" || !Number.isFinite(v) || v <= 0,
    )
  )
    throw new AppError(
      "VALIDATION_ERROR",
      "Configura el peso y dimensiones del paquete en el producto. Confirma que corresponden al paquete completo.",
      400,
    );
  const store = address(access.shipFromAddress),
    buyer = address(
      e.return_address
        ? {
            fullName: e.return_address.name,
            phone: e.return_address.phone,
            street: e.return_address.street,
            city: e.return_address.city,
            state: e.return_address.state,
            postalCode: e.return_address.postalCode,
            country: e.return_address.country,
          }
        : order.shippingAddress,
    );
  return {
    orderId: order.id,
    orderNumber: `${order.orderNumber}-${kind}`,
    serviceCode: "",
    sender: kind === "return" ? buyer : store,
    recipient: kind === "return" ? store : buyer,
    packageDetails: {
      weightKg: weight,
      dimensions,
      description: `${product.data.title} x${e.quantity}`.slice(0, 200),
    },
  } satisfies CreateShipmentInput;
}
function provider() {
  const p = ShippingRegistry.getProvider("FEDEX") as ReturnType<
    typeof ShippingRegistry.getProvider
  > & { isTestMode?: () => boolean };
  // New after-sales shipping is enabled in sandbox only until its LIVE workflow is approved.
  if (!p.isConfigured() || !p.isTestMode?.())
    throw new AppError(
      "NOT_CONFIGURED",
      "La logística de cambios y devoluciones solo está habilitada en FedEx de prueba.",
      503,
    );
  return p;
}
export async function quoteAfterSale(input: CreateShipmentInput) {
  return provider().getRates({
    origin: input.sender,
    destination: input.recipient,
    weightKg: input.packageDetails?.weightKg,
    dimensions: input.packageDetails?.dimensions,
  });
}
export async function createAfterSaleLabel(
  order: Order,
  access: StoreAccess,
  kind: Kind,
  entityId: string,
  input: CreateShipmentInput,
) {
  const p = provider(),
    db = getSupabaseAdmin(),
    owner = randomUUID();
  const claim = await db.rpc("claim_after_sale_shipment", {
    p_seller: access.id,
    p_actor: access.actorUserId,
    p_type: kind,
    p_entity: entityId,
    p_owner: owner,
    p_service: input.serviceCode,
  });
  if (claim.error || !claim.data)
    throw new AppError(
      "CONFLICT",
      "No se pudo reservar la guía. Actualiza el caso antes de reintentar.",
      409,
    );
  const job = claim.data;
  let result: ShipmentResult;
  if (job.owner_token === owner) {
    try {
      result = await p.createShipment(input);
      if (!result.success || !result.trackingNumber || !result.labelBase64)
        throw Error("Incomplete carrier response");
    } catch {
      await db
        .from("after_sale_shipments")
        .update({ state: "UNKNOWN", updated_at: new Date().toISOString() })
        .eq("id", job.id)
        .eq("owner_token", owner);
      throw new AppError(
        "CONFLICT",
        "El resultado de FedEx necesita revisión. No se generará otra guía automáticamente.",
        409,
      );
    }
    const stored = await db
      .from("after_sale_shipments")
      .update({
        state: "CREATED",
        result,
        tracking_number: result.trackingNumber,
        tracking_status: "LABEL_CREATED",
        updated_at: new Date().toISOString(),
      })
      .eq("id", job.id)
      .eq("owner_token", owner);
    if (stored.error)
      throw new AppError(
        "CONFLICT",
        "FedEx creó la guía, pero no se guardó su resultado. Requiere revisión antes de volver a generar.",
        409,
      );
  } else if (job.state === "CREATED" && job.result?.success) result = job.result as ShipmentResult;
  else
    throw new AppError(
      "CONFLICT",
      "La guía está en proceso o necesita revisión. No se comprará otra guía.",
      409,
    );
  if (!result.labelBase64)
    throw new AppError(
      "CONFLICT",
      "La guía creada necesita recuperar su etiqueta con soporte.",
      409,
    );
  const path = `after-sales/${job.id}.pdf`,
    pdf = Buffer.from(result.labelBase64, "base64");
  if (pdf.length > 10_000_000 || pdf.subarray(0, 5).toString() !== "%PDF-")
    throw new AppError("CONFLICT", "El transportista no devolvió una etiqueta PDF válida.", 409);
  const uploaded = await db.storage
    .from("shipping-labels")
    .upload(path, pdf, { contentType: "application/pdf", upsert: true });
  if (uploaded.error)
    throw new AppError(
      "CONFLICT",
      "La guía ya existe. No se pudo guardar el PDF; reintenta para recuperar la misma etiqueta.",
      409,
    );
  const saved = await db.from("after_sale_shipments").update({ label_path: path }).eq("id", job.id);
  if (saved.error)
    throw new AppError(
      "CONFLICT",
      "La etiqueta necesita recuperar su vínculo. Reintenta sin crear otro envío.",
      409,
    );
  return { id: job.id, trackingNumber: result.trackingNumber };
}
export async function refreshAfterSaleTracking() {
  const db = getSupabaseAdmin(),
    owner = randomUUID();
  const jobs = await db.rpc("claim_after_sale_tracking", { p_owner: owner, p_limit: 3 });
  if (jobs.error) throw jobs.error;
  let refreshed = 0;
  const errors: string[] = [];
  for (const job of jobs.data ?? []) {
    try {
      const tracking = await provider().getTracking(job.tracking_number);
      const finished = await db.rpc("finish_after_sale_tracking", {
        p_job: job.id,
        p_owner: owner,
        p_status: tracking.status,
        p_events: tracking.events,
      });
      if (finished.error || !finished.data) throw Error("Lease expired");
      refreshed++;
    } catch {
      const release = await db
        .from("after_sale_shipments")
        .update({
          poll_owner: null,
          poll_until: null,
          next_tracking_at: new Date(Date.now() + 600000).toISOString(),
        })
        .eq("id", job.id)
        .eq("poll_owner", owner);
      errors.push(
        `after_sales_tracking:${job.id}:${release.error ? "release_failed" : "refresh_failed"}`,
      );
    }
  }
  return { refreshed, errors };
}
