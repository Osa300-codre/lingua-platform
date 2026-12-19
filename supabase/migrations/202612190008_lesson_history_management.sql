-- Hiding a lesson from the timetable must not refund a genuinely taught lesson.
-- Keep archived rows in the accounting source, including student-visible balance
-- aggregates (security_invoker). Both timetable queries filter deleted_at instead
-- of changing SELECT RLS, which would silently undercount a student's used credits.
alter table public.lessons add column deleted_at timestamptz;

-- Deletion goes through the scoped, idempotent archival RPC below, never a hard
-- DELETE that would erase completed-lesson usage from package balances.
drop policy "lessons: teacher deletes" on public.lessons;

create or replace function public.account_confirmed_lesson() returns trigger
language plpgsql security definer set search_path = public as $$
declare chosen_package uuid;
begin
  if tg_op = 'UPDATE' then
    if old.deleted_at is not null then raise exception 'Lesson is deleted'; end if;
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
  if new.state = 'not_conducted' and new.starts_at > now() then
    raise exception 'Lesson has not started';
  end if;
  if new.state = 'completed' or (tg_op = 'UPDATE' and old.state = 'completed') then
    if not public.can_manage_student(new.student_id) then raise exception 'Not authorized'; end if;
    perform 1 from public.students where id = new.student_id and status = 'active' for update;
    if not found then raise exception 'Student is not active'; end if;
    if new.state = 'completed' then
      if tg_op = 'UPDATE' and old.state not in ('scheduled', 'not_conducted') then
        raise exception 'Lesson is not scheduled';
      end if;
      if new.starts_at > now() then raise exception 'Lesson has not started'; end if;
      select p.id into chosen_package from public.lesson_packages p
      where p.student_id = new.student_id and p.deleted_at is null and p.total_lessons >
        (select count(*) from public.lessons l where l.package_id = p.id and l.state = 'completed')
      order by p.created_at, p.id limit 1;
      if chosen_package is null then raise exception 'No lesson credits'; end if;
      new.package_id := chosen_package;
      new.completed_at := now();
    else
      if new.state not in ('scheduled', 'not_conducted') then
        raise exception 'Undo completion before cancelling';
      end if;
      new.package_id := null;
      new.completed_at := null;
    end if;
  end if;
  return new;
end $$;

create or replace function public.set_lesson_completion(target_lesson_id uuid, is_completed boolean)
returns void language plpgsql security definer set search_path = public as $$
declare target_lesson public.lessons;
begin
  select * into target_lesson from public.lessons where id = target_lesson_id for update;
  if not found or not public.can_manage_student(target_lesson.student_id) then
    raise exception 'Not authorized';
  end if;
  if target_lesson.deleted_at is not null then raise exception 'Lesson is deleted'; end if;
  if is_completed is null or target_lesson.state = 'cancelled' then
    raise exception 'Lesson is not scheduled';
  end if;
  update public.lessons
  set state = case when is_completed then 'completed'::public.lesson_state else 'scheduled'::public.lesson_state end
  where id = target_lesson_id
    and ((is_completed and state in ('scheduled', 'not_conducted')) or (not is_completed and state = 'completed'));
end $$;

create function public.mark_lesson_not_conducted(target_lesson_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare target_lesson public.lessons;
begin
  select * into target_lesson from public.lessons where id = target_lesson_id for update;
  if not found or not public.can_manage_student(target_lesson.student_id) then
    raise exception 'Not authorized';
  end if;
  if target_lesson.deleted_at is not null then raise exception 'Lesson is deleted'; end if;
  perform 1 from public.students where id = target_lesson.student_id and status = 'active' for update;
  if not found then raise exception 'Student is not active'; end if;
  if target_lesson.starts_at > now() then raise exception 'Lesson has not started'; end if;
  if target_lesson.state = 'not_conducted' then return; end if;
  if target_lesson.state not in ('scheduled', 'completed') then
    raise exception 'Lesson is cancelled';
  end if;
  -- The accounting trigger clears package_id/completed_at in the same update.
  update public.lessons set state = 'not_conducted' where id = target_lesson_id;
end $$;
revoke all on function public.mark_lesson_not_conducted(uuid) from public, anon;
grant execute on function public.mark_lesson_not_conducted(uuid) to authenticated;

create function public.delete_teacher_lesson(target_lesson_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare target_lesson public.lessons;
begin
  select * into target_lesson from public.lessons where id = target_lesson_id for update;
  if not found or not public.can_manage_student(target_lesson.student_id) then
    raise exception 'Not authorized';
  end if;
  perform 1 from public.students where id = target_lesson.student_id and status = 'active' for update;
  if not found then raise exception 'Student is not active'; end if;
  if target_lesson.deleted_at is not null then return; end if;
  update public.lessons set deleted_at = now() where id = target_lesson_id;
end $$;
revoke all on function public.delete_teacher_lesson(uuid) from public, anon;
grant execute on function public.delete_teacher_lesson(uuid) to authenticated;
