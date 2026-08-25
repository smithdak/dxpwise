import { afterAll, beforeAll, describe, expect, it } from "vitest";
import path from "node:path";
import { startWebServer } from "../src/web-server.js";

const FIXTURE_ROOT = path.join(import.meta.dirname, "fixtures");

let server: { port: number; close: () => void };

beforeAll(async () => {
  process.env.OPEN_DXP_KB_PATH = FIXTURE_ROOT;
  server = await startWebServer({ port: 0 });
});

afterAll(() => {
  server.close();
  delete process.env.OPEN_DXP_KB_PATH;
});

async function api(p: string): Promise<Response> {
  return fetch(`http://localhost:${server.port}${p}`);
}

describe("web server API", () => {
  it("reports status with ref and record counts", async () => {
    const res = await api("/api/status");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ops: number; work: number; ref: string };
    expect(body.ops).toBe(3);
    expect(body.work).toBe(1);
    expect(typeof body.ref).toBe("string");
    expect(body.ref.length).toBeGreaterThan(0);
  });

  it("returns cited hits for a keyword search", async () => {
    const res = await api("/api/search?q=sitecore%20cli%20content%20migration");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      hits: Array<{
        id: string;
        platform?: string;
        version?: string;
        confidence?: string;
        as_of?: string;
        source_urls: string[];
      }>;
      total_ops: number;
      total_work: number;
    };
    expect(body.total_ops).toBe(3);
    expect(body.hits[0].id).toBe("OP-MIG-004");
    expect(body.hits[0].platform).toBe("sitecore");
    expect(body.hits[0].version).toBe("xm-cloud");
    expect(body.hits[0].source_urls[0]).toMatch(/^https:\/\//);
    expect(body.hits[0].confidence).toBeDefined();
  });

  it("applies structured filters", async () => {
    const res = await api("/api/search?q=content&platform=umbraco&version=13-lts");
    const body = (await res.json()) as { hits: Array<{ platform?: string }> };
    expect(body.hits.length).toBeGreaterThan(0);
    expect(body.hits.every((h) => h.platform === "umbraco")).toBe(true);
  });

  it("returns an empty hit list rather than inventing coverage", async () => {
    const res = await api("/api/search?q=zzzqqqxyzzy");
    const body = (await res.json()) as { hits: unknown[] };
    expect(body.hits).toHaveLength(0);
  });

  it("404s unknown API endpoints as JSON", async () => {
    const res = await api("/api/nope");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("application/json");
  });

  it("rejects non-GET/HEAD on static paths", async () => {
    const res = await fetch(`http://localhost:${server.port}/`, { method: "POST" });
    expect([404, 405]).toContain(res.status);
  });
});

describe("web server /api/ask with an injected agent", () => {
  let askServer: { port: number; close: () => void };

  beforeAll(async () => {
    process.env.OPEN_DXP_KB_PATH = FIXTURE_ROOT;
    askServer = await startWebServer({
      port: 0,
      agent: {
        providerName: "mock",
        model: "mock-1",
        async ask(question: string) {
          return {
            question,
            answer: "Bulk import runs via the Sitecore CLI [OP-MIG-004].",
            citations: { cited: ["OP-MIG-004"], valid: ["OP-MIG-004"], invalid: [] },
            sources: [
              {
                id: "OP-MIG-004",
                where: "sitecore/xm-cloud",
                confidence: "high",
                asOf: "2026-08-24",
                urls: ["https://doc.sitecore.com/xm-cloud/example.html"],
              },
            ],
            sourcesBlock: "Sources (dxp-kb@3452acb):",
            covered: true,
            provider: "mock",
            model: "mock-1",
          };
        },
      },
    });
  });

  afterAll(() => {
    askServer.close();
    delete process.env.OPEN_DXP_KB_PATH;
  });

  it("reports agent availability in /api/status", async () => {
    const res = await fetch(`http://localhost:${askServer.port}/api/status`);
    const body = (await res.json()) as { agent?: { available: boolean; provider?: string } };
    expect(body.agent?.available).toBe(true);
    expect(body.agent?.provider).toBe("mock");
  });

  it("answers POST /api/ask with the cited result", async () => {
    const res = await fetch(`http://localhost:${askServer.port}/api/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: "How do I import content?" }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { covered: boolean; sources: unknown[]; answer: string };
    expect(body.covered).toBe(true);
    expect(body.sources).toHaveLength(1);
    expect(body.answer).toContain("[OP-MIG-004]");
  });

  it("400s on a missing question", async () => {
    const res = await fetch(`http://localhost:${askServer.port}/api/ask`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });
});
