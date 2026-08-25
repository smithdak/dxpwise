import { describe, expect, it } from "vitest";
import path from "node:path";
import { loadKb } from "../src/kb/load.js";
import { KbIndex } from "../src/kb/index.js";
import { executeTool, type AgentContext } from "../src/agent/tools.js";

const FIXTURE_ROOT = path.join(import.meta.dirname, "fixtures");

async function fixtureContext(): Promise<AgentContext> {
  const { records } = await loadKb(FIXTURE_ROOT);
  const index = new KbIndex(records);
  return { index, records, kbRef: "3452acb091f0100a120cd15a30c3dc078080322c", kbRoot: FIXTURE_ROOT };
}

describe("transition-intent surfacing in search_ops", () => {
  it("passes results through unchanged when no transition pattern exists", async () => {
    const ctx = await fixtureContext();
    const result = await executeTool(ctx, "search_ops", { query: "content publishing" });
    expect(result.content.split("\n")[0]).not.toContain("upgrade-paths");
    expect(result.content).toContain("OP-CNT-002");
  });

  it("detects X-to-Y queries and surfaces matching upgrade-path records first", async () => {
    const ctx = await fixtureContext();
    const result = await executeTool(ctx, "search_ops", {
      query: "migrate content from sitecore xp to xm cloud",
    });
    const lines = result.content.split("\n");
    expect(lines[0]).toContain("upgrade-paths/xp-to-xm-cloud");
  });

  it("ignores generic transitions like 'copy to clipboard'", async () => {
    const ctx = await fixtureContext();
    const result = await executeTool(ctx, "search_ops", { query: "how to publish content" });
    expect(result.content.split("\n")[0]).not.toContain("upgrade-paths");
  });

  it("keeps the upgrade-path line even when limit would truncate it", async () => {
    const ctx = await fixtureContext();
    const result = await executeTool(ctx, "search_ops", {
      query: "sitecore xp to xm cloud",
      limit: 1,
    });
    expect(result.content.split("\n")).toHaveLength(1);
    expect(result.content).toContain("upgrade-paths/xp-to-xm-cloud");
  });
});
