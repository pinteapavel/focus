-- Clockus Plus: premium themes, paid on Buy Me a Coffee, unlocked on the Clockus account
-- (js/features/plus.js, supabase/functions/bmc-webhook/index.ts, board "Clockus Plus")
--
-- Run this in Supabase › SQL Editor (safe to run again). Then deploy the Edge Function (steps in its file).
--
-- How it fits together:
--   Buy Me a Coffee → webhook → Edge Function "bmc-webhook" (checks the signature with a secret kept in Supabase)
--   → plus_apply(email, plan, until, source): Plus goes ONLY to the account whose sign-in email is exactly the email
--   of the payment. A payment from an email no account has yet waits in plus_pending, and is taken only by the
--   account that signs in with exactly that email (my_plus claims it).
--   → plus_refund(email, source): a refunded lifetime Extra takes lifetime away again.
-- The page only READS its own membership (my_plus). It never writes plus_members. Themes are CSS, so a determined
-- person could unlock them in the console: that is accepted (board: "Honest, not locked down").

-- ---------- 0. Removed: adding other payment emails (an email could be claimed without being yours) ----------
drop function if exists public.add_plus_email(text);
drop table if exists public.plus_emails;

-- ---------- 1. Members: one row per account ----------
create table if not exists public.plus_members (
    user_id uuid primary key references auth.users (id) on delete cascade,
    plan text not null check (plan in ('monthly', 'lifetime')),
    active_until timestamptz,                    -- monthly: end of the paid period; lifetime: null (forever)
    monthly_until timestamptz,                   -- the monthly period, kept also under lifetime (for a lifetime refund)
    source text not null default '',             -- the last Buy Me a Coffee event, e.g. membership.started
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
alter table public.plus_members add column if not exists monthly_until timestamptz;   -- an earlier version had none
alter table public.plus_members enable row level security;
drop policy if exists "plus: read my membership" on public.plus_members;
create policy "plus: read my membership" on public.plus_members
    for select to authenticated using (user_id = auth.uid());
revoke all on public.plus_members from anon, authenticated;
grant select on public.plus_members to authenticated;

-- ---------- 2. Payments from an email no account has yet (taken by the account with exactly that sign-in email) ----------
create table if not exists public.plus_pending (
    id bigint generated always as identity primary key,
    email text not null,
    plan text not null check (plan in ('monthly', 'lifetime')),
    active_until timestamptz,
    source text not null default '',
    created_at timestamptz not null default now(),
    claimed_by uuid references auth.users (id) on delete set null,
    claimed_at timestamptz
);
create index if not exists plus_pending_email on public.plus_pending (email) where claimed_by is null;
alter table public.plus_pending enable row level security;   -- no policies: only the functions below read it
revoke all on public.plus_pending from anon, authenticated;

-- ---------- 3. Webhook events, each one once (the Edge Function writes them; useful to look at the raw data) ----------
create table if not exists public.plus_events (
    event_id text primary key,
    type text not null default '',
    email text,
    result text,
    payload jsonb,
    received_at timestamptz not null default now()
);
alter table public.plus_events enable row level security;   -- no policies: service role only
revoke all on public.plus_events from anon, authenticated;

-- ---------- 4. Functions ----------
-- Writes a membership.
-- - lifetime: forever (a monthly period underneath is kept in monthly_until).
-- - monthly: the paid period only moves forward; membership.cancelled NEVER moves it forward: it keeps the end it
--   already has (or takes the earlier one), and with no end in the payload (p_until null) nothing changes.
create or replace function public.plus_grant(p_user uuid, p_plan text, p_until timestamptz, p_source text)
returns void language plpgsql security definer set search_path = '' as $$
declare
    m public.plus_members;
    cur timestamptz;
    nxt timestamptz;
begin
    select * into m from public.plus_members where user_id = p_user for update;
    if not found then
        insert into public.plus_members (user_id, plan, active_until, monthly_until, source)
        values (p_user, p_plan,
                case when p_plan = 'lifetime' then null else p_until end,
                case when p_plan = 'monthly' then p_until end,
                coalesce(p_source, ''));
        return;
    end if;
    if p_plan = 'lifetime' then
        update public.plus_members set plan = 'lifetime', active_until = null, source = coalesce(p_source, ''), updated_at = now()
        where user_id = p_user;
        return;
    end if;
    cur := coalesce(m.monthly_until, case when m.plan = 'monthly' then m.active_until end);
    if p_source = 'membership.cancelled' then
        nxt := case when cur is null then p_until else least(cur, coalesce(p_until, cur)) end;   -- never later
    else
        nxt := greatest(cur, p_until);   -- greatest ignores a null
    end if;
    update public.plus_members set
        monthly_until = nxt,
        active_until = case when m.plan = 'lifetime' then null else nxt end,
        source = case when m.plan = 'lifetime' then m.source else coalesce(p_source, '') end,
        updated_at = now()
    where user_id = p_user;
end $$;

-- Takes lifetime away (a refund): back to monthly if a monthly period is still paid, otherwise the row is deleted
create or replace function public.plus_revoke_lifetime(p_user uuid, p_source text)
returns text language plpgsql security definer set search_path = '' as $$
declare
    m public.plus_members;
begin
    select * into m from public.plus_members where user_id = p_user for update;
    if not found or m.plan <> 'lifetime' then return 'no lifetime'; end if;
    if m.monthly_until is not null and m.monthly_until > now() then
        update public.plus_members set plan = 'monthly', active_until = m.monthly_until, source = coalesce(p_source, ''), updated_at = now()
        where user_id = p_user;
        return 'back to monthly';
    end if;
    delete from public.plus_members where user_id = p_user;
    return 'removed';
end $$;

-- Takes the unclaimed payments of one email for one account (only ever called with that account's sign-in email)
create or replace function public.plus_claim(p_user uuid, p_email text)
returns int language plpgsql security definer set search_path = '' as $$
declare
    r record;
    n int := 0;
begin
    for r in select * from public.plus_pending where email = lower(p_email) and claimed_by is null order by created_at loop
        perform public.plus_grant(p_user, r.plan, r.active_until, r.source);
        update public.plus_pending set claimed_by = p_user, claimed_at = now() where id = r.id;
        n := n + 1;
    end loop;
    return n;
end $$;

-- Called by the Edge Function only (service role). Plus goes to the account whose sign-in email is exactly the
-- email of the payment; otherwise the payment waits. Returns 'applied', 'pending' or 'ignored'.
create or replace function public.plus_apply(p_email text, p_plan text, p_until timestamptz, p_source text)
returns text language plpgsql security definer set search_path = '' as $$
declare
    e text := lower(trim(coalesce(p_email, '')));
    uid uuid;
begin
    if e = '' or p_plan not in ('monthly', 'lifetime') then return 'ignored'; end if;
    select id into uid from auth.users where lower(email) = e and email_confirmed_at is not null limit 1;   -- only a confirmed email
    if uid is null then
        insert into public.plus_pending (email, plan, active_until, source) values (e, p_plan, p_until, coalesce(p_source, ''));
        return 'pending';
    end if;
    perform public.plus_grant(uid, p_plan, p_until, p_source);
    return 'applied';
end $$;

-- Called by the Edge Function only (service role): a refunded lifetime Extra. A lifetime payment still waiting for
-- its account is dropped; an account that has lifetime loses it (see plus_revoke_lifetime).
create or replace function public.plus_refund(p_email text, p_source text)
returns text language plpgsql security definer set search_path = '' as $$
declare
    e text := lower(trim(coalesce(p_email, '')));
    uid uuid;
    n int;
begin
    if e = '' then return 'ignored'; end if;
    delete from public.plus_pending where email = e and plan = 'lifetime' and claimed_by is null;
    get diagnostics n = row_count;
    select id into uid from auth.users where lower(email) = e and email_confirmed_at is not null limit 1;   -- only a confirmed email
    if uid is null then return case when n > 0 then 'pending removed' else 'unknown email' end; end if;
    return public.plus_revoke_lifetime(uid, p_source);
end $$;

-- Your Plus: plan, until when, since when, the last event, and the email that pays.
-- Also takes the payments made with your sign-in email before you had an account (exactly that email, nothing else).
create or replace function public.my_plus()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
    me uuid := auth.uid();
    mail text;
    m public.plus_members;
begin
    if me is null then raise exception 'Not signed in' using errcode = '42501'; end if;
    select lower(email) into mail from auth.users where id = me and email_confirmed_at is not null;   -- an unconfirmed email claims nothing
    if mail is not null and mail <> '' then perform public.plus_claim(me, mail); end if;
    select * into m from public.plus_members where user_id = me;
    return jsonb_build_object(
        'plan', m.plan,
        'active_until', m.active_until,
        'since', m.created_at,
        'source', m.source,
        'active', m.plan = 'lifetime' or (m.active_until is not null and m.active_until > now()),
        'email', mail);
end $$;

revoke all on function public.plus_grant(uuid, text, timestamptz, text) from public, anon, authenticated;
revoke all on function public.plus_revoke_lifetime(uuid, text) from public, anon, authenticated;
revoke all on function public.plus_claim(uuid, text) from public, anon, authenticated;
revoke all on function public.plus_apply(text, text, timestamptz, text) from public, anon, authenticated;
revoke all on function public.plus_refund(text, text) from public, anon, authenticated;
grant execute on function public.plus_apply(text, text, timestamptz, text) to service_role;
grant execute on function public.plus_refund(text, text) to service_role;
revoke all on function public.my_plus() from public, anon;
grant execute on function public.my_plus() to authenticated;

-- ---------- 5. Deleting an account also deletes its payment records ----------
-- plus_members goes with the account (on delete cascade). This also removes the stored Buy Me a Coffee notices and the
-- waiting payments of the account's email, so nothing of its payments stays behind.
create or replace function public.plus_forget_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
    if old.email is not null and old.email <> '' then
        delete from public.plus_events where lower(email) = lower(old.email);
        delete from public.plus_pending where lower(email) = lower(old.email);
    end if;
    delete from public.plus_pending where claimed_by = old.id;
    return old;
end $$;
revoke all on function public.plus_forget_user() from public, anon, authenticated;
drop trigger if exists plus_forget_user on auth.users;
create trigger plus_forget_user before delete on auth.users
    for each row execute function public.plus_forget_user();
