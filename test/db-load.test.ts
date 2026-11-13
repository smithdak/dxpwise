import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadAgentContext } from "../src/agent/index.js";
import { executeTool } from "../src/agent/tools.js";
import { loadKbFromDb } from "../src/kb/db-load.js";
import { rowToRecord } from "../src/kb/db-rows.js";
import { loadSeedRows } from "../src/kb/db-seed.js";
import { loadKb } from "../src/kb/load.js";
import {
  DB_ONLY_RAW,
  DB_ONLY_ROW,
  FIXTURE_ROOT,
  fakeKbDatabase,
  fixtureDbRows,
} from "./kb-db-rows.js";

const database = vi.hoisted(() => ({ rows: undefined as unknown[] | undefined }));

vi.mock("../src/db/client.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/db/client.js")>();
  return {
    ...original,
    getDatabase: () => (database.rows ? fakeKbDatabase(database.rows) : undefined),
  };
});

const KB_ENV = [
  "DXPWISE_KB_PATH",
  "OPEN_DXP_KB_PATH",
  "DXPWISE_KB_REF",
  "OPEN_DXP_KB_REF",
] as const;

describe("KB loaded from kb_records rows", () => {
  const previousEnv = new Map<string, string | undefined>();

  beforeEach(async () => {
    for (const name of KB_ENV) {
      previousEnv.set(name, process.env[name]);
      delete process.env[name];
    }
    database.rows = await fixtureDbRows();
  });

  afterEach(() => {
    database.rows = undefined;
    for (const name of KB_ENV) {
      const value = previousEnv.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  it("yields the same records as the filesystem loader for the same tree", async () => {
    const fromFiles = await loadKb(FIXTURE_ROOT);
    const fromRows = await loadKbFromDb();

    const seeded = fromRows.records.filter((r) => r.qualifiedId !== DB_ONLY_ROW.qualifiedId);
    expect(seeded).toEqual(fromFiles.records);
    expect(fromRows.stats.ops).toBe(fromFiles.stats.ops + 1);
    expect(fromRows.stats.work).toBe(fromFiles.stats.work);
  });

  it("gives ops the bare op_id as id and keeps the qualified ID separate", async () => {
    const { records } = await loadKbFromDb();
    const op = records.find((r) => r.qualifiedId === "sitecore/xm-cloud/OP-MIG-004");
    expect(op?.id).toBe("OP-MIG-004");
    const work = records.find((r) => r.kind === "work");
    expect(work?.id).toBe("playbooks/discovery-assessment");
    expect(work?.qualifiedId).toBe("agency/playbooks/discovery-assessment");
  });

  it("serves get_op from a context that loadAgentContext built from the database", async () => {
    const ctx = await loadAgentContext();
    expect(ctx.kbRef).toBe("db");

    const result = await executeTool(ctx, "get_op", {
      id: "OP-LIM-001",
      platform: "acme",
      version: "v1",
    });
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content)).toEqual(DB_ONLY_RAW);
  });

  it("refuses rows that have no raw record or no bare ID", async () => {
    database.rows = [{ ...DB_ONLY_ROW, raw: null }];
    await expect(loadKbFromDb()).rejects.toThrow(/acme\/v1\/OP-LIM-001.*re-run/);

    database.rows = [{ ...DB_ONLY_ROW, bareId: null }];
    await expect(loadKbFromDb()).rejects.toThrow(/re-run/);

    expect(() => rowToRecord({ ...DB_ONLY_ROW, raw: [] as never })).toThrow(/re-run/);
  });
});

describe("seed rows", () => {
  let tempRoot: string | undefined;

  afterEach(async () => {
    if (tempRoot) await rm(tempRoot, { recursive: true, force: true });
    tempRoot = undefined;
  });

  it("builds one row per record the filesystem loader accepts", async () => {
    const { records } = await loadKb(FIXTURE_ROOT);
    const { rows, stats } = await loadSeedRows(FIXTURE_ROOT);

    expect(rows).toHaveLength(records.length);
    expect(stats.rejected).toEqual([]);
    for (const row of rows) {
      expect(row.id).toBe(row.qualifiedId);
      expect(row.raw).toBeTypeOf("object");
    }
    expect(rows.map((row) => [row.qualifiedId, row.bareId])).toEqual(
      records.map((record) => [record.qualifiedId, record.id]),
    );
    const op = rows.find((row) => row.qualifiedId === "sitecore/xm-cloud/OP-MIG-004");
    expect(op).toMatchObject({
      bareId: "OP-MIG-004",
      platform: "sitecore",
      platformVersion: "xm-cloud",
    });
    const work = rows.find((row) => row.kind === "work");
    expect(work).toMatchObject({
      qualifiedId: "agency/playbooks/discovery-assessment",
      bareId: "playbooks/discovery-assessment",
      raw: { duration_range: { min_weeks: 2, max_weeks: 6 } },
    });
  });

  it("round-trips every seeded row back to the record it came from", async () => {
    const { records } = await loadKb(FIXTURE_ROOT);
    const { rows } = await loadSeedRows(FIXTURE_ROOT);
    const stored = JSON.parse(JSON.stringify(rows)) as Parameters<typeof rowToRecord>[0][];
    expect(stored.map(rowToRecord)).toEqual(records);
  });

  it("fails without rows when the tree has no valid record", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "dxpwise-seed-"));
    await expect(loadSeedRows(tempRoot)).rejects.toThrow(/no valid KB records/);
  });

  it("fails when two files resolve to the same qualified ID", async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), "dxpwise-seed-"));
    const dir = path.join(tempRoot, "agency", "playbooks");
    await mkdir(dir, { recursive: true });
    const record = JSON.stringify({ title: "Cutover", source_urls: ["https://example.com/a"] });
    await writeFile(path.join(dir, "cut-over.json"), record);
    await writeFile(path.join(dir, "cut_over.json"), record);

    await expect(loadSeedRows(tempRoot)).rejects.toThrow(
      /duplicate qualified IDs.*agency\/playbooks\/cut-over/,
    );
  });
});
