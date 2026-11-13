const OP_ID_RE = /^OP-[A-Z]{2,6}-\d{3}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CONFIDENCES = new Set(["high", "medium", "low"]);
const FIDELITIES = new Set(["exact", "approximate", "platform-unique"]);

export type ValidationResult = { ok: true } | { ok: false; reason: string };

export interface IndexedRecord {
  /** Bare ID: `op_id` for ops (repeats across version tracks), `category/slug` for work. */
  id: string;
  /** Unique ID: `platform/version/...` for ops, `agency/category/slug` for work. */
  qualifiedId: string;
  kind: "op" | "work";
  platform?: string;
  platformVersion?: string;
  family?: string;
  title?: string;
  summary?: string;
  text: string;
  sourceUrls: string[];
  asOf?: string;
  confidence?: string;
  filePath: string;
  /** The complete source record as parsed JSON. `get_op` returns this, so it must not be trimmed. */
  raw: Record<string, unknown>;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isHttpsUrl(v: unknown): boolean {
  if (typeof v !== "string") return false;
  try {
    const u = new URL(v);
    return u.protocol === "https:" && u.hostname.length > 0;
  } catch {
    return false;
  }
}

function validUrlArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.length > 0 && v.every(isHttpsUrl);
}

export function validateMappingRecord(raw: unknown): ValidationResult {
  if (!isPlainObject(raw)) return { ok: false, reason: "not a JSON object" };
  if (typeof raw.op_id !== "string" || !OP_ID_RE.test(raw.op_id))
    return { ok: false, reason: `op_id missing or malformed (expected OP-XXX-nnn)` };
  if (typeof raw.platform !== "string" || raw.platform.length === 0)
    return { ok: false, reason: "platform missing" };
  if (typeof raw.platform_version !== "string" || raw.platform_version.length === 0)
    return { ok: false, reason: "platform_version missing" };
  if (!validUrlArray(raw.source_urls))
    return { ok: false, reason: "source_urls must be a non-empty array of https URLs" };
  if ("confidence" in raw && raw.confidence !== null && !CONFIDENCES.has(String(raw.confidence)))
    return {
      ok: false,
      reason: `confidence must be high|medium|low, got ${String(raw.confidence)}`,
    };
  if ("fidelity" in raw && raw.fidelity !== null && !FIDELITIES.has(String(raw.fidelity)))
    return { ok: false, reason: `fidelity must be exact|approximate|platform-unique` };
  if ("as_of" in raw && raw.as_of !== null && !DATE_RE.test(String(raw.as_of)))
    return { ok: false, reason: "as_of must be YYYY-MM-DD" };
  return { ok: true };
}

export const WORK_ID_FIELDS = [
  "engagement_type",
  "playbook_for",
  "artifact",
  "slug",
  "name",
  "title",
  "pattern",
] as const;

export function validateWorkRecord(raw: unknown): ValidationResult {
  if (!isPlainObject(raw)) return { ok: false, reason: "not a JSON object" };
  const hasId = WORK_ID_FIELDS.some(
    (f) => typeof raw[f] === "string" && (raw[f] as string).length > 0,
  );
  if (!hasId)
    return {
      ok: false,
      reason: "no identifier field (engagement_type/artifact/slug/name/title/pattern)",
    };
  if (!validUrlArray(raw.source_urls))
    return { ok: false, reason: "source_urls must be a non-empty array of https URLs" };
  return { ok: true };
}
