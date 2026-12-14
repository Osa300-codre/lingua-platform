"use client";

import { prepareFileUpload } from "@/app/file-actions";
import { attachmentMimeType, validateAttachment } from "./presentation";

// Only small metadata crosses the Next.js action boundary. The file travels
// directly to private Storage, avoiding serverless request-size limits.
export async function withUploadedAttachment(
  form: FormData, studentId: string, bucket: "study-materials" | "homework-submissions",
  action: (form: FormData) => Promise<{ error: string | null; warning?: string }>,
) {
  const files = form.getAll("attachment").filter((value): value is File => value instanceof File && Boolean(value.name));
  // Validate the whole selection before uploading anything. Files travel one at
  // a time so a large selection does not overwhelm a phone's connection/memory.
  for (const file of files) {
    const issue = validateAttachment(file);
    if (issue) return { error: `${file.name}: ${issue}` };
  }
  const descriptors = [];
  for (const file of files) {
    const mimeType = attachmentMimeType(file);
    const prepared = await prepareFileUpload({ studentId, bucket, name: file.name, size: file.size, type: mimeType });
    if (prepared.error || !prepared.upload) return { error: `${file.name}: ${prepared.error ?? "Не удалось подготовить файл."}` };
    const upload = prepared.upload;
    const { createClient } = await import("@supabase/supabase-js");
    const client = createClient(upload.url, upload.publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = mimeType === file.type ? file : new Blob([file], { type: mimeType });
    const { error } = await client.storage.from(bucket).uploadToSignedUrl(upload.path, upload.token, body, { contentType: mimeType });
    if (error) return { error: `${file.name}: не удалось загрузить файл. Проверьте соединение и повторите отправку.` };
    descriptors.push({ studentId, bucket, name: file.name, size: file.size, type: mimeType, path: upload.path });
  }
  form.delete("attachment");
  form.delete("uploadedAttachment");
  for (const descriptor of descriptors) form.append("uploadedAttachment", JSON.stringify(descriptor));
  return action(form);
}
