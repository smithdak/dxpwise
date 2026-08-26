import { neon } from "@neondatabase/serverless";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { fileURLToPath } from "node:url";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const runtimeUrl = process.env.DATABASE_URL?.trim();
const configuredDirectUrl = process.env.DATABASE_URL_UNPOOLED?.trim();

if (!runtimeUrl && !configuredDirectUrl) {
  throw new Error("DATABASE_URL or DATABASE_URL_UNPOOLED is required to run migrations");
}

function resolveMigrationUrl() {
  if (configuredDirectUrl) return configuredDirectUrl;

  const url = new URL(runtimeUrl);
  if (url.hostname.includes("-pooler")) {
    url.hostname = url.hostname.replace("-pooler", "");
    console.warn(
      "DATABASE_URL_UNPOOLED is not set; using the direct Neon endpoint derived from DATABASE_URL.",
    );
  }
  return url.toString();
}

const client = neon(resolveMigrationUrl());
await client.query("CREATE SCHEMA IF NOT EXISTS drizzle", []);
await client.query(
  `CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
    id serial PRIMARY KEY,
    hash text NOT NULL,
    created_at bigint
  )`,
  [],
);

const applied = await client.query(
  "SELECT created_at FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1",
  [],
);
const lastAppliedAt = Number(applied[0]?.created_at ?? 0);
const pending = readMigrationFiles({ migrationsFolder }).filter(
  (migration) => migration.folderMillis > lastAppliedAt,
);

for (const migration of pending) {
  const statements = migration.sql.map((statement) => statement.trim()).filter(Boolean);
  await client.transaction((transaction) => [
    ...statements.map((statement) => transaction.query(statement, [])),
    transaction.query(
      "INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ($1, $2)",
      [migration.hash, migration.folderMillis],
    ),
  ]);
  console.log(`Applied migration ${migration.folderMillis}`);
}

if (pending.length === 0) console.log("Database schema is up to date");
