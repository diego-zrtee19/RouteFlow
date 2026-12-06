import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  store: vi.fn(),
  buyer: vi.fn(),
  session: vi.fn(),
  identity: vi.fn(),
  seller: vi.fn(),
}));
vi.mock("@/lib/storeAccess", () => ({ requireStoreAccess: m.store }));
vi.mock("@/lib/buyerIdentity", () => ({
  findOrderForBuyerIdentity: m.identity,
  sameOriginBuyerAction: (r: Request) => r.headers.get("origin") === new URL(r.url).origin,
}));
vi.mock("@/services/orderService", () => ({
  findOrderForBuyer: m.buyer,
  findOrderByStripeSessionForBuyer: m.session,
  findOrderForSeller: m.seller,
}));
import { resolveOrderAudience } from "@/lib/orderAudience";
beforeEach(() => vi.resetAllMocks());
it("never falls back to a cookie identity when a bad or empty private credential was presented", async () => {
  m.buyer.mockResolvedValue(null);
  m.identity.mockResolvedValue({ id: "o" });
  expect(
    await resolveOrderAudience(
      new Request("https://rf.test/api", { headers: { "x-buyer-token": "" } }),
      "o",
    ),
  ).toBeNull();
  expect(m.buyer).toHaveBeenCalledWith("o", "");
  expect(m.identity).not.toHaveBeenCalled();
  m.session.mockResolvedValue(null);
  expect(
    await resolveOrderAudience(
      new Request("https://rf.test/api", { headers: { "x-checkout-session-id": "wrong" } }),
      "o",
    ),
  ).toBeNull();
  expect(m.identity).not.toHaveBeenCalled();
});
it("requires same-origin for mutations before looking up any order or permission", async () => {
  expect(
    await resolveOrderAudience(
      new Request("https://rf.test/api", {
        method: "POST",
        headers: { origin: "https://evil.test" },
      }),
      "o",
    ),
  ).toBeNull();
  expect(m.identity).not.toHaveBeenCalled();
  expect(m.store).not.toHaveBeenCalled();
});
it("checks the fresh seller capability and scopes the order to that store", async () => {
  const access = { id: "s", actorUserId: "member" };
  m.store.mockResolvedValue({ ok: true, value: access });
  m.seller.mockResolvedValue({ id: "o" });
  const r = new Request("https://rf.test/api", {
    method: "POST",
    headers: { origin: "https://rf.test", "x-routeflow-audience": "seller" },
  });
  expect(await resolveOrderAudience(r, "o", "returns.manage")).toMatchObject({
    audience: "seller",
    access,
  });
  expect(m.store).toHaveBeenCalledWith(r, "returns.manage");
  expect(m.seller).toHaveBeenCalledWith("o", access);
  expect(m.buyer).not.toHaveBeenCalled();
  expect(m.identity).not.toHaveBeenCalled();
});
