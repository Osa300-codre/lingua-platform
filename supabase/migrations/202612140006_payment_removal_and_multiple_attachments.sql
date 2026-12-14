-- Remove payment records from both dashboards without erasing completed lessons.
-- Keeping the underlying package preserves its lesson history and foreign keys.
alter table public.lesson_packages add column deleted_at timestamptz;

create or replace view public.lesson_package_balances with (security_invoker = true) as
select p.id, p.student_id, p.total_lessons, p.paid_amount, p.paid_on, p.created_at,
  (select count(*) from public.lessons l where l.package_id = p.id and l.state = 'completed') as used
from public.lesson_packages p where p.deleted_at is null;

drop policy "read participant" on public.lesson_packages;
create policy "read participant" on public.lesson_packages for select to authenticated
using ((student_id = auth.uid() and deleted_at is null) or public.can_manage_student(student_id));

create function public.delete_lesson_package(target_id uuid, owner_student uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage_student(owner_student) then raise exception 'Not authorized'; end if;
  -- Same lock as credit allocation: a deleted package cannot fund a new lesson.
  perform 1 from public.students where id = owner_student and status = 'active' for update;
  if not found then raise exception 'Student is not active'; end if;
  update public.lesson_packages set deleted_at = coalesce(deleted_at, now())
  where id = target_id and student_id = owner_student;
  if not found then raise exception 'Payment not found'; end if;
end $$;
revoke all on function public.delete_lesson_package(uuid,uuid) from public,anon;
grant execute on function public.delete_lesson_package(uuid,uuid) to authenticated;

create or replace function public.account_confirmed_lesson() returns trigger
language plpgsql security definer set search_path = public as $$
declare chosen_package uuid;
begin
  if tg_op = 'UPDATE' then
    if new.student_id <> old.student_id or new.teacher_id <> old.teacher_id then
      raise exception 'Cannot move a lesson between participants';
    end if;
    if new.package_id is distinct from old.package_id or new.completed_at is distinct from old.completed_at then
      raise exception 'Lesson accounting fields are managed automatically';
    end if;
    if new.state = old.state then return new; end if;
  elsif new.package_id is not null or new.completed_at is not null then
    raise exception 'Lesson accounting fields are managed automatically';
  end if;
  if new.state = 'completed' or (tg_op = 'UPDATE' and old.state = 'completed') then
    if not public.can_manage_student(new.student_id) then raise exception 'Not authorized'; end if;
    perform 1 from public.students where id = new.student_id and status = 'active' for update;
    if not found then raise exception 'Student is not active'; end if;
    if new.state = 'completed' then
      if tg_op = 'UPDATE' and old.state <> 'scheduled' then raise exception 'Lesson is not scheduled'; end if;
      if new.starts_at > now() then raise exception 'Lesson has not started'; end if;
      select p.id into chosen_package from public.lesson_packages p
      where p.student_id = new.student_id and p.deleted_at is null and p.total_lessons >
        (select count(*) from public.lessons l where l.package_id = p.id and l.state = 'completed')
      order by p.created_at, p.id limit 1;
      if chosen_package is null then raise exception 'No lesson credits'; end if;
      new.package_id := chosen_package;
      new.completed_at := now();
    else
      if new.state <> 'scheduled' then raise exception 'Undo completion before cancelling'; end if;
      new.package_id := null;
      new.completed_at := null;
    end if;
  end if;
  return new;
end $$;

-- Accept a whole batch atomically when adding files to an existing assignment.
-- Object input remains supported for clients from the previous deployment.
create or replace function public.edit_teacher_assignment(target_id uuid, new_title text, new_instructions text, new_due_at timestamptz, uploaded jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare target public.homework_assignments; attachment public.file_assets; item jsonb;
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
    for item in select value from jsonb_array_elements(case when jsonb_typeof(uploaded) = 'array' then uploaded else jsonb_build_array(uploaded) end) loop
      attachment := public.study_upload_values(item,target.student_id);
      insert into public.file_assets(id,student_id,assignment_id,bucket,object_path,original_name,mime_type,byte_size,created_by)
      values(attachment.id,target.student_id,target.id,attachment.bucket,attachment.object_path,attachment.original_name,attachment.mime_type,attachment.byte_size,auth.uid());
    end loop;
  end if;
end $$;
