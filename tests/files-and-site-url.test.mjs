import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as zod from "zod";

function loadUtility(file, env = {}) {
  const source = fs.readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const compiled = { exports: {} };
  vm.runInNewContext(outputText, { module: compiled, exports: compiled.exports, URL, FormData, Set, process: { env }, require(name) { if (name === "zod") return zod; throw new Error(`Unexpected import: ${name}`); } });
  return compiled.exports;
}

for (const [label, env, expected] of [
  ["uses the explicit production URL", { SITE_URL: "https://school.example.test/path", URL: "https://preview.example.test" }, "https://school.example.test"],
  ["ignores localhost in production", { SITE_URL: "http://localhost:3000", URL: "https://school.example.test" }, "https://school.example.test"],
  ["ignores numeric loopback in production", { SITE_URL: "https://127.0.0.1:3000", NEXT_PUBLIC_SITE_URL: "https://school.example.test" }, "https://school.example.test"],
  ["ignores IPv6 loopback in production", { SITE_URL: "https://[::1]:3000", URL: "https://school.example.test" }, "https://school.example.test"],
  ["uses the Vercel production domain", { VERCEL_PROJECT_PRODUCTION_URL: "school.vercel.app" }, "https://school.vercel.app"],
  ["uses the Vercel deployment URL as fallback", { VERCEL_URL: "lingua-abc123.vercel.app" }, "https://lingua-abc123.vercel.app"],
  ["prefers the Vercel production domain over the deployment URL", { VERCEL_PROJECT_PRODUCTION_URL: "school.vercel.app", VERCEL_URL: "school-git-main.vercel.app" }, "https://school.vercel.app"],
  ["rejects insecure public URLs", { SITE_URL: "http://school.example.test" }, null],
  ["rejects URLs containing credentials", { SITE_URL: "https://user:password@school.example.test" }, null],
  ["requires production configuration", {}, null],
]) {
  test(`public site URL: ${label}`, () => {
    const { getPublicSiteUrl } = loadUtility("lib/site-url.ts", { NODE_ENV: "production", ...env });
    if (expected) assert.equal(getPublicSiteUrl(), expected);
    else assert.throws(getPublicSiteUrl, /Configure SITE_URL/);
  });
}

const { attachmentMimeType } = loadUtility("lib/presentation.ts");
for (const [name, type, expected] of [
  ["Мой ответ.M4A", "audio/x-m4a", "audio/mp4"],
  ["answer.mp3", "audio/mp3", "audio/mpeg"],
  ["worksheet.DOCX", "", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ["worksheet.pdf", "application/octet-stream", "application/pdf"],
  ["fake.pdf", "text/html", "text/html"],
  ["unsupported.bin", "application/octet-stream", "application/octet-stream"],
]) {
  test(`mobile file MIME: ${name} (${type || "unspecified"})`, () => {
    assert.equal(attachmentMimeType({ name, type }), expected);
  });
}

const { resolveUploadedFile } = loadUtility("lib/supabase/uploads.ts");
const studentId = "22222222-2222-4222-8222-222222222222";
const descriptor = { studentId, bucket: "homework-submissions", path: `${studentId}/unique-answer.pdf`, type: "application/pdf", size: 1024, name: "Ответ.pdf" };

function storageHarness({ size = 1024, contentType = "application/pdf", storageError = null, existing = false } = {}) {
  let requests = 0;
  return {
    requests: () => requests,
    supabase: {
      storage: { from() { requests++; return { async info() { return { data: { size, contentType }, error: storageError }; } }; } },
      from() { return { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: existing ? { id: "already-attached" } : null, error: null }; } }; },
    },
  };
}
function formFor(value) { const form = new FormData(); form.set("uploadedAttachment", JSON.stringify(value)); return form; }

test("attachment metadata accepts a complete private file and preserves its displayed name", async () => {
  const { supabase } = storageHarness();
  const result = await resolveUploadedFile(formFor(descriptor), supabase, descriptor.bucket, studentId);
  assert.equal(result.error, null);
  assert.equal(result.file.name, "Ответ.pdf");
});

for (const [label, overrides] of [
  ["another student's path", { path: "33333333-3333-4333-8333-333333333333/answer.pdf" }],
  ["a different bucket", { bucket: "study-materials" }],
  ["path traversal", { path: `${studentId}/../answer.pdf` }],
  ["a forbidden MIME type", { type: "text/html" }],
  ["an oversized file", { size: 52_428_801 }],
]) {
  test(`attachment metadata rejects ${label} before contacting Storage`, async () => {
    const harness = storageHarness();
    const result = await resolveUploadedFile(formFor({ ...descriptor, ...overrides }), harness.supabase, descriptor.bucket, studentId);
    assert.ok(result.error);
    assert.equal(harness.requests(), 0);
  });
}

for (const [label, options] of [
  ["an incomplete upload", { size: 100 }],
  ["a mismatched stored MIME type", { contentType: "text/html" }],
  ["a Storage failure", { storageError: { message: "unavailable" } }],
  ["an already attached object", { existing: true }],
]) {
  test(`attachment metadata rejects ${label}`, async () => {
    const { supabase } = storageHarness(options);
    assert.ok((await resolveUploadedFile(formFor(descriptor), supabase, descriptor.bucket, studentId)).error);
  });
}

test("attachment metadata handles malformed JSON without throwing", async () => {
  const form = new FormData(); form.set("uploadedAttachment", "not-json");
  const harness = storageHarness();
  assert.ok((await resolveUploadedFile(form, harness.supabase, descriptor.bucket, studentId)).error);
  assert.equal(harness.requests(), 0);
});

const { resolveUploadedFiles } = loadUtility("lib/supabase/uploads.ts");
test("batch metadata accepts every file without imposing a count limit", async () => {
  const form = new FormData();
  for (let i = 0; i < 35; i++) form.append("uploadedAttachment", JSON.stringify({ ...descriptor, path: `${studentId}/${i}.pdf` }));
  const h = storageHarness();
  const result = await resolveUploadedFiles(form, h.supabase, descriptor.bucket, studentId);
  assert.equal(result.error, null); assert.equal(result.files.length, 35); assert.equal(h.requests(), 35);
  assert.ok((await resolveUploadedFile(form, h.supabase, descriptor.bucket, studentId)).error, "single-file replacement rejects batches");
});
test("one invalid batch descriptor fails the entire selection", async () => {
  const form = formFor(descriptor); form.append("uploadedAttachment", JSON.stringify({ ...descriptor, studentId: "invalid" }));
  const h = storageHarness(); const result = await resolveUploadedFiles(form, h.supabase, descriptor.bucket, studentId);
  assert.ok(result.error); assert.equal(result.files.length, 0);
});
test("batch metadata rejects duplicate Storage paths", async () => {
  const form = formFor(descriptor); form.append("uploadedAttachment", JSON.stringify(descriptor));
  const h = storageHarness(); const result = await resolveUploadedFiles(form, h.supabase, descriptor.bucket, studentId);
  assert.ok(result.error); assert.equal(result.files.length, 0);
});
test("file loading paginates past the REST row cap and retains old attachments", async () => {
  const { loadAssets } = loadUtility("lib/supabase/files.ts");
  const source = Array.from({ length: 1234 }, (_, id) => ({ id: String(id) }));
  const offsets = [];
  const supabase = { from() { return { select() { return this; }, in() { return this; }, order() { return this; }, async range(start, end) { offsets.push(start); return { data: source.slice(start, end + 1), error: null }; } }; } };
  const result = await loadAssets(supabase, [studentId]);
  assert.equal(result.error, null); assert.equal(result.data.length, 1234);
  assert.equal(result.data.at(-1).id, "1233"); assert.deepEqual(offsets, [0, 500, 1000, 1234]);
});
