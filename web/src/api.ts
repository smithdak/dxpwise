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
  agent?: { available: boolean; provider?: string; model?: string };
  auth?: { required: boolean; authenticated: boolean };
}

export interface AskResponse {
  question: string;
  answer: string;
  coverage_line?: string;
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

export const UNAUTHORIZED_EVENT = "odxp:unauthorized";

async function guard(res: Response, fallback: string): Promise<Response> {
  if (res.status === 401) {
    window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
    throw new Error("Session expired — sign in again.");
  }
  if (!res.ok) throw new Error(fallback);
  return res;
}

export async function fetchSearch(f: SearchFilters, limit = 25): Promise<SearchResponse> {
  const res = await fetch(`/api/search?${buildParams(f, limit)}`);
  await guard(res, `search failed (${res.status})`);
  return res.json();
}

export async function fetchStatus(): Promise<StatusResponse> {
  const res = await fetch("/api/status");
  await guard(res, `status failed (${res.status})`);
  return res.json();
}

export async function fetchAsk(q: string): Promise<AskResponse> {
  const res = await fetch("/api/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ q }),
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
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new Error(body.error ?? `sign-in failed (${res.status})`);
}

export async function logout(): Promise<void> {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
}
