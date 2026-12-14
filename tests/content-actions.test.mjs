import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const requireDependency = createRequire(import.meta.url);
const teacher = "11111111-1111-4111-8111-111111111111", student = "22222222-2222-4222-8222-222222222222", id = "77777777-7777-4777-8777-777777777777";
const form = fields => { const result = new FormData(); for (const [key, value] of Object.entries({ id, studentId: student, ...fields })) result.set(key, value); return result; };
function harness({ role = "teacher", user = teacher, owner = teacher, active = true, target = true, bucket = "study-materials", submission = null, rpcError = null, uploadError = null, cleanupError = false, referenced = false } = {}) {
  const calls = [], refreshed = [], removed = [], completed = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: user && { id: user } } }) },
    from(table) { return { select() { return this; }, eq() { return this; }, async maybeSingle() { return { data: table === "profiles" ? role && { role } : table === "students" ? active && { teacher_id: owner } : target && { id, bucket, submission_id: submission } }; } }; },
    rpc: async (name, values) => { calls.push({ name, values }); return { error: rpcError }; },
  };
  const admin = {
    from(table) { let deleted = false; return { select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return this; }, delete() { deleted = true; return this; },
      async maybeSingle() { return { data: referenced ? { id } : null, error: null }; },
      then(resolve, reject) { if (deleted) completed.push(table); return Promise.resolve({ data: deleted ? null : [{ id, bucket: "study-materials", object_path: `${student}/old.pdf` }], error: null }).then(resolve, reject); },
    }; },
    storage: { from: bucket => ({ remove: async paths => { removed.push({ bucket, paths }); return { error: cleanupError ? { message: "Unavailable" } : null }; } }) },
  };
  const imports = {
    zod: requireDependency("zod"), "next/cache": { revalidatePath: value => refreshed.push(value) },
    "@supabase/supabase-js": { createClient: () => admin }, "@/lib/supabase/server": { createClient: async () => client },
    "@/lib/supabase/uploads": { resolveUploadedFile: async () => ({ file: null, error: uploadError }), resolveUploadedFiles: async () => ({ files: [], error: uploadError }) },
  };
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, "src/app/teacher/content-actions.ts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const compiled = { exports: {} };
  vm.runInNewContext(outputText, { module: compiled, exports: compiled.exports, FormData, Object, process: { env: { SUPABASE_SERVICE_ROLE_KEY: "fixture-only", SUPABASE_URL: "https://fixture.test" } }, require(name) { if (!(name in imports)) throw new Error(name); return imports[name]; } });
  return { actions: compiled.exports, calls, refreshed, removed, completed };
}
const operations = [
  ["updateAssignment", { title: "New task", instructions: "Do this", dueAt: "2026-12-12T12:00:00Z" }, "edit_teacher_assignment"],
  ["deleteAssignment", {}, "delete_teacher_assignment"],
  ["updateStudyFile", { name: "New file.pdf" }, "edit_teacher_file"],
  ["deleteStudyFile", {}, "delete_teacher_file"],
];
for (const [action, fields, rpc] of operations) {
  test(`${action} uses an authorized RPC, cleans removed objects, refreshes both dashboards`, async () => {
    const h = harness(); assert.equal((await h.actions[action](form(fields))).error, null);
    assert.equal(h.calls[0].name, rpc); assert.equal(h.calls[0].values.target_id, id);
    assert.deepEqual(h.refreshed, ["/teacher", "/student"]);
    assert.equal(h.removed.length, 1); assert.equal(h.completed.length, 1);
  });
  for (const options of [{ role: "student" }, { user: null }, { owner: student }, { active: false }, { target: false }]) test(`${action} rejects unauthorized context ${JSON.stringify(options)}`, async () => {
    const h = harness(options); await assert.rejects(h.actions[action](form(fields)), /Unauthorized|Forbidden/); assert.equal(h.calls.length, 0); assert.equal(h.removed.length, 0);
  });
  test(`${action} keeps data and skips cleanup when mutation fails`, async () => {
    const h = harness({ rpcError: { message: "Unavailable" } }); assert.ok((await h.actions[action](form(fields))).error); assert.equal(h.removed.length, 0); assert.equal(h.refreshed.length, 0);
  });
}
test("Storage failure is a nonfatal warning and leaves cleanup job for retry", async () => {
  const h = harness({ cleanupError: true }); const result = await h.actions.deleteStudyFile(form({}));
  assert.equal(result.error, null); assert.match(result.warning, /Повторим очистку/); assert.equal(h.completed.length, 0); assert.equal(h.refreshed.length, 2);
});
test("cleanup never removes a still-referenced object", async () => {
  const h = harness({ referenced: true }); await h.actions.deleteStudyFile(form({})); assert.equal(h.removed.length, 0); assert.equal(h.completed.length, 1);
});
test("student answer files cannot be renamed or removed by teacher actions", async () => {
  for (const options of [{ bucket: "homework-submissions" }, { submission: id }]) for (const action of ["updateStudyFile", "deleteStudyFile"]) {
    const h = harness(options); await assert.rejects(h.actions[action](form({ name: "File.pdf" })), /Forbidden/); assert.equal(h.calls.length, 0);
  }
});
test("invalid form data or upload descriptor never triggers a mutation", async () => {
  for (const [action, fields] of [["updateAssignment", { title: " " }], ["updateAssignment", { title: "Title", dueAt: "invalid" }], ["updateStudyFile", { name: " " }], ["deleteStudyFile", { id: "invalid" }]]) {
    const h = harness(); assert.ok((await h.actions[action](form(fields))).error); assert.equal(h.calls.length, 0);
  }
  const h = harness({ uploadError: "Invalid upload" }); assert.equal((await h.actions.updateStudyFile(form({ name: "File.pdf" }))).error, "Invalid upload"); assert.equal(h.calls.length, 0);
});
