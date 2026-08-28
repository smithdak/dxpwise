import { expect, test, type APIResponse, type Page } from "@playwright/test";

const protectedSurfaces = ["search", "ask", "settings"] as const;
const featureApiPattern = /^\/api\/(?:search|ask|chats(?:\/|$)|settings(?:\/|$))/;

function observeFeatureRequests(page: Page): string[] {
  const paths: string[] = [];
  page.on("request", (request) => {
    const pathname = new URL(request.url()).pathname;
    if (featureApiPattern.test(pathname)) paths.push(pathname);
  });
  return paths;
}

test("keeps the signed-out landing public without opening product APIs", async ({ page }) => {
  const featureRequests = observeFeatureRequests(page);
  const statusResponse = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/status",
  );

  await page.goto("/");
  await statusResponse;

  await expect(page.getByRole("heading", { name: "Cited answers for DXP work." })).toBeVisible();
  await expect(
    page.getByText(
      "Create a free account to search version-pinned DXP knowledge, ask questions whose claims resolve to sources, and keep the evidence attached to the work.",
    ),
  ).toBeVisible();
  await expect(page.getByText("Free account required", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Your private evidence workspace" }),
  ).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Surfaces" })).toHaveCount(0);
  await expect(page.getByRole("searchbox", { name: "Search query" })).toHaveCount(0);
  expect(featureRequests).toEqual([]);
});

test("explains the pinned knowledge snapshot on hover and keyboard focus", async ({ page }) => {
  await page.goto("/");

  const trigger = page.getByRole("button", { name: /knowledge snapshot/i });
  const popover = page.locator('[role="tooltip"]');

  await trigger.hover();
  await expect(popover).toBeVisible();
  await expect(popover.getByText("Version-pinned DXP evidence")).toBeVisible();
  await expect(popover.getByText("4 operations")).toBeVisible();
  await expect(popover.getByText("1 work item")).toBeVisible();
  await expect(popover.getByText(/Sitecore, Optimizely, Umbraco/)).toBeVisible();

  await page.mouse.move(0, 0);
  await expect(popover).toBeHidden();

  await trigger.focus();
  await expect(popover).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(popover).toBeHidden();
});

test("fails closed on every protected route without browser auth configuration", async ({
  page,
}) => {
  const featureRequests = observeFeatureRequests(page);

  for (const surface of protectedSurfaces) {
    await page.goto(`/${surface}`);

    await expect.poll(() => new URL(page.url()).pathname).toBe(`/${surface}`);
    await expect(
      page.getByRole("heading", { name: "Sign-in is temporarily unavailable." }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "This deployment is missing its account configuration. Search, Ask, and Settings remain locked until the operator restores it.",
      ),
    ).toBeVisible();
    await expect(page.locator("main.protected-access-state")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Surfaces" })).toHaveCount(0);
  }

  expect(featureRequests).toEqual([]);
});

test("reports a signed-out Clerk gate from the deterministic fixture server", async ({
  request,
}) => {
  const response = await request.get("http://127.0.0.1:18931/api/status");

  expect(response.ok()).toBeTruthy();
  await expect(response.json()).resolves.toMatchObject({
    ops: 4,
    work: 1,
    auth: { required: true, authenticated: false, mode: "clerk" },
  });
});

test("rejects anonymous requests to every feature API family", async ({ request }) => {
  const requests: Array<Promise<APIResponse>> = [
    request.get("http://127.0.0.1:18931/api/search?q=sitecore"),
    request.post("http://127.0.0.1:18931/api/ask", { data: { q: "How do I migrate?" } }),
    request.get("http://127.0.0.1:18931/api/chats"),
    request.get("http://127.0.0.1:18931/api/settings/providers"),
  ];

  for (const response of await Promise.all(requests)) {
    expect(response.status()).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      error: expect.stringMatching(/sign in/i),
    });
  }
});

test("keeps public and locked states usable at desktop and phone widths", async ({
  page,
}, testInfo) => {
  for (const viewport of [
    { name: "desktop", width: 1440, height: 900 },
    { name: "phone", width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    for (const surface of ["", ...protectedSurfaces]) {
      await page.goto(`/${surface}`);
      await expect(
        surface
          ? page.getByRole("heading", { name: "Sign-in is temporarily unavailable." })
          : page.getByRole("heading", { name: "Cited answers for DXP work." }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);

      const label = surface || "landing";
      await testInfo.attach(`${label}-${viewport.name}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    }
  }
});
