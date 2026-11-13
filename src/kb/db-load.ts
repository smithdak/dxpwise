import { getDatabase } from "../db/client.js";
import { kbRecords } from "../db/schema.js";
import { rowToRecord } from "./db-rows.js";
import type { LoadedKb } from "./load.js";

export async function loadKbFromDb(): Promise<LoadedKb> {
  const db = getDatabase();
  if (!db) throw new Error("DATABASE_URL is not configured; KB data is unavailable");

  const rows = await db.select().from(kbRecords);
  if (rows.length === 0) {
    throw new Error("no KB records in database — run `node scripts/seed-kb.mjs` first");
  }

  const records = rows.map(rowToRecord);

  return {
    records,
    stats: {
      files: records.length,
      ops: records.filter((r) => r.kind === "op").length,
      work: records.filter((r) => r.kind === "work").length,
      rejected: [],
    },
  };
}
