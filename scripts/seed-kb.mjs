// Replaces the kb_records table with the KB snapshot staged in kb-data/.
// Prerequisites: `pnpm run build`, `node scripts/stage-kb.mjs`, and `pnpm run db:migrate`.
// Record loading, validation and the row shape live in src/kb (load.ts, db-rows.ts, db-seed.ts).
import path from "node:path";
import { fileURLToPath } from "node:url";
import { neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import WebSocket from "ws";

import { seedKbRecords } from "../dist/kb/db-seed.js";

const runtimeUrl = process.env.DATABASE_URL?.trim();
const configuredDirectUrl = process.env.DATABASE_URL_UNPOOLED?.trim();

if (!runtimeUrl && !configuredDirectUrl) {
  throw new Error("DATABASE_URL or DATABASE_URL_UNPOOLED is required to seed the KB");
}

function resolveDirectUrl() {
  if (configuredDirectUrl) return configuredDirectUrl;
  const url = new URL(runtimeUrl);
  if (url.hostname.includes("-pooler")) {
    url.hostname = url.hostname.replace("-pooler", "");
  }
  return url.toString();
}

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "kb-data");

neonConfig.webSocketConstructor = WebSocket;
const pool = new Pool({ connectionString: resolveDirectUrl() });
try {
  const { rows, stats } = await seedKbRecords(drizzle(pool), root);
  console.log(
    `Seeded ${rows.length} records (${stats.ops} ops, ${stats.work} work) from ${stats.files} files; ` +
      `${stats.rejected.length} rejected`,
  );
  for (const r of stats.rejected) console.log(`  rejected ${r.file}: ${r.reason}`);
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await pool.end();
}
