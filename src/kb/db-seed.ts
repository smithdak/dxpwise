import type { AppDatabase } from "../db/client.js";
import { kbRecords } from "../db/schema.js";
import { recordToRow, type NewKbRecordRow } from "./db-rows.js";
import { loadKb, type LoadStats } from "./load.js";

const BATCH_SIZE = 50;

export interface SeedRows {
  rows: NewKbRecordRow[];
  stats: LoadStats;
}

/**
 * Builds the `kb_records` rows for the KB tree at `rootDir`, using the same loader and
 * validation as filesystem mode. Throws when the tree has no valid record or when two
 * files resolve to the same qualified ID. Does not touch the database.
 */
export async function loadSeedRows(rootDir: string): Promise<SeedRows> {
  const { records, stats } = await loadKb(rootDir);
  if (records.length === 0) {
    throw new Error(`no valid KB records under ${rootDir}`);
  }
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const record of records) {
    if (seen.has(record.qualifiedId)) duplicates.add(record.qualifiedId);
    seen.add(record.qualifiedId);
  }
  if (duplicates.size > 0) {
    throw new Error(`duplicate qualified IDs under ${rootDir}: ${[...duplicates].join(", ")}`);
  }
  return { rows: records.map(recordToRow), stats };
}

/**
 * Replaces every `kb_records` row with the rows from `loadSeedRows(rootDir)`.
 * The delete and the inserts share one transaction: a failure keeps the previous rows,
 * and a concurrent reader never sees an empty or partial table.
 */
export async function seedKbRecords(db: AppDatabase, rootDir: string): Promise<SeedRows> {
  const seed = await loadSeedRows(rootDir);
  await db.transaction(async (tx) => {
    await tx.delete(kbRecords);
    for (let i = 0; i < seed.rows.length; i += BATCH_SIZE) {
      await tx.insert(kbRecords).values(seed.rows.slice(i, i + BATCH_SIZE));
    }
  });
  return seed;
}
