import { beforeEach, expect, it, vi } from "vitest";
import { parseBusinessDetails } from "@/domain/productBusinessDetails";
import { inventoryStatus } from "@/domain/inventoryStatus";
const mocks = vi.hoisted(() => ({ seller: vi.fn(), rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireSeller: mocks.seller }));
vi.mock("@/lib/supabaseAdmin", () => ({
  getSupabaseAdmin: () => ({ rpc: mocks.rpc, from: mocks.from }),
}));
import { GET, POST } from "@/app/api/dashboard/inventory/details/route";
const id = "00000000-0000-0000-0000-000000000001";
const url = "https://routeflow.test/api/dashboard/inventory/details";
const valid = {
  productId: id,
  clientId: id,
  revision: 0,
  sku: " A-001 ",
  unitCost: null,
  condition: "used",
  threshold: 4,
  provenance: " Compra local ",
};
beforeEach(() => vi.resetAllMocks());
it("keeps unknown cost distinct from zero and normalizes private references", () => {
  expect(parseBusinessDetails(valid)?.values).toEqual({
    sku: "A-001",
    unitCost: null,
    condition: "used",
    threshold: 4,
    provenance: "Compra local",
  });
  expect(parseBusinessDetails({ ...valid, unitCost: 0 })?.values.unitCost).toBe(0);
});
it("rejects invalid money, thresholds, conditions and oversized references", () => {
  for (const patch of [
    { unitCost: -1 },
    { unitCost: 1.001 },
    { unitCost: NaN },
    { threshold: 1.2 },
    { threshold: -1 },
    { sku: " " },
    { condition: "toString" },
    { provenance: "x".repeat(1001) },
    { revision: -1 },
  ])
    expect(parseBusinessDetails({ ...valid, ...patch })).toBeNull();
});
it("uses the configured stock threshold while retaining the inactive and sold-out states", () => {
  expect(inventoryStatus({ stock: 5, isActive: true, lowStockThreshold: 8 })).toBe("low");
  expect(inventoryStatus({ stock: 5, isActive: true })).toBe("available");
  expect(inventoryStatus({ stock: 1, isActive: true, lowStockThreshold: 0 })).toBe("available");
  expect(inventoryStatus({ stock: 0, isActive: true, lowStockThreshold: 0 })).toBe("empty");
  expect(inventoryStatus({ stock: 1, isActive: false, lowStockThreshold: 8 })).toBe("inactive");
});
it("denies private data and writes before looking at storage without a session", async () => {
  mocks.seller.mockResolvedValue({ ok: false, code: "UNAUTHENTICATED", status: 401 });
  expect((await GET(new Request(url + "?productId=" + id))).status).toBe(401);
  expect((await POST(new Request(url, { method: "POST" }))).status).toBe(401);
  expect(mocks.from).not.toHaveBeenCalled();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("does not read private details or history for an unowned product", async () => {
  mocks.seller.mockResolvedValue({ ok: true, value: { id: "owner", userId: "actor" } });
  const chain = {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
  chain.select.mockReturnValue(chain);
  chain.eq.mockReturnValue(chain);
  mocks.from.mockReturnValue(chain);
  expect((await GET(new Request(url + "?productId=" + id))).status).toBe(404);
  expect(mocks.from).toHaveBeenCalledTimes(1);
  expect(mocks.from).toHaveBeenCalledWith("products");
  expect(chain.eq).toHaveBeenCalledWith("seller_id", "owner");
});
it("blocks cross-origin writes", async () => {
  mocks.seller.mockResolvedValue({ ok: true, value: { id: "owner", userId: "actor" } });
  expect(
    (await POST(new Request(url, { method: "POST", headers: { origin: "https://other.test" } })))
      .status,
  ).toBe(403);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("uses seller and actor from the session and reports stale edits as a conflict", async () => {
  mocks.seller.mockResolvedValue({ ok: true, value: { id: "owner", userId: "actor" } });
  mocks.rpc.mockResolvedValue({ data: null, error: null });
  const res = await POST(
    new Request(url, {
      method: "POST",
      headers: { origin: "https://routeflow.test" },
      body: JSON.stringify({ ...valid, sellerId: "other", actor: "other" }),
    }),
  );
  expect(res.status).toBe(409);
  expect(mocks.rpc).toHaveBeenCalledWith("save_product_business_details", {
    p_seller: "owner",
    p_actor: "actor",
    p_client: id,
    p_product: id,
    p_revision: 0,
    p_values: parseBusinessDetails(valid)?.values,
  });
});
it("returns revision and disables caching after a confirmed save", async () => {
  mocks.seller.mockResolvedValue({ ok: true, value: { id: "owner", userId: "actor" } });
  mocks.rpc.mockResolvedValue({ data: 2, error: null });
  const res = await POST(
    new Request(url, {
      method: "POST",
      headers: { origin: "https://routeflow.test" },
      body: JSON.stringify(valid),
    }),
  );
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ revision: 2 });
  expect(res.headers.get("Cache-Control")).toContain("no-store");
});
