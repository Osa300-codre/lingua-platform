"use server";

import { createClient as createAdminClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { resolveUploadedFile, resolveUploadedFiles } from "@/lib/supabase/uploads";

const identity = z.object({ id: z.string().uuid(), studentId: z.string().uuid() });
const assignmentSchema = identity.extend({
  title: z.string().trim().min(2).max(180), instructions: z.string().max(10_000),
  dueAt: z.string().datetime({ offset: true }).nullable(),
});
const fileSchema = identity.extend({ name: z.string().trim().min(1).max(255) });

async function contentContext(studentId: string, id: string, table: "homework_assignments" | "file_assets") {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  const { data: profile, error: profileError } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profileError || !profile || !["teacher", "admin"].includes(profile.role)) throw new Error("Forbidden");
  const { data: student, error: studentError } = await supabase.from("students").select("teacher_id").eq("id", studentId).eq("status", "active").maybeSingle();
  if (studentError || !student || (profile.role !== "admin" && student.teacher_id !== user.id)) throw new Error("Forbidden");
  const { data: target, error } = await supabase.from(table).select("*").eq("id", id).eq("student_id", studentId).maybeSingle();
  if (error || !target || (table === "file_assets" && (target.bucket !== "study-materials" || target.submission_id))) throw new Error("Forbidden");
  return supabase;
}

// Metadata changes commit before physical deletion. Failed Storage operations
// remain in a private durable queue and are retried on the next content action.
async function cleanRemovedFiles(studentId: string): Promise<string | undefined> {
  const warning = "Старые файлы пока не удалось очистить в хранилище. Повторим очистку при следующем изменении материалов.";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return warning;
  try {
    const admin = createAdminClient(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: jobs, error } = await admin.from("file_cleanup_jobs").select("id,bucket,object_path").eq("student_id", studentId).order("created_at").limit(100);
    if (error) return warning;
    for (const job of jobs ?? []) {
      if (!["study-materials", "homework-submissions"].includes(job.bucket) || !job.object_path.startsWith(`${studentId}/`) || job.object_path.includes("..")) return warning;
      // Never remove an object that has been reattached in another request.
      const active = await admin.from("file_assets").select("id").eq("bucket", job.bucket).eq("object_path", job.object_path).maybeSingle();
      if (active.error) return warning;
      if (!active.data) {
        const removed = await admin.storage.from(job.bucket).remove([job.object_path]);
        if (removed.error) return warning;
      }
      const deleted = await admin.from("file_cleanup_jobs").delete().eq("id", job.id).eq("student_id", studentId);
      if (deleted.error) return warning;
    }
  } catch { return warning; }
}
async function finished(studentId: string) {
  const warning = await cleanRemovedFiles(studentId);
  revalidatePath("/teacher"); revalidatePath("/student");
  return { error: null, ...(warning ? { warning } : {}) };
}

export async function updateAssignment(form: FormData) {
  const parsed = assignmentSchema.safeParse({ ...Object.fromEntries(form), instructions: form.get("instructions") ?? "", dueAt: form.get("dueAt") || null });
  if (!parsed.success) return { error: "Проверьте название, описание и срок сдачи задания." };
  const { id, studentId, title, instructions, dueAt } = parsed.data;
  const supabase = await contentContext(studentId, id, "homework_assignments");
  const upload = await resolveUploadedFiles(form, supabase, "study-materials", studentId);
  if (upload.error) return { error: upload.error };
  const { error } = await supabase.rpc("edit_teacher_assignment", { target_id: id, new_title: title, new_instructions: instructions, new_due_at: dueAt, uploaded: upload.files.length ? upload.files : null });
  if (error) return { error: "Не удалось изменить задание. Изменения не сохранены. Повторите попытку." };
  return finished(studentId);
}
export async function deleteAssignment(form: FormData) {
  const parsed = identity.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Некорректное задание." };
  const { id, studentId } = parsed.data;
  const supabase = await contentContext(studentId, id, "homework_assignments");
  const { error } = await supabase.rpc("delete_teacher_assignment", { target_id: id });
  if (error) return { error: "Не удалось удалить задание. Оно сохранено. Повторите попытку." };
  return finished(studentId);
}
export async function updateStudyFile(form: FormData) {
  const parsed = fileSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Укажите название материала от 1 до 255 символов." };
  const { id, studentId, name } = parsed.data;
  const supabase = await contentContext(studentId, id, "file_assets");
  const upload = await resolveUploadedFile(form, supabase, "study-materials", studentId);
  if (upload.error) return { error: upload.error };
  const { error } = await supabase.rpc("edit_teacher_file", { target_id: id, new_name: name, uploaded: upload.file });
  if (error) return { error: "Не удалось изменить материал. Прежний файл сохранён. Повторите попытку." };
  return finished(studentId);
}
export async function deleteStudyFile(form: FormData) {
  const parsed = identity.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Некорректный материал." };
  const { id, studentId } = parsed.data;
  const supabase = await contentContext(studentId, id, "file_assets");
  const { error } = await supabase.rpc("delete_teacher_file", { target_id: id });
  if (error) return { error: "Не удалось удалить материал. Он сохранён. Повторите попытку." };
  return finished(studentId);
}
