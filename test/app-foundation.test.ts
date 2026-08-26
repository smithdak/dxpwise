import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AuthenticationError,
  CredentialCipher,
  CredentialEncryptionError,
  assertPrincipal,
  createOpenRouterAuthorizationUrl,
  createOpenRouterPkce,
  exchangeOpenRouterOAuthCode,
  isWorkspaceAdmin,
  listProviderModels,
  recommendedProviderModel,
  validateOpenRouterKey,
} from "../src/app/index.js";
import {
  getDatabase,
  isDatabaseConfigured,
  resetDatabaseForTests,
} from "../src/db/client.js";

afterEach(() => {
  vi.restoreAllMocks();
  resetDatabaseForTests();
});

describe("Clerk-compatible principals", () => {
  it("supports a personal workspace when no organization is active", () => {
    expect(assertPrincipal({ userId: "user_123", orgId: null })).toEqual({
      userId: "user_123",
      orgId: null,
    });
    expect(
      isWorkspaceAdmin({
        workspaceKind: "personal",
        orgRole: "personal:owner",
        orgPermissions: [],
      }),
    ).toBe(true);
  });

  it("rejects a signed-out principal", () => {
    expect(() => assertPrincipal({ userId: "", orgId: null })).toThrow(
      AuthenticationError,
    );
  });
});

describe("provider credential encryption", () => {
  const context = {
    connectionId: "0c80100e-27ed-4dfc-a116-092d72a9f561",
    scope: "user" as const,
    ownerId: "2be80538-8074-4b50-8882-c823c6e926e4",
    provider: "openrouter" as const,
  };

  it("round-trips with AES-256-GCM without exposing the secret", () => {
    const cipher = new CredentialCipher({
      currentKeyVersion: 1,
      keys: new Map([[1, randomBytes(32)]]),
    });
    const encrypted = cipher.encrypt("sk-or-v1-secret1234", context);

    expect(encrypted.ciphertext).not.toContain("secret");
    expect(encrypted.lastFour).toBe("1234");
    expect(cipher.decrypt(encrypted, context)).toBe("sk-or-v1-secret1234");
  });

  it("binds ciphertext to its connection and owner context", () => {
    const cipher = new CredentialCipher({
      currentKeyVersion: 1,
      keys: new Map([[1, randomBytes(32)]]),
    });
    const encrypted = cipher.encrypt("sk-or-v1-secret1234", context);

    expect(() =>
      cipher.decrypt(encrypted, { ...context, ownerId: "different-owner" }),
    ).toThrow(CredentialEncryptionError);
  });

  it("decrypts an older key version after rotation", () => {
    const key1 = randomBytes(32);
    const key2 = randomBytes(32);
    const oldCipher = new CredentialCipher({
      currentKeyVersion: 1,
      keys: new Map([[1, key1]]),
    });
    const encrypted = oldCipher.encrypt("old-secret", context);
    const rotatedCipher = new CredentialCipher({
      currentKeyVersion: 2,
      keys: new Map([
        [1, key1],
        [2, key2],
      ]),
    });

    expect(rotatedCipher.decrypt(encrypted, context)).toBe("old-secret");
    expect(rotatedCipher.encrypt("new-secret", context).keyVersion).toBe(2);
  });

  it("does not initialize from an environment without key material", () => {
    expect(() => CredentialCipher.fromEnv({})).toThrow(CredentialEncryptionError);
  });
});

describe("OpenRouter connection helpers", () => {
  it("creates an S256 PKCE flow and binds state to the callback", () => {
    const pkce = createOpenRouterPkce();
    const authorizationUrl = createOpenRouterAuthorizationUrl({
      callbackUrl: "https://dxpwise.example/api/settings/openrouter/callback",
      state: pkce.state,
      codeChallenge: pkce.challenge,
    });
    const authorization = new URL(authorizationUrl);
    const callback = new URL(authorization.searchParams.get("callback_url")!);

    expect(authorization.origin).toBe("https://openrouter.ai");
    expect(authorization.pathname).toBe("/auth");
    expect(authorization.searchParams.get("code_challenge_method")).toBe("S256");
    expect(callback.searchParams.get("state")).toBe(pkce.state);
    expect(pkce.verifier).not.toBe(pkce.challenge);
  });

  it("exchanges an authorization code without exposing it in the URL", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toMatchObject({
        code: "oauth-code",
        code_verifier: "pkce-verifier",
        code_challenge_method: "S256",
      });
      return new Response(
        JSON.stringify({ key: "sk-or-v1-returned", user_id: "or-user" }),
        { status: 200 },
      );
    });

    await expect(
      exchangeOpenRouterOAuthCode({
        code: "oauth-code",
        codeVerifier: "pkce-verifier",
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toEqual({ key: "sk-or-v1-returned", userId: "or-user" });
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      "https://openrouter.ai/api/v1/auth/keys",
    );
  });

  it("validates a key and returns only secret-free metadata", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect((init?.headers as Record<string, string>).authorization).toBe(
        "Bearer sk-or-v1-input",
      );
      return new Response(
        JSON.stringify({
          data: {
            label: "DXPwise",
            usage: 2.5,
            limit: 10,
            limit_remaining: 7.5,
            is_free_tier: false,
          },
        }),
        { status: 200 },
      );
    });

    await expect(
      validateOpenRouterKey("sk-or-v1-input", {
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toEqual({
      label: "DXPwise",
      usage: 2.5,
      limit: 10,
      limitRemaining: 7.5,
      isFreeTier: false,
    });
  });
});

describe("provider model catalogs", () => {
  it("validates OpenAI credentials through the account model list", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(String(_url)).toBe("https://api.openai.com/v1/models");
      expect((init?.headers as Record<string, string>).authorization).toBe("Bearer sk-openai");
      return new Response(
        JSON.stringify({
          data: [
            { id: "gpt-5-mini" },
            { id: "text-embedding-3-large" },
            { id: "ft:gpt-4.1-mini:team:dxp" },
          ],
        }),
        { status: 200 },
      );
    });

    const models = await listProviderModels("openai", "sk-openai", {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(models.map((model) => model.id)).toEqual([
      "gpt-5-mini",
      "ft:gpt-4.1-mini:team:dxp",
    ]);
    expect(recommendedProviderModel("openai", models)).toBe("gpt-5-mini");
  });

  it("uses Anthropic's required version and key headers", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      expect(String(_url)).toBe("https://api.anthropic.com/v1/models?limit=1000");
      expect(init?.headers).toMatchObject({
        "x-api-key": "sk-ant-test",
        "anthropic-version": "2023-06-01",
      });
      return new Response(
        JSON.stringify({ data: [{ id: "claude-sonnet-5", display_name: "Claude Sonnet 5" }] }),
        { status: 200 },
      );
    });

    await expect(
      listProviderModels("anthropic", "sk-ant-test", {
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ).resolves.toEqual([{ id: "claude-sonnet-5", name: "Claude Sonnet 5" }]);
  });

  it("requests only tool-capable OpenRouter models and keeps the auto router", async () => {
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(_url));
      expect(url.searchParams.get("supported_parameters")).toBe("tools");
      expect((init?.headers as Record<string, string>).authorization).toBe("Bearer sk-or");
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "anthropic/claude-sonnet-5",
              name: "Claude Sonnet 5",
              supported_parameters: ["tools"],
            },
          ],
        }),
        { status: 200 },
      );
    });

    const models = await listProviderModels("openrouter", "sk-or", {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(models[0]).toEqual({ id: "openrouter/auto", name: "Auto (recommended)" });
    expect(models[1]?.id).toBe("anthropic/claude-sonnet-5");
  });

  it("never reflects upstream credential error bodies", async () => {
    const secret = "sk-ant-do-not-reflect";
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: `${secret}: account detail` } }), {
        status: 401,
      }),
    );
    await expect(
      listProviderModels("anthropic", secret, {
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.not.toThrow(secret);
  });
});

describe("lazy database initialization", () => {
  it("leaves local/CLI mode operational without DATABASE_URL", () => {
    expect(isDatabaseConfigured("")).toBe(false);
    expect(getDatabase("")).toBeUndefined();
  });

  it("constructs and caches a Neon Drizzle client without connecting eagerly", () => {
    const url = "postgresql://user:password@example.test/db";
    const first = getDatabase(url);
    const second = getDatabase(url);

    expect(first).toBeDefined();
    expect(second).toBe(first);
  });
});
