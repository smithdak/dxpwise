import type {
  ChatMessage,
  Provider,
  ProviderTurn,
  ToolCallRequest,
  ToolResult,
  ToolSpec,
} from "./types.js";
import { ProviderError } from "./types.js";

export interface LoopResult {
  answer: string;
  rounds: number;
  toolCallsMade: number;
}

const MAX_ROUNDS = 8;

export async function runAgentLoop(params: {
  provider: Provider;
  system: string;
  question: string;
  tools: ToolSpec[];
  execute: (name: string, input: Record<string, unknown>) => Promise<ToolResult>;
  maxRounds?: number;
}): Promise<LoopResult> {
  const { provider, system, question, tools, execute } = params;
  const maxRounds = params.maxRounds ?? MAX_ROUNDS;
  const debug = process.env.OPEN_DXP_DEBUG === "1";
  const messages: ChatMessage[] = [{ role: "user", content: question }];
  let toolCallsMade = 0;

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
    if (turn.stop === "end" || !turn.toolCalls || turn.toolCalls.length === 0) {
      if (debug) console.error(`[round ${round + 1}] final answer (${turn.text?.length ?? 0} chars)`);
      return { answer: turn.text ?? "", rounds: round + 1, toolCallsMade };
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
