const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export const operationId = (v: unknown): v is string => typeof v === "string" && uuid.test(v);
const text = (v: unknown, max: number, required = true): v is string =>
  typeof v === "string" && v.trim().length <= max && (!required || v.trim().length > 0);
const revision = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
export type Operation =
  | {
      action: "dispatch";
      orderId: string;
      revision: number;
      responsible: string;
      plannedAt: string;
      note: string;
      out: boolean;
    }
  | {
      action: "request";
      orderId: string;
      itemId: string;
      clientId: string;
      kind: "return" | "exchange";
      quantity: number;
      reason: string;
    }
  | {
      action: "transition";
      orderId: string;
      caseId: string;
      revision: number;
      state: "APPROVED" | "REJECTED" | "RECEIVED" | "CLOSED";
      inspection: string;
      restock: boolean;
    };
export function parseOperation(value: unknown): Operation | null {
  if (!value || typeof value !== "object") return null;
  const b = value as Record<string, unknown>;
  if (!operationId(b.orderId)) return null;
  if (
    b.action === "dispatch" &&
    revision(b.revision) &&
    text(b.responsible, 120) &&
    text(b.note, 1000, false) &&
    typeof b.plannedAt === "string" &&
    Number.isFinite(Date.parse(b.plannedAt)) &&
    typeof b.out === "boolean"
  )
    return {
      action: b.action,
      orderId: b.orderId,
      revision: b.revision,
      responsible: b.responsible.trim(),
      note: b.note.trim(),
      plannedAt: new Date(b.plannedAt).toISOString(),
      out: b.out,
    };
  if (
    b.action === "request" &&
    operationId(b.itemId) &&
    operationId(b.clientId) &&
    (b.kind === "return" || b.kind === "exchange") &&
    Number.isSafeInteger(b.quantity) &&
    Number(b.quantity) > 0 &&
    Number(b.quantity) <= 10000 &&
    text(b.reason, 1000)
  )
    return {
      action: b.action,
      orderId: b.orderId,
      itemId: b.itemId,
      clientId: b.clientId,
      kind: b.kind,
      quantity: Number(b.quantity),
      reason: b.reason.trim(),
    };
  if (
    b.action === "transition" &&
    operationId(b.caseId) &&
    revision(b.revision) &&
    ["APPROVED", "REJECTED", "RECEIVED", "CLOSED"].includes(String(b.state)) &&
    text(b.inspection, 1000) &&
    typeof b.restock === "boolean"
  )
    return {
      action: b.action,
      orderId: b.orderId,
      caseId: b.caseId,
      revision: b.revision,
      state: b.state as "APPROVED" | "REJECTED" | "RECEIVED" | "CLOSED",
      inspection: b.inspection.trim(),
      restock: b.restock,
    };
  return null;
}
