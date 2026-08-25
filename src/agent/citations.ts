import type { IndexedRecord } from "../kb/validate.js";

const MARKER_RE = /\[((?:agency\/)?[A-Za-z][A-Za-z0-9-]*(?:\/[A-Za-z0-9._-]+)*)\]/g;
const OP_ID_RE = /^OP-[A-Z]{2,6}-\d{3}$/;
const QUALIFIED_OP_RE = /^[a-z0-9-]+\/[a-z0-9.-]+\/OP-[A-Z]{2,6}-\d{3}$/i;
const WORK_ID_RE = /^agency\/[a-z0-9-]+\/[a-z0-9._-]+$/i;

export function extractCitations(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(MARKER_RE)) {
    const id = m[1];
    if (OP_ID_RE.test(id) || QUALIFIED_OP_RE.test(id) || WORK_ID_RE.test(id)) found.add(id);
  }
  return [...found];
}

export interface CitationReport {
  cited: string[];
  valid: string[];
  invalid: string[];
  ambiguous: string[];
}

export interface CitationIndex {
  byQualifiedId: Map<string, IndexedRecord>;
  byBareId: Map<string, IndexedRecord[]>;
}

export function buildCitationIndex(records: IndexedRecord[]): CitationIndex {
  const byQualifiedId = new Map<string, IndexedRecord>();
  const byBareId = new Map<string, IndexedRecord[]>();
  for (const r of records) {
    byQualifiedId.set(r.qualifiedId.toLowerCase(), r);
    const bare = byBareId.get(r.id) ?? [];
    bare.push(r);
    byBareId.set(r.id, bare);
  }
  return { byQualifiedId, byBareId };
}

function resolveCitation(id: string, index: CitationIndex): IndexedRecord | "ambiguous" | undefined {
  const qualified = index.byQualifiedId.get(id.toLowerCase());
  if (qualified) return qualified;
  if (OP_ID_RE.test(id) || WORK_ID_RE.test(id)) {
    const matches = index.byBareId.get(id);
    if (!matches || matches.length === 0) return undefined;
    if (matches.length === 1) return matches[0];
    return "ambiguous";
  }
  return undefined;
}

export function verifyCitations(text: string, records: IndexedRecord[]): CitationReport {
  const index = buildCitationIndex(records);
  const cited = extractCitations(text);
  const valid: string[] = [];
  const invalid: string[] = [];
  const ambiguous: string[] = [];
  for (const id of cited) {
    const resolved = resolveCitation(id, index);
    if (resolved === "ambiguous") ambiguous.push(id);
    else if (resolved) valid.push(id);
    else invalid.push(id);
  }
  return { cited, valid, invalid, ambiguous };
}

export interface SourceLine {
  id: string;
  where: string;
  confidence?: string;
  asOf?: string;
  urls: string[];
}

export function sourcesForCitations(
  valid: string[],
  records: IndexedRecord[]
): SourceLine[] {
  const index = buildCitationIndex(records);
  const lines: SourceLine[] = [];
  for (const id of valid) {
    const resolved = resolveCitation(id, index);
    if (!resolved || resolved === "ambiguous") continue;
    const r = resolved;
    lines.push({
      id: r.qualifiedId,
      where: r.kind === "op" ? `${r.platform}/${r.platformVersion}` : "agency",
      confidence: r.confidence,
      asOf: r.asOf,
      urls: r.sourceUrls,
    });
  }
  return lines;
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
