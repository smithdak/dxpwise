import { expect, test } from "@playwright/test";

test("opens the review queue from the landing page", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Cited answers for DXP work." })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Surfaces" })).toBeVisible();

  await page.getByRole("button", { name: "Enter the review queue" }).click();
  await expect(page).toHaveURL(/\/search(?:\?q=)?$/);
  await expect(page.getByRole("searchbox", { name: "Search query" })).toBeFocused();
});

test("searches fixture records and reveals their source", async ({ page }) => {
  await page.goto("/search");

  const search = page.getByRole("searchbox", { name: "Search query" });
  await search.fill("bulk content import");
  await expect(page).toHaveURL(/q=bulk(?:\+|%20)content(?:\+|%20)import/);

  const result = page.getByRole("button", { name: /Item import via Sitecore CLI/i });
  await expect(result).toBeVisible();
  await result.click();
  await expect(result).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("link", { name: /doc\.sitecore\.com/i })).toBeVisible();
});

test("keeps Ask and provider setup discoverable without durable storage", async ({ page }) => {
  await page.goto("/ask");

  await expect(page.getByRole("heading", { name: "Ask DXPwise" })).toBeVisible();
  await expect(
    page.getByText("AI providers need secure storage before they can connect."),
  ).toBeVisible();

  await page.getByRole("button", { name: "View provider settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("heading", { name: "AI providers" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "OpenAI" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Anthropic" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Connect OpenRouter" })).toBeDisabled();
});

test("serves the complete deterministic fixture snapshot", async ({ request }) => {
  const response = await request.get("http://127.0.0.1:18931/api/status");
  expect(response.ok()).toBeTruthy();
  await expect(response.json()).resolves.toMatchObject({ ops: 4, work: 1 });
});

test("routes Ask through the selected provider and model", async ({ page }, testInfo) => {
  let askBody: Record<string, unknown> | undefined;
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/status") {
      await route.fulfill({
        json: {
          ref: "test-ref",
          ops: 4,
          work: 1,
          auth: { required: false, authenticated: true, mode: "open" },
          persistence: { available: true, healthy: true },
          providerConnections: { available: true },
          agent: { available: true, provider: "openrouter", model: "openrouter/auto" },
        },
      });
      return;
    }
    if (path === "/api/settings/providers") {
      await route.fulfill({
        json: {
          defaultConnectionId: "conn-openrouter",
          connections: [
            {
              id: "conn-openrouter",
              provider: "openrouter",
              configured: true,
              status: "active",
              authMethod: "oauth",
              label: "OpenRouter",
              keyLastFour: "1234",
              model: "openrouter/auto",
              isDefault: true,
            },
            {
              id: "conn-openai",
              provider: "openai",
              configured: true,
              status: "active",
              authMethod: "api_key",
              label: "OpenAI",
              keyLastFour: "5678",
              model: "gpt-5-mini",
              isDefault: false,
            },
          ],
        },
      });
      return;
    }
    if (path.endsWith("/models")) {
      await route.fulfill({
        json: {
          provider: path.includes("conn-openai") ? "openai" : "openrouter",
          models: path.includes("conn-openai")
            ? [
                { id: "gpt-5-mini", name: "GPT-5 mini" },
                { id: "gpt-5.2", name: "GPT-5.2" },
              ]
            : [{ id: "openrouter/auto", name: "Auto" }],
        },
      });
      return;
    }
    if (path === "/api/chats") {
      await route.fulfill({ json: { chats: [] } });
      return;
    }
    if (path === "/api/ask") {
      askBody = request.postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        json: {
          question: askBody.q,
          answer: "Use the verified import workflow [OP-MIG-004].",
          covered: true,
          citations: {
            cited: ["OP-MIG-004"],
            valid: ["OP-MIG-004"],
            invalid: [],
            ambiguous: [],
          },
          sources: [],
          sourcesBlock: "",
          provider: "openai",
          model: "gpt-5.2",
        },
      });
      return;
    }
    await route.fallback();
  });

  await page.goto("/ask");
  await page.getByLabel("Provider").selectOption("conn-openai");
  await page.getByRole("combobox", { name: "Model", exact: true }).fill("gpt-5.2");
  await page.getByRole("textbox", { name: "Question" }).fill("How should I import content?");
  await page.locator(".thread-composer").getByRole("button", { name: "Ask" }).click();

  await expect(page.getByText("OpenAI · gpt-5.2")).toBeVisible();
  expect(askBody).toMatchObject({
    q: "How should I import content?",
    providerConnectionId: "conn-openai",
    model: "gpt-5.2",
  });

  await page.getByRole("button", { name: "Manage" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("heading", { name: "AI providers" })).toBeVisible();
  await expect(page.getByText("2 of 3 providers connected")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Anthropic" })).toBeVisible();
  await testInfo.attach("providers-connected-desktop", {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
});

test("keeps core surfaces usable at desktop and phone widths", async ({ page }, testInfo) => {
  for (const viewport of [
    { name: "desktop", width: 1440, height: 900 },
    { name: "phone", width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    for (const surface of ["search", "ask", "settings"] as const) {
      await page.goto(`/${surface}`);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);

      await testInfo.attach(`${surface}-${viewport.name}`, {
        body: await page.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    }
  }
});
