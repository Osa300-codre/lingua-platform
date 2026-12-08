create type public.app_role as enum ('admin', 'teacher', 'student');
create type public.lesson_state as enum ('scheduled', 'cancelled', 'completed');
create type public.submission_state as enum ('submitted', 'reviewed', 'needs_revision');
create type public.message_kind as enum ('text', 'voice', 'image', 'video', 'file');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.app_role not null default 'student',
  full_name text not null check (char_length(trim(full_name)) between 2 and 120),
  timezone text not null default 'Europe/Moscow',
  must_change_password boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.students (
  id uuid primary key references public.profiles(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete restrict,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz not null default now()
);

create table public.homework_assignments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(trim(title)) between 2 and 180),
  instructions text not null default '' check (char_length(instructions) <= 10000),
  due_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.homework_submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null unique references public.homework_assignments(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  body text not null default '' check (char_length(body) <= 10000),
  state public.submission_state not null default 'submitted',
  teacher_comment text check (char_length(teacher_comment) <= 10000),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table public.file_assets (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  assignment_id uuid references public.homework_assignments(id) on delete cascade,
  submission_id uuid references public.homework_submissions(id) on delete cascade,
  bucket text not null check (bucket in ('homework-submissions', 'study-materials', 'chat-media')),
  object_path text not null unique check (char_length(object_path) between 3 and 1024),
  original_name text not null check (char_length(original_name) between 1 and 255),
  mime_type text not null check (char_length(mime_type) between 3 and 150),
  byte_size bigint not null check (byte_size > 0 and byte_size <= 104857600),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  check ((assignment_id is null and submission_id is null) or assignment_id is not null)
);

create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(trim(title)) between 2 and 180),
  notes text not null default '' check (char_length(notes) <= 5000),
  zoom_url text check (zoom_url is null or zoom_url ~ '^https://'),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  state public.lesson_state not null default 'scheduled',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table public.lesson_cancellations (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null unique references public.lessons(id) on delete cascade,
  cancelled_by uuid not null references public.profiles(id) on delete restrict,
  reason text not null default '' check (char_length(reason) <= 1000),
  cancelled_at timestamptz not null default now()
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null unique references public.students(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (teacher_id <> student_id)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete restrict,
  body text check (body is null or char_length(body) <= 10000),
  kind public.message_kind not null default 'text',
  created_at timestamptz not null default now(),
  check (body is not null or kind <> 'text')
);

create table public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null unique references public.messages(id) on delete cascade,
  asset_id uuid not null unique references public.file_assets(id) on delete cascade,
  duration_seconds integer check (duration_seconds is null or duration_seconds between 0 and 7200)
);

create index homework_assignments_student_due_idx on public.homework_assignments(student_id, due_at);
create index homework_submissions_student_idx on public.homework_submissions(student_id, submitted_at desc);
create index file_assets_student_idx on public.file_assets(student_id, created_at desc);
create index lessons_student_starts_idx on public.lessons(student_id, starts_at);
create index lessons_teacher_starts_idx on public.lessons(teacher_id, starts_at);
create index messages_conversation_created_idx on public.messages(conversation_id, created_at);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_updated_at before update on public.profiles for each row execute function public.set_updated_at();
create trigger homework_assignments_updated_at before update on public.homework_assignments for each row execute function public.set_updated_at();
create trigger lessons_updated_at before update on public.lessons for each row execute function public.set_updated_at();

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin', 'teacher')
  );
$$;

create or replace function public.can_manage_student(target_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_staff() and (
    exists (select 1 from public.profiles where id = auth.uid() and role = 'admin')
    or exists (select 1 from public.students where id = target_student_id and teacher_id = auth.uid())
  );
$$;

create or replace function public.can_access_conversation(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.conversations
    where id = target_conversation_id
      and (student_id = auth.uid() or teacher_id = auth.uid() or public.can_manage_student(student_id))
  );
$$;

create or replace function public.can_manage_message(target_message_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.messages
    where id = target_message_id and sender_id = auth.uid()
  );
$$;

alter table public.profiles enable row level security;
alter table public.students enable row level security;
alter table public.homework_assignments enable row level security;
alter table public.homework_submissions enable row level security;
alter table public.file_assets enable row level security;
alter table public.lessons enable row level security;
alter table public.lesson_cancellations enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.message_attachments enable row level security;

create policy "profiles: read own or roster" on public.profiles for select to authenticated using (
  id = auth.uid()
  or (role = 'student' and public.can_manage_student(id))
);

create policy "students: read own or roster" on public.students for select to authenticated using (
  id = auth.uid() or public.can_manage_student(id)
);

create policy "assignments: read participant" on public.homework_assignments for select to authenticated using (
  student_id = auth.uid() or public.can_manage_student(student_id)
);
create policy "assignments: teacher creates" on public.homework_assignments for insert to authenticated with check (
  teacher_id = auth.uid() and public.can_manage_student(student_id)
);
create policy "assignments: teacher updates" on public.homework_assignments for update to authenticated using (
  public.can_manage_student(student_id)
) with check (teacher_id = auth.uid() and public.can_manage_student(student_id));
create policy "assignments: teacher deletes" on public.homework_assignments for delete to authenticated using (
  public.can_manage_student(student_id)
);

create policy "submissions: read participant" on public.homework_submissions for select to authenticated using (
  student_id = auth.uid() or public.can_manage_student(student_id)
);
create policy "submissions: student creates own" on public.homework_submissions for insert to authenticated with check (
  student_id = auth.uid()
  and exists (select 1 from public.homework_assignments where id = assignment_id and student_id = auth.uid())
);
create policy "submissions: student replaces own" on public.homework_submissions for update to authenticated using (
  student_id = auth.uid() and state = 'submitted'
) with check (student_id = auth.uid() and state = 'submitted');
create policy "submissions: teacher reviews" on public.homework_submissions for update to authenticated using (
  public.can_manage_student(student_id)
) with check (public.can_manage_student(student_id));

create policy "assets: read participant" on public.file_assets for select to authenticated using (
  student_id = auth.uid() or public.can_manage_student(student_id)
);
create policy "assets: create participant" on public.file_assets for insert to authenticated with check (
  created_by = auth.uid() and (student_id = auth.uid() or public.can_manage_student(student_id))
);
create policy "assets: owner deletes" on public.file_assets for delete to authenticated using (
  created_by = auth.uid()
);

create policy "lessons: read participant" on public.lessons for select to authenticated using (
  student_id = auth.uid() or public.can_manage_student(student_id)
);
create policy "lessons: teacher creates" on public.lessons for insert to authenticated with check (
  teacher_id = auth.uid() and public.can_manage_student(student_id)
);
create policy "lessons: teacher changes" on public.lessons for update to authenticated using (
  public.can_manage_student(student_id)
) with check (teacher_id = auth.uid() and public.can_manage_student(student_id));
create policy "lessons: teacher deletes" on public.lessons for delete to authenticated using (
  public.can_manage_student(student_id)
);
create policy "cancellations: read participant" on public.lesson_cancellations for select to authenticated using (
  exists (select 1 from public.lessons where id = lesson_id and (student_id = auth.uid() or public.can_manage_student(student_id)))
);

create policy "conversations: read participant" on public.conversations for select to authenticated using (
  student_id = auth.uid() or teacher_id = auth.uid() or public.can_manage_student(student_id)
);
create policy "conversations: teacher creates" on public.conversations for insert to authenticated with check (
  teacher_id = auth.uid() and public.can_manage_student(student_id)
);
create policy "messages: read participant" on public.messages for select to authenticated using (
  public.can_access_conversation(conversation_id)
);
create policy "messages: participant sends" on public.messages for insert to authenticated with check (
  sender_id = auth.uid() and public.can_access_conversation(conversation_id)
);
create policy "messages: sender deletes" on public.messages for delete to authenticated using (
  sender_id = auth.uid()
);
create policy "attachments: read participant" on public.message_attachments for select to authenticated using (
  exists (select 1 from public.messages where id = message_id and public.can_access_conversation(conversation_id))
);
create policy "attachments: sender creates" on public.message_attachments for insert to authenticated with check (
  public.can_manage_message(message_id)
);

create or replace function public.cancel_lesson(target_lesson_id uuid, cancellation_reason text default '')
returns public.lessons
language plpgsql
security definer
set search_path = public
as $$
declare
  target_lesson public.lessons;
  caller_role public.app_role;
begin
  select * into target_lesson from public.lessons where id = target_lesson_id for update;
  if not found then
    raise exception 'Lesson not found';
  end if;
  if target_lesson.state <> 'scheduled' or target_lesson.starts_at <= now() then
    raise exception 'This lesson cannot be cancelled';
  end if;
  select role into caller_role from public.profiles where id = auth.uid();
  if caller_role = 'student' then
    if target_lesson.student_id <> auth.uid() or target_lesson.starts_at <= now() + interval '24 hours' then
      raise exception 'Student cancellation is unavailable';
    end if;
  elsif not public.can_manage_student(target_lesson.student_id) then
    raise exception 'Not authorized';
  end if;
  update public.lessons set state = 'cancelled' where id = target_lesson_id returning * into target_lesson;
  insert into public.lesson_cancellations (lesson_id, cancelled_by, reason) values (target_lesson.id, auth.uid(), left(coalesce(cancellation_reason, ''), 1000));
  return target_lesson;
end;
$$;

grant execute on function public.cancel_lesson(uuid, text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('homework-submissions', 'homework-submissions', false, 52428800, array['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png', 'audio/mpeg', 'audio/mp4']),
  ('study-materials', 'study-materials', false, 52428800, array['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/jpeg', 'image/png', 'video/mp4']),
  ('chat-media', 'chat-media', false, 104857600, array['image/jpeg', 'image/png', 'audio/mpeg', 'audio/mp4', 'video/mp4'])
on conflict (id) do nothing;

create policy "storage: study and homework read participant" on storage.objects for select to authenticated using (
  bucket_id in ('homework-submissions', 'study-materials')
  and (storage.foldername(name))[1] is not null
  and (
    ((storage.foldername(name))[1])::uuid = auth.uid()
    or public.can_manage_student(((storage.foldername(name))[1])::uuid)
  )
);
create policy "storage: study and homework upload participant" on storage.objects for insert to authenticated with check (
  bucket_id in ('homework-submissions', 'study-materials')
  and (storage.foldername(name))[1] is not null
  and (
    ((storage.foldername(name))[1])::uuid = auth.uid()
    or public.can_manage_student(((storage.foldername(name))[1])::uuid)
  )
);
create policy "storage: chat read participant" on storage.objects for select to authenticated using (
  bucket_id = 'chat-media' and (storage.foldername(name))[1] is not null and public.can_access_conversation(((storage.foldername(name))[1])::uuid)
);
create policy "storage: chat upload participant" on storage.objects for insert to authenticated with check (
  bucket_id = 'chat-media' and (storage.foldername(name))[1] is not null and public.can_access_conversation(((storage.foldername(name))[1])::uuid)
);
