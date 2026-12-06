import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ from: vi.fn(), count: 1001 as number | null }));
vi.mock("@/lib/authz", () => ({
  requireSeller: async () => ({ ok: true, value: { id: "store" } }),
}));
vi.mock("@/lib/supabaseAdmin", () => ({ getSupabaseAdmin: () => ({ from: m.from }) }));
import { GET } from "@/app/api/dashboard/financial-report/route";
beforeEach(() => {
  vi.resetAllMocks();
  m.count = 1001;
  m.from.mockImplementation((table: string) => {
    let overhead = false;
    const q = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      gte: vi.fn().mockReturnThis(),
      lt: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      is: vi.fn((column: string) => {
        if (column === "order_id") overhead = true;
        return q;
      }),
      limit: vi.fn(async () =>
        table === "orders"
          ? {
              error: null,
              data: [
                {
                  id: "o",
                  order_number: "RF-TEST",
                  amount: 100,
                  platform_fee: 5,
                  payment_status: "SUCCEEDED",
                  refunded_amount: 0,
                  currency: "MXN",
                  order_merchandise_costs: [{ total_cost: 20, complete: true, lines: [] }],
                  order_items: [],
                  order_return_cases: [],
                  order_replacements: [],
                },
              ],
            }
          : {
              error: null,
              data: overhead
                ? []
                : [{ order_id: "o", amount: 1, currency: "MXN", category: "other" }],
              count: overhead ? 0 : m.count,
            },
      ),
    };
    return q;
  });
});
it("never reports a complete result when the database row cap returns fewer expenses than exist", async () => {
  const response = await GET(
    new Request("https://rf.test/api/dashboard/financial-report?month=2026-12"),
  );
  expect(response.status).toBe(200);
  const data = await response.json();
  expect(data.truncated).toBe(true);
  expect(data.totals[0].result).toBeNull();
  const csv = await GET(
    new Request("https://rf.test/api/dashboard/financial-report?month=2026-12&format=csv"),
  );
  expect(csv.status).toBe(409);
});
it("fails closed when the exact expense count is unavailable", async () => {
  m.count = null;
  const data = await (
    await GET(new Request("https://rf.test/api/dashboard/financial-report?month=2026-12"))
  ).json();
  expect(data.truncated).toBe(true);
  expect(data.totals[0].result).toBeNull();
});
it("allows a complete export when all counted records were received", async () => {
  m.count = 1;
  const response = await GET(
    new Request("https://rf.test/api/dashboard/financial-report?month=2026-12&format=csv"),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain("text/csv");
});
