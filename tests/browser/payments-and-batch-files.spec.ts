import { test, expect, type Page } from "@playwright/test";

const stateUrl = "http://127.0.0.1:3298/__test";
async function login(page: Page, role: "teacher" | "student") {
  await page.goto("/");
  expect((await page.request.post("/api/auth/sign-in", { data: { email: `${role}@example.test`, password: "fixture-only" } })).ok()).toBeTruthy();
  await page.goto(`/${role}`); await expect(page.locator(".topbar h1")).toBeVisible();
}
async function navigate(page: Page, tab: string) {
  if ((page.viewportSize()?.width ?? 1440) < 960) await page.getByRole("button", { name: "Открыть меню", exact: true }).click();
  await page.locator(".app-nav button").filter({ has: page.getByText(tab, { exact: true }) }).click();
  await expect(page.locator(".topbar h1")).toHaveText(tab);
}
const upload = (name: string, mimeType = "application/pdf") => ({ name, mimeType, buffer: Buffer.alloc(1024, 65) });
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

for (const width of [320, 1440]) {
  test(`payment removal: confirmation, failure, remaining balance and preserved lesson at ${width}px`, async ({ page, browser }, info) => {
    await page.request.post(`${stateUrl}/reset`); await page.setViewportSize({ width, height: 1000 }); await login(page, "teacher");
    await navigate(page, "Расписание");
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Урок проведён", exact: true }).click();
    await expect(page.getByText("Урок подтверждён. Остаток занятий уменьшен на 1.")).toBeVisible();
    await navigate(page, "Оплата");
    const history = page.locator(".payment-history");
    page.once("dialog", dialog => dialog.dismiss());
    await history.getByRole("button", { name: /^Удалить оплату/ }).click();
    await expect(history.locator("article")).toHaveCount(1);
    await page.request.post(`${stateUrl}/fail`, { data: { table: "delete_lesson_package" } });
    page.once("dialog", dialog => dialog.accept());
    await history.getByRole("button", { name: /^Удалить оплату/ }).click();
    await expect(page.locator(".notice-error")).toContainText("Не удалось удалить оплату");
    await expect(history.locator("article")).toHaveCount(1);
    page.once("dialog", dialog => { expect(dialog.message()).toContain("7 уроков"); expect(dialog.message()).toContain("Проведённые занятия сохранятся"); return dialog.accept(); });
    await history.getByRole("button", { name: /^Удалить оплату/ }).click();
    await expect(history.locator("article")).toHaveCount(0);
    await expect(page.getByText("Оплата удалена. Проведённые занятия сохранены.")).toBeVisible();
    await expect(page.locator(".payment-summary").last()).toContainText("0 из 0");
    await noOverflow(page); await page.screenshot({ path: info.outputPath(`payment-removed-${width}.png`), fullPage: true });
    await navigate(page, "Расписание"); await expect(page.getByText("✓ Проведён", { exact: true })).toBeVisible();
    const context = await browser.newContext({ viewport: { width, height: 1000 } });
    try {
      const student = await context.newPage(); await login(student, "student"); await navigate(student, "Оплата");
      await expect(student.locator(".payment-history article")).toHaveCount(0);
      await expect(student.getByRole("button", { name: /^Удалить оплату/ })).toHaveCount(0);
    } finally { await context.close(); }
  });

  test(`multiple files: teacher tasks, library, student replies and adding more at ${width}px`, async ({ page, browser }, info) => {
    await page.request.post(`${stateUrl}/reset`); await page.setViewportSize({ width, height: 1000 }); await login(page, "teacher");
    await navigate(page, "Ученики"); await page.getByRole("button", { name: "Новое задание", exact: true }).click();
    const createForm = page.locator("form").filter({ has: page.locator('input[name="title"]') });
    await createForm.getByLabel("Название задания").fill("Batch homework");
    const input = createForm.locator('input[type="file"]');
    await input.setInputFiles([upload("page-1.jpg", "image/jpeg"), upload("worksheet.pdf")]);
    await input.setInputFiles(upload("extra.pdf"));
    await expect(createForm.locator(".upload-selection li")).toHaveCount(3);
    await createForm.getByRole("button", { name: "Убрать файл extra.pdf", exact: true }).click();
    await expect(createForm.locator(".upload-selection li")).toHaveCount(2);
    await noOverflow(page); await page.screenshot({ path: info.outputPath(`batch-selection-${width}.png`), fullPage: true });
    await createForm.getByRole("button", { name: "Создать задание", exact: true }).click();
    await expect(page.getByText("Задание создано и доступно ученику.")).toBeVisible();
    const card = page.locator(".task-card").filter({ hasText: "Batch homework" });
    await expect(card.getByRole("link")).toHaveCount(2);
    await card.getByRole("button", { name: "Редактировать задание Batch homework", exact: true }).click();
    const edit = page.getByRole("form", { name: "Редактирование задания" });
    await edit.locator('input[type="file"]').setInputFiles([upload("more-1.pdf"), upload("more-2.pdf")]);
    await edit.getByRole("button", { name: "Сохранить задание", exact: true }).click();
    await expect(card.getByRole("link")).toHaveCount(4);
    await navigate(page, "Материалы"); await page.getByRole("button", { name: "Загрузить", exact: true }).click();
    await page.locator('input[type="file"]').setInputFiles([upload("library-1.pdf"), upload("library-2.pdf")]);
    await page.getByRole("button", { name: "Загрузить материал", exact: true }).click();
    await expect(page.getByRole("link", { name: "library-1.pdf", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "library-2.pdf", exact: true })).toBeVisible();
    const context = await browser.newContext({ viewport: { width, height: 1000 } });
    try {
      const student = await context.newPage(); await login(student, "student"); await navigate(student, "Домашние задания");
      const task = student.locator(".task-card").filter({ hasText: "Batch homework" });
      if (await task.locator(".task-select").getAttribute("aria-expanded") !== "true") await task.locator(".task-select").click();
      await expect(task.getByRole("link")).toHaveCount(4);
      await task.locator('input[type="file"]').setInputFiles([upload("answer-1.jpg", "image/jpeg"), upload("answer-2.pdf")]);
      await task.getByRole("button", { name: "Отправить преподавателю", exact: true }).click();
      await expect(student.getByText("Работа отправлена преподавателю.")).toBeVisible();
      await expect(task.locator(".submission-preview").getByRole("link")).toHaveCount(2);
      await task.locator('input[type="file"]').setInputFiles([upload("answer-3.pdf"), upload("answer-4.pdf")]);
      await task.getByRole("button", { name: "Обновить ответ", exact: true }).click();
      await expect(task.locator(".submission-preview").getByRole("link")).toHaveCount(4);
      await noOverflow(student); await student.screenshot({ path: info.outputPath(`batch-answer-${width}.png`), fullPage: true });
    } finally { await context.close(); }
    await page.reload(); await navigate(page, "Ученики");
    await expect(page.locator(".task-card").filter({ hasText: "Batch homework" }).locator(".submission-preview").getByRole("link")).toHaveCount(4);
    const state = await (await page.request.get(`${stateUrl}/state`)).json();
    expect(state.tables.file_assets.some((file: { original_name: string }) => file.original_name === "extra.pdf")).toBeFalsy();
    expect(state.mutations.filter((item: { table: string }) => item.table === "file_assets").every((item: { bodyBytes: number }) => item.bodyBytes < 10_000)).toBeTruthy();
  });
}
