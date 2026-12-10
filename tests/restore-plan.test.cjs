const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const {
  decodeCopy,
  convertCopy,
  assertTarget,
  prepareRestore,
} = require("../scripts/prepare-restore-test.cjs");

test("restore plan verifies files, guards before writes and disables jobs before commit", () => {
  const root = path.resolve(".routeflow-data/production-backups");
  fs.mkdirSync(root, { recursive: true });
  const folder = fs.mkdtempSync(path.join(root, "restore-plan-test-"));
  const source = "aaaaaaaaaaaaaaaaaaaa";
  const files = Object.entries({
    "roles.sql":
      '-- Fixture only, never a real backup.\nRESET ALL;\nALTER ROLE "supabase_admin" SET "statement_timeout" TO \'0\';\n',
    "schema.sql": "-- Fixture only, never a real backup.\nCREATE TABLE fixture(id text);\n",
    "data.sql":
      '-- Fixture only, never a real backup.\nCOPY "public"."fixture" ("id") FROM stdin;\nfirst\n\\.\n',
  }).map(([name, content]) => {
    fs.writeFileSync(path.join(folder, name), content);
    return {
      name,
      bytes: Buffer.byteLength(content),
      sha256: createHash("sha256").update(content).digest("hex"),
    };
  });
  const manifestPath = path.join(folder, "manifest.json");
  const manifest = { projectRef: source, complete: true, files };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  const result = prepareRestore(folder, source, "bbbbbbbbbbbbbbbbbbbb");
  assert.equal(result.manifest.remoteExecuted, false);
  assert.equal(result.manifest.restorationVerified, false);
  assert.equal(result.manifest.copiedRows, 1);
  assert.equal(result.manifest.managedRoleSettingsOmitted, 1);
  assert.doesNotMatch(result.sql, /^ALTER ROLE "supabase_admin"/m);
  assert.match(
    result.sql,
    /ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE ALL ON FUNCTIONS FROM anon, authenticated, service_role/,
  );
  assert.ok(
    result.sql.indexOf("IN SCHEMA public REVOKE ALL ON TABLES") <
      result.sql.indexOf("CREATE TABLE fixture"),
  );
  assert.ok(
    result.sql.indexOf("Empty isolated database required") < result.sql.indexOf("RESET ALL;"),
  );
  assert.ok(
    result.sql.indexOf("SELECT cron.alter_job(job_id := jobid, active := false)") <
      result.sql.lastIndexOf("COMMIT;"),
  );
  assert.equal(result.sql.match(/^BEGIN;$/gm).length, 1);
  assert.equal(result.sql.match(/^COMMIT;$/gm).length, 1);
  assert.equal(result.manifest.sqlSha256, createHash("sha256").update(result.sql).digest("hex"));
  manifest.complete = false;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  assert.throws(() => prepareRestore(folder, source, "bbbbbbbbbbbbbbbbbbbb"), /completo/);
  fs.appendFileSync(path.join(folder, "schema.sql"), "-- altered");
  assert.throws(() => prepareRestore(folder, source, "bbbbbbbbbbbbbbbbbbbb"), /Integridad/);
});

test("COPY decoding preserves null, literal escapes and UTF-8 including octal bytes", () => {
  assert.equal(decodeCopy("\\N"), null);
  assert.equal(decodeCopy("\\\\N"), "\\N");
  assert.equal(decodeCopy("línea\\nuno\\tdos\\\\fin"), "línea\nuno\tdos\\fin");
  assert.equal(decodeCopy("ni\\303\\261o"), "niño");
  assert.equal(decodeCopy("\\x41\\101"), "AA");
  assert.throws(() => decodeCopy("\\"));
  assert.throws(() => decodeCopy("\\000"));
});

test("COPY data containing quotes, SQL and psql-looking text remains one literal value", () => {
  const value = "x'); DROP TABLE orders; --\\n\\\\quit";
  const result = convertCopy(
    'COPY "public"."evidence" ("body", "optional") FROM stdin;\n' + value + "\t\\N\n\\.\n",
  );
  assert.match(result.sql, /VALUES \('x''\); DROP TABLE orders; --\n\\quit', NULL\);/);
  assert.equal(result.tables[0].rows, 1);
  assert.ok(result.sql.startsWith("SET standard_conforming_strings = on;"));
});

test("COPY conversion retains empty tables and rejects truncation, bad headers and extra columns", () => {
  assert.deepEqual(convertCopy('COPY "auth"."users" ("id") FROM stdin;\n\\.\n').tables, [
    { table: '"auth"."users"', rows: 0 },
  ]);
  for (const sql of [
    'COPY "public"."orders" ("id") FROM stdin;\n123',
    "COPY public.orders (id) FROM stdin;\n123\n\\.",
    'COPY "public"."orders" ("id") FROM stdin;\n123\textra\n\\.',
    "\\include private.sql",
  ])
    assert.throws(() => convertCopy(sql));
});

test("restore targets can never be the source, Development or Production", () => {
  const source = "kgoaenzfzkakndkgrwkn";
  for (const target of [source, "xnnkcgzijlpwxnvarqng", "invalid"])
    assert.throws(() => assertTarget(source, target));
  assert.doesNotThrow(() => assertTarget(source, "abcdefghijklmnopqrst"));
});
