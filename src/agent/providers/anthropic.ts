import type { ChatMessage, Provider, ProviderTurn, ToolCallRequest, ToolSpec } from "../types.js";
import { ProviderError } from "../types.js";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const MAX_TOKENS = 4096;
const TIMEOUT_MS = 120_000;

interface AnthropicContentBlock {
  type: string;
  text?: string;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
}

interface AnthropicResponse {
  id?: string;
  model?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
  };
  content?: AnthropicContentBlock[];
  stop_reason?: string;
  error?: { message?: string };
}

export function toAnthropicMessages(messages: ChatMessage[]): unknown[] {
  const out: unknown[] = [];
  for (const m of messages) {
    if (m.role === "user" && m.toolResults) {
      out.push({
        role: "user",
        content: m.toolResults.map((r) => ({
          type: "tool_result",
          tool_use_id: r.id,
          content: r.content,
        })),
      });
    } else if (m.role === "assistant" && m.toolCalls) {
      const content: AnthropicContentBlock[] = [];
      if (m.content) content.push({ type: "text", text: m.content });
      for (const call of m.toolCalls) {
        content.push({ type: "tool_use", id: call.id, name: call.name, input: call.input });
      }
      out.push({ role: "assistant", content });
    } else {
      out.push({ role: m.role, content: m.content ?? "" });
    }
  }
  return out;
}

export function fromAnthropicTools(tools: ToolSpec[]): unknown[] {
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema,
  }));
}

export class AnthropicProvider implements Provider {
  readonly name = "anthropic";
  constructor(
    readonly model: string,
    private apiKey: string,
  ) {}

  async complete(params: {
    system: string;
    messages: ChatMessage[];
    tools: ToolSpec[];
  }): Promise<ProviderTurn> {
    const body = {
      model: this.model,
      max_tokens: MAX_TOKENS,
      system: params.system,
      messages: toAnthropicMessages(params.messages),
      tools: fromAnthropicTools(params.tools),
    };
    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new ProviderError(
        `anthropic API error ${res.status}: ${detail.slice(0, 300)}`,
        res.status,
      );
    }
    const data = (await res.json()) as AnthropicResponse;
    if (data.error) {
      throw new ProviderError(`anthropic API error: ${data.error.message ?? "unknown"}`);
    }
    const toolCalls: ToolCallRequest[] = [];
    let text = "";
    for (const block of data.content ?? []) {
      if (block.type === "text" && block.text) text += block.text;
      if (block.type === "tool_use" && block.id && block.name) {
        toolCalls.push({ id: block.id, name: block.name, input: block.input ?? {} });
      }
    }
    return {
      text: text || undefined,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      stop: data.stop_reason === "tool_use" ? "tool_use" : "end",
      responseId: data.id,
      actualModel: data.model,
      usage: data.usage
        ? {
            inputTokens: data.usage.input_tokens,
            outputTokens: data.usage.output_tokens,
            totalTokens: (data.usage.input_tokens ?? 0) + (data.usage.output_tokens ?? 0),
          }
        : undefined,
    };
  }
}
