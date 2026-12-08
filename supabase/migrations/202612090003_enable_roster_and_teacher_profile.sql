drop policy "profiles: read own or roster" on public.profiles;

create policy "profiles: read own, roster or teacher" on public.profiles
for select to authenticated using (
  id = auth.uid()
  or (role = 'student' and public.can_manage_student(id))
  or (
    role in ('teacher', 'admin')
    and exists (
      select 1
      from public.students
      where students.id = auth.uid()
        and students.teacher_id = profiles.id
    )
  )
);

create or replace function public.add_student_to_roster(target_email text)
returns public.students
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  student_user_id uuid;
  student_record public.students;
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'teacher'
  ) then
    raise exception 'Only teachers can add students';
  end if;

  select id into student_user_id
  from auth.users
  where lower(email) = lower(trim(target_email));

  if student_user_id is null then
    raise exception 'Student account not found';
  end if;

  if not exists (
    select 1 from public.profiles
    where id = student_user_id and role = 'student'
  ) then
    raise exception 'The account is not a student';
  end if;

  insert into public.students (id, teacher_id)
  values (student_user_id, auth.uid())
  on conflict (id) do update
    set teacher_id = excluded.teacher_id,
        status = 'active'
  returning * into student_record;

  insert into public.conversations (teacher_id, student_id)
  values (auth.uid(), student_user_id)
  on conflict (student_id) do update
    set teacher_id = excluded.teacher_id;

  return student_record;
end;
$$;

grant execute on function public.add_student_to_roster(text) to authenticated;
