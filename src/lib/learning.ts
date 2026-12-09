import type { SupabaseClient } from "@supabase/supabase-js";

export const SKILLS = [
  { key: "grammar", label: "Грамматика" }, { key: "vocabulary", label: "Лексика" },
  { key: "listening", label: "Аудирование" }, { key: "speaking", label: "Говорение" },
] as const;
export const LEVELS = ["A0 · Начальный", "A1 · Beginner", "A2 · Elementary", "B1 · Intermediate", "B2 · Upper-Intermediate", "C1 · Advanced", "C2 · Proficiency"];
export type LearningProfile = { student_id: string; level: string; telegram_url: string; grammar: number | null; vocabulary: number | null; listening: number | null; speaking: number | null };
export type LessonPackage = { id: string; student_id: string; total_lessons: number; paid_amount: number; paid_on: string; used: number };
export type VocabularyEntry = { id: string; student_id: string; word: string; translation: string };
export type LearningGrade = { id: string; student_id: string; title: string; score: number; maximum: number; graded_on: string };
export type ResourceLink = { id: string; student_id: string; title: string; url: string; kind: "link" | "audio" | "video" | "pdf" };
export type LearningData = { ready: boolean; profiles: LearningProfile[]; packages: LessonPackage[]; words: VocabularyEntry[]; grades: LearningGrade[]; links: ResourceLink[] };
export function emptyLearningData(ready = true): LearningData { return { ready, profiles: [], packages: [], words: [], grades: [], links: [] }; }
export function packageBalance(packages: LessonPackage[]) {
  return packages.reduce((sum, item) => ({ total: sum.total + item.total_lessons, remaining: sum.remaining + Math.max(0, item.total_lessons - item.used), paid: sum.paid + item.paid_amount }), { total: 0, remaining: 0, paid: 0 });
}
export const rubles = (value: number) => new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 2 }).format(value);

export async function loadLearningData(supabase: SupabaseClient, studentIds: string[]): Promise<LearningData> {
  if (!studentIds.length) return emptyLearningData();
  const results = await Promise.all([
    supabase.from("learning_profiles").select("*").in("student_id", studentIds),
    supabase.from("lesson_package_balances").select("*").in("student_id", studentIds).order("created_at", { ascending: false }),
    supabase.from("vocabulary_entries").select("*").in("student_id", studentIds).order("created_at", { ascending: false }),
    supabase.from("learning_grades").select("*").in("student_id", studentIds).order("graded_on", { ascending: false }),
    supabase.from("resource_links").select("*").in("student_id", studentIds).order("created_at", { ascending: false }),
  ]);
  // Keep the existing workspace usable until its database migration is applied.
  if (results.some(result => result.error && ["42P01", "42703", "PGRST204", "PGRST205"].includes(result.error.code))) return emptyLearningData(false);
  if (results.some(result => result.error)) throw new Error("Unable to load payments and learning progress");
  const [profiles, packages, words, grades, links] = results.map(result => result.data ?? []);
  return { ready: true, profiles: profiles as LearningProfile[], words: words as VocabularyEntry[], links: links as ResourceLink[],
    packages: packages.map(item => ({ ...item, paid_amount: Number(item.paid_amount), used: Number(item.used) })) as LessonPackage[],
    grades: grades.map(item => ({ ...item, score: Number(item.score), maximum: Number(item.maximum) })) as LearningGrade[] };
}
