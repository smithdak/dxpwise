#!/usr/bin/env node
import { fetchKb, readCachedRef } from "./kb/fetch.js";
import { loadKb } from "./kb/load.js";
import { runSearch } from "./search.js";
import {
  DEFAULT_KB_REF,
  KB_OWNER,
  KB_REPO,
  kbCacheDir,
  kbPathOverride,
  kbRefOverride,
} from "./config.js";

const USAGE = `DXPwise — cited intelligence for digital experience teams, grounded in the ${KB_OWNER}/${KB_REPO} knowledge base

Usage:
  dxpwise kb update [--ref <tag|sha>]   Fetch/refresh the KB snapshot (pinned by default)
  dxpwise kb status                     Show cached KB ref and record counts
  dxpwise search <query> [filters]      Keyword search over KB records (no LLM)
                                         filters: platform:<p> version:<v> family:<OP-XXX> kind:<op|work>
  dxpwise web [--port N] [--host HOST]  Serve the web UI + JSON API over the cached KB
  dxpwise ask <question>                Cited agent answers — LLM required (ANTHROPIC_API_KEY or OPENAI_API_KEY)
  dxpwise eval [--filter id] [--limit n] [--threshold 0.9]
                                         Run the citation-fidelity eval suite (LLM required); exits 1 below threshold

Environment:
  DXPWISE_KB_REF                        Override default pinned ref
  DXPWISE_GITHUB_TOKEN / GITHUB_TOKEN   Token for fetching the KB repo
  DXPWISE_KB_PATH                       Use a local KB checkout instead of the cache

Legacy OPEN_DXP_* environment names remain accepted during the rename transition.
`;

interface ParsedArgs {
  flags: Record<string, string | boolean>;
  rest: string[];
}

function parseArgs(argv: string[]): ParsedArgs {
  const flags: Record<string, string | boolean> = {};
  const rest: string[] = [];
  const VALUE_FLAGS = new Set(["ref", "limit", "port", "host", "cases", "filter", "threshold"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const name = a.slice(2);
      if (VALUE_FLAGS.has(name)) {
        flags[name] = argv[++i] ?? "";
      } else {
        flags[name] = true;
      }
    } else {
      rest.push(a);
    }
  }
  return { flags, rest };
}

async function cmdKbStatus(): Promise<number> {
  const ref = kbRefOverride() ?? (await readCachedRef());
  const localPath = kbPathOverride();
  const dir = localPath ?? (ref ? kbCacheDir(ref) : undefined);
  if (!dir) {
    console.log("No KB snapshot cached. Run: dxpwise kb update");
    return 1;
  }
  const { records, stats } = await loadKb(dir);
  console.log(
    `${localPath ? "Local KB" : "KB ref"} ${ref ?? localPath}\n` +
      `path: ${dir}\n` +
      `records: ${records.length} (${stats.ops} ops, ${stats.work} work) · files scanned: ${stats.files} · skipped: ${stats.rejected.length}`,
  );
  for (const r of stats.rejected.slice(0, 10)) {
    console.error(`  skipped ${r.file}: ${r.reason}`);
  }
  return 0;
}

async function main(): Promise<number> {
  const [, , command, ...rest] = process.argv;

  if (!command || command === "--help" || command === "-h" || command === "help") {
    process.stdout.write(USAGE);
    return command ? 0 : 1;
  }

  switch (command) {
    case "kb": {
      const sub = rest[0];
      if (sub === "update") {
        const args = parseArgs(rest.slice(1));
        const refArg =
          typeof args.flags.ref === "string" && args.flags.ref.length > 0
            ? args.flags.ref
            : undefined;
        console.error(
          `fetching ${KB_OWNER}/${KB_REPO} at ${refArg ?? kbRefOverride() ?? DEFAULT_KB_REF} …`,
        );
        const res = await fetchKb(refArg);
        const { records, stats } = await loadKb(res.dir);
        if (records.length === 0) {
          throw new Error(`snapshot at ${res.dir} contains no valid records`);
        }
        console.log(
          `cached ${KB_OWNER}/${KB_REPO}@${res.ref}\n` +
            `path: ${res.dir}\n` +
            `records: ${records.length} (${stats.ops} ops, ${stats.work} work) · files scanned: ${stats.files} · skipped: ${stats.rejected.length}`,
        );
        for (const r of stats.rejected.slice(0, 10)) {
          console.error(`  skipped ${r.file}: ${r.reason}`);
        }
        return 0;
      }
      if (sub === "status") return cmdKbStatus();
      process.stderr.write(USAGE);
      return 1;
    }
    case "search": {
      const args = parseArgs(rest);
      if (args.rest.length === 0) {
        process.stderr.write(
          'usage: dxpwise search "<query>" [platform:x version:y family:OP-MIG]\n',
        );
        return 1;
      }
      const limit = typeof args.flags.limit === "string" ? parseInt(args.flags.limit, 10) : 10;
      const out = await runSearch(args.rest, { limit, json: args.flags.json === true });
      console.log(out);
      return 0;
    }
    case "web": {
      const args = parseArgs(rest);
      const port = typeof args.flags.port === "string" ? parseInt(args.flags.port, 10) : 8930;
      const host = typeof args.flags.host === "string" ? args.flags.host : undefined;
      const { startWebServer } = await import("./web-server.js");
      const { createAgentFromEnv } = await import("./agent/index.js");
      const availability = await createAgentFromEnv();
      const agent = availability.available ? availability.agent : undefined;
      const handle = await startWebServer({
        port: Number.isNaN(port) ? 8930 : port,
        host,
        agent,
      });
      console.log(
        `DXPwise web · http://localhost:${handle.port}\n` +
          (agent
            ? `agent: ${agent.providerName}/${agent.model} — the Ask tab is live\n`
            : `agent: not configured (set ANTHROPIC_API_KEY or OPENAI_API_KEY to enable Ask)\n`) +
          `serving the KB snapshot with citations; ctrl-c to stop`,
      );
      return new Promise<number>((resolve) => {
        const shutdown = () => {
          handle.close();
          resolve(0);
        };
        process.on("SIGINT", shutdown);
        process.on("SIGTERM", shutdown);
      });
    }
    case "eval": {
      const args = parseArgs(rest);
      const { runEvals, formatReport } = await import("./eval/runner.js");
      const { writeFile } = await import("node:fs/promises");
      const report = await runEvals({
        casesPath: typeof args.flags.cases === "string" ? args.flags.cases : undefined,
        filter: typeof args.flags.filter === "string" ? args.flags.filter : undefined,
        limit: typeof args.flags.limit === "string" ? parseInt(args.flags.limit, 10) : undefined,
        threshold:
          typeof args.flags.threshold === "string" ? parseFloat(args.flags.threshold) : undefined,
        jsonOut: typeof args.flags.json === "string" ? args.flags.json : undefined,
      });
      if (typeof args.flags.json === "string") {
        await writeFile(args.flags.json, JSON.stringify(report, null, 2));
        console.error(`wrote ${args.flags.json}`);
      }
      console.log(formatReport(report));
      return report.gate === "pass" ? 0 : 1;
    }
    case "ask": {
      const args = parseArgs(rest);
      const question = args.rest.join(" ").trim();
      if (!question) {
        process.stderr.write('usage: dxpwise ask "<question>"\n');
        return 1;
      }
      const { createAgentFromEnv } = await import("./agent/index.js");
      const availability = await createAgentFromEnv();
      if (!availability.available) {
        console.error(`error: ${availability.reason}`);
        return 2;
      }
      const agent = availability.agent;
      console.error(`asking ${agent.providerName}/${agent.model} — searching the KB …`);
      const result = await agent.ask(question);
      if (args.flags.json === true) {
        console.log(
          JSON.stringify(
            {
              question: result.question,
              answer: result.answer,
              coverage_line: result.coverageLine,
              covered: result.covered,
              citations: result.citations,
              sources: result.sources,
              provider: result.provider,
              model: result.model,
            },
            null,
            2,
          ),
        );
      } else {
        console.log(result.answer);
        if (result.sourcesBlock) console.log(`\n${result.sourcesBlock}`);
        if (result.citations.invalid.length > 0 || result.citations.ambiguous.length > 0) {
          console.error(
            `warning: ${result.citations.invalid.length} unresolvable + ${result.citations.ambiguous.length} ambiguous citation marker(s): ${[...result.citations.invalid, ...result.citations.ambiguous].join(", ")}`
          );
        }
      }
      return 0;
    }
    default:
      process.stderr.write(`unknown command: ${command}\n\n${USAGE}`);
      return 1;
  }
}

main()
  .then((code) => process.exit(code))
  .catch((err: Error) => {
    console.error(`error: ${err.message}`);
    process.exit(1);
  });
