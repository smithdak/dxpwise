import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AnthropicProvider,
  toAnthropicMessages,
  fromAnthropicTools,
} from "../src/agent/providers/anthropic.js";
import {
  OpenAICompatibleProvider,
  resolveOpenAIBase,
  toOpenAIMessages,
} from "../src/agent/providers/openai.js";
import type { ChatMessage, ToolSpec } from "../src/agent/types.js";

const tools: ToolSpec[] = [
  { name: "search_ops", description: "search", inputSchema: { type: "object", properties: {} } },
];

const messages: ChatMessage[] = [
  { role: "user", content: "question" },
  {
    role: "assistant",
    content: "",
    toolCalls: [{ id: "t1", name: "search_ops", input: { query: "x" } }],
  },
  {
    role: "user",
    toolResults: [{ id: "t1", name: "search_ops", content: "results here" }],
  },
];

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("anthropic provider", () => {
  it("maps unified messages to anthropic content blocks", () => {
    const mapped = toAnthropicMessages(messages) as Array<Record<string, unknown>>;
    expect(mapped[1]).toMatchObject({ role: "assistant" });
    const content = mapped[1].content as Array<Record<string, unknown>>;
    expect(content[0]).toMatchObject({ type: "tool_use", id: "t1", name: "search_ops" });
    expect(mapped[2].content).toEqual([
      { type: "tool_result", tool_use_id: "t1", content: "results here" },
    ]);
  });

  it("sends system top-level and parses tool_use blocks", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "msg_123",
          model: "claude-routed",
          usage: { input_tokens: 12, output_tokens: 7 },
          content: [
            { type: "text", text: "Answer [OP-MIG-004]." },
            { type: "tool_use", id: "t9", name: "get_op", input: { id: "OP-MIG-004" } },
          ],
          stop_reason: "tool_use",
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const provider = new AnthropicProvider("claude-test", "key-123");
    const turn = await provider.complete({ system: "sys", messages, tools });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect((init.headers as Record<string, string>)["x-api-key"]).toBe("key-123");
    const body = JSON.parse(init.body as string);
    expect(body.system).toBe("sys");
    expect(body.model).toBe("claude-test");
    expect(body.tools[0].input_schema).toBeDefined();

    expect(turn.stop).toBe("tool_use");
    expect(turn.text).toBe("Answer [OP-MIG-004].");
    expect(turn.toolCalls?.[0]).toMatchObject({ id: "t9", name: "get_op" });
    expect(turn.responseId).toBe("msg_123");
    expect(turn.actualModel).toBe("claude-routed");
    expect(turn.usage).toEqual({ inputTokens: 12, outputTokens: 7, totalTokens: 19 });
  });

  it("raises a provider error on non-2xx", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("boom", { status: 500 })));
    const provider = new AnthropicProvider("claude-test", "key");
    await expect(provider.complete({ system: "s", messages: [], tools: [] })).rejects.toThrow(
      /anthropic API error 500/,
    );
  });

  it("converts tool specs to input_schema form", () => {
    expect(fromAnthropicTools(tools)[0]).toMatchObject({
      name: "search_ops",
      input_schema: { type: "object" },
    });
  });
});

describe("openai-compatible provider", () => {
  it("respects custom base URLs with or without /v1", () => {
    expect(resolveOpenAIBase()).toBe("https://api.openai.com/v1");
    expect(resolveOpenAIBase("http://localhost:11434")).toBe("http://localhost:11434/v1");
    expect(resolveOpenAIBase("http://localhost:11434/v1/")).toBe("http://localhost:11434/v1");
  });

  it("maps tool results to role:tool messages and parses tool_calls", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          id: "gen_123",
          model: "openai/routed-model",
          usage: { prompt_tokens: 21, completion_tokens: 8, total_tokens: 29, cost: 0.002 },
          choices: [
            {
              message: {
                content: null,
                tool_calls: [
                  {
                    id: "call_1",
                    type: "function",
                    function: { name: "search_ops", arguments: '{"query":"x"}' },
                  },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const provider = new OpenAICompatibleProvider("gpt-test", "sk-123", "http://localhost:9999");
    const turn = await provider.complete({ system: "sys", messages, tools });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:9999/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer sk-123");
    const body = JSON.parse(init.body as string);
    expect(body.messages[0]).toMatchObject({ role: "system", content: "sys" });
    expect(body.max_completion_tokens).toBe(4096);
    expect(body.max_tokens).toBeUndefined();
    expect(body.tools[0].type).toBe("function");
    const toolMsg = body.messages.filter((m: { role: string }) => m.role === "tool");
    expect(toolMsg[0]).toMatchObject({ tool_call_id: "t1", content: "results here" });

    expect(turn.stop).toBe("tool_use");
    expect(turn.toolCalls?.[0]).toMatchObject({
      id: "call_1",
      name: "search_ops",
      input: { query: "x" },
    });
    expect(turn.responseId).toBe("gen_123");
    expect(turn.actualModel).toBe("openai/routed-model");
    expect(turn.usage).toEqual({
      inputTokens: 21,
      outputTokens: 8,
      totalTokens: 29,
      costUsd: 0.002,
    });
  });

  it("keeps the OpenRouter-compatible token parameter for routed models", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: "done" }, finish_reason: "stop" }] }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const provider = new OpenAICompatibleProvider(
      "openrouter/auto",
      "sk-or",
      "https://openrouter.ai/api/v1",
      "openrouter",
    );
    await provider.complete({ system: "sys", messages: [], tools });
    const body = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string);
    expect(body.max_tokens).toBe(4096);
    expect(body.max_completion_tokens).toBeUndefined();
  });

  it("keeps system as a message, not a top-level field", () => {
    const mapped = toOpenAIMessages("sys", [{ role: "user", content: "hi" }]) as Array<
      Record<string, unknown>
    >;
    expect(mapped[0]).toMatchObject({ role: "system", content: "sys" });
  });
});
