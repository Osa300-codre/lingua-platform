import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const requireDependency = createRequire(import.meta.url);
const projectRoot = fileURLToPath(new URL("../", import.meta.url));

const teacherId = "11111111-1111-4111-8111-111111111111";
const studentId = "22222222-2222-4222-8222-222222222222";
const otherStudentId = "33333333-3333-4333-8333-333333333333";

function loadModule(file, imports, env = {}) {
  const source = fs.readFileSync(path.join(projectRoot, file), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const compiledModule = { exports: {} };
  vm.runInNewContext(outputText, {
    module: compiledModule, exports: compiledModule.exports, process: { env }, URL, FormData, File, crypto,
    require(name) {
      if (Object.hasOwn(imports, name)) return imports[name];
      if (name.startsWith("@/lib/")) return loadModule(`src/${name.slice(2)}.ts`, imports, env);
      if (["zod", "react/jsx-runtime"].includes(name)) return requireDependency(name);
      throw new Error(`Unexpected import: ${name}`);
    },
  }, { filename: file });
  return compiledModule.exports;
}

function actionHarness({ role = "teacher", authenticated = true, key = "test-only", matched = true, dbError = null } = {}) {
  const calls = [];
  const query = {
    update(value) { calls.push(["update", value]); return this; },
    eq(column, value) { calls.push(["eq", column, value]); return this; },
    select(columns) { calls.push(["select", columns]); return this; },
    async maybeSingle() { return { data: matched ? { id: studentId } : null, error: dbError }; },
  };
  const actions = loadModule("src/app/teacher/actions.ts", {
    "@supabase/supabase-js": { createClient: (...args) => {
      calls.push(["admin", ...args]);
      return { from(table) { calls.push(["from", table]); return query; } };
    } },
    "next/cache": { revalidatePath: (value) => calls.push(["revalidate", value]) },
    "@/lib/supabase/server": { createClient: async () => ({
      auth: { getUser: async () => ({ data: { user: authenticated ? { id: teacherId } : null } }) },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: role ? { role } : null }) }) }) }),
    }) },
  }, { SUPABASE_URL: "http://supabase.test", SUPABASE_SERVICE_ROLE_KEY: key });
  const form = new FormData();
  form.set("studentId", studentId);
  return { actions, form, calls };
}

function normalize(value) { return JSON.parse(JSON.stringify(value)); }

test("archives only the signed-in teacher's active student, without deleting records", async () => {
  const { actions, form, calls } = actionHarness();
  assert.equal((await actions.removeStudentFromRoster(form)).error, null);
  assert.deepEqual(normalize(calls.filter(([name]) => name === "update")), [["update", { status: "archived" }]]);
  assert.deepEqual(normalize(calls.filter(([name]) => name === "eq")), [
    ["eq", "id", studentId], ["eq", "teacher_id", teacherId], ["eq", "status", "active"],
  ]);
  assert.ok(calls.some(([name, value]) => name === "revalidate" && value === "/teacher"));
  // The mock deliberately exposes no delete/auth-admin methods: those would fail this test.
});

test("rejects invalid IDs before accessing privileged data", async () => {
  const { actions, form, calls } = actionHarness();
  form.set("studentId", "not-a-uuid");
  assert.ok((await actions.removeStudentFromRoster(form)).error);
  assert.equal(calls.length, 0);
});

for (const [label, options] of [
  ["unauthenticated requests", { authenticated: false }],
  ["students", { role: "student" }],
  ["accounts without profiles", { role: null }],
]) {
  test(`rejects ${label} before creating an admin client`, async () => {
    const { actions, form, calls } = actionHarness(options);
    await assert.rejects(actions.removeStudentFromRoster(form), /Unauthorized|Forbidden/);
    assert.equal(calls.length, 0);
  });
}

test("reports missing server configuration without updating data", async () => {
  const { actions, form, calls } = actionHarness({ key: "" });
  assert.ok((await actions.removeStudentFromRoster(form)).error);
  assert.equal(calls.length, 0);
});

for (const [label, options] of [
  ["a student belonging to another teacher or already archived", { matched: false }],
  ["a database failure", { dbError: { message: "unavailable" } }],
]) {
  test(`does not report success for ${label}`, async () => {
    const { actions, form, calls } = actionHarness(options);
    assert.ok((await actions.removeStudentFromRoster(form)).error);
    assert.ok(!calls.some(([name]) => name === "revalidate"));
  });
}

for (const empty of [false, true]) {
  test(`dashboard excludes archived students' lessons, tasks and conversations (${empty ? "empty" : "nonempty"} roster)`, async () => {
    const tables = {
      profiles: [{ id: teacherId, full_name: "Teacher", role: "teacher" }, { id: studentId, full_name: "Active student", role: "student" }],
      students: empty ? [] : [{ id: studentId, teacher_id: teacherId, status: "active" }],
      lessons: [...[studentId, otherStudentId].map((id) => ({ id: `lesson-${id}`, student_id: id, teacher_id: teacherId })), { id: "deleted-lesson", student_id: studentId, teacher_id: teacherId, deleted_at: "2026-12-19T12:00:00Z" }],
      homework_assignments: [studentId, otherStudentId].map((id) => ({ id: `task-${id}`, student_id: id, teacher_id: teacherId })),
      conversations: [studentId, otherStudentId].map((id) => ({ id: `chat-${id}`, student_id: id, teacher_id: teacherId })),
      homework_submissions: [], messages: [], file_assets: [],
      learning_profiles: [], lesson_packages: [], lesson_package_balances: [], vocabulary_entries: [], learning_grades: [], resource_links: [],
    };
    const { default: page } = loadModule("src/app/teacher/page.tsx", {
      "next/navigation": { redirect() { throw new Error("Unexpected redirect"); } },
      "./teacher-dashboard": { default: () => null },
      "@/lib/supabase/server": { createClient: async () => ({
        auth: { getUser: async () => ({ data: { user: { id: teacherId } } }) },
        from(table) {
          let rows = tables[table];
          const query = {
            select() { return this; }, order() { return this; }, limit() { return this; }, range(start, end) { rows = rows.slice(start, end + 1); return this; },
            eq(column, value) { rows = rows.filter((row) => row[column] === value); return this; },
            is(column, value) { rows = rows.filter((row) => (row[column] ?? null) === value); return this; },
            in(column, values) { rows = rows.filter((row) => values.includes(row[column])); return this; },
            async maybeSingle() { return { data: rows[0] ?? null }; },
            then(resolve, reject) { return Promise.resolve({ data: rows }).then(resolve, reject); },
          };
          return query;
        },
      }) },
    });
    const { props: { data } } = await page();
    for (const key of ["students", "lessons", "assignments", "conversations"]) {
      assert.equal(data[key].length, empty ? 0 : 1, key);
      assert.ok(data[key].every((item) => (item.studentId ?? item.id) === studentId), key);
    }
  });
}
