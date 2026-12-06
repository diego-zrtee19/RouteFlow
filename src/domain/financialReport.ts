import { orderMoney } from "./orderMoney";
export const expenseCategories = {
  merchandise_purchase: "Compra de inventario",
  shipping: "Envío o entrega pagados por mí",
  processing: "Procesamiento pagado por mí",
  tax: "Impuestos registrados",
  other: "Otros gastos",
} as const;
export type ExpenseCategory = keyof typeof expenseCategories;
export type ReportExpense = {
  order_id: string | null;
  amount: number;
  currency: string;
  category: ExpenseCategory | null;
};
export type CostLine = {
  orderItemId?: string | null;
  productId: string;
  variantId?: string | null;
  quantity: number;
  unitCost: number | null;
  currency: string;
};
export type ReportOrder = {
  id: string;
  order_number: string;
  amount: number;
  platform_fee: number;
  refunded_amount: number;
  currency: string;
  cost: { total_cost: number | null; complete: boolean; lines: CostLine[] } | null;
  items: { id: string; product_id: string; variant_id: string | null }[];
  returns: { order_item_id: string; quantity: number; state: string; restocked: boolean }[];
  replacements?: { quantity: number; unit_cost: number | null; currency: string; status: string }[];
};
const cents = (n: number) => Math.round(n * 100);
export function orderFinancialResult(o: ReportOrder, expenses: ReportExpense[]) {
  const issues: string[] = [];
  const money = orderMoney(
    Number(o.amount),
    Number(o.platform_fee),
    Number(o.refunded_amount),
    Number(o.amount),
  );
  let merchandise =
    o.cost?.complete && o.cost.total_cost !== null ? cents(Number(o.cost.total_cost)) : null;
  if (merchandise === null) issues.push("Costo histórico de mercancía incompleto");
  let restored = 0;
  for (const r of o.returns.filter(
    (r) => r.restocked && ["RECEIVED", "CLOSED"].includes(r.state),
  )) {
    const item = o.items.find((i) => i.id === r.order_item_id);
    let lines = o.cost?.lines.filter((l) => l.orderItemId === r.order_item_id) ?? [];
    if (!lines.length && item)
      lines =
        o.cost?.lines.filter(
          (l) =>
            l.productId === item.product_id &&
            !l.orderItemId &&
            (!l.variantId || l.variantId === item.variant_id),
        ) ?? [];
    const costs = new Set(
      lines
        .filter((l) => l.unitCost !== null && l.currency === o.currency)
        .map((l) => cents(Number(l.unitCost))),
    );
    if (
      !lines.length ||
      costs.size !== 1 ||
      lines.some((l) => l.unitCost === null || l.currency !== o.currency)
    )
      issues.push("No se pudo valorar la mercancía repuesta");
    else restored += [...costs][0] * r.quantity;
  }
  if (merchandise !== null) {
    if (restored > merchandise) issues.push("La reposición supera el costo capturado");
    else merchandise -= restored;
  }
  for (const r of o.replacements ?? []) {
    if (r.status === "CANCELLED") continue;
    if (r.status !== "DELIVERED") issues.push("Reemplazo pendiente de entrega");
    if (r.unit_cost === null || r.currency !== o.currency)
      issues.push("Costo del reemplazo incompleto");
    else if (merchandise !== null) merchandise += cents(Number(r.unit_cost)) * r.quantity;
  }
  let expense = 0;
  for (const e of expenses.filter((e) => e.order_id === o.id)) {
    if (e.currency !== o.currency) {
      issues.push("Gasto con moneda distinta");
      continue;
    }
    if (e.category === null) issues.push("Gasto pendiente de clasificar");
    if (e.category !== "merchandise_purchase") expense += cents(Number(e.amount));
  }
  return {
    id: o.id,
    number: o.order_number,
    currency: o.currency,
    paid: money.total,
    refunded: money.refunded,
    commission: money.retainedFee,
    available: money.sellerNet,
    merchandise: merchandise === null ? null : merchandise / 100,
    restored: restored / 100,
    expenses: expense / 100,
    result:
      issues.length || merchandise === null
        ? null
        : (cents(money.sellerNet) - merchandise - expense) / 100,
    issues: [...new Set(issues)],
  };
}
export function financialReport(
  orders: ReportOrder[],
  expenses: ReportExpense[],
  truncated = false,
) {
  const rows = orders.map((o) => orderFinancialResult(o, expenses));
  const codes = new Set([
    ...rows.map((r) => r.currency),
    ...expenses.filter((e) => e.order_id === null).map((e) => e.currency),
  ]);
  const totals = [...codes].sort().map((currency) => {
    const sales = rows.filter((r) => r.currency === currency),
      overhead = expenses.filter(
        (e) =>
          e.currency === currency && e.order_id === null && e.category !== "merchandise_purchase",
      );
    const unresolved = sales.filter((r) => r.result === null).length,
      unknownExpenses = overhead.filter((e) => e.category === null).length;
    const sum = (key: "paid" | "refunded" | "commission") =>
      sales.reduce((n, r) => n + cents(r[key]), 0) / 100;
    const knownSubtotal =
      sales.reduce((n, r) => n + (r.result === null ? 0 : cents(r.result)), 0) / 100;
    const overheadTotal = overhead.reduce((n, e) => n + cents(Number(e.amount)), 0) / 100;
    return {
      currency,
      sales: sales.length,
      paid: sum("paid"),
      refunded: sum("refunded"),
      commission: sum("commission"),
      knownSubtotal,
      overhead: overheadTotal,
      unresolved,
      unknownExpenses,
      result:
        truncated || unresolved || unknownExpenses
          ? null
          : Math.round((knownSubtotal - overheadTotal) * 100) / 100,
    };
  });
  return { rows, totals, truncated };
}
