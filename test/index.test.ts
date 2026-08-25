import { describe, expect, it } from "vitest";
import path from "node:path";
import { loadKb } from "../src/kb/load.js";
import { KbIndex, tokenize } from "../src/kb/index.js";

const FIXTURE_ROOT = path.join(import.meta.dirname, "fixtures");

async function buildIndex() {
  const { records } = await loadKb(FIXTURE_ROOT);
  return new KbIndex(records);
}

describe("tokenize", () => {
  it("lowercases, splits on non-alphanumerics, drops stopwords and single chars", () => {
    expect(tokenize("How do I migrate Content into XM-Cloud?")).toEqual([
      "migrate",
      "content",
      "xm",
      "cloud",
    ]);
  });
});

describe("KbIndex", () => {
  it("ranks matching records above non-matching ones", async () => {
    const index = await buildIndex();
    const hits = index.search("sitecore cli content migration");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].record.id).toBe("OP-MIG-004");
  });

  it("filters by platform", async () => {
    const index = await buildIndex();
    const hits = index.search("content", { platform: "umbraco" });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.record.platform === "umbraco")).toBe(true);
  });

  it("filters by version track", async () => {
    const index = await buildIndex();
    const hits = index.search("content", { platform: "sitecore", version: "xm-cloud" });
    expect(hits.every((h) => h.record.platformVersion === "xm-cloud")).toBe(true);
  });

  it("filters by op family prefix", async () => {
    const index = await buildIndex();
    const hits = index.search("content", { family: "OP-MIG" });
    expect(hits.every((h) => h.record.family === "MIG")).toBe(true);
  });

  it("returns empty for nonsense queries without throwing", async () => {
    const index = await buildIndex();
    expect(index.search("zzzqqqxyzzy")).toHaveLength(0);
  });

  it("respects the limit", async () => {
    const index = await buildIndex();
    const hits = index.search("", {}, 1);
    expect(hits.length).toBeLessThanOrEqual(1);
  });

  it("searches work-layer records too", async () => {
    const index = await buildIndex();
    const hits = index.search("discovery assessment risk register");
    const ids = hits.map((h) => h.record.id);
    expect(ids).toContain("playbooks/discovery-assessment");
  });
});
