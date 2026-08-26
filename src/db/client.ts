import { neonConfig, Pool } from "@neondatabase/serverless";
import { drizzle, type NeonDatabase } from "drizzle-orm/neon-serverless";
import WebSocket from "ws";
import * as schema from "./schema.js";

neonConfig.webSocketConstructor = WebSocket;

export type AppDatabase = NeonDatabase<typeof schema>;

let cachedDatabase: AppDatabase | undefined;
let cachedPool: Pool | undefined;
let cachedDatabaseUrl: string | undefined;

/** Returns undefined when durable storage is intentionally not configured. */
export function getDatabase(databaseUrl = process.env.DATABASE_URL): AppDatabase | undefined {
  if (!databaseUrl) return undefined;
  if (!cachedDatabase || cachedDatabaseUrl !== databaseUrl) {
    if (cachedPool) void cachedPool.end().catch(() => undefined);
    cachedPool = new Pool({ connectionString: databaseUrl });
    cachedDatabase = drizzle(cachedPool, { schema });
    cachedDatabaseUrl = databaseUrl;
  }
  return cachedDatabase;
}

export function requireDatabase(databaseUrl = process.env.DATABASE_URL): AppDatabase {
  const database = getDatabase(databaseUrl);
  if (!database) {
    throw new Error("DATABASE_URL is not configured; durable application data is unavailable");
  }
  return database;
}

export function isDatabaseConfigured(databaseUrl = process.env.DATABASE_URL): boolean {
  return Boolean(databaseUrl);
}

/** Test-only escape hatch; application code should keep the lazy singleton. */
export function resetDatabaseForTests(): void {
  if (cachedPool) void cachedPool.end().catch(() => undefined);
  cachedDatabase = undefined;
  cachedPool = undefined;
  cachedDatabaseUrl = undefined;
}
