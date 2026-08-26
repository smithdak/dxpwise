export interface SearchFilters {
  q: string;
  platform?: string;
  version?: string;
  family?: string;
  kind?: "op" | "work";
}

export interface SearchHit {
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

export interface SearchResponse {
  kb_ref: string;
  total_ops: number;
  total_work: number;
  query: SearchFilters;
  hits: SearchHit[];
}

export interface StatusResponse {
  ref: string;
  ops: number;
  work: number;
  agent?: { available: boolean; provider?: string; model?: string; reason?: string };
  auth?: {
    required: boolean;
    authenticated: boolean;
    mode?: "clerk" | "passphrase" | "open" | "none";
    user?: { id: string; name?: string; email?: string };
    workspace?: { id: string; name?: string; slug?: string; role?: string };
  };
  persistence?: { available: boolean; healthy?: boolean };
  providerConnections?: { available: boolean; reason?: string };
}

export interface AskResponse {
  question: string;
  answer: string;
  coverage_line?: string;
  coverageLine?: string;
  covered: boolean;
  citations: { cited: string[]; valid: string[]; invalid: string[]; ambiguous?: string[] };
  sources: Array<{
    id: string;
    where: string;
    confidence?: string;
    asOf?: string;
    urls: string[];
  }>;
  sourcesBlock: string;
  provider: string;
  model: string;
  chatId?: string;
  messageId?: string;
}

export interface ChatSummary {
  id: string;
  title: string;
  visibility: string;
  updatedAt: string;
  lastMessageAt?: string | null;
}

export interface PersistedMessage {
  id: string;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

export interface ChatThread {
  chat: ChatSummary;
  messages: PersistedMessage[];
}

export type ProviderName = "openrouter" | "openai" | "anthropic";

export interface ProviderConnectionSettings {
  id: string;
  provider: ProviderName;
  configured: boolean;
  status: "active" | "invalid" | "revoked";
  authMethod?: "oauth" | "api_key" | string;
  label?: string;
  keyLastFour?: string;
  model: string;
  isDefault: boolean;
  metadata?: Record<string, unknown>;
}

export interface ProviderSettingsResponse {
  connections: ProviderConnectionSettings[];
  defaultConnectionId?: string | null;
}

export interface ProviderModel {
  id: string;
  name: string;
}

export interface ProviderModelsResponse {
  provider: ProviderName;
  models: ProviderModel[];
}

type AuthTokenProvider = () => Promise<string | null>;

let authTokenProvider: AuthTokenProvider | undefined;

export function setAuthTokenProvider(provider?: AuthTokenProvider): void {
  authTokenProvider = provider;
}

function buildParams(f: SearchFilters, limit: number): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q);
  if (f.platform) p.set("platform", f.platform);
  if (f.version) p.set("version", f.version);
  if (f.family) p.set("family", f.family);
  if (f.kind) p.set("kind", f.kind);
  p.set("limit", String(limit));
  return p;
}

export const UNAUTHORIZED_EVENT = "dxpwise:unauthorized";

async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = await authTokenProvider?.();
  if (token) headers.set("authorization", `Bearer ${token}`);
  return fetch(input, { ...init, headers, credentials: "same-origin" });
}

async function guard(res: Response, fallback: string): Promise<Response> {
  if (res.status === 401) {
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
    throw new Error("Session expired — sign in again.");
  }
  if (!res.ok) throw new Error(fallback);
  return res;
}

export async function fetchSearch(f: SearchFilters, limit = 25): Promise<SearchResponse> {
  const res = await apiFetch(`/api/search?${buildParams(f, limit)}`);
  await guard(res, `search failed (${res.status})`);
  return res.json();
}

export async function fetchStatus(): Promise<StatusResponse> {
  const res = await apiFetch("/api/status");
  await guard(res, `status failed (${res.status})`);
  return res.json();
}

export async function fetchAsk(input: {
  q: string;
  chatId?: string;
  providerConnectionId?: string;
  model?: string;
}): Promise<AskResponse> {
  const res = await apiFetch("/api/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    await guard(res, `ask failed (${res.status})`);
    throw new Error(`ask failed (${res.status})`);
  }
  if (!res.ok) {
    await guard(res, (body as { error?: string }).error ?? `ask failed (${res.status})`);
    throw new Error((body as { error?: string }).error ?? `ask failed (${res.status})`);
  }
  return body as AskResponse;
}

export async function login(password: string): Promise<void> {
  const res = await apiFetch("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `sign-in failed (${res.status})`);
}

export async function logout(): Promise<void> {
  await apiFetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
}

async function apiJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, init);
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    await guard(res, body.error ?? `request failed (${res.status})`);
    throw new Error(body.error ?? `request failed (${res.status})`);
  }
  return body;
}

export async function fetchChats(): Promise<{ chats: ChatSummary[] }> {
  return apiJson("/api/chats");
}

export async function fetchChat(chatId: string): Promise<ChatThread> {
  return apiJson(`/api/chats/${encodeURIComponent(chatId)}`);
}

export async function fetchProviderSettings(): Promise<ProviderSettingsResponse> {
  return apiJson("/api/settings/providers");
}

export async function saveProviderKey(input: {
  provider: ProviderName;
  apiKey: string;
  model?: string;
}): Promise<ProviderConnectionSettings> {
  return apiJson(`/api/settings/providers/${input.provider}`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ apiKey: input.apiKey, ...(input.model ? { model: input.model } : {}) }),
  });
}

export async function updateProviderConnection(
  connectionId: string,
  input: { model?: string; isDefault?: boolean },
): Promise<ProviderConnectionSettings> {
  return apiJson(`/api/settings/providers/${encodeURIComponent(connectionId)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}

export async function disconnectProvider(connectionId: string): Promise<void> {
  const res = await apiFetch(`/api/settings/providers/${encodeURIComponent(connectionId)}`, {
    method: "DELETE",
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    await guard(res, body.error ?? `disconnect failed (${res.status})`);
  }
}

export async function fetchProviderModels(
  connectionId: string,
): Promise<ProviderModelsResponse> {
  return apiJson(`/api/settings/providers/${encodeURIComponent(connectionId)}/models`);
}

export async function exchangeOpenRouterCode(input: {
  code: string;
  codeVerifier: string;
}): Promise<ProviderConnectionSettings> {
  return apiJson("/api/settings/openrouter/oauth/exchange", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });
}
