import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ owner: vi.fn(), from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireSeller: m.owner }));
vi.mock("@/lib/supabaseAdmin", () => ({ getSupabaseAdmin: () => ({ from: m.from, rpc: m.rpc }) }));
import {
  GET as getOperations,
  POST as postOperations,
} from "@/app/api/dashboard/order-operations/route";
import {
  GET as getPipeline,
  POST as postPipeline,
} from "@/app/api/dashboard/conversation-pipeline/route";
beforeEach(() => vi.resetAllMocks());
const url = "https://routeflow.test/api/dashboard/order-operations",
  id = "00000000-0000-0000-0000-000000000001";
it("requires owner access for both operational modules", async () => {
  m.owner.mockResolvedValue({ ok: false, status: 403, code: "FORBIDDEN" });
  for (const handler of [getOperations, postOperations, getPipeline, postPipeline])
    expect((await handler(new Request(url))).status).toBe(403);
  expect(m.from).not.toHaveBeenCalled();
  expect(m.rpc).not.toHaveBeenCalled();
});
it("rejects cross-origin operational and stage writes", async () => {
  m.owner.mockResolvedValue({ ok: true, value: { id: "owner", userId: "session-user" } });
  for (const handler of [postOperations, postPipeline])
    expect(
      (
        await handler(
          new Request(url, { method: "POST", headers: { origin: "https://other.test" } }),
        )
      ).status,
    ).toBe(403);
  expect(m.rpc).not.toHaveBeenCalled();
});
it("does not resolve or mutate a case belonging to a foreign order", async () => {
  m.owner.mockResolvedValue({ ok: true, value: { id: "session-seller", userId: "session-user" } });
  const q = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
  };
  m.from.mockReturnValue(q);
  const r = await postOperations(
    new Request(url, {
      method: "POST",
      headers: { origin: "https://routeflow.test" },
      body: JSON.stringify({
        action: "transition",
        orderId: id,
        caseId: id,
        revision: 1,
        state: "RECEIVED",
        inspection: "Attempt",
        restock: true,
        seller: "foreign-seller",
      }),
    }),
  );
  expect(r.status).toBe(404);
  expect(q.eq).toHaveBeenCalledWith("seller_id", "session-seller");
  expect(m.rpc).not.toHaveBeenCalled();
});
it("does not accept an invalid stage before querying connections", async () => {
  m.owner.mockResolvedValue({ ok: true, value: { id: "session-seller", userId: "session-user" } });
  const r = await postPipeline(
    new Request(url, {
      method: "POST",
      headers: { origin: "https://routeflow.test" },
      body: JSON.stringify({
        channel: "instagram",
        sender: "123",
        stage: "PAID",
        note: "",
        revision: 0,
      }),
    }),
  );
  expect(r.status).toBe(400);
  expect(m.from).not.toHaveBeenCalled();
});
