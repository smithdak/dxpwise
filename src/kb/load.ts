import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  IndexedRecord,
  WORK_ID_FIELDS,
  validateMappingRecord,
  validateWorkRecord,
} from "./validate.js";

export interface LoadStats {
  files: number;
  ops: number;
  work: number;
  rejected: { file: string; reason: string }[];
}

export interface LoadedKb {
  records: IndexedRecord[];
  stats: LoadStats;
}

const SKIP_DIRS = new Set(["unmapped", "gold", "prompts", ".git", ".github"]);

function opFamily(opId: string): string | undefined {
  const m = /^OP-([A-Z]{2,6})-\d{3}$/.exec(opId);
  return m ? m[1] : undefined;
}

const TEXT_EXCLUDE_FIELDS = new Set([
  "source_urls",
  "source_dates",
  "as_of",
  "extracted_by",
  "confidence",
  "fidelity",
]);

function collectText(v: unknown, out: string[]): void {
  if (typeof v === "string") {
    out.push(v);
    return;
  }
  if (Array.isArray(v)) {
    for (const item of v) collectText(item, out);
    return;
  }
  if (v !== null && typeof v === "object") {
    for (const [key, val] of Object.entries(v as Record<string, unknown>)) {
      if (!TEXT_EXCLUDE_FIELDS.has(key)) collectText(val, out);
    }
  }
}

function textFromRecord(raw: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [key, val] of Object.entries(raw)) {
    if (!TEXT_EXCLUDE_FIELDS.has(key)) collectText(val, parts);
  }
  return parts.join("\n");
}

async function walkJsonFiles(dir: string): Promise<string[]> {
  let out: string[] = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      out = out.concat(await walkJsonFiles(full));
    } else if (e.isFile() && e.name.endsWith(".json")) {
      out.push(full);
    }
  }
  return out;
}

export async function loadKb(rootDir: string): Promise<LoadedKb> {
  const records: IndexedRecord[] = [];
  const rejected: LoadStats["rejected"] = [];
  let files = 0;

  const platformDir = path.join(rootDir, "platforms");
  for (const file of await walkJsonFiles(platformDir)) {
    files++;
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(file, "utf8"));
    } catch (err) {
      rejected.push({ file, reason: `invalid JSON: ${(err as Error).message}` });
      continue;
    }
    const check = validateMappingRecord(raw);
    if (!check.ok) {
      rejected.push({ file, reason: check.reason });
      continue;
    }
    const r = raw as Record<string, unknown>;
    const rel = path.relative(rootDir, file);
    const segments = rel.split(path.sep);
    const withoutExt = rel.replace(/\.json$/, "");
    const qualifiedId = withoutExt.startsWith("platforms/")
      ? withoutExt.slice("platforms/".length)
      : withoutExt;
    records.push({
      id: String(r.op_id),
      qualifiedId,
      kind: "op",
      platform: segments[1],
      platformVersion: segments[2],
      family: opFamily(String(r.op_id)),
      title: typeof r.native_term === "string" ? r.native_term : undefined,
      text: textFromRecord(r),
      summary: typeof r.summary === "string" ? r.summary : undefined,
      sourceUrls: r.source_urls as string[],
      asOf: typeof r.as_of === "string" ? r.as_of : undefined,
      confidence: typeof r.confidence === "string" ? r.confidence : undefined,
      filePath: rel,
      raw: r,
    });
  }

  const agencyDir = path.join(rootDir, "agency");
  for (const file of await walkJsonFiles(agencyDir)) {
    files++;
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(file, "utf8"));
    } catch (err) {
      rejected.push({ file, reason: `invalid JSON: ${(err as Error).message}` });
      continue;
    }
    const check = validateWorkRecord(raw);
    if (!check.ok) {
      rejected.push({ file, reason: check.reason });
      continue;
    }
    const r = raw as Record<string, unknown>;
    const idField = WORK_ID_FIELDS.find((f) => typeof r[f] === "string");
    const rawId = String(r[idField as string]);
    const stem = path.basename(file, ".json");
    const slug = stem
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const category = path.basename(path.dirname(file));
    records.push({
      id: `${category}/${slug}`,
      qualifiedId: `agency/${category}/${slug}`,
      kind: "work",
      title: typeof r.title === "string" ? r.title : rawId,
      text: textFromRecord(r),
      sourceUrls: r.source_urls as string[],
      asOf: typeof r.as_of === "string" ? r.as_of : undefined,
      confidence: typeof r.confidence === "string" ? r.confidence : undefined,
      filePath: path.relative(rootDir, file),
      raw: r,
    });
  }

  return {
    records,
    stats: {
      files,
      ops: records.filter((r) => r.kind === "op").length,
      work: records.filter((r) => r.kind === "work").length,
      rejected,
    },
  };
}
