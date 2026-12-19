-- Keep the enum change in its own transaction before using the new status.
alter type public.lesson_state add value if not exists 'not_conducted';
