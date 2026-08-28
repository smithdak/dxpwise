import { getDatabase } from "../db/client.js";
import { kbRecords } from "../db/schema.js";
import { IndexedRecord } from "./validate.js";

export interface LoadedKb {
  records: IndexedRecord[];
  stats: {
    files: number;
    ops: number;
    work: number;
    rejected: { file: string; reason: string }[];
  };
}

export async function loadKbFromDb(): Promise<LoadedKb> {
  const db = getDatabase();
  if (!db) throw new Error("DATABASE_URL is not configured; KB data is unavailable");

  const rows = await db.select().from(kbRecords);
  if (rows.length === 0) {
    throw new Error("no KB records in database — run `node scripts/seed-kb.mjs` first");
  }

  const records: IndexedRecord[] = rows.map((row) => ({
    id: row.id,
    qualifiedId: row.qualifiedId,
    kind: row.kind === "work" ? "work" : "op",
    platform: row.platform ?? undefined,
    platformVersion: row.platformVersion ?? undefined,
    family: row.family ?? undefined,
    title: row.title ?? undefined,
    summary: row.summary ?? undefined,
    text: row.text,
    sourceUrls: row.sourceUrls,
    asOf: row.asOf ?? undefined,
    confidence: row.confidence ?? undefined,
    filePath: row.filePath,
  }));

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
