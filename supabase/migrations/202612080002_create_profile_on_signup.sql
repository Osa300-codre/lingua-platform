create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  candidate_name text := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(split_part(new.email, '@', 1)), ''),
    'Новый пользователь'
  );
begin
  insert into public.profiles (id, role, full_name)
  values (
    new.id,
    'student',
    case
      when char_length(candidate_name) between 2 and 120 then candidate_name
      else 'Новый пользователь'
    end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
