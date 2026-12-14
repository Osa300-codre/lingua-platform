import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

export const materialTypes = ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "image/jpeg", "image/png", "video/mp4"];
export const homeworkTypes = [...materialTypes.filter(type => type !== "video/mp4"), "audio/mpeg", "audio/mp4"];
export const uploadSchema = z.object({
  studentId: z.string().uuid(), bucket: z.enum(["study-materials", "homework-submissions"]),
  name: z.string().min(1).max(255), type: z.string().min(3).max(150), size: z.number().int().positive().max(52_428_800),
});
export type UploadDescriptor = z.infer<typeof uploadSchema> & { path: string };

export async function resolveUploadedFile(form: FormData, supabase: SupabaseClient, bucket: string, studentId: string) {
  if (form.getAll("uploadedAttachment").length > 1) return { file: null, error: "Для замены выберите только один файл." };
  const raw = form.get("uploadedAttachment");
  if (!raw) return { file: null, error: null };
  let input: unknown;
  try { input = JSON.parse(String(raw)); } catch { return { file: null, error: "Не удалось прочитать данные файла." }; }
  const parsed = uploadSchema.extend({ path: z.string().min(3).max(1024) }).safeParse(input);
  if (!parsed.success) return { file: null, error: "Некорректные данные файла." };
  const file = parsed.data;
  const allowed = bucket === "study-materials" ? materialTypes : homeworkTypes;
  if (file.bucket !== bucket || file.studentId !== studentId || !file.path.startsWith(`${studentId}/`) || file.path.includes("..") || !allowed.includes(file.type)) {
    return { file: null, error: "Этот файл нельзя прикрепить к выбранной работе." };
  }
  const { data, error } = await supabase.storage.from(bucket).info(file.path);
  if (error || !data || data.size !== file.size || data.contentType !== file.type) {
    return { file: null, error: "Файл не загружен полностью. Выберите его и повторите отправку." };
  }
  // Never associate the same uploaded object with two assignments/submissions.
  const { data: existing, error: lookupError } = await supabase.from("file_assets").select("id").eq("object_path", file.path).maybeSingle();
  if (lookupError || existing) return { file: null, error: "Файл уже прикреплён. Для повторной отправки выберите его заново." };
  return { file, error: null };
}

export async function resolveUploadedFiles(form: FormData, supabase: SupabaseClient, bucket: string, studentId: string) {
  const files: UploadDescriptor[] = [];
  const paths = new Set<string>();
  for (const raw of form.getAll("uploadedAttachment")) {
    const single = new FormData(); single.set("uploadedAttachment", raw);
    const result = await resolveUploadedFile(single, supabase, bucket, studentId);
    if (result.error) return { files: [], error: result.error };
    if (result.file) {
      if (paths.has(result.file.path)) return { files: [], error: "Один файл указан несколько раз. Выберите файлы заново." };
      paths.add(result.file.path); files.push(result.file);
    }
  }
  return { files, error: null };
}

export function fileAssetValues(file: UploadDescriptor, createdBy: string) {
  return { student_id: file.studentId, bucket: file.bucket, object_path: file.path, original_name: file.name, mime_type: file.type, byte_size: file.size, created_by: createdBy };
}
