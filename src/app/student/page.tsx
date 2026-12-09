import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signAssets } from "@/lib/supabase/files";
import { loadLearningData } from "@/lib/learning";
import StudentDashboard, { type StudentDashboardData } from "./student-dashboard";

export default async function StudentPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");
  const first = await Promise.all([
    supabase.from("profiles").select("full_name, role").eq("id", user.id).maybeSingle(),
    supabase.from("students").select("teacher_id").eq("id", user.id).maybeSingle(),
    supabase.from("homework_assignments").select("id, title, instructions, due_at").eq("student_id", user.id).order("created_at", { ascending: false }),
    supabase.from("lessons").select("id, title, notes, zoom_url, starts_at, ends_at, state").eq("student_id", user.id).order("starts_at"),
    supabase.from("conversations").select("id").eq("student_id", user.id).maybeSingle(),
    supabase.from("file_assets").select("id, student_id, assignment_id, submission_id, original_name, mime_type, object_path, bucket").eq("student_id", user.id).order("created_at", { ascending: false }),
  ]);
  if (first.some(result => result.error)) throw new Error("Unable to load student workspace");
  const [{ data: profile }, { data: student }, { data: assignments }, { data: lessons }, { data: conversation }, { data: assets }] = first;
  if (!profile) redirect("/?error=profile");
  if (profile.role !== "student") redirect("/teacher");
  const assignmentIds = (assignments ?? []).map(assignment => assignment.id);
  const details = await Promise.all([
    assignmentIds.length ? supabase.from("homework_submissions").select("id, assignment_id, state, body").in("assignment_id", assignmentIds) : Promise.resolve({ data: [], error: null }),
    student ? supabase.from("profiles").select("full_name").eq("id", student.teacher_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    conversation ? supabase.from("messages").select("id, body, created_at, sender_id").eq("conversation_id", conversation.id).order("created_at", { ascending: false }).limit(1000) : Promise.resolve({ data: [], error: null }),
  ]);
  if (details.some(result => result.error)) throw new Error("Unable to load learning data");
  const [{ data: submissions }, { data: teacher }, { data: messages }] = details;
  const files = await signAssets(supabase, assets ?? []);
  const submissionByAssignment = new Map((submissions ?? []).map(submission => [submission.assignment_id, submission]));
  const data: StudentDashboardData = {
    learning: await loadLearningData(supabase, [user.id]),
    now: new Date().toISOString(), studentId: user.id, profileName: profile?.full_name ?? "Ученик", teacherName: teacher?.full_name ?? "Преподаватель", conversationId: conversation?.id ?? null,
    lessons: (lessons ?? []).map(lesson => ({ id: lesson.id, title: lesson.title, notes: lesson.notes, zoomUrl: lesson.zoom_url, startsAt: lesson.starts_at, endsAt: lesson.ends_at, state: lesson.state })),
    tasks: (assignments ?? []).map(assignment => {
      const submission = submissionByAssignment.get(assignment.id);
      return { id: assignment.id, title: assignment.title, instructions: assignment.instructions, dueAt: assignment.due_at, state: submission?.state ?? null, body: submission?.body ?? "",
        attachments: files.filter(file => file.assignmentId === assignment.id && !file.submissionId),
        submittedFiles: files.filter(file => Boolean(submission) && file.submissionId === submission!.id),
      };
    }),
    messages: [...(messages ?? [])].reverse().map(message => ({ id: message.id, body: message.body ?? "", createdAt: message.created_at, incoming: message.sender_id !== user.id })),
    materials: files.filter(file => !file.assignmentId && !file.submissionId),
  };
  return <StudentDashboard data={data} />;
}
