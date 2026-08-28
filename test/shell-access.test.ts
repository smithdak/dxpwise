import { describe, expect, it } from "vitest";
import { isSurfaceNavigationAvailable } from "../web/src/shell-access.js";

describe("authenticated shell navigation", () => {
  it("stays visible while a signed-in Clerk session is synchronizing with the API", () => {
    expect(
      isSurfaceNavigationAvailable({
        clerkConfigured: true,
        clerkSignedIn: true,
      }),
    ).toBe(true);
  });

  it("stays hidden for signed-out Clerk sessions", () => {
    expect(
      isSurfaceNavigationAvailable({
        clerkConfigured: true,
        clerkSignedIn: false,
      }),
    ).toBe(false);
  });

  it("stays hidden when the browser build has no Clerk configuration", () => {
    expect(
      isSurfaceNavigationAvailable({
        clerkConfigured: false,
        clerkSignedIn: true,
      }),
    ).toBe(false);
  });
});
