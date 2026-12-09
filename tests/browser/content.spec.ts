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
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}
const upload = (name: string) => ({ name, mimeType: "application/pdf", buffer: Buffer.alloc(1024, 65) });

for (const width of [320, 1440]) {
  test(`teacher edits and deletes assignments and their attached files at ${width}px`, async ({ page, browser }, info) => {
    await page.request.post(`${stateUrl}/reset`); await page.setViewportSize({ width, height: 1000 }); await login(page, "teacher");
    await navigate(page, "Ученики");
    const card = page.locator(".task-card").first();
    await card.getByRole("button", { name: /^Редактировать задание/ }).click();
    const form = page.getByRole("form", { name: "Редактирование задания" });
    await form.getByLabel("Название задания").fill("Updated homework");
    await form.getByLabel("Что нужно сделать").fill("Updated instructions: read and answer.");
    await form.locator('input[name="dueAt"]').fill("2026-12-18T18:30");
    await form.locator('input[type="file"]').setInputFiles(upload("Task attachment.pdf"));
    await noOverflow(page); await page.screenshot({ path: info.outputPath(`task-edit-${width}.png`), fullPage: true });
    await form.getByRole("button", { name: "Сохранить задание", exact: true }).click();
    await expect(page.getByText("Задание изменено. Ответ ученика сохранён.")).toBeVisible();
    await expect(card.getByText("Updated homework", { exact: true })).toBeVisible();
    await expect(card.getByText("Updated instructions: read and answer.")).toBeVisible();
    await expect(card.getByText("I have finished my homework.", { exact: false })).toBeVisible();
    await expect(card.getByRole("link", { name: "Task attachment.pdf", exact: true })).toBeVisible();
    await card.getByRole("button", { name: "Редактировать материал Task attachment.pdf", exact: true }).click();
    const fileForm = page.getByRole("form", { name: "Редактирование материала" });
    await fileForm.getByLabel("Название материала").fill("Updated attachment.pdf");
    await fileForm.locator('input[type="file"]').setInputFiles(upload("replacement.pdf"));
    await fileForm.getByRole("button", { name: "Сохранить материал" }).click();
    await expect(card.getByRole("link", { name: "Updated attachment.pdf", exact: true })).toBeVisible();
    await noOverflow(page);
    // Student sees current content, but has no teacher edit/delete controls.
    const context = await browser.newContext(); const student = await context.newPage();
    try {
      await login(student, "student"); await navigate(student, "Домашние задания");
      await expect(student.getByText("Updated homework", { exact: true })).toBeVisible();
      await expect(student.getByRole("link", { name: "Updated attachment.pdf", exact: true })).toBeVisible();
      await expect(student.getByRole("button", { name: /^Удалить материал|^Редактировать задание/ })).toHaveCount(0);
    } finally { await context.close(); }
    page.once("dialog", dialog => dialog.dismiss()); await card.getByRole("button", { name: "Удалить материал Updated attachment.pdf", exact: true }).click();
    await expect(card.getByRole("link", { name: "Updated attachment.pdf", exact: true })).toBeVisible();
    page.once("dialog", dialog => dialog.accept()); await card.getByRole("button", { name: "Удалить материал Updated attachment.pdf", exact: true }).click();
    await expect(card.getByRole("link", { name: "Updated attachment.pdf", exact: true })).toHaveCount(0);
    await expect(card.getByRole("link", { name: "Моя домашняя работа.pdf", exact: true })).toBeVisible();
    page.once("dialog", dialog => { expect(dialog.message()).toContain("Ответ ученика"); return dialog.accept(); });
    await card.getByRole("button", { name: "Удалить задание Updated homework", exact: true }).click();
    await expect(page.getByText("Задание удалено.", { exact: true })).toBeVisible(); await expect(page.locator(".task-card")).toHaveCount(0);
    const state = await (await page.request.get(`${stateUrl}/state`)).json();
    expect(state.tables.homework_submissions).toHaveLength(0); expect(state.tables.file_cleanup_jobs).toHaveLength(0);
    expect(state.mutations.filter((item: { table: string }) => item.table === "storage-delete").length).toBeGreaterThanOrEqual(3);
  });

  test(`teacher renames, replaces and deletes library materials at ${width}px`, async ({ page }, info) => {
    await page.request.post(`${stateUrl}/reset`); await page.setViewportSize({ width, height: 1000 }); await login(page, "teacher"); await navigate(page, "Материалы");
    await page.getByRole("button", { name: /^Редактировать материал/ }).click();
    let form = page.getByRole("form", { name: "Редактирование материала" });
    await form.getByLabel("Название материала").fill("Renamed material.pdf");
    await form.getByRole("button", { name: "Сохранить материал" }).click();
    await expect(page.getByRole("link", { name: "Renamed material.pdf", exact: true })).toBeVisible();
    let state = await (await page.request.get(`${stateUrl}/state`)).json();
    expect(state.mutations.some((item: { table: string }) => item.table === "storage-delete")).toBeFalsy();
    await page.getByRole("button", { name: "Редактировать материал Renamed material.pdf", exact: true }).click();
    form = page.getByRole("form", { name: "Редактирование материала" });
    await form.locator('input[type="file"]').setInputFiles(upload("New material.pdf"));
    await noOverflow(page); await page.screenshot({ path: info.outputPath(`material-edit-${width}.png`), fullPage: true });
    // Mutation failure must leave the editor and original object untouched.
    await page.request.post(`${stateUrl}/fail`, { data: { table: "edit_teacher_file" } });
    await form.getByRole("button", { name: "Сохранить материал" }).click();
    await expect(page.locator(".notice-error")).toContainText("Прежний файл сохранён");
    await expect(form).toBeVisible();
    await form.getByRole("button", { name: "Сохранить материал" }).click();
    await expect(form).toHaveCount(0);
    state = await (await page.request.get(`${stateUrl}/state`)).json();
    expect(state.tables.file_assets.find((item: { assignment_id: string | null }) => !item.assignment_id).object_path).not.toMatch(/\/material.pdf$/);
    expect(state.tables.file_cleanup_jobs).toHaveLength(0);
    await page.request.post(`${stateUrl}/fail`, { data: { table: "storage-delete" } });
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Удалить материал Renamed material.pdf", exact: true }).click();
    await expect(page.getByRole("link", { name: "Renamed material.pdf", exact: true })).toHaveCount(0);
    await expect(page.locator(".notice-info")).toContainText("Повторим очистку");
    state = await (await page.request.get(`${stateUrl}/state`)).json(); expect(state.tables.file_cleanup_jobs).toHaveLength(1);
    await navigate(page, "Ученики");
    await page.getByRole("button", { name: /^Редактировать задание/ }).click();
    await page.getByRole("button", { name: "Сохранить задание", exact: true }).click();
    await expect(page.getByText("Задание изменено. Ответ ученика сохранён.")).toBeVisible();
    state = await (await page.request.get(`${stateUrl}/state`)).json(); expect(state.tables.file_cleanup_jobs).toHaveLength(0);
    await noOverflow(page);
  });
}
