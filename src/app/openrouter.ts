import { createHash, randomBytes } from "node:crypto";

const OPENROUTER_ORIGIN = "https://openrouter.ai";
const OPENROUTER_API_BASE = `${OPENROUTER_ORIGIN}/api/v1`;
const DEFAULT_TIMEOUT_MS = 15_000;

export interface OpenRouterPkce {
  verifier: string;
  challenge: string;
  method: "S256";
  state: string;
}

export interface OpenRouterAuthorizationInput {
  callbackUrl: string;
  state: string;
  codeChallenge: string;
}

export interface OpenRouterOAuthExchangeInput {
  code: string;
  codeVerifier: string;
  codeChallengeMethod?: "S256";
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface OpenRouterOAuthExchange {
  key: string;
  userId: string | null;
}

export interface OpenRouterKeyMetadata {
  label: string | null;
  usage: number | null;
  limit: number | null;
  limitRemaining: number | null;
  isFreeTier: boolean | null;
}

export interface OpenRouterValidateOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class OpenRouterError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "OpenRouterError";
  }
}

export function createOpenRouterPkce(): OpenRouterPkce {
  const verifier = randomBytes(32).toString("base64url");
  return {
    verifier,
    challenge: createHash("sha256").update(verifier).digest("base64url"),
    method: "S256",
    state: randomBytes(24).toString("base64url"),
  };
}

/**
 * Builds the OpenRouter authorization URL. State is embedded in the callback
 * URL because OpenRouter's documented authorization parameters do not include
 * a top-level state parameter.
 */
export function createOpenRouterAuthorizationUrl(
  input: OpenRouterAuthorizationInput,
): string {
  const callback = new URL(input.callbackUrl);
  callback.searchParams.set("state", input.state);
  const authorization = new URL("/auth", OPENROUTER_ORIGIN);
  authorization.searchParams.set("callback_url", callback.toString());
  authorization.searchParams.set("code_challenge", input.codeChallenge);
  authorization.searchParams.set("code_challenge_method", "S256");
  return authorization.toString();
}

export async function exchangeOpenRouterOAuthCode(
  input: OpenRouterOAuthExchangeInput,
): Promise<OpenRouterOAuthExchange> {
  if (!input.code || !input.codeVerifier) {
    throw new OpenRouterError("OpenRouter OAuth code and verifier are required");
  }
  const fetchImpl = input.fetchImpl ?? fetch;
  const response = await fetchImpl(`${OPENROUTER_API_BASE}/auth/keys`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      code: input.code,
      code_verifier: input.codeVerifier,
      code_challenge_method: input.codeChallengeMethod ?? "S256",
    }),
    signal: AbortSignal.timeout(input.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });
  if (!response.ok) throw await responseError(response, "OAuth exchange");
  const value = (await response.json()) as { key?: unknown; user_id?: unknown };
  if (typeof value.key !== "string" || value.key.length === 0) {
    throw new OpenRouterError("OpenRouter OAuth exchange returned no API key");
  }
  return {
    key: value.key,
    userId: typeof value.user_id === "string" ? value.user_id : null,
  };
}

export async function validateOpenRouterKey(
  apiKey: string,
  options: OpenRouterValidateOptions = {},
): Promise<OpenRouterKeyMetadata> {
  if (!apiKey) throw new OpenRouterError("OpenRouter API key is required");
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(`${OPENROUTER_API_BASE}/key`, {
    headers: { authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });
  if (!response.ok) throw await responseError(response, "key validation");
  const body = (await response.json()) as { data?: Record<string, unknown> };
  const data = body.data;
  if (!data || typeof data !== "object") {
    throw new OpenRouterError("OpenRouter key validation returned malformed metadata");
  }
  return {
    label: stringOrNull(data.label),
    usage: numberOrNull(data.usage),
    limit: numberOrNull(data.limit),
    limitRemaining: numberOrNull(data.limit_remaining),
    isFreeTier: booleanOrNull(data.is_free_tier),
  };
}

async function responseError(response: Response, operation: string): Promise<OpenRouterError> {
  let code: string | undefined;
  try {
    const body = (await response.json()) as {
      error?: { code?: unknown };
    };
    if (typeof body.error?.code === "string") code = body.error.code.slice(0, 80);
  } catch {
    // Do not retain provider response bodies; they may include credential data.
  }
  return new OpenRouterError(
    `OpenRouter ${operation} failed (${response.status})`,
    response.status,
    code,
  );
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function booleanOrNull(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}
