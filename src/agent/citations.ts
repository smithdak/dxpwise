import type { IndexedRecord } from "../kb/validate.js";

const MARKER_RE = /\[((?:agency\/)?[A-Za-z][A-Za-z0-9-]*(?:\/[A-Za-z0-9._-]+)*)\]/g;
const OP_ID_RE = /^OP-[A-Z]{2,6}-\d{3}$/;
const WORK_ID_RE = /^agency\/[a-z0-9-]+\/[a-z0-9._-]+$/i;

export function extractCitations(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(MARKER_RE)) {
    const id = m[1];
    if (OP_ID_RE.test(id) || WORK_ID_RE.test(id)) found.add(id);
  }
  return [...found];
}

export interface CitationReport {
  cited: string[];
  valid: string[];
  invalid: string[];
}

export function verifyCitations(text: string, records: IndexedRecord[]): CitationReport {
  const ids = new Set(records.map((r) => r.id));
  const cited = extractCitations(text);
  const valid = cited.filter((id) => ids.has(id));
  const invalid = cited.filter((id) => !ids.has(id));
  return { cited, valid, invalid };
}

export interface SourceLine {
  id: string;
  where: string;
  confidence?: string;
  asOf?: string;
  urls: string[];
}

export function sourcesForCitations(valid: string[], records: IndexedRecord[]): SourceLine[] {
  const byId = new Map(records.map((r) => [r.id, r]));
  return valid.map((id) => {
    const r = byId.get(id)!;
    return {
      id,
      where: r.kind === "op" ? `${r.platform}/${r.platformVersion}` : "agency",
      confidence: r.confidence,
      asOf: r.asOf,
      urls: r.sourceUrls,
    };
  });
}

export function formatSourcesBlock(lines: SourceLine[], kbRef: string): string {
  if (lines.length === 0) return "";
  const out = [`Sources (dxp-kb@${kbRef.slice(0, 7)}):`];
  for (const l of lines) {
    const conf = l.confidence ? ` · confidence ${l.confidence}` : "";
    const asOf = l.asOf ? ` · as_of ${l.asOf}` : "";
    out.push(`  ${l.id} · ${l.where}${conf}${asOf}`);
    for (const u of l.urls) out.push(`    ${u}`);
  }
  return out.join("\n");
}
