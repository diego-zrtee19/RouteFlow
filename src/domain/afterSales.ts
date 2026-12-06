import { financeUuid } from "./financeLedger";
export const returnStates: Record<string, string> = {
  REQUESTED: "Solicitud recibida",
  APPROVED: "Esperando devolución",
  RECEIVED: "Producto recibido por el vendedor",
  CLOSED: "Caso cerrado",
  REJECTED: "Solicitud no autorizada",
};
export interface AfterSaleCase {
  id: string;
  order_item_id: string;
  kind: "return" | "exchange";
  quantity: number;
  reason: string;
  state: string;
  revision: number;
  requested_by: string;
  return_method: string | null;
  return_instructions: string;
  buyer_update: string;
  created_at: string;
  updated_at: string;
}
export interface AfterSalesView {
  cases: AfterSaleCase[];
  canRequest: boolean;
  items: { id: string; title: string; quantity: number }[];
}
export function parseBuyerReturn(b: Record<string, unknown>) {
  if (
    typeof b.itemId !== "string" ||
    !financeUuid.test(b.itemId) ||
    typeof b.clientId !== "string" ||
    !financeUuid.test(b.clientId) ||
    (b.kind !== "return" && b.kind !== "exchange") ||
    typeof b.quantity !== "number" ||
    !Number.isInteger(b.quantity) ||
    b.quantity < 1 ||
    b.quantity > 10000 ||
    typeof b.reason !== "string" ||
    b.reason.trim().length < 3 ||
    b.reason.trim().length > 1000
  )
    return null;
  return {
    itemId: b.itemId,
    clientId: b.clientId,
    kind: b.kind,
    quantity: b.quantity,
    reason: b.reason.trim(),
  };
}
/** Explicit allowlist: never publish inspection notes, costs, credentials or internal activity. */
export function buyerCase(row: AfterSaleCase): AfterSaleCase {
  return {
    id: row.id,
    order_item_id: row.order_item_id,
    kind: row.kind,
    quantity: row.quantity,
    reason: row.reason,
    state: row.state,
    revision: row.revision,
    requested_by: row.requested_by,
    return_method: row.return_method,
    return_instructions: row.return_instructions,
    buyer_update: row.buyer_update,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
