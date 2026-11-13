import { kbRecords } from "../db/schema.js";
import type { IndexedRecord } from "./validate.js";

export type KbRecordRow = typeof kbRecords.$inferSelect;
export type NewKbRecordRow = typeof kbRecords.$inferInsert;

/** Maps a loaded record to its `kb_records` row. The seed script writes exactly this. */
export function recordToRow(record: IndexedRecord): NewKbRecordRow {
  return {
    id: record.qualifiedId,
    qualifiedId: record.qualifiedId,
    bareId: record.id,
    kind: record.kind,
    platform: record.platform ?? null,
    platformVersion: record.platformVersion ?? null,
    family: record.family ?? null,
    title: record.title ?? null,
    summary: record.summary ?? null,
    text: record.text,
    sourceUrls: record.sourceUrls,
    asOf: record.asOf ?? null,
    confidence: record.confidence ?? null,
    filePath: record.filePath,
    raw: record.raw,
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Maps a `kb_records` row back to the record `loadKb` produces for the same file.
 * Throws when the row has no bare ID or no raw record: `get_op` cannot serve such a row,
 * and a searchable record that cannot be read breaks the answer-only-from-records rule.
 */
export function rowToRecord(row: Omit<KbRecordRow, "createdAt">): IndexedRecord {
  if (typeof row.bareId !== "string" || row.bareId.length === 0 || !isPlainObject(row.raw)) {
    throw new Error(
      `kb_records row ${row.qualifiedId} has no bare_id or raw record — re-run \`node scripts/seed-kb.mjs\``,
    );
  }
  return {
    id: row.bareId,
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
    raw: row.raw,
  };
}
