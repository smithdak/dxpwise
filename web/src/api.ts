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

export async function fetchSearch(f: SearchFilters, limit = 25): Promise<SearchResponse> {
  const res = await fetch(`/api/search?${buildParams(f, limit)}`);
  if (!res.ok) throw new Error(`search failed (${res.status})`);
  return res.json();
}

export async function fetchStatus(): Promise<StatusResponse> {
  const res = await fetch("/api/status");
  if (!res.ok) throw new Error(`status failed (${res.status})`);
  return res.json();
}
