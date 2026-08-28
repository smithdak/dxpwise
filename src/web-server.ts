import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, createHmac, scryptSync, timingSafeEqual } from "node:crypto";
import { loadKb } from "./kb/load.js";
import { KbIndex } from "./kb/index.js";
import { readCachedRef } from "./kb/fetch.js";
import { DEFAULT_KB_REF, kbCacheDir, webPassword } from "./config.js";

export { createWebRequestHandler, startWebServer } from "./hosted-web-server.js";
export type { WebRequestHandler, WebServerOptions } from "./hosted-web-server.js";

interface LegacyWebServerOptions {
  port?: number;
  agent?: {
    ask(question: string): Promise<{
      question: string;
      answer: string;
      citations: { valid: string[]; invalid: string[]; ambiguous?: string[] };
      sources: unknown[];
      sourcesBlock: string;
      covered: boolean;
      provider: string;
      model: string;
    }>;
    providerName: string;
    model: string;
  };
}

interface HitJson {
  id: string;
  kind: "op" | "work";
  platform?: string;
  version?: string;
  family?: string;
  title?: string;
  summary?: string;
  confidence?: string;
  as_of?: string;
  source_urls: string[];
  score: number;
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".map": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

function resolveKbDir(localPath?: string, ref?: string): string {
  return localPath ?? kbCacheDir(ref ?? DEFAULT_KB_REF);
}

const SESSION_COOKIE = "odxp_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_MAX_FAILS = 5;

function sha256(input: string): Buffer {
  return createHash("sha256").update(input).digest();
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
  } catch {
    throw new Error("invalid JSON body");
  }
}

async function respondJson(res: ServerResponse, status: number, body: unknown): Promise<void> {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

async function respondText(res: ServerResponse, status: number, message: string): Promise<void> {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(message);
}

async function serveStatic(
  res: ServerResponse,
  distDir: string,
  urlPath: string,
): Promise<boolean> {
  let distStat;
  try {
    distStat = await stat(distDir);
    if (!distStat.isDirectory()) return false;
  } catch {
    return false;
  }
  const rel = urlPath === "/" ? "/index.html" : urlPath;
  const filePath = path.normalize(path.join(distDir, rel));
  if (!filePath.startsWith(distDir)) {
    await respondText(res, 403, "forbidden");
    return true;
  }
  try {
    const data = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const immutable = rel.startsWith("/assets/");
    res.writeHead(200, {
      "Content-Type": CONTENT_TYPES[ext] ?? "application/octet-stream",
      "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
      "Content-Length": data.byteLength,
    });
    res.end(data);
    return true;
  } catch {
    if (path.extname(rel) !== "") return false;
    try {
      const indexData = await readFile(path.join(distDir, "index.html"));
      res.writeHead(200, {
        "Content-Type": CONTENT_TYPES[".html"],
        "Cache-Control": "no-cache",
        "Content-Length": indexData.byteLength,
      });
      res.end(indexData);
      return true;
    } catch {
      return false;
    }
  }
}

/** @deprecated Transitional implementation retained for compatibility tests only. */
export async function startLegacyWebServer(opts: LegacyWebServerOptions = {}): Promise<{
  port: number;
  close: () => void;
}> {
  const localPath = process.env.OPEN_DXP_KB_PATH;
  const ref = process.env.OPEN_DXP_KB_REF ?? (await readCachedRef()) ?? DEFAULT_KB_REF;
  const dir = resolveKbDir(localPath, ref);
  const { records, stats } = await loadKb(dir);
  if (records.length === 0) {
    throw new Error(`no KB records at ${dir} — run \`open-dxp kb update\` first`);
  }
  const index = new KbIndex(records);
  const agent = opts.agent;
  const distDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "web-dist");

  const password = webPassword();
  const sessionSecret = password ? scryptSync(password, "open-dxp-web-session-v1", 32) : undefined;
  const loginFails = new Map<string, { count: number; windowStart: number }>();

  function signSession(expiresAtMs: number): string {
    const mac = createHmac("sha256", sessionSecret!).update(String(expiresAtMs)).digest();
    return `${expiresAtMs}.${mac.toString("base64url")}`;
  }

  function sessionCookieValue(req: IncomingMessage): string | undefined {
    const header = req.headers.cookie;
    if (!header) return undefined;
    for (const part of header.split(";")) {
      const eq = part.indexOf("=");
      if (eq === -1) continue;
      if (part.slice(0, eq).trim() === SESSION_COOKIE) return part.slice(eq + 1).trim();
    }
    return undefined;
  }

  function verifySession(req: IncomingMessage): boolean {
    if (!sessionSecret) return true;
    const token = sessionCookieValue(req);
    if (!token) return false;
    const dot = token.indexOf(".");
    if (dot <= 0) return false;
    const expStr = token.slice(0, dot);
    const exp = Number(expStr);
    if (!Number.isInteger(exp) || exp < Date.now()) return false;
    let given: Buffer;
    try {
      given = Buffer.from(token.slice(dot + 1), "base64url");
    } catch {
      return false;
    }
    const expected = createHmac("sha256", sessionSecret).update(expStr).digest();
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  function loginLockedOut(ip: string): boolean {
    const entry = loginFails.get(ip);
    if (!entry) return false;
    if (Date.now() - entry.windowStart > LOGIN_WINDOW_MS) {
      loginFails.delete(ip);
      return false;
    }
    return entry.count >= LOGIN_MAX_FAILS;
  }

  function recordLoginFail(ip: string): void {
    const now = Date.now();
    const entry = loginFails.get(ip);
    if (!entry || now - entry.windowStart > LOGIN_WINDOW_MS) {
      loginFails.set(ip, { count: 1, windowStart: now });
      return;
    }
    entry.count += 1;
  }

  async function handleLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const ip = req.socket.remoteAddress ?? "unknown";
    if (loginLockedOut(ip)) {
      await respondJson(res, 429, { error: "too many failed attempts — wait 10 minutes" });
      return;
    }
    let body: Record<string, unknown>;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      await respondJson(res, 400, { error: (err as Error).message });
      return;
    }
    const given = typeof body.password === "string" ? body.password : "";
    const ok =
      given.length > 0 &&
      timingSafeEqual(sha256(given), sha256(password!));
    if (!ok) {
      recordLoginFail(ip);
      await respondJson(res, 401, { error: "incorrect passphrase" });
      return;
    }
    loginFails.delete(ip);
    const secure =
      (req.socket as { encrypted?: boolean }).encrypted ||
      req.headers["x-forwarded-proto"] === "https"
        ? "; Secure"
        : "";
    res.setHeader(
      "Set-Cookie",
      `${SESSION_COOKIE}=${signSession(Date.now() + SESSION_TTL_MS)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`,
    );
    await respondJson(res, 200, { ok: true });
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      if (url.pathname === "/api/auth/login") {
        if (req.method !== "POST") {
          await respondJson(res, 405, { error: "POST required" });
          return;
        }
        if (!sessionSecret) {
          await respondJson(res, 400, { error: "auth not configured — OPEN_DXP_WEB_PASSWORD is unset" });
          return;
        }
        await handleLogin(req, res);
        return;
      }
      if (url.pathname === "/api/auth/logout") {
        res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
        await respondJson(res, 200, { ok: true });
        return;
      }
      if (
        url.pathname !== "/api/status" &&
        sessionSecret &&
        !verifySession(req)
      ) {
        await respondJson(res, 401, { error: "unauthorized — sign in at / with the server passphrase" });
        return;
      }
    }
    if (url.pathname === "/api/status") {
      await respondJson(res, 200, {
        ref,
        ops: stats.ops,
        work: stats.work,
        agent: agent
          ? { available: true, provider: agent.providerName, model: agent.model }
          : { available: false },
        auth: {
          required: Boolean(sessionSecret),
          authenticated: verifySession(req),
        },
      });
      return;
    }
    if (url.pathname === "/api/ask") {
      if (req.method !== "POST") {
        await respondJson(res, 405, { error: "POST required" });
        return;
      }
      if (!agent) {
        await respondJson(res, 503, {
          error:
            "agent not configured — set ANTHROPIC_API_KEY or OPENAI_API_KEY on the server and restart",
        });
        return;
      }
      let body: { q?: unknown };
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        await respondJson(res, 400, { error: "invalid JSON body" });
        return;
      }
      const q = typeof body.q === "string" ? body.q.trim() : "";
      if (!q) {
        await respondJson(res, 400, { error: "q required" });
        return;
      }
      try {
        const result = await agent.ask(q);
        await respondJson(res, 200, result);
      } catch (err) {
        await respondJson(res, 502, { error: (err as Error).message });
      }
      return;
    }
    if (url.pathname === "/api/search") {
      const q = url.searchParams.get("q") ?? "";
      const platform = url.searchParams.get("platform") ?? undefined;
      const version = url.searchParams.get("version") ?? undefined;
      const family = url.searchParams.get("family") ?? undefined;
      const kindParam = url.searchParams.get("kind");
      const kind = kindParam === "op" || kindParam === "work" ? kindParam : undefined;
      const limitRaw = parseInt(url.searchParams.get("limit") ?? "25", 10);
      const limit = Math.min(Math.max(Number.isNaN(limitRaw) ? 25 : limitRaw, 1), 50);
      const hits = index
        .search(q, { platform, version, family, kind }, limit)
        .map<HitJson>((h) => ({
          id: h.record.id,
          kind: h.record.kind,
          platform: h.record.platform,
          version: h.record.platformVersion,
          family: h.record.family,
          title: h.record.title,
          summary: h.record.summary,
          confidence: h.record.confidence,
          as_of: h.record.asOf,
          source_urls: h.record.sourceUrls,
          score: Number(h.score.toFixed(4)),
        }));
      await respondJson(res, 200, {
        kb_ref: ref,
        total_ops: stats.ops,
        total_work: stats.work,
        query: { q, platform, version, family, kind },
        hits,
      });
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      await respondJson(res, 404, { error: "unknown endpoint" });
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      await respondText(res, 405, "method not allowed");
      return;
    }
    const served = await serveStatic(res, distDir, url.pathname);
    if (!served) {
      await respondText(res, 404, "web UI not built — run `pnpm run build:web` and reinstall");
    }
  }

  const port = opts.port ?? 8930;
  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) void respondText(res, 500, "internal error");
    });
  });

  return new Promise((resolve) => {
    server.listen(port, () => {
      const addr = server.address();
      const boundPort = typeof addr === "object" && addr ? addr.port : port;
      resolve({
        port: boundPort,
        close: () => server.close(),
      });
    });
  });
}
