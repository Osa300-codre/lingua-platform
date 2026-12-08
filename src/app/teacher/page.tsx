import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import TeacherDashboard, { type TeacherDashboardData } from "./teacher-dashboard";

export const instant = false;

export default async function TeacherPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/");
  }

  const [{ data: profile }, { data: roster }, { data: lessons }, { data: assignments }, { data: conversations }] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
    supabase.from("students").select("id, status").eq("teacher_id", user.id).eq("status", "active"),
    supabase
      .from("lessons")
      .select("id, student_id, title, starts_at, ends_at, state, zoom_url")
      .eq("teacher_id", user.id)
      .order("starts_at"),
    supabase
      .from("homework_assignments")
      .select("id, student_id, title, due_at")
      .eq("teacher_id", user.id)
      .order("created_at", { ascending: false }),
    supabase.from("conversations").select("id, student_id").eq("teacher_id", user.id),
  ]);

  const studentIds = (roster ?? []).map((student) => student.id);
  const assignmentIds = (assignments ?? []).map((assignment) => assignment.id);
  const conversationIds = (conversations ?? []).map((conversation) => conversation.id);
  const [{ data: profiles }, { data: submissions }, { data: messages }] = await Promise.all([
    studentIds.length
      ? supabase.from("profiles").select("id, full_name").in("id", studentIds)
      : Promise.resolve({ data: [] }),
    assignmentIds.length
      ? supabase.from("homework_submissions").select("id, assignment_id, state").in("assignment_id", assignmentIds)
      : Promise.resolve({ data: [] }),
    conversationIds.length
      ? supabase
          .from("messages")
          .select("id, conversation_id, body, created_at, sender_id")
          .in("conversation_id", conversationIds)
          .order("created_at")
          .limit(100)
      : Promise.resolve({ data: [] }),
  ]);

  const profileById = new Map((profiles ?? []).map((studentProfile) => [studentProfile.id, studentProfile.full_name]));
  const submissionByAssignment = new Map((submissions ?? []).map((submission) => [submission.assignment_id, { id: submission.id, state: submission.state }]));
  const data: TeacherDashboardData = {
    profileName: profile?.full_name ?? "Преподаватель",
    students: (roster ?? []).map((student) => ({
      id: student.id,
      name: profileById.get(student.id) ?? "Ученик",
    })),
    lessons: (lessons ?? []).map((lesson) => ({
      id: lesson.id,
      studentId: lesson.student_id,
      title: lesson.title,
      startsAt: lesson.starts_at,
      endsAt: lesson.ends_at,
      state: lesson.state,
      zoomUrl: lesson.zoom_url,
    })),
    assignments: (assignments ?? []).map((assignment) => ({
      id: assignment.id,
      studentId: assignment.student_id,
      title: assignment.title,
      dueAt: assignment.due_at,
      submissionId: submissionByAssignment.get(assignment.id)?.id ?? null,
      submissionState: submissionByAssignment.get(assignment.id)?.state ?? null,
    })),
    conversations: (conversations ?? []).map((conversation) => ({ id: conversation.id, studentId: conversation.student_id })),
    messages: (messages ?? []).map((message) => ({
      id: message.id,
      conversationId: message.conversation_id,
      body: message.body ?? "",
      createdAt: message.created_at,
      incoming: message.sender_id !== user.id,
    })),
  };

  return <TeacherDashboard data={data} />;
}
