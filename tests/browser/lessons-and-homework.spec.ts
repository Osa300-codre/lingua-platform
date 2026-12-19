import { test, expect, type Page } from "@playwright/test";

const mock = "http://127.0.0.1:3298/__test";
const pastTitle = "Прошедший урок для подтверждения";
async function login(page: Page, role: "teacher" | "student") {
  await page.goto("/");
  const response = await page.request.post("/api/auth/sign-in", { data: { email: `${role}@example.test`, password: "fixture-only" } });
  expect(response.ok()).toBeTruthy();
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

for (const width of [320, 1440]) {
  test(`lesson outcomes and deletion preserve billing for both roles at ${width}px`, async ({ page, browser }, info) => {
    await page.request.post(`${mock}/reset`);
    await page.setViewportSize({ width, height: 1000 });
    await login(page, "teacher"); await navigate(page, "Расписание");
    const past = page.locator(".lesson-row").filter({ hasText: pastTitle });
    const mark = past.getByRole("button", { name: "Не проведено", exact: true });
    await expect(mark).toBeVisible();
    const future = page.locator(".lesson-row").filter({ hasText: "Разговорная практика" });
    await expect(future.getByRole("button", { name: "Не проведено", exact: true })).toHaveCount(0);
    page.once("dialog", dialog => dialog.dismiss()); await mark.click();
    await expect(past).toContainText("Ожидает подтверждения");
    await page.request.post(`${mock}/fail`, { data: { table: "mark_lesson_not_conducted" } });
    page.once("dialog", dialog => dialog.accept()); await mark.click();
    await expect(page.locator(".notice-error")).toContainText("Не удалось отметить занятие");
    await expect(past).toContainText("Ожидает подтверждения");
    page.once("dialog", dialog => dialog.accept()); await mark.click();
    await expect(past.locator(".status-badge")).toHaveText("Не проведено");
    await expect(page.locator(".payment-summary")).toContainText("8 из 8");
    await noOverflow(page);
    await page.screenshot({ path: info.outputPath(`not-conducted-${width}.png`), fullPage: true });

    const context = await browser.newContext({ viewport: { width, height: 1000 } });
    try {
      const student = await context.newPage(); await login(student, "student"); await navigate(student, "Расписание");
      const studentPast = student.locator(".lesson-row").filter({ hasText: pastTitle });
      await expect(studentPast.locator(".status-badge")).toHaveText("Не проведено");
      await expect(studentPast.getByRole("button")).toHaveCount(0);
      page.once("dialog", dialog => dialog.accept()); await past.getByRole("button", { name: "Урок проведён", exact: true }).click();
      await expect(past).toContainText("✓ Проведён");
      await expect(page.locator(".payment-summary")).toContainText("7 из 8");
      page.once("dialog", dialog => dialog.accept()); await mark.click();
      await expect(past.locator(".status-badge")).toHaveText("Не проведено");
      await expect(page.locator(".payment-summary")).toContainText("8 из 8");
      page.once("dialog", dialog => dialog.accept()); await past.getByRole("button", { name: "Урок проведён", exact: true }).click();
      await expect(page.locator(".payment-summary")).toContainText("7 из 8");
      const remove = past.getByRole("button", { name: `Удалить занятие ${pastTitle}`, exact: true });
      page.once("dialog", dialog => dialog.dismiss()); await remove.click();
      await expect(past).toHaveCount(1);
      await page.request.post(`${mock}/fail`, { data: { table: "delete_teacher_lesson" } });
      page.once("dialog", dialog => dialog.accept()); await remove.click();
      await expect(page.locator(".notice-error")).toContainText("Не удалось удалить занятие");
      await expect(past).toHaveCount(1);
      page.once("dialog", dialog => { expect(dialog.message()).toContain("Остаток оплаченных уроков не изменится"); return dialog.accept(); });
      await remove.click(); await expect(past).toHaveCount(0);
      await expect(page.locator(".payment-summary")).toContainText("7 из 8");
      await student.reload(); await navigate(student, "Расписание");
      await expect(studentPast).toHaveCount(0);
      await navigate(student, "Оплата"); await expect(student.locator(".payment-summary")).toContainText("7 из 8");
      await page.reload(); await navigate(page, "Расписание"); await expect(past).toHaveCount(0);
      page.once("dialog", dialog => dialog.accept());
      await future.getByRole("button", { name: /^Удалить занятие/ }).click();
      await expect(page.getByText("Расписание свободно", { exact: true })).toBeVisible();
      await expect(page.locator(".payment-summary")).toContainText("7 из 8");
      await noOverflow(page);
      await page.screenshot({ path: info.outputPath(`history-cleared-${width}.png`), fullPage: true });
    } finally { await context.close(); }
  });

  test(`teacher homework menu creates, filters and reviews the selected student's work at ${width}px`, async ({ page }, info) => {
    await page.request.post(`${mock}/reset`);
    await page.setViewportSize({ width, height: 1000 }); await login(page, "teacher");
    await navigate(page, "Домашние задания");
    await expect(page.locator(".task-card")).toHaveCount(1);
    const card = page.locator(".task-card").first();
    await expect(card.locator(".submission-preview")).toContainText("I have finished my homework");
    await card.getByRole("button", { name: "Отметить проверенным", exact: true }).click();
    await expect(card.locator(".status-badge")).toHaveText("Проверено");
    const students = page.locator(".student-row");
    await students.nth(1).click();
    await expect(page.locator(".task-card")).toHaveCount(0);
    await page.getByRole("button", { name: "Новое задание", exact: true }).click();
    await page.getByLabel("Название задания", { exact: true }).fill("Practice for second student");
    await page.getByLabel("Что нужно сделать", { exact: true }).fill("Read and translate");
    await page.getByRole("button", { name: "Создать задание", exact: true }).click();
    await expect(page.locator(".task-card")).toContainText("Practice for second student");
    await page.getByRole("searchbox", { name: "Поиск по заданиям" }).fill("missing");
    await expect(page.getByText("Задания не найдены", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Показать все задания", exact: true }).click();
    await expect(page.locator(".task-card")).toHaveCount(1);
    await students.nth(0).click();
    await expect(page.locator(".task-card")).toHaveCount(1);
    await expect(page.locator(".task-card")).not.toContainText("Practice for second student");
    await noOverflow(page);
    await page.screenshot({ path: info.outputPath(`homework-menu-${width}.png`), fullPage: true });
    await page.reload();
    await page.getByRole("button", { name: /^Домашняя практика/ }).click();
    await expect(page.locator(".topbar h1")).toHaveText("Домашние задания");
    await expect(page.getByLabel("Название задания", { exact: true })).toBeVisible();
  });
}
