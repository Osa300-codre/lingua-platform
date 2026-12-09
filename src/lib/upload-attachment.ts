"use client";

import { prepareFileUpload } from "@/app/file-actions";
import { attachmentMimeType, validateAttachment } from "./presentation";

// Only small metadata crosses the Next.js action boundary. The file travels
// directly to private Storage, avoiding serverless request-size limits.
export async function withUploadedAttachment(
  form: FormData, studentId: string, bucket: "study-materials" | "homework-submissions",
  action: (form: FormData) => Promise<{ error: string | null; warning?: string }>,
) {
  const file = form.get("attachment");
  if (!(file instanceof File) || !file.size) { form.delete("attachment"); return action(form); }
  const issue = validateAttachment(file);
  if (issue) return { error: issue };
  const mimeType = attachmentMimeType(file);
  const prepared = await prepareFileUpload({ studentId, bucket, name: file.name, size: file.size, type: mimeType });
  if (prepared.error || !prepared.upload) return { error: prepared.error ?? "Не удалось подготовить файл." };
  const upload = prepared.upload;
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(upload.url, upload.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = mimeType === file.type ? file : new Blob([file], { type: mimeType });
  const { error } = await client.storage.from(bucket).uploadToSignedUrl(upload.path, upload.token, body, { contentType: mimeType });
  if (error) return { error: "Не удалось загрузить файл. Проверьте соединение и попробуйте ещё раз." };
  form.delete("attachment");
  form.set("uploadedAttachment", JSON.stringify({ studentId, bucket, name: file.name, size: file.size, type: mimeType, path: upload.path }));
  return action(form);
}
