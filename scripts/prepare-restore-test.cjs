const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { verifyBackup } = require("./verify-backup-artifact.cjs");

// COPY's stdin protocol cannot run through the SQL connector. Decode COPY text
// into quoted values without evaluating any data as SQL or psql commands.
function decodeCopy(value) {
  if (value === "\\N") return null;
  const bytes = [];
  const escapes = { b: 8, f: 12, n: 10, r: 13, t: 9, v: 11, "\\": 92 };
  for (let i = 0; i < value.length;) {
    if (value[i] !== "\\") {
      const point = String.fromCodePoint(value.codePointAt(i));
      bytes.push(...Buffer.from(point));
      i += point.length;
      continue;
    }
    i++;
    if (i === value.length) throw Error("Campo COPY truncado");
    const octal = value.slice(i).match(/^[0-7]{1,3}/);
    const hex = value.slice(i).match(/^x([0-9a-fA-F]{1,2})/);
    if (octal) {
      const byte = parseInt(octal[0], 8);
      if (byte > 255) throw Error("Escape COPY inválido");
      bytes.push(byte);
      i += octal[0].length;
    } else if (hex) {
      bytes.push(parseInt(hex[1], 16));
      i += hex[0].length;
    } else if (Object.hasOwn(escapes, value[i])) {
      bytes.push(escapes[value[i++]]);
    } else {
      const point = String.fromCodePoint(value.codePointAt(i));
      bytes.push(...Buffer.from(point));
      i += point.length;
    }
  }
  if (bytes.includes(0)) throw Error("COPY contiene un carácter nulo");
  return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bytes));
}

function convertCopy(sql) {
  const identifier = '"(?:[^"]|"")+"';
  const header = new RegExp(`^COPY (${identifier}\\.${identifier}) \\((.+)\\) FROM stdin;$`);
  const columnsPattern = new RegExp(`^${identifier}(?:, ${identifier})*$`);
  const output = [];
  const tables = [];
  let block = null;
  for (const line of sql.split(/\r?\n/)) {
    if (block) {
      if (line === "\\.") {
        tables.push({ table: block.table, rows: block.rows });
        block = null;
        continue;
      }
      const fields = line.split("\t");
      if (fields.length !== block.columns) throw Error("La fila COPY no coincide con sus columnas");
      const values = fields.map((raw) => {
        const value = decodeCopy(raw);
        return value === null ? "NULL" : "'" + value.replaceAll("'", "''") + "'";
      });
      output.push(`INSERT INTO ${block.table} (${block.names}) VALUES (${values.join(", ")});`);
      block.rows++;
    } else if (line.startsWith("COPY ")) {
      const match = line.match(header);
      if (!match || !columnsPattern.test(match[2])) throw Error("Cabecera COPY no admitida");
      block = {
        table: match[1],
        names: match[2],
        columns: match[2].match(/"(?:[^"]|"")+"/g).length,
        rows: 0,
      };
    } else {
      if (/^\\/.test(line)) throw Error("No se admiten comandos psql en la restauración SQL");
      output.push(line);
    }
  }
  if (block) throw Error("Bloque COPY incompleto");
  return { sql: "SET standard_conforming_strings = on;\n" + output.join("\n"), tables };
}

function assertTarget(sourceRef, targetRef) {
  if (
    !/^[a-z]{20}$/.test(sourceRef || "") ||
    !/^[a-z]{20}$/.test(targetRef || "") ||
    sourceRef === "xnnkcgzijlpwxnvarqng" ||
    [sourceRef, "xnnkcgzijlpwxnvarqng", "kgoaenzfzkakndkgrwkn"].includes(targetRef)
  )
    throw Error(
      "La restauración requiere un proyecto aislado distinto de Development y Production",
    );
}

function prepareRestore(directory, sourceRef, targetRef) {
  assertTarget(sourceRef, targetRef);
  verifyBackup(directory, sourceRef);
  const manifest = JSON.parse(fs.readFileSync(path.join(directory, "manifest.json"), "utf8"));
  if (manifest.complete !== true) throw Error("El respaldo no está marcado como completo");
  const converted = convertCopy(fs.readFileSync(path.join(directory, "data.sql"), "utf8"));
  const roles = fs.readFileSync(path.join(directory, "roles.sql"), "utf8");
  // Supabase's postgres role cannot alter the platform-owned supabase_admin role.
  // Leave platform role settings to the target instance; never change the backup.
  const managedSettings = /^ALTER ROLE "supabase_admin" SET .*;\r?$/gm;
  const managedRoleSettingsOmitted = [...roles.matchAll(managedSettings)].length;
  const portableRoles = roles.replace(managedSettings, "-- Platform-managed role setting omitted.");
  // A fresh Supabase instance may grant anon/authenticated access by default.
  // Clear those destination defaults before CREATE; replay the source defaults
  // from schema.sql afterwards so revoked source rights cannot reappear.
  const resetDefaults = [];
  for (const scope of ["", " IN SCHEMA public"]) {
    for (const type of ["TABLES", "SEQUENCES", "FUNCTIONS"]) {
      resetDefaults.push(
        `ALTER DEFAULT PRIVILEGES FOR ROLE postgres${scope} REVOKE ALL ON ${type} FROM anon, authenticated, service_role;`,
      );
    }
  }
  const sql = [
    "-- PRIVATE RESTORE TEST ONLY. Target: " + targetRef,
    "BEGIN;",
    "DO $$ BEGIN IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','private','routeflow_operations') AND c.relkind IN ('r','p','v','m','S') AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid=c.oid AND d.deptype='e')) THEN RAISE EXCEPTION 'Empty isolated database required'; END IF; END $$;",
    ...resetDefaults,
    portableRoles,
    fs.readFileSync(path.join(directory, "schema.sql"), "utf8"),
    "SET LOCAL session_replication_role = replica;",
    converted.sql,
    // Jobs must be inactive before the transaction is visible to the scheduler.
    "SELECT cron.alter_job(job_id := jobid, active := false) FROM cron.job WHERE active;",
    "COMMIT;",
  ].join("\n\n");
  return {
    sql,
    manifest: {
      sourceRef,
      targetRef,
      remoteExecuted: false,
      restorationVerified: false,
      sqlSha256: createHash("sha256").update(sql).digest("hex"),
      tables: converted.tables,
      copiedRows: converted.tables.reduce((sum, table) => sum + table.rows, 0),
      schedulerDisabledBeforeCommit: true,
      managedRoleSettingsOmitted,
      backupFiles: manifest.files,
    },
  };
}

module.exports = { decodeCopy, convertCopy, assertTarget, prepareRestore };
