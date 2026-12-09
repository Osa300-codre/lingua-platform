import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { signAssets } from "@/lib/supabase/files";
import { loadLearningData } from "@/lib/learning";
import TeacherDashboard, { type TeacherDashboardData } from "./teacher-dashboard";

export default async function TeacherPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");
  const results = await Promise.all([
    supabase.from("profiles").select("full_name, role").eq("id", user.id).maybeSingle(),
    supabase.from("students").select("id, status").eq("teacher_id", user.id).eq("status", "active"),
    supabase.from("lessons").select("id, student_id, title, starts_at, ends_at, state, zoom_url").eq("teacher_id", user.id).order("starts_at"),
    supabase.from("homework_assignments").select("id, student_id, title, instructions, due_at").eq("teacher_id", user.id).order("created_at", { ascending: false }),
    supabase.from("conversations").select("id, student_id").eq("teacher_id", user.id),
  ]);
  if (results.some(result => result.error)) throw new Error("Unable to load teacher workspace");
  const [{ data: profile }, { data: roster }, { data: allLessons }, { data: allAssignments }, { data: allConversations }] = results;
  if (!profile) redirect("/?error=profile");
  if (profile.role !== "teacher" && profile.role !== "admin") redirect("/student");
  const studentIds = (roster ?? []).map(student => student.id);
  const activeIds = new Set(studentIds);
  const lessons = (allLessons ?? []).filter(lesson => activeIds.has(lesson.student_id));
  const assignments = (allAssignments ?? []).filter(assignment => activeIds.has(assignment.student_id));
  const conversations = (allConversations ?? []).filter(conversation => activeIds.has(conversation.student_id));
  const assignmentIds = assignments.map(assignment => assignment.id);
  const conversationIds = conversations.map(conversation => conversation.id);
  const details = await Promise.all([
    studentIds.length ? supabase.from("profiles").select("id, full_name").in("id", studentIds) : Promise.resolve({ data: [], error: null }),
    assignmentIds.length ? supabase.from("homework_submissions").select("id, assignment_id, state, body").in("assignment_id", assignmentIds) : Promise.resolve({ data: [], error: null }),
    conversationIds.length ? supabase.from("messages").select("id, conversation_id, body, created_at, sender_id").in("conversation_id", conversationIds).order("created_at", { ascending: false }).limit(1000) : Promise.resolve({ data: [], error: null }),
    studentIds.length ? supabase.from("file_assets").select("id, student_id, assignment_id, submission_id, original_name, mime_type, object_path, bucket").in("student_id", studentIds).order("created_at", { ascending: false }) : Promise.resolve({ data: [], error: null }),
  ]);
  if (details.some(result => result.error)) throw new Error("Unable to load learning data");
  const [{ data: profiles }, { data: submissions }, { data: messages }, { data: assets }] = details;
  const files = await signAssets(supabase, assets ?? []);
  const profileById = new Map((profiles ?? []).map(student => [student.id, student.full_name]));
  const submissionByAssignment = new Map((submissions ?? []).map(submission => [submission.assignment_id, submission]));
  const data: TeacherDashboardData = {
    learning: await loadLearningData(supabase, studentIds),
    now: new Date().toISOString(), profileName: profile?.full_name ?? "Преподаватель",
    students: (roster ?? []).map(student => ({ id: student.id, name: profileById.get(student.id) ?? "Ученик" })),
    lessons: lessons.map(lesson => ({ id: lesson.id, studentId: lesson.student_id, title: lesson.title, startsAt: lesson.starts_at, endsAt: lesson.ends_at, state: lesson.state, zoomUrl: lesson.zoom_url })),
    assignments: assignments.map(assignment => {
      const submission = submissionByAssignment.get(assignment.id);
      return { id: assignment.id, studentId: assignment.student_id, title: assignment.title, instructions: assignment.instructions, dueAt: assignment.due_at,
        submissionId: submission?.id ?? null, submissionState: submission?.state ?? null, submissionBody: submission?.body ?? null,
        attachments: files.filter(file => file.assignmentId === assignment.id && !file.submissionId),
        submissionFiles: files.filter(file => Boolean(submission) && file.submissionId === submission!.id),
      };
    }),
    materials: files.filter(file => !file.assignmentId && !file.submissionId),
    conversations: conversations.map(conversation => ({ id: conversation.id, studentId: conversation.student_id })),
    messages: [...(messages ?? [])].reverse().map(message => ({ id: message.id, conversationId: message.conversation_id, body: message.body ?? "", createdAt: message.created_at, incoming: message.sender_id !== user.id })),
  };
  return <TeacherDashboard data={data} />;
}
