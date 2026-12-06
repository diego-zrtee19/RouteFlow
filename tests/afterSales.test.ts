import { expect, it } from "vitest";
import { buyerCase, parseBuyerReturn, type AfterSaleCase } from "@/domain/afterSales";
const id = "00000000-0000-0000-0000-000000000001";
it("validates return quantities, identity keys and bounded reasons", () => {
  const b = { itemId: id, clientId: id, kind: "return", quantity: 1, reason: " Wrong size " };
  expect(parseBuyerReturn(b)?.reason).toBe("Wrong size");
  for (const change of [
    { quantity: -1 },
    { quantity: 1.5 },
    { quantity: 10001 },
    { kind: "refund" },
    { itemId: "foreign" },
    { reason: "a" },
    { reason: "a".repeat(1001) },
  ])
    expect(parseBuyerReturn({ ...b, ...change })).toBeNull();
});
it("does not serialize internal inspection notes, personal addresses, costs, credentials or activity", () => {
  const row = {
    id,
    kind: "exchange",
    inspection: "Internal only",
    return_address: { street: "Private" },
    unit_cost: 10,
    delivery_pin: "123456",
    owner_token: "secret",
    actor: "staff",
    state: "REQUESTED",
    return_instructions: "Meet here",
  };
  const result = buyerCase(row as unknown as AfterSaleCase);
  expect(result).toMatchObject({ id, state: "REQUESTED", return_instructions: "Meet here" });
  for (const key of [
    "inspection",
    "return_address",
    "unit_cost",
    "delivery_pin",
    "owner_token",
    "actor",
  ])
    expect(result).not.toHaveProperty(key);
});
