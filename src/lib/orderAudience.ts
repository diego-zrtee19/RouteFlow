import { requireStoreAccess } from "@/lib/storeAccess";
import type { TeamPermission } from "@/domain/teamPermissions";
import { findOrderForBuyerIdentity, sameOriginBuyerAction } from "@/lib/buyerIdentity";
import {
  findOrderForBuyer,
  findOrderByStripeSessionForBuyer,
  findOrderForSeller,
} from "@/services/orderService";

/** A presented but invalid private credential never falls back to a different identity. */
export async function resolveOrderAudience(
  request: Request,
  id: string,
  permission: TeamPermission = "orders.read",
) {
  if (request.method !== "GET" && !sameOriginBuyerAction(request)) return null;
  if (request.headers.get("x-routeflow-audience") === "seller") {
    const access = await requireStoreAccess(request, permission);
    if (!access.ok) return null;
    const order = await findOrderForSeller(id, access.value);
    return order ? { order, audience: "seller" as const, access: access.value } : null;
  }
  const order = request.headers.has("x-buyer-token")
    ? await findOrderForBuyer(id, request.headers.get("x-buyer-token"))
    : request.headers.has("x-checkout-session-id")
      ? await findOrderByStripeSessionForBuyer(
          id,
          request.headers.get("x-checkout-session-id") ?? "",
        )
      : await findOrderForBuyerIdentity(id);
  return order ? { order, audience: "buyer" as const } : null;
}
