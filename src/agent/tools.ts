import { readFile } from "node:fs/promises";
import path from "node:path";
import type { IndexedRecord } from "../kb/validate.js";
import type { KbIndex, SearchFilters } from "../kb/index.js";
import type { ToolResult, ToolSpec } from "./types.js";

export interface AgentContext {
  index: KbIndex;
  records: IndexedRecord[];
  kbRef: string;
  kbRoot: string;
}

export function toolSpecs(): ToolSpec[] {
  return [
    {
      name: "search_ops",
      description:
        "Search the dxp-kb knowledge base for records matching a keyword query. Returns record IDs, titles, version tracks, confidence, dates — never full procedures. Use get_op for detail on promising hits.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keyword query, e.g. 'content migration CLI'" },
          platform: { type: "string", description: "Filter: platform slug like sitecore, umbraco" },
          version: { type: "string", description: "Filter: version track like xm-cloud, 13-lts" },
          family: { type: "string", description: "Filter: op family like MIG, UPG, CNT" },
          kind: { type: "string", enum: ["op", "work"], description: "Layer filter" },
          limit: { type: "number", description: "Max hits (default 8, max 20)" },
        },
        required: ["query"],
      },
    },
    {
      name: "get_op",
      description:
        "Fetch one full KB record: summary, procedure, constraints, failure modes, limits, source URLs, confidence, as_of date. Pass the qualified ID from search results (platform/version/OP-XXX-nnn) — bare op IDs are ambiguous across version tracks and will be rejected when they collide.",
      inputSchema: {
        type: "object",
        properties: {
          id: {
            type: "string",
            description: "Qualified ID like sitecore/xm-cloud/OP-MIG-004 (preferred), or bare OP-MIG-004 when unique",
          },
          platform: { type: "string", description: "Alternative disambiguation: platform slug" },
          version: { type: "string", description: "Alternative disambiguation: version track" },
        },
        required: ["id"],
      },
    },
    {
      name: "list_platforms",
      description:
        "List every platform, version track, and op family the KB covers, with record counts. Call this first when the question does not name a platform.",
      inputSchema: { type: "object", properties: {} },
    },
  ];
}
function hitLine(record: IndexedRecord, score: number): string {
  const where =
    record.kind === "op" ? `${record.platform}/${record.platformVersion}` : "agency";
  const conf = record.confidence ?? "unknown";
  return `${record.qualifiedId} | ${where} | confidence ${conf} | as_of ${record.asOf ?? "unknown"} | score ${score.toFixed(2)} | ${record.title ?? ""}`;
}

const TRANSITION_RE = /\b([a-z0-9]+)[\s-]+(?:to|→|->)[\s-]+([a-z0-9]+)\b/i;
const GENERIC_TOKENS = new Set(["to", "from", "upgrade", "migration", "migrate", "moving", "move"]);

function withTransitionRecords(
  ctx: AgentContext,
  query: string,
  hits: { record: IndexedRecord; score: number }[],
  limit: number
): { record: IndexedRecord; score: number }[] {
  const m = TRANSITION_RE.exec(query.toLowerCase());
  if (!m) return hits;
  const sideA = m[1];
  const sideB = m[2];
  if (GENERIC_TOKENS.has(sideA) || GENERIC_TOKENS.has(sideB)) return hits;
  const pathRecords = ctx.records.filter((r) => {
    if (!r.qualifiedId.includes("/upgrade-paths/")) return false;
    const slug = r.qualifiedId.toLowerCase();
    return slug.includes(sideA) && slug.includes(sideB);
  });
  if (pathRecords.length === 0) return hits;
  const seen = new Set(hits.map((h) => h.record.qualifiedId));
  const prepended = pathRecords
    .filter((r) => !seen.has(r.qualifiedId))
    .map((r) => ({ record: r, score: Number.MAX_SAFE_INTEGER }));
  return [...prepended, ...hits].slice(0, Math.max(limit, prepended.length));
}

export async function executeTool(
  ctx: AgentContext,
  name: string,
  input: Record<string, unknown>
): Promise<ToolResult> {
  try {
    switch (name) {
      case "search_ops": {
        const query = String(input.query ?? "");
        const filters: SearchFilters = {};
        if (typeof input.platform === "string" && input.platform) filters.platform = input.platform;
        if (typeof input.version === "string" && input.version) filters.version = input.version;
        if (typeof input.family === "string" && input.family) filters.family = input.family;
        if (input.kind === "op" || input.kind === "work") filters.kind = input.kind;
        const limitRaw = typeof input.limit === "number" ? input.limit : 8;
        const limit = Math.min(Math.max(Math.trunc(limitRaw) || 8, 1), 20);
        const hits = ctx.index.search(query, filters, limit);
        const boosted = withTransitionRecords(ctx, query, hits, limit);
        if (boosted.length === 0) {
          return {
            id: "",
            name,
            content: `NO RESULTS for "${query}" under the given filters. The knowledge base has no record covering this — do not invent coverage; tell the user honestly.`,
          };
        }
        return {
          id: "",
          name,
          content: boosted.map((h) => hitLine(h.record, h.score)).join("\n"),
        };
      }
      case "get_op": {
        const id = String(input.id ?? "").trim();
        const platform = typeof input.platform === "string" ? input.platform : undefined;
        const version = typeof input.version === "string" ? input.version : undefined;
        let candidates: IndexedRecord[];
        if (platform && version) {
          candidates = ctx.records.filter(
            (r) => r.id === id && r.platform === platform && r.platformVersion === version
          );
        } else {
          const lower = id.toLowerCase();
          candidates = ctx.records.filter(
            (r) => r.qualifiedId.toLowerCase() === lower || r.id === id
          );
        }
        if (candidates.length === 0) {
          return {
            id: "",
            name,
            content: `NO RECORD matching "${id}"${platform ? ` on ${platform}/${version}` : ""}. Use search_ops to find valid IDs — op IDs repeat across version tracks, so prefer the qualified form platform/version/OP-XXX-nnn shown in search results.`,
            isError: true,
          };
        }
        if (candidates.length > 1) {
          const tracks = candidates.map((r) => r.qualifiedId).join(", ");
          return {
            id: "",
            name,
            content: `AMBIGUOUS: ${id} exists on multiple version tracks (${tracks}). Re-call get_op with the qualified ID, e.g. {"id": "${candidates[0].qualifiedId}"}.`,
            isError: true,
          };
        }
        const record = candidates[0];
        try {
          const raw = await readFile(path.join(ctx.kbRoot, record.filePath), "utf8");
          return { id: "", name, content: raw };
        } catch (err) {
          return {
            id: "",
            name,
            content: `record ${record.qualifiedId} found in index but its file (${record.filePath}) could not be read: ${(err as Error).message}`,
            isError: true,
          };
        }
      }
      case "list_platforms": {
        const platforms = new Map<string, Set<string>>();
        const families = new Map<string, number>();
        for (const r of ctx.records) {
          if (r.kind !== "op") continue;
          const key = `${r.platform}/${r.platformVersion}`;
          if (!platforms.has(key)) platforms.set(key, new Set());
          platforms.get(key)!.add(r.id);
          if (r.family) families.set(r.family, (families.get(r.family) ?? 0) + 1);
        }
        const lines = [...platforms.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, ids]) => `${k}: ${ids.size} ops`);
        const famLines = [...families.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([f, n]) => `${f}(${n})`);
        return {
          id: "",
          name,
          content: `Version tracks:\n${lines.join("\n")}\n\nOp families: ${famLines.join(" ")}\nWork layer: agency engagement records also searchable via kind:work.`,
        };
      }
      default:
        return { id: "", name, content: `unknown tool ${name}`, isError: true };
    }
  } catch (err) {
    return { id: "", name, content: `tool error: ${(err as Error).message}`, isError: true };
  }
}
