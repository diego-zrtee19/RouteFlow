import { expect, it } from "vitest";
import { parseOperation } from "@/domain/orderOperations";
import { parsePipeline } from "@/domain/conversationPipeline";
const id = "00000000-0000-0000-0000-000000000001";
it("does not accept a payment-confirmed commercial stage or an invented channel", () => {
  expect(
    parsePipeline({ channel: "instagram", sender: "123", stage: "PAID", note: "", revision: 0 }),
  ).toBeNull();
  expect(
    parsePipeline({ channel: "facebook", sender: "123", stage: "inquiry", note: "", revision: 0 }),
  ).toBeNull();
  expect(
    parsePipeline({
      channel: "instagram",
      sender: "123",
      stage: "quoting",
      note: "  Reply tomorrow  ",
      revision: 0,
    }),
  ).toMatchObject({ note: "Reply tomorrow" });
});
it("requires a whole positive quantity and stable retry key", () => {
  const b = {
    action: "request",
    orderId: id,
    itemId: id,
    clientId: id,
    quantity: 1,
    kind: "return",
    reason: "  Wrong size  ",
  };
  expect(parseOperation(b)).toMatchObject({ quantity: 1, reason: "Wrong size" });
  expect(parseOperation({ ...b, quantity: 1.5 })).toBeNull();
  expect(parseOperation({ ...b, quantity: 0 })).toBeNull();
  expect(parseOperation({ ...b, clientId: "" })).toBeNull();
});
it("requires inspection text, revision and an explicit restock decision", () => {
  const b = {
    action: "transition",
    orderId: id,
    caseId: id,
    revision: 2,
    state: "RECEIVED",
    inspection: "Inspected",
    restock: false,
  };
  expect(parseOperation(b)).not.toBeNull();
  expect(parseOperation({ ...b, inspection: " " })).toBeNull();
  expect(parseOperation({ ...b, revision: -1 })).toBeNull();
  expect(parseOperation({ ...b, restock: undefined })).toBeNull();
});
it("rejects invalid departure dates", () => {
  expect(
    parseOperation({
      action: "dispatch",
      orderId: id,
      revision: 0,
      responsible: "Driver",
      plannedAt: "not a date",
      note: "",
      out: true,
    }),
  ).toBeNull();
});
