import { beforeEach, expect, it, vi } from "vitest";
import type { Order } from "@/domain/types";
import type { StoreAccess } from "@/lib/storeAccess";
import type { CreateShipmentInput } from "@/providers/shipping/types";
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  create: vi.fn(),
  upload: vi.fn(),
  mode: vi.fn(),
}));
vi.mock("@/lib/supabaseAdmin", () => ({
  getSupabaseAdmin: () => ({
    rpc: m.rpc,
    from: m.from,
    storage: { from: () => ({ upload: m.upload }) },
  }),
}));
vi.mock("@/providers/shipping", () => ({
  ShippingRegistry: {
    getProvider: () => ({ isConfigured: () => true, isTestMode: m.mode, createShipment: m.create }),
  },
}));
import { createAfterSaleLabel } from "@/services/afterSaleShipping";
const order = { id: "o" } as Order,
  access = { id: "s", actorUserId: "member" } as StoreAccess,
  input = { serviceCode: "STANDARD_OVERNIGHT" } as CreateShipmentInput;
const result = {
  success: true,
  trackingNumber: "tracking",
  labelBase64: Buffer.from("%PDF-fixture").toString("base64"),
};
beforeEach(() => {
  vi.resetAllMocks();
  m.mode.mockReturnValue(true);
  m.upload.mockResolvedValue({ error: null });
  m.from.mockImplementation(() => {
    const q = {
      update: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      then: (f: (v: unknown) => unknown) => Promise.resolve({ error: null }).then(f),
    };
    return q;
  });
});
it("recovers the same label on retry without requesting another shipment", async () => {
  m.rpc.mockResolvedValue({
    data: { id: "job", owner_token: "previous", state: "CREATED", result },
    error: null,
  });
  expect(await createAfterSaleLabel(order, access, "return", "case", input)).toEqual({
    id: "job",
    trackingNumber: "tracking",
  });
  expect(m.create).not.toHaveBeenCalled();
  expect(m.upload).toHaveBeenCalledTimes(1);
  expect(m.rpc).toHaveBeenCalledWith(
    "claim_after_sale_shipment",
    expect.objectContaining({ p_actor: "member", p_type: "return" }),
  );
});
it("never retries an unknown or in-flight carrier operation", async () => {
  for (const state of ["UNKNOWN", "CREATING"]) {
    m.rpc.mockResolvedValue({ data: { id: "job", owner_token: "previous", state }, error: null });
    await expect(
      createAfterSaleLabel(order, access, "return", "case", input),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  }
  expect(m.create).not.toHaveBeenCalled();
});
it("records an uncertain outcome on timeout and does not fabricate a successful label", async () => {
  m.rpc.mockImplementation(async (_name: string, args: { p_owner: string }) => ({
    data: { id: "job", owner_token: args.p_owner },
    error: null,
  }));
  m.create.mockRejectedValue(Error("timeout"));
  await expect(createAfterSaleLabel(order, access, "return", "case", input)).rejects.toMatchObject({
    code: "CONFLICT",
  });
  expect(m.create).toHaveBeenCalledTimes(1);
  expect(m.upload).not.toHaveBeenCalled();
});
it("does not activate LIVE shipping", async () => {
  m.mode.mockReturnValue(false);
  await expect(createAfterSaleLabel(order, access, "return", "case", input)).rejects.toMatchObject({
    code: "NOT_CONFIGURED",
  });
  expect(m.rpc).not.toHaveBeenCalled();
  expect(m.create).not.toHaveBeenCalled();
});
