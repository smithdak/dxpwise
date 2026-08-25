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

const MAX_ROUNDS = 6;

export async function runAgentLoop(params: {
  provider: Provider;
  system: string;
  question: string;
  tools: ToolSpec[];
  execute: (name: string, input: Record<string, unknown>) => ToolResult;
  maxRounds?: number;
}): Promise<LoopResult> {
  const { provider, system, question, tools, execute } = params;
  const maxRounds = params.maxRounds ?? MAX_ROUNDS;
  const messages: ChatMessage[] = [{ role: "user", content: question }];
  let toolCallsMade = 0;

  for (let round = 0; round < maxRounds; round++) {
    const turn: ProviderTurn = await provider.complete({ system, messages, tools });
    if (turn.stop === "end" || !turn.toolCalls || turn.toolCalls.length === 0) {
      return { answer: turn.text ?? "", rounds: round + 1, toolCallsMade };
    }
    const requests: ToolCallRequest[] = turn.toolCalls;
    toolCallsMade += requests.length;
    const results = requests.map((req) => {
      const result = execute(req.name, req.input);
      return { id: req.id, name: req.name, content: result.content };
    });
    messages.push({ role: "assistant", content: turn.text ?? "", toolCalls: requests });
    messages.push({ role: "user", toolResults: results });
  }
  throw new ProviderError(`agent exceeded ${maxRounds} tool rounds without answering`);
}
