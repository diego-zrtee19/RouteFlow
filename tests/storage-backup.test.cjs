const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { backupStorage, verifyStorageBackup } = require("../scripts/backup-storage.cjs");
const ref = "abcdefghijklmnopqrst";
const env = {
  ROUTEFLOW_PRODUCTION_PROJECT_REF: ref,
  NEXT_PUBLIC_SUPABASE_URL: `https://${ref}.supabase.co`,
  SUPABASE_SERVICE_ROLE_KEY: "fixture-only",
};
function workspace() {
  const root = path.resolve(".routeflow-data/storage-tests");
  fs.mkdirSync(root, { recursive: true });
  return fs.mkdtempSync(path.join(root, "case-"));
}
function storage(files, changing = false) {
  let scans = 0;
  const calls = [];
  return {
    calls,
    listBuckets: async () => {
      scans++;
      return { data: [{ id: "private", name: "private", public: false }], error: null };
    },
    from: (bucket) => ({
      list: async (prefix, { offset, limit }) => {
        calls.push({ prefix, offset, limit });
        const objects = Object.entries(files)
          .filter(([key]) => path.posix.dirname(key) === (prefix || "."))
          .map(([key, value]) => ({
            name: path.posix.basename(key),
            id: key,
            updated_at: changing && scans > 1 ? "changed" : "original",
            metadata: { size: value.length },
          }));
        const folders = prefix
          ? []
          : [
              ...new Set(
                Object.keys(files)
                  .filter((k) => k.includes("/"))
                  .map((k) => k.split("/")[0]),
              ),
            ].map((name) => ({ name, id: null }));
        const all = [...folders, ...objects].sort((a, b) => a.name.localeCompare(b.name));
        return { data: all.slice(offset, offset + limit), error: null };
      },
      download: async (key) => {
        assert.equal(bucket, "private");
        return { data: new Blob([files[key]]), error: null };
      },
    }),
  };
}
test("backs up nested and paginated objects without creating public URLs or claiming SQL restoration", async () => {
  const files = Object.fromEntries(
    Array.from({ length: 105 }, (_, i) => [`file-${String(i).padStart(3, "0")}.txt`, "demo"]),
  );
  files["nested/proof.pdf"] = "%PDF-fixture";
  const cwd = workspace(),
    api = storage(files),
    result = await backupStorage(env, api, cwd);
  const verified = verifyStorageBackup(result.directory, ref, cwd);
  assert.equal(verified.files, 106);
  assert.equal(verified.storageIntegrityVerified, true);
  assert.equal(verified.databaseIncluded, false);
  assert.equal(verified.restorationVerified, false);
  assert.ok(api.calls.some((c) => c.offset === 100));
  assert.ok(api.calls.some((c) => c.prefix === "nested"));
  assert.ok(!JSON.stringify(result).includes(env.SUPABASE_SERVICE_ROLE_KEY));
});
test("detects modified files and unsafe local paths", async () => {
  const cwd = workspace(),
    result = await backupStorage(env, storage({ "proof.txt": "data" }), cwd);
  const manifestPath = path.join(result.directory, "manifest.json"),
    m = JSON.parse(fs.readFileSync(manifestPath));
  fs.appendFileSync(path.join(result.directory, m.files[0].localFile), "tampered");
  assert.throws(() => verifyStorageBackup(result.directory, ref, cwd), /Integridad/);
  m.files[0].localFile = "../outside.bin";
  fs.writeFileSync(manifestPath, JSON.stringify(m));
  assert.throws(() => verifyStorageBackup(result.directory, ref, cwd), /Identidad/);
});
test("never marks a changing inventory complete", async () => {
  const cwd = workspace();
  await assert.rejects(backupStorage(env, storage({ "proof.txt": "data" }, true), cwd), /cambió/);
  const root = path.join(cwd, ".routeflow-data/storage-backups"),
    folder = path.join(root, fs.readdirSync(root)[0]);
  assert.throws(() => verifyStorageBackup(folder, ref, cwd), /incompleto/);
});
test("rejects a development project or mismatched API before contacting Storage", async () => {
  const api = {
    listBuckets: () => {
      throw Error("Unexpected network");
    },
  };
  await assert.rejects(
    backupStorage(
      { ...env, ROUTEFLOW_PRODUCTION_PROJECT_REF: "xnnkcgzijlpwxnvarqng" },
      api,
      workspace(),
    ),
    /Production/,
  );
  await assert.rejects(
    backupStorage(
      { ...env, NEXT_PUBLIC_SUPABASE_URL: "https://other.supabase.co" },
      api,
      workspace(),
    ),
    /Production/,
  );
});
test("an empty Storage snapshot is not evidence of a successful restore", async () => {
  const cwd = workspace(),
    result = await backupStorage(env, storage({}), cwd),
    checked = verifyStorageBackup(result.directory, ref, cwd);
  assert.equal(checked.files, 0);
  assert.equal(checked.restorationVerified, false);
  assert.throws(() => verifyStorageBackup(result.directory, "other", cwd), /no corresponde/);
});
