import path from "node:path";
import { recordToRow, type KbRecordRow } from "../src/kb/db-rows.js";
import { loadKb } from "../src/kb/load.js";

export const FIXTURE_ROOT = path.join(import.meta.dirname, "fixtures");

export type StoredKbRow = Omit<KbRecordRow, "createdAt">;

/** A record that exists only as a database row: no file under test/fixtures backs it. */
export const DB_ONLY_RAW = {
  op_id: "OP-LIM-001",
  platform: "acme",
  platform_version: "v1",
  native_term: "Bulk publish limits",
  summary: "Limits that apply to bulk publish jobs.",
  limits: { max_batch_size: 500, requests_per_minute: 12.5, hard_limit: true },
  retry_delays_seconds: [1, 2, 4],
  deprecated: false,
  source_urls: ["https://example.com/acme/limits"],
  as_of: "2026-08-24",
  confidence: "high",
};

export const DB_ONLY_ROW: StoredKbRow = {
  id: "acme/v1/OP-LIM-001",
  qualifiedId: "acme/v1/OP-LIM-001",
  bareId: "OP-LIM-001",
  kind: "op",
  platform: "acme",
  platformVersion: "v1",
  family: "LIM",
  title: "Bulk publish limits",
  summary: "Limits that apply to bulk publish jobs.",
  text: "OP-LIM-001\nacme\nv1\nBulk publish limits\nLimits that apply to bulk publish jobs.",
  sourceUrls: ["https://example.com/acme/limits"],
  asOf: "2026-08-24",
  confidence: "high",
  filePath: "platforms/acme/v1/OP-LIM-001.json",
  raw: DB_ONLY_RAW,
};

/**
 * The rows the seed writes for test/fixtures, plus DB_ONLY_ROW, after a JSON round trip.
 * The round trip stands in for Postgres: values come back as plain JSON, nulls stay null.
 */
export async function fixtureDbRows(): Promise<StoredKbRow[]> {
  const { records } = await loadKb(FIXTURE_ROOT);
  const rows = [...records.map(recordToRow), DB_ONLY_ROW];
  return JSON.parse(JSON.stringify(rows)) as StoredKbRow[];
}

/** Minimal stand-in for the Drizzle client: supports `db.select().from(table)` only. */
export function fakeKbDatabase(rows: unknown[]) {
  return { select: () => ({ from: async () => rows }) };
}
