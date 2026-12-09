import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import StudentDashboard, { type StudentDashboardData } from "./student-dashboard";

export default async function StudentPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect("/");
  }

  const [{ data: profile }, { data: student }] = await Promise.all([
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
    supabase.from("students").select("teacher_id").eq("id", user.id).maybeSingle(),
  ]);

  const [{ data: assignments }, { data: lessons }, { data: conversation }, { data: materials }] = await Promise.all([
    supabase
      .from("homework_assignments")
      .select("id, title, instructions, due_at")
      .eq("student_id", user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("lessons")
      .select("id, title, notes, zoom_url, starts_at, ends_at, state")
      .eq("student_id", user.id)
      .order("starts_at"),
    supabase
      .from("conversations")
      .select("id")
      .eq("student_id", user.id)
      .maybeSingle(),
    supabase
      .from("file_assets")
      .select("id, original_name, mime_type, object_path, bucket, assignment_id")
      .eq("student_id", user.id)
      .eq("bucket", "study-materials")
      .order("created_at", { ascending: false }),
  ]);

  const assignmentIds = (assignments ?? []).map((assignment) => assignment.id);
  const [{ data: submissions }, { data: teacher }, { data: messages }, { data: assignmentAssets }] = await Promise.all([
    assignmentIds.length
      ? supabase
          .from("homework_submissions")
          .select("assignment_id, state")
          .in("assignment_id", assignmentIds)
      : Promise.resolve({ data: [] }),
    student
      ? supabase.from("profiles").select("full_name").eq("id", student.teacher_id).maybeSingle()
      : Promise.resolve({ data: null }),
    conversation
      ? supabase
          .from("messages")
          .select("id, body, created_at, sender_id")
          .eq("conversation_id", conversation.id)
          .order("created_at")
          .limit(50)
      : Promise.resolve({ data: [] }),
    assignmentIds.length
      ? supabase
          .from("file_assets")
          .select("id, assignment_id, original_name, mime_type, object_path, bucket")
          .in("assignment_id", assignmentIds)
          .eq("bucket", "study-materials")
      : Promise.resolve({ data: [] }),
  ]);

  const materialLinks = await Promise.all((materials ?? []).filter((material) => !material.assignment_id).map(async (material) => {
    const { data: signedUrl } = await supabase.storage
      .from(material.bucket)
      .createSignedUrl(material.object_path, 600);

    return {
      id: material.id,
      name: material.original_name,
      mimeType: material.mime_type,
      url: signedUrl?.signedUrl ?? null,
    };
  }));
  const attachmentLinks = await Promise.all((assignmentAssets ?? []).map(async (asset) => {
    const { data: signedUrl } = await supabase.storage
      .from(asset.bucket)
      .createSignedUrl(asset.object_path, 600);

    return {
      id: asset.id,
      assignmentId: asset.assignment_id,
      name: asset.original_name,
      mimeType: asset.mime_type,
      url: signedUrl?.signedUrl ?? null,
    };
  }));

  const submissionByAssignment = new Map((submissions ?? []).map((submission) => [submission.assignment_id, submission.state]));
  const attachmentsByAssignment = new Map<string, typeof attachmentLinks>();
  attachmentLinks.forEach((attachment) => {
    if (!attachment.assignmentId) return;
    const attachments = attachmentsByAssignment.get(attachment.assignmentId) ?? [];
    attachments.push(attachment);
    attachmentsByAssignment.set(attachment.assignmentId, attachments);
  });
  const data: StudentDashboardData = {
    profileName: profile?.full_name ?? "Ученик",
    teacherName: teacher?.full_name ?? "Преподаватель",
    conversationId: conversation?.id ?? null,
    lessons: (lessons ?? []).map((lesson) => ({
      id: lesson.id,
      title: lesson.title,
      notes: lesson.notes,
      zoomUrl: lesson.zoom_url,
      startsAt: lesson.starts_at,
      endsAt: lesson.ends_at,
      state: lesson.state,
    })),
    tasks: (assignments ?? []).map((assignment) => ({
      id: assignment.id,
      title: assignment.title,
      instructions: assignment.instructions,
      dueAt: assignment.due_at,
      state: submissionByAssignment.get(assignment.id) ?? null,
      attachments: attachmentsByAssignment.get(assignment.id) ?? [],
    })),
    messages: (messages ?? []).map((message) => ({
      id: message.id,
      body: message.body ?? "",
      createdAt: message.created_at,
      incoming: message.sender_id !== user.id,
    })),
    materials: materialLinks,
  };

  return <StudentDashboard data={data} />;
}
