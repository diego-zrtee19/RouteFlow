import { expect, it } from "vitest";
import {
  financialReport,
  orderFinancialResult,
  type ReportOrder,
  type ReportExpense,
} from "@/domain/financialReport";
const sale = (): ReportOrder => ({
  id: "o",
  order_number: "RF-TEST",
  amount: 200,
  platform_fee: 10,
  refunded_amount: 0,
  currency: "MXN",
  cost: {
    complete: true,
    total_cost: 60,
    lines: [{ orderItemId: "i", productId: "p", quantity: 2, unitCost: 30, currency: "MXN" }],
  },
  items: [{ id: "i", product_id: "p", variant_id: null }],
  returns: [],
});
it("counts delivered replacements as merchandise consumption, never a new sale", () => {
  const o = sale();
  o.returns = [{ order_item_id: "i", quantity: 1, state: "RECEIVED", restocked: true }];
  o.replacements = [{ quantity: 1, unit_cost: 40, currency: "MXN", status: "DELIVERED" }];
  expect(orderFinancialResult(o, [])).toMatchObject({ paid: 200, merchandise: 70, result: 120 });
  o.replacements[0].status = "READY";
  expect(orderFinancialResult(o, []).result).toBeNull();
  o.replacements[0].status = "CANCELLED";
  expect(orderFinancialResult(o, []).merchandise).toBe(30);
});
it("uses the frozen merchandise cost and does not guess a Stripe fee", () => {
  expect(orderFinancialResult(sale(), [])).toMatchObject({
    available: 190,
    merchandise: 60,
    result: 130,
  });
});
it("does not deduct inventory purchases twice and separates actual linked delivery expenses", () => {
  const e: ReportExpense[] = [
    { order_id: "o", amount: 60, currency: "MXN", category: "merchandise_purchase" },
    { order_id: "o", amount: 20, currency: "MXN", category: "shipping" },
  ];
  expect(orderFinancialResult(sale(), e)).toMatchObject({ expenses: 20, result: 110 });
});
it("keeps unknown historical cost and uncategorized expenses visibly incomplete", () => {
  expect(orderFinancialResult({ ...sale(), cost: null }, []).result).toBeNull();
  expect(
    orderFinancialResult(sale(), [{ order_id: "o", amount: 10, currency: "MXN", category: null }])
      .result,
  ).toBeNull();
});
it("credits only inspected merchandise that was actually restocked, even on a full refund", () => {
  const o = sale();
  o.refunded_amount = 200;
  expect(orderFinancialResult(o, [])).toMatchObject({ available: 0, merchandise: 60, result: -60 });
  o.returns = [{ order_item_id: "i", quantity: 1, state: "RECEIVED", restocked: true }];
  expect(orderFinancialResult(o, [])).toMatchObject({ merchandise: 30, restored: 30, result: -30 });
  o.returns[0].restocked = false;
  expect(orderFinancialResult(o, []).result).toBe(-60);
});
it("keeps currencies separate and subtracts overhead only once", () => {
  const report = financialReport(
    [
      sale(),
      {
        ...sale(),
        id: "usd",
        currency: "USD",
        cost: { ...sale().cost!, lines: [], total_cost: 50 },
      },
    ],
    [{ order_id: null, amount: 10, currency: "MXN", category: "other" }],
  );
  expect(report.totals.find((t) => t.currency === "MXN")).toMatchObject({
    result: 120,
    overhead: 10,
  });
  expect(report.totals.find((t) => t.currency === "USD")).toMatchObject({
    result: 140,
    overhead: 0,
  });
});
it("never presents a partial query or unclassified overhead as a complete period result", () => {
  expect(financialReport([sale()], [], true).totals[0].result).toBeNull();
  expect(
    financialReport([sale()], [{ order_id: null, amount: 1, currency: "MXN", category: null }])
      .totals[0],
  ).toMatchObject({ result: null, unknownExpenses: 1 });
});
