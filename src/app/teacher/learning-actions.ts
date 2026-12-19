"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { SKILLS } from "@/lib/learning";

async function teacherClient(studentId?: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (!profile || !["teacher", "admin"].includes(profile.role)) throw new Error("Forbidden");
  if (studentId) {
    const { data: student, error } = await supabase.from("students").select("id, teacher_id").eq("id", studentId).eq("status", "active").maybeSingle();
    if (error || !student || (profile.role !== "admin" && student.teacher_id !== user.id)) throw new Error("Forbidden");
  }
  return supabase;
}
function refresh() { revalidatePath("/teacher"); revalidatePath("/student"); }
const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
});
const numeric = (max: number) => z.preprocess(value => typeof value === "string" && value.trim() ? Number(value.replace(",", ".")) : NaN, z.number().finite().min(0).max(max));
const money = numeric(999_999_999).refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 0.0001);
const packageSchema = z.object({ id: uuid, studentId: uuid, totalLessons: numeric(10000).pipe(z.number().int().min(1)), paidAmount: money, paidOn: date });

export async function saveLessonPackage(form: FormData) {
  const parsed = packageSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Укажите сумму оплаты, целое количество уроков от 1 до 10 000 и дату оплаты." };
  const { id, studentId, totalLessons, paidAmount, paidOn } = parsed.data;
  const supabase = await teacherClient(studentId);
  const values = { student_id: studentId, total_lessons: totalLessons, paid_amount: paidAmount, paid_on: paidOn };
  // A stable form UUID makes retries safe without accidentally creating a second payment.
  if (form.get("editing") === "true") {
    const { data, error } = await supabase.from("lesson_packages").update(values).eq("id", id).eq("student_id", studentId).select("id").maybeSingle();
    if (error || !data) return { error: "Не удалось исправить пакет. Количество не может быть меньше уже проведённых уроков." };
  } else {
    const { error } = await supabase.from("lesson_packages").upsert({ id, ...values }, { onConflict: "id", ignoreDuplicates: true });
    if (error) return { error: "Не удалось сохранить оплату. Проверьте подключение и повторите попытку." };
  }
  refresh(); return { error: null };
}

export async function deleteLessonPackage(form: FormData) {
  const parsed = z.object({ id: uuid, studentId: uuid }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Некорректная запись об оплате." };
  const { id, studentId } = parsed.data;
  const supabase = await teacherClient(studentId);
  const { error } = await supabase.rpc("delete_lesson_package", { target_id: id, owner_student: studentId });
  if (error) return { error: "Не удалось удалить оплату. Обновите страницу и повторите попытку." };
  refresh(); return { error: null };
}

export async function setLessonCompletion(form: FormData) {
  const parsed = z.object({ lessonId: uuid, completed: z.enum(["true", "false"]) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Некорректное занятие." };
  const supabase = await teacherClient();
  const { error } = await supabase.rpc("set_lesson_completion", { target_lesson_id: parsed.data.lessonId, is_completed: parsed.data.completed === "true" });
  if (error) {
    if (error.message.includes("No lesson credits")) return { error: "В пакете не осталось уроков. Сначала добавьте оплату и количество занятий для этого ученика." };
    if (error.message.includes("not started")) return { error: "Нельзя подтвердить урок до его начала." };
    return { error: "Не удалось изменить отметку занятия. Обновите страницу и повторите попытку." };
  }
  refresh(); return { error: null };
}

export async function markLessonNotConducted(form: FormData) {
  const parsed = uuid.safeParse(form.get("lessonId"));
  if (!parsed.success) return { error: "Некорректное занятие." };
  const supabase = await teacherClient();
  const { error } = await supabase.rpc("mark_lesson_not_conducted", { target_lesson_id: parsed.data });
  if (error) {
    if (error.message.includes("not started")) return { error: "Отметить занятие как непроведённое можно только после его начала." };
    return { error: "Не удалось отметить занятие как непроведённое. Обновите страницу и повторите попытку." };
  }
  refresh(); return { error: null };
}

export async function deleteTeacherLesson(form: FormData) {
  const parsed = uuid.safeParse(form.get("lessonId"));
  if (!parsed.success) return { error: "Некорректное занятие." };
  const supabase = await teacherClient();
  const { error } = await supabase.rpc("delete_teacher_lesson", { target_lesson_id: parsed.data });
  if (error) return { error: "Не удалось удалить занятие. Обновите страницу и повторите попытку." };
  refresh(); return { error: null };
}

export async function saveLearningProfile(form: FormData) {
  const fields = Object.fromEntries(form);
  const skills = Object.fromEntries(SKILLS.map(({ key }) => [key, fields[key] === "" || fields[key] == null ? null : fields[key]]));
  const schema = z.object({ studentId: uuid, level: z.string().trim().max(80), telegramUrl: z.string().trim().regex(/^(?:https:\/\/t\.me\/[A-Za-z0-9_]{5,32})?$/),
    grammar: numeric(100).pipe(z.number().int()).nullable(), vocabulary: numeric(100).pipe(z.number().int()).nullable(),
    listening: numeric(100).pipe(z.number().int()).nullable(), speaking: numeric(100).pipe(z.number().int()).nullable() });
  const parsed = schema.safeParse({ ...fields, ...skills });
  if (!parsed.success) return { error: "Проверьте уровень, ссылку https://t.me/username и проценты навыков от 0 до 100." };
  const { studentId, level, telegramUrl, ...values } = parsed.data;
  const supabase = await teacherClient(studentId);
  const { error } = await supabase.from("learning_profiles").upsert({ student_id: studentId, level, telegram_url: telegramUrl, ...values }, { onConflict: "student_id" });
  if (error) return { error: "Не удалось сохранить профиль ученика." };
  refresh(); return { error: null };
}

export async function saveLearningItem(form: FormData) {
  const base = z.object({ id: uuid, studentId: uuid, category: z.enum(["word", "grade", "link"]) }).safeParse(Object.fromEntries(form));
  if (!base.success) return { error: "Проверьте данные записи." };
  const { id, studentId, category } = base.data;
  const input = Object.fromEntries(form);
  const schemas = {
    word: z.object({ word: z.string().trim().min(1).max(120), translation: z.string().trim().min(1).max(300) }),
    grade: z.object({ title: z.string().trim().min(2).max(180), score: numeric(1000), maximum: numeric(1000).pipe(z.number().positive()), graded_on: date }).refine(value => value.score <= value.maximum),
    link: z.object({ title: z.string().trim().min(2).max(180), url: z.string().trim().url().max(2000).refine(value => new URL(value).protocol === "https:"), kind: z.enum(["link", "audio", "video", "pdf"]) }),
  };
  const parsed = schemas[category].safeParse(input);
  if (!parsed.success) return { error: category === "grade" ? "Проверьте оценку: балл должен быть от 0 до максимума, максимум — до 1000." : category === "link" ? "Укажите название и корректную HTTPS-ссылку." : "Введите слово и его перевод." };
  const supabase = await teacherClient(studentId);
  const table = { word: "vocabulary_entries", grade: "learning_grades", link: "resource_links" }[category];
  const values = { student_id: studentId, ...parsed.data };
  if (form.get("editing") === "true") {
    const { data, error } = await supabase.from(table).update(values).eq("id", id).eq("student_id", studentId).select("id").maybeSingle();
    if (error || !data) return { error: "Не удалось изменить запись. Обновите страницу и повторите попытку." };
  } else {
    const { error } = await supabase.from(table).upsert({ id, ...values }, { onConflict: "id", ignoreDuplicates: true });
    if (error) return { error: "Не удалось сохранить запись." };
  }
  refresh(); return { error: null };
}

export async function deleteLearningItem(form: FormData) {
  const parsed = z.object({ id: uuid, studentId: uuid, category: z.enum(["word", "grade", "link"]) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Некорректная запись." };
  const { id, studentId, category } = parsed.data;
  const supabase = await teacherClient(studentId);
  const { error } = await supabase.from({ word: "vocabulary_entries", grade: "learning_grades", link: "resource_links" }[category]).delete().eq("id", id).eq("student_id", studentId);
  if (error) return { error: "Не удалось удалить запись." };
  refresh(); return { error: null };
}
