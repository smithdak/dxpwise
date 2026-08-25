import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAgentFromEnv, loadAgentContext } from "../agent/index.js";
import { checkCase, summarizeFailures, validateCases, type EvalCase, type EvalOutcome } from "./checks.js";

const DEFAULT_CASES = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "evals",
  "cases.json"
);

export interface EvalRunOptions {
  casesPath?: string;
  filter?: string;
  limit?: number;
  threshold?: number;
  delayMs?: number;
  jsonOut?: string;
}

export interface EvalReport {
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  threshold: number;
  gate: "pass" | "fail";
  outcomes: EvalOutcome[];
  triage: ReturnType<typeof summarizeFailures>;
}

export async function loadCases(casesPath?: string): Promise<EvalCase[]> {
  const raw = JSON.parse(await readFile(casesPath ?? DEFAULT_CASES, "utf8")) as EvalCase[];
  if (!Array.isArray(raw)) throw new Error("cases file must be a JSON array");
  return raw;
}

export async function runEvals(opts: EvalRunOptions = {}): Promise<EvalReport> {
  const ctx = await loadAgentContext();
  const all = await loadCases(opts.casesPath);
  const caseErrors = validateCases(
    all,
    ctx.records.map((r) => r.qualifiedId)
  );
  if (caseErrors.length > 0) {
    throw new Error(`eval cases invalid:\n${caseErrors.join("\n")}`);
  }
  const selected = all
    .filter((c) => !opts.filter || c.id.includes(opts.filter))
    .slice(0, opts.limit ?? all.length);

  const availability = await createAgentFromEnv();
  if (!availability.available) {
    throw new Error(availability.reason);
  }
  const agent = availability.agent;
  console.error(
    `eval: ${selected.length} case(s) against ${agent.providerName}/${agent.model} on KB@${ctx.kbRef.slice(0, 7)}`
  );

  const outcomes: EvalOutcome[] = [];
  for (const c of selected) {
    const started = Date.now();
    process.stderr.write(`  ${c.id} … `);
    try {
      const result = await agent.ask(c.question);
      const outcome = checkCase(c, result);
      outcome.durationMs = Date.now() - started;
      outcomes.push(outcome);
      process.stderr.write(outcome.pass ? "PASS\n" : `FAIL (${outcome.failures[0]})\n`);
    } catch (err) {
      outcomes.push({
        caseId: c.id,
        pass: false,
        failures: [`agent error: ${(err as Error).message}`],
        covered: false,
        validCitations: [],
        rounds: 0,
        toolCallsMade: 0,
        durationMs: Date.now() - started,
        error: (err as Error).message,
      });
      process.stderr.write(`ERROR (${(err as Error).message.slice(0, 100)})\n`);
    }
    const delay = opts.delayMs ?? 1500;
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  }

  const passed = outcomes.filter((o) => o.pass).length;
  const passRate = outcomes.length > 0 ? passed / outcomes.length : 0;
  const threshold = opts.threshold ?? 0.9;
  return {
    total: outcomes.length,
    passed,
    failed: outcomes.length - passed,
    passRate,
    threshold,
    gate: passRate >= threshold ? "pass" : "fail",
    outcomes,
    triage: summarizeFailures(outcomes),
  };
}

export function formatReport(report: EvalReport): string {
  const lines: string[] = [];
  lines.push(
    `eval: ${report.passed}/${report.total} passed (${(report.passRate * 100).toFixed(1)}%) · gate ${report.gate} (threshold ${(report.threshold * 100).toFixed(0)}%)`
  );
  for (const o of report.outcomes.filter((o) => !o.pass)) {
    lines.push(`  FAIL ${o.caseId}`);
    for (const f of o.failures) lines.push(`    - ${f}`);
  }
  if (report.triage.prompt.length > 0) {
    lines.push(`triage · prompt bugs (${report.triage.prompt.length}):`);
    for (const t of report.triage.prompt) lines.push(`  ${t}`);
  }
  if (report.triage.retrieval.length > 0) {
    lines.push(`triage · retrieval bugs (${report.triage.retrieval.length}):`);
    for (const t of report.triage.retrieval) lines.push(`  ${t}`);
  }
  if (report.triage.expectation.length > 0) {
    lines.push(`triage · expectation/behavior (${report.triage.expectation.length}):`);
    for (const t of report.triage.expectation) lines.push(`  ${t}`);
  }
  return lines.join("\n");
}
