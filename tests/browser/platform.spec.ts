import { test, expect, type Page } from "@playwright/test";

const widths = [320, 360, 375, 390, 414, 480, 768, 959, 960, 1024, 1280, 1440, 1920];
const teacherTabs = ["Обзор", "Ученики", "Расписание", "Материалы", "Прогресс", "Оплата", "Сообщения"];
const studentTabs = ["Главная", "Расписание", "Домашние задания", "Материалы", "Прогресс", "Оплата", "Чат"];

async function reset(page: Page, empty = false) {
  await page.request.post("http://127.0.0.1:3298/__test/reset", { data: { empty } });
}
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
  if ((page.viewportSize()?.width ?? 1440) < 960) await expect(page.locator(".sidebar")).toBeHidden();
}
async function noOverflow(page: Page) {
  const measurements = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    return { width, document: document.documentElement.scrollWidth, body: document.body.scrollWidth };
  });
  expect(measurements.document, JSON.stringify(measurements)).toBeLessThanOrEqual(measurements.width + 1);
  expect(measurements.body, JSON.stringify(measurements)).toBeLessThanOrEqual(measurements.width + 1);
  await page.evaluate(() => window.scrollTo({ left: 9999 }));
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
}

for (const role of ["teacher", "student"] as const) {
  for (const width of widths) {
    test(`${role}: all sections fit ${width}px with long content`, async ({ page }, info) => {
      await reset(page); await page.setViewportSize({ width, height: width < 700 ? 844 : 1000 });
      const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
      await login(page, role);
      for (const tab of role === "teacher" ? teacherTabs : studentTabs) {
        await navigate(page, tab); await noOverflow(page);
        if ((width === 390 || width === 1440) && ["Обзор", "Главная", "Сообщения", "Чат", "Прогресс", "Оплата", "Материалы"].includes(tab)) {
          await page.screenshot({ path: info.outputPath(`${role}-${tab}-${width}.png`), fullPage: true });
        }
      }
      expect(errors).toEqual([]);
    });
  }
}

for (const width of [320, 390, 768, 1024, 1440]) {
  test(`auth, reset, password and 404 fit ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/"); await noOverflow(page);
    await page.screenshot({ path: info.outputPath(`login-${width}.png`), fullPage: true });
    if (width < 700) expect(await page.locator('input[name="email"]').evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
    await page.getByRole("button", { name: "Не помню пароль" }).click(); await noOverflow(page);
    await page.goto("/auth/confirm?token_hash=preview-only&type=invite"); await noOverflow(page);
    await expect(page.getByRole("button", { name: "Продолжить в кабинет" })).toBeVisible();
    await page.goto("/auth/set-password"); await noOverflow(page);
    await page.goto("/missing-page"); await expect(page.getByText("Страница не найдена", { exact: true })).toBeVisible(); await noOverflow(page);
  });
}

test("mobile drawer locks the background, traps focus, closes with Escape and backdrop", async ({ page }, info) => {
  await reset(page); await page.setViewportSize({ width: 390, height: 844 }); await login(page, "teacher");
  const menu = page.getByRole("button", { name: "Открыть меню", exact: true });
  await menu.click(); await expect(page.locator(".sidebar")).toHaveClass(/sidebar-open/);
  await expect(page.locator(".sidebar")).toHaveCSS("transform", "none");
  await expect(page.locator(".app-content")).toHaveAttribute("inert", "");
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("hidden");
  await expect(page.locator(".sidebar-close")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator(".sidebar .brand")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("button", { name: "Выйти из кабинета" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(".sidebar .brand")).toBeFocused();
  await noOverflow(page);
  await page.screenshot({ path: info.outputPath("mobile-drawer.png") });
  await page.keyboard.press("Escape"); await expect(menu).toBeFocused();
  await expect(page.locator(".app-content")).not.toHaveAttribute("inert", "");
  await menu.click();
  await page.locator(".sidebar-backdrop").click({ position: { x: 380, y: 100 } });
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await menu.click(); await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator(".app-content")).not.toHaveAttribute("inert", "");
  expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
});

test("teacher forms, uploads, review, chat, search, remove and restore", async ({ page }) => {
  await reset(page); await page.setViewportSize({ width: 390, height: 844 }); await login(page, "teacher");
  await navigate(page, "Ученики");
  await expect(page.getByText("I have finished my homework.", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Моя домашняя работа.pdf" })).toBeVisible();
  await page.getByRole("button", { name: "Новое задание" }).click();
  await page.getByLabel("Название задания").fill("Browser-tested assignment");
  await page.getByLabel("Что нужно сделать").fill("Read the document and answer.");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "large-test.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(6 * 1024 * 1024, 65) });
  await noOverflow(page);
  await page.getByRole("button", { name: "Создать задание", exact: true }).click();
  await expect(page.getByText("Задание создано и доступно ученику.")).toBeVisible();
  await expect(page.getByText("Browser-tested assignment", { exact: true })).toBeVisible();
  const state = await (await page.request.get("http://127.0.0.1:3298/__test/state")).json();
  expect(state.mutations.some((item: { table: string; size?: number }) => item.table === "storage" && item.size === 6 * 1024 * 1024)).toBeTruthy();
  expect(state.mutations.filter((item: { table: string }) => item.table !== "storage").every((item: { bodyBytes?: number }) => !item.bodyBytes || item.bodyBytes < 20_000)).toBeTruthy();
  await page.getByRole("button", { name: "Отметить проверенным" }).click(); await expect(page.getByText("Работа отмечена как проверенная.")).toBeVisible();
  await page.getByLabel("Найти ученика").fill("Несуществующий"); await expect(page.getByText("Никого не нашли.", { exact: false })).toBeVisible();
  await page.getByLabel("Найти ученика").fill("");
  const remove = page.getByRole("button", { name: "Удалить ученика Александра Константинопольская из списка" });
  page.once("dialog", dialog => dialog.dismiss()); await remove.click(); await expect(remove).toBeVisible();
  page.once("dialog", dialog => dialog.accept()); await remove.click(); await expect(remove).toHaveCount(0);
  await page.getByRole("button", { name: "Пригласить ученика", exact: true }).first().click();
  await page.getByLabel("Электронная почта ученика").fill("student@example.test");
  await page.getByRole("button", { name: "Добавить существующий" }).click(); await expect(remove).toBeVisible();
  await navigate(page, "Сообщения");
  await page.locator(".student-row").filter({ hasText: "Александра Константинопольская" }).click();
  await page.getByLabel("Новое сообщение").fill("Здравствуйте! Browser smoke test.");
  await page.getByRole("button", { name: "Отправить сообщение" }).click();
  await expect(page.locator(".message").filter({ hasText: "Browser smoke test." })).toBeVisible();
});

test("student submits an answer and can view their saved response", async ({ page }) => {
  await reset(page); await page.setViewportSize({ width: 375, height: 844 }); await login(page, "student");
  await navigate(page, "Домашние задания");
  await page.locator('input[type="file"]').setInputFiles({ name: "Ответ ученика.m4a", mimeType: "audio/x-m4a", buffer: Buffer.alloc(64 * 1024, 65) });
  await page.getByLabel("Ваш ответ").fill("My updated answer from mobile.");
  await page.getByRole("button", { name: "Обновить ответ" }).click();
  await expect(page.getByText("Работа отправлена преподавателю.")).toBeVisible();
  await expect(page.locator(".submission-preview").getByText("My updated answer from mobile.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Ответ ученика.m4a", exact: true })).toBeVisible();
  await noOverflow(page);
});

test("server and network failures show errors and re-enable controls", async ({ page }) => {
  await reset(page); await login(page, "teacher"); await navigate(page, "Сообщения");
  await page.getByLabel("Новое сообщение").fill("Keep this message on failure");
  await page.request.post("http://127.0.0.1:3298/__test/fail", { data: { table: "messages" } });
  await page.getByRole("button", { name: "Отправить сообщение" }).click();
  await expect(page.locator(".notice-error[role=alert]")).toContainText("Не удалось отправить сообщение");
  await expect(page.getByLabel("Новое сообщение")).toHaveValue("Keep this message on failure");
  await expect(page.getByRole("button", { name: "Отправить сообщение" })).toBeEnabled();
  await page.context().setOffline(true); await expect(page.getByText("Нет подключения к интернету.", { exact: false })).toBeVisible();
  await page.context().setOffline(false);
});

test("new chat messages appear for the other account without a reload", async ({ page, browser }) => {
  await reset(page); await page.setViewportSize({ width: 1280, height: 1000 }); await login(page, "teacher");
  await navigate(page, "Сообщения");
  const studentContext = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  try {
    const student = await studentContext.newPage();
    await login(student, "student"); await navigate(student, "Чат");
    const fromStudent = `Live student message ${Date.now()}`;
    await student.getByLabel("Новое сообщение").fill(fromStudent);
    await student.getByRole("button", { name: "Отправить сообщение" }).click();
    await expect(page.locator(".message").filter({ hasText: fromStudent })).toBeVisible({ timeout: 12_000 });
    const fromTeacher = `Live teacher message ${Date.now()}`;
    await page.getByLabel("Новое сообщение").fill(fromTeacher);
    await page.getByRole("button", { name: "Отправить сообщение" }).click();
    await expect(student.locator(".message").filter({ hasText: fromTeacher })).toBeVisible({ timeout: 12_000 });
  } finally { await studentContext.close(); }
});

test("empty roster, invitation and invalid-link feedback", async ({ page }) => {
  await reset(page, true); await login(page, "teacher");
  await expect(page.getByText("Ваш первый ученик")).toBeVisible();
  await page.locator(".add-student").click();
  await page.getByLabel("Электронная почта ученика").fill("new@example.test");
  await page.getByRole("button", { name: "Создать ссылку", exact: true }).click();
  await expect(page.getByLabel("Ссылка для приглашения")).toHaveValue(/^https:\/\/example\.test\/auth\/callback\?token_hash=fixture-hash-[\w-]+&type=invite&student_id=[\w-]+$/);
  await page.goto("/auth/callback?type=invalid&token_hash=invalid");
  await expect(page.locator(".auth-error")).toContainText("Ссылка недействительна");
});

async function createAccessLink(page: Page, email: string) {
  await page.getByRole("button", { name: "Пригласить ученика", exact: true }).first().click();
  await page.getByLabel("Электронная почта ученика").fill(email);
  await page.getByRole("button", { name: "Создать ссылку", exact: true }).click();
  const field = page.getByLabel("Ссылка для приглашения");
  await expect(field).toBeVisible();
  const link = new URL(await field.inputValue());
  return { path: link.pathname + link.search, type: link.searchParams.get("type"), studentId: link.searchParams.get("student_id") };
}

test("invitation previews do not consume the link; confirmation switches accounts and reopening resumes", async ({ page }) => {
  await reset(page); await page.setViewportSize({ width: 390, height: 844 }); await login(page, "teacher");
  const link = await createAccessLink(page, "new@example.test");
  expect(link.type).toBe("invite");
  await page.request.get(link.path);
  await page.request.head(link.path);
  let state = await (await page.request.get("http://127.0.0.1:3298/__test/state")).json();
  expect(state.mutations.filter((item: { table: string }) => item.table === "auth-verification")).toHaveLength(0);
  expect(state.tables.students.some((item: { id: string }) => item.id === link.studentId)).toBeTruthy();
  await page.goto(link.path);
  await expect(page).toHaveURL(/\/auth\/confirm\?/);
  await noOverflow(page);
  await page.getByRole("button", { name: "Продолжить в кабинет" }).click();
  await expect(page).toHaveURL(/\/auth\/set-password$/);
  await page.getByLabel("Новый пароль", { exact: true }).fill("FixturePassword8!");
  await page.getByLabel("Повторите пароль", { exact: true }).fill("FixturePassword8!");
  await page.getByRole("button", { name: "Продолжить", exact: true }).click();
  await expect(page).toHaveURL(/\/student$/);
  await expect(page.locator(".topbar h1")).toHaveText("Главная");
  state = await (await page.request.get("http://127.0.0.1:3298/__test/state")).json();
  expect(state.mutations.find((item: { table: string }) => item.table === "auth-password").userId).toBe(link.studentId);
  await page.goto(link.path);
  await expect(page).toHaveURL(/\/auth\/set-password$/);
  state = await (await page.request.get("http://127.0.0.1:3298/__test/state")).json();
  expect(state.mutations.filter((item: { table: string }) => item.table === "auth-verification")).toHaveLength(1);
  await page.goto("/teacher"); await expect(page).toHaveURL(/\/student$/);
});

test("a confirmed student's existing account receives a fresh recovery link", async ({ page }) => {
  await reset(page); await login(page, "teacher");
  const link = await createAccessLink(page, "student@example.test");
  expect(link.type).toBe("recovery");
  await page.goto(link.path);
  await expect(page.getByRole("heading", { name: "Вернёмся к занятиям", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Продолжить в кабинет" }).click();
  await expect(page).toHaveURL(/\/auth\/set-password$/);
  await page.getByLabel("Новый пароль", { exact: true }).fill("RecoveredPassword8!");
  await page.getByLabel("Повторите пароль", { exact: true }).fill("RecoveredPassword8!");
  await page.getByRole("button", { name: "Продолжить", exact: true }).click();
  await expect(page).toHaveURL(/\/student$/);
  await navigate(page, "Домашние задания");
  await expect(page.locator(".submission-preview")).toContainText("I have finished my homework.");
});

test("confirmation works without JavaScript and still sets the student session", async ({ page, browser }) => {
  await reset(page); await login(page, "teacher");
  const link = await createAccessLink(page, "new-nojs@example.test");
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 320, height: 844 } });
  try {
    const recipient = await context.newPage();
    await recipient.goto(new URL(link.path, page.url()).toString());
    await noOverflow(recipient);
    await recipient.getByRole("button", { name: "Продолжить в кабинет" }).click();
    await expect(recipient).toHaveURL(/\/auth\/set-password$/);
    await expect(recipient.getByRole("heading", { name: "Создайте пароль", exact: true })).toBeVisible();
    const state = await (await page.request.get("http://127.0.0.1:3298/__test/state")).json();
    expect(state.mutations.filter((item: { table: string }) => item.table === "auth-verification")).toHaveLength(1);
  } finally { await context.close(); }
});

test("a used invitation is rejected in a different browser, without admitting the wrong account", async ({ page, browser }) => {
  await reset(page); await login(page, "teacher");
  const link = await createAccessLink(page, "new-once@example.test");
  await page.goto(link.path);
  await page.getByRole("button", { name: "Продолжить в кабинет" }).click();
  await expect(page).toHaveURL(/\/auth\/set-password$/);
  const context = await browser.newContext();
  try {
    const other = await context.newPage();
    await other.goto(new URL(link.path, page.url()).toString());
    await other.getByRole("button", { name: "Продолжить в кабинет" }).click();
    await expect(other.locator(".auth-error")).toContainText("Ссылка недействительна");
    await other.goto(new URL("/student", page.url()).toString());
    await expect(other).toHaveURL(/\/$/);
  } finally { await context.close(); }
});

test("a teacher session is preserved when an invalid invitation is confirmed", async ({ page }) => {
  await reset(page); await login(page, "teacher");
  await page.goto("/auth/callback?token_hash=invalid&type=invite&student_id=22222222-2222-4222-8222-222222222222");
  await page.getByRole("button", { name: "Продолжить в кабинет" }).click();
  await expect(page.locator(".auth-error")).toContainText("Ссылка недействительна");
  await page.goto("/api/auth/redirect");
  await expect(page).toHaveURL(/\/teacher$/);
  await page.goto("/student");
  await expect(page).toHaveURL(/\/teacher$/);
});

test("payments, confirmation and undo update both accounts without charging twice", async ({ page, browser }, info) => {
  await reset(page); await page.setViewportSize({ width: 390, height: 844 }); await login(page, "teacher");
  const studentContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const student = await studentContext.newPage(); await login(student, "student");
    await navigate(page, "Оплата");
    const balance = page.locator(".payment-summary");
    await expect(balance).toContainText("8 из 8");
    await page.getByRole("button", { name: "Добавить оплату", exact: true }).click();
    await page.getByLabel("Оплаченная сумма, ₽", { exact: true }).fill("6000");
    await page.getByLabel("Количество уроков", { exact: true }).fill("4");
    await noOverflow(page);
    await page.getByRole("button", { name: "Сохранить оплату", exact: true }).click();
    await expect(page.getByText("Оплата и уроки добавлены. Остаток обновлён.")).toBeVisible();
    await expect(balance).toContainText("12 из 12");
    await expect(balance).toContainText(/18\s*000/);
    await navigate(page, "Расписание");
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Урок проведён", exact: true }).click();
    await expect(page.getByText("Урок подтверждён. Остаток занятий уменьшен на 1.")).toBeVisible();
    await expect(page.locator(".payment-summary")).toContainText("11 из 12");
    await expect(page.getByRole("button", { name: "Отменить отметку", exact: true })).toBeVisible();
    await navigate(student, "Оплата");
    await expect(student.locator(".payment-summary")).toContainText("11 из 12", { timeout: 20_000 });
    await expect(student.getByRole("button", { name: /Добавить оплату|Исправить/ })).toHaveCount(0);
    await expect(student.locator(".payment-form")).toHaveCount(0);
    await student.screenshot({ path: info.outputPath("student-payment-readonly.png"), fullPage: true });
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Отменить отметку", exact: true }).click();
    await expect(page.locator(".payment-summary")).toContainText("12 из 12");
    await navigate(page, "Оплата");
    await page.getByRole("button", { name: "Исправить", exact: true }).first().click();
    await page.getByLabel("Количество уроков", { exact: true }).fill("5");
    await page.getByRole("button", { name: "Сохранить исправление", exact: true }).click();
    await expect(balance).toContainText("13 из 13");
    await page.screenshot({ path: info.outputPath("teacher-payments.png"), fullPage: true });
    await page.getByRole("combobox", { name: "Выбрать ученика", exact: true }).selectOption({ index: 1 });
    await expect(balance).toContainText("0 из 0");
    await expect(page.locator(".payment-history .learning-row")).toHaveCount(0);
  } finally { await studentContext.close(); }
});

test("teacher manages progress, grades, vocabulary and podcasts; student sees read-only data", async ({ page, browser }, info) => {
  await reset(page); await page.setViewportSize({ width: 390, height: 844 }); await login(page, "teacher");
  await navigate(page, "Прогресс");
  await page.getByRole("button", { name: "Редактировать", exact: true }).click();
  await page.getByRole("combobox", { name: "Уровень английского", exact: true }).selectOption("B2 · Upper-Intermediate");
  await page.getByLabel("Говорение, %", { exact: true }).fill("75");
  await noOverflow(page);
  await page.getByRole("button", { name: "Сохранить прогресс", exact: true }).click();
  await expect(page.getByRole("meter", { name: "Говорение", exact: true })).toHaveAttribute("value", "75");
  await page.getByRole("button", { name: "Добавить оценку", exact: true }).click();
  await page.getByLabel("Название работы", { exact: true }).fill("Speaking practice");
  await page.getByLabel("Балл", { exact: true }).fill("9");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.locator(".learning-row").filter({ hasText: "Speaking practice" })).toContainText("9/10");
  await navigate(page, "Материалы");
  await page.getByRole("button", { name: "Добавить слово", exact: true }).click();
  await page.getByLabel("Слово или фраза", { exact: true }).fill("journey");
  await page.getByLabel("Перевод", { exact: true }).fill("путешествие");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByText("journey", { exact: true })).toBeVisible();
  await page.getByPlaceholder("Найти слово или перевод…").fill("путешествие");
  await expect(page.getByText("look forward to", { exact: true })).toHaveCount(0);
  await expect(page.getByText("journey", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Редактировать journey", exact: true }).click();
  await page.getByLabel("Перевод", { exact: true }).fill("поездка");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.getByPlaceholder("Найти слово или перевод…").fill("");
  await expect(page.getByText("поездка", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Добавить ссылку", exact: true }).click();
  await page.getByLabel("Название материала", { exact: true }).fill("London podcast");
  await page.getByLabel("Ссылка на материал", { exact: true }).fill("https://example.test/london");
  await page.getByRole("combobox", { name: "Тип материала", exact: true }).selectOption("audio");
  await noOverflow(page); await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect(page.getByRole("link", { name: "London podcast" })).toHaveAttribute("href", "https://example.test/london");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const student = await context.newPage(); await login(student, "student");
    await expect(student.getByRole("link", { name: /Telegram/ })).toHaveAttribute("href", "https://t.me/tutor_test");
    await navigate(student, "Прогресс");
    await expect(student.getByRole("meter", { name: "Говорение", exact: true })).toHaveAttribute("value", "75");
    await expect(student.getByRole("button", { name: /Редактировать|Добавить оценку|Изменить|Удалить/ })).toHaveCount(0);
    await student.screenshot({ path: info.outputPath("student-progress.png"), fullPage: true });
    await navigate(student, "Материалы");
    await expect(student.getByText("journey", { exact: true })).toBeVisible();
    await expect(student.getByRole("link", { name: "London podcast" })).toBeVisible();
    await expect(student.getByRole("button", { name: /Добавить слово|Добавить ссылку|Изменить|Удалить/ })).toHaveCount(0);
  } finally { await context.close(); }
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Удалить journey", exact: true }).click();
  await expect(page.getByText("journey", { exact: true })).toHaveCount(0);
});

test("payment failures preserve the entered values for retry", async ({ page }) => {
  await reset(page); await login(page, "teacher"); await navigate(page, "Оплата");
  await page.getByRole("button", { name: "Добавить оплату", exact: true }).click();
  await page.getByLabel("Оплаченная сумма, ₽", { exact: true }).fill("4500");
  await page.getByLabel("Количество уроков", { exact: true }).fill("3");
  await page.request.post("http://127.0.0.1:3298/__test/fail", { data: { table: "lesson_packages" } });
  await page.getByRole("button", { name: "Сохранить оплату", exact: true }).click();
  await expect(page.locator(".notice-error")).toContainText("Не удалось сохранить оплату");
  await expect(page.getByLabel("Оплаченная сумма, ₽", { exact: true })).toHaveValue("4500");
  await page.getByRole("button", { name: "Сохранить оплату", exact: true }).click();
  await expect(page.locator(".payment-summary")).toContainText("11 из 11");
});

for (const role of ["teacher", "student"] as const) {
  test(`${role}: decorative city photograph loads and has visible attribution`, async ({ page }) => {
    await reset(page); await login(page, role);
    const image = page.locator(".city-photo img");
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator(".city-photo").getByRole("link", { name: "CC BY-SA 3.0", exact: true })).toBeVisible();
  });
}

test("password fields wait for hydration and retain both values", async ({ page }) => {
  let release!: () => void;
  const scriptsReady = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/_next\/static\/.*\.js(?:\?|$)/, async route => { await scriptsReady; await route.continue(); });
  try {
    await page.goto("/auth/set-password", { waitUntil: "commit" });
    await expect(page.getByLabel("Новый пароль", { exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Продолжить", exact: true })).toBeDisabled();
    release();
    await page.getByLabel("Новый пароль", { exact: true }).fill("HydrationSafePassword8!");
    await page.getByLabel("Повторите пароль", { exact: true }).fill("HydrationSafePassword8!");
    await expect(page.getByLabel("Новый пароль", { exact: true })).toHaveValue("HydrationSafePassword8!");
    await expect(page.getByLabel("Повторите пароль", { exact: true })).toHaveValue("HydrationSafePassword8!");
  } finally { release(); }
});

test.describe("touch devices", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  for (const role of ["teacher", "student"] as const) {
    test(`${role}: touch navigation and form controls`, async ({ page }, info) => {
      await reset(page); await login(page, role);
      await page.getByRole("button", { name: "Открыть меню", exact: true }).tap();
      await page.locator(".app-nav button").filter({ hasText: role === "teacher" ? "Сообщения" : "Чат" }).tap();
      await expect(page.locator(".sidebar")).toBeHidden();
      await expect(page.getByLabel("Новое сообщение")).toBeVisible();
      if (role === "teacher") {
        const picker = page.getByRole("combobox", { name: "Выбрать ученика", exact: true });
        await picker.selectOption({ index: 1 });
        await expect(page.getByLabel("Новое сообщение")).toHaveCount(0);
        await picker.selectOption({ index: 0 });
      }
      await page.getByLabel("Новое сообщение").tap();
      await page.getByLabel("Новое сообщение").fill("Сообщение с телефона");
      await noOverflow(page);
      await page.getByRole("button", { name: "Отправить сообщение" }).tap();
      await expect(page.locator(".message").filter({ hasText: "Сообщение с телефона" })).toBeVisible();
      await page.screenshot({ path: info.outputPath(`${role}-touch.png`), fullPage: true });
    });
  }
});
