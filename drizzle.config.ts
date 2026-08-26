import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    // Schema generation does not connect. Runtime initialization remains lazy.
    url:
      process.env.DATABASE_URL_UNPOOLED ??
      process.env.DATABASE_URL ??
      "postgresql://dxpwise:dxpwise@127.0.0.1:5432/dxpwise",
  },
  strict: true,
  verbose: true,
});
