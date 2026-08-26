import { loadKb } from "./kb/load.js";
import { KbIndex, SearchFilters } from "./kb/index.js";
import { readCachedRef } from "./kb/fetch.js";
import {
  DEFAULT_KB_REF,
  kbCacheDir,
  kbPathOverride,
  kbRefOverride,
  sanitizeRef,
} from "./config.js";

export interface ParsedQuery {
  filters: SearchFilters;
  text: string;
}

const FILTER_KEYS = new Set(["platform", "version", "family", "kind"]);

export function parseQuery(argv: string[]): ParsedQuery {
  const filters: SearchFilters = {};
  const words: string[] = [];
  for (const arg of argv) {
    const idx = arg.indexOf(":");
    if (idx > 0) {
      const key = arg.slice(0, idx).toLowerCase();
      const value = arg.slice(idx + 1);
      if (FILTER_KEYS.has(key) && value.length > 0) {
        if (key === "kind") {
          if (value === "op" || value === "work") filters.kind = value;
          continue;
        }
        if (key === "platform") filters.platform = value;
        else if (key === "version") filters.version = value;
        else if (key === "family") filters.family = value;
        continue;
      }
    }
    words.push(arg);
  }
  return { filters, text: words.join(" ") };
}

export interface SearchResultLine {
  line: string;
}

export async function runSearch(
  queryParts: string[],
  opts: { limit?: number; json?: boolean },
): Promise<string> {
  const localPath = kbPathOverride();
  const ref = kbRefOverride() ?? (await readCachedRef()) ?? DEFAULT_KB_REF;
  const dir = localPath ?? kbCacheDir(ref);
  const { records, stats } = await loadKb(dir);
  if (records.length === 0) {
    throw new Error(`no KB records found at ${dir} — run \`dxpwise kb update\` first`);
  }
  const index = new KbIndex(records);
  const parsed = parseQuery(queryParts);
  const hits = index.search(parsed.text, parsed.filters, opts.limit ?? 10);

  if (opts.json) {
    return JSON.stringify(
      {
        kb_ref: ref,
        scanned: stats.files,
        rejected: stats.rejected.length,
        hits: hits.map((h) => ({
          id: h.record.id,
          qualified_id: h.record.qualifiedId,
          kind: h.record.kind,
          platform: h.record.platform,
          version: h.record.platformVersion,
          family: h.record.family,
          title: h.record.title,
          confidence: h.record.confidence,
          as_of: h.record.asOf,
          source_urls: h.record.sourceUrls,
          score: Number(h.score.toFixed(4)),
          file: h.record.filePath,
        })),
      },
      null,
      2,
    );
  }

  const lines: string[] = [];
  lines.push(
    `DXPwise · KB ref ${sanitizeRef(ref)} · ${stats.ops} ops + ${stats.work} work records (${stats.rejected.length} skipped)`,
  );
  if (hits.length === 0) {
    lines.push(`No records match ${parsed.text ? `"${parsed.text}"` : "the given filters"}.`);
    return lines.join("\n");
  }
  hits.forEach((h, i) => {
    const r = h.record;
    const where = r.kind === "op" ? `${r.platform}/${r.platformVersion}` : "agency";
    const conf = r.confidence ? ` · confidence ${r.confidence}` : "";
    const asOf = r.asOf ? ` · as_of ${r.asOf}` : "";
    lines.push(`${i + 1}. ${r.qualifiedId} · ${where}${conf}${asOf}`);
    if (r.title) lines.push(`   ${r.title}`);
    if (r.summary) lines.push(`   ${r.summary.slice(0, 160)}${r.summary.length > 160 ? "…" : ""}`);
    lines.push(
      `   ${r.sourceUrls[0]}${r.sourceUrls.length > 1 ? ` (+${r.sourceUrls.length - 1} more)` : ""}`,
    );
  });
  return lines.join("\n");
}
