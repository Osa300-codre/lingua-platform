import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const requireDependency = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const teacher = "11111111-1111-4111-8111-111111111111";
const student = "22222222-2222-4222-8222-222222222222";
const itemId = "77777777-7777-4777-8777-777777777777";
function load(file, imports = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(path.join(root, file), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const compiledModule = { exports: {} };
  vm.runInNewContext(outputText, { module: compiledModule, exports: compiledModule.exports, FormData, URL, Date, Intl, Map, Number,
    require(name) {
      if (Object.hasOwn(imports, name)) return imports[name];
      if (name === "zod") return requireDependency(name);
      if (name === "@/lib/learning") return load("src/lib/learning.ts");
      throw new Error(`Unexpected import ${name}`);
    },
  });
  return compiledModule.exports;
}
function form(fields) { const result = new FormData(); for (const [key, value] of Object.entries(fields)) result.set(key, String(value)); return result; }
const payment = overrides => form({ id: itemId, studentId: student, totalLessons: 8, paidAmount: "12000.50", paidOn: "2026-12-09", ...overrides });
function harness({ role = "teacher", authenticated = true, owner = teacher, active = true, error = null } = {}) {
  const writes = [], refreshed = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: authenticated ? { id: teacher } : null } }) },
    from(table) {
      const query = {
        select() { return this; }, eq() { return this; },
        upsert(values, options) { writes.push({ table, values, options }); return this; },
        update(values) { writes.push({ table, values }); return this; },
        delete() { writes.push({ table, delete: true }); return this; },
        async maybeSingle() { return { data: table === "profiles" ? role && { role } : table === "students" ? active && { id: student, teacher_id: owner } : { id: itemId }, error }; },
        then(resolve, reject) { return Promise.resolve({ data: [], error }).then(resolve, reject); },
      };
      return query;
    },
    rpc: async (name, values) => { writes.push({ name, values }); return { error }; },
  };
  return { writes, refreshed, actions: load("src/app/teacher/learning-actions.ts", {
    "next/cache": { revalidatePath: value => refreshed.push(value) },
    "@/lib/supabase/server": { createClient: async () => client },
  }) };
}

test("payment action saves amount, lessons and date with an idempotent form UUID", async () => {
  const h = harness(); assert.equal((await h.actions.saveLessonPackage(payment())).error, null);
  const [{ values, options }] = h.writes;
  assert.equal(values.id, itemId); assert.equal(values.paid_amount, 12000.5); assert.equal(values.total_lessons, 8);
  assert.equal(options.ignoreDuplicates, true);
  assert.deepEqual(h.refreshed, ["/teacher", "/student"]);
});
for (const overrides of [{ totalLessons: "" }, { totalLessons: "1.5" }, { totalLessons: 0 }, { paidAmount: "" }, { paidAmount: "-1" }, { paidAmount: "10.123" }, { paidOn: "2026-02-30" }, { studentId: "wrong-id" }]) {
  test(`invalid payment is rejected before writing: ${JSON.stringify(overrides)}`, async () => {
    const h = harness(); assert.ok((await h.actions.saveLessonPackage(payment(overrides))).error); assert.equal(h.writes.length, 0);
  });
}
for (const options of [{ role: "student" }, { role: null }, { authenticated: false }, { owner: student }, { active: false }]) {
  test(`payment cannot be changed by an unauthorized account: ${JSON.stringify(options)}`, async () => {
    const h = harness(options); await assert.rejects(h.actions.saveLessonPackage(payment()), /Unauthorized|Forbidden/); assert.equal(h.writes.length, 0);
  });
}
test("payment persistence errors do not report success or revalidate", async () => {
  const h = harness({ error: { message: "unavailable" } });
  // Ownership lookup also fails closed when the database is unavailable.
  await assert.rejects(h.actions.saveLessonPackage(payment()), /Forbidden/); assert.equal(h.refreshed.length, 0);
});
test("payment deletion calls the scoped RPC and refreshes both dashboards", async () => {
  const h = harness();
  assert.equal((await h.actions.deleteLessonPackage(form({ id: itemId, studentId: student }))).error, null);
  assert.equal(h.writes[0].name, "delete_lesson_package");
  assert.equal(h.writes[0].values.target_id, itemId); assert.equal(h.writes[0].values.owner_student, student);
  assert.deepEqual(h.refreshed, ["/teacher", "/student"]);
});
for (const options of [{ role: "student" }, { authenticated: false }, { owner: student }, { active: false }]) {
  test(`payment deletion rejects unauthorized context ${JSON.stringify(options)}`, async () => {
    const h = harness(options);
    await assert.rejects(h.actions.deleteLessonPackage(form({ id: itemId, studentId: student })), /Unauthorized|Forbidden/);
    assert.equal(h.writes.length, 0);
  });
}
test("payment deletion validates IDs before writing", async () => {
  const h = harness(); assert.ok((await h.actions.deleteLessonPackage(form({ id: "invalid", studentId: student }))).error);
  assert.equal(h.writes.length, 0);
});

test("completion action uses the authorized RPC and reports exhausted credits", async () => {
  const h = harness({ error: { message: "No lesson credits" } });
  assert.match((await h.actions.setLessonCompletion(form({ lessonId: itemId, completed: "true" }))).error, /не осталось уроков/);
  assert.equal(h.writes[0].name, "set_lesson_completion"); assert.equal(h.writes[0].values.is_completed, true);
  assert.equal(h.refreshed.length, 0);
});
for (const [action, rpc] of [["markLessonNotConducted", "mark_lesson_not_conducted"], ["deleteTeacherLesson", "delete_teacher_lesson"]]) {
  test(`${action} validates the lesson and refreshes both dashboards only after success`, async () => {
    const h = harness();
    assert.ok((await h.actions[action](form({ lessonId: "bad-id" }))).error);
    assert.equal(h.writes.length, 0);
    assert.equal((await h.actions[action](form({ lessonId: itemId }))).error, null);
    assert.equal(h.writes[0].name, rpc);
    assert.equal(h.writes[0].values.target_lesson_id, itemId);
    assert.deepEqual(h.refreshed, ["/teacher", "/student"]);
    const failed = harness({ error: { message: "Not authorized" } });
    assert.ok((await failed.actions[action](form({ lessonId: itemId }))).error);
    assert.equal(failed.refreshed.length, 0);
  });
  for (const options of [{ role: "student" }, { role: null }, { authenticated: false }]) {
    test(`${action} rejects unauthorized caller ${JSON.stringify(options)}`, async () => {
      const h = harness(options);
      await assert.rejects(h.actions[action](form({ lessonId: itemId })), /Unauthorized|Forbidden/);
      assert.equal(h.writes.length, 0);
    });
  }
}
test("not-conducted action explains that future lessons cannot be marked", async () => {
  const h = harness({ error: { message: "Lesson has not started" } });
  assert.match((await h.actions.markLessonNotConducted(form({ lessonId: itemId }))).error, /после его начала/);
  assert.equal(h.refreshed.length, 0);
});

test("blank progress values stay unevaluated, not zero", async () => {
  const h = harness(); const result = await h.actions.saveLearningProfile(form({ studentId: student, level: "B1", telegramUrl: "", grammar: "", vocabulary: "0", listening: "70", speaking: "" }));
  assert.equal(result.error, null);
  assert.equal(h.writes[0].values.grammar, null); assert.equal(h.writes[0].values.vocabulary, 0); assert.equal(h.writes[0].values.listening, 70);
});
for (const [category, fields] of [["word", { word: "", translation: "слово" }], ["grade", { title: "Practice", score: 11, maximum: 10, graded_on: "2026-12-09" }], ["link", { title: "Material", url: "javascript:alert(1)", kind: "link" }]]) {
  test(`invalid ${category} is rejected without writing`, async () => {
    const h = harness(); assert.ok((await h.actions.saveLearningItem(form({ id: itemId, studentId: student, category, ...fields }))).error); assert.equal(h.writes.length, 0);
  });
}

test("balance sums packages and never turns exhausted credit into negative lessons", () => {
  const { packageBalance } = load("src/lib/learning.ts");
  const result = packageBalance([{ total_lessons: 8, used: 3, paid_amount: 12000 }, { total_lessons: 4, used: 4, paid_amount: 6000 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { total: 12, remaining: 5, paid: 18000 });
});
test("learning data uses database aggregate counts, including more than 1000 completed lessons", async () => {
  const { loadLearningData } = load("src/lib/learning.ts");
  const queried = [];
  const client = { from(table) {
    queried.push(table);
    const result = { data: table === "lesson_package_balances" ? [{ total_lessons: 1500, used: "1200", paid_amount: "15000.00" }] : [], error: null };
    return { select() { return this; }, in() { return this; }, order() { return this; }, then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); } };
  } };
  const data = await loadLearningData(client, [student]);
  assert.equal(data.packages[0].used, 1200); assert.equal(data.packages[0].paid_amount, 15000); assert.ok(!queried.includes("lessons"));
});
test("missing migration has a deliberate fallback; other database failures are not hidden", async () => {
  const { loadLearningData } = load("src/lib/learning.ts");
  const client = code => ({ from() { return { select() { return this; }, in() { return this; }, order() { return this; }, then(resolve, reject) { return Promise.resolve({ data: null, error: { code } }).then(resolve, reject); } }; } });
  assert.equal((await loadLearningData(client("PGRST205"), [student])).ready, false);
  await assert.rejects(loadLearningData(client("08006"), [student]), /Unable to load/);
});
