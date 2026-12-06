import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ from: vi.fn(), retrieve: vi.fn(), upsert: vi.fn(), test: vi.fn() }));
vi.mock("@/lib/supabaseAdmin", () => ({ getSupabaseAdmin: () => ({ from: m.from }) }));
vi.mock("@/lib/stripe", () => ({
  isStripeTestMode: m.test,
  getStripe: () => ({ paymentIntents: { retrieve: m.retrieve } }),
}));
import { reconcileProcessorCost } from "@/services/processorCostService";
function intent() {
  return {
    id: "pi_test",
    metadata: { order_id: "order" },
    currency: "mxn",
    amount_received: 50000,
    latest_charge: {
      id: "ch_test",
      paid: true,
      livemode: false,
      currency: "mxn",
      amount: 50000,
      payment_intent: "pi_test",
      balance_transaction: { id: "txn_test", currency: "mxn", amount: 50000, fee: 2436 },
    },
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  m.test.mockReturnValue(true);
  m.upsert.mockResolvedValue({ error: null });
  m.from.mockImplementation((table: string) => {
    const q = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({
        data:
          table === "orders"
            ? { id: "order", amount: 500, currency: "MXN", payment_status: "SUCCEEDED" }
            : { payment_intent_id: "pi_test" },
        error: null,
      }),
      upsert: m.upsert,
    };
    return q;
  });
  m.retrieve.mockResolvedValue(intent());
});
it("records only the actual original processing fee, as paid by the platform", async () => {
  expect(await reconcileProcessorCost("order", "seller", "owner")).toEqual({
    fee: 24.36,
    currency: "MXN",
    payer: "platform",
    testMode: true,
  });
  expect(m.upsert.mock.calls[0][0]).toMatchObject({
    fee_minor: 2436,
    charged_amount_minor: 50000,
    payer: "platform",
    checked_by: "owner",
  });
});
it("refuses a foreign order, amount, currency or connected-account charge", async () => {
  for (const change of [
    { metadata: { order_id: "foreign" } },
    { amount_received: 1 },
    { currency: "usd" },
    { transfer_data: { destination: "acct_other" } },
    { on_behalf_of: "acct_other" },
  ]) {
    m.retrieve.mockResolvedValue({ ...intent(), ...change });
    await expect(reconcileProcessorCost("order", "seller", "owner")).rejects.toThrow(
      "PAYMENT_BINDING_MISMATCH",
    );
  }
  expect(m.upsert).not.toHaveBeenCalled();
});
it("does not turn a pending provider fee into a zero cost", async () => {
  const i = intent();
  i.latest_charge.balance_transaction = null as never;
  m.retrieve.mockResolvedValue(i);
  await expect(reconcileProcessorCost("order", "seller", "owner")).rejects.toThrow(
    "PROCESSOR_COST_PENDING",
  );
  expect(m.upsert).not.toHaveBeenCalled();
});
it("blocks LIVE reconciliation by default and rejects a mode mismatch", async () => {
  m.test.mockReturnValue(false);
  vi.stubEnv("ROUTEFLOW_FINANCE_LIVE_RECONCILIATION", "");
  await expect(reconcileProcessorCost("order", "seller", "owner")).rejects.toThrow(
    "LIVE_RECONCILIATION_DISABLED",
  );
  expect(m.from).not.toHaveBeenCalled();
  m.test.mockReturnValue(true);
  const i = intent();
  i.latest_charge.livemode = true;
  m.retrieve.mockResolvedValue(i);
  await expect(reconcileProcessorCost("order", "seller", "owner")).rejects.toThrow(
    "CHARGE_UNAVAILABLE",
  );
  expect(m.upsert).not.toHaveBeenCalled();
});
