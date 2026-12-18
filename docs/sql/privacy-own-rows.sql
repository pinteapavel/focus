-- Clockus: each person can read and change only their own rows (Row Level Security on every table)
-- Run in Supabase › SQL Editor, AFTER friends.sql, rooms-account-only.sql, feedback.sql and plus.sql. Safe to run again.
-- Run it as a whole: the SQL Editor runs it in one transaction, so if one line fails nothing is half-made.
--
-- New here: tasks and user_settings had no SQL in this repository, so their rules were unknown.
-- The other tables already had RLS in their own files; step 3 only switches it on again, in case it was turned off.

-- ---------- STEP 0 (look first): the owner column of tasks and user_settings ----------
-- Everything below assumes it is `user_id` (uuid) in both tables. If it has another name, stop and change it below.
select table_name, column_name, data_type, column_default
from information_schema.columns
where table_schema = 'public' and table_name in ('tasks', 'user_settings')
order by table_name, ordinal_position;

-- ---------- 1. tasks ----------
alter table public.tasks alter column user_id set default auth.uid();   -- the app never sends it
alter table public.tasks enable row level security;
do $$ declare p record; begin   -- start from a clean slate: drop the rules made earlier in the dashboard
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'tasks' loop
        execute format('drop policy %I on public.tasks', p.policyname);
    end loop;
end $$;
create policy "tasks: own rows, read" on public.tasks
    for select to authenticated using (user_id = auth.uid());
create policy "tasks: own rows, add" on public.tasks
    for insert to authenticated with check (user_id = auth.uid());
create policy "tasks: own rows, change" on public.tasks
    for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "tasks: own rows, delete" on public.tasks
    for delete to authenticated using (user_id = auth.uid());
revoke all on public.tasks from anon;

-- ---------- 2. user_settings ----------
alter table public.user_settings alter column user_id set default auth.uid();
alter table public.user_settings enable row level security;
do $$ declare p record; begin
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'user_settings' loop
        execute format('drop policy %I on public.user_settings', p.policyname);
    end loop;
end $$;
create policy "settings: own row, read" on public.user_settings
    for select to authenticated using (user_id = auth.uid());
create policy "settings: own row, add" on public.user_settings
    for insert to authenticated with check (user_id = auth.uid());
create policy "settings: own row, change" on public.user_settings
    for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "settings: own row, delete" on public.user_settings
    for delete to authenticated using (user_id = auth.uid());
revoke all on public.user_settings from anon;

-- ---------- 3. The other tables: RLS on (their rules are in their own files) ----------
alter table public.friend_profiles enable row level security;   -- friends.sql: own row; friends only via my_friends()
alter table public.friendships     enable row level security;   -- friends.sql: the two people
alter table public.friend_nudges   enable row level security;   -- friends.sql: the two people
alter table public.rooms           enable row level security;   -- rooms-account-only.sql: the host
alter table public.room_invites    enable row level security;   -- rooms-account-only.sql: the two people
alter table public.plus_members    enable row level security;   -- plus.sql: own row, read only
alter table public.plus_pending    enable row level security;   -- plus.sql: no rules on purpose, only its functions
alter table public.plus_events     enable row level security;   -- plus.sql: no rules on purpose, service role only

-- feedback: anyone (also without an account) may only ADD a message; nobody reads, changes or deletes it from the page
alter table public.feedback enable row level security;
drop policy if exists "feedback: anyone can add" on public.feedback;
create policy "feedback: anyone can add" on public.feedback
    for insert to anon, authenticated with check (user_id is null or user_id = auth.uid());
revoke all on public.feedback from anon, authenticated;
grant insert (type, message, email, user_id, page) on public.feedback to anon, authenticated;

-- ---------- 4. Check: every public table, whether RLS is on, and how many rules it has ----------
-- Expected: rls_on = true everywhere; plus_pending and plus_events have 0 rules on purpose.
select c.relname as table_name, c.relrowsecurity as rls_on,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as rules
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by rls_on, table_name;
