-- Clockus: Friends, in the profile (js/features/friends.js, board "Friends, in the profile")
-- Run this once in Supabase › SQL Editor. Safe to run again.
--
-- Friends only by code or link: nobody can be found by name or email. Requests are never automatic.
-- Everything a friend may see goes through the function my_friends(), which hides what each person switched off.
-- The tables can only be read for your own rows; every change goes through the functions below (security definer),
-- which take your id from your session (auth.uid()), never from the page.
--
-- Live status: each person's channel is "friend:<id>:<presence_key>". The key is a secret only you (your own row) and
-- your accepted friends who may see your status (through my_friends()) can learn, and it changes when a friend is
-- removed. So even a public channel with the same name cannot be guessed, and the private channel is checked by the
-- Realtime policies at the end. Rooms (rooms-account-only.sql) use other channels and are not affected.
--
-- After running it, also check in Supabase:
--   Realtime › Settings: Realtime Authorization works with private channels (the app uses private: true).
-- Deleting an account (delete-account-v2.sql) removes all of this too (on delete cascade).

-- ---------- 1. Who you are to friends: your code, name, picture, privacy switches, and the stats you share ----------
create table if not exists public.friend_profiles (
    user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
    friend_code text not null unique,                -- PAVEL-7K2Q
    name text not null default '',
    photo text,                                      -- the Google photo (https) or null: the initial is shown
    banner text,                                     -- the profile banner (profile.js)
    accent text,                                     -- the accent colour, for the initial and the accent banner
    allow_requests boolean not null default true,    -- "Friend requests"
    share_status boolean not null default true,      -- "My status"
    share_task boolean not null default false,       -- "What I'm working on" (sent only in the live status)
    share_hours boolean not null default true,       -- "My focus hours"
    day text,                                        -- the sharer's own date for the numbers below (YYYY-MM-DD)
    today_ms bigint,
    week_ms bigint,
    streak int,
    map jsonb,                                       -- minutes per day for the last 12 weeks, from a Monday
    presence_key text not null default replace(gen_random_uuid()::text, '-', ''),   -- the secret part of your status channel
    last_seen timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
-- An earlier version of this file called the column `code`: rename it, so running this again is safe
do $$ begin
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friend_profiles' and column_name = 'code')
       and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'friend_profiles' and column_name = 'friend_code') then
        alter table public.friend_profiles rename column code to friend_code;
    end if;
end $$;
-- An earlier version had no presence_key: add it (every existing row gets its own random key)
alter table public.friend_profiles add column if not exists presence_key text not null default replace(gen_random_uuid()::text, '-', '');
alter table public.friend_profiles enable row level security;

drop policy if exists "own friend profile: read" on public.friend_profiles;
create policy "own friend profile: read" on public.friend_profiles
    for select to authenticated using (user_id = auth.uid());
drop policy if exists "own friend profile: update" on public.friend_profiles;
create policy "own friend profile: update" on public.friend_profiles
    for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- The row is created by friend_setup() (it makes the friend_code); the page may change everything except the friend_code
-- and the presence_key (you can read your own key, never set it)
revoke all on public.friend_profiles from anon, authenticated;
grant select on public.friend_profiles to authenticated;
grant update (name, photo, banner, accent, allow_requests, share_status, share_task, share_hours,
              day, today_ms, week_ms, streak, map, last_seen, updated_at) on public.friend_profiles to authenticated;

-- ---------- 2. Friendships: a request (pending) or friends (accepted) ----------
create table if not exists public.friendships (
    id bigint generated always as identity primary key,
    requester uuid not null references auth.users (id) on delete cascade,
    addressee uuid not null references auth.users (id) on delete cascade,
    status text not null default 'pending' check (status in ('pending', 'accepted')),
    created_at timestamptz not null default now(),
    check (requester <> addressee)
);
create unique index if not exists friendships_pair on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index if not exists friendships_addressee on public.friendships (addressee);
alter table public.friendships enable row level security;

drop policy if exists "friendships: my rows" on public.friendships;
create policy "friendships: my rows" on public.friendships
    for select to authenticated using (auth.uid() in (requester, addressee));
revoke all on public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;

-- ---------- 3. Nudges: one per friend per day ----------
create table if not exists public.friend_nudges (
    id bigint generated always as identity primary key,
    from_id uuid not null references auth.users (id) on delete cascade,
    to_id uuid not null references auth.users (id) on delete cascade,
    day date not null default current_date,
    seen boolean not null default false,
    created_at timestamptz not null default now(),
    unique (from_id, to_id, day)
);
alter table public.friend_nudges enable row level security;

drop policy if exists "nudges: mine" on public.friend_nudges;
create policy "nudges: mine" on public.friend_nudges
    for select to authenticated using (auth.uid() in (from_id, to_id));
drop policy if exists "nudges: mark seen" on public.friend_nudges;
create policy "nudges: mark seen" on public.friend_nudges
    for update to authenticated using (to_id = auth.uid()) with check (to_id = auth.uid());
revoke all on public.friend_nudges from anon, authenticated;
grant select on public.friend_nudges to authenticated;
grant update (seen) on public.friend_nudges to authenticated;

-- Live updates in the page (a new request, a nudge): Realtime sends only rows the person may read (RLS above)
do $$ begin
    alter publication supabase_realtime add table public.friendships;
exception when duplicate_object then null; end $$;
do $$ begin
    alter publication supabase_realtime add table public.friend_nudges;
exception when duplicate_object then null; end $$;

-- ---------- 4. The functions the page calls ----------
-- Your friend code: made once (NAME-XXXX, four letters or digits that are easy to read), then always the same
create or replace function public.friend_setup(p_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
    c text;
    base text;
    tries int := 0;
begin
    if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
    select friend_code into c from public.friend_profiles where user_id = me;
    if c is not null then return c; end if;
    base := left(upper(regexp_replace(coalesce(p_name, ''), '[^A-Za-z]', '', 'g')), 6);
    if base = '' then base := 'FRIEND'; end if;
    loop
        c := base || '-' || (select string_agg(substr('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random() * 32)::int, 1), '')
                             from generate_series(1, 4));
        begin
            insert into public.friend_profiles (user_id, friend_code, name) values (me, c, left(coalesce(p_name, ''), 40));
            return c;
        exception when unique_violation then
            select friend_code into c from public.friend_profiles where user_id = me;   -- made meanwhile in another tab
            if c is not null then return c; end if;
            tries := tries + 1;
            if tries > 20 then raise; end if;
        end;
    end loop;
end $$;

-- Send a request by code. Returns: sent, accepted (they had asked you already), exists, self, not_found,
-- closed (they switched requests off), full (you have 50), their_full (they have 50), limit (20 requests today)
create or replace function public.send_friend_request(p_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
    other uuid;
    allow boolean;
begin
    if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
    select user_id, allow_requests into other, allow from public.friend_profiles where friend_code = upper(trim(coalesce(p_code, '')));
    if other is null then return 'not_found'; end if;
    if other = me then return 'self'; end if;
    if exists (select 1 from public.friendships
               where least(requester, addressee) = least(me, other) and greatest(requester, addressee) = greatest(me, other)) then
        update public.friendships set status = 'accepted' where requester = other and addressee = me and status = 'pending';
        if found then return 'accepted'; end if;
        return 'exists';
    end if;
    if not allow then return 'closed'; end if;
    if (select count(*) from public.friendships where me in (requester, addressee)) >= 50 then return 'full'; end if;
    -- at most 20 new requests a day, so nobody can try codes in bulk
    if (select count(*) from public.friendships where requester = me and created_at > now() - interval '1 day') >= 20 then return 'limit'; end if;
    if (select count(*) from public.friendships where other in (requester, addressee)) >= 50 then return 'their_full'; end if;
    insert into public.friendships (requester, addressee) values (me, other);
    return 'sent';
end $$;

-- Accept or decline a request sent to you (declining is silent: the request is just removed)
create or replace function public.answer_friend_request(p_id bigint, p_accept boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
begin
    if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
    if not p_accept then
        delete from public.friendships where id = p_id and addressee = me and status = 'pending';
        return 'declined';
    end if;
    if (select count(*) from public.friendships where status = 'accepted' and me in (requester, addressee)) >= 50 then return 'full'; end if;
    update public.friendships set status = 'accepted' where id = p_id and addressee = me and status = 'pending';
    return case when found then 'accepted' else 'gone' end;
end $$;

-- Remove a friend (or take back a request you sent). Both of you get a new presence_key, so neither can keep
-- listening to the other's status with the old one; your other friends get the new key from my_friends().
create or replace function public.remove_friend(p_other uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
begin
    if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
    delete from public.friendships
    where least(requester, addressee) = least(me, p_other) and greatest(requester, addressee) = greatest(me, p_other);
    if found then
        update public.friend_profiles set presence_key = replace(gen_random_uuid()::text, '-', '')
        where user_id in (me, p_other);
    end if;
end $$;

-- One nudge per friend per day. Returns: sent, already, not_friends
create or replace function public.nudge_friend(p_other uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
begin
    if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
    if not exists (select 1 from public.friendships where status = 'accepted'
                   and least(requester, addressee) = least(me, p_other) and greatest(requester, addressee) = greatest(me, p_other)) then
        return 'not_friends';
    end if;
    insert into public.friend_nudges (from_id, to_id) values (me, p_other) on conflict do nothing;
    return case when found then 'sent' else 'already' end;
end $$;

-- Your friends and requests, with only what each friend shares (name and picture are shown for requests too)
create or replace function public.my_friends()
returns jsonb language plpgsql security definer set search_path = '' stable as $$
declare
    me uuid := auth.uid();
    res jsonb;
begin
    if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', f.id,
        'user', o.uid,
        'state', f.status,
        'incoming', f.addressee = me,
        'name', coalesce(p.name, ''),
        -- a request you sent shows only the name: the picture appears once they accept (or if they asked you)
        'photo', case when f.status = 'accepted' or f.addressee = me then p.photo end,
        'banner', case when f.status = 'accepted' or f.addressee = me then p.banner end,
        'accent', case when f.status = 'accepted' or f.addressee = me then p.accent end,
        'shares_status', f.status = 'accepted' and coalesce(p.share_status, false),
        -- the secret of their status channel: only for accepted friends who show their status
        'presence_key', case when f.status = 'accepted' and p.share_status then p.presence_key end,
        'last_seen', case when f.status = 'accepted' and p.share_status then p.last_seen end,
        'hours', case when f.status = 'accepted' and p.share_hours then
                     jsonb_build_object('day', p.day, 'today', p.today_ms, 'week', p.week_ms, 'streak', p.streak, 'map', p.map) end,
        'nudged', exists (select 1 from public.friend_nudges n where n.from_id = me and n.to_id = o.uid and n.day = current_date)
    ) order by f.created_at), '[]'::jsonb) into res
    from public.friendships f
    cross join lateral (select case when f.requester = me then f.addressee else f.requester end as uid) o
    left join public.friend_profiles p on p.user_id = o.uid
    where me in (f.requester, f.addressee);
    return res;
end $$;

-- The names of the people who nudged you today and you have not seen yet
create or replace function public.my_nudges()
returns jsonb language plpgsql security definer set search_path = '' stable as $$
declare
    me uuid := auth.uid();
begin
    if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
    return (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'from', n.from_id, 'name', coalesce(p.name, ''))), '[]'::jsonb)
            from public.friend_nudges n left join public.friend_profiles p on p.user_id = n.from_id
            where n.to_id = me and not n.seen and n.day >= current_date - 1);
end $$;

revoke all on function public.friend_setup(text) from public, anon;
revoke all on function public.send_friend_request(text) from public, anon;
revoke all on function public.answer_friend_request(bigint, boolean) from public, anon;
revoke all on function public.remove_friend(uuid) from public, anon;
revoke all on function public.nudge_friend(uuid) from public, anon;
revoke all on function public.my_friends() from public, anon;
revoke all on function public.my_nudges() from public, anon;
grant execute on function public.friend_setup(text) to authenticated;
grant execute on function public.send_friend_request(text) to authenticated;
grant execute on function public.answer_friend_request(bigint, boolean) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.nudge_friend(uuid) to authenticated;
grant execute on function public.my_friends() to authenticated;
grant execute on function public.my_nudges() to authenticated;

-- ---------- 5. Live status: Realtime Presence on one private channel per person, "friend:<user id>:<presence_key>" ----------
-- Only you may send your status on your channel; only you and your accepted friends who may see your status may listen.
-- The checks go through functions, because a friend's key is not readable from friend_profiles (only your own row is).
create or replace function public.friend_topic_mine(p_topic text)
returns boolean language sql security definer set search_path = '' stable as $$
    select exists (select 1 from public.friend_profiles p
                   where p.user_id = auth.uid() and p_topic = 'friend:' || p.user_id::text || ':' || p.presence_key);
$$;
create or replace function public.friend_topic_allowed(p_topic text)
returns boolean language sql security definer set search_path = '' stable as $$
    select public.friend_topic_mine(p_topic) or exists (
        select 1 from public.friendships f
        join public.friend_profiles p
          on p.user_id = case when f.requester = auth.uid() then f.addressee else f.requester end
        where f.status = 'accepted'
          and auth.uid() in (f.requester, f.addressee)
          and p.share_status
          and p_topic = 'friend:' || p.user_id::text || ':' || p.presence_key);
$$;
revoke all on function public.friend_topic_mine(text) from public, anon;
revoke all on function public.friend_topic_allowed(text) from public, anon;
grant execute on function public.friend_topic_mine(text) to authenticated;
grant execute on function public.friend_topic_allowed(text) to authenticated;

drop policy if exists "friend presence: listen" on realtime.messages;
create policy "friend presence: listen" on realtime.messages
    for select to authenticated using (
        realtime.messages.extension in ('presence', 'broadcast')   -- listening; nothing is broadcast, but joining checks both
        and realtime.topic() like 'friend:%'
        and public.friend_topic_allowed(realtime.topic())
    );
drop policy if exists "friend presence: send own" on realtime.messages;
create policy "friend presence: send own" on realtime.messages
    for insert to authenticated with check (
        realtime.messages.extension = 'presence'
        and realtime.topic() like 'friend:%'
        and public.friend_topic_mine(realtime.topic())
    );
