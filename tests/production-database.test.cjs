const { test } = require("node:test");
const assert = require("node:assert/strict");
const { verifyPrivateTables } = require("../scripts/verify-production-database.cjs");
const client = (lookup) => ({
  from: (table) => ({ select: (column) => ({ limit: async () => lookup(table, column) }) }),
});
test("missing new team schema cannot pass production verification", async () => {
  const server = client((table) => ({
    error: table === "seller_team_members" ? { code: "PGRST205" } : null,
  }));
  const anon = client(() => ({ error: { code: "42501" } }));
  await assert.rejects(
    verifyPrivateTables(server, anon, () => {}),
    /Server cannot access seller_team_members/,
  );
});
test("an empty publicly readable cost table is still a privacy failure", async () => {
  const server = client(() => ({ error: null }));
  const anon = client((table) =>
    table === "order_merchandise_costs" ? { data: [], error: null } : { error: { code: "42501" } },
  );
  await assert.rejects(
    verifyPrivateTables(server, anon, () => {}),
    /Public access is not explicitly blocked for order_merchandise_costs/,
  );
});
test("private composite-key tables are checked without assuming an id column", async () => {
  let observed = false;
  const server = client((table, column) => {
    if (table === "conversation_pipeline") {
      assert.equal(column, "seller_id");
      observed = true;
    }
    return { error: null };
  });
  await verifyPrivateTables(
    server,
    client(() => ({ error: { code: "42501" } })),
    () => {},
  );
  assert.equal(observed, true);
});
