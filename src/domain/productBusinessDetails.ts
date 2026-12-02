import { financeUuid } from "./financeLedger";
export type BusinessDetails = {
  sku: string;
  unit_cost: number | null;
  condition: string;
  low_stock_threshold: number;
  provenance: string;
  revision: number;
  import_batch_id: string | null;
};
export type BusinessHistory = {
  id: number;
  revision: number;
  created_at: string;
  before_data: Record<string, unknown> | null;
  after_data: Record<string, unknown>;
};
export const conditionLabels: Record<string, string> = {
  new: "Nuevo",
  used: "Usado",
  refurbished: "Reacondicionado",
  unspecified: "Sin especificar",
};
export function parseBusinessDetails(body: Record<string, unknown>) {
  if (
    typeof body.productId !== "string" ||
    !financeUuid.test(body.productId) ||
    typeof body.clientId !== "string" ||
    !financeUuid.test(body.clientId) ||
    !Number.isSafeInteger(body.revision) ||
    Number(body.revision) < 0 ||
    typeof body.sku !== "string" ||
    !body.sku.trim() ||
    body.sku.trim().length > 64 ||
    body.sku.includes("\0") ||
    typeof body.condition !== "string" ||
    !Object.hasOwn(conditionLabels, body.condition) ||
    !Number.isSafeInteger(body.threshold) ||
    Number(body.threshold) < 0 ||
    Number(body.threshold) > 100000 ||
    typeof body.provenance !== "string" ||
    body.provenance.length > 1000 ||
    body.provenance.includes("\0") ||
    (body.unitCost !== null &&
      (typeof body.unitCost !== "number" ||
        !Number.isFinite(body.unitCost) ||
        body.unitCost < 0 ||
        body.unitCost > 500000 ||
        Math.abs(body.unitCost * 100 - Math.round(body.unitCost * 100)) > 0.00001))
  )
    return null;
  return {
    productId: body.productId,
    clientId: body.clientId,
    revision: Number(body.revision),
    values: {
      sku: body.sku.trim(),
      unitCost: body.unitCost as number | null,
      condition: body.condition,
      threshold: Number(body.threshold),
      provenance: body.provenance.trim(),
    },
  };
}
