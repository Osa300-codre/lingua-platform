import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const teacher = "11111111-1111-4111-8111-111111111111";
const student = "22222222-2222-4222-8222-222222222222";
const otherTeacher = "33333333-3333-4333-8333-333333333333";
const migration = name => fs.readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");

test("content editing: PostgreSQL authorization, atomic changes and durable file cleanup", async t => {
  const db = new PGlite();
  try {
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
    for (const name of ["202612080001_initial_learning_platform", "202612080002_create_profile_on_signup", "202612090003_enable_roster_and_teacher_profile", "202612090004_lesson_payments_and_learning"]) await db.exec(await migration(name));
    // Match Supabase baseline grants; migration 005 must revoke queue access.
    await db.exec("grant select, insert, update, delete on all tables in schema public to authenticated");
    await db.exec(await migration("202612090005_edit_assignments_and_materials"));
    await db.exec(await migration("202612140006_payment_removal_and_multiple_attachments"));
    await db.exec(`insert into auth.users(id,email) values ('${teacher}','teacher@test.local'),('${student}','student@test.local'),('${otherTeacher}','other@test.local');
      update profiles set role='teacher' where id in ('${teacher}','${otherTeacher}');
      insert into students(id,teacher_id) values('${student}','${teacher}');`);
    const as = async id => {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec("set role authenticated");
    };
    const scalar = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0];
    let task, submission, material, attachment, answerFile;
    const descriptor = path => ({ studentId: student, bucket: "study-materials", path: `${student}/${path}`, name: path, size: 500, type: "application/pdf" });
    async function clean() {
      await db.exec("reset role; truncate homework_assignments, file_assets, file_cleanup_jobs cascade");
      await as(teacher);
      task = await scalar("insert into homework_assignments(student_id,teacher_id,title,instructions) values($1,$2,'Original task','Original instructions') returning id", [student, teacher]);
      await as(student);
      submission = await scalar("insert into homework_submissions(assignment_id,student_id,body) values($1,$2,'Student answer') returning id", [task, student]);
      await as(teacher);
      const file = async (path, assignmentId = null, submissionId = null) => scalar(`insert into file_assets(student_id,assignment_id,submission_id,bucket,object_path,original_name,mime_type,byte_size,created_by)
        values($1,$2,$3,$4,$5,$6,'application/pdf',500,$7) returning id`, [student, assignmentId, submissionId, submissionId ? "homework-submissions" : "study-materials", `${student}/${path}`, path, teacher]);
      material = await file("material.pdf"); attachment = await file("attachment.pdf", task); answerFile = await file("answer.pdf", task, submission);
    }
    const editTask = (upload = null, title = "Updated task") => db.query("select edit_teacher_assignment($1,$2,'Updated instructions','2026-12-12T12:00:00Z',$3::jsonb)", [task, title, upload && JSON.stringify(upload)]);
    const editFile = (id = material, upload = null, name = "Updated.pdf") => db.query("select edit_teacher_file($1,$2,$3::jsonb)", [id, name, upload && JSON.stringify(upload)]);
    const queueCount = async () => { await db.exec("reset role"); const count = await scalar("select count(*)::int from file_cleanup_jobs"); await as(teacher); return count; };

    await t.test("edit task and add attachment without losing student answer or old files", async () => {
      await clean(); await editTask(descriptor("extra.pdf"));
      assert.equal(await scalar("select title from homework_assignments where id=$1", [task]), "Updated task");
      assert.equal(await scalar("select body from homework_submissions where id=$1", [submission]), "Student answer");
      assert.equal(await scalar("select count(*)::int from file_assets where assignment_id=$1", [task]), 3);
      assert.equal(await queueCount(), 0);
    });
    await t.test("batch attachments all save without removing existing files or student answers", async () => {
      await clean(); await editTask(Array.from({ length: 25 }, (_, i) => descriptor(`extra-${i}.pdf`)));
      assert.equal(await scalar("select count(*)::int from file_assets where assignment_id=$1", [task]), 27);
      assert.equal(await scalar("select body from homework_submissions where id=$1", [submission]), "Student answer");
      assert.equal(await queueCount(), 0);
    });
    await t.test("a bad file in a batch rolls back every attachment and text change", async () => {
      await clean();
      await assert.rejects(editTask([descriptor("valid.pdf"), { ...descriptor("invalid.pdf"), studentId: otherTeacher }]));
      assert.equal(await scalar("select title from homework_assignments where id=$1", [task]), "Original task");
      assert.equal(await scalar("select count(*)::int from file_assets where assignment_id=$1", [task]), 2);
    });
    await t.test("rename does not remove object; replacement queues only the old object", async () => {
      await clean(); await editFile(); assert.equal(await queueCount(), 0);
      assert.equal(await scalar("select original_name from file_assets where id=$1", [material]), "Updated.pdf");
      await editFile(material, descriptor("replacement.pdf"));
      assert.equal(await scalar("select object_path from file_assets where id=$1", [material]), `${student}/replacement.pdf`);
      assert.equal(await queueCount(), 1);
      await db.exec("reset role"); assert.equal(await scalar("select object_path from file_cleanup_jobs"), `${student}/material.pdf`);
    });
    await t.test("individual assignment attachment can be replaced and deleted; answer survives", async () => {
      await clean(); await editFile(attachment, descriptor("new-attachment.pdf"));
      await db.query("select delete_teacher_file($1)", [attachment]);
      assert.equal(await scalar("select body from homework_submissions where id=$1", [submission]), "Student answer");
      assert.equal(await scalar("select count(*)::int from file_assets where id=$1", [answerFile]), 1);
      assert.equal(await queueCount(), 2);
    });
    await t.test("deleting entire task cascades its answer and files, not standalone material", async () => {
      await clean(); await db.query("select delete_teacher_assignment($1)", [task]);
      assert.equal(await scalar("select count(*)::int from homework_submissions"), 0);
      assert.equal(await scalar("select count(*)::int from file_assets"), 1);
      assert.equal(await queueCount(), 2);
    });
    await t.test("delete standalone material queues its object", async () => {
      await clean(); await db.query("select delete_teacher_file($1)", [material]);
      assert.equal(await scalar("select count(*)::int from file_assets where id=$1", [material]), 0);
      assert.equal(await queueCount(), 1);
    });
    await t.test("student and unrelated teacher cannot mutate, admins can", async () => {
      await clean();
      for (const id of [student, otherTeacher]) {
        await as(id);
        await assert.rejects(editTask(), /Not authorized/);
        await assert.rejects(editFile(), /Not authorized/);
        await assert.rejects(db.query("select delete_teacher_assignment($1)", [task]), /Not authorized/);
        await assert.rejects(db.query("select delete_teacher_file($1)", [material]), /Not authorized/);
      }
      await db.exec(`reset role; update profiles set role='admin' where id='${otherTeacher}'`);
      await as(otherTeacher); await editTask();
      await db.exec(`reset role; update profiles set role='teacher' where id='${otherTeacher}'`);
    });
    await t.test("teacher cannot alter submission files or archived student's content", async () => {
      await clean(); await assert.rejects(editFile(answerFile), /Not authorized/);
      await assert.rejects(db.query("select delete_teacher_file($1)", [answerFile]), /Not authorized/);
      await db.exec(`reset role; update students set status='archived' where id='${student}'`);
      await as(teacher); await assert.rejects(editTask(), /Not authorized/);
      await assert.rejects(editFile(), /Not authorized/);
      await db.exec(`reset role; update students set status='active' where id='${student}'`);
    });
    await t.test("invalid input rolls back all task changes; replacement path is unique", async () => {
      await clean();
      for (const upload of [{ ...descriptor("bad.pdf"), studentId: otherTeacher }, { ...descriptor("bad.pdf"), path: `${student}/../bad.pdf` }, { ...descriptor("bad.pdf"), size: 52428801 }, { ...descriptor("bad.pdf"), name: " " }, { ...descriptor("bad.pdf"), type: "text/html" }]) await assert.rejects(editTask(upload));
      assert.equal(await scalar("select title from homework_assignments where id=$1", [task]), "Original task");
      await assert.rejects(editTask(null, " "), /Invalid assignment/);
      await assert.rejects(editFile(material, null, " "), /Invalid file name/);
      await assert.rejects(editFile(material, descriptor("attachment.pdf")), /unique constraint/);
      assert.equal(await queueCount(), 0);
    });
    await t.test("cleanup queue is private; internal helper and mutations deny anonymous access", async () => {
      await clean();
      await assert.rejects(db.exec("select * from file_cleanup_jobs"), /permission denied/);
      await assert.rejects(db.query("select study_upload_values($1::jsonb,$2)", [JSON.stringify(descriptor("x.pdf")), student]), /permission denied/);
      await db.exec("reset role; set role anon"); await assert.rejects(editTask(), /permission denied/);
      await assert.rejects(editFile(), /permission denied/);
    });
    await t.test("students see edited content but never other students' files", async () => {
      await clean(); await editTask(); await editFile(); await as(student);
      assert.equal(await scalar("select title from homework_assignments"), "Updated task");
      assert.equal(await scalar("select original_name from file_assets where id=$1", [material]), "Updated.pdf");
      await as(otherTeacher); assert.equal(await scalar("select count(*)::int from file_assets"), 0);
    });
  } finally { await db.close(); }
});
