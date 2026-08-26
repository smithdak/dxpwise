import { describe, expect, it } from "vitest";
import { isSurfaceNavigationAvailable } from "../web/src/shell-access.js";

describe("authenticated shell navigation", () => {
  it("stays visible while a signed-in Clerk session is synchronizing with the API", () => {
    expect(
      isSurfaceNavigationAvailable({
        authRequired: true,
        clerkMode: true,
        clerkSignedIn: true,
        serverAuthenticated: false,
      }),
    ).toBe(true);
  });

  it("stays hidden for signed-out Clerk sessions", () => {
    expect(
      isSurfaceNavigationAvailable({
        authRequired: true,
        clerkMode: true,
        clerkSignedIn: false,
        serverAuthenticated: false,
      }),
    ).toBe(false);
  });

  it("uses server authentication outside Clerk mode", () => {
    expect(
      isSurfaceNavigationAvailable({
        authRequired: true,
        clerkMode: false,
        clerkSignedIn: false,
        serverAuthenticated: true,
      }),
    ).toBe(true);
  });
});
