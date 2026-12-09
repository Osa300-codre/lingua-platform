-- Content edits are atomic; student submissions survive edits to a task or its attachments.
-- Only deleting the whole assignment removes its submitted answers (existing FK cascades).
create table public.file_cleanup_jobs (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null,
  bucket text not null,
  object_path text not null,
  created_at timestamptz not null default now(),
  unique (bucket, object_path)
);
alter table public.file_cleanup_jobs enable row level security;
revoke all on public.file_cleanup_jobs from public, anon, authenticated;
grant select, delete on public.file_cleanup_jobs to service_role;

create function public.queue_removed_file() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' or old.object_path is distinct from new.object_path or old.bucket is distinct from new.bucket then
    insert into public.file_cleanup_jobs(student_id,bucket,object_path)
    values(old.student_id,old.bucket,old.object_path) on conflict(bucket,object_path) do nothing;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;
create trigger queue_removed_file after delete or update of object_path,bucket on public.file_assets
for each row execute function public.queue_removed_file();

-- Internal helper: never trust client-supplied parent IDs, creator, bucket or path.
create function public.study_upload_values(uploaded jsonb, owner_student uuid)
returns public.file_assets language plpgsql security definer set search_path = public as $$
declare result public.file_assets;
begin
  if uploaded->>'studentId' is distinct from owner_student::text
    or uploaded->>'bucket' is distinct from 'study-materials'
    or not coalesce(uploaded->>'path' like owner_student::text || '/%', false)
    or position('..' in uploaded->>'path') > 0
    or char_length(uploaded->>'path') > 1024
    or not coalesce(char_length(trim(uploaded->>'name')) between 1 and 255, false)
    or not coalesce(uploaded->>'type' = any(array['application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','image/jpeg','image/png','video/mp4']), false)
  then raise exception 'Invalid study upload'; end if;
  result.id := gen_random_uuid();
  result.student_id := owner_student;
  result.bucket := 'study-materials';
  result.object_path := uploaded->>'path';
  result.original_name := uploaded->>'name';
  result.mime_type := uploaded->>'type';
  result.byte_size := (uploaded->>'size')::bigint;
  result.created_by := auth.uid();
  result.created_at := now();
  if result.byte_size is null or result.byte_size not between 1 and 52428800 then raise exception 'Invalid file size'; end if;
  return result;
end $$;
revoke all on function public.study_upload_values(jsonb,uuid) from public, anon, authenticated;

create function public.edit_teacher_assignment(target_id uuid, new_title text, new_instructions text, new_due_at timestamptz, uploaded jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare target public.homework_assignments; attachment public.file_assets;
begin
  select * into target from public.homework_assignments where id=target_id for update;
  if not found or not public.can_manage_student(target.student_id)
    or not exists(select 1 from public.students where id=target.student_id and status='active')
  then raise exception 'Not authorized'; end if;
  if not coalesce(char_length(trim(new_title)) between 2 and 180, false)
    or new_instructions is null or char_length(new_instructions) > 10000
  then raise exception 'Invalid assignment'; end if;
  update public.homework_assignments set title=trim(new_title),instructions=new_instructions,due_at=new_due_at where id=target.id;
  if uploaded is not null then
    attachment := public.study_upload_values(uploaded,target.student_id);
    insert into public.file_assets(id,student_id,assignment_id,bucket,object_path,original_name,mime_type,byte_size,created_by)
    values(attachment.id,target.student_id,target.id,attachment.bucket,attachment.object_path,attachment.original_name,attachment.mime_type,attachment.byte_size,auth.uid());
  end if;
end $$;

create function public.delete_teacher_assignment(target_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare target public.homework_assignments;
begin
  select * into target from public.homework_assignments where id=target_id for update;
  if not found or not public.can_manage_student(target.student_id)
    or not exists(select 1 from public.students where id=target.student_id and status='active')
  then raise exception 'Not authorized'; end if;
  delete from public.homework_assignments where id=target.id;
end $$;

create function public.edit_teacher_file(target_id uuid, new_name text, uploaded jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare target public.file_assets; replacement public.file_assets;
begin
  select * into target from public.file_assets where id=target_id for update;
  if not found or target.bucket <> 'study-materials' or target.submission_id is not null
    or not public.can_manage_student(target.student_id)
    or not exists(select 1 from public.students where id=target.student_id and status='active')
  then raise exception 'Not authorized'; end if;
  if not coalesce(char_length(trim(new_name)) between 1 and 255, false) then raise exception 'Invalid file name'; end if;
  if uploaded is null then
    update public.file_assets set original_name=trim(new_name) where id=target.id;
  else
    replacement := public.study_upload_values(uploaded,target.student_id);
    update public.file_assets set original_name=trim(new_name),object_path=replacement.object_path,
      mime_type=replacement.mime_type,byte_size=replacement.byte_size,created_by=auth.uid()
    where id=target.id;
  end if;
end $$;

create function public.delete_teacher_file(target_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare target public.file_assets;
begin
  select * into target from public.file_assets where id=target_id for update;
  if not found or target.bucket <> 'study-materials' or target.submission_id is not null
    or not public.can_manage_student(target.student_id)
    or not exists(select 1 from public.students where id=target.student_id and status='active')
  then raise exception 'Not authorized'; end if;
  delete from public.file_assets where id=target.id;
end $$;

revoke all on function public.edit_teacher_assignment(uuid,text,text,timestamptz,jsonb) from public,anon;
revoke all on function public.delete_teacher_assignment(uuid) from public,anon;
revoke all on function public.edit_teacher_file(uuid,text,jsonb) from public,anon;
revoke all on function public.delete_teacher_file(uuid) from public,anon;
grant execute on function public.edit_teacher_assignment(uuid,text,text,timestamptz,jsonb) to authenticated;
grant execute on function public.delete_teacher_assignment(uuid) to authenticated;
grant execute on function public.edit_teacher_file(uuid,text,jsonb) to authenticated;
grant execute on function public.delete_teacher_file(uuid) to authenticated;
