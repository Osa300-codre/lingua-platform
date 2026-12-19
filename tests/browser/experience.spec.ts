import { test, expect, type Page } from "@playwright/test";

const mock = "http://127.0.0.1:3298";
const studentId = "22222222-2222-4222-8222-222222222222";
async function start(page: Page, role: "teacher" | "student", width: number) {
  await page.request.post(`${mock}/__test/reset`);
  await page.setViewportSize({ width, height: 960 });
  await page.goto("/");
  await page.request.post("/api/auth/sign-in", { data: { email: `${role}@example.test`, password: "fixture-only" } });
  await page.goto(`/${role}`);
  await expect(page.locator(".topbar h1")).toBeVisible();
}
async function navigate(page: Page, tab: string) {
  if ((page.viewportSize()?.width ?? 1440) < 960) await page.getByRole("button", { name: "Открыть меню", exact: true }).click();
  await page.locator(".app-nav button").filter({ has: page.getByText(tab, { exact: true }) }).click();
  await expect(page.locator(".topbar h1")).toHaveText(tab);
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

for (const role of ["teacher", "student"] as const) {
  for (const width of [320, 390, 1440]) {
    test(`${role}: friendly home, working quick actions and guide at ${width}px`, async ({ page }, info) => {
      await start(page, role, width);
      await expect(page.locator(".workspace-hero")).toBeVisible();
      await expect(page.locator(".hero-city img")).toBeVisible();
      await expect(page.locator(".task-card")).toHaveCount(0);
      await noOverflow(page);
      await page.screenshot({ path: info.outputPath(`${role}-new-home-${width}.png`), fullPage: true });
      if (role === "teacher") {
        await page.getByRole("button", { name: /^Домашняя практика/ }).click();
        await expect(page.locator(".topbar h1")).toHaveText("Домашние задания");
        await expect(page.getByLabel("Название задания")).toBeVisible();
        await page.getByLabel("Название задания").fill("Quick-action task");
        await page.getByRole("button", { name: "Создать задание", exact: true }).click();
        await expect(page.getByText("Задание создано и доступно ученику.")).toBeVisible();
      } else {
        await page.getByRole("button", { name: /^Спросить преподавателя/ }).click();
        await expect(page.locator(".topbar h1")).toHaveText("Чат");
        await expect(page.getByLabel("Новое сообщение")).toBeVisible();
      }
      if (width < 960) {
        const dock = page.getByRole("navigation", { name: "Быстрые разделы" });
        await expect(dock).toBeVisible();
        await dock.getByRole("button", { name: `Перейти: ${role === "teacher" ? "Расписание" : "Домашние задания"}`, exact: true }).click();
        await expect(page.locator(".topbar h1")).toHaveText(role === "teacher" ? "Расписание" : "Домашние задания");
        await dock.getByRole("button", { name: "Все разделы", exact: true }).click();
        await page.getByRole("button", { name: "Помощь", exact: true }).click();
      } else await page.getByRole("button", { name: "Открыть подсказки" }).click();
      const guide = page.getByRole("dialog", { name: "Здесь всё просто", exact: true });
      await expect(guide).toBeVisible();
      await expect(guide.locator("li")).toHaveCount(4);
      await expect(page.getByRole("button", { name: "Закрыть подсказки" })).toBeFocused();
      await noOverflow(page);
      await page.screenshot({ path: info.outputPath(`${role}-guide-${width}.png`) });
      await page.keyboard.press("Escape"); await expect(guide).toHaveCount(0);
      expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
      // Reopen and use a real destination instead of just closing the guide.
      if (width === 320) {
        await page.getByRole("button", { name: "Все разделы", exact: true }).click();
        await page.getByRole("button", { name: "Помощь", exact: true }).click();
      } else await page.getByRole("button", { name: "Открыть подсказки" }).click();
      await guide.getByRole("button", { name: role === "teacher" ? "Открыть домашние задания" : "К материалам", exact: true }).click();
      await expect(guide).toHaveCount(0); await expect(page.locator(".topbar h1")).toHaveText(role === "teacher" ? "Домашние задания" : "Материалы");
    });
  }
  test(`${role}: task status and text filters, file search and empty results`, async ({ page }) => {
    await start(page, role, 390);
    await page.request.post(`${mock}/rest/v1/homework_assignments`, { data: { id: "99999999-9999-4999-8999-999999999999", student_id: studentId, teacher_id: "11111111-1111-4111-8111-111111111111", title: "Travel vocabulary practice", instructions: "Learn five useful phrases", due_at: null } });
    await page.reload();
    await navigate(page, role === "teacher" ? "Ученики" : "Домашние задания");
    await page.getByRole("button", { name: "Нужно выполнить", exact: true }).click();
    await expect(page.locator(".task-card")).toHaveCount(1);
    await expect(page.locator(".task-card")).toContainText("Travel vocabulary practice");
    await page.getByRole("button", { name: "На проверке", exact: true }).click();
    await expect(page.locator(".task-card")).toHaveCount(1); await expect(page.locator(".task-card")).toContainText("Present Perfect");
    await page.getByRole("button", { name: "Все задания", exact: true }).click();
    await page.getByRole("searchbox", { name: "Поиск по заданиям" }).fill("five useful");
    await expect(page.locator(".task-card")).toHaveCount(1);
    await page.getByRole("searchbox", { name: "Поиск по заданиям" }).fill("no-match");
    await expect(page.getByText("Задания не найдены", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Показать все задания", exact: true }).click();
    await expect(page.locator(".task-card")).toHaveCount(2);
    await navigate(page, "Материалы");
    await page.getByRole("searchbox", { name: "Поиск по материалам" }).fill("no-match");
    await expect(page.getByText("Материал не найден", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Сбросить поиск", exact: true }).click();
    await expect(page.locator(".file-browser .file-item")).toHaveCount(1);
    await page.getByRole("combobox", { name: "Формат материалов", exact: true }).selectOption("video");
    await expect(page.getByText("Материал не найден", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Сбросить поиск", exact: true }).click();
    await noOverflow(page);
  });
}

test("attention shortcuts select the right student and never count submitted work as unfinished", async ({ page }) => {
  await start(page, "teacher", 1440);
  await page.locator(".attention-row").filter({ hasText: "Ответ ждёт вашей проверки" }).click();
  await expect(page.locator(".topbar h1")).toHaveText("Домашние задания");
  await expect(page.getByRole("button", { name: "На проверке", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".task-card")).toHaveCount(1);
  await page.request.post("/api/auth/sign-in", { data: { email: "student@example.test", password: "fixture-only" } });
  await page.goto("/student");
  await expect(page.getByRole("button", { name: /^Моя практика/ })).toContainText("Ваши ответы уже на проверке");
  await expect(page.getByText("Ответ отправлен. Вы молодец!", { exact: true })).toBeVisible();
});

test("student: compact library opens at the top and the mobile dock leaves content accessible", async ({ page }) => {
  await start(page, "student", 390);
  const library = page.getByRole("button", { name: "Вся библиотека", exact: true });
  await library.scrollIntoViewIfNeeded();
  await library.click();
  await expect(page.locator(".topbar h1")).toHaveText("Материалы");
  await expect(page.locator(".topbar h1")).toBeInViewport();
  await expect(page.getByRole("searchbox", { name: "Поиск по материалам" })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const footer = await page.locator(".workspace-footer").boundingBox();
  const dock = await page.locator(".mobile-dock").boundingBox();
  expect(footer).not.toBeNull();
  expect(dock).not.toBeNull();
  expect(footer!.y + footer!.height).toBeLessThanOrEqual(dock!.y + 1);
  await noOverflow(page);
});

test("first visit help is available without a login", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 }); await page.goto("/");
  await page.getByText("Впервые здесь? Как начать", { exact: true }).click();
  await expect(page.getByText("Получите личную ссылку-приглашение от преподавателя.", { exact: true })).toBeVisible();
  await noOverflow(page);
});
