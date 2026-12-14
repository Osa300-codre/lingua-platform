"use server";

import { createClient as createAdminClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getPublicSiteUrl } from "@/lib/site-url";
import { fileAssetValues, resolveUploadedFiles } from "@/lib/supabase/uploads";

const rosterSchema = z.object({
  email: z.string().trim().email().max(320),
});

const assignmentSchema = z.object({
  studentId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  instructions: z.string().trim().max(10_000),
  dueAt: z.string().trim().optional(),
});

const messageSchema = z.object({
  conversationId: z.string().uuid(),
  body: z.string().trim().min(1).max(10_000),
});

const lessonSchema = z.object({
  lessonId: z.string().uuid(),
});

const createLessonSchema = z.object({
  studentId: z.string().uuid(),
  title: z.string().trim().min(2).max(180),
  startsAt: z.string().trim().min(1),
  endsAt: z.string().trim().min(1),
  zoomUrl: z.string().trim().url().max(2_000).optional().or(z.literal("")),
});

const reviewSchema = z.object({
  submissionId: z.string().uuid(),
});

const acceptedMaterialTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
]);

async function getTeacherClient() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || (profile.role !== "teacher" && profile.role !== "admin")) {
    throw new Error("Forbidden");
  }

  return { supabase, user };
}

export async function addStudentToRoster(formData: FormData) {
  const parsed = rosterSchema.safeParse({ email: formData.get("email") });

  if (!parsed.success) {
    return { error: "Введите корректную почту ученика." };
  }

  const { supabase } = await getTeacherClient();
  const { error } = await supabase.rpc("add_student_to_roster", { target_email: parsed.data.email });

  if (error) {
    return { error: "Не удалось добавить ученика. Проверьте, что его аккаунт уже создан." };
  }

  revalidatePath("/teacher");
  return { error: null };
}

export async function removeStudentFromRoster(formData: FormData) {
  const parsed = z.string().uuid().safeParse(formData.get("studentId"));
  if (!parsed.success) {
    return { error: "Выберите ученика для удаления из списка." };
  }

  const { user } = await getTeacherClient();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) {
    return { error: "Удаление из списка пока не настроено. Обратитесь к администратору." };
  }

  const admin = createAdminClient(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  // There is no client-side UPDATE policy on students. Restrict this privileged
  // update to the signed-in teacher's own roster; never delete the student row.
  const { data, error } = await admin
    .from("students")
    .update({ status: "archived" })
    .eq("id", parsed.data)
    .eq("teacher_id", user.id)
    .eq("status", "active")
    .select("id")
    .maybeSingle();

  if (error) {
    return { error: "Не удалось удалить ученика из списка. Попробуйте ещё раз." };
  }
  if (!data) {
    return { error: "Ученик уже удалён из списка или не относится к вашим ученикам." };
  }

  revalidatePath("/teacher");
  return { error: null };
}

export async function inviteStudent(formData: FormData) {
  const parsed = rosterSchema.safeParse({ email: formData.get("email") });

  if (!parsed.success) {
    return { error: "Введите корректную почту ученика." };
  }

  let siteUrl: string;
  try { siteUrl = getPublicSiteUrl(); } catch { return { error: "Укажите публичный HTTPS-адрес сайта в переменной SITE_URL.", link: null }; }
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!siteUrl || !serviceRoleKey) {
    return { error: "Приглашения пока не настроены." };
  }

  let redirectTo: string;
  try {
    redirectTo = new URL("/auth/callback", siteUrl).toString();
  } catch {
    return { error: "Неверно указан адрес сайта для приглашений." };
  }

  const { supabase } = await getTeacherClient();
  const admin = createAdminClient(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(parsed.data.email, { redirectTo });

  if (inviteError) {
    return { error: "Не удалось отправить приглашение. Возможно, у ученика уже есть аккаунт." };
  }

  const { error: rosterError } = await supabase.rpc("add_student_to_roster", { target_email: parsed.data.email });
  if (rosterError) {
    return { error: "Приглашение отправлено, но ученика не удалось добавить в список." };
  }

  revalidatePath("/teacher");
  return { error: null };
}

export async function createStudentInviteLink(formData: FormData) {
  const parsed = rosterSchema.safeParse({ email: formData.get("email") });

  if (!parsed.success) {
    return { error: "Введите корректную почту ученика.", link: null };
  }

  let siteUrl: string;
  try { siteUrl = getPublicSiteUrl(); } catch { return { error: "Укажите публичный HTTPS-адрес сайта в переменной SITE_URL.", link: null }; }
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!siteUrl || !serviceRoleKey) {
    return { error: "Создание ссылок пока не настроено.", link: null };
  }

  let redirectTo: string;
  try {
    redirectTo = new URL("/auth/callback", siteUrl).toString();
  } catch {
    return { error: "Неверно указан адрес сайта для приглашений.", link: null };
  }

  const { supabase, user } = await getTeacherClient();
  if (parsed.data.email.toLowerCase() === user.email?.toLowerCase()) {
    return { error: "Укажите почту ученика, а не преподавателя.", link: null };
  }
  const admin = createAdminClient(process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // The RPC both checks the student's role and restores an existing roster entry.
  // Only its explicit "account not found" result permits creating a new account.
  const existing = await supabase.rpc("add_student_to_roster", { target_email: parsed.data.email });
  if (existing.error && existing.error.message !== "Student account not found") {
    return { error: "Не удалось добавить ученика. Проверьте, что это почта ученика, а не преподавателя, и попробуйте ещё раз.", link: null };
  }
  let type: "invite" | "recovery" = "invite";
  if (!existing.error) {
    if (!existing.data?.id) {
      return { error: "Не удалось проверить аккаунт ученика. Попробуйте ещё раз.", link: null };
    }
    const account = await admin.auth.admin.getUserById(existing.data.id);
    if (account.error || !account.data.user) {
      return { error: "Не удалось проверить аккаунт ученика. Попробуйте ещё раз.", link: null };
    }
    // A confirmed account cannot accept another invite. Issue a fresh recovery
    // link instead, without resetting the password or sending an unsolicited email.
    if (account.data.user.email_confirmed_at) type = "recovery";
  }
  const { data, error: inviteError } = await admin.auth.admin.generateLink({
    type,
    email: parsed.data.email,
    options: { redirectTo },
  });

  if (inviteError || !data.properties?.hashed_token || !data.user?.id) {
    revalidatePath("/teacher");
    return { error: "Не удалось создать ссылку для входа. Попробуйте ещё раз; существующий аккаунт ученика сохранён.", link: null };
  }

  if (existing.error) {
    const { error: rosterError } = await supabase.rpc("add_student_to_roster", { target_email: parsed.data.email });
    if (rosterError) {
      return { error: "Аккаунт создан, но ученика не удалось добавить в список. Нажмите «Добавить существующий».", link: null };
    }
  }

  const link = new URL("/auth/callback", siteUrl);
  link.searchParams.set("token_hash", data.properties.hashed_token);
  link.searchParams.set("type", type);
  link.searchParams.set("student_id", data.user.id);
  revalidatePath("/teacher");
  return { error: null, link: link.toString() };
}

export async function createAssignment(formData: FormData) {
  const parsed = assignmentSchema.safeParse({
    studentId: formData.get("studentId"),
    title: formData.get("title"),
    instructions: formData.get("instructions") ?? "",
    dueAt: formData.get("dueAt") || undefined,
  });
  const attachment = formData.get("attachment");
  const file = typeof attachment === "string" ? null : attachment;

  if (!parsed.success || (parsed.data.dueAt && Number.isNaN(new Date(parsed.data.dueAt).getTime()))) {
    return { error: "Проверьте данные задания." };
  }
  if (file && file.size > 0 && (!acceptedMaterialTypes.has(file.type) || file.size > 52_428_800)) {
    return { error: "Прикрепите PDF, документ, изображение или видео до 50 МБ." };
  }

  const { supabase, user } = await getTeacherClient();
  const uploaded = await resolveUploadedFiles(formData, supabase, "study-materials", parsed.data.studentId);
  if (uploaded.error) return { error: uploaded.error };
  const { data: assignment, error } = await supabase
    .from("homework_assignments")
    .insert({
      student_id: parsed.data.studentId,
      teacher_id: user.id,
      title: parsed.data.title,
      instructions: parsed.data.instructions,
      due_at: parsed.data.dueAt ? new Date(parsed.data.dueAt).toISOString() : null,
    })
    .select("id")
    .single();

  if (error || !assignment) {
    return { error: "Не удалось создать задание." };
  }

  if (uploaded.files.length) {
    const { error: assetError } = await supabase.from("file_assets").insert(uploaded.files.map(file => ({ ...fileAssetValues(file, user.id), assignment_id: assignment.id })));
    if (assetError) return { error: "Задание создано, но прикрепить файлы не удалось. Добавьте их через редактирование задания." };
  }
  if (file && file.size > 0) {
    const safeName = file.name.replace(/[^\p{L}\p{N}._-]/gu, "_").slice(-120) || "assignment";
    const objectPath = `${parsed.data.studentId}/${assignment.id}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await supabase.storage
      .from("study-materials")
      .upload(objectPath, file, { contentType: file.type, upsert: false });

    if (uploadError) {
      return { error: "Задание создано, но файл не удалось загрузить." };
    }

    const { error: assetError } = await supabase.from("file_assets").insert({
      student_id: parsed.data.studentId,
      assignment_id: assignment.id,
      bucket: "study-materials",
      object_path: objectPath,
      original_name: file.name.slice(0, 255),
      mime_type: file.type,
      byte_size: file.size,
      created_by: user.id,
    });

    if (assetError) {
      await supabase.storage.from("study-materials").remove([objectPath]);
      return { error: "Задание создано, но файл не удалось сохранить." };
    }
  }

  revalidatePath("/teacher");
  revalidatePath("/student");
  return { error: null };
}

export async function sendTeacherMessage(formData: FormData) {
  const parsed = messageSchema.safeParse({
    conversationId: formData.get("conversationId"),
    body: formData.get("body"),
  });

  if (!parsed.success) {
    return { error: "Введите сообщение." };
  }

  const { supabase, user } = await getTeacherClient();
  const { error } = await supabase.from("messages").insert({
    conversation_id: parsed.data.conversationId,
    sender_id: user.id,
    body: parsed.data.body,
    kind: "text",
  });

  if (error) {
    return { error: "Не удалось отправить сообщение." };
  }

  revalidatePath("/teacher");
  return { error: null };
}

export async function cancelTeacherLesson(formData: FormData) {
  const parsed = lessonSchema.safeParse({ lessonId: formData.get("lessonId") });

  if (!parsed.success) {
    return { error: "Некорректное занятие." };
  }

  const { supabase } = await getTeacherClient();
  const { error } = await supabase.rpc("cancel_lesson", {
    target_lesson_id: parsed.data.lessonId,
    cancellation_reason: "",
  });

  if (error) {
    return { error: "Не удалось отменить занятие." };
  }

  revalidatePath("/teacher");
  return { error: null };
}

export async function createLesson(formData: FormData) {
  const parsed = createLessonSchema.safeParse({
    studentId: formData.get("studentId"),
    title: formData.get("title"),
    startsAt: formData.get("startsAt"),
    endsAt: formData.get("endsAt"),
    zoomUrl: formData.get("zoomUrl") || "",
  });

  const startsAt = parsed.success ? new Date(parsed.data.startsAt) : null;
  const endsAt = parsed.success ? new Date(parsed.data.endsAt) : null;
  if (!parsed.success || !startsAt || !endsAt || Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
    return { error: "Проверьте дату, время и данные занятия." };
  }

  const { supabase, user } = await getTeacherClient();
  const { error } = await supabase.from("lessons").insert({
    student_id: parsed.data.studentId,
    teacher_id: user.id,
    title: parsed.data.title,
    starts_at: startsAt.toISOString(),
    ends_at: endsAt.toISOString(),
    zoom_url: parsed.data.zoomUrl || null,
  });

  if (error) {
    return { error: "Не удалось создать занятие." };
  }

  revalidatePath("/teacher");
  revalidatePath("/student");
  return { error: null };
}

export async function reviewHomework(formData: FormData) {
  const parsed = reviewSchema.safeParse({ submissionId: formData.get("submissionId") });

  if (!parsed.success) {
    return { error: "Некорректная работа." };
  }

  const { supabase } = await getTeacherClient();
  const { error } = await supabase
    .from("homework_submissions")
    .update({ state: "reviewed", reviewed_at: new Date().toISOString() })
    .eq("id", parsed.data.submissionId);

  if (error) {
    return { error: "Не удалось отметить работу как проверенную." };
  }

  revalidatePath("/teacher");
  revalidatePath("/student");
  return { error: null };
}

export async function uploadStudyMaterial(formData: FormData) {
  const studentId = z.string().uuid().safeParse(formData.get("studentId"));
  const attachment = formData.get("attachment");
  const file = typeof attachment === "string" ? null : attachment;

  if (!studentId.success) return { error: "Выберите ученика." };
  const { supabase, user } = await getTeacherClient();
  const uploaded = await resolveUploadedFiles(formData, supabase, "study-materials", studentId.data);
  if (uploaded.error) return { error: uploaded.error };
  if (uploaded.files.length) {
    const { error } = await supabase.from("file_assets").insert(uploaded.files.map(file => fileAssetValues(file, user.id)));
    if (error) return { error: "Не удалось сохранить материал. Попробуйте загрузить его ещё раз." };
    revalidatePath("/teacher");
    revalidatePath("/student");
    return { error: null };
  }
  if (!file || file.size === 0 || !acceptedMaterialTypes.has(file.type) || file.size > 52_428_800) {
    return { error: "Выберите поддерживаемый файл до 50 МБ." };
  }
  const safeName = file.name.replace(/[^\p{L}\p{N}._-]/gu, "_").slice(-120) || "material";
  const objectPath = `${studentId.data}/${crypto.randomUUID()}-${safeName}`;
  const { error: uploadError } = await supabase.storage
    .from("study-materials")
    .upload(objectPath, file, { contentType: file.type, upsert: false });

  if (uploadError) {
    return { error: "Не удалось загрузить материал." };
  }

  const { error: assetError } = await supabase.from("file_assets").insert({
    student_id: studentId.data,
    bucket: "study-materials",
    object_path: objectPath,
    original_name: file.name.slice(0, 255),
    mime_type: file.type,
    byte_size: file.size,
    created_by: user.id,
  });

  if (assetError) {
    await supabase.storage.from("study-materials").remove([objectPath]);
    return { error: "Не удалось сохранить материал." };
  }

  revalidatePath("/student");
  return { error: null };
}
