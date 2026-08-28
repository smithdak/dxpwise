import { createHash, createHmac, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  AuthenticationError,
  AuthorizationError,
  CredentialCipher,
  CredentialEncryptionError,
  OpenRouterError,
  PROVIDER_LABELS,
  ProviderCredentialError,
  StoreNotFoundError,
  StoreValidationError,
  exchangeOpenRouterOAuthCode,
  listProviderModels,
  normalizeProviderModel,
  recommendedProviderModel,
  validateOpenRouterKey,
  type AppScope,
  type AppStore,
  type JsonValue,
  type Message,
  type OpenRouterKeyMetadata,
  type Principal,
  type ProviderConnection,
  type ProviderModel,
  type ProviderName,
  type StoredProviderConnection,
} from "./app/index.js";
import { createAgent, type Agent } from "./agent/index.js";
import { AnthropicProvider } from "./agent/providers/anthropic.js";
import { OpenAICompatibleProvider } from "./agent/providers/openai.js";
import {
  ProviderError,
  type ChatMessage,
  type ProviderCallSummary,
  type ProviderUsage,
} from "./agent/types.js";
import type { ClerkAuthenticator } from "./auth.js";
import { createClerkAuthenticatorFromEnv } from "./auth.js";
import { DEFAULT_KB_REF, kbCacheDir, webPassword } from "./config.js";
import { createPostgresStore } from "./db/index.js";
import { readCachedRef } from "./kb/fetch.js";
import { KbIndex } from "./kb/index.js";
import { loadKb } from "./kb/load.js";
import { loadKbFromDb } from "./kb/db-load.js";
import { getDatabase } from "./db/client.js";
import type { IndexedRecord } from "./kb/validate.js";
import type { LoadStats } from "./kb/load.js";

interface WebAskResult {
  question: string;
  answer: string;
  coverageLine?: string;
  coverageDeclaration?: "covered" | "not covered";
  citations: {
    cited?: string[];
    valid: string[];
    invalid: string[];
    ambiguous?: string[];
  };
  sources: Array<{
    id: string;
    where: string;
    confidence?: string;
    asOf?: string;
    urls: string[];
  }>;
  sourcesBlock: string;
  covered: boolean;
  provider: string;
  model: string;
  rounds?: number;
  toolCallsMade?: number;
  usage?: ProviderUsage;
  calls?: ProviderCallSummary[];
}

interface WebAgent {
  ask(
    question: string,
    history?: Array<Pick<ChatMessage, "role" | "content">>,
  ): Promise<WebAskResult>;
  providerName: string;
  model: string;
}

interface OpenRouterOperations {
  validateKey(apiKey: string): Promise<OpenRouterKeyMetadata>;
  exchangeCode(input: { code: string; codeVerifier: string }): Promise<{
    key: string;
    userId: string | null;
  }>;
}

interface ProviderModelOperations {
  list(provider: ProviderName, apiKey: string): Promise<ProviderModel[]>;
}

interface ByokAgentInput {
  apiKey: string;
  provider: ProviderName;
  model: string;
}

export interface WebServerOptions {
  port?: number;
  /** Optional bind address. Set this to 127.0.0.1 for local-only development. */
  host?: string;
  /** Override the KB snapshot directory (used by bundled/serverless deployments). */
  kbPath?: string;
  /** Override the staged SPA directory (used by bundled/serverless deployments). */
  webDistPath?: string;
  /** Local/server-managed agent. It is only used when durable BYOK mode is disabled. */
  agent?: WebAgent;
  /** `null` explicitly disables auto-discovery from Clerk environment variables. */
  authenticator?: ClerkAuthenticator | null;
  /** `null` explicitly disables auto-discovery from DATABASE_URL. */
  store?: AppStore | null;
  cipher?: CredentialCipher;
  openRouter?: OpenRouterOperations;
  providerModels?: ProviderModelOperations;
  /** Test/deployment seam; the default creates a provider-specific agent per request. */
  createByokAgent?: (input: ByokAgentInput) => WebAgent;
}

export type WebRequestHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

interface HitJson {
  id: string;
  kind: "op" | "work";
  platform?: string;
  version?: string;
  family?: string;
  title?: string;
  summary?: string;
  confidence?: string;
  as_of?: string;
  source_urls: string[];
  score: number;
}

interface PublicAskResponse {
  question: string;
  answer: string;
  coverageLine?: string;
  covered: boolean;
  citations: {
    cited: string[];
    valid: string[];
    invalid: string[];
    ambiguous: string[];
  };
  sources: WebAskResult["sources"];
  sourcesBlock: string;
  provider: string;
  model: string;
  chatId?: string;
  messageId?: string;
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

const SESSION_COOKIE = "dxpwise_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILS = 5;
const MAX_JSON_BODY_BYTES = 64 * 1024;
const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
const PROMPT_VERSION = "dxpwise-agent-v1";

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

function resolveKbDir(localPath?: string, ref?: string): string {
  return localPath ?? kbCacheDir(ref ?? DEFAULT_KB_REF);
}

function sha256(input: string): Buffer {
  return createHash("sha256").update(input).digest();
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.byteLength;
    if (bytes > MAX_JSON_BODY_BYTES) {
      req.resume();
      throw new HttpError(413, "request body is too large");
    }
    chunks.push(buffer);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("body must be an object");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "invalid JSON body");
  }
}

async function respondJson(res: ServerResponse, status: number, body: unknown): Promise<void> {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function respondText(res: ServerResponse, status: number, message: string): Promise<void> {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(message);
}

async function serveStatic(
  res: ServerResponse,
  distDir: string,
  urlPath: string,
): Promise<boolean> {
  try {
    if (!(await stat(distDir)).isDirectory()) return false;
  } catch {
    return false;
  }

  const relativePath = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const filePath = path.resolve(distDir, relativePath);
  if (filePath !== distDir && !filePath.startsWith(`${distDir}${path.sep}`)) {
    await respondText(res, 403, "forbidden");
    return true;
  }
  try {
    const data = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const immutable = relativePath.startsWith("assets/");
    res.writeHead(200, {
      "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
      "Content-Length": data.byteLength,
    });
    res.end(data);
    return true;
  } catch {
    if (path.extname(relativePath) !== "") return false;
    try {
      const indexData = await readFile(path.join(distDir, "index.html"));
      res.writeHead(200, {
        "Content-Type": CONTENT_TYPES[".html"],
        "Cache-Control": "no-cache",
        "Content-Length": indexData.byteLength,
      });
      res.end(indexData);
      return true;
    } catch {
      return false;
    }
  }
}

export async function createWebRequestHandler(
  opts: WebServerOptions = {},
): Promise<WebRequestHandler> {
  const localPath = opts.kbPath ?? process.env.DXPWISE_KB_PATH ?? process.env.OPEN_DXP_KB_PATH;
  let records: IndexedRecord[];
  let stats: LoadStats;
  let ref: string;
  let dir: string;

  const db = getDatabase();
  if (db && !localPath) {
    const loaded = await loadKbFromDb();
    records = loaded.records;
    stats = loaded.stats;
    ref = process.env.DXPWISE_KB_REF ?? process.env.OPEN_DXP_KB_REF ?? "db";
    dir = "db";
  } else {
    ref =
      process.env.DXPWISE_KB_REF ??
      process.env.OPEN_DXP_KB_REF ??
      (await readCachedRef()) ??
      DEFAULT_KB_REF;
    dir = resolveKbDir(localPath, ref);
    const loaded = await loadKb(dir);
    records = loaded.records;
    stats = loaded.stats;
  }
  if (records.length === 0) {
    throw new Error("no KB records — run `node scripts/seed-kb.mjs` or `dxpwise kb update`");
  }
  const index = new KbIndex(records);
  const agent = opts.agent;
  const distDir =
    opts.webDistPath ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "web-dist");
  const authenticator =
    opts.authenticator === undefined
      ? createClerkAuthenticatorFromEnv()
      : (opts.authenticator ?? undefined);
  const store = opts.store === undefined ? createPostgresStore() : (opts.store ?? undefined);
  const password = webPassword();
  const sessionSecret = password ? scryptSync(password, "dxpwise-web-session-v1", 32) : undefined;
  const authMode = authenticator ? "clerk" : sessionSecret ? "passphrase" : "open";
  const authRequired = Boolean(authenticator || sessionSecret);
  const openRouter: OpenRouterOperations = opts.openRouter ?? {
    validateKey: (apiKey) => validateOpenRouterKey(apiKey),
    exchangeCode: (input) => exchangeOpenRouterOAuthCode(input),
  };
  const providerModels: ProviderModelOperations = opts.providerModels ?? {
    list: (provider, apiKey) => listProviderModels(provider, apiKey),
  };
  let cipher = opts.cipher;
  const loginFails = new Map<string, { count: number; windowStart: number }>();

  if (process.env.NODE_ENV === "production" && !authenticator) {
    throw new Error("Clerk authentication is required in production");
  }

  function getCipher(): CredentialCipher {
    cipher ??= CredentialCipher.fromEnv();
    return cipher;
  }

  let providerConnectionsReady = false;
  let providerConnectionsReason = "Durable storage is not configured for this deployment.";
  if (store) {
    try {
      getCipher();
      providerConnectionsReady = true;
      providerConnectionsReason = "";
    } catch {
      providerConnectionsReason =
        "Encrypted provider credential storage is not configured for this deployment.";
    }
  }

  function requireProviderCredentialStorage(): CredentialCipher {
    if (!store) throw new HttpError(503, "durable storage is not configured");
    if (!providerConnectionsReady) {
      throw new HttpError(503, "encrypted provider credential storage is not configured");
    }
    return getCipher();
  }

  function createByokAgent(input: ByokAgentInput): WebAgent {
    if (opts.createByokAgent) return opts.createByokAgent(input);
    const provider =
      input.provider === "anthropic"
        ? new AnthropicProvider(input.model, input.apiKey)
        : input.provider === "openrouter"
          ? new OpenAICompatibleProvider(
              input.model,
              input.apiKey,
              OPENROUTER_BASE_URL,
              "openrouter",
            )
          : new OpenAICompatibleProvider(input.model, input.apiKey);
    return createAgent({ index, records, kbRef: ref, kbRoot: dir }, provider) satisfies Agent;
  }

  function signSession(expiresAtMs: number): string {
    const mac = createHmac("sha256", sessionSecret!).update(String(expiresAtMs)).digest();
    return `${expiresAtMs}.${mac.toString("base64url")}`;
  }

  function sessionCookieValue(req: IncomingMessage): string | undefined {
    const header = req.headers.cookie;
    if (!header) return undefined;
    for (const part of header.split(";")) {
      const eq = part.indexOf("=");
      if (eq === -1) continue;
      if (part.slice(0, eq).trim() === SESSION_COOKIE) return part.slice(eq + 1).trim();
    }
    return undefined;
  }

  function verifySession(req: IncomingMessage): boolean {
    if (!sessionSecret) return false;
    const token = sessionCookieValue(req);
    if (!token) return false;
    const dot = token.indexOf(".");
    if (dot <= 0) return false;
    const expires = token.slice(0, dot);
    const expiresAt = Number(expires);
    if (!Number.isInteger(expiresAt) || expiresAt < Date.now()) return false;
    let supplied: Buffer;
    try {
      supplied = Buffer.from(token.slice(dot + 1), "base64url");
    } catch {
      return false;
    }
    const expected = createHmac("sha256", sessionSecret).update(expires).digest();
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }

  async function authenticate(req: IncomingMessage): Promise<Principal | undefined> {
    if (authenticator) {
      try {
        return await authenticator.authenticate(req);
      } catch {
        return undefined;
      }
    }
    if (sessionSecret && !verifySession(req)) return undefined;
    return {
      userId: "local",
      orgId: null,
      sessionId: sessionSecret ? "passphrase-session" : "local-session",
      displayName: "Local user",
    };
  }

  function loginLockedOut(ip: string): boolean {
    const entry = loginFails.get(ip);
    if (!entry) return false;
    if (Date.now() - entry.windowStart > LOGIN_WINDOW_MS) {
      loginFails.delete(ip);
      return false;
    }
    return entry.count >= LOGIN_MAX_FAILS;
  }

  function recordLoginFail(ip: string): void {
    const now = Date.now();
    const entry = loginFails.get(ip);
    if (!entry || now - entry.windowStart > LOGIN_WINDOW_MS) {
      loginFails.set(ip, { count: 1, windowStart: now });
      return;
    }
    entry.count += 1;
  }

  async function handleLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!sessionSecret || authenticator) {
      throw new HttpError(400, "passphrase authentication is not configured");
    }
    const ip = req.socket.remoteAddress ?? "unknown";
    if (loginLockedOut(ip)) {
      throw new HttpError(429, "too many failed attempts — wait 10 minutes");
    }
    const body = await readJsonBody(req);
    const supplied = typeof body.password === "string" ? body.password : "";
    const matches = supplied.length > 0 && timingSafeEqual(sha256(supplied), sha256(password!));
    if (!matches) {
      recordLoginFail(ip);
      throw new HttpError(401, "incorrect passphrase");
    }
    loginFails.delete(ip);
    const secure =
      (req.socket as { encrypted?: boolean }).encrypted ||
      req.headers["x-forwarded-proto"] === "https"
        ? "; Secure"
        : "";
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE}=${signSession(Date.now() + SESSION_TTL_MS)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`,
    );
    await respondJson(res, 200, { ok: true });
  }

  async function requireScope(principal: Principal): Promise<AppScope> {
    if (!store) throw new HttpError(503, "durable storage is not configured");
    return store.syncPrincipal(principal);
  }

  async function currentConnection(
    scope: AppScope,
    requestedId?: string,
  ): Promise<ProviderConnection | undefined> {
    if (!store) return undefined;
    const connections = await store.listProviderConnections(scope);
    const active = connections.filter((connection) => connection.status === "active");
    if (requestedId) return active.find((connection) => connection.id === requestedId);
    return (
      active.find(
        (connection) =>
          connection.isDefault &&
          connection.scope === "user" &&
          connection.ownerUserId === scope.userId,
      ) ??
      active.find((connection) => connection.isDefault && connection.scope === "workspace") ??
      active.find(
        (connection) => connection.scope === "user" && connection.ownerUserId === scope.userId,
      ) ??
      active.find((connection) => connection.scope === "workspace")
    );
  }

  async function userConnections(
    scope: AppScope,
    provider?: ProviderName,
  ): Promise<ProviderConnection[]> {
    if (!store) return [];
    return (await store.listProviderConnections(scope)).filter(
      (connection) =>
        connection.scope === "user" &&
        connection.ownerUserId === scope.userId &&
        (!provider || connection.provider === provider),
    );
  }

  async function statusResponse(
    principal: Principal | undefined,
  ): Promise<Record<string, unknown>> {
    let scope: AppScope | undefined;
    let connection: ProviderConnection | undefined;
    let persistenceHealthy = Boolean(store);
    if (store && principal) {
      try {
        scope = await store.syncPrincipal(principal);
        connection = await currentConnection(scope);
      } catch (error) {
        persistenceHealthy = false;
        const message =
          error instanceof Error ? `${error.name}: ${error.message}` : "unknown error";
        console.error(`[dxpwise] persistence readiness check failed: ${message}`);
      }
    }

    const providerConnectionsAvailable = providerConnectionsReady && persistenceHealthy;
    const currentProviderConnectionsReason = !store
      ? providerConnectionsReason
      : !persistenceHealthy
        ? "Durable storage is temporarily unavailable."
        : providerConnectionsReason;
    const agentStatus = store
      ? !providerConnectionsAvailable
        ? {
            available: false,
            reason: currentProviderConnectionsReason,
          }
        : connection
          ? { available: true, provider: connection.provider, model: connection.model }
          : {
              available: false,
              reason: principal
                ? persistenceHealthy
                  ? "Connect an AI provider in Settings to ask questions."
                  : "Durable storage is temporarily unavailable."
                : "Sign in to connect an AI provider.",
            }
      : agent
        ? { available: true, provider: agent.providerName, model: agent.model }
        : { available: false, reason: "No server-managed LLM provider is configured." };

    return {
      ref,
      ops: stats.ops,
      work: stats.work,
      agent: agentStatus,
      auth: {
        required: authRequired,
        authenticated: Boolean(principal),
        mode: authMode,
        ...(principal
          ? {
              user: {
                id: principal.userId,
                ...(principal.displayName ? { name: principal.displayName } : {}),
                ...(principal.primaryEmail ? { email: principal.primaryEmail } : {}),
              },
            }
          : {}),
        ...(scope
          ? {
              workspace: {
                id: scope.workspaceId,
                ...(scope.orgRole ? { role: scope.orgRole } : {}),
              },
            }
          : {}),
      },
      persistence: { available: Boolean(store), healthy: persistenceHealthy },
      providerConnections: {
        available: providerConnectionsAvailable,
        ...(currentProviderConnectionsReason ? { reason: currentProviderConnectionsReason } : {}),
      },
    };
  }

  function settingsResponse(
    connection?: ProviderConnection,
    metadata?: OpenRouterKeyMetadata,
  ): Record<string, unknown> {
    if (!connection) return { configured: false };
    return {
      id: connection.id,
      provider: connection.provider,
      configured: connection.status === "active",
      status: connection.status,
      authMethod: connection.authMethod === "openrouter_oauth" ? "oauth" : "api_key",
      label: connection.label,
      keyLastFour: connection.lastFour,
      model: connection.model,
      isDefault: connection.isDefault,
      metadata: {
        scope: connection.scope,
        lastValidatedAt: connection.lastValidatedAt?.toISOString() ?? null,
        lastUsedAt: connection.lastUsedAt?.toISOString() ?? null,
        ...(metadata
          ? {
              usage: metadata.usage,
              limit: metadata.limit,
              limitRemaining: metadata.limitRemaining,
              isFreeTier: metadata.isFreeTier,
            }
          : {}),
      },
    };
  }

  function providerSettingsResponse(connections: ProviderConnection[]): Record<string, unknown> {
    const active = connections.filter((connection) => connection.status === "active");
    return {
      connections: connections.map((connection) => settingsResponse(connection)),
      defaultConnectionId:
        active.find((connection) => connection.isDefault)?.id ?? active[0]?.id ?? null,
    };
  }

  async function saveConnection(
    scope: AppScope,
    provider: ProviderName,
    secret: string,
    authMethod: "openrouter_oauth" | "api_key",
    label: string,
    model: string,
    metadata?: OpenRouterKeyMetadata,
    providerAccountId?: string | null,
  ): Promise<Record<string, unknown>> {
    if (!store) throw new HttpError(503, "durable storage is not configured");
    const id = randomUUID();
    const encryptedSecret = requireProviderCredentialStorage().encrypt(secret, {
      connectionId: id,
      scope: "user",
      ownerId: scope.userId,
      provider,
    });
    const existing = await userConnections(scope, provider);
    const duplicate = existing.find(
      (connection) => connection.fingerprint === encryptedSecret.fingerprint,
    );
    if (duplicate) {
      await store.setProviderConnectionValidation(scope, duplicate.id, {
        valid: true,
        providerAccountId,
      });
      const updated = await store.updateProviderConnection(scope, duplicate.id, {
        model,
        isDefault: true,
      });
      return settingsResponse(
        { ...updated, status: "active", lastValidatedAt: new Date() },
        metadata,
      );
    }

    const created = await store.createProviderConnection(scope, {
      id,
      scope: "user",
      provider,
      authMethod,
      label,
      model,
      isDefault: true,
      providerAccountId,
      encryptedSecret,
    });
    await store.setProviderConnectionValidation(scope, created.id, {
      valid: true,
      providerAccountId,
    });
    for (const old of existing) {
      await store.revokeProviderConnection(scope, old.id);
    }
    return settingsResponse({ ...created, lastValidatedAt: new Date() }, metadata);
  }

  async function saveApiKey(
    scope: AppScope,
    provider: ProviderName,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    requireProviderCredentialStorage();
    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (!apiKey || apiKey.length > 8192) {
      throw new HttpError(400, `a valid ${PROVIDER_LABELS[provider]} API key is required`);
    }
    let metadata: OpenRouterKeyMetadata | undefined;
    let models: ProviderModel[] = [];
    if (provider === "openrouter") metadata = await openRouter.validateKey(apiKey);
    else models = await providerModels.list(provider, apiKey);
    const model =
      body.model === undefined
        ? recommendedProviderModel(provider, models)
        : normalizeProviderModel(body.model, provider);
    return saveConnection(
      scope,
      provider,
      apiKey,
      "api_key",
      metadata?.label?.trim() || PROVIDER_LABELS[provider],
      model,
      metadata,
    );
  }

  async function handleSettings(
    req: IncomingMessage,
    res: ServerResponse,
    scope: AppScope,
    pathname: string,
  ): Promise<void> {
    if (!store) throw new HttpError(503, "durable storage is not configured");
    if (pathname === "/api/settings/openrouter/oauth/exchange") {
      if (req.method !== "POST") throw new HttpError(405, "POST required");
      requireProviderCredentialStorage();
      const body = await readJsonBody(req);
      const code = typeof body.code === "string" ? body.code.trim() : "";
      const codeVerifier = typeof body.codeVerifier === "string" ? body.codeVerifier.trim() : "";
      if (!code || code.length > 4096 || codeVerifier.length < 43 || codeVerifier.length > 128) {
        throw new HttpError(400, "valid OpenRouter OAuth code and verifier are required");
      }
      const exchanged = await openRouter.exchangeCode({ code, codeVerifier });
      const metadata = await openRouter.validateKey(exchanged.key);
      await respondJson(
        res,
        200,
        await saveConnection(
          scope,
          "openrouter",
          exchanged.key,
          "openrouter_oauth",
          metadata.label?.trim() || "OpenRouter",
          recommendedProviderModel("openrouter", []),
          metadata,
          exchanged.userId,
        ),
      );
      return;
    }

    if (pathname === "/api/settings/providers") {
      if (req.method !== "GET") throw new HttpError(405, "GET required");
      await respondJson(res, 200, providerSettingsResponse(await userConnections(scope)));
      return;
    }

    const modelsMatch = /^\/api\/settings\/providers\/([^/]+)\/models$/.exec(pathname);
    if (modelsMatch) {
      if (req.method !== "GET") throw new HttpError(405, "GET required");
      const connectionId = decodePathSegment(modelsMatch[1], "provider connection id");
      const connection = await currentConnection(scope, connectionId);
      if (!connection) throw new StoreNotFoundError("provider connection");
      const stored = await store.getProviderConnectionForUse(scope, connection.id);
      if (!stored) throw new StoreNotFoundError("provider connection");
      const apiKey = getCipher().decrypt(stored.encryptedSecret, connectionSecretContext(stored));
      await respondJson(res, 200, {
        provider: connection.provider,
        models: await providerModels.list(connection.provider, apiKey),
      });
      return;
    }

    const providerMatch = /^\/api\/settings\/providers\/(openrouter|openai|anthropic)$/.exec(
      pathname,
    );
    if (providerMatch) {
      if (req.method !== "PUT") throw new HttpError(405, "PUT required");
      const provider = providerMatch[1] as ProviderName;
      await respondJson(res, 200, await saveApiKey(scope, provider, await readJsonBody(req)));
      return;
    }

    const connectionMatch = /^\/api\/settings\/providers\/([^/]+)$/.exec(pathname);
    if (connectionMatch) {
      const connectionId = decodePathSegment(connectionMatch[1], "provider connection id");
      if (req.method === "PATCH") {
        const body = await readJsonBody(req);
        const connection = await currentConnection(scope, connectionId);
        if (!connection) throw new StoreNotFoundError("provider connection");
        const updated = await store.updateProviderConnection(scope, connection.id, {
          ...(body.model === undefined
            ? {}
            : { model: normalizeProviderModel(body.model, connection.provider) }),
          ...(typeof body.isDefault === "boolean" ? { isDefault: body.isDefault } : {}),
        });
        await respondJson(res, 200, settingsResponse(updated));
        return;
      }
      if (req.method === "DELETE") {
        await store.revokeProviderConnection(scope, connectionId);
        await respondJson(res, 200, { configured: false });
        return;
      }
      throw new HttpError(405, "PATCH or DELETE required");
    }

    // Compatibility alias for the original OpenRouter-only client.
    if (pathname === "/api/settings/openrouter") {
      if (req.method === "GET") {
        const connection = (await userConnections(scope, "openrouter")).find(
          (candidate) => candidate.status === "active",
        );
        await respondJson(res, 200, settingsResponse(connection));
        return;
      }
      if (req.method === "PUT") {
        await respondJson(res, 200, await saveApiKey(scope, "openrouter", await readJsonBody(req)));
        return;
      }
      if (req.method === "DELETE") {
        for (const connection of await userConnections(scope, "openrouter")) {
          await store.revokeProviderConnection(scope, connection.id);
        }
        await respondJson(res, 200, { configured: false });
        return;
      }
      throw new HttpError(405, "GET, PUT, or DELETE required");
    }

    throw new HttpError(404, "unknown endpoint");
  }

  async function handleChats(
    req: IncomingMessage,
    res: ServerResponse,
    scope: AppScope,
    pathname: string,
  ): Promise<void> {
    if (!store) throw new HttpError(503, "durable storage is not configured");
    if (req.method !== "GET") throw new HttpError(405, "GET required");
    if (pathname === "/api/chats") {
      const chats = await store.listChats(scope, 50);
      await respondJson(res, 200, { chats: chats.map(chatSummary) });
      return;
    }
    const match = /^\/api\/chats\/([^/]+)$/.exec(pathname);
    if (!match) throw new HttpError(404, "unknown endpoint");
    let chatId: string;
    try {
      chatId = decodeURIComponent(match[1]);
    } catch {
      throw new HttpError(400, "invalid chat id");
    }
    const chat = await store.getChat(scope, chatId);
    if (!chat) throw new StoreNotFoundError("chat");
    const messages = await store.listMessages(scope, chatId);
    await respondJson(res, 200, {
      chat: chatSummary(chat),
      messages: messages.map(publicMessage),
    });
  }

  async function handlePersistedAsk(
    req: IncomingMessage,
    res: ServerResponse,
    scope: AppScope,
  ): Promise<void> {
    if (!store) throw new HttpError(503, "durable storage is not configured");
    const body = await readJsonBody(req);
    const question = typeof body.q === "string" ? body.q.trim() : "";
    const requestedChatId = typeof body.chatId === "string" ? body.chatId.trim() : "";
    const requestedConnectionId =
      typeof body.providerConnectionId === "string" ? body.providerConnectionId.trim() : "";
    if (!question) throw new HttpError(400, "q required");
    if (question.length > 16_000) throw new HttpError(400, "question is too long");

    const connection = await currentConnection(scope, requestedConnectionId || undefined);
    if (!connection) {
      throw new HttpError(
        409,
        requestedConnectionId
          ? "That AI provider connection is not available. Choose another connection."
          : "Connect an AI provider in Settings before asking a question.",
      );
    }
    const stored = await store.getProviderConnectionForUse(scope, connection.id);
    if (!stored)
      throw new HttpError(
        409,
        `Reconnect ${PROVIDER_LABELS[connection.provider]} before asking a question.`,
      );
    const apiKey = getCipher().decrypt(stored.encryptedSecret, connectionSecretContext(stored));
    const requestedModel =
      body.model === undefined
        ? connection.model
        : normalizeProviderModel(body.model, connection.provider);
    const byokAgent = createByokAgent({
      apiKey,
      provider: connection.provider,
      model: requestedModel,
    });

    const chat = requestedChatId
      ? await store.getChat(scope, requestedChatId)
      : await store.createChat(scope, {
          title: titleFromQuestion(question),
          visibility: "private",
        });
    if (!chat) throw new StoreNotFoundError("chat");
    const existingMessages = await store.listMessages(scope, chat.id);
    const history = existingMessages
      .filter(
        (message): message is Message & { textContent: string } =>
          message.status === "complete" && Boolean(message.textContent),
      )
      .map((message) => ({ role: message.role, content: message.textContent }));
    const pending = await store.beginGeneration(scope, {
      chatId: chat.id,
      content: question,
      providerConnectionId: connection.id,
      provider: connection.provider,
      model: byokAgent.model,
      kbRef: ref,
      promptVersion: PROMPT_VERSION,
    });

    let result: WebAskResult;
    try {
      result = await byokAgent.ask(question, history);
    } catch (error) {
      if (error instanceof ProviderError && (error.status === 401 || error.status === 403)) {
        await store
          .setProviderConnectionValidation(scope, connection.id, { valid: false })
          .catch(() => undefined);
      }
      await store
        .failGeneration(scope, {
          generationId: pending.generation.id,
          errorCode: "provider_request_failed",
        })
        .catch(() => undefined);
      throw new HttpError(
        502,
        `${PROVIDER_LABELS[connection.provider]} could not answer this question. Check the connection and model, then try again.`,
      );
    }

    const resolvedModel = result.calls?.at(-1)?.model ?? result.model;
    const publicResult = normalizeAskResult({ ...result, model: resolvedModel }, question, chat.id);
    const completed = await store.completeGeneration(scope, {
      generationId: pending.generation.id,
      content: publicResult.answer,
      metadata: {
        result: toJsonValue(publicResult),
        generation: toJsonValue({
          usage: result.usage ?? {},
          calls: result.calls ?? [],
          requestedModel,
          resolvedModel,
        }),
      },
      inputTokens: result.usage?.inputTokens ?? null,
      outputTokens: result.usage?.outputTokens ?? null,
      totalTokens: result.usage?.totalTokens ?? null,
      costUsdMicros:
        result.usage?.costUsd === undefined ? null : Math.round(result.usage.costUsd * 1_000_000),
      rounds: result.rounds ?? null,
      toolCalls: result.toolCallsMade ?? null,
      finishReason: "stop",
      resolvedModel,
      citations: citationSnapshots(publicResult.citations.valid, records),
    });
    await respondJson(res, 200, {
      ...publicResult,
      messageId: completed.responseMessageId ?? undefined,
    });
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const pathname = url.pathname;
    if (pathname.startsWith("/api/")) {
      if (pathname === "/api/auth/login") {
        if (req.method !== "POST") throw new HttpError(405, "POST required");
        await handleLogin(req, res);
        return;
      }
      if (pathname === "/api/auth/logout") {
        if (req.method !== "POST") throw new HttpError(405, "POST required");
        res.setHeader(
          "Set-Cookie",
          `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
        );
        await respondJson(res, 200, { ok: true });
        return;
      }

      const principal = await authenticate(req);
      if (pathname === "/api/status") {
        if (req.method !== "GET") throw new HttpError(405, "GET required");
        await respondJson(res, 200, await statusResponse(principal));
        return;
      }
      if (!principal) {
        throw new AuthenticationError(
          authMode === "clerk"
            ? "unauthorized — sign in to DXPwise"
            : "unauthorized — sign in with the server passphrase",
        );
      }

      if (pathname === "/api/search") {
        if (req.method !== "GET") throw new HttpError(405, "GET required");
        const q = url.searchParams.get("q") ?? "";
        const platform = url.searchParams.get("platform") ?? undefined;
        const version = url.searchParams.get("version") ?? undefined;
        const family = url.searchParams.get("family") ?? undefined;
        const kindParam = url.searchParams.get("kind");
        const kind = kindParam === "op" || kindParam === "work" ? kindParam : undefined;
        const parsedLimit = Number.parseInt(url.searchParams.get("limit") ?? "25", 10);
        const limit = Math.min(Math.max(Number.isNaN(parsedLimit) ? 25 : parsedLimit, 1), 50);
        const hits = index
          .search(q, { platform, version, family, kind }, limit)
          .map<HitJson>((hit) => ({
            id: hit.record.id,
            kind: hit.record.kind,
            platform: hit.record.platform,
            version: hit.record.platformVersion,
            family: hit.record.family,
            title: hit.record.title,
            summary: hit.record.summary,
            confidence: hit.record.confidence,
            as_of: hit.record.asOf,
            source_urls: hit.record.sourceUrls,
            score: Number(hit.score.toFixed(4)),
          }));
        await respondJson(res, 200, {
          kb_ref: ref,
          total_ops: stats.ops,
          total_work: stats.work,
          query: { q, platform, version, family, kind },
          hits,
        });
        return;
      }

      if (pathname === "/api/ask") {
        if (req.method !== "POST") throw new HttpError(405, "POST required");
        if (store) {
          await handlePersistedAsk(req, res, await requireScope(principal));
          return;
        }
        if (!agent) {
          throw new HttpError(
            503,
            "Agent not configured — connect durable BYOK storage or configure a server provider.",
          );
        }
        const body = await readJsonBody(req);
        const question = typeof body.q === "string" ? body.q.trim() : "";
        if (!question) throw new HttpError(400, "q required");
        try {
          await respondJson(res, 200, await agent.ask(question));
        } catch {
          throw new HttpError(502, "The configured provider could not answer this question.");
        }
        return;
      }

      if (pathname.startsWith("/api/chats")) {
        await handleChats(req, res, await requireScope(principal), pathname);
        return;
      }
      if (
        pathname.startsWith("/api/settings/openrouter") ||
        pathname.startsWith("/api/settings/providers")
      ) {
        await handleSettings(req, res, await requireScope(principal), pathname);
        return;
      }
      throw new HttpError(404, "unknown endpoint");
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      await respondText(res, 405, "method not allowed");
      return;
    }
    const served = await serveStatic(res, distDir, pathname);
    if (!served) {
      await respondText(res, 404, "web UI not built — run `pnpm run build:web` and reinstall");
    }
  }

  return async (req, res) => {
    try {
      await handle(req, res);
    } catch (error: unknown) {
      if (res.headersSent) {
        res.end();
        return;
      }
      const mapped = publicHttpError(error);
      if (req.url?.startsWith("/api/")) {
        await respondJson(res, mapped.status, { error: mapped.message });
      } else {
        await respondText(res, mapped.status, mapped.message);
      }
    }
  };
}

export async function startWebServer(opts: WebServerOptions = {}): Promise<{
  port: number;
  close: () => void;
}> {
  const requestHandler = await createWebRequestHandler(opts);
  const port = opts.port ?? 8930;
  const host = opts.host ?? "127.0.0.1";
  const server = createServer((req, res) => {
    void requestHandler(req, res);
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      const address = server.address();
      const boundPort = typeof address === "object" && address ? address.port : port;
      resolve({
        port: boundPort,
        close: () => server.close(),
      });
    });
  });
}

function connectionSecretContext(connection: StoredProviderConnection) {
  const ownerId = connection.scope === "user" ? connection.ownerUserId : connection.workspaceId;
  if (!ownerId) throw new CredentialEncryptionError("provider credential owner is missing");
  return {
    connectionId: connection.id,
    scope: connection.scope,
    ownerId,
    provider: connection.provider,
  };
}

function normalizeAskResult(
  result: WebAskResult,
  question: string,
  chatId: string,
): PublicAskResponse {
  return {
    question,
    answer: result.answer,
    ...(result.coverageLine ? { coverageLine: result.coverageLine } : {}),
    covered: result.covered,
    citations: {
      cited: result.citations.cited ?? result.citations.valid,
      valid: result.citations.valid,
      invalid: result.citations.invalid,
      ambiguous: result.citations.ambiguous ?? [],
    },
    sources: result.sources,
    sourcesBlock: result.sourcesBlock,
    provider: result.provider,
    model: result.model,
    chatId,
  };
}

function citationSnapshots(valid: string[], records: IndexedRecord[]) {
  const seen = new Set<string>();
  const snapshots = [];
  for (const citation of valid) {
    const matches = records.filter(
      (record) =>
        record.qualifiedId.toLowerCase() === citation.toLowerCase() || record.id === citation,
    );
    if (matches.length !== 1) continue;
    const record = matches[0];
    if (seen.has(record.qualifiedId)) continue;
    seen.add(record.qualifiedId);
    snapshots.push({
      recordId: record.qualifiedId,
      recordContentHash: createHash("sha256")
        .update(
          JSON.stringify({
            id: record.qualifiedId,
            text: record.text,
            sourceUrls: record.sourceUrls,
            asOf: record.asOf ?? null,
            confidence: record.confidence ?? null,
          }),
        )
        .digest("hex"),
      platform: record.platform ?? null,
      platformVersion: record.platformVersion ?? null,
      confidence: record.confidence ?? null,
      asOf: record.asOf ?? null,
      sourceUrls: record.sourceUrls,
    });
  }
  return snapshots;
}

function chatSummary(chat: {
  id: string;
  title: string | null;
  visibility: string;
  updatedAt: Date;
  lastMessageAt: Date | null;
}) {
  return {
    id: chat.id,
    title: chat.title ?? "Untitled chat",
    visibility: chat.visibility,
    updatedAt: chat.updatedAt.toISOString(),
    lastMessageAt: chat.lastMessageAt?.toISOString() ?? null,
  };
}

function publicMessage(message: Message) {
  return {
    id: message.id,
    role: message.role,
    content: message.textContent ?? "",
    metadata: message.metadata,
    createdAt: message.createdAt.toISOString(),
  };
}

function titleFromQuestion(question: string): string {
  const normalized = question.replace(/\s+/g, " ").trim();
  return normalized.length <= 96 ? normalized : `${normalized.slice(0, 93).trimEnd()}…`;
}

function decodePathSegment(value: string, label: string): string {
  try {
    const decoded = decodeURIComponent(value).trim();
    if (!decoded || decoded.length > 256) throw new Error("invalid path segment");
    return decoded;
  } catch {
    throw new HttpError(400, `invalid ${label}`);
  }
}

function toJsonValue(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue;
}

function publicHttpError(error: unknown): { status: number; message: string } {
  if (error instanceof HttpError) return error;
  if (error instanceof AuthenticationError) return { status: 401, message: error.message };
  if (error instanceof AuthorizationError) return { status: 403, message: error.message };
  if (error instanceof StoreNotFoundError) return { status: 404, message: error.message };
  if (error instanceof StoreValidationError) return { status: 400, message: error.message };
  if (error instanceof ProviderCredentialError) {
    if (error.message === "a valid provider model id is required") {
      return { status: 400, message: error.message };
    }
    if (error.status === 401 || error.status === 403) {
      return {
        status: 400,
        message: `${PROVIDER_LABELS[error.provider]} rejected that credential.`,
      };
    }
    return {
      status: 502,
      message: `${PROVIDER_LABELS[error.provider]} could not load the available models.`,
    };
  }
  if (error instanceof OpenRouterError) {
    if (error.status === 401 || error.status === 403) {
      return { status: 400, message: "OpenRouter rejected that credential." };
    }
    return { status: 502, message: "OpenRouter could not complete the connection." };
  }
  if (error instanceof CredentialEncryptionError) {
    return {
      status: 503,
      message: "Provider credential storage is not configured or is unavailable.",
    };
  }
  return { status: 500, message: "internal server error" };
}
