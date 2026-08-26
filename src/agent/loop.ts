import type {
  ChatMessage,
  Provider,
  ProviderTurn,
  ProviderCallSummary,
  ProviderUsage,
  ToolCallRequest,
  ToolResult,
  ToolSpec,
} from "./types.js";
import { ProviderError } from "./types.js";

export interface LoopResult {
  answer: string;
  rounds: number;
  toolCallsMade: number;
  usage: ProviderUsage;
  calls: ProviderCallSummary[];
}

const MAX_ROUNDS = 8;

export async function runAgentLoop(params: {
  provider: Provider;
  system: string;
  question: string;
  tools: ToolSpec[];
  execute: (name: string, input: Record<string, unknown>) => Promise<ToolResult>;
  maxRounds?: number;
  history?: Array<Pick<ChatMessage, "role" | "content">>;
}): Promise<LoopResult> {
  const { provider, system, question, tools, execute } = params;
  const maxRounds = params.maxRounds ?? MAX_ROUNDS;
  const debug = (process.env.DXPWISE_DEBUG ?? process.env.OPEN_DXP_DEBUG) === "1";
  const messages: ChatMessage[] = [
    ...(params.history ?? []).map((message) => ({
      role: message.role,
      content: message.content,
    })),
    { role: "user", content: question },
  ];
  let toolCallsMade = 0;
  const calls: ProviderCallSummary[] = [];
  const usage: ProviderUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 };

  for (let round = 0; round < maxRounds; round++) {
    const roundsLeft = maxRounds - round;
    if (roundsLeft === 2 && messages.length > 1) {
      messages.push({
        role: "user",
        content:
          "Tool budget is nearly exhausted. Answer NOW from the records you have already gathered — cite what you found, and say honestly what remains uncovered.",
      });
    }
    if (debug) {
      console.error(`[round ${round + 1}/${maxRounds}] calling ${provider.name}/${provider.model}`);
    }
    const turn: ProviderTurn = await provider.complete({ system, messages, tools });
    calls.push({
      ordinal: round + 1,
      responseId: turn.responseId,
      model: turn.actualModel ?? provider.model,
      usage: turn.usage,
    });
    usage.inputTokens = (usage.inputTokens ?? 0) + (turn.usage?.inputTokens ?? 0);
    usage.outputTokens = (usage.outputTokens ?? 0) + (turn.usage?.outputTokens ?? 0);
    usage.totalTokens = (usage.totalTokens ?? 0) + (turn.usage?.totalTokens ?? 0);
    usage.costUsd = (usage.costUsd ?? 0) + (turn.usage?.costUsd ?? 0);
    if (turn.stop === "end" || !turn.toolCalls || turn.toolCalls.length === 0) {
      if (debug) console.error(`[round ${round + 1}] final answer (${turn.text?.length ?? 0} chars)`);
      return { answer: turn.text ?? "", rounds: round + 1, toolCallsMade, usage, calls };
    }
    const requests: ToolCallRequest[] = turn.toolCalls;
    toolCallsMade += requests.length;
    if (debug) {
      for (const r of requests) {
        console.error(`[round ${round + 1}] tool ${r.name} ${JSON.stringify(r.input).slice(0, 160)}`);
      }
    }
    const results = await Promise.all(
      requests.map(async (req) => {
        const result = await execute(req.name, req.input);
        return { id: req.id, name: req.name, content: result.content };
      })
    );
    messages.push({ role: "assistant", content: turn.text ?? "", toolCalls: requests });
    messages.push({ role: "user", toolResults: results });
  }
  throw new ProviderError(`agent exceeded ${maxRounds} tool rounds without answering`);
}
