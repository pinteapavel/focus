-- Clockus: Focus together, rooms and invites (js/features/rooms.js, boards "Invite a friend to focus together" and "Focus room")
-- Rooms need an account: only signed in people may open a room, see who is in it, or use its channel.
-- Run this in Supabase › SQL Editor, AFTER docs/sql/friends.sql. Safe to run more than once.
--
-- What is stored: only a room's code, its host and when it was last used. Who is inside, their names and their
-- timers travel live over Realtime Presence on the channel "room:<code>" and are never saved.
-- A room ends when nobody has been in it for 2 minutes (the people inside "ping" it every minute); rooms unused
-- for 24 hours are deleted the next time anyone creates a room, so no scheduled job is needed.
-- The room channel is a private Realtime channel: only signed in people pass the policies at the end, while the room is live.
-- Run it as a whole: SQL Editor runs it in one go, so if one line fails nothing is half-made; fix and run again.

-- ---------- 1. Rooms ----------
create table if not exists public.rooms (
    code text primary key check (code ~ '^[a-z0-9]{8}$'),
    host uuid not null references auth.users (id) on delete cascade,
    created_at timestamptz not null default now(),
    last_active timestamptz not null default now()
);
create index if not exists rooms_host on public.rooms (host, created_at);
alter table public.rooms enable row level security;

-- Only the host may read their own rows directly; everyone else learns about a room through room_info(code)
drop policy if exists "rooms: host reads own" on public.rooms;
create policy "rooms: host reads own" on public.rooms
    for select to authenticated using (host = auth.uid());
revoke all on public.rooms from anon, authenticated;
grant select on public.rooms to authenticated;

-- ---------- 2. Invites from a friend (they last 10 minutes) ----------
create table if not exists public.room_invites (
    id bigint generated always as identity primary key,
    from_id uuid not null references auth.users (id) on delete cascade,
    to_id uuid not null references auth.users (id) on delete cascade,
    room text not null references public.rooms (code) on delete cascade,
    dismissed boolean not null default false,
    created_at timestamptz not null default now()
);
create index if not exists room_invites_to on public.room_invites (to_id, created_at);
create index if not exists room_invites_from on public.room_invites (from_id, created_at);
alter table public.room_invites enable row level security;

drop policy if exists "room invites: mine" on public.room_invites;
create policy "room invites: mine" on public.room_invites
    for select to authenticated using (auth.uid() in (from_id, to_id));
drop policy if exists "room invites: dismiss" on public.room_invites;
create policy "room invites: dismiss" on public.room_invites
    for update to authenticated using (to_id = auth.uid()) with check (to_id = auth.uid());
revoke all on public.room_invites from anon, authenticated;
grant select on public.room_invites to authenticated;
grant update (dismissed) on public.room_invites to authenticated;

-- A new invite reaches the friend at once (Realtime sends only rows they may read)
do $$ begin
    alter publication supabase_realtime add table public.room_invites;
exception when duplicate_object then null; end $$;

-- ---------- 3. Functions ----------
-- Start a room (signed in only). If you already host a room that is still in use, you get that one back.
-- Returns the code, or 'limit' after 10 new rooms in a day.
create or replace function public.create_room()
returns text language plpgsql security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
    c text;
    tries int := 0;
begin
    if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
    delete from public.rooms where last_active < now() - interval '24 hours';   -- the cleanup
    select code into c from public.rooms where host = me and last_active > now() - interval '2 minutes'
    order by last_active desc limit 1;
    if c is not null then
        update public.rooms set last_active = now() where code = c;
        return c;
    end if;
    if (select count(*) from public.rooms where host = me and created_at > now() - interval '1 day') >= 10 then return 'limit'; end if;
    loop
        c := (select string_agg(substr('abcdefghijklmnopqrstuvwxyz0123456789', 1 + floor(random() * 36)::int, 1), '')
              from generate_series(1, 8));
        begin
            insert into public.rooms (code, host) values (c, me);
            return c;
        exception when unique_violation then
            tries := tries + 1;
            if tries > 10 then raise; end if;
        end;
    end loop;
end $$;

-- Any signed in person with the code: does the room exist, and is it still going?
create or replace function public.room_info(p_code text)
returns jsonb language sql security definer set search_path = '' stable as $$
    select coalesce(
        (select jsonb_build_object('exists', true, 'ended', r.last_active < now() - interval '2 minutes')
         from public.rooms r where r.code = lower(trim(coalesce(p_code, '')))),
        jsonb_build_object('exists', false, 'ended', true));
$$;

-- The people inside keep the room going (every minute). An ended room is not brought back.
create or replace function public.room_ping(p_code text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
    update public.rooms set last_active = now()
    where code = lower(trim(coalesce(p_code, ''))) and last_active > now() - interval '2 minutes';
    return found;
end $$;

-- Invite a friend into a room. Returns: sent, waiting (already invited in the last 10 minutes), not_friends,
-- ended, limit (more than 30 invites in a day)
create or replace function public.invite_to_room(p_friend uuid, p_room text)
returns text language plpgsql security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
    c text := lower(trim(coalesce(p_room, '')));
begin
    if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
    if not exists (select 1 from public.friendships where status = 'accepted'
                   and least(requester, addressee) = least(me, p_friend) and greatest(requester, addressee) = greatest(me, p_friend)) then
        return 'not_friends';
    end if;
    if not exists (select 1 from public.rooms where code = c and last_active > now() - interval '2 minutes') then return 'ended'; end if;
    if exists (select 1 from public.room_invites where from_id = me and to_id = p_friend and room = c
               and created_at > now() - interval '10 minutes') then return 'waiting'; end if;
    if (select count(*) from public.room_invites where from_id = me and created_at > now() - interval '1 day') >= 30 then return 'limit'; end if;
    delete from public.room_invites where created_at < now() - interval '1 day';
    insert into public.room_invites (from_id, to_id, room) values (me, p_friend, c);
    return 'sent';
end $$;

-- Invites to you from the last 10 minutes that you have not answered, with who sent them
create or replace function public.my_room_invites()
returns jsonb language plpgsql security definer set search_path = '' stable as $$
declare
    me uuid := auth.uid();
begin
    if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
    return (select coalesce(jsonb_agg(jsonb_build_object(
                'id', i.id, 'from', i.from_id, 'room', i.room, 'at', i.created_at,
                'name', coalesce(p.name, ''), 'photo', p.photo, 'accent', p.accent) order by i.created_at), '[]'::jsonb)
            from public.room_invites i left join public.friend_profiles p on p.user_id = i.from_id
            where i.to_id = me and not i.dismissed and i.created_at > now() - interval '10 minutes');
end $$;

revoke all on function public.create_room() from public, anon;
revoke all on function public.room_info(text) from public, anon;
revoke all on function public.room_ping(text) from public, anon;
revoke all on function public.invite_to_room(uuid, text) from public, anon;
revoke all on function public.my_room_invites() from public, anon;
grant execute on function public.create_room() to authenticated;
grant execute on function public.room_info(text) to authenticated;
grant execute on function public.room_ping(text) to authenticated;
grant execute on function public.invite_to_room(uuid, text) to authenticated;
grant execute on function public.my_room_invites() to authenticated;

-- ---------- 4. Realtime: the room channels "room:<code>" ----------
-- The app opens room channels as public channels , and your project allows them, so these
-- policies are not needed today. They make the same rule explicit and keep rooms working if you ever turn on
-- "private channels only" in Realtime › Settings: any signed in person with the code may listen and send presence / reactions,
-- only while the room is still going. The check goes through a function, because only the host can read public.rooms.
create or replace function public.room_is_live(p_topic text)
returns boolean language sql security definer set search_path = '' stable as $$
    select exists (select 1 from public.rooms r
                   where 'room:' || r.code = p_topic and r.last_active > now() - interval '2 minutes');
$$;
revoke all on function public.room_is_live(text) from public, anon;
grant execute on function public.room_is_live(text) to authenticated;

drop policy if exists "room channels: listen" on realtime.messages;
create policy "room channels: listen" on realtime.messages
    for select to authenticated using (
        realtime.messages.extension in ('presence', 'broadcast')
        and realtime.topic() like 'room:%'
        and public.room_is_live(realtime.topic())
    );
drop policy if exists "room channels: send" on realtime.messages;
create policy "room channels: send" on realtime.messages
    for insert to authenticated with check (
        realtime.messages.extension in ('presence', 'broadcast')
        and realtime.topic() like 'room:%'
        and public.room_is_live(realtime.topic())
    );

-- Invites need no channel policy: they arrive as row changes of room_invites (added to supabase_realtime above),
-- and Realtime sends each person only the rows the "room invites: mine" policy lets them read.

-- A project where the old version (with guests) ran: anon keeps nothing. Safe if it never had it.
revoke execute on function public.room_info(text) from anon;
revoke execute on function public.room_ping(text) from anon;
revoke execute on function public.room_is_live(text) from anon;

-- The app opens room channels as PRIVATE channels (js/features/rooms.js), so the two policies above decide who may
-- listen and send. Turn on "private channels only" in Realtime › Settings so public ones cannot be used instead.
