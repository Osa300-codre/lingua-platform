-- Manual payment records; lesson credits are derived from confirmed lessons.
-- Existing completed lessons are deliberately NOT charged retroactively.
create table public.lesson_packages (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  total_lessons integer not null check (total_lessons between 1 and 10000),
  paid_amount numeric(12,2) not null check (paid_amount between 0 and 999999999),
  paid_on date not null default current_date,
  created_at timestamptz not null default now()
);
alter table public.lessons add column package_id uuid references public.lesson_packages(id) on delete restrict;
alter table public.lessons add column completed_at timestamptz;
create index lesson_packages_student_idx on public.lesson_packages(student_id, created_at);
create index lessons_package_idx on public.lessons(package_id) where package_id is not null;

create table public.learning_profiles (
  student_id uuid primary key references public.students(id) on delete cascade,
  level text not null default '' check (char_length(level) <= 80),
  telegram_url text not null default '' check (telegram_url = '' or telegram_url ~ '^https://t\.me/[A-Za-z0-9_]{5,32}$'),
  grammar integer check (grammar between 0 and 100),
  vocabulary integer check (vocabulary between 0 and 100),
  listening integer check (listening between 0 and 100),
  speaking integer check (speaking between 0 and 100)
);
create table public.vocabulary_entries (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  word text not null check (char_length(trim(word)) between 1 and 120),
  translation text not null check (char_length(trim(translation)) between 1 and 300),
  created_at timestamptz not null default now()
);
create table public.learning_grades (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 180),
  score numeric(6,2) not null check (score >= 0),
  maximum numeric(6,2) not null check (maximum > 0 and maximum <= 1000 and score <= maximum),
  graded_on date not null default current_date,
  created_at timestamptz not null default now()
);
create table public.resource_links (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 180),
  url text not null check (char_length(url) <= 2000 and url ~ '^https://'),
  kind text not null check (kind in ('link', 'audio', 'video', 'pdf')),
  created_at timestamptz not null default now()
);

-- Every new table is private: a student reads only their own data; only the
-- assigned teacher/admin can write. Students cannot change paid amounts/skills.
do $$
declare t text;
begin
  foreach t in array array['lesson_packages','learning_profiles','vocabulary_entries','learning_grades','resource_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "read participant" on public.%I for select to authenticated using (student_id = auth.uid() or public.can_manage_student(student_id))', t);
    execute format('create policy "teacher inserts" on public.%I for insert to authenticated with check (public.can_manage_student(student_id))', t);
    execute format('create policy "teacher updates" on public.%I for update to authenticated using (public.can_manage_student(student_id)) with check (public.can_manage_student(student_id))', t);
    if t in ('vocabulary_entries','learning_grades','resource_links') then
      execute format('create policy "teacher deletes" on public.%I for delete to authenticated using (public.can_manage_student(student_id))', t);
    end if;
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;
grant delete on public.vocabulary_entries, public.learning_grades, public.resource_links to authenticated;

-- Aggregate on the database side: REST row limits must never undercount usage.
-- security_invoker preserves the underlying student/teacher RLS policies.
create view public.lesson_package_balances with (security_invoker = true) as
select p.*, (select count(*) from public.lessons l where l.package_id = p.id and l.state = 'completed') as used
from public.lesson_packages p;
grant select on public.lesson_package_balances to authenticated;

-- One student-row lock serializes credit allocation across concurrent lessons.
-- The trigger also protects direct REST updates, not just the UI/RPC path.
create function public.account_confirmed_lesson() returns trigger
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
      where p.student_id = new.student_id and p.total_lessons >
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
create trigger account_confirmed_lesson before insert or update on public.lessons
for each row execute function public.account_confirmed_lesson();

create function public.protect_lesson_package() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.id <> old.id or new.student_id <> old.student_id or new.created_at <> old.created_at then
    raise exception 'Cannot move a payment';
  end if;
  perform 1 from public.students where id = new.student_id for update;
  if new.total_lessons < (select count(*) from public.lessons where package_id = old.id and state = 'completed') then
    raise exception 'Package smaller than confirmed lessons';
  end if;
  return new;
end $$;
create trigger protect_lesson_package before update on public.lesson_packages
for each row execute function public.protect_lesson_package();

create function public.set_lesson_completion(target_lesson_id uuid, is_completed boolean)
returns void language plpgsql security definer set search_path = public as $$
declare target_lesson public.lessons;
begin
  select * into target_lesson from public.lessons where id = target_lesson_id for update;
  if not found or not public.can_manage_student(target_lesson.student_id) then
    raise exception 'Not authorized';
  end if;
  if is_completed is null or target_lesson.state = 'cancelled' then
    raise exception 'Lesson is not scheduled';
  end if;
  update public.lessons set state = case when is_completed then 'completed'::public.lesson_state else 'scheduled'::public.lesson_state end
  where id = target_lesson_id and state = case when is_completed then 'scheduled'::public.lesson_state else 'completed'::public.lesson_state end;
end $$;
revoke all on function public.set_lesson_completion(uuid, boolean) from public, anon;
grant execute on function public.set_lesson_completion(uuid, boolean) to authenticated;
