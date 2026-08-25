import type { AskResult } from "../agent/index.js";

export interface EvalExpectation {
  covered: boolean;
  anyOf?: string[];
  tracks?: string[];
  forbiddenTracks?: string[];
  minCitations?: number;
}

export interface EvalCase {
  id: string;
  question: string;
  expect: EvalExpectation;
  note?: string;
}

export interface EvalOutcome {
  caseId: string;
  pass: boolean;
  failures: string[];
  covered: boolean;
  validCitations: string[];
  rounds: number;
  toolCallsMade: number;
  durationMs: number;
  error?: string;
}

const TRACK_RE = /^[a-z0-9-]+\/[a-z0-9.-]+(\/|$)/;

function trackOf(qualifiedId: string): string {
  const parts = qualifiedId.split("/");
  return parts.length >= 3 ? `${parts[0]}/${parts[1]}` : parts[0];
}

export function checkCase(c: EvalCase, r: AskResult): EvalOutcome {
  const failures: string[] = [];
  const valid = r.citations.valid;

  if (r.covered !== c.expect.covered) {
    failures.push(
      `covered=${r.covered}, expected ${c.expect.covered}${r.coverageLine ? ` (coverage line: "${r.coverageLine.slice(0, 120)}")` : ""}`
    );
  }
  if (c.expect.covered && c.expect.minCitations && valid.length < c.expect.minCitations) {
    failures.push(`cited ${valid.length}, wanted >= ${c.expect.minCitations}`);
  }
  if (c.expect.covered && c.expect.anyOf && c.expect.anyOf.length > 0) {
    if (!c.expect.anyOf.some((id) => valid.includes(id))) {
      failures.push(`none of the expected records cited (wanted one of ${c.expect.anyOf.join(", ")}; got ${valid.join(", ") || "none"})`);
    }
  }
  if (c.expect.covered && c.expect.tracks && c.expect.tracks.length > 0) {
    const inExpectedTrack = valid.some((id) => {
      const track = trackOf(id);
      return c.expect.tracks!.includes(track) || c.expect.tracks!.includes(id);
    });
    if (!inExpectedTrack) {
      failures.push(
        `no citation within expected tracks (${c.expect.tracks.join(", ")}); got ${valid.join(", ") || "none"}`
      );
    }
  }
  for (const id of valid) {
    const track = trackOf(id);
    if (c.expect.forbiddenTracks?.includes(track)) {
      failures.push(`cited ${id} from forbidden track ${track}`);
    }
    if (!TRACK_RE.test(id) && !id.startsWith("agency/")) {
      failures.push(`citation ${id} is not track-qualified`);
    }
  }
  if (r.citations.invalid.length > 0) {
    failures.push(`unresolvable citations: ${r.citations.invalid.join(", ")}`);
  }
  if (r.citations.ambiguous.length > 0) {
    failures.push(`ambiguous citations: ${r.citations.ambiguous.join(", ")}`);
  }

  return {
    caseId: c.id,
    pass: failures.length === 0,
    failures,
    covered: r.covered,
    validCitations: valid,
    rounds: r.rounds,
    toolCallsMade: r.toolCallsMade,
    durationMs: 0,
  };
}

export function validateCases(cases: EvalCase[], knownQualifiedIds: string[]): string[] {
  const errors: string[] = [];
  const known = new Set(knownQualifiedIds.map((id) => id.toLowerCase()));
  const seen = new Set<string>();
  cases.forEach((c, i) => {
    if (!c.id) errors.push(`case ${i}: missing id`);
    if (seen.has(c.id)) errors.push(`case ${i}: duplicate id ${c.id}`);
    seen.add(c.id);
    if (!c.question) errors.push(`case ${c.id}: missing question`);
    if (typeof c.expect?.covered !== "boolean") errors.push(`case ${c.id}: expect.covered required`);
    for (const id of c.expect.anyOf ?? []) {
      if (!known.has(id.toLowerCase())) errors.push(`case ${c.id}: expected record not in KB: ${id}`);
    }
  });
  return errors;
}

export function summarizeFailures(outcomes: EvalOutcome[]): {
  prompt: string[];
  retrieval: string[];
  expectation: string[];
} {
  const prompt: string[] = [];
  const retrieval: string[] = [];
  const expectation: string[] = [];
  for (const o of outcomes) {
    if (o.pass) continue;
    for (const f of o.failures) {
      if (f.startsWith("unresolvable") || f.startsWith("ambiguous")) prompt.push(`${o.caseId}: ${f}`);
      else if (f.startsWith("no citation within expected tracks") || f.startsWith("none of the expected"))
        retrieval.push(`${o.caseId}: ${f}`);
      else expectation.push(`${o.caseId}: ${f}`);
    }
  }
  return { prompt, retrieval, expectation };
}
