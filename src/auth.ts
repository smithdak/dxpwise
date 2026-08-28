import { createClerkClient } from "@clerk/backend";
import type { IncomingMessage } from "node:http";
import type { Principal } from "./app/types.js";

export interface ClerkAuthenticator {
  readonly mode: "clerk";
  authenticate(req: IncomingMessage): Promise<Principal | undefined>;
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function toWebRequest(req: IncomingMessage): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else if (value !== undefined) {
      headers.set(name, value);
    }
  }
  const protocol = firstHeader(req.headers["x-forwarded-proto"]) ?? "http";
  const host = firstHeader(req.headers["x-forwarded-host"]) ?? req.headers.host ?? "localhost";
  return new Request(`${protocol}://${host}${req.url ?? "/"}`, {
    method: req.method,
    headers,
  });
}

interface ClerkEnvironment {
  DXPWISE_AUTHORIZED_PARTIES?: string;
  NODE_ENV?: string;
  VERCEL_BRANCH_URL?: string;
  VERCEL_PROJECT_PRODUCTION_URL?: string;
  VERCEL_URL?: string;
}

const LOCAL_AUTHORIZED_PARTIES = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:8930",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
  "http://127.0.0.1:8930",
];

function vercelOrigin(value: string | undefined): string | undefined {
  const hostname = value?.trim();
  if (!hostname) return undefined;

  try {
    const url = new URL(hostname.includes("://") ? hostname : `https://${hostname}`);
    return url.protocol === "https:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export function resolveAuthorizedParties(env: ClerkEnvironment = process.env): string[] {
  const configured = (env.DXPWISE_AUTHORIZED_PARTIES ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const vercelParties = [
    vercelOrigin(env.VERCEL_URL),
    vercelOrigin(env.VERCEL_BRANCH_URL),
    vercelOrigin(env.VERCEL_PROJECT_PRODUCTION_URL),
  ].filter((value): value is string => Boolean(value));
  const developmentParties = env.NODE_ENV === "production" ? [] : LOCAL_AUTHORIZED_PARTIES;
  const parties = [...new Set([...configured, ...vercelParties, ...developmentParties])];

  if (env.NODE_ENV === "production" && parties.length === 0) {
    throw new Error(
      "DXPWISE_AUTHORIZED_PARTIES or a trusted Vercel deployment origin is required when Clerk runs in production",
    );
  }

  return parties;
}

export function createClerkAuthenticatorFromEnv(): ClerkAuthenticator | undefined {
  const secretKey = process.env.CLERK_SECRET_KEY;
  const publishableKey =
    process.env.CLERK_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ??
    process.env.VITE_CLERK_PUBLISHABLE_KEY;
  if (!secretKey && !publishableKey) return undefined;
  if (!secretKey || !publishableKey) {
    throw new Error("Clerk requires both CLERK_SECRET_KEY and CLERK_PUBLISHABLE_KEY");
  }

  const parties = resolveAuthorizedParties();
  const jwtKey = process.env.CLERK_JWT_KEY?.replace(/\\n/g, "\n");
  const client = createClerkClient({ secretKey, publishableKey });

  return {
    mode: "clerk",
    async authenticate(req) {
      const state = await client.authenticateRequest(toWebRequest(req), {
        acceptsToken: "session_token",
        authorizedParties: parties,
        ...(jwtKey ? { jwtKey } : {}),
      });
      if (!state.isAuthenticated) return undefined;
      const auth = state.toAuth();
      if (!auth.isAuthenticated || !auth.userId) return undefined;
      return {
        userId: auth.userId,
        orgId: auth.orgId ?? null,
        sessionId: auth.sessionId,
        orgSlug: auth.orgSlug ?? undefined,
        orgRole: auth.orgRole ?? undefined,
        orgPermissions: auth.orgPermissions ?? undefined,
      };
    },
  };
}
