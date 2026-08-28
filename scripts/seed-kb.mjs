import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { neon } from "@neondatabase/serverless";
import { readMigrationFiles } from "drizzle-orm/migrator";

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const runtimeUrl = process.env.DATABASE_URL?.trim();
const configuredDirectUrl = process.env.DATABASE_URL_UNPOOLED?.trim();

if (!runtimeUrl && !configuredDirectUrl) {
  throw new Error("DATABASE_URL or DATABASE_URL_UNPOOLED is required to seed the KB");
}

function resolveMigrationUrl() {
  if (configuredDirectUrl) return configuredDirectUrl;
  const url = new URL(runtimeUrl);
  if (url.hostname.includes("-pooler")) {
    url.hostname = url.hostname.replace("-pooler", "");
  }
  return url.toString();
}

const SKIP_DIRS = new Set(["unmapped", "gold", "prompts", ".git", ".github"]);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "kb-data");

function opFamily(opId) {
  const m = /^OP-([A-Z]{2,6})-\d{3}$/.exec(opId);
  return m ? m[1] : undefined;
}

const TEXT_EXCLUDE_FIELDS = new Set([
  "source_urls", "source_dates", "as_of", "extracted_by", "confidence", "fidelity",
]);

function collectText(v, out) {
  if (typeof v === "string") { out.push(v); return; }
  if (Array.isArray(v)) { for (const item of v) collectText(item, out); return; }
  if (v !== null && typeof v === "object") {
    for (const [key, val] of Object.entries(v)) {
      if (!TEXT_EXCLUDE_FIELDS.has(key)) collectText(val, out);
    }
  }
}

function textFromRecord(raw) {
  const parts = [];
  for (const [key, val] of Object.entries(raw)) {
    if (!TEXT_EXCLUDE_FIELDS.has(key)) collectText(val, parts);
  }
  return parts.join("\n");
}

async function walkJsonFiles(dir) {
  let out = [];
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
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

async function main() {
  const records = [];
  let rejected = 0;

  const platformDir = path.join(root, "platforms");
  for (const file of await walkJsonFiles(platformDir)) {
    let raw;
    try { raw = JSON.parse(await readFile(file, "utf8")); } catch { rejected++; continue; }
    const rel = path.relative(root, file);
    const segments = rel.split(path.sep);
    const qualifiedId = rel.replace(/\.json$/, "");
    if (typeof raw.op_id !== "string") { rejected++; continue; }
    if (segments.length > 4) {
      records.push({
        id: qualifiedId,
        qualifiedId,
        kind: "op",
        platform: segments[1],
        platformVersion: segments[2],
        family: opFamily(String(raw.op_id)),
        title: typeof raw.native_term === "string" ? raw.native_term : undefined,
        summary: typeof raw.summary === "string" ? raw.summary : undefined,
        text: textFromRecord(raw),
        sourceUrls: raw.source_urls || [],
        asOf: typeof raw.as_of === "string" ? raw.as_of : undefined,
        confidence: typeof raw.confidence === "string" ? raw.confidence : undefined,
        filePath: rel,
      });
      continue;
    }
    records.push({
      id: qualifiedId,
      qualifiedId,
      kind: "op",
      platform: segments[1],
      platformVersion: segments[2],
      family: opFamily(String(raw.op_id)),
      title: typeof raw.native_term === "string" ? raw.native_term : undefined,
      summary: typeof raw.summary === "string" ? raw.summary : undefined,
      text: textFromRecord(raw),
      sourceUrls: raw.source_urls || [],
      asOf: typeof raw.as_of === "string" ? raw.as_of : undefined,
      confidence: typeof raw.confidence === "string" ? raw.confidence : undefined,
      filePath: rel,
    });
  }

  const agencyDir = path.join(root, "agency");
  for (const file of await walkJsonFiles(agencyDir)) {
    let raw;
    try { raw = JSON.parse(await readFile(file, "utf8")); } catch { rejected++; continue; }
    const stem = path.basename(file, ".json");
    const slug = stem.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    const category = path.basename(path.dirname(file));
    const id = `${category}/${slug}`;
    const title = typeof raw.title === "string" ? raw.title
      : typeof raw.playbook_for === "string" ? raw.playbook_for
      : typeof raw.artifact === "string" ? raw.artifact
      : null;
    if (!title) { rejected++; continue; }
    records.push({
      id,
      qualifiedId: `agency/${category}/${slug}`,
      kind: "work",
      title,
      summary: undefined,
      text: textFromRecord(raw),
      sourceUrls: raw.source_urls || [],
      asOf: typeof raw.as_of === "string" ? raw.as_of : undefined,
      confidence: typeof raw.confidence === "string" ? raw.confidence : undefined,
      filePath: path.relative(root, file),
    });
  }

  console.log(`Parsed ${records.length} records, ${rejected} rejected`);

  const client = neon(resolveMigrationUrl());
  await client.query("DELETE FROM kb_records", []);
  console.log("Cleared existing kb_records");

  const BATCH = 50;
  let inserted = 0;
  for (let i = 0; i < records.length; i += BATCH) {
    const batch = records.slice(i, i + BATCH);
    const values = [];
    const placeholders = [];
    for (let j = 0; j < batch.length; j++) {
      const r = batch[j];
      const base = j * 13;
      placeholders.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13})`);
      values.push(r.id, r.qualifiedId, r.kind, r.platform ?? null, r.platformVersion ?? null, r.family ?? null, r.title ?? null, r.summary ?? null, r.text, JSON.stringify(r.sourceUrls), r.asOf ?? null, r.confidence ?? null, r.filePath);
    }
    await client.query(
      `INSERT INTO kb_records (id, qualified_id, kind, platform, platform_version, family, title, summary, text, source_urls, as_of, confidence, file_path) VALUES ${placeholders.join(", ")} ON CONFLICT (id) DO NOTHING`,
      values,
    );
    inserted += batch.length;
    process.stdout.write(`\rInserted ${inserted}/${records.length}`);
  }
  console.log(`\nDone: ${inserted} records seeded`);
}

main().catch((err) => { console.error(err); process.exit(1); });
