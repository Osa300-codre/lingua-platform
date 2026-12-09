import { test, expect, type Locator, type Page } from "@playwright/test";

const mock = "http://127.0.0.1:3298";

async function start(page: Page, role: "teacher" | "student", width: number, height: number) {
  await page.request.post(`${mock}/__test/reset`);
  await page.setViewportSize({ width, height });
  await page.goto("/");
  const login = await page.request.post("/api/auth/sign-in", {
    data: { email: `${role}@example.test`, password: "fixture-only" },
  });
  expect(login.ok()).toBeTruthy();
  await page.goto(`/${role}`);
  await expect(page.locator(".topbar h1")).toBeVisible();
}

async function addBadge(page: Page) {
  // Geometry-only fixture, not downloaded/executed Netlify code. The observed
  // public badge uses a bottom/right iframe with a ~40px button and 18px inset.
  // Reserve a slightly larger 72px frame to include padding and rounding.
  await page.evaluate(() => {
    const frame = document.createElement("iframe");
    frame.id = "test-hosting-badge";
    frame.title = "Hosting badge geometry fixture";
    frame.style.cssText = "position:fixed;right:0;bottom:0;width:216px;height:72px;border:0;margin:0;padding:0;z-index:2147483645;background:transparent";
    frame.srcdoc = '<!doctype html><html><body style="margin:0;background:transparent"><button type="button" style="position:absolute;right:18px;bottom:18px;width:190px;height:44px;border:0;border-radius:24px;background:#142b34;color:#f4f9f9;font:600 12px Arial,sans-serif">Powered by Netlify</button></body></html>';
    document.body.append(frame);
  });
  await expect(page.frameLocator("#test-hosting-badge").getByRole("button")).toBeVisible();
}

async function clearOfBadge(page: Page, target: Locator) {
  await expect(target).toBeInViewport();
  const control = await target.boundingBox();
  const badge = await page.locator("#test-hosting-badge").boundingBox();
  expect(control).not.toBeNull();
  expect(badge).not.toBeNull();
  const overlaps = control!.x < badge!.x + badge!.width && control!.x + control!.width > badge!.x
    && control!.y < badge!.y + badge!.height && control!.y + control!.height > badge!.y;
  expect(overlaps, "The hosting badge must not cover the control").toBe(false);
}

async function navigate(page: Page, tab: string, mobile: boolean) {
  if (mobile) await page.getByRole("button", { name: "Открыть меню", exact: true }).click();
  await page.locator(".app-nav button").filter({ has: page.getByText(tab, { exact: true }) }).click();
  await expect(page.locator(".topbar h1")).toHaveText(tab);
}

for (const role of ["teacher", "student"] as const) {
  for (const [width, height] of [[320, 700], [390, 844], [768, 900], [844, 390], [959, 900], [960, 900], [1440, 900]]) {
    test(`${role}: hosting badge leaves navigation and chat reachable at ${width}x${height}`, async ({ page }, info) => {
      const mobile = width < 960;
      await start(page, role, width, height);
      await addBadge(page);
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: info.outputPath(`${role}-badge-home-${width}.png`) });
      }
      // The host badge itself remains visible and clickable: no hiding,
      // re-positioning or z-index overrides of third-party content.
      await page.frameLocator("#test-hosting-badge").getByRole("button").click();
      if (mobile) {
        const dock = page.getByRole("navigation", { name: "Быстрые разделы" });
        const tabs = role === "teacher" ? ["Обзор", "Ученики", "Расписание", "Сообщения"] : ["Главная", "Домашние задания", "Расписание", "Чат"];
        for (const tab of tabs) {
          const button = dock.getByRole("button", { name: `Перейти: ${tab}`, exact: true });
          await clearOfBadge(page, button);
          await button.click();
          await expect(page.locator(".topbar h1")).toHaveText(tab);
        }
        const more = dock.getByRole("button", { name: "Все разделы", exact: true });
        await clearOfBadge(page, more);
        await more.click();
        const help = page.getByRole("button", { name: "Помощь", exact: true });
        const logout = page.getByRole("button", { name: "Выйти из кабинета", exact: true });
        await logout.scrollIntoViewIfNeeded();
        await clearOfBadge(page, logout);
        await logout.click({ trial: true }); // Check hit-testing without signing out.
        await help.scrollIntoViewIfNeeded();
        await clearOfBadge(page, help);
        await help.click();
        await expect(page.getByRole("dialog", { name: "Здесь всё просто" })).toBeVisible();
        await page.keyboard.press("Escape");
      }
      await navigate(page, role === "teacher" ? "Сообщения" : "Чат", mobile);
      const composer = page.getByRole("textbox", { name: "Новое сообщение" });
      await composer.fill("Badge layout check — not sent");
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await clearOfBadge(page, page.locator(".workspace-footer"));
      if (!mobile) await expect(page.locator(".sidebar .brand")).toBeInViewport();
      await composer.scrollIntoViewIfNeeded();
      await clearOfBadge(page, composer);
      const send = page.getByRole("button", { name: "Отправить сообщение", exact: true });
      await send.scrollIntoViewIfNeeded();
      await clearOfBadge(page, send);
      await send.click({ trial: true }); // No student data is changed.
      if (width === 390 || width === 1440) {
        await page.screenshot({ path: info.outputPath(`${role}-badge-chat-${width}.png`) });
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    });
  }
}

test("hosting badge leaves the last login controls reachable on a short mobile screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/");
  await addBadge(page);
  await page.getByText("Впервые здесь? Как начать", { exact: true }).click();
  const login = page.getByRole("button", { name: /^Войти в кабинет/ });
  await login.scrollIntoViewIfNeeded();
  await clearOfBadge(page, login);
  await login.click({ trial: true });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.getByText("Входите по почте и паролю. Расписание, задания и материалы уже будут внутри.", { exact: true })).toBeInViewport();
});
