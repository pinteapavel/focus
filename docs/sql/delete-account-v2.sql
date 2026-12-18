-- Clockus: "Delete account" deletes every row of the person
-- Run in Supabase › SQL Editor, AFTER privacy-own-rows.sql (step 0 there checks the owner column `user_id`).
-- The page still calls  sb.rpc('delete_my_account')  with the person's own session; the id comes only from auth.uid().
-- One transaction: if any step fails, nothing is deleted.
--
-- What goes, table by table:
--   tasks, user_settings                         deleted here
--   feedback                                     deleted here: the messages sent signed in (user_id) and the ones
--                                                sent with the account's email address (also signed out)
--   friend_profiles, friendships, friend_nudges,
--   rooms, room_invites, plus_members            deleted with the login (on delete cascade, see their files)
--   plus_pending, plus_events                    deleted with the login (trigger plus_forget_user, plus.sql)
--   auth.users, sessions, identities             the login itself

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    uid uuid := auth.uid();
    mail text;
begin
    if uid is null then
        raise exception 'Not signed in' using errcode = '42501';
    end if;
    select email into mail from auth.users where id = uid;

    delete from public.tasks where user_id = uid;
    delete from public.user_settings where user_id = uid;
    delete from public.feedback where user_id = uid or (mail is not null and lower(email) = lower(mail));
    delete from auth.users where id = uid;   -- everything else goes with it (cascade and trigger, see above)
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Check after a test deletion (put the test account's id): every count must be 0
-- select (select count(*) from public.tasks where user_id = '<id>') as tasks,
--        (select count(*) from public.user_settings where user_id = '<id>') as settings,
--        (select count(*) from public.feedback where user_id = '<id>') as feedback,
--        (select count(*) from public.friend_profiles where user_id = '<id>') as friend_profile,
--        (select count(*) from public.friendships where '<id>' in (requester, addressee)) as friendships,
--        (select count(*) from public.rooms where host = '<id>') as rooms,
--        (select count(*) from public.plus_members where user_id = '<id>') as plus;
