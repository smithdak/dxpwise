import { loadKb } from "../kb/load.js";
import { loadKbFromDb } from "../kb/db-load.js";
import { getDatabase } from "../db/client.js";
import { KbIndex } from "../kb/index.js";
import { readCachedRef } from "../kb/fetch.js";
import type { IndexedRecord } from "../kb/validate.js";
import { DEFAULT_KB_REF, kbCacheDir } from "../config.js";
import { AnthropicProvider } from "./providers/anthropic.js";
import { OpenAICompatibleProvider, resolveOpenAIBase } from "./providers/openai.js";
import type { ChatMessage, Provider, ProviderCallSummary, ProviderUsage } from "./types.js";
import { executeTool, toolSpecs, type AgentContext } from "./tools.js";
import { systemPrompt } from "./prompt.js";
import { runAgentLoop } from "./loop.js";
import {
  formatSourcesBlock,
  sourcesForCitations,
  verifyCitations,
  type CitationReport,
  type SourceLine,
} from "./citations.js";

export interface AskResult {
  question: string;
  answer: string;
  coverageLine: string;
  coverageDeclaration: "covered" | "not covered" | undefined;
  citations: CitationReport;
  sources: SourceLine[];
  sourcesBlock: string;
  covered: boolean;
  provider: string;
  model: string;
  rounds: number;
  toolCallsMade: number;
  usage: ProviderUsage;
  calls: ProviderCallSummary[];
}

const DECLARATION_RE = /^coverage\s*:\s*(not\s+covered|covered)\b/i;

export function extractCoverage(answer: string): {
  line: string;
  declaration: "covered" | "not covered" | undefined;
} {
  const m = /(?:\*\*)?\s*coverage(?:\*\*)?\s*:\s*(.+)/i.exec(answer);
  const line = (m?.[1] ?? "").trim();
  const decl = DECLARATION_RE.exec(`coverage: ${line}`);
  if (!decl) return { line, declaration: undefined };
  return { line, declaration: decl[1].toLowerCase() === "not covered" ? "not covered" : "covered" };
}

export interface Agent {
  ask(
    question: string,
    history?: Array<Pick<ChatMessage, "role" | "content">>,
  ): Promise<AskResult>;
  providerName: string;
  model: string;
}

export function createAgent(ctx: AgentContext, provider: Provider): Agent {
  const system = systemPrompt(ctx);
  const specs = toolSpecs();
  return {
    providerName: provider.name,
    model: provider.model,
  async ask(
    question: string,
    history?: Array<Pick<ChatMessage, "role" | "content">>,
  ): Promise<AskResult> {
    const loop = await runAgentLoop({
      provider,
      system,
      question,
      tools: specs,
      execute: (name, input) => executeTool(ctx, name, input),
      history,
    });
    let finalLoop = loop;
    let totalRounds = loop.rounds;
    let totalToolCalls = loop.toolCallsMade;
    const calls = [...loop.calls];
    const usage: ProviderUsage = { ...loop.usage };
    let citations = verifyCitations(loop.answer, ctx.records);
    if (
      extractCoverage(loop.answer).declaration === "covered" &&
      citations.valid.length === 0
    ) {
      const retry = await runAgentLoop({
        provider,
        system,
        question:
          question +
          "\n\nIMPORTANT: your previous answer declared coverage but contained no citation markers. Re-answer, attaching an inline [platform/version/OP-XXX-nnn] marker to every claim, exactly as the tool outputs show the IDs.",
        tools: specs,
        execute: (name, input) => executeTool(ctx, name, input),
        maxRounds: 3,
        history,
      });
      totalRounds += retry.rounds;
      totalToolCalls += retry.toolCallsMade;
      calls.push(...retry.calls.map((call) => ({ ...call, ordinal: calls.length + call.ordinal })));
      usage.inputTokens = (usage.inputTokens ?? 0) + (retry.usage.inputTokens ?? 0);
      usage.outputTokens = (usage.outputTokens ?? 0) + (retry.usage.outputTokens ?? 0);
      usage.totalTokens = (usage.totalTokens ?? 0) + (retry.usage.totalTokens ?? 0);
      usage.costUsd = (usage.costUsd ?? 0) + (retry.usage.costUsd ?? 0);
      const retryCitations = verifyCitations(retry.answer, ctx.records);
      if (retryCitations.valid.length > 0) {
        finalLoop = retry;
        citations = retryCitations;
      }
    }
    const sources = sourcesForCitations(citations.valid, ctx.records);
    const sourcesBlock = formatSourcesBlock(sources, ctx.kbRef);
    const { line: coverageLine, declaration: coverageDeclaration } = extractCoverage(
      finalLoop.answer
    );
    const covered = citations.valid.length > 0 && coverageDeclaration !== "not covered";
    return {
      question,
      answer: finalLoop.answer,
      coverageLine,
      coverageDeclaration,
      citations,
      sources,
      sourcesBlock,
      covered,
      provider: provider.name,
      model: provider.model,
      rounds: totalRounds,
      toolCallsMade: totalToolCalls,
      usage,
      calls,
    };
  },
  };
}

export function resolveProviderFromEnv(): Provider | undefined {
  const model = process.env.DXPWISE_MODEL ?? process.env.OPEN_DXP_MODEL;
  const providerName = process.env.DXPWISE_PROVIDER ?? process.env.OPEN_DXP_PROVIDER;
  const anthropicKey =
    process.env.DXPWISE_ANTHROPIC_API_KEY ??
    process.env.OPEN_DXP_ANTHROPIC_API_KEY ??
    process.env.ANTHROPIC_API_KEY;
  const openaiKey =
    process.env.DXPWISE_OPENAI_API_KEY ??
    process.env.OPEN_DXP_OPENAI_API_KEY ??
    process.env.OPENAI_API_KEY;
  const baseUrl = process.env.DXPWISE_BASE_URL ?? process.env.OPEN_DXP_BASE_URL;

  if (providerName === "anthropic" && anthropicKey) {
    return new AnthropicProvider(model ?? "claude-sonnet-4-5", anthropicKey);
  }
  if (providerName === "openai" && (openaiKey || baseUrl)) {
    return new OpenAICompatibleProvider(
      model ?? "gpt-4o",
      openaiKey ?? "",
      resolveOpenAIBase(baseUrl),
    );
  }
  if (baseUrl && openaiKey) {
    return new OpenAICompatibleProvider(model ?? "gpt-4o", openaiKey, resolveOpenAIBase(baseUrl));
  }
  if (anthropicKey && !providerName) {
    return new AnthropicProvider(model ?? "claude-sonnet-4-5", anthropicKey);
  }
  if (openaiKey && !providerName) {
    return new OpenAICompatibleProvider(model ?? "gpt-4o", openaiKey, resolveOpenAIBase(baseUrl));
  }
  if (providerName === "anthropic" && !anthropicKey) {
    throw new Error("DXPWISE_PROVIDER=anthropic but no ANTHROPIC_API_KEY set");
  }
  if (providerName === "openai" && !openaiKey && !baseUrl) {
    throw new Error("DXPWISE_PROVIDER=openai but no OPENAI_API_KEY set");
  }
  return undefined;
}

export interface AgentAvailability {
  available: boolean;
  reason?: string;
  provider?: string;
  model?: string;
}
export async function loadAgentContext(): Promise<AgentContext> {
  const db = getDatabase();
  const explicitPath = process.env.DXPWISE_KB_PATH ?? process.env.OPEN_DXP_KB_PATH;
  let records: IndexedRecord[];
  let ref: string;
  let dir: string;
  if (db && !explicitPath) {
    const loaded = await loadKbFromDb();
    records = loaded.records;
    ref = process.env.DXPWISE_KB_REF ?? process.env.OPEN_DXP_KB_REF ?? "db";
    dir = "db";
  } else {
    ref =
      process.env.DXPWISE_KB_REF ??
      process.env.OPEN_DXP_KB_REF ??
      (await readCachedRef()) ??
      DEFAULT_KB_REF;
    dir = explicitPath ?? kbCacheDir(ref);
    const loaded = await loadKb(dir);
    records = loaded.records;
  }
  if (records.length === 0) {
    throw new Error("no KB records — run `node scripts/seed-kb.mjs` or `dxpwise kb update`");
  }
  const index = new KbIndex(records);
  return { index, records, kbRef: ref, kbRoot: dir };
}

export async function createAgentFromEnv(): Promise<
  { available: true; agent: Agent } | { available: false; reason: string }
> {
  try {
    const provider = resolveProviderFromEnv();
    if (!provider) {
      return {
        available: false,
        reason:
          "no LLM provider configured — set ANTHROPIC_API_KEY or OPENAI_API_KEY (or DXPWISE_BASE_URL + DXPWISE_OPENAI_API_KEY)",
      };
    }
    const ctx = await loadAgentContext();
    return { available: true, agent: createAgent(ctx, provider) };
  } catch (err) {
    return { available: false, reason: (err as Error).message };
  }
}
