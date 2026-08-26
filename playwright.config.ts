import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const webOrigin = "http://127.0.0.1:15180";
const linuxLibraryFallback =
  process.env.DXPWISE_PLAYWRIGHT_LIBRARY_PATH ??
  path.join(homedir(), ".cache", "dxpwise-playwright-libs");

// Some locked-down Linux workspaces cannot install Playwright's apt packages.
// Prefer normal system libraries, but inherit a user-local fallback when present.
if (process.platform === "linux" && existsSync(path.join(linuxLibraryFallback, "libnspr4.so"))) {
  const libraryPaths = (process.env.LD_LIBRARY_PATH ?? "").split(path.delimiter).filter(Boolean);
  if (!libraryPaths.includes(linuxLibraryFallback)) libraryPaths.unshift(linuxLibraryFallback);
  process.env.LD_LIBRARY_PATH = libraryPaths.join(path.delimiter);
}

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.pw.ts",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: webOrigin,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
