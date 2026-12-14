import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(file, imports = {}) {
  const source = fs.readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const compiled = { exports: {} };
  vm.runInNewContext(outputText, { module: compiled, exports: compiled.exports, File, Blob, FormData, Set, Map, Intl,
    require(name) { if (name in imports) return imports[name]; throw new Error(`Unexpected import ${name}`); },
  });
  return compiled.exports;
}
const presentation = load("lib/presentation.ts");
const studentId = "22222222-2222-4222-8222-222222222222";
function harness({ failAt = -1, failPrepareAt = -1 } = {}) {
  const prepared = [], uploaded = [], saved = [];
  const { withUploadedAttachment } = load("lib/upload-attachment.ts", {
    "./presentation": presentation,
    "@/app/file-actions": { prepareFileUpload: async input => {
      const index = prepared.length; prepared.push(input);
      return index === failPrepareAt ? { error: "Unsupported file" } : { upload: { ...input, path: `${studentId}/${index}`, token: "fixture", url: "http://fixture.test", publishableKey: "fixture" } };
    } },
    "@supabase/supabase-js": { createClient: () => ({ storage: { from: () => ({ uploadToSignedUrl: async (path, token, body) => {
      const index = uploaded.length; uploaded.push({ path, token, size: body.size });
      return { error: index === failAt ? { message: "Offline" } : null };
    } }) } }) },
  });
  const send = form => withUploadedAttachment(form, studentId, "homework-submissions", async metadata => {
    saved.push(metadata); return { error: null };
  });
  return { send, prepared, uploaded, saved };
}
function selection(count = 3) {
  const form = new FormData(); form.set("body", "Answer");
  for (let i = 0; i < count; i++) form.append("attachment", new File(["answer"], `answer-${i}.pdf`, { type: "application/pdf" }));
  return form;
}
test("batch uploader sends every file directly and passes only metadata to the final action", async () => {
  const h = harness(); const form = selection(25);
  assert.equal((await h.send(form)).error, null);
  assert.equal(h.uploaded.length, 25); assert.equal(h.saved.length, 1);
  assert.equal(form.getAll("attachment").length, 0); assert.equal(form.getAll("uploadedAttachment").length, 25);
  assert.equal(JSON.parse(form.getAll("uploadedAttachment")[24]).name, "answer-24.pdf");
});
test("a failing middle upload never submits a partial batch", async () => {
  const h = harness({ failAt: 1 });
  assert.ok((await h.send(selection())).error); assert.equal(h.uploaded.length, 2); assert.equal(h.saved.length, 0);
});
test("preparation failure never submits a partial batch", async () => {
  const h = harness({ failPrepareAt: 1 });
  assert.ok((await h.send(selection())).error); assert.equal(h.uploaded.length, 1); assert.equal(h.saved.length, 0);
});
test("empty file anywhere in a selection is caught before any upload", async () => {
  const h = harness(); const form = selection(); form.append("attachment", new File([], "empty.pdf"));
  assert.ok((await h.send(form)).error); assert.equal(h.prepared.length, 0); assert.equal(h.saved.length, 0);
});
test("text-only answers still submit with no upload", async () => {
  const h = harness(); const form = selection(0);
  assert.equal((await h.send(form)).error, null); assert.equal(h.uploaded.length, 0); assert.equal(h.saved.length, 1);
});
