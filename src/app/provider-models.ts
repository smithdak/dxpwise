import type { ProviderName } from "./types.js";

const DEFAULT_TIMEOUT_MS = 15_000;
const ANTHROPIC_VERSION = "2023-06-01";

export interface ProviderModel {
  id: string;
  name: string;
}

export interface ProviderModelOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class ProviderCredentialError extends Error {
  constructor(
    readonly provider: ProviderName,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ProviderCredentialError";
  }
}

export const PROVIDER_LABELS: Record<ProviderName, string> = {
  openrouter: "OpenRouter",
  openai: "OpenAI",
  anthropic: "Anthropic",
};

export const PROVIDER_FALLBACK_MODELS: Record<ProviderName, string> = {
  openrouter: "openrouter/auto",
  openai: "gpt-5-mini",
  anthropic: "claude-sonnet-5",
};

/**
 * Reads the catalog visible to a user's credential. OpenRouter is restricted
 * to tool-capable text models because DXPwise's grounded answer loop depends
 * on function calls. OpenAI does not expose capabilities from this endpoint,
 * so obvious non-chat families are excluded and manual model IDs remain
 * available in the UI.
 */
export async function listProviderModels(
  provider: ProviderName,
  apiKey: string,
  options: ProviderModelOptions = {},
): Promise<ProviderModel[]> {
  if (!apiKey) throw new ProviderCredentialError(provider, `${PROVIDER_LABELS[provider]} API key is required`);
  const fetchImpl = options.fetchImpl ?? fetch;
  const { url, headers } = modelRequest(provider, apiKey);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch {
    throw new ProviderCredentialError(
      provider,
      `${PROVIDER_LABELS[provider]} model catalog is unavailable`,
    );
  }
  if (!response.ok) {
    // Never retain or reflect provider response bodies; they may contain
    // account details and are not needed to give the user a safe error.
    throw new ProviderCredentialError(
      provider,
      `${PROVIDER_LABELS[provider]} rejected that credential`,
      response.status,
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ProviderCredentialError(
      provider,
      `${PROVIDER_LABELS[provider]} returned a malformed model catalog`,
    );
  }
  const data = (body as { data?: unknown }).data;
  if (!Array.isArray(data)) {
    throw new ProviderCredentialError(
      provider,
      `${PROVIDER_LABELS[provider]} returned a malformed model catalog`,
    );
  }

  const seen = new Set<string>();
  const models: ProviderModel[] = [];
  for (const item of data) {
    if (!item || typeof item !== "object") continue;
    const value = item as Record<string, unknown>;
    const id = typeof value.id === "string" ? value.id.trim() : "";
    if (!id || seen.has(id) || (provider === "openai" && !isLikelyOpenAIChatModel(id))) continue;
    if (
      provider === "openrouter" &&
      Array.isArray(value.supported_parameters) &&
      !value.supported_parameters.includes("tools")
    ) {
      continue;
    }
    seen.add(id);
    const displayName =
      typeof value.display_name === "string"
        ? value.display_name
        : typeof value.name === "string"
          ? value.name
          : id;
    models.push({ id, name: displayName.trim() || id });
  }

  if (provider === "openrouter" && !seen.has(PROVIDER_FALLBACK_MODELS.openrouter)) {
    models.unshift({ id: PROVIDER_FALLBACK_MODELS.openrouter, name: "Auto (recommended)" });
  }
  return models;
}

export function recommendedProviderModel(
  provider: ProviderName,
  models: readonly ProviderModel[],
): string {
  if (provider === "openrouter") return PROVIDER_FALLBACK_MODELS.openrouter;
  const ids = new Set(models.map((model) => model.id));
  const candidates =
    provider === "openai"
      ? ["gpt-5-mini", "gpt-5.2", "gpt-5.1", "gpt-5", "gpt-4.1-mini", "gpt-4o-mini"]
      : [
          "claude-sonnet-5",
          "claude-sonnet-4-5",
          "claude-sonnet-4-5-20250929",
          "claude-3-7-sonnet-latest",
          "claude-3-5-sonnet-latest",
        ];
  for (const candidate of candidates) {
    if (ids.has(candidate)) return candidate;
  }
  const family = models.find((model) =>
    provider === "openai" ? model.id.startsWith("gpt-") : model.id.includes("sonnet"),
  );
  return family?.id ?? models[0]?.id ?? PROVIDER_FALLBACK_MODELS[provider];
}

export function normalizeProviderModel(value: unknown, provider: ProviderName): string {
  const model = typeof value === "string" ? value.trim() : "";
  if (!model || model.length > 256 || /[\u0000-\u001f\u007f]/.test(model)) {
    throw new ProviderCredentialError(provider, "a valid provider model id is required");
  }
  return model;
}

function modelRequest(
  provider: ProviderName,
  apiKey: string,
): { url: string; headers: Record<string, string> } {
  if (provider === "anthropic") {
    return {
      url: "https://api.anthropic.com/v1/models?limit=1000",
      headers: { "x-api-key": apiKey, "anthropic-version": ANTHROPIC_VERSION },
    };
  }
  if (provider === "openrouter") {
    return {
      url: "https://openrouter.ai/api/v1/models?supported_parameters=tools&output_modalities=text",
      headers: { authorization: `Bearer ${apiKey}` },
    };
  }
  return {
    url: "https://api.openai.com/v1/models",
    headers: { authorization: `Bearer ${apiKey}` },
  };
}

function isLikelyOpenAIChatModel(id: string): boolean {
  const normalized = id.toLowerCase();
  return /^(gpt-|chatgpt-|o[1-9](?:-|$)|ft:(?:gpt-|o[1-9]))/.test(normalized);
}
