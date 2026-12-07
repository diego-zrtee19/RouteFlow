const { test } = require("node:test");
const assert = require("node:assert/strict");
const { validateConnection } = require("../scripts/backup-production.cjs");
const ref = "abcdefghijklmnopqrst";

test("backup accepts only the selected project's direct or session connection", () => {
  for (const url of [
    `postgresql://postgres:fixture@db.${ref}.supabase.co:5432/postgres`,
    `postgresql://postgres.${ref}:fixture@aws-0-us-east-1.pooler.supabase.com:5432/postgres?sslmode=require`,
  ])
    assert.doesNotThrow(() => validateConnection(ref, url));
});

test("backup rejects credential redirection, other projects and transaction pooling", () => {
  for (const url of [
    `postgresql://postgres.${ref}:fixture@unrelated.invalid:5432/postgres`,
    `postgresql://postgres.${ref}:fixture@aws-0-us-east-1.pooler.supabase.com.unrelated.invalid:5432/postgres`,
    `postgresql://postgres.${ref}extra:fixture@aws-0-us-east-1.pooler.supabase.com:5432/postgres`,
    `postgresql://postgres:fixture@db.uvwxyzabcdefghijklmn.supabase.co:5432/postgres`,
    `postgresql://postgres.${ref}:fixture@aws-0-us-east-1.pooler.supabase.com:6543/postgres`,
    `postgresql://postgres:fixture@db.${ref}.supabase.co:5432/postgres?host=unrelated.invalid`,
    `postgresql://postgres:fixture@db.${ref}.supabase.co:5432/postgres?sslmode=disable`,
  ])
    assert.throws(() => validateConnection(ref, url));
});

test("invalid and placeholder credentials fail without leaking their contents", () => {
  for (const url of [
    "private-fixture-not-a-url",
    `postgresql://postgres@db.${ref}.supabase.co:5432/postgres`,
    `postgresql://postgres:[YOUR-DATABASE-PASSWORD]@db.${ref}.supabase.co:5432/postgres`,
    `postgresql://postgres:%FFprivate-fixture@db.${ref}.supabase.co:5432/postgres`,
  ]) {
    assert.throws(
      () => validateConnection(ref, url),
      (error) => {
        assert.equal(error.message.includes("private-fixture"), false);
        assert.equal(error.message.includes(url), false);
        return true;
      },
    );
  }
  assert.throws(() => validateConnection("xnnkcgzijlpwxnvarqng", "unused"));
});
