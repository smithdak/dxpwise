import type { IndexedRecord } from "../kb/validate.js";
import type { KbIndex, SearchFilters } from "../kb/index.js";
import type { ToolResult, ToolSpec } from "./types.js";

export interface AgentContext {
  index: KbIndex;
  records: IndexedRecord[];
  kbRef: string;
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
        "Fetch one full KB record by ID (from search_ops hits): summary, procedure, constraints, failure modes, limits, source URLs, confidence, as_of date.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "Record ID like OP-MIG-004" },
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
  const where = record.kind === "op" ? `${record.platform}/${record.platformVersion}` : "agency";
  const conf = record.confidence ?? "unknown";
  return `${record.id} | ${where} | confidence ${conf} | as_of ${record.asOf ?? "unknown"} | score ${score.toFixed(2)} | ${record.title ?? ""}`;
}

export function executeTool(
  ctx: AgentContext,
  name: string,
  input: Record<string, unknown>,
): ToolResult {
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
        if (hits.length === 0) {
          return {
            id: "",
            name,
            content: `NO RESULTS for "${query}" under the given filters. The knowledge base has no record covering this — do not invent coverage; tell the user honestly.`,
          };
        }
        return {
          id: "",
          name,
          content: hits.map((h) => hitLine(h.record, h.score)).join("\n"),
        };
      }
      case "get_op": {
        const id = String(input.id ?? "");
        const record = ctx.records.find((r) => r.id === id);
        if (!record) {
          return {
            id: "",
            name,
            content: `NO RECORD with id ${id}. Use search_ops to find valid IDs. Never cite an ID you have not seen in tool output.`,
            isError: true,
          };
        }
        return { id: "", name, content: JSON.stringify(record, null, 1) };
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
