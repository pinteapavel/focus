// Clockus Plus — Supabase Edge Function "bmc-webhook": receives Buy Me a Coffee webhooks and unlocks Plus.
// The SQL it calls is in docs/sql/plus.sql (run that first).
//
// What it does
//   1. Checks the signature: an HMAC-SHA256 of the raw body with the webhook secret, sent by Buy Me a Coffee in a
//      signature header (x-signature-sha256; x-bmc-signature is accepted too). Wrong or missing: 401, nothing written.
//   2. Writes each event once into plus_events (Buy Me a Coffee retries; a repeat is answered 200 and skipped).
//   3. membership.started / membership.updated → monthly, active until the end of the paid period
//      membership.cancelled                     → monthly, never extended: kept until the end it already has (the
//                                                  period end in the payload can only make it earlier; none: unchanged)
//      extra_purchase.created  (lifetime Extra) → lifetime
//      extra_purchase.refunded (lifetime Extra) → lifetime taken away (back to monthly if one is still paid)
//      anything else                            → stored, ignored
//   4. Plus goes only to the account whose sign-in email is exactly the buyer's email. An email no account has yet
//      waits in plus_pending and is taken only by the account that later signs in with exactly that email.
//
// Setup (once), with the Supabase CLI (https://supabase.com/docs/guides/cli), from the folder of this repository:
//   supabase login
//   supabase link --project-ref <your project ref>            (the part before .supabase.co)
//   supabase secrets set BMC_WEBHOOK_SECRET=<the secret Buy Me a Coffee shows for the webhook>
//   supabase secrets set PLUS_LIFETIME_EXTRA=<the id or the exact title of the lifetime Extra>   (optional, see below)
//   supabase functions deploy bmc-webhook --no-verify-jwt     (Buy Me a Coffee sends no Supabase token)
// Then in Buy Me a Coffee › Settings › Webhooks: URL https://<your project ref>.supabase.co/functions/v1/bmc-webhook,
// and tick these events: Membership started (membership.started), Membership updated (membership.updated),
// Membership cancelled (membership.cancelled), Extra purchased (extra_purchase.created) and
// Extra refunded (extra_purchase.refunded) — without the last one a refunded lifetime would stay unlocked.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are given to every Edge Function by Supabase; nothing else to set.
//
// PLUS_LIFETIME_EXTRA: when set, only that Extra (by id, or by a title containing it) counts as lifetime. When not
// set, an Extra whose title contains "plus" or "lifetime" does. Check the first real event in plus_events: the payload
// is stored there as it came, so the field names below can be adjusted if Buy Me a Coffee sends them differently.

import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const SECRET = Deno.env.get('BMC_WEBHOOK_SECRET') ?? '';
const LIFETIME_EXTRA = (Deno.env.get('PLUS_LIFETIME_EXTRA') ?? '').trim().toLowerCase();
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
});

const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// HMAC-SHA256 of the raw body, hex; compared in constant time
async function signatureOk(raw: string, header: string): Promise<boolean> {
    if (!SECRET || !header) return false;
    const given = header.trim().replace(/^sha256=/i, '').toLowerCase();
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
    const want = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
    if (given.length !== want.length) return false;
    let diff = 0;
    for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ given.charCodeAt(i);
    return diff === 0;
}

// A date from seconds, milliseconds or an ISO string; null when there is none
function toDate(v: unknown): Date | null {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number' || /^\d+$/.test(String(v))) {
        const n = Number(v);
        return new Date(n < 1e12 ? n * 1000 : n);
    }
    const d = new Date(String(v));
    return isNaN(d.getTime()) ? null : d;
}

// The end of the paid period in the payload, or null
// deno-lint-ignore no-explicit-any
const periodEnd = (d: any): Date | null => toDate(d.current_period_end ?? d.membership_period_end ?? d.period_end ?? d.ends_at);

// deno-lint-ignore no-explicit-any
function isLifetimeExtra(d: any): boolean {
    // The Extras are in data.extras[] ({ id, title, object: "extra" }); data itself is the payment, whose id is the
    // payment's, not the Extra's, so it only counts when it is an Extra itself
    const items = [...(Array.isArray(d?.extras) ? d.extras : []), d?.extra, d?.object === 'extra' ? d : null].filter(Boolean);
    return items.some((x) => {
        const id = String(x.id ?? x.extra_id ?? '').toLowerCase();
        const title = String(x.title ?? x.extra_title ?? x.name ?? '').toLowerCase();
        if (LIFETIME_EXTRA) return id === LIFETIME_EXTRA || (title !== '' && title.includes(LIFETIME_EXTRA));
        return /plus|lifetime/.test(title);
    });
}

Deno.serve(async (req) => {
    if (req.method !== 'POST') return json(405, { error: 'POST only' });
    const raw = await req.text();
    const sig = req.headers.get('x-signature-sha256') ?? req.headers.get('x-bmc-signature') ?? req.headers.get('x-signature') ?? '';
    if (!(await signatureOk(raw, sig))) return json(401, { error: 'bad signature' });

    // deno-lint-ignore no-explicit-any
    let body: any;
    try { body = JSON.parse(raw); } catch { return json(400, { error: 'not json' }); }
    const type = String(body?.type ?? '');
    const d = body?.data ?? {};
    const email = String(d.supporter_email ?? d.payer_email ?? d.email ?? '').trim().toLowerCase();
    // Test events (live_mode false, "Send test" in Buy Me a Coffee) all come with event_id 1: they get their own ids,
    // with the type and the time, so they never look like a repeat of each other or of a real event
    const eventId = body?.live_mode === false
        ? `test:${type}:${body?.event_id ?? ''}:${body?.created ?? Date.now()}`
        : String(body?.event_id ?? body?.id ?? `${type}:${d.id ?? ''}:${body?.created ?? ''}`);

    // Each event once
    const { error: dup } = await db.from('plus_events').insert({ event_id: eventId, type, email: email || null, payload: body });
    if (dup) {
        if (dup.code === '23505') return json(200, { ok: true, repeat: true });
        console.error('plus_events insert failed', dup);
        return json(500, { error: 'store failed' });   // Buy Me a Coffee will try again
    }

    // What to do: give monthly / lifetime, take lifetime back, or nothing
    let call: { fn: 'plus_apply' | 'plus_refund'; args: Record<string, unknown> } | null = null;
    if (type === 'membership.started' || type === 'membership.updated') {
        const until = periodEnd(d) ?? new Date(Date.now() + 31 * 24 * 3600 * 1000);   // no period in the payload: one month
        call = { fn: 'plus_apply', args: { p_plan: 'monthly', p_until: until.toISOString() } };
    } else if (type === 'membership.cancelled') {
        const until = periodEnd(d);   // never a made-up date: no end means the end already stored stays
        call = { fn: 'plus_apply', args: { p_plan: 'monthly', p_until: until ? until.toISOString() : null } };
    } else if (type === 'extra_purchase.created' && isLifetimeExtra(d)) {
        call = { fn: 'plus_apply', args: { p_plan: 'lifetime', p_until: null } };
    } else if (type === 'extra_purchase.refunded' && isLifetimeExtra(d)) {
        call = { fn: 'plus_refund', args: {} };
    }

    let result = 'ignored';
    if (call && email) {
        const { data, error } = await db.rpc(call.fn, Object.assign({ p_email: email, p_source: type }, call.args));
        if (error) {
            console.error(`${call.fn} failed`, error);
            await db.from('plus_events').delete().eq('event_id', eventId);   // so the retry is not skipped
            return json(500, { error: 'apply failed' });
        }
        result = String(data);
    } else if (call && !email) {
        result = 'no email';
    }
    await db.from('plus_events').update({ result }).eq('event_id', eventId);
    return json(200, { ok: true, result });
});
