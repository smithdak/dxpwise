import { loadKb } from "../kb/load.js";
import { KbIndex } from "../kb/index.js";
import { readCachedRef } from "../kb/fetch.js";
import { DEFAULT_KB_REF, kbCacheDir } from "../config.js";
import { AnthropicProvider } from "./providers/anthropic.js";
import { OpenAICompatibleProvider, resolveOpenAIBase } from "./providers/openai.js";
import type { Provider } from "./types.js";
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
  ask(question: string): Promise<AskResult>;
  providerName: string;
  model: string;
}

export function createAgent(ctx: AgentContext, provider: Provider): Agent {
  const system = systemPrompt(ctx);
  const specs = toolSpecs();
  return {
    providerName: provider.name,
    model: provider.model,
  async ask(question: string): Promise<AskResult> {
    const loop = await runAgentLoop({
      provider,
      system,
      question,
      tools: specs,
      execute: (name, input) => executeTool(ctx, name, input),
    });
    let finalLoop = loop;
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
      });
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
      rounds: loop.rounds + Math.max(finalLoop.rounds - loop.rounds, 0),
      toolCallsMade: loop.toolCallsMade + Math.max(finalLoop.toolCallsMade - loop.toolCallsMade, 0),
    };
  },
  };
}

export function resolveProviderFromEnv(): Provider | undefined {
  const model = process.env.OPEN_DXP_MODEL;
  const providerName = process.env.OPEN_DXP_PROVIDER;
  const anthropicKey = process.env.OPEN_DXP_ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY;
  const openaiKey = process.env.OPEN_DXP_OPENAI_API_KEY ?? process.env.OPENAI_API_KEY;
  const baseUrl = process.env.OPEN_DXP_BASE_URL;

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
    throw new Error("OPEN_DXP_PROVIDER=anthropic but no ANTHROPIC_API_KEY set");
  }
  if (providerName === "openai" && !openaiKey && !baseUrl) {
    throw new Error("OPEN_DXP_PROVIDER=openai but no OPENAI_API_KEY set");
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
  const ref =
    process.env.OPEN_DXP_KB_REF ?? (await readCachedRef()) ?? DEFAULT_KB_REF;
  const dir = process.env.OPEN_DXP_KB_PATH ?? kbCacheDir(ref);
  const { records } = await loadKb(dir);
  if (records.length === 0) {
    throw new Error("no KB records — run `open-dxp kb update` first");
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
          "no LLM provider configured — set ANTHROPIC_API_KEY or OPENAI_API_KEY (or OPEN_DXP_BASE_URL + OPEN_DXP_OPENAI_API_KEY)",
      };
    }
    const ctx = await loadAgentContext();
    return { available: true, agent: createAgent(ctx, provider) };
  } catch (err) {
    return { available: false, reason: (err as Error).message };
  }
}
