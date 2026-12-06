const fs = require("node:fs");
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const DEV = "xnnkcgzijlpwxnvarqng";
function assertProject(env) {
  const ref = env.ROUTEFLOW_PRODUCTION_PROJECT_REF;
  if (
    !ref ||
    ref === DEV ||
    !/^[a-z]{20}$/.test(ref) ||
    env.NEXT_PUBLIC_SUPABASE_URL !== `https://${ref}.supabase.co` ||
    !env.SUPABASE_SERVICE_ROLE_KEY
  )
    throw Error(
      "Configura exclusivamente el proyecto y la clave de servidor de Production para este respaldo.",
    );
  return ref;
}
async function inventory(storage) {
  const buckets = { data: [] };
  for (let offset = 0; ; offset += 100) {
    const page = await storage.listBuckets({
      limit: 100,
      offset,
      sortColumn: "id",
      sortOrder: "asc",
    });
    if (page.error || !Array.isArray(page.data))
      throw Error("No se pudo listar Storage; el proyecto debe estar activo y accesible.");
    buckets.data.push(...page.data);
    if (buckets.data.length > 25000) throw Error("El respaldo supera el límite de contenedores.");
    if (page.data.length < 100) break;
  }
  if (new Set(buckets.data.map((b) => b.id)).size !== buckets.data.length)
    throw Error("Se repitió un contenedor al listar Storage.");
  const files = [],
    folders = [];
  for (const bucket of buckets.data) {
    const pending = [""],
      seen = new Set();
    while (pending.length) {
      const prefix = pending.pop();
      if (seen.has(prefix)) throw Error("Se repitió una carpeta al listar Storage.");
      seen.add(prefix);
      if (seen.size > 25000)
        throw Error(
          "El respaldo supera el límite de carpetas; requiere una exportación por lotes.",
        );
      for (let offset = 0; ; offset += 100) {
        const page = await storage
          .from(bucket.id)
          .list(prefix, { limit: 100, offset, sortBy: { column: "name", order: "asc" } });
        if (page.error || !Array.isArray(page.data))
          throw Error("No se pudo completar el listado de Storage.");
        for (const item of page.data) {
          if (
            typeof item.name !== "string" ||
            !item.name ||
            /[\\/\0]/.test(item.name) ||
            [".", ".."].includes(item.name)
          )
            throw Error("Storage devolvió un nombre que requiere revisión.");
          const key = prefix ? `${prefix}/${item.name}` : item.name;
          if (item.id === null) {
            pending.push(key);
            folders.push({ bucket: bucket.id, key });
          } else {
            if (!item.id) throw Error("Metadatos incompletos de Storage.");
            files.push({
              bucket: bucket.id,
              key,
              id: item.id,
              updatedAt: item.updated_at,
              size: item.metadata?.size ?? null,
              contentType: item.metadata?.mimetype ?? null,
            });
            if (files.length > 25000)
              throw Error(
                "El respaldo supera el límite de archivos; requiere una exportación por lotes.",
              );
          }
        }
        if (page.data.length < 100) break;
      }
    }
  }
  files.sort((a, b) => `${a.bucket}\0${a.key}`.localeCompare(`${b.bucket}\0${b.key}`));
  if (new Set(files.map((f) => `${f.bucket}\0${f.key}`)).size !== files.length)
    throw Error(
      "Storage cambió durante el listado; vuelve a consultar sin sobrescribir el respaldo anterior.",
    );
  folders.sort((a, b) => `${a.bucket}\0${a.key}`.localeCompare(`${b.bucket}\0${b.key}`));
  return {
    buckets: buckets.data
      .map((b) => ({
        id: b.id,
        name: b.name,
        public: b.public,
        fileSizeLimit: b.file_size_limit,
        allowedMimeTypes: b.allowed_mime_types,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    folders,
    files,
  };
}
async function backupStorage(env, storage, cwd = process.cwd()) {
  const projectRef = assertProject(env),
    root = path.resolve(cwd, ".routeflow-data/storage-backups");
  fs.mkdirSync(root, { recursive: true });
  const realRoot = fs.realpathSync(root),
    realCwd = fs.realpathSync(cwd);
  if (!realRoot.startsWith(realCwd + path.sep))
    throw Error("La carpeta de respaldo debe permanecer dentro del proyecto.");
  const directory = path.join(realRoot, `${projectRef}-${Date.now()}-${randomUUID()}`);
  fs.mkdirSync(directory);
  const manifest = {
    version: 1,
    projectRef,
    createdAt: new Date().toISOString(),
    complete: false,
    databaseIncluded: false,
    restorationVerified: false,
    files: [],
    buckets: [],
  };
  const write = () =>
    fs.writeFileSync(path.join(directory, "manifest.json"), JSON.stringify(manifest, null, 2));
  write();
  const before = await inventory(storage);
  manifest.buckets = before.buckets;
  let total = 0;
  for (const file of before.files) {
    if (Number(file.size) > 16 * 1024 * 1024 || total + Number(file.size) > 64 * 1024 * 1024)
      throw Error(
        "El respaldo excede el límite de descarga. Se conserva incompleto para revisión.",
      );
    const downloaded = await storage.from(file.bucket).download(file.key);
    if (downloaded.error || !downloaded.data)
      throw Error("No se pudo descargar un archivo; se conserva el respaldo incompleto.");
    const data = Buffer.from(await downloaded.data.arrayBuffer());
    if (
      data.length > 16 * 1024 * 1024 ||
      total + data.length > 64 * 1024 * 1024 ||
      (file.size !== null && Number(file.size) !== data.length)
    )
      throw Error("El tamaño del archivo cambió o excede el límite; respaldo incompleto.");
    const name = `${hash(`${file.bucket}\0${file.key}`)}.bin`;
    fs.writeFileSync(path.join(directory, name), data, { flag: "wx" });
    manifest.files.push({ ...file, localFile: name, bytes: data.length, sha256: hash(data) });
    total += data.length;
    write();
  }
  const after = await inventory(storage);
  if (JSON.stringify(before) !== JSON.stringify(after))
    throw Error(
      "Storage cambió durante el respaldo. No se marcó completo; repítelo cuando no haya modificaciones.",
    );
  manifest.complete = true;
  manifest.inventoryCheckedTwice = true;
  manifest.bytes = total;
  write();
  return {
    directory,
    projectRef,
    files: manifest.files.length,
    buckets: manifest.buckets.length,
    bytes: total,
    storageIntegrityVerified: false,
    restorationVerified: false,
  };
}
function verifyStorageBackup(directory, expectedRef, cwd = process.cwd()) {
  const folder = fs.realpathSync(directory),
    root = fs.realpathSync(path.resolve(cwd, ".routeflow-data/storage-backups"));
  if (!folder.startsWith(root + path.sep))
    throw Error("El respaldo debe estar dentro de storage-backups.");
  const m = JSON.parse(fs.readFileSync(path.join(folder, "manifest.json"), "utf8"));
  if (
    !expectedRef ||
    expectedRef === DEV ||
    m.projectRef !== expectedRef ||
    m.version !== 1 ||
    !m.complete ||
    !m.inventoryCheckedTwice ||
    !Array.isArray(m.files) ||
    !Array.isArray(m.buckets)
  )
    throw Error("El respaldo no corresponde a Production o está incompleto.");
  const seen = new Set();
  for (const f of m.files) {
    const expected = `${hash(`${f.bucket}\0${f.key}`)}.bin`;
    if (f.localFile !== expected || seen.has(expected))
      throw Error("Identidad de archivo inválida.");
    seen.add(expected);
    const filename = fs.realpathSync(path.join(folder, expected));
    if (path.dirname(filename) !== folder) throw Error("Archivo fuera del respaldo.");
    const data = fs.readFileSync(filename);
    if (data.length !== f.bytes || hash(data) !== f.sha256)
      throw Error("Integridad inválida en un archivo de Storage.");
  }
  return {
    projectRef: expectedRef,
    files: m.files.length,
    buckets: m.buckets.length,
    storageIntegrityVerified: true,
    databaseIncluded: false,
    restorationVerified: false,
  };
}
module.exports = { backupStorage, verifyStorageBackup, inventory, assertProject };
if (require.main === module) {
  require("@next/env").loadEnvConfig(process.cwd(), false);
  (async () => {
    const ref = assertProject(process.env);
    if (process.argv[2] === "--verify") return verifyStorageBackup(process.argv[3], ref);
    const { createClient } = require("@supabase/supabase-js");
    const client = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    const result = await backupStorage(process.env, client.storage);
    return { ...result, ...verifyStorageBackup(result.directory, ref) };
  })()
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
      console.log("Storage únicamente: no incluye la base SQL ni acredita una restauración.");
    })
    .catch(() => {
      console.error(
        "No se completó la verificación o respaldo de Storage. Revisa el proyecto activo, configuración y manifiesto local. Ningún objeto remoto fue modificado.",
      );
      process.exitCode = 2;
    });
}
