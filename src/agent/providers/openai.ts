import type { ChatMessage, Provider, ProviderTurn, ToolCallRequest, ToolSpec } from "../types.js";
import { ProviderError } from "../types.js";

const DEFAULT_BASE = "https://api.openai.com";
const MAX_TOKENS = 4096;
const TIMEOUT_MS = 120_000;

interface OpenAIToolCall {
  id?: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface OpenAIResponse {
  id?: string;
  model?: string;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    cost?: number;
  };
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: OpenAIToolCall[];
    };
    finish_reason?: string;
  }>;
  error?: { message?: string };
}

export function resolveOpenAIBase(base?: string): string {
  if (!base) return `${DEFAULT_BASE}/v1`;
  return base.replace(/\/+$/, "").endsWith("/v1")
    ? base.replace(/\/+$/, "")
    : `${base.replace(/\/+$/, "")}/v1`;
}

export function toOpenAIMessages(system: string, messages: ChatMessage[]): unknown[] {
  const out: unknown[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "assistant" && m.toolCalls) {
      out.push({
        role: "assistant",
        content: m.content || null,
        tool_calls: m.toolCalls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: JSON.stringify(c.input) },
        })),
      });
    } else if (m.role === "user" && m.toolResults) {
      for (const r of m.toolResults) {
        out.push({ role: "tool", tool_call_id: r.id, content: r.content });
      }
    } else {
      out.push({ role: m.role, content: m.content ?? "" });
    }
  }
  return out;
}

export function fromOpenAITools(tools: ToolSpec[]): unknown[] {
  return tools.map((t) => ({
    type: "function",
    function: { name: t.name, description: t.description, parameters: t.inputSchema },
  }));
}

export class OpenAICompatibleProvider implements Provider {
  readonly baseUrl: string;
  constructor(
    readonly model: string,
    private apiKey: string,
    baseUrl: string = resolveOpenAIBase(),
    readonly name: string = "openai",
  ) {
    this.baseUrl = resolveOpenAIBase(baseUrl);
  }

  async complete(params: {
    system: string;
    messages: ChatMessage[];
    tools: ToolSpec[];
  }): Promise<ProviderTurn> {
    const body = {
      model: this.model,
      ...(this.name === "openai"
        ? { max_completion_tokens: MAX_TOKENS }
        : { max_tokens: MAX_TOKENS }),
      messages: toOpenAIMessages(params.system, params.messages),
      tools: fromOpenAITools(params.tools),
    };
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new ProviderError(
        `openai-compatible API error ${res.status}: ${detail.slice(0, 300)}`,
        res.status,
      );
    }
    const data = (await res.json()) as OpenAIResponse;
    if (data.error) {
      throw new ProviderError(`openai-compatible API error: ${data.error.message ?? "unknown"}`);
    }
    const choice = data.choices?.[0];
    const toolCalls: ToolCallRequest[] = (choice?.message?.tool_calls ?? [])
      .filter((c) => c.function?.name)
      .map((c, i) => {
        let input: Record<string, unknown> = {};
        try {
          input = JSON.parse(c.function?.arguments ?? "{}") as Record<string, unknown>;
        } catch {
          input = {};
        }
        return { id: c.id ?? `call_${i}`, name: c.function!.name!, input };
      });
    const text = choice?.message?.content ?? undefined;
    return {
      text: text || undefined,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      stop: toolCalls.length > 0 ? "tool_use" : "end",
      responseId: data.id,
      actualModel: data.model,
      usage: data.usage
        ? {
            inputTokens: data.usage.prompt_tokens,
            outputTokens: data.usage.completion_tokens,
            totalTokens: data.usage.total_tokens,
            costUsd: data.usage.cost,
          }
        : undefined,
    };
  }
}
