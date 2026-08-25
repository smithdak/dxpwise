import { describe, expect, it } from "vitest";
import path from "node:path";
import { loadKb } from "../src/kb/load.js";

const FIXTURE_ROOT = path.join(import.meta.dirname, "fixtures");

describe("loadKb", () => {
  it("loads ops and work records from the fixture tree", async () => {
    const { records, stats } = await loadKb(FIXTURE_ROOT);
    expect(stats.files).toBe(5);
    expect(stats.ops).toBe(4);
    expect(stats.work).toBe(1);

    const op = records.find((r) => r.qualifiedId === "sitecore/xm-cloud/OP-MIG-004");
    expect(op).toBeDefined();
    expect(op?.kind).toBe("op");
    expect(op?.platform).toBe("sitecore");
    expect(op?.platformVersion).toBe("xm-cloud");
    expect(op?.family).toBe("MIG");
    expect(op?.sourceUrls[0]).toContain("https://");

    const work = records.find((r) => r.id === "playbooks/discovery-assessment");
    expect(work).toBeDefined();
    expect(work?.kind).toBe("work");
  });

  it("derives version tracks from directory structure", async () => {
    const { records } = await loadKb(FIXTURE_ROOT);
    const umbraco = records.find((r) => r.platform === "umbraco");
    expect(umbraco?.platformVersion).toBe("13-lts");
  });

  it("indexes searchable text from procedure and constraints", async () => {
    const { records } = await loadKb(FIXTURE_ROOT);
    const op = records.find((r) => r.qualifiedId === "sitecore/xm-cloud/OP-MIG-004");
    expect(op?.text).toContain("Sitecore CLI");
    expect(op?.text).toContain("Rate limits");
  });
});
