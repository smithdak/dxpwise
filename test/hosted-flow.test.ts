import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  CredentialCipher,
  StoreNotFoundError,
  type AppScope,
  type AppStore,
  type BeginGenerationInput,
  type BeginGenerationResult,
  type Chat,
  type CompleteGenerationInput,
  type CreateProviderConnectionInput,
  type FailGenerationInput,
  type Generation,
  type Message,
  type Principal,
  type ProviderConnection,
  type StoredProviderConnection,
  type UpdateProviderConnectionInput,
} from "../src/app/index.js";
import { startWebServer } from "../src/web-server.js";
import { DB_ONLY_RAW, fakeKbDatabase, fixtureDbRows } from "./kb-db-rows.js";

const FIXTURE_ROOT = path.join(import.meta.dirname, "fixtures");

// Tests leave DATABASE_URL unset, so getDatabase() returns undefined unless a test sets rows.
const kbDatabase = vi.hoisted(() => ({ rows: undefined as unknown[] | undefined }));

vi.mock("../src/db/client.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("../src/db/client.js")>();
  return {
    ...original,
    getDatabase: (databaseUrl?: string) =>
      kbDatabase.rows ? fakeKbDatabase(kbDatabase.rows) : original.getDatabase(databaseUrl),
  };
});
const USER_A_KEY = "sk-or-v1-user-a-secret-1234";
const USER_A_OPENAI_KEY = "sk-proj-user-a-openai-5678";
const USER_A_ANTHROPIC_KEY = "sk-ant-user-a-anthropic-9012";
const USER_C_OAUTH_KEY = "sk-or-v1-oauth-secret-9876";

class MemoryHostedStore {
  readonly connections = new Map<string, StoredProviderConnection>();
  readonly chats = new Map<string, Chat>();
  readonly messages = new Map<string, Message[]>();
  readonly generations = new Map<string, Generation>();

  async syncPrincipal(principal: Principal): Promise<AppScope> {
    return {
      userId: `db:${principal.userId}`,
      workspaceId: principal.orgId
        ? `workspace:${principal.orgId}`
        : `personal:${principal.userId}`,
      clerkUserId: principal.userId,
      clerkOrgId: principal.orgId,
      workspaceKind: principal.orgId ? "organization" : "personal",
      sessionId: principal.sessionId,
      orgRole: principal.orgRole ?? (principal.orgId ? "org:member" : "personal:owner"),
      orgPermissions: principal.orgPermissions ?? [],
    };
  }

  async listProviderConnections(scope: AppScope): Promise<ProviderConnection[]> {
    return [...this.connections.values()]
      .filter(
        (connection) =>
          connection.ownerUserId === scope.userId || connection.workspaceId === scope.workspaceId,
      )
      .map(publicConnection);
  }

  async createProviderConnection(
    scope: AppScope,
    input: CreateProviderConnectionInput,
  ): Promise<ProviderConnection> {
    const now = new Date();
    const ownedConnections = [...this.connections.values()].filter(
      (candidate) =>
        candidate.ownerUserId === scope.userId || candidate.workspaceId === scope.workspaceId,
    );
    const isDefault = input.isDefault ?? !ownedConnections.some((candidate) => candidate.isDefault);
    if (isDefault) {
      for (const candidate of ownedConnections) candidate.isDefault = false;
    }
    const connection: StoredProviderConnection = {
      id: input.id ?? randomUUID(),
      scope: input.scope,
      ownerUserId: input.scope === "user" ? scope.userId : null,
      workspaceId: input.scope === "workspace" ? scope.workspaceId : null,
      provider: input.provider,
      authMethod: input.authMethod,
      label: input.label,
      model: input.model,
      isDefault,
      providerAccountId: input.providerAccountId ?? null,
      fingerprint: input.encryptedSecret.fingerprint,
      lastFour: input.encryptedSecret.lastFour,
      status: "active",
      lastValidatedAt: null,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: now,
      updatedAt: now,
      encryptedSecret: input.encryptedSecret,
    };
    this.connections.set(connection.id, connection);
    return publicConnection(connection);
  }

  async getProviderConnectionForUse(
    scope: AppScope,
    connectionId: string,
  ): Promise<StoredProviderConnection | undefined> {
    const connection = this.connections.get(connectionId);
    if (
      !connection ||
      connection.status !== "active" ||
      (connection.ownerUserId !== scope.userId && connection.workspaceId !== scope.workspaceId)
    ) {
      return undefined;
    }
    connection.lastUsedAt = new Date();
    return connection;
  }

  async setProviderConnectionValidation(
    scope: AppScope,
    connectionId: string,
    result: { valid: boolean; providerAccountId?: string | null },
  ): Promise<void> {
    const connection = await this.getProviderConnectionForUse(scope, connectionId);
    if (!connection) throw new StoreNotFoundError("provider connection");
    connection.status = result.valid ? "active" : "invalid";
    connection.providerAccountId = result.providerAccountId ?? connection.providerAccountId;
    connection.lastValidatedAt = new Date();
  }

  async updateProviderConnection(
    scope: AppScope,
    connectionId: string,
    input: UpdateProviderConnectionInput,
  ): Promise<ProviderConnection> {
    const connection = this.connections.get(connectionId);
    if (
      !connection ||
      (connection.ownerUserId !== scope.userId && connection.workspaceId !== scope.workspaceId)
    ) {
      throw new StoreNotFoundError("provider connection");
    }
    if (input.isDefault) {
      for (const candidate of this.connections.values()) {
        if (
          candidate.ownerUserId === connection.ownerUserId &&
          candidate.workspaceId === connection.workspaceId
        ) {
          candidate.isDefault = false;
        }
      }
    }
    if (input.model !== undefined) connection.model = input.model;
    if (input.isDefault !== undefined) connection.isDefault = input.isDefault;
    connection.updatedAt = new Date();
    return publicConnection(connection);
  }

  async revokeProviderConnection(scope: AppScope, connectionId: string): Promise<void> {
    const connection = this.connections.get(connectionId);
    if (
      connection &&
      (connection.ownerUserId === scope.userId || connection.workspaceId === scope.workspaceId)
    ) {
      this.connections.delete(connectionId);
      if (connection.isDefault) {
        const fallback = [...this.connections.values()].find(
          (candidate) =>
            candidate.status === "active" &&
            candidate.ownerUserId === connection.ownerUserId &&
            candidate.workspaceId === connection.workspaceId,
        );
        if (fallback) fallback.isDefault = true;
      }
    }
  }

  async createChat(
    scope: AppScope,
    input: { id?: string; title?: string | null; visibility?: "private" | "workspace" } = {},
  ): Promise<Chat> {
    const now = new Date();
    const chat: Chat = {
      id: input.id ?? randomUUID(),
      workspaceId: scope.workspaceId,
      createdByUserId: scope.userId,
      title: input.title ?? null,
      visibility: input.visibility ?? "private",
      status: "active",
      lastMessageAt: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    this.chats.set(chat.id, chat);
    this.messages.set(chat.id, []);
    return chat;
  }

  async listChats(scope: AppScope): Promise<Chat[]> {
    return [...this.chats.values()].filter((chat) => this.canReadChat(scope, chat));
  }

  async getChat(scope: AppScope, chatId: string): Promise<Chat | undefined> {
    const chat = this.chats.get(chatId);
    return chat && this.canReadChat(scope, chat) ? chat : undefined;
  }

  async listMessages(scope: AppScope, chatId: string): Promise<Message[]> {
    if (!(await this.getChat(scope, chatId))) throw new StoreNotFoundError("chat");
    return [...(this.messages.get(chatId) ?? [])];
  }

  async beginGeneration(
    scope: AppScope,
    input: BeginGenerationInput,
  ): Promise<BeginGenerationResult> {
    const chat = await this.getChat(scope, input.chatId);
    if (!chat) throw new StoreNotFoundError("chat");
    const now = new Date();
    const thread = this.messages.get(chat.id) ?? [];
    const message: Message = {
      id: randomUUID(),
      workspaceId: scope.workspaceId,
      chatId: chat.id,
      authorUserId: scope.userId,
      role: "user",
      ordinal: thread.length + 1,
      parts: input.parts ?? [{ type: "text", text: input.content }],
      textContent: input.content,
      metadata: null,
      clientMessageId: input.clientMessageId ?? null,
      status: "complete",
      createdAt: now,
      updatedAt: now,
    };
    thread.push(message);
    this.messages.set(chat.id, thread);
    chat.lastMessageAt = now;
    chat.updatedAt = now;
    const generation: Generation = {
      id: randomUUID(),
      workspaceId: scope.workspaceId,
      chatId: chat.id,
      requestMessageId: message.id,
      responseMessageId: null,
      requestedByUserId: scope.userId,
      providerConnectionId: input.providerConnectionId ?? null,
      provider: input.provider,
      model: input.model,
      status: "pending",
      kbRef: input.kbRef,
      promptVersion: input.promptVersion,
      inputTokens: null,
      outputTokens: null,
      totalTokens: null,
      costUsdMicros: null,
      rounds: null,
      toolCalls: null,
      finishReason: null,
      errorCode: null,
      startedAt: null,
      completedAt: null,
      createdAt: now,
    };
    this.generations.set(generation.id, generation);
    return { message, generation, replayed: false };
  }

  async completeGeneration(scope: AppScope, input: CompleteGenerationInput): Promise<Generation> {
    const generation = this.generations.get(input.generationId);
    if (!generation || generation.requestedByUserId !== scope.userId) {
      throw new StoreNotFoundError("generation");
    }
    const thread = this.messages.get(generation.chatId) ?? [];
    const now = new Date();
    const response: Message = {
      id: randomUUID(),
      workspaceId: scope.workspaceId,
      chatId: generation.chatId,
      authorUserId: null,
      role: "assistant",
      ordinal: thread.length + 1,
      parts: input.parts ?? [{ type: "text", text: input.content }],
      textContent: input.content,
      metadata: input.metadata ?? null,
      clientMessageId: null,
      status: "complete",
      createdAt: now,
      updatedAt: now,
    };
    thread.push(response);
    this.messages.set(generation.chatId, thread);
    Object.assign(generation, {
      responseMessageId: response.id,
      status: "complete",
      inputTokens: input.inputTokens ?? null,
      outputTokens: input.outputTokens ?? null,
      totalTokens: input.totalTokens ?? null,
      costUsdMicros: input.costUsdMicros ?? null,
      rounds: input.rounds ?? null,
      toolCalls: input.toolCalls ?? null,
      finishReason: input.finishReason ?? null,
      model: input.resolvedModel ?? generation.model,
      startedAt: generation.createdAt,
      completedAt: now,
    });
    return generation;
  }

  async failGeneration(scope: AppScope, input: FailGenerationInput): Promise<Generation> {
    const generation = this.generations.get(input.generationId);
    if (!generation || generation.requestedByUserId !== scope.userId) {
      throw new StoreNotFoundError("generation");
    }
    generation.status = input.cancelled ? "cancelled" : "failed";
    generation.errorCode = input.errorCode;
    generation.completedAt = new Date();
    return generation;
  }

  private canReadChat(scope: AppScope, chat: Chat): boolean {
    return (
      chat.workspaceId === scope.workspaceId &&
      (chat.visibility === "workspace" || chat.createdByUserId === scope.userId)
    );
  }
}

function publicConnection(connection: StoredProviderConnection): ProviderConnection {
  const { encryptedSecret: _encryptedSecret, ...publicValue } = connection;
  return publicValue;
}

function bearer(req: { headers: { authorization?: string } }): string | undefined {
  return req.headers.authorization?.replace(/^Bearer\s+/i, "");
}

describe("hosted Clerk + BYOK + persistence flow", () => {
  const memory = new MemoryHostedStore();
  const store = memory as unknown as AppStore;
  const cipher = new CredentialCipher({
    currentKeyVersion: 1,
    keys: new Map([[1, randomBytes(32)]]) as ReadonlyMap<number, Uint8Array>,
  });
  const usedKeys: string[] = [];
  const usedProviders: Array<{ provider: string; model: string }> = [];
  const seenHistory: Array<Array<Pick<Message, "role"> & { content?: string }>> = [];
  let server: { port: number; close: () => void };

  beforeAll(async () => {
    process.env.DXPWISE_KB_PATH = FIXTURE_ROOT;
    server = await startWebServer({
      port: 0,
      store,
      cipher,
      authenticator: {
        mode: "clerk",
        async authenticate(req) {
          const token = bearer(req);
          if (!token || !["user-a", "user-b", "user-c"].includes(token)) return undefined;
          return { userId: token, orgId: null, sessionId: `session:${token}` };
        },
      },
      openRouter: {
        validateKey: vi.fn(async (apiKey: string) => ({
          label: apiKey === USER_C_OAUTH_KEY ? "OAuth account" : "User A key",
          usage: 1,
          limit: 20,
          limitRemaining: 19,
          isFreeTier: false,
        })),
        exchangeCode: vi.fn(async () => ({ key: USER_C_OAUTH_KEY, userId: "or-user-c" })),
      },
      providerModels: {
        async list(provider) {
          if (provider === "openai") {
            return [
              { id: "gpt-5-mini", name: "GPT-5 mini" },
              { id: "gpt-5.2", name: "GPT-5.2" },
            ];
          }
          if (provider === "anthropic") {
            return [{ id: "claude-sonnet-5", name: "Claude Sonnet 5" }];
          }
          return [{ id: "openrouter/auto", name: "Auto" }];
        },
      },
      createByokAgent(input) {
        usedKeys.push(input.apiKey);
        usedProviders.push({ provider: input.provider, model: input.model });
        return {
          providerName: input.provider,
          model: input.model,
          async ask(question, history = []) {
            seenHistory.push(history);
            return {
              question,
              answer: "Bulk import runs via the Sitecore CLI [OP-MIG-004].",
              coverageLine: "covered",
              coverageDeclaration: "covered",
              citations: {
                cited: ["OP-MIG-004"],
                valid: ["OP-MIG-004"],
                invalid: [],
                ambiguous: [],
              },
              sources: [
                {
                  id: "sitecore/xm-cloud/OP-MIG-004",
                  where: "sitecore/xm-cloud",
                  confidence: "high",
                  asOf: "2026-08-24",
                  urls: ["https://doc.sitecore.com/xm-cloud/example.html"],
                },
              ],
              sourcesBlock: "Sources (dxp-kb@3452acb):",
              covered: true,
              provider: input.provider,
              model: input.model,
              rounds: 2,
              toolCallsMade: 1,
              usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20, costUsd: 0.001 },
              calls: [],
            };
          },
        };
      },
    });
  });

  afterAll(() => {
    server.close();
    delete process.env.DXPWISE_KB_PATH;
  });

  function api(pathname: string, token?: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (token) headers.set("authorization", `Bearer ${token}`);
    return fetch(`http://localhost:${server.port}${pathname}`, { ...init, headers });
  }

  it("requires a Clerk session for hosted settings", async () => {
    const response = await api("/api/settings/openrouter");
    expect(response.status).toBe(401);
  });

  it("stores a masked user credential without crossing user boundaries", async () => {
    const saved = await api("/api/settings/openrouter", "user-a", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apiKey: USER_A_KEY }),
    });
    expect(saved.status).toBe(200);
    const savedText = await saved.text();
    expect(savedText).not.toContain(USER_A_KEY);
    expect(JSON.parse(savedText)).toMatchObject({
      configured: true,
      authMethod: "api_key",
      keyLastFour: "1234",
    });

    const ownSettings = await api("/api/settings/openrouter", "user-a");
    expect(await ownSettings.json()).toMatchObject({ configured: true, keyLastFour: "1234" });
    const otherSettings = await api("/api/settings/openrouter", "user-b");
    expect(await otherSettings.json()).toEqual({ configured: false });
  });

  it("persists and reloads an addressable cited chat with prior-turn history", async () => {
    const first = await api("/api/ask", "user-a", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: "How do I import content?" }),
    });
    expect(first.status).toBe(200);
    const firstAnswer = (await first.json()) as { chatId: string; messageId: string };
    expect(firstAnswer.chatId).toBeTruthy();
    expect(firstAnswer.messageId).toBeTruthy();
    expect(usedKeys).toEqual([USER_A_KEY]);
    expect(seenHistory[0]).toEqual([]);

    const loaded = await api(`/api/chats/${firstAnswer.chatId}`, "user-a");
    const thread = (await loaded.json()) as {
      messages: Array<{ role: string; content: string; metadata: unknown }>;
    };
    expect(thread.messages).toHaveLength(2);
    expect(thread.messages[1]).toMatchObject({
      role: "assistant",
      content: expect.stringContaining("[OP-MIG-004]"),
      metadata: { result: { covered: true, provider: "openrouter" } },
    });

    const followUp = await api("/api/ask", "user-a", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: "What should I verify next?", chatId: firstAnswer.chatId }),
    });
    expect(followUp.status).toBe(200);
    expect(seenHistory[1]).toHaveLength(2);
    expect(usedKeys).toEqual([USER_A_KEY, USER_A_KEY]);

    const crossUser = await api(`/api/chats/${firstAnswer.chatId}`, "user-b");
    expect(crossUser.status).toBe(404);
  });

  it("connects direct providers and routes Ask through a selected model", async () => {
    const openai = await api("/api/settings/providers/openai", "user-a", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apiKey: USER_A_OPENAI_KEY }),
    });
    expect(openai.status).toBe(200);
    const openaiConnection = (await openai.json()) as {
      id: string;
      provider: string;
      model: string;
      isDefault: boolean;
    };
    expect(openaiConnection).toMatchObject({
      provider: "openai",
      model: "gpt-5-mini",
      isDefault: true,
    });

    const anthropic = await api("/api/settings/providers/anthropic", "user-a", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apiKey: USER_A_ANTHROPIC_KEY, model: "claude-sonnet-5" }),
    });
    expect(anthropic.status).toBe(200);
    const anthropicConnection = (await anthropic.json()) as { id: string };

    const settings = await api("/api/settings/providers", "user-a");
    const providerSettings = (await settings.json()) as {
      connections: Array<{ id: string; provider: string; isDefault: boolean }>;
      defaultConnectionId: string;
    };
    expect(providerSettings.connections.map((connection) => connection.provider).sort()).toEqual([
      "anthropic",
      "openai",
      "openrouter",
    ]);
    expect(providerSettings.defaultConnectionId).toBe(anthropicConnection.id);

    const selectedAsk = await api("/api/ask", "user-a", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        q: "Which import model should I use?",
        providerConnectionId: openaiConnection.id,
        model: "gpt-5.2",
      }),
    });
    expect(selectedAsk.status).toBe(200);
    expect(await selectedAsk.json()).toMatchObject({ provider: "openai", model: "gpt-5.2" });
    expect(usedKeys.at(-1)).toBe(USER_A_OPENAI_KEY);
    expect(usedProviders.at(-1)).toEqual({ provider: "openai", model: "gpt-5.2" });

    const crossUser = await api("/api/ask", "user-b", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: "Can I use this?", providerConnectionId: openaiConnection.id }),
    });
    expect(crossUser.status).toBe(409);

    const updated = await api(`/api/settings/providers/${openaiConnection.id}`, "user-a", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: "gpt-5.2", isDefault: true }),
    });
    expect(await updated.json()).toMatchObject({ model: "gpt-5.2", isDefault: true });

    const removed = await api(`/api/settings/providers/${anthropicConnection.id}`, "user-a", {
      method: "DELETE",
    });
    expect(removed.status).toBe(200);
    const afterDelete = await api("/api/settings/providers", "user-a");
    const afterDeleteBody = (await afterDelete.json()) as {
      connections: Array<{ provider: string }>;
      defaultConnectionId: string;
    };
    expect(afterDeleteBody.connections.map((connection) => connection.provider).sort()).toEqual([
      "openai",
      "openrouter",
    ]);
    expect(afterDeleteBody.defaultConnectionId).toBe(openaiConnection.id);
  });

  it("exchanges OAuth on the server and never returns the issued key", async () => {
    const response = await api("/api/settings/openrouter/oauth/exchange", "user-c", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "oauth-code", codeVerifier: "v".repeat(64) }),
    });
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).not.toContain(USER_C_OAUTH_KEY);
    expect(JSON.parse(body)).toMatchObject({
      configured: true,
      authMethod: "oauth",
      keyLastFour: "9876",
    });
  });
});

describe("hosted provider credential readiness", () => {
  it("blocks OAuth before exchanging a code when encryption is not configured", async () => {
    const envNames = [
      "DXPWISE_CREDENTIAL_ENCRYPTION_KEY",
      "DXPWISE_CREDENTIAL_ENCRYPTION_KEYS",
      "DXPWISE_CREDENTIAL_FINGERPRINT_KEY",
    ] as const;
    const previous = new Map(envNames.map((name) => [name, process.env[name]]));
    const previousKbPath = process.env.DXPWISE_KB_PATH;
    for (const name of envNames) delete process.env[name];
    process.env.DXPWISE_KB_PATH = FIXTURE_ROOT;

    const exchangeCode = vi.fn(async () => ({ key: USER_C_OAUTH_KEY, userId: "or-user-c" }));
    const server = await startWebServer({
      port: 0,
      store: new MemoryHostedStore() as unknown as AppStore,
      authenticator: {
        mode: "clerk",
        async authenticate(req) {
          return bearer(req) === "user-c"
            ? { userId: "user-c", orgId: null, sessionId: "session:user-c" }
            : undefined;
        },
      },
      openRouter: {
        exchangeCode,
        validateKey: vi.fn(),
      },
    });

    try {
      const status = await fetch(`http://localhost:${server.port}/api/status`, {
        headers: { authorization: "Bearer user-c" },
      });
      expect(await status.json()).toMatchObject({
        persistence: { available: true, healthy: true },
        providerConnections: {
          available: false,
          reason: "Encrypted provider credential storage is not configured for this deployment.",
        },
      });

      const exchange = await fetch(
        `http://localhost:${server.port}/api/settings/openrouter/oauth/exchange`,
        {
          method: "POST",
          headers: {
            authorization: "Bearer user-c",
            "content-type": "application/json",
          },
          body: JSON.stringify({ code: "oauth-code", codeVerifier: "v".repeat(64) }),
        },
      );
      expect(exchange.status).toBe(503);
      expect(exchangeCode).not.toHaveBeenCalled();
    } finally {
      server.close();
      for (const name of envNames) {
        const value = previous.get(name);
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      if (previousKbPath === undefined) delete process.env.DXPWISE_KB_PATH;
      else process.env.DXPWISE_KB_PATH = previousKbPath;
    }
  });
});

describe("hosted Ask with the KB loaded from Postgres rows", () => {
  const KB_ENV = [
    "DXPWISE_KB_PATH",
    "OPEN_DXP_KB_PATH",
    "DXPWISE_KB_REF",
    "OPEN_DXP_KB_REF",
  ] as const;
  const previousEnv = new Map<string, string | undefined>();
  const realFetch = globalThis.fetch;
  const providerRequests: Array<{ messages: Array<{ role: string; content: string | null }> }> = [];
  let server: { port: number; close: () => void };

  function completion(message: Record<string, unknown>): Response {
    return new Response(
      JSON.stringify({
        id: "chatcmpl-test",
        model: "gpt-5-mini",
        choices: [{ message, finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }

  beforeAll(async () => {
    for (const name of KB_ENV) {
      previousEnv.set(name, process.env[name]);
      delete process.env[name];
    }
    kbDatabase.rows = await fixtureDbRows();

    // The agent is the real one. Only the model provider's HTTP endpoint is scripted.
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith("https://api.openai.com/")) return realFetch(input, init);
      providerRequests.push(JSON.parse(String(init?.body)) as (typeof providerRequests)[number]);
      if (providerRequests.length === 1) {
        return completion({
          content: null,
          tool_calls: [
            {
              id: "call_1",
              type: "function",
              function: {
                name: "get_op",
                arguments: JSON.stringify({ id: "OP-LIM-001", platform: "acme", version: "v1" }),
              },
            },
          ],
        });
      }
      return completion({
        content:
          "A bulk publish job accepts at most 500 items [acme/v1/OP-LIM-001]. Coverage: covered for acme/v1.",
      });
    });

    server = await startWebServer({
      port: 0,
      store: new MemoryHostedStore() as unknown as AppStore,
      cipher: new CredentialCipher({
        currentKeyVersion: 1,
        keys: new Map([[1, randomBytes(32)]]) as ReadonlyMap<number, Uint8Array>,
      }),
      authenticator: {
        mode: "clerk",
        async authenticate(req) {
          return bearer(req) === "user-a"
            ? { userId: "user-a", orgId: null, sessionId: "session:user-a" }
            : undefined;
        },
      },
      providerModels: {
        async list() {
          return [{ id: "gpt-5-mini", name: "GPT-5 mini" }];
        },
      },
    });
  });

  afterAll(() => {
    server.close();
    vi.restoreAllMocks();
    kbDatabase.rows = undefined;
    for (const name of KB_ENV) {
      const value = previousEnv.get(name);
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  function api(pathname: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("authorization", "Bearer user-a");
    return fetch(`http://localhost:${server.port}${pathname}`, { ...init, headers });
  }

  it("searches database rows and reports the bare op ID with the row counts", async () => {
    const response = await api("/api/search?q=bulk+publish+limits&platform=acme");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      kb_ref: "db",
      total_ops: 5,
      total_work: 1,
      hits: [{ id: "OP-LIM-001", platform: "acme", version: "v1" }],
    });
  });

  it("gives the model the complete record through get_op and verifies its citation", async () => {
    const connected = await api("/api/settings/providers/openai", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apiKey: USER_A_OPENAI_KEY }),
    });
    expect(connected.status).toBe(200);

    const asked = await api("/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q: "How many items can one bulk publish job take on acme v1?" }),
    });
    expect(asked.status).toBe(200);
    expect(await asked.json()).toMatchObject({
      covered: true,
      provider: "openai",
      citations: { valid: ["acme/v1/OP-LIM-001"], invalid: [], ambiguous: [] },
      sources: [{ id: "acme/v1/OP-LIM-001", where: "acme/v1" }],
    });

    expect(providerRequests).toHaveLength(2);
    const toolResults = providerRequests[1].messages.filter((message) => message.role === "tool");
    expect(toolResults).toHaveLength(1);
    const record = JSON.parse(String(toolResults[0].content)) as typeof DB_ONLY_RAW;
    expect(record).toEqual(DB_ONLY_RAW);
    expect(record.limits.max_batch_size).toBe(500);
  });
});
