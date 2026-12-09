"use server";

import { createClient } from "@/lib/supabase/server";
import { getSupabaseServerConfig } from "@/lib/supabase/server-config";
import { homeworkTypes, materialTypes, uploadSchema } from "@/lib/supabase/uploads";

export async function prepareFileUpload(input: unknown) {
  const parsed = uploadSchema.safeParse(input);
  if (!parsed.success) return { error: "Выберите поддерживаемый файл до 50 МБ.", upload: null };
  const file = parsed.data;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Войдите в кабинет заново.", upload: null };
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (file.bucket === "homework-submissions") {
    if (profile?.role !== "student" || file.studentId !== user.id || !homeworkTypes.includes(file.type)) return { error: "Этот файл нельзя отправить.", upload: null };
  } else {
    if (!profile || !["teacher", "admin"].includes(profile.role) || !materialTypes.includes(file.type)) return { error: "Этот формат материала не поддерживается.", upload: null };
    const { data: student } = await supabase.from("students").select("id").eq("id", file.studentId).eq("teacher_id", user.id).eq("status", "active").maybeSingle();
    if (!student) return { error: "Ученик не найден в вашем списке.", upload: null };
  }
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-120) || "file";
  const path = `${file.studentId}/${crypto.randomUUID()}-${safeName}`;
  const { data, error } = await supabase.storage.from(file.bucket).createSignedUploadUrl(path);
  if (error || !data) return { error: "Не удалось подготовить загрузку. Попробуйте ещё раз.", upload: null };
  const { url, publishableKey } = getSupabaseServerConfig();
  return { error: null, upload: { ...file, path, token: data.token, url, publishableKey } };
}
