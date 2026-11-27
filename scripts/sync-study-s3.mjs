import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { readdirSync } from "node:fs";
import { readSettings } from "./study-sync-settings.mjs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const tables = [
  "attempts", "practice_position", "study_notes", "review_state",
  "concept_fsrs_state", "node_evidence", "vocabulary",
  "daily_stats", "weekly_stats", "monthly_stats",
];

function databasePath(override) {
  if (override) return resolve(override);
  const dir = resolve(import.meta.dirname, "../.wrangler/state/v3/d1/miniflare-D1DatabaseObject");
  const files = readdirSync(dir).filter((name) => name.endsWith(".sqlite") && name !== "metadata.sqlite");
  if (files.length !== 1) throw new Error("Expected one local D1 database. Specify its path as the second argument.");
  return join(dir, files[0]);
}

function transaction(db, mode, action) {
  db.exec(mode);
  try {
    const result = action();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function validSnapshot(snapshot) {
  return snapshot?.version === 1 && snapshot.tables &&
    Object.keys(snapshot.tables).length === tables.length &&
    tables.every((table) => Array.isArray(snapshot.tables[table]));
}

function localOwnerId(db) {
  // Match the owner ID selected by local password sign-in.
  const id = db.prepare("SELECT owner_user_id FROM owner_credentials WHERE id = 'owner'").get()?.owner_user_id
    ?? "user:preview-user";
  if (!db.prepare("SELECT 1 FROM users WHERE id = ?").get(id)) {
    throw new Error("Initialize the local owner account before syncing.");
  }
  return id;
}

async function main() {
  const [command, override] = process.argv.slice(2);
  if (command !== "push" && command !== "restore") {
    throw new Error("Usage: node scripts/sync-study-s3.mjs <push|restore> [database-path]");
  }
  const settings = process.env.AMC_USE_WEB_S3 || !process.env.AMC_S3_BUCKET
    ? readSettings(resolve(import.meta.dirname, "..")) : null;
  const bucket = settings?.bucket ?? process.env.AMC_S3_BUCKET;
  const key = settings?.key ?? process.env.AMC_S3_KEY;
  const endpoint = settings?.endpoint ?? process.env.AMC_S3_ENDPOINT;
  if (!bucket || !key) throw new Error("Set AMC_S3_BUCKET and AMC_S3_KEY.");
  if (endpoint && new URL(endpoint).protocol !== "https:") throw new Error("AMC_S3_ENDPOINT must use HTTPS.");
  const remote = { Bucket: bucket, Key: key };
  const client = new S3Client({ endpoint: endpoint || undefined, forcePathStyle: Boolean(endpoint),
    region: settings?.region ?? process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION,
    credentials: settings ? { accessKeyId: settings.accessKeyId, secretAccessKey: settings.secretAccessKey } : undefined,
    requestChecksumCalculation: "WHEN_REQUIRED" });
  const target = JSON.stringify([endpoint ?? "", bucket, key]);
  const path = databasePath(override);
  // Open read-only once so a typo cannot create a new database.
  new DatabaseSync(path, { readOnly: true }).close();
  const db = new DatabaseSync(path);
  try {
    db.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON");
    db.exec("CREATE TABLE IF NOT EXISTS amc_s3_sync (target TEXT PRIMARY KEY, etag TEXT NOT NULL)");
    const getEtag = db.prepare("SELECT etag FROM amc_s3_sync WHERE target = ?");
    const saveEtag = db.prepare("INSERT INTO amc_s3_sync VALUES (?, ?) ON CONFLICT(target) DO UPDATE SET etag = excluded.etag");

    if (command === "push") {
      const { previous, snapshot } = transaction(db, "BEGIN", () => {
        const userId = localOwnerId(db);
        return {
          previous: getEtag.get(target)?.etag,
          snapshot: { version: 1, tables: Object.fromEntries(tables.map((table) =>
            [table, db.prepare(`SELECT * FROM ${table} WHERE user_id = ? ORDER BY rowid`).all(userId)])) },
        };
      });
      const condition = previous ? { IfMatch: previous } : { IfNoneMatch: "*" };
      const result = await client.send(new PutObjectCommand({ ...remote, ...condition,
        Body: JSON.stringify(snapshot), ContentType: "application/json" }));
      if (typeof result.ETag !== "string") throw new Error("S3 did not return an ETag.");
      saveEtag.run(target, result.ETag);
      console.log("Study records uploaded.");
      return;
    }

    const result = await client.send(new GetObjectCommand(remote));
    const snapshot = JSON.parse(await result.Body.transformToString());
    if (typeof result.ETag !== "string" || !validSnapshot(snapshot)) {
      throw new Error("Invalid or unsupported study snapshot.");
    }
    transaction(db, "BEGIN IMMEDIATE", () => {
      const userId = localOwnerId(db);
      for (const table of tables) {
        if (db.prepare(`SELECT 1 FROM ${table} WHERE user_id = ? LIMIT 1`).get(userId)) {
          throw new Error("Restore requires an initialized database with no existing study records.");
        }
        const schema = db.prepare(`PRAGMA table_info(${table})`).all();
        if (!schema.length) throw new Error(`Missing table: ${table}`);
        const columns = schema.map(({ name }) => name);
        const insert = db.prepare(`INSERT INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`);
        for (const row of snapshot.tables[table]) {
          if (!row || !Object.hasOwn(row, "user_id") || Object.keys(row).length !== columns.length ||
              !columns.every((name) => Object.hasOwn(row, name))) {
            throw new Error(`Incompatible columns in ${table}`);
          }
          insert.run(...columns.map((name) => name === "user_id" ? userId : row[name]));
        }
      }
      saveEtag.run(target, result.ETag);
    });
    console.log("Study records restored.");
  } finally {
    db.close();
    client.destroy();
  }
}

try {
  await main();
} catch (error) {
  console.error(`S3 error: ${error.name} — ${error.message}`);
  process.exitCode = 1;
}
