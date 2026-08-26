import { describe, expect, it } from "vitest";
import { parseQuery, runSearch } from "../src/search.js";
import { cacheRoot, sanitizeRef } from "../src/config.js";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

describe("parseQuery", () => {
  it("extracts key:value filters and keeps free text", () => {
    const parsed = parseQuery([
      "platform:sitecore",
      "version:xm-cloud",
      "family:OP-MIG",
      "how",
      "to",
      "migrate",
    ]);
    expect(parsed.filters.platform).toBe("sitecore");
    expect(parsed.filters.version).toBe("xm-cloud");
    expect(parsed.filters.family).toBe("OP-MIG");
    expect(parsed.text).toBe("how to migrate");
  });

  it("ignores colons that are not known filter keys", () => {
    const parsed = parseQuery(["time:12:30"]);
    expect(parsed.text).toBe("time:12:30");
    expect(parsed.filters).toEqual({});
  });

  it("accepts kind filter", () => {
    const parsed = parseQuery(["kind:work", "playbooks"]);
    expect(parsed.filters.kind).toBe("work");
    expect(parsed.text).toBe("playbooks");
  });
});

describe("sanitizeRef", () => {
  it("keeps safe characters and replaces slashes", () => {
    expect(sanitizeRef("v0.2")).toBe("v0.2");
    expect(sanitizeRef("refs/heads/main")).toBe("refs-heads-main");
  });
});

describe("cacheRoot", () => {
  it("uses the legacy cache until a DXPwise cache exists", async () => {
    const saved = process.env.XDG_CACHE_HOME;
    const base = await mkdtemp(path.join(tmpdir(), "dxpwise-cache-test-"));
    const legacy = path.join(base, "open-dxp");
    const current = path.join(base, "dxpwise");
    await mkdir(legacy);
    process.env.XDG_CACHE_HOME = base;
    try {
      expect(cacheRoot()).toBe(legacy);
      await mkdir(current);
      expect(cacheRoot()).toBe(current);
    } finally {
      if (saved === undefined) delete process.env.XDG_CACHE_HOME;
      else process.env.XDG_CACHE_HOME = saved;
    }
  });
});

describe("runSearch against a local KB (OPEN_DXP_KB_PATH)", () => {
  it("returns formatted hits with citations", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "open-dxp-test-"));
    await mkdir(path.join(root, "platforms/sitecore/xm-cloud"), { recursive: true });
    await mkdir(path.join(root, "agency/playbooks"), { recursive: true });
    const mapping = await readFile(
      path.join(import.meta.dirname, "fixtures/platforms/sitecore/xm-cloud/OP-MIG-004.json"),
      "utf8",
    );
    await writeFile(path.join(root, "platforms/sitecore/xm-cloud/OP-MIG-004.json"), mapping);
    process.env.OPEN_DXP_KB_PATH = root;
    try {
      const out = await runSearch(["platform:sitecore", "content", "migration"], {});
      expect(out).toContain("OP-MIG-004 · sitecore/xm-cloud · confidence high · as_of 2026-08-24");
      expect(out).toContain("https://doc.sitecore.com/");
    } finally {
      delete process.env.OPEN_DXP_KB_PATH;
    }
  });

  it("errors helpfully when no KB is cached", async () => {
    const saved = process.env.XDG_CACHE_HOME;
    const emptyRoot = await mkdtemp(path.join(tmpdir(), "open-dxp-empty-"));
    process.env.XDG_CACHE_HOME = emptyRoot;
    delete process.env.OPEN_DXP_KB_PATH;
    try {
      await expect(runSearch(["anything"], {})).rejects.toThrow(/kb update/);
    } finally {
      if (saved === undefined) delete process.env.XDG_CACHE_HOME;
      else process.env.XDG_CACHE_HOME = saved;
      delete process.env.OPEN_DXP_KB_PATH;
    }
  });
});
