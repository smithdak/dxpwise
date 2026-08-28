import { describe, expect, it } from "vitest";
import { resolveAuthorizedParties } from "../src/auth.js";

describe("Clerk authorized parties", () => {
  it("allows the standard Vite ports used during local development", () => {
    expect(resolveAuthorizedParties({ NODE_ENV: "development" })).toEqual(
      expect.arrayContaining([
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:8930",
      ]),
    );
  });

  it("keeps local origins when development has a partial explicit allowlist", () => {
    expect(
      resolveAuthorizedParties({
        NODE_ENV: "development",
        DXPWISE_AUTHORIZED_PARTIES: "http://localhost:5173",
      }),
    ).toEqual(
      expect.arrayContaining([
        "http://localhost:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
        "http://localhost:8930",
      ]),
    );
  });

  it("normalizes an explicit deployment allowlist", () => {
    expect(
      resolveAuthorizedParties({
        NODE_ENV: "production",
        DXPWISE_AUTHORIZED_PARTIES: " https://app.dxpwise.com, https://preview.dxpwise.com ",
      }),
    ).toEqual(["https://app.dxpwise.com", "https://preview.dxpwise.com"]);
  });

  it("adds trusted Vercel deployment origins to the explicit production allowlist", () => {
    expect(
      resolveAuthorizedParties({
        NODE_ENV: "production",
        DXPWISE_AUTHORIZED_PARTIES: "https://dxpwise.vercel.app",
        VERCEL_URL: "dxpwise-a1b2c3.vercel.app",
        VERCEL_BRANCH_URL: "https://dxpwise-git-main.vercel.app/path",
      }),
    ).toEqual([
      "https://dxpwise.vercel.app",
      "https://dxpwise-a1b2c3.vercel.app",
      "https://dxpwise-git-main.vercel.app",
    ]);
  });

  it("accepts a trusted Vercel deployment origin without a redundant explicit allowlist", () => {
    expect(
      resolveAuthorizedParties({
        NODE_ENV: "production",
        VERCEL_URL: "dxpwise-a1b2c3.vercel.app",
      }),
    ).toEqual(["https://dxpwise-a1b2c3.vercel.app"]);
  });

  it("requires an authorized production origin when no trusted deployment origin is available", () => {
    expect(() => resolveAuthorizedParties({ NODE_ENV: "production" })).toThrow(
      "DXPWISE_AUTHORIZED_PARTIES or a trusted Vercel deployment origin is required when Clerk runs in production",
    );
  });
});
