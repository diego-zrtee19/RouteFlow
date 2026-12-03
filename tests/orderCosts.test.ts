import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ owner: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireSeller: m.owner }));
vi.mock("@/lib/supabaseAdmin", () => ({ getSupabaseAdmin: () => ({ from: m.from }) }));
import { GET } from "@/app/api/dashboard/order-costs/route";
beforeEach(() => vi.resetAllMocks());
it("rejects unauthenticated access before querying private costs", async () => {
  m.owner.mockResolvedValue({ ok: false, status: 401, code: "UNAUTHENTICATED" });
  expect((await GET()).status).toBe(401);
  expect(m.from).not.toHaveBeenCalled();
});
it("scopes costs to the owner and preserves unknown cost instead of showing zero", async () => {
  m.owner.mockResolvedValue({ ok: true, value: { id: "seller-from-session" } });
  const q = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({
      error: null,
      data: [
        {
          id: "a",
          amount: 200,
          platform_fee: 10,
          currency: "MXN",
          payment_status: "SUCCEEDED",
          order_merchandise_costs: { complete: false, total_cost: null },
        },
        {
          id: "b",
          amount: 100,
          platform_fee: 5,
          currency: "MXN",
          payment_status: "REFUNDED",
          order_merchandise_costs: [{ complete: true, total_cost: 0 }],
        },
        {
          id: "c",
          amount: 200,
          platform_fee: 10,
          refunded_amount: 20,
          currency: "MXN",
          payment_status: "SUCCEEDED",
          order_merchandise_costs: [{ complete: true, total_cost: 60 }],
        },
      ],
    }),
  };
  m.from.mockReturnValue(q);
  const r = await GET();
  expect(q.eq).toHaveBeenCalledWith("seller_id", "seller-from-session");
  expect(q.in).toHaveBeenCalledWith("payment_status", ["SUCCEEDED", "REFUNDED"]);
  expect(r.headers.get("cache-control")).toBe("private, no-store");
  const d = await r.json();
  expect(d.orders[0].cost).toBeNull();
  expect(d.orders[1]).toMatchObject({ cost: 0, refunded: true });
  expect(d.orders[2]).toMatchObject({ cost: 60, refunded: true });
});
it("returns a retryable error without database details", async () => {
  m.owner.mockResolvedValue({ ok: true, value: { id: "seller" } });
  m.from.mockImplementation(() => {
    throw Error("private database detail");
  });
  const r = await GET();
  expect(r.status).toBe(500);
  expect(await r.text()).not.toContain("private database detail");
});
