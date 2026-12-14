import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const teacher = "11111111-1111-4111-8111-111111111111";
const student = "22222222-2222-4222-8222-222222222222";
const otherStudent = "33333333-3333-4333-8333-333333333333";
const otherTeacher = "44444444-4444-4444-8444-444444444444";
const packageId = "77777777-7777-4777-8777-777777777777";
const migration = name => fs.readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");

test("payment migration: real PostgreSQL triggers, balances and row-level security", async t => {
  const db = new PGlite();
  try {
    // Only Supabase's external auth/storage scaffolding is stubbed. All public
    // tables, policies, triggers and functions come from the actual migrations.
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create schema storage;
      create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema auth to authenticated;
      create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (bucket_id text, name text);
      create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1, '/') $$;
    `);
    for (const name of ["202612080001_initial_learning_platform", "202612080002_create_profile_on_signup", "202612090003_enable_roster_and_teacher_profile"]) await db.exec(await migration(name));
    await db.exec(`
      insert into auth.users (id,email) values ('${teacher}','teacher@test.local'),('${student}','student@test.local'),('${otherStudent}','other@test.local'),('${otherTeacher}','teacher2@test.local');
      update public.profiles set role='teacher' where id in ('${teacher}','${otherTeacher}');
      insert into public.students (id,teacher_id) values ('${student}','${teacher}'),('${otherStudent}','${otherTeacher}');
      insert into public.lessons (student_id,teacher_id,title,starts_at,ends_at,state)
        values ('${student}','${teacher}','Legacy completed lesson',now()-interval '2 hours',now()-interval '1 hour','completed');
    `);
    await db.exec(await migration("202612090004_lesson_payments_and_learning"));
    // Supabase grants existing public tables to authenticated by default.
    await db.exec("grant select, insert, update, delete on all tables in schema public to authenticated");
    await db.exec(await migration("202612090005_edit_assignments_and_materials"));
    await db.exec(await migration("202612140006_payment_removal_and_multiple_attachments"));
    const as = async id => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec("set role authenticated");
    };
    const scalar = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0];
    const addPackage = async (count = 2, id = packageId) => db.query("insert into lesson_packages(id,student_id,total_lessons,paid_amount) values($1,$2,$3,3000)", [id, student, count]);
    const addLesson = async (future = false, owner = student, teacherId = teacher) => scalar(`insert into lessons(student_id,teacher_id,title,starts_at,ends_at) values($1,$2,'Practice',now()+$3::interval,now()+$3::interval+interval '1 hour') returning id`, [owner, teacherId, future ? "4 days" : "-2 hours"]);
    const complete = id => db.query("select set_lesson_completion($1,true)", [id]);
    const undo = id => db.query("select set_lesson_completion($1,false)", [id]);
    const used = () => scalar("select used::integer from lesson_package_balances where id=$1", [packageId]);
    async function clean() {
      await db.exec("reset role; truncate lessons, lesson_packages, learning_profiles, vocabulary_entries, learning_grades, resource_links cascade");
      await as(teacher);
    }

    await t.test("migration preserves historical completed lessons without retroactive billing", async () => {
      await as(teacher);
      assert.equal(await scalar("select count(*)::integer from lessons where state='completed' and package_id is null"), 1);
    });
    await t.test("confirmation charges once, retries are idempotent, undo returns the credit", async () => {
      await clean(); await addPackage(); const id = await addLesson();
      assert.equal(await used(), 0);
      await complete(id); await complete(id);
      assert.equal(await used(), 1);
      assert.ok(await scalar("select completed_at from lessons where id=$1", [id]));
      await undo(id); await undo(id);
      assert.equal(await used(), 0);
      assert.equal(await scalar("select package_id from lessons where id=$1", [id]), null);
    });
    await t.test("no package, exhausted package and future lesson are rejected", async () => {
      await clean(); const first = await addLesson();
      await assert.rejects(complete(first), /No lesson credits/);
      await addPackage(1); await complete(first);
      await assert.rejects(complete(await addLesson()), /No lesson credits/);
      await assert.rejects(complete(await addLesson(true)), /has not started/);
      assert.equal(await used(), 1);
    });
    await t.test("a new payment adds credits and exhausted packages are skipped", async () => {
      await clean(); await addPackage(1); const first = await addLesson(); await complete(first);
      const nextPackage = "99999999-9999-4999-8999-999999999999";
      await addPackage(2, nextPackage); const second = await addLesson(); await complete(second);
      assert.equal(await scalar("select package_id from lessons where id=$1", [second]), nextPackage);
      assert.equal(await scalar("select sum(total_lessons-used)::integer from lesson_package_balances"), 1);
      assert.equal(await scalar("select sum(paid_amount)::integer from lesson_package_balances"), 6000);
    });
    await t.test("used credits cannot be removed or reassigned by editing a package", async () => {
      await clean(); await addPackage(2); await complete(await addLesson()); await complete(await addLesson());
      await assert.rejects(db.exec("update lesson_packages set total_lessons=1"), /smaller than confirmed/);
      await assert.rejects(db.query("update lesson_packages set student_id=$1", [otherStudent]), /Cannot move a payment|row-level security/);
      assert.equal(await used(), 2);
    });
    await t.test("REST-style writes cannot forge lesson accounting fields or participants", async () => {
      await clean(); await addPackage(); const id = await addLesson();
      await assert.rejects(db.query("update lessons set package_id=$1 where id=$2", [packageId, id]), /managed automatically/);
      await complete(id);
      await assert.rejects(db.query("update lessons set completed_at=null where id=$1", [id]), /managed automatically/);
      await assert.rejects(db.query("update lessons set student_id=$1 where id=$2", [otherStudent, id]), /Cannot move a lesson/);
      await assert.rejects(db.query("update lessons set state='cancelled' where id=$1", [id]), /Undo completion/);
    });
    await t.test("cancellation never consumes a credit; undo then cancellation is safe", async () => {
      await clean(); await addPackage(); const id = await addLesson();
      await complete(id); await undo(id); await db.query("update lessons set state='cancelled' where id=$1", [id]);
      assert.equal(await used(), 0);
      await assert.rejects(complete(id), /not scheduled/);
      const future = await addLesson(true);
      await as(student); await db.query("select cancel_lesson($1,'')", [future]);
      assert.equal(await used(), 0);
    });
    await t.test("students see their own payments but cannot change money, credits or progress", async () => {
      await clean(); await addPackage(); const lesson = await addLesson();
      await as(otherTeacher); await db.query("insert into lesson_packages(student_id,total_lessons,paid_amount) values($1,20,50000)", [otherStudent]);
      await as(student);
      assert.equal(await scalar("select count(*)::integer from lesson_package_balances"), 1);
      assert.equal(await scalar("select paid_amount::integer from lesson_package_balances"), 3000);
      assert.equal((await db.query("update lesson_packages set paid_amount=0 returning id")).rows.length, 0);
      await assert.rejects(db.query("insert into lesson_packages(student_id,total_lessons,paid_amount) values($1,20,0)", [student]), /row-level security/);
      await assert.rejects(db.query("insert into learning_profiles(student_id,grammar) values($1,100)", [student]), /row-level security/);
      await assert.rejects(complete(lesson), /Not authorized/);
      await as(otherTeacher);
      await assert.rejects(complete(lesson), /Not authorized/);
      assert.equal(await scalar("select count(*)::integer from lesson_package_balances where student_id=$1", [student]), 0);
    });
    await t.test("admins can confirm assigned teachers' lessons but anonymous callers cannot", async () => {
      await clean(); await addPackage(); const id = await addLesson();
      await db.exec(`reset role; update profiles set role='admin' where id='${otherTeacher}'`);
      await as(otherTeacher); await complete(id); assert.equal(await used(), 1);
      await db.exec(`reset role; update profiles set role='teacher' where id='${otherTeacher}'`);
      await db.exec("set role anon");
      await assert.rejects(complete(id), /permission denied/);
      await assert.rejects(db.exec("select * from lesson_package_balances"), /permission denied/);
    });
    await t.test("deleting a used payment hides it for both roles, keeps lessons and never spends its remaining credits", async () => {
      await clean(); await addPackage(3); const first = await addLesson(); await complete(first);
      const completedAt = await scalar("select completed_at::text from lessons where id=$1", [first]);
      await db.query("select delete_lesson_package($1,$2)", [packageId, student]);
      await db.query("select delete_lesson_package($1,$2)", [packageId, student]); // safe retry
      assert.equal(await scalar("select count(*)::int from lesson_package_balances"), 0);
      assert.equal(await scalar("select state from lessons where id=$1", [first]), "completed");
      assert.equal(await scalar("select completed_at::text from lessons where id=$1", [first]), completedAt);
      await assert.rejects(complete(await addLesson()), /No lesson credits/);
      await as(student);
      assert.equal(await scalar("select count(*)::int from lesson_packages"), 0);
      assert.equal(await scalar("select count(*)::int from lesson_package_balances"), 0);
      await as(teacher);
      await undo(first); // undo must not resurrect a removed package
      assert.equal(await scalar("select count(*)::int from lesson_package_balances"), 0);
      const nextPackage = "99999999-9999-4999-8999-999999999999";
      await addPackage(2, nextPackage); await complete(first);
      assert.equal(await scalar("select package_id from lessons where id=$1", [first]), nextPackage);
      assert.equal(await scalar("select sum(total_lessons-used)::int from lesson_package_balances"), 1);
    });
    await t.test("only the assigned teacher/admin can delete a payment, never students or anonymous callers", async () => {
      await clean(); await addPackage();
      for (const id of [student, otherTeacher]) {
        await as(id); await assert.rejects(db.query("select delete_lesson_package($1,$2)", [packageId, student]), /Not authorized/);
      }
      await as(teacher);
      await assert.rejects(db.query("select delete_lesson_package($1,$2)", [packageId, otherStudent]), /Not authorized/);
      assert.equal(await used(), 0);
      await db.exec("reset role; set role anon");
      await assert.rejects(db.query("select delete_lesson_package($1,$2)", [packageId, student]), /permission denied/);
      await db.exec(`reset role; update profiles set role='admin' where id='${otherTeacher}'`);
      await as(otherTeacher); await db.query("select delete_lesson_package($1,$2)", [packageId, student]);
      await db.exec(`reset role; update profiles set role='teacher' where id='${otherTeacher}'`);
    });
    await t.test("progress, dictionary, grades and resource links are private and writable only by the teacher", async () => {
      await clean();
      await db.query("insert into learning_profiles(student_id,level,grammar,telegram_url) values($1,'B1',70,'https://t.me/tutor_test')", [student]);
      await db.query("insert into vocabulary_entries(student_id,word,translation) values($1,'journey','путешествие')", [student]);
      await db.query("insert into learning_grades(student_id,title,score,maximum) values($1,'Speaking',8,10)", [student]);
      await db.query("insert into resource_links(student_id,title,url,kind) values($1,'Podcast','https://example.test','audio')", [student]);
      await assert.rejects(db.query("update learning_profiles set grammar=101"), /check constraint/);
      await assert.rejects(db.query("update learning_grades set score=11"), /check constraint/);
      await as(student);
      for (const table of ["learning_profiles", "vocabulary_entries", "learning_grades", "resource_links"]) {
        assert.equal(await scalar(`select count(*)::integer from ${table}`), 1);
        assert.equal((await db.query(`update ${table} set student_id=student_id returning student_id`)).rows.length, 0);
      }
      await as(otherStudent);
      for (const table of ["learning_profiles", "vocabulary_entries", "learning_grades", "resource_links"]) assert.equal(await scalar(`select count(*)::integer from ${table}`), 0);
    });
  } finally { await db.close(); }
});
