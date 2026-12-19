import http from "node:http";
import { randomUUID } from "node:crypto";

export const ids = {
  teacher: "11111111-1111-4111-8111-111111111111", student: "22222222-2222-4222-8222-222222222222",
  second: "33333333-3333-4333-8333-333333333333", task: "44444444-4444-4444-8444-444444444444",
  chat: "55555555-5555-4555-8555-555555555555", submission: "66666666-6666-4666-8666-666666666666",
};
export function startMock(port = 3298) {
  let tables, uploaded, authUsers, invitations;
  let failure = "";
  const mutations = [];
  function reset(empty = false) {
    const future = new Date(Date.now() + 4 * 86_400_000).toISOString();
    const later = new Date(Date.now() + 4 * 86_400_000 + 3_600_000).toISOString();
    tables = {
      profiles: [{ id: ids.teacher, role: "teacher", full_name: "Элина Файзуллина" }, { id: ids.student, role: "student", full_name: "Александра Константинопольская" }, { id: ids.second, role: "student", full_name: "ОченьДлинноеИмяБезПробеловДляПроверкиПереносов" }],
      students: empty ? [] : [{ id: ids.student, teacher_id: ids.teacher, status: "active" }, { id: ids.second, teacher_id: ids.teacher, status: "active" }],
      lessons: empty ? [] : [{ id: randomUUID(), student_id: ids.student, teacher_id: ids.teacher, title: "Разговорная практика — путешествия и новые знакомства", notes: "Обсудим впечатления и повторим сложные слова.", starts_at: future, ends_at: later, state: "scheduled", zoom_url: "https://example.test/lesson" }],
      homework_assignments: empty ? [] : [{ id: ids.task, student_id: ids.student, teacher_id: ids.teacher, title: "Present Perfect — практика и работа над произношением", instructions: "Прочитайте текст и запишите ответ.\n" + "LongWord".repeat(30), due_at: future, created_at: future }],
      homework_submissions: empty ? [] : [{ id: ids.submission, assignment_id: ids.task, student_id: ids.student, state: "submitted", body: "I have finished my homework.\nСпасибо за интересное задание!" }],
      conversations: empty ? [] : [{ id: ids.chat, student_id: ids.student, teacher_id: ids.teacher }],
      messages: empty ? [] : [{ id: randomUUID(), conversation_id: ids.chat, sender_id: ids.teacher, body: "Добро пожаловать! Здесь можно задать вопросы по занятиям.", created_at: new Date().toISOString() }, { id: randomUUID(), conversation_id: ids.chat, sender_id: ids.student, body: "Спасибо! " + "VeryLongMessage".repeat(18), created_at: new Date().toISOString() }],
      learning_profiles: empty ? [] : [{ student_id: ids.student, level: "B1 · Intermediate", telegram_url: "https://t.me/tutor_test", grammar: 65, vocabulary: 72, listening: 60, speaking: null }],
      lesson_packages: empty ? [] : [{ id: "77777777-7777-4777-8777-777777777777", student_id: ids.student, total_lessons: 8, paid_amount: 12000, paid_on: "2026-12-01", created_at: "2026-12-01T12:00:00Z" }],
      vocabulary_entries: empty ? [] : [{ id: randomUUID(), student_id: ids.student, word: "look forward to", translation: "с нетерпением ждать", created_at: future }],
      learning_grades: empty ? [] : [{ id: randomUUID(), student_id: ids.student, title: "РазговорнаяПрактикаСОченьДлиннымНазваниемБезПробеловДляПроверкиПереносов", score: 8, maximum: 10, graded_on: "2026-12-01" }],
      resource_links: empty ? [] : [{ id: randomUUID(), student_id: ids.student, title: "ПодкастОПутешествияхСОченьДлиннымНазваниемБезПробеловДляПроверкиПереносов", url: "https://example.test/podcast", kind: "audio", created_at: future }],
      file_cleanup_jobs: [],
      file_assets: empty ? [] : [{ id: randomUUID(), student_id: ids.student, assignment_id: null, submission_id: null, bucket: "study-materials", object_path: `${ids.student}/material.pdf`, original_name: "УчебныйМатериалСОченьДлиннымНазваниемБезПробеловДляПроверкиМобильнойВерсии.pdf", mime_type: "application/pdf", byte_size: 500 }, { id: randomUUID(), student_id: ids.student, assignment_id: ids.task, submission_id: ids.submission, bucket: "homework-submissions", object_path: `${ids.student}/homework.pdf`, original_name: "Моя домашняя работа.pdf", mime_type: "application/pdf", byte_size: 500 }],
    };
    if (!empty) tables.lessons.push({ id: "88888888-8888-4888-8888-888888888888", student_id: ids.student, teacher_id: ids.teacher, title: "Прошедший урок для подтверждения", notes: "", starts_at: new Date(Date.now() - 2 * 3_600_000).toISOString(), ends_at: new Date(Date.now() - 3_600_000).toISOString(), state: "scheduled", zoom_url: null, package_id: null, completed_at: null });
    uploaded = new Map(); invitations = new Map(); failure = ""; mutations.length = 0;
    authUsers = new Map([
      [ids.teacher, { id: ids.teacher, email: "teacher@example.test", email_confirmed_at: new Date().toISOString() }],
      [ids.student, { id: ids.student, email: "student@example.test", email_confirmed_at: new Date().toISOString() }],
      [ids.second, { id: ids.second, email: "second@example.test" }],
    ]);
  }
  reset();
  const user = id => ({ id, aud: "authenticated", role: "authenticated", app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, created_at: new Date().toISOString(), ...authUsers.get(id) });
  const jwt = id => `${Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ sub: id, aud: "authenticated", role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.fixture`;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin || "http://localhost:3297");
    res.setHeader("Access-Control-Allow-Headers", "*"); res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    let body = {};
    if (req.headers["content-type"]?.includes("application/json") && raw.length) body = JSON.parse(raw.toString());
    const reply = (data, status = 200) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(data)); };
    let authId = ids.teacher;
    try { authId = JSON.parse(Buffer.from(req.headers.authorization?.split(".")[1] ?? "", "base64url").toString()).sub ?? ids.teacher; } catch {}
    if (url.pathname === "/__test/reset") { reset(Boolean(body.empty)); return reply({ ok: true }); }
    if (url.pathname === "/__test/fail") { failure = body.table; return reply({ ok: true }); }
    if (url.pathname === "/__test/state") return reply({ tables, mutations });
    if (url.pathname === "/auth/v1/user") {
      if (req.method === "PUT") mutations.push({ table: "auth-password", userId: authId });
      return reply(user(authId));
    }
    if (url.pathname.startsWith("/auth/v1/admin/users/")) {
      const id = url.pathname.split("/").at(-1);
      return authUsers.has(id) ? reply(user(id)) : reply({ message: "User not found" }, 404);
    }
    if (url.pathname === "/auth/v1/token") {
      if (body.password === "wrong-password") return reply({ error: "invalid_grant", error_description: "Invalid login credentials" }, 400);
      const id = [...authUsers.values()].find(item => item.email === body.email)?.id ?? ids.teacher;
      return reply({ access_token: jwt(id), refresh_token: "fixture-refresh", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: user(id) });
    }
    if (url.pathname === "/auth/v1/logout" || url.pathname === "/auth/v1/recover") return reply({});
    if (url.pathname === "/auth/v1/admin/generate_link") {
      let account = [...authUsers.values()].find(item => item.email === body.email);
      if (body.type === "invite" && account?.email_confirmed_at) return reply({ code: "email_exists", message: "User already registered" }, 422);
      if (!account && body.type !== "invite") return reply({ message: "User not found" }, 404);
      if (!account) {
        account = { id: randomUUID(), email: body.email };
        authUsers.set(account.id, account);
        tables.profiles.push({ id: account.id, role: "student", full_name: body.email.split("@")[0] });
      }
      for (const invitation of invitations.values()) if (invitation.id === account.id) invitation.used = true;
      const token = `fixture-hash-${randomUUID()}`;
      invitations.set(token, { id: account.id, type: body.type, used: false });
      mutations.push({ table: "auth-link", type: body.type, userId: account.id });
      return reply({ ...user(account.id), action_link: "https://example.test/verify", hashed_token: token, verification_type: body.type, redirect_to: body.redirect_to });
    }
    if (url.pathname === "/auth/v1/verify") {
      const invitation = invitations.get(body.token_hash);
      if (!invitation || invitation.used || invitation.type !== body.type) return reply({ code: "otp_expired", message: "Token has expired or is invalid" }, 403);
      invitation.used = true;
      authUsers.get(invitation.id).email_confirmed_at = new Date().toISOString();
      mutations.push({ table: "auth-verification", userId: invitation.id });
      return reply({ access_token: jwt(invitation.id), refresh_token: "fixture-refresh", token_type: "bearer", expires_in: 3600, user: user(invitation.id) });
    }
    if (url.pathname.startsWith("/storage/v1/")) {
      if (req.method === "DELETE") {
        if (failure === "storage-delete") { failure = ""; return reply({ message: "Simulated storage failure" }, 503); }
        mutations.push({ table: "storage-delete", paths: body.prefixes });
        return reply((body.prefixes ?? []).map(name => ({ name })));
      }
      const base = `/storage/v1/object/upload/sign/`;
      if (url.pathname.startsWith(base)) {
        const objectPath = decodeURIComponent(url.pathname.slice(base.length));
        if (req.method === "POST") return reply({ url: `/object/upload/sign/${objectPath}?token=fixture-token` });
        // Decode the browser's multipart upload using the web Request parser.
        const multipart = await new Request("http://fixture", { method: "POST", headers: { "Content-Type": req.headers["content-type"] }, body: raw }).formData();
        const file = [...multipart.values()].find(value => value instanceof File);
        uploaded.set(objectPath, { size: file.size, content_type: file.type });
        mutations.push({ table: "storage", size: file.size });
        return reply({ Key: objectPath });
      }
      if (url.pathname.startsWith("/storage/v1/object/info/")) return reply(uploaded.get(decodeURIComponent(url.pathname.slice("/storage/v1/object/info/".length))) ?? { size: 500, content_type: "application/pdf" });
      if (url.pathname.startsWith("/storage/v1/object/sign/")) return reply(body.paths.map(path => ({ path, signedURL: `/object/sign/file?token=fixture`, error: null })));
      return reply({ ok: true });
    }
    if (url.pathname === "/rest/v1/rpc/add_student_to_roster") {
      const account = [...authUsers.values()].find(item => item.email?.toLowerCase() === body.target_email?.toLowerCase());
      if (!account) return reply({ message: "Student account not found" }, 400);
      const id = account.id;
      if (tables.profiles.find(item => item.id === id)?.role !== "student") return reply({ message: "The account is not a student" }, 400);
      const student = tables.students.find(item => item.id === id);
      if (student) { student.status = "active"; student.teacher_id = authId; }
      else tables.students.push({ id, teacher_id: authId, status: "active" });
      if (!tables.conversations.some(item => item.student_id === id)) tables.conversations.push({ id: randomUUID(), teacher_id: authId, student_id: id });
      mutations.push({ table: "roster" }); return reply({ id });
    }
    if (url.pathname === "/rest/v1/rpc/cancel_lesson") {
      const lesson = tables.lessons.find(item => item.id === body.target_lesson_id); lesson.state = "cancelled";
      mutations.push({ table: "lessons" }); return reply(lesson);
    }
    if (url.pathname === "/rest/v1/rpc/delete_lesson_package") {
      if (failure === "delete_lesson_package") { failure = ""; return reply({ message: "Simulated failure" }, 503); }
      const target = tables.lesson_packages.find(row => row.id === body.target_id && row.student_id === body.owner_student);
      const student = tables.students.find(row => row.id === body.owner_student && row.status === "active");
      if (!target || student?.teacher_id !== authId) return reply({ message: "Not authorized" }, 403);
      target.deleted_at ??= new Date().toISOString();
      mutations.push({ table: "delete_lesson_package" }); return reply(null);
    }
    if (["/rest/v1/rpc/mark_lesson_not_conducted", "/rest/v1/rpc/delete_teacher_lesson"].includes(url.pathname)) {
      const operation = url.pathname.split("/").at(-1);
      if (failure === operation) { failure = ""; return reply({ message: "Simulated failure" }, 503); }
      const lesson = tables.lessons.find(item => item.id === body.target_lesson_id);
      const student = tables.students.find(item => item.id === lesson?.student_id && item.status === "active");
      if (!lesson || student?.teacher_id !== authId) return reply({ message: "Not authorized" }, 403);
      if (operation === "delete_teacher_lesson") lesson.deleted_at ??= new Date().toISOString();
      else {
        if (lesson.deleted_at) return reply({ message: "Lesson is deleted" }, 400);
        if (new Date(lesson.starts_at) > new Date()) return reply({ message: "Lesson has not started" }, 400);
        if (lesson.state === "cancelled") return reply({ message: "Lesson is cancelled" }, 400);
        Object.assign(lesson, { state: "not_conducted", package_id: null, completed_at: null });
      }
      mutations.push({ table: operation }); return reply(null);
    }
    if (url.pathname === "/rest/v1/rpc/set_lesson_completion") {
      const lesson = tables.lessons.find(item => item.id === body.target_lesson_id);
      if (!lesson || lesson.teacher_id !== authId) return reply({ message: "Not authorized" }, 403);
      if (lesson.deleted_at || lesson.state === "cancelled") return reply({ message: "Lesson is not scheduled" }, 400);
      if (body.is_completed && ["scheduled", "not_conducted"].includes(lesson.state)) {
        if (new Date(lesson.starts_at) > new Date()) return reply({ message: "Lesson has not started" }, 400);
        const available = [...tables.lesson_packages].filter(item => !item.deleted_at).sort((a, b) => a.created_at.localeCompare(b.created_at)).find(item => item.student_id === lesson.student_id && item.total_lessons > tables.lessons.filter(row => row.package_id === item.id && row.state === "completed").length);
        if (!available) return reply({ message: "No lesson credits" }, 400);
        Object.assign(lesson, { state: "completed", package_id: available.id, completed_at: new Date().toISOString() });
      } else if (!body.is_completed && lesson.state === "completed") Object.assign(lesson, { state: "scheduled", package_id: null, completed_at: null });
      mutations.push({ table: "lesson-completion" }); return reply(null);
    }
    if (url.pathname.startsWith("/rest/v1/rpc/") && ["edit_teacher_assignment", "delete_teacher_assignment", "edit_teacher_file", "delete_teacher_file"].includes(url.pathname.split("/").at(-1))) {
      const operation = url.pathname.split("/").at(-1);
      if (failure === operation) { failure = ""; return reply({ message: "Simulated failure" }, 503); }
      const table = operation.endsWith("assignment") ? "homework_assignments" : "file_assets";
      const target = tables[table].find(row => row.id === body.target_id);
      const student = tables.students.find(row => row.id === target?.student_id && row.status === "active");
      if (!target || student?.teacher_id !== authId || (table === "file_assets" && (target.bucket !== "study-materials" || target.submission_id))) return reply({ message: "Not authorized" }, 403);
      const queue = file => tables.file_cleanup_jobs.push({ id: randomUUID(), student_id: file.student_id, bucket: file.bucket, object_path: file.object_path, created_at: new Date().toISOString() });
      const uploadedFile = upload => ({ student_id: target.student_id, bucket: upload.bucket, object_path: upload.path, original_name: upload.name, mime_type: upload.type, byte_size: upload.size, created_by: authId });
      if (operation === "edit_teacher_assignment") {
        Object.assign(target, { title: body.new_title, instructions: body.new_instructions, due_at: body.new_due_at });
        if (body.uploaded) for (const upload of Array.isArray(body.uploaded) ? body.uploaded : [body.uploaded]) tables.file_assets.push({ id: randomUUID(), ...uploadedFile(upload), assignment_id: target.id, submission_id: null });
      } else if (operation === "delete_teacher_assignment") {
        const submissions = tables.homework_submissions.filter(row => row.assignment_id === target.id).map(row => row.id);
        const files = tables.file_assets.filter(row => row.assignment_id === target.id || submissions.includes(row.submission_id));
        files.forEach(queue); tables.file_assets = tables.file_assets.filter(row => !files.includes(row));
        tables.homework_submissions = tables.homework_submissions.filter(row => row.assignment_id !== target.id);
        tables.homework_assignments = tables.homework_assignments.filter(row => row !== target);
      } else if (operation === "edit_teacher_file") {
        if (body.uploaded) { queue(target); Object.assign(target, uploadedFile(body.uploaded)); }
        target.original_name = body.new_name;
      } else { queue(target); tables.file_assets = tables.file_assets.filter(row => row !== target); }
      mutations.push({ table: operation, bodyBytes: raw.length }); return reply(null);
    }
    if (url.pathname.startsWith("/rest/v1/")) {
      const table = url.pathname.split("/").at(-1);
      const source = table === "lesson_package_balances" ? tables.lesson_packages.filter(item => !item.deleted_at).map(item => ({ ...item, used: tables.lessons.filter(row => row.package_id === item.id && row.state === "completed").length })) : tables[table];
      if (!source) return reply({ message: `Unknown table ${table}` }, 500);
      if (failure === table) { failure = ""; return reply({ message: "Simulated failure" }, 503); }
      let rows = source.filter(row => [...url.searchParams].every(([key, value]) => value === "is.null" ? row[key] == null : value.startsWith("eq.") ? String(row[key]) === value.slice(3) : value.startsWith("in.") ? value.slice(4, -1).split(",").includes(String(row[key])) : true));
      if (req.method === "POST") {
        const inserted = [];
        for (const values of Array.isArray(body) ? body : [body]) {
          const key = url.searchParams.get("on_conflict") || "id";
          const existing = values[key] && tables[table].find(item => item[key] === values[key]);
          if (existing) {
            if (!req.headers.prefer?.includes("resolution=ignore-duplicates")) Object.assign(existing, values);
            inserted.push(existing);
          } else {
            const row = { id: randomUUID(), state: table === "homework_submissions" ? "submitted" : "scheduled", created_at: new Date().toISOString(), ...values };
            tables[table].push(row); inserted.push(row);
          }
        }
        rows = inserted;
        mutations.push({ table, bodyBytes: raw.length });
      }
      if (req.method === "PATCH") { rows.forEach(row => Object.assign(row, body)); mutations.push({ table, bodyBytes: raw.length }); }
      if (req.method === "DELETE") { tables[table] = tables[table].filter(row => !rows.includes(row)); mutations.push({ table }); }
      const order = url.searchParams.get("order");
      if (order) { const [field, direction] = order.split("."); rows = [...rows].sort((a, b) => String(a[field] ?? "").localeCompare(String(b[field] ?? "")) * (direction === "desc" ? -1 : 1)); }
      if (url.searchParams.has("offset")) rows = rows.slice(Number(url.searchParams.get("offset")));
      if (url.searchParams.has("limit")) rows = rows.slice(0, Number(url.searchParams.get("limit")));
      return reply(req.headers.accept?.includes("application/vnd.pgrst.object+json") ? rows[0] ?? null : rows);
    }
    return reply({ message: `Unknown endpoint ${url.pathname}` }, 500);
  });
  return new Promise(resolve => server.listen(port, "127.0.0.1", () => resolve(server)));
}
