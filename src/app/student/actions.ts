"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { fileAssetValues, resolveUploadedFiles } from "@/lib/supabase/uploads";

const messageSchema = z.object({
  conversationId: z.string().uuid(),
  body: z.string().trim().min(1).max(10_000),
});

const lessonSchema = z.object({
  lessonId: z.string().uuid(),
});

const submissionSchema = z.object({
  assignmentId: z.string().uuid(),
  body: z.string().trim().max(10_000),
});

const acceptedFileTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
  "image/webp",
  "audio/mpeg",
  "audio/mp4",
]);

async function getAuthenticatedClient() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("Unauthorized");
  }

  return { supabase, user };
}

export async function sendStudentMessage(formData: FormData) {
  const parsed = messageSchema.safeParse({
    conversationId: formData.get("conversationId"),
    body: formData.get("body"),
  });

  if (!parsed.success) {
    return { error: "Введите сообщение." };
  }

  const { supabase, user } = await getAuthenticatedClient();
  const { error } = await supabase.from("messages").insert({
    conversation_id: parsed.data.conversationId,
    sender_id: user.id,
    body: parsed.data.body,
    kind: "text",
  });

  if (error) {
    return { error: "Не удалось отправить сообщение." };
  }

  revalidatePath("/student");
  return { error: null };
}

export async function cancelStudentLesson(formData: FormData) {
  const parsed = lessonSchema.safeParse({ lessonId: formData.get("lessonId") });

  if (!parsed.success) {
    return { error: "Некорректное занятие." };
  }

  const { supabase } = await getAuthenticatedClient();
  const { error } = await supabase.rpc("cancel_lesson", {
    target_lesson_id: parsed.data.lessonId,
    cancellation_reason: "",
  });

  if (error) {
    return { error: "Это занятие уже нельзя отменить." };
  }

  revalidatePath("/student");
  return { error: null };
}

export async function submitHomework(formData: FormData) {
  const parsed = submissionSchema.safeParse({
    assignmentId: formData.get("assignmentId"),
    body: formData.get("body"),
  });

  if (!parsed.success) {
    return { error: "Проверьте ответ к заданию." };
  }

  const attachment = formData.get("attachment");
  const file = typeof attachment === "string" ? null : attachment;

  if (file && file.size > 0 && (!acceptedFileTypes.has(file.type) || file.size > 52_428_800)) {
    return { error: "Файл должен быть поддерживаемого формата и не больше 50 МБ." };
  }

  const { supabase, user } = await getAuthenticatedClient();
  const uploaded = await resolveUploadedFiles(formData, supabase, "homework-submissions", user.id);
  if (uploaded.error) return { error: uploaded.error };
  if (!parsed.data.body && !uploaded.files.length && (!file || file.size === 0)) {
    return { error: "Добавьте ответ или прикрепите файл." };
  }
  const { data: existingSubmission } = await supabase
    .from("homework_submissions")
    .select("id")
    .eq("assignment_id", parsed.data.assignmentId)
    .maybeSingle();

  const { data: submission, error: submissionError } = existingSubmission
    ? await supabase
        .from("homework_submissions")
        .update({ body: parsed.data.body, state: "submitted", submitted_at: new Date().toISOString() })
        .eq("id", existingSubmission.id)
        .select("id")
        .single()
    : await supabase
        .from("homework_submissions")
        .insert({ assignment_id: parsed.data.assignmentId, student_id: user.id, body: parsed.data.body })
        .select("id")
        .single();

  if (submissionError || !submission) {
    return { error: "Не удалось сохранить работу." };
  }
  if (uploaded.files.length) {
    const { error: assetError } = await supabase.from("file_assets").insert(uploaded.files.map(file => ({ ...fileAssetValues(file, user.id), assignment_id: parsed.data.assignmentId, submission_id: submission.id })));
    if (assetError) return { error: "Ответ сохранён, но прикрепить файлы не удалось. Выберите файлы и отправьте ответ повторно." };
  }

  if (file && file.size > 0) {
    const safeName = file.name.replace(/[^\p{L}\p{N}._-]/gu, "_").slice(-120) || "attachment";
    const objectPath = `${user.id}/${parsed.data.assignmentId}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await supabase.storage
      .from("homework-submissions")
      .upload(objectPath, file, { contentType: file.type, upsert: false });

    if (uploadError) {
      return { error: "Работа сохранена, но файл не удалось загрузить." };
    }

    const { error: assetError } = await supabase.from("file_assets").insert({
      student_id: user.id,
      assignment_id: parsed.data.assignmentId,
      submission_id: submission.id,
      bucket: "homework-submissions",
      object_path: objectPath,
      original_name: file.name.slice(0, 255),
      mime_type: file.type,
      byte_size: file.size,
      created_by: user.id,
    });

    if (assetError) {
      await supabase.storage.from("homework-submissions").remove([objectPath]);
      return { error: "Файл не удалось сохранить." };
    }
  }

  revalidatePath("/student");
  return { error: null };
}
