import { describe, expect, it } from "vitest";
import { checkCase, summarizeFailures, validateCases, type EvalCase } from "../src/eval/checks.js";
import type { AskResult } from "../src/agent/index.js";



function askResult(overrides: Partial<AskResult>): AskResult {
  return {
    question: "q",
    answer: "a",
    coverageLine: "covered",
    citations: { cited: [], valid: [], invalid: [], ambiguous: [] },
    sources: [],
    sourcesBlock: "",
    covered: true,
    provider: "mock",
    model: "m",
    rounds: 1,
    toolCallsMade: 1,
    ...overrides,
  };
}

const baseCase: EvalCase = {
  id: "t",
  question: "q",
  expect: { covered: true, anyOf: ["sitecore/xm-cloud/OP-MIG-004"], minCitations: 1 },
};

describe("checkCase", () => {
  it("passes a covered answer citing the expected qualified record", () => {
    const r = askResult({
      citations: { cited: ["sitecore/xm-cloud/OP-MIG-004"], valid: ["sitecore/xm-cloud/OP-MIG-004"], invalid: [], ambiguous: [] },
    });
    expect(checkCase(baseCase, r).pass).toBe(true);
  });

  it("fails when none of anyOf was cited", () => {
    const r = askResult({
      citations: { cited: ["umbraco/13-lts/OP-CNT-002"], valid: ["umbraco/13-lts/OP-CNT-002"], invalid: [], ambiguous: [] },
    });
    const outcome = checkCase(baseCase, r);
    expect(outcome.pass).toBe(false);
    expect(outcome.failures[0]).toMatch(/none of the expected/);
  });

  it("fails when covered mismatches", () => {
    const r = askResult({ covered: false });
    const outcome = checkCase(baseCase, r);
    expect(outcome.failures[0]).toMatch(/covered=false/);
  });

  it("fails on forbidden-track citations", () => {
    const c: EvalCase = {
      ...baseCase,
      expect: { covered: true, anyOf: ["optimizely/cms-12/OP-MIG-004"], forbiddenTracks: ["umbraco/13-lts"], minCitations: 1 },
    };
    const r = askResult({
      citations: {
        cited: ["optimizely/cms-12/OP-MIG-004", "umbraco/13-lts/OP-CNT-002"],
        valid: ["optimizely/cms-12/OP-MIG-004", "umbraco/13-lts/OP-CNT-002"],
        invalid: [],
        ambiguous: [],
      },
    });
    const outcome = checkCase(c, r);
    expect(outcome.failures.some((f) => f.includes("forbidden track umbraco/13-lts"))).toBe(true);
  });

  it("tracks: passes with adjacent out-of-track citations when an expected-track record is cited", () => {
    const c: EvalCase = {
      ...baseCase,
      expect: { covered: true, anyOf: ["sitecore/xm-cloud/OP-MIG-004"], tracks: ["sitecore/xm-cloud"], minCitations: 1 },
    };
    const r = askResult({
      citations: {
        cited: ["sitecore/xm-cloud/OP-MIG-004", "sitecore/xp-10.x/OP-INT-009"],
        valid: ["sitecore/xm-cloud/OP-MIG-004", "sitecore/xp-10.x/OP-INT-009"],
        invalid: [],
        ambiguous: [],
      },
    });
    expect(checkCase(c, r).pass).toBe(true);
  });

  it("tracks: fails when no citation lands in an expected track", () => {
    const c: EvalCase = {
      ...baseCase,
      expect: { covered: true, anyOf: ["sitecore/xm-cloud/OP-MIG-004"], tracks: ["sitecore/xm-cloud"], minCitations: 1 },
    };
    const r = askResult({
      citations: {
        cited: ["umbraco/13-lts/OP-CNT-002"],
        valid: ["umbraco/13-lts/OP-CNT-002"],
        invalid: [],
        ambiguous: [],
      },
    });
    const outcome = checkCase(c, r);
    expect(outcome.failures.some((f) => f.includes("no citation within expected tracks"))).toBe(true);
  });

  it("flags unresolvable and ambiguous citations as failures", () => {
    const r = askResult({
      citations: {
        cited: ["sitecore/xm-cloud/OP-MIG-004"],
        valid: ["sitecore/xm-cloud/OP-MIG-004"],
        invalid: ["OP-FAKE-999"],
        ambiguous: ["OP-MIG-004"],
      },
    });
    const outcome = checkCase(baseCase, r);
    expect(outcome.pass).toBe(false);
    expect(outcome.failures.some((f) => f.startsWith("unresolvable"))).toBe(true);
    expect(outcome.failures.some((f) => f.startsWith("ambiguous"))).toBe(true);
  });

  it("not-covered cases pass when covered=false even with nearest-family citations", () => {
    const c: EvalCase = { id: "nc", question: "q", expect: { covered: false } };
    const r = askResult({
      covered: false,
      coverageLine: "the KB does not cover teleportation",
      citations: { cited: ["sitecore/xm-cloud/OP-MIG-004"], valid: ["sitecore/xm-cloud/OP-MIG-004"], invalid: [], ambiguous: [] },
    });
    expect(checkCase(c, r).pass).toBe(true);
  });
});

describe("validateCases", () => {
  it("rejects expected records missing from the KB and duplicate ids", () => {
    const cases: EvalCase[] = [
      { id: "a", question: "q", expect: { covered: true, anyOf: ["sitecore/xm-cloud/OP-MIG-004"] } },
      { id: "a", question: "q", expect: { covered: false } },
      { id: "b", question: "q", expect: { covered: true, anyOf: ["sitecore/xm-cloud/OP-NOPE-999"] } },
    ];
    const errors = validateCases(cases, ["sitecore/xm-cloud/OP-MIG-004"]);
    expect(errors.some((e) => e.includes("duplicate id a"))).toBe(true);
    expect(errors.some((e) => e.includes("OP-NOPE-999"))).toBe(true);
    expect(errors.filter((e) => e.includes("a"))).toHaveLength(2);
  });
});

describe("summarizeFailures", () => {
  it("routes failures into prompt vs retrieval buckets", () => {
    const outcomes = [
      { caseId: "a", pass: false, failures: ["unresolvable citations: OP-FAKE-999"], covered: true, validCitations: [], rounds: 1, toolCallsMade: 1, durationMs: 1 },
      { caseId: "b", pass: false, failures: ["none of the expected records cited (wanted x; got y)"], covered: true, validCitations: [], rounds: 1, toolCallsMade: 1, durationMs: 1 },
      { caseId: "c", pass: false, failures: ["covered=false, expected true"], covered: false, validCitations: [], rounds: 1, toolCallsMade: 1, durationMs: 1 },
    ];
    const t = summarizeFailures(outcomes as never);
    expect(t.prompt).toHaveLength(1);
    expect(t.retrieval).toHaveLength(1);
    expect(t.expectation).toHaveLength(1);
  });
});
