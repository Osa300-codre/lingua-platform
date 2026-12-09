// Explicitly opt-in only. This creates and removes ONE temporary test student
// on the existing production site; it never changes real students' records.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium, webkit, expect } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";

const origin = "https://linguaplatform.netlify.app";
if (process.env.LIVE_SMOKE_CONFIRM !== new URL(origin).hostname) throw new Error("Production smoke test requires explicit confirmation.");
const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const teacherId = process.env.LIVE_SMOKE_TEACHER_ID;
if (!teacherId || !process.env.LIVE_SMOKE_TEACHER_EMAIL) throw new Error("Specify the existing teacher ID and email for the authorized production check.");
const tag = `lingua-smoke-${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
const email = `${tag}@example.test`;
const password = `Live-${crypto.randomUUID()}-aA7!`;
const output = new URL(`../../test-results/live-${tag}/`, import.meta.url);
const checks = [];
let stage = "initialization", studentId, teacherAuth, chrome, safari;
const passed = label => { checks.push(label); console.log(`PASS ${label}`); };
function checked(result, label) { if (result.error) throw new Error(`${label}: ${result.error.message}`); return result.data; }
function pdf(size = 2048) {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  const content = "BT /F1 16 Tf 30 100 Td (Lingua deployment smoke test) Tj ET";
  objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  let text = `%PDF-1.4\n%${"x".repeat(Math.max(0, size - 1000))}\n`;
  const offsets = [0];
  objects.forEach((object, i) => { offsets.push(Buffer.byteLength(text)); text += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(text);
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` + offsets.slice(1).map(offset => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(text);
}
async function noOverflow(page) {
  const m = await page.evaluate(() => ({ width: document.documentElement.clientWidth, root: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  assert.ok(m.root <= m.width + 1 && m.body <= m.width + 1, `Horizontal overflow: ${JSON.stringify(m)}`);
  await page.evaluate(() => window.scrollTo({ left: 9999 }));
  assert.equal(await page.evaluate(() => window.scrollX), 0);
}
async function navigate(page, tab) {
  if (page.viewportSize().width < 960) await page.getByRole("button", { name: "Открыть меню", exact: true }).click();
  await page.locator(".app-nav button").filter({ has: page.getByText(tab, { exact: true }) }).click();
  await expect(page.locator(".topbar h1")).toHaveText(tab, { timeout: 30_000 });
  if (page.viewportSize().width < 960) await expect(page.locator(".sidebar")).toBeHidden();
  await noOverflow(page);
}
async function selectTestStudent(page) {
  await page.locator(".student-row").filter({ hasText: tag }).click();
}
async function cleanupFixture() {
  if (!studentId) {
    const found = checked(await admin.from("profiles").select("id").eq("full_name", tag).maybeSingle(), "Find test profile for cleanup");
    studentId = found?.id;
  }
  if (!studentId) return;
  assert.notEqual(studentId, teacherId);
  const user = checked(await admin.auth.admin.getUserById(studentId), "Verify temporary account").user;
  assert.equal(user?.email, email, "Cleanup must target only this test run's account");
  const assets = checked(await admin.from("file_assets").select("bucket,object_path").eq("student_id", studentId), "List test files");
  for (const bucket of ["study-materials", "homework-submissions"]) {
    const listed = checked(await admin.storage.from(bucket).list(studentId, { limit: 100 }), "List test Storage prefix");
    const paths = [...new Set([...(assets ?? []).filter(asset => asset.bucket === bucket).map(asset => asset.object_path), ...(listed ?? []).map(file => `${studentId}/${file.name}`)])];
    assert.ok(paths.every(path => path.startsWith(`${studentId}/`)));
    if (paths.length) checked(await admin.storage.from(bucket).remove(paths), "Remove temporary Storage files");
  }
  const conversations = checked(await admin.from("conversations").select("id").eq("student_id", studentId), "List test conversations");
  if (conversations.length) checked(await admin.from("messages").delete().in("conversation_id", conversations.map(item => item.id)), "Remove test messages");
  const lessons = checked(await admin.from("lessons").select("id").eq("student_id", studentId), "List test lessons");
  if (lessons.length) checked(await admin.from("lesson_cancellations").delete().in("lesson_id", lessons.map(item => item.id)), "Remove test cancellations");
  for (const table of ["file_assets", "homework_submissions", "homework_assignments", "lessons", "conversations"]) checked(await admin.from(table).delete().eq("student_id", studentId), `Remove temporary ${table}`);
  checked(await admin.auth.admin.deleteUser(studentId), "Remove temporary account");
  const remaining = await admin.auth.admin.getUserById(studentId);
  assert.ok(remaining.error || !remaining.data.user);
  passed("temporary account, records and uploaded files removed");
}

await fs.mkdir(output, { recursive: true });
try {
  stage = "verify existing teacher";
  const teacher = checked(await admin.auth.admin.getUserById(teacherId), "Read teacher identity").user;
  assert.equal(teacher.email, process.env.LIVE_SMOKE_TEACHER_EMAIL);
  const profile = checked(await admin.from("profiles").select("role").eq("id", teacherId).single(), "Read teacher role");
  assert.equal(profile.role, "teacher");
  chrome = await chromium.launch({ headless: true });
  safari = await webkit.launch({ headless: true });
  for (const [engine, browser] of [["chromium", chrome], ["webkit", safari]]) {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(30_000); page.setDefaultNavigationTimeout(60_000);
    for (const width of [320, 390, 768, 1440]) {
      stage = `${engine} public login ${width}px`;
      await page.setViewportSize({ width, height: 900 });
      const response = await page.goto(origin);
      assert.equal(response.status(), 200);
      await expect(page.getByRole("heading", { name: "Войти в кабинет", exact: true })).toBeVisible();
      await noOverflow(page);
      await page.screenshot({ path: fileURLToPath(new URL(`${engine}-login-${width}.png`, output)), fullPage: true });
      passed(stage);
    }
    stage = `${engine} unauthenticated route protection`;
    await page.goto(`${origin}/teacher`); await expect(page).toHaveURL(`${origin}/`);
    await page.goto(`${origin}/student`); await expect(page).toHaveURL(`${origin}/`);
    await page.goto(`${origin}/auth/callback?type=invalid&token_hash=invalid`);
    await expect(page.locator(".auth-error")).toContainText("Ссылка недействительна");
    passed(stage);
    await context.close();
  }

  stage = "teacher authentication without email or password changes";
  // generateLink does not send email. Only a new test session is created;
  // existing teacher sessions and password remain untouched.
  const generated = checked(await admin.auth.admin.generateLink({ type: "magiclink", email: teacher.email }), "Create teacher test session");
  const cookies = new Map();
  teacherAuth = createServerClient(url, key, { cookies: { getAll: () => [...cookies.values()], setAll(items) { items.forEach(item => cookies.set(item.name, item)); } } });
  checked(await teacherAuth.auth.verifyOtp({ token_hash: generated.properties.hashed_token, type: "magiclink" }), "Verify teacher test session");
  const teacherContext = await chrome.newContext({ viewport: { width: 1440, height: 1000 } });
  await teacherContext.addCookies([...cookies.values()].map(cookie => ({ name: cookie.name, value: cookie.value, url: origin, secure: true, sameSite: "Lax" })));
  const teacherPage = await teacherContext.newPage();
  teacherPage.setDefaultTimeout(45_000); teacherPage.setDefaultNavigationTimeout(60_000);
  await teacherPage.goto(`${origin}/teacher`);
  await expect(teacherPage.locator(".topbar h1")).toHaveText("Обзор");
  passed(stage);

  stage = "production invitation creates a public HTTPS link";
  await teacherPage.getByRole("button", { name: "Пригласить ученика", exact: true }).first().click();
  await teacherPage.getByLabel("Электронная почта ученика").fill(email);
  await teacherPage.getByRole("button", { name: "Создать ссылку", exact: true }).click();
  await expect(teacherPage.getByLabel("Ссылка для приглашения")).toBeVisible();
  const invite = await teacherPage.getByLabel("Ссылка для приглашения").inputValue();
  assert.equal(new URL(invite).origin, origin);
  assert.equal(new URL(invite).pathname, "/auth/callback");
  assert.equal(new URL(invite).searchParams.get("type"), "invite");
  const testProfile = checked(await admin.from("profiles").select("id").eq("full_name", tag).single(), "Find created temporary student");
  studentId = testProfile.id;
  passed(stage);
  await teacherPage.getByRole("button", { name: "Закрыть приглашение" }).click();

  stage = "student accepts invitation and sets their own password";
  const studentContext = await safari.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const studentPage = await studentContext.newPage();
  studentPage.setDefaultTimeout(45_000); studentPage.setDefaultNavigationTimeout(60_000);
  await studentPage.goto(invite);
  await expect(studentPage).toHaveURL(`${origin}/auth/set-password`);
  await studentPage.getByLabel("Новый пароль", { exact: true }).fill(password);
  await studentPage.getByLabel("Повторите пароль", { exact: true }).fill(password);
  await studentPage.getByRole("button", { name: "Продолжить", exact: true }).click();
  await expect(studentPage).toHaveURL(`${origin}/student`);
  await noOverflow(studentPage);
  passed(stage);

  stage = "teacher assigns homework with a 6 MiB direct upload";
  await navigate(teacherPage, "Ученики"); await selectTestStudent(teacherPage);
  await teacherPage.getByRole("button", { name: "Новое задание", exact: true }).click();
  await teacherPage.getByLabel("Название задания").fill("Проверка публикации — задание");
  await teacherPage.getByLabel("Что нужно сделать").fill("Временное тестовое задание. Будет удалено после проверки публикации.");
  await teacherPage.locator('.inline-form input[type="file"]').setInputFiles({ name: "Материал проверки.pdf", mimeType: "application/pdf", buffer: pdf(6 * 1024 * 1024) });
  await teacherPage.getByRole("button", { name: "Создать задание", exact: true }).click();
  await expect(teacherPage.getByText("Задание создано и доступно ученику.", { exact: true })).toBeVisible();
  passed(stage);

  stage = "teacher uploads a private study material";
  await navigate(teacherPage, "Материалы");
  await teacherPage.getByRole("button", { name: "Загрузить", exact: true }).click();
  await teacherPage.locator('input[type="file"]').setInputFiles({ name: "Дополнительный материал.pdf", mimeType: "application/pdf", buffer: pdf() });
  await teacherPage.getByRole("button", { name: "Загрузить материал", exact: true }).click();
  await expect(teacherPage.getByText("Материал загружен и доступен ученику.", { exact: true })).toBeVisible();
  passed(stage);

  stage = "teacher schedules a lesson";
  await navigate(teacherPage, "Расписание");
  await teacherPage.getByRole("button", { name: "Занятие", exact: true }).click();
  await teacherPage.getByLabel("Тема занятия").fill("Проверка публикации — занятие");
  const starts = new Date(Date.now() + 72 * 3600_000), ends = new Date(starts.getTime() + 3600_000);
  const localDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  await teacherPage.getByLabel("Начало", { exact: true }).fill(localDate(starts));
  await teacherPage.getByLabel("Окончание", { exact: true }).fill(localDate(ends));
  await teacherPage.getByRole("button", { name: "Назначить занятие", exact: true }).click();
  await expect(teacherPage.getByText("Занятие добавлено в расписание.", { exact: true })).toBeVisible();
  passed(stage);

  stage = "teacher sends a message to the temporary student";
  await navigate(teacherPage, "Сообщения");
  await teacherPage.getByLabel("Новое сообщение").fill("Тестовое сообщение публикации");
  await teacherPage.getByRole("button", { name: "Отправить сообщение" }).click();
  await expect(teacherPage.locator(".message").filter({ hasText: "Тестовое сообщение публикации" })).toBeVisible();
  passed(stage);

  stage = "student reads private files and submits a homework attachment";
  await studentPage.reload(); await navigate(studentPage, "Домашние задания");
  await expect(studentPage.getByText("Проверка публикации — задание", { exact: true })).toBeVisible();
  const attachment = studentPage.getByRole("link", { name: "Материал проверки.pdf", exact: true });
  await expect(attachment).toBeVisible();
  const download = await studentPage.request.get(await attachment.getAttribute("href"));
  assert.equal(download.status(), 200);
  assert.ok(download.headers()["content-type"].includes("application/pdf"));
  await studentPage.getByLabel("Ваш ответ").fill("Production smoke test: my homework answer.");
  await studentPage.locator('input[type="file"]').setInputFiles({ name: "Ответ проверки.pdf", mimeType: "application/pdf", buffer: pdf() });
  await studentPage.getByRole("button", { name: "Отправить преподавателю", exact: true }).click();
  await expect(studentPage.getByText("Работа отправлена преподавателю.", { exact: true })).toBeVisible();
  await expect(studentPage.locator(".submission-preview")).toContainText("Production smoke test: my homework answer.");
  await expect(studentPage.getByRole("link", { name: "Ответ проверки.pdf", exact: true })).toBeVisible();
  await noOverflow(studentPage); passed(stage);

  stage = "student reads the library and replies in chat";
  await navigate(studentPage, "Материалы");
  await expect(studentPage.getByRole("link", { name: "Дополнительный материал.pdf", exact: true })).toBeVisible();
  await navigate(studentPage, "Чат");
  await expect(studentPage.locator(".message").filter({ hasText: "Тестовое сообщение публикации" })).toBeVisible();
  await studentPage.getByLabel("Новое сообщение").fill("Ответ ученика: публикация проверена.");
  await studentPage.getByRole("button", { name: "Отправить сообщение" }).click();
  await expect(studentPage.locator(".message").filter({ hasText: "Ответ ученика: публикация проверена." })).toBeVisible();
  passed(stage);

  stage = "teacher reads and reviews the submitted homework";
  await teacherPage.reload(); await navigate(teacherPage, "Ученики"); await selectTestStudent(teacherPage);
  await expect(teacherPage.getByText("Production smoke test: my homework answer.", { exact: true })).toBeVisible();
  await expect(teacherPage.getByRole("link", { name: "Ответ проверки.pdf", exact: true })).toBeVisible();
  await teacherPage.getByRole("button", { name: "Отметить проверенным", exact: true }).click();
  await expect(teacherPage.getByText("Работа отмечена как проверенная.", { exact: true })).toBeVisible();
  passed(stage);

  stage = "student sees review and cancels the test lesson";
  await studentPage.reload(); await navigate(studentPage, "Домашние задания");
  await expect(studentPage.getByText("Работа проверена", { exact: true })).toBeVisible();
  await navigate(studentPage, "Расписание");
  studentPage.once("dialog", dialog => dialog.accept());
  await studentPage.locator(".lesson-row").filter({ hasText: "Проверка публикации — занятие" }).getByRole("button", { name: "Отменить", exact: true }).click();
  await expect(studentPage.getByText("Занятие отменено.", { exact: true })).toBeVisible();
  passed(stage);

  stage = "live teacher and student layouts at mobile and desktop widths";
  for (const width of [320, 390, 768, 1440]) {
    await teacherPage.setViewportSize({ width, height: 900 });
    for (const tab of ["Обзор", "Ученики", "Расписание", "Материалы", "Сообщения"]) await navigate(teacherPage, tab);
    await studentPage.setViewportSize({ width, height: 900 });
    for (const tab of ["Главная", "Расписание", "Домашние задания", "Материалы", "Чат"]) await navigate(studentPage, tab);
  }
  passed(stage);

  stage = "archive and restore only the temporary student without losing their work";
  await teacherPage.setViewportSize({ width: 1440, height: 1000 });
  await navigate(teacherPage, "Ученики"); await selectTestStudent(teacherPage);
  teacherPage.once("dialog", dialog => dialog.accept());
  await teacherPage.getByRole("button", { name: `Удалить ученика ${tag} из списка`, exact: true }).click();
  await expect(teacherPage.locator(".student-row").filter({ hasText: tag })).toHaveCount(0);
  const archived = checked(await admin.from("students").select("status").eq("id", studentId).single(), "Verify archived test student");
  assert.equal(archived.status, "archived");
  const saved = checked(await admin.from("homework_submissions").select("state").eq("student_id", studentId).single(), "Verify preserved homework");
  assert.equal(saved.state, "reviewed");
  await teacherPage.getByRole("button", { name: "Пригласить ученика", exact: true }).first().click();
  await teacherPage.getByLabel("Электронная почта ученика").fill(email);
  await teacherPage.getByRole("button", { name: "Добавить существующий", exact: true }).click();
  await expect(teacherPage.locator(".student-row").filter({ hasText: tag })).toBeVisible();
  passed(stage);

  stage = "student sign-out and ordinary password sign-in";
  await studentPage.setViewportSize({ width: 390, height: 844 });
  await studentPage.getByRole("button", { name: "Открыть меню", exact: true }).click();
  await studentPage.getByRole("button", { name: "Выйти из кабинета", exact: true }).click();
  await expect(studentPage).toHaveURL(`${origin}/`);
  await studentPage.locator('input[name="email"]').fill(email);
  await studentPage.locator('input[name="password"]').fill(password);
  await studentPage.getByRole("button", { name: "Войти в кабинет", exact: true }).click();
  await expect(studentPage).toHaveURL(`${origin}/student`);
  await studentPage.goto(`${origin}/teacher`); await expect(studentPage).toHaveURL(`${origin}/student`);
  passed(stage);

  stage = "existing teacher identity remains unchanged";
  const finalTeacher = checked(await admin.auth.admin.getUserById(teacherId), "Recheck teacher identity").user;
  assert.equal(finalTeacher.email, teacher.email);
  assert.equal(checked(await admin.from("profiles").select("role").eq("id", teacherId).single(), "Recheck role").role, "teacher");
  passed(stage);
} catch (error) {
  process.exitCode = 1;
  console.error(`FAIL ${stage}`);
  const safe = String(error?.message ?? error).replaceAll(password, "[REDACTED]").replace(/token_hash=[^&\s"']+/g, "token_hash=[REDACTED]").slice(0, 1800);
  console.error(safe);
} finally {
  await chrome?.close().catch(() => {}); await safari?.close().catch(() => {});
  if (teacherAuth) await teacherAuth.auth.signOut({ scope: "local" }).catch(() => {});
  try { await cleanupFixture(); } catch (error) { process.exitCode = 1; console.error("FAIL cleanup temporary fixture:", String(error.message).slice(0, 400)); }
  await fs.writeFile(new URL("report.json", output), JSON.stringify({ site: origin, checkedAt: new Date().toISOString(), passed: checks, failureStage: process.exitCode ? stage : null }, null, 2));
  console.log(`Live verification completed: ${checks.length} checks passed; report in test-results/live-${tag}/report.json`);
}
