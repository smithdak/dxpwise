export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface ToolCallRequest {
  id: string;
  name: string;
  input: Record<string, unknown>;
}

export interface ToolResult {
  id: string;
  name: string;
  content: string;
  isError?: boolean;
}

export interface ProviderTurn {
  text?: string;
  toolCalls?: ToolCallRequest[];
  stop: "end" | "tool_use";
  responseId?: string;
  actualModel?: string;
  usage?: ProviderUsage;
}

export interface ProviderUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  costUsd?: number;
}

export interface ProviderCallSummary {
  ordinal: number;
  responseId?: string;
  model: string;
  usage?: ProviderUsage;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content?: string;
  toolCalls?: ToolCallRequest[];
  toolResults?: ToolResult[];
}

export interface Provider {
  readonly name: string;
  readonly model: string;
  complete(params: {
    system: string;
    messages: ChatMessage[];
    tools: ToolSpec[];
  }): Promise<ProviderTurn>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}
