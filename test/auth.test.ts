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

  it("requires an explicit allowlist in production", () => {
    expect(() => resolveAuthorizedParties({ NODE_ENV: "production" })).toThrow(
      "DXPWISE_AUTHORIZED_PARTIES is required when Clerk runs in production",
    );
  });
});
