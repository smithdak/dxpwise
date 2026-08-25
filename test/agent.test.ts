import { describe, expect, it } from "vitest";
import path from "node:path";
import { loadKb } from "../src/kb/load.js";
import { KbIndex } from "../src/kb/index.js";
import type { Provider, ProviderTurn, ToolSpec } from "../src/agent/types.js";
import { ProviderError } from "../src/agent/types.js";
import { createAgent } from "../src/agent/index.js";
import { runAgentLoop } from "../src/agent/loop.js";
import { executeTool, toolSpecs, type AgentContext } from "../src/agent/tools.js";

const FIXTURE_ROOT = path.join(import.meta.dirname, "fixtures");

async function fixtureContext(): Promise<AgentContext> {
  const { records } = await loadKb(FIXTURE_ROOT);
  const index = new KbIndex(records);
  return { index, records, kbRef: "3452acb091f0100a120cd15a30c3dc078080322c" };
}

class ScriptedProvider implements Provider {
  readonly name = "mock";
  readonly model = "mock-1";
  calls: Array<{ system: string; messages: unknown[]; tools: ToolSpec[] }> = [];
  constructor(private script: ProviderTurn[]) {}
  async complete(params: {
    system: string;
    messages: unknown[];
    tools: ToolSpec[];
  }): Promise<ProviderTurn> {
    this.calls.push({ system: params.system, messages: params.messages, tools: params.tools });
    const next = this.script.shift();
    if (!next) throw new Error("script exhausted");
    return next;
  }
}

describe("agent loop with a scripted provider (the M2 gate)", () => {
  it("answers with a citation that resolves to a real KB record, sources built from the record", async () => {
    const ctx = await fixtureContext();
    const provider = new ScriptedProvider([
      {
        stop: "tool_use",
        toolCalls: [
          { id: "t1", name: "search_ops", input: { query: "sitecore cli content migration" } },
        ],
      },
      {
        stop: "tool_use",
        toolCalls: [{ id: "t2", name: "get_op", input: { id: "OP-MIG-004" } }],
      },
      {
        stop: "end",
        text: "Bulk content import into XM Cloud runs through the Sitecore CLI with the Content Migration plugin [OP-MIG-004]. Coverage: covered for sitecore/xm-cloud.",
      },
    ]);
    const agent = createAgent(ctx, provider);
    const result = await agent.ask("How do I import content into XM Cloud?");

    expect(result.covered).toBe(true);
    expect(result.citations.valid).toContain("OP-MIG-004");
    expect(result.citations.invalid).toHaveLength(0);
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0].where).toBe("sitecore/xm-cloud");
    expect(result.sources[0].urls[0]).toMatch(/^https:\/\/doc\.sitecore\.com/);
    expect(result.sourcesBlock).toContain("OP-MIG-004");
    expect(result.sourcesBlock).toContain("https://doc.sitecore.com/");
    expect(provider.calls.length).toBe(3);
    expect(provider.calls[0].tools.map((t) => t.name)).toEqual([
      "search_ops",
      "get_op",
      "list_platforms",
    ]);
    expect(result.toolCallsMade).toBe(2);
  });

  it("returns an honest not-covered result when search finds nothing", async () => {
    const ctx = await fixtureContext();
    const provider = new ScriptedProvider([
      {
        stop: "tool_use",
        toolCalls: [
          { id: "t1", name: "search_ops", input: { query: "quantum CMS teleportation" } },
        ],
      },
      {
        stop: "end",
        text: "No KB record covers quantum CMS teleportation. Coverage: the KB has no records for this; nearest coverage is general content migration.",
      },
    ]);
    const agent = createAgent(ctx, provider);
    const result = await agent.ask("How do I teleport my CMS?");

    expect(result.covered).toBe(false);
    expect(result.citations.cited).toHaveLength(0);
    expect(result.sources).toHaveLength(0);
    expect(result.sourcesBlock).toBe("");
    expect(result.answer).toMatch(/No KB record covers/);
  });

  it("flags citation markers that do not resolve to KB records", async () => {
    const ctx = await fixtureContext();
    const provider = new ScriptedProvider([
      {
        stop: "end",
        text: "Use the CLI [OP-FAKE-999]. Coverage: unknown.",
      },
    ]);
    const agent = createAgent(ctx, provider);
    const result = await agent.ask("Anything on the fake op?");

    expect(result.covered).toBe(false);
    expect(result.citations.invalid).toContain("OP-FAKE-999");
    expect(result.sources).toHaveLength(0);
  });

  it("feeds tool results back to the provider between rounds", async () => {
    const ctx = await fixtureContext();
    const provider = new ScriptedProvider([
      {
        stop: "tool_use",
        toolCalls: [{ id: "t1", name: "search_ops", input: { query: "content" } }],
      },
      { stop: "end", text: "See [OP-MIG-004]." },
    ]);
    await runAgentLoop({
      provider,
      system: "test",
      question: "q",
      tools: toolSpecs(),
      execute: (name, input) => executeTool(ctx, name, input),
    });
    const secondCallMessages = provider.calls[1].messages as Array<{
      role: string;
      toolResults?: unknown[];
    }>;
    expect(secondCallMessages).toHaveLength(3);
    expect(secondCallMessages[1].role).toBe("assistant");
    expect(secondCallMessages[2].role).toBe("user");
    const fedResult = secondCallMessages[2].toolResults?.[0] as {
      id: string;
      name: string;
      content: string;
    };
    expect(fedResult).toMatchObject({ id: "t1", name: "search_ops" });
    expect(fedResult.content).toContain("OP-MIG-004");
  });

  it("refuses to loop forever when the provider never stops calling tools", async () => {
    const ctx = await fixtureContext();
    const alwaysTool: Provider = {
      name: "stubborn",
      model: "m",
      complete: async () => ({
        stop: "tool_use",
        toolCalls: [{ id: `t${Math.random()}`, name: "list_platforms", input: {} }],
      }),
    };
    await expect(
      runAgentLoop({
        provider: alwaysTool,
        system: "s",
        question: "q",
        tools: toolSpecs(),
        execute: (name, input) => executeTool(ctx, name, input),
        maxRounds: 2,
      }),
    ).rejects.toBeInstanceOf(ProviderError);
  });

  it("search_ops NO RESULTS steers the model toward honesty", async () => {
    const ctx = await fixtureContext();
    const result = executeTool(ctx, "search_ops", { query: "zzzqqqxyzzy" });
    expect(result.content).toMatch(/NO RESULTS/);
    expect(result.content).toMatch(/do not invent coverage/i);
  });

  it("get_op rejects unknown IDs instead of hallucinating a record", async () => {
    const ctx = await fixtureContext();
    const result = executeTool(ctx, "get_op", { id: "OP-FAKE-999" });
    expect(result.isError).toBe(true);
    expect(result.content).toMatch(/NO RECORD/);
  });
});
