const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createClient } = require("@supabase/supabase-js");

// Tables with private business or customer data. Select a real key because some
// tables deliberately have a composite key and no `id` column.
const privateTables = [
  ["sellers", "id"],
  ["orders", "id"],
  ["payments", "id"],
  ["notification_outbox", "id"],
  ["product_business_details", "product_id"],
  ["seller_tasks", "id"],
  ["seller_task_activity", "id"],
  ["seller_team_members", "user_id"],
  ["seller_team_invites", "id"],
  ["seller_team_activity", "id"],
  ["order_merchandise_costs", "order_id"],
  ["conversation_pipeline", "seller_id"],
  ["conversation_pipeline_activity", "id"],
  ["order_local_dispatch", "order_id"],
  ["order_return_cases", "id"],
  ["order_operation_activity", "id"],
  ["variant_business_costs", "variant_id"],
  ["variant_cost_history", "id"],
  ["finance_category_history", "id"],
  ["order_processor_costs", "order_id"],
  ["order_replacements", "id"],
  ["after_sale_shipments", "id"],
  ["replacement_requests", "client_id"],
];
async function verifyPrivateTables(server, publicClient, log = console.log) {
  for (const [table, column] of privateTables) {
    const privileged = await server.from(table).select(column, { head: true }).limit(1);
    assert.equal(
      privileged.error,
      null,
      `Server cannot access ${table}; compare migrations before approving production`,
    );
    const denied = await publicClient.from(table).select(column).limit(1);
    assert.ok(
      denied.error && ["42501", "PGRST205"].includes(denied.error.code),
      `Public access is not explicitly blocked for ${table}`,
    );
    log(`OK: ${table}, server access and public access blocked`);
  }
}

async function main() {
  const ref = process.env.ROUTEFLOW_PRODUCTION_PROJECT_REF;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  assert.ok(ref && ref !== "xnnkcgzijlpwxnvarqng", "A separate production project is required");
  assert.equal(url, `https://${ref}.supabase.co`, "Project URL mismatch");
  assert.ok(process.env.SUPABASE_SERVICE_ROLE_KEY, "Server credential is required");
  const publicKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  assert.ok(publicKey, "Publishable key is required");
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  const server = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
  const publicClient = createClient(url, publicKey, options);
  const settings = await fetch(`${url}/auth/v1/settings`, {
    headers: { apikey: publicKey },
    redirect: "error",
    signal: AbortSignal.timeout(20000),
  });
  assert.equal(settings.status, 200, "Publishable key could not authenticate to this project");
  await verifyPrivateTables(server, publicClient);
  const report = {
    projectRef: ref,
    checkedAt: new Date().toISOString(),
    serverAccess: true,
    publishableKeyValid: true,
    publicDataAccessBlocked: true,
    privateTablesChecked: privateTables.map(([table]) => table),
  };
  fs.mkdirSync(".routeflow-data", { recursive: true });
  fs.writeFileSync(
    ".routeflow-data/production-database-verification.json",
    JSON.stringify(report, null, 2),
  );
  console.log("Database API verified. This does not enable or verify LIVE payments.");
}
if (require.main === module) {
  require("@next/env").loadEnvConfig(process.cwd(), false);
  main().catch((error) => {
    const message = String(error.message)
      .split("\n")[0]
      .replace(/(?:sb_secret_|eyJ)[A-Za-z0-9_.-]+/g, "[redacted]");
    console.error(`Database verification failed: ${message}`);
    process.exitCode = 1;
  });
}
module.exports = { verifyPrivateTables, privateTables };
