import { test, expect, type Locator, type Page } from "@playwright/test";

async function brandFits(brand: Locator) {
  await expect(brand).toHaveAccessibleName("Elinafaiko — страница входа");
  await expect(brand.locator(".brand-wordmark > span")).toHaveText("Elinafaiko");
  const heart = brand.locator(".brand-heart");
  await expect(heart).toBeVisible();
  await expect(heart).toHaveAttribute("aria-hidden", "true");
  await expect(heart).toHaveCSS("color", "rgb(228, 102, 151)");
  const bounds = await brand.boundingBox();
  const textBounds = await brand.locator(".brand-wordmark > span").boundingBox();
  const heartBounds = await heart.boundingBox();
  expect(bounds).not.toBeNull(); expect(textBounds).not.toBeNull(); expect(heartBounds).not.toBeNull();
  expect(heartBounds!.x).toBeGreaterThan(textBounds!.x + textBounds!.width);
  expect(heartBounds!.x + heartBounds!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 2);
}
async function noOldBrandOrOverflow(page: Page) {
  await expect(page.locator("body")).not.toContainText(/\bLingua\b/i);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

for (const width of [320, 390, 768, 1440]) {
  test(`Elinafaiko: login, invitation and password branding at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    for (const route of ["/", "/auth/confirm?token_hash=preview-only&type=invite", "/auth/set-password"]) {
      await page.goto(route);
      await expect(page).toHaveTitle(/Elinafaiko/);
      await brandFits(page.locator(".auth-intro .brand"));
      await noOldBrandOrOverflow(page);
      await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#fff4f8");
      if (route === "/") await page.screenshot({ path: info.outputPath(`elinafaiko-login-${width}.png`), fullPage: true });
    }
  });
}
for (const role of ["teacher", "student"] as const) {
  for (const width of [320, 390, 1024, 1440]) {
    test(`Elinafaiko: ${role} wordmark, pink workspace and progress at ${width}px`, async ({ page }, info) => {
      await page.request.post("http://127.0.0.1:3298/__test/reset");
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/");
      const login = await page.request.post("/api/auth/sign-in", { data: { email: `${role}@example.test`, password: "fixture-only" } });
      expect(login.ok()).toBeTruthy();
      await page.goto(`/${role}`);
      await expect(page.locator(".topbar h1")).toBeVisible();
      await expect(page.locator(".page-intro .section-label")).toHaveText("Ваш день в Elinafaiko");
      await expect(page.locator(".workspace-hero")).toHaveCSS("background-color", role === "teacher" ? "rgb(252, 230, 239)" : "rgb(255, 240, 246)");
      await noOldBrandOrOverflow(page);
      await page.screenshot({ path: info.outputPath(`${role}-elinafaiko-${width}.png`), fullPage: true });
      if (width < 960) {
        await page.getByRole("button", { name: "Открыть меню", exact: true }).click();
        await expect(page.locator(".sidebar")).toHaveCSS("transform", "none");
        const brand = page.locator(".sidebar .brand");
        await brandFits(brand);
        const bounds = await brand.boundingBox();
        const close = await page.locator(".sidebar-close").boundingBox();
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(close!.x);
        await page.screenshot({ path: info.outputPath(`${role}-elinafaiko-menu-${width}.png`) });
      } else await brandFits(page.locator(".sidebar .brand"));
      await page.locator(".app-nav button").filter({ has: page.getByText("Прогресс", { exact: true }) }).click();
      await expect(page.locator(".topbar h1")).toHaveText("Прогресс");
      const grammar = page.getByRole("meter", { name: "Грамматика", exact: true });
      await expect(grammar).toHaveAttribute("value", "65");
      await expect(grammar).toBeVisible();
      await expect(page.locator(".skill-label").filter({ hasText: "Грамматика" })).toContainText("65");
      await noOldBrandOrOverflow(page);
      await page.screenshot({ path: info.outputPath(`${role}-elinafaiko-progress-${width}.png`), fullPage: true });
    });
  }
}
