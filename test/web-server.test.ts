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
    const body = (await res.json()) as {
      ops: number;
      work: number;
      ref: string;
      auth?: { required: boolean };
    };
    expect(body.ops).toBe(4);
    expect(body.work).toBe(1);
    expect(typeof body.ref).toBe("string");
    expect(body.ref.length).toBeGreaterThan(0);
    expect(body.auth?.required).toBe(false);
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
    expect(body.total_ops).toBe(4);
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

describe("production authentication configuration", () => {
  it("requires Clerk even when a passphrase fallback is configured", async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousPassword = process.env.DXPWISE_WEB_PASSWORD;
    process.env.NODE_ENV = "production";
    process.env.DXPWISE_WEB_PASSWORD = "test-passphrase";

    try {
      await expect(
        startWebServer({
          port: 0,
          authenticator: null,
          store: null,
        }),
      ).rejects.toThrow("Clerk authentication is required in production");
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
      if (previousPassword === undefined) delete process.env.DXPWISE_WEB_PASSWORD;
      else process.env.DXPWISE_WEB_PASSWORD = previousPassword;
    }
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

const TEST_PASSWORD = "correct horse battery staple 9";

function cookieFrom(res: Response): string {
  const raw = res.headers.get("set-cookie") ?? "";
  const m = /dxpwise_session=([^;]+)/.exec(raw);
  if (!m) throw new Error(`no session cookie in ${raw}`);
  return m[1];
}

describe("web server auth (OPEN_DXP_WEB_PASSWORD set)", () => {
  let authServer: { port: number; close: () => void };

  beforeAll(async () => {
    process.env.OPEN_DXP_KB_PATH = FIXTURE_ROOT;
    process.env.OPEN_DXP_WEB_PASSWORD = TEST_PASSWORD;
    authServer = await startWebServer({ port: 0 });
  });

  afterAll(() => {
    authServer.close();
    delete process.env.OPEN_DXP_WEB_PASSWORD;
  });

  function url(p: string): string {
    return `http://localhost:${authServer.port}${p}`;
  }

  async function loginWith(password: string): Promise<Response> {
    return fetch(url("/api/auth/login"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
  }

  it("keeps /api/status public but reports auth state", async () => {
    const res = await fetch(url("/api/status"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { auth?: { required: boolean; authenticated: boolean } };
    expect(body.auth?.required).toBe(true);
    expect(body.auth?.authenticated).toBe(false);
  });

  it("rejects feature APIs without a session cookie", async () => {
    const res = await fetch(url("/api/search?q=sitecore"));
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error?: string };
    expect(body.error).toMatch(/unauthorized/i);
  });

  it("rejects a wrong passphrase without setting a cookie", async () => {
    const res = await loginWith("not-the-passphrase");
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("accepts the right passphrase and issues a working session", async () => {
    const loginRes = await loginWith(TEST_PASSWORD);
    expect(loginRes.status).toBe(200);
    expect(loginRes.headers.get("set-cookie")).toContain("HttpOnly");
    const cookie = cookieFrom(loginRes);

    const searchRes = await fetch(url("/api/search?q=sitecore"), {
      headers: { cookie: `dxpwise_session=${cookie}` },
    });
    expect(searchRes.status).toBe(200);

    const statusRes = await fetch(url("/api/status"), {
      headers: { cookie: `dxpwise_session=${cookie}` },
    });
    const body = (await statusRes.json()) as { auth?: { authenticated: boolean } };
    expect(body.auth?.authenticated).toBe(true);
  });

  it("rejects a tampered session token", async () => {
    const loginRes = await loginWith(TEST_PASSWORD);
    const cookie = cookieFrom(loginRes);
    const dot = cookie.indexOf(".");
    const tampered = `${cookie.slice(0, dot)}${"0".repeat(4)}${cookie.slice(dot + 5)}`;
    const res = await fetch(url("/api/search?q=sitecore"), {
      headers: { cookie: `dxpwise_session=${tampered}` },
    });
    expect(res.status).toBe(401);
  });

  it("clears the session on logout", async () => {
    const loginRes = await loginWith(TEST_PASSWORD);
    const cookie = cookieFrom(loginRes);
    const outRes = await fetch(url("/api/auth/logout"), {
      method: "POST",
      headers: { cookie: `dxpwise_session=${cookie}` },
    });
    expect(outRes.status).toBe(200);
    const cleared = outRes.headers.get("set-cookie") ?? "";
    expect(cleared).toContain("Max-Age=0");
  });
});

describe("login rate limit", () => {
  let limitServer: { port: number; close: () => void };

  beforeAll(async () => {
    process.env.OPEN_DXP_KB_PATH = FIXTURE_ROOT;
    process.env.OPEN_DXP_WEB_PASSWORD = TEST_PASSWORD;
    limitServer = await startWebServer({ port: 0 });
  });

  afterAll(() => {
    limitServer.close();
    delete process.env.OPEN_DXP_WEB_PASSWORD;
  });

  it("locks an IP after repeated failures", async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await fetch(`http://localhost:${limitServer.port}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: "wrong" }),
      });
      expect(res.status).toBe(401);
    }
    const locked = await fetch(`http://localhost:${limitServer.port}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: TEST_PASSWORD }),
    });
    expect(locked.status).toBe(429);
  });
});
