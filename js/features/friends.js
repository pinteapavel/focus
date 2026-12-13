// Clockus — Friends, in the profile pop-up (board "Friends, in the profile")
// Loaded as a classic script (shared global scope). Load order is set in app.html (after profile.js).
//
// The database side is docs/sql/friends.sql (run once in Supabase). Until it is there, Friends stays hidden.
// - Friends only by code or link: each person has a short code (PAVEL-7K2Q, made by friend_setup) and an invite link,
//   clockus.live/app.html?friend=CODE, which opens "Add a friend" filled in (after signing in). No search by name or email.
// - Requests are never automatic: a request sits on top of Friends with Accept and ✕ (declining is silent).
// - Live status (Focusing, In flow, On break, Online, or Offline with how long ago): Supabase Realtime Presence on one
//   private channel per person, "friend:<id>:<presence_key>"; only that person may send on it and only accepted friends
//   who may see the status may listen. The key is a secret (your own row, or my_friends() for those friends) and changes
//   when a friend is removed, so a public channel with the same name cannot be guessed either.
// - Today, this week, the streak and the last 12 weeks come from the friend's own numbers (friend_profiles), written by
//   their app every minute while open, and shown only if they share them (my_friends() hides the rest).
// - Nudge: one 👋 per friend per day; the friend sees a small toast ("Ana nudged you to focus").
// - What friends see (Settings › Account): ui.friends = { status, task, hours, requests }, saved and synced with
//   the other settings. Task names are off by default.
// - Up to 50 friends and requests. Sorted: focusing first, then on break, then online, then offline.

const FR_SHOWN = 4;
const FR_DEFAULTS = { status: true, task: false, hours: true, requests: true };
const FR_CODE_RE = /^[A-Z]{1,6}-[23456789A-HJ-NP-Z]{4}$/;
const frPriv = () => Object.assign({}, FR_DEFAULTS, ui.friends && typeof ui.friends === 'object' ? ui.friends : {});

let frUid = null;          // whose friends are loaded
let frReady = false;       // the database has the Friends functions
let frState = 'loading';   // 'loading' | 'ok' | 'error': the section always shows for a signed in person, in one of these
let frCode = '';
let frList = [];           // my_friends(): requests and friends
let frAll = false;         // "See all" open
let frPresence = {};       // friend id -> { s: 'focus' | 'flow' | 'break' | 'idle', since, task }
let frMine = null;         // my presence channel
let frMineTopic = '';      // its name, "friend:<my id>:<my key>"
let frChans = new Map();   // friend id -> { ch, topic }: their presence channel
let frDb = null;           // new requests and nudges, as they happen
let frLastRow = '';
let frLastPush = 0;
let frLastTrack = '';
let frShown = null;        // the friend in the profile window

// ---------- Small helpers ----------
const frMin = (ms) => Math.max(0, Math.floor(ms / 60000));
function frLive(ms) {
    const m = frMin(ms);
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${pad2(m % 60)}m`;
}
function frAgo(t) {
    const m = frMin(Date.now() - t);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    if (m < 1440) return `${Math.floor(m / 60)}h ago`;
    return `${Math.floor(m / 1440)}d ago`;
}
const frName = (f) => f.name || 'A friend';
const frAccentOk = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
const frMonday = (d) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };

function frAvatar(el, f) {
    fillAvatar(el, /^https:\/\//.test(f.photo || '') ? f.photo : '', frName(f));   // profile.js
    el.style.background = frAccentOk(f.accent) ? f.accent : '';
}

// ---------- What I share ----------
function frStats() {
    const totals = totalsByDay();
    const off = (new Date().getDay() + 6) % 7;   // days since Monday
    let week = 0;
    for (let i = 0; i <= off; i++) week += totals[dayKey(dateAgo(i))] || 0;
    const map = [];
    for (let n = off + 77; n >= 0; n--) map.push(Math.round((totals[dayKey(dateAgo(n))] || 0) / 60000));   // from the Monday 11 weeks back
    return { day: dayKey(), today_ms: Math.round(totals[dayKey()] || 0), week_ms: Math.round(week), streak: homeStreak(totals), map };
}

const FR_ONLINE_MS = 2 * 60000;   // a friend seen in the last 2 minutes counts as Online, even before Presence arrives
async function frPushProfile(force) {
    if (!sb || !user || !frReady) return;
    if (!force && Date.now() - frLastPush < 60000) return;   // at most once a minute (also keeps last_seen fresh)
    const p = frPriv();
    const hours = p.hours ? frStats() : { day: null, today_ms: null, week_ms: null, streak: null, map: null };
    const row = Object.assign({
        name: displayName().slice(0, 40),
        photo: profile.photo === 'google' ? googlePhoto() || null : null,
        banner: profile.banner,
        accent: ui.accent,
        allow_requests: p.requests,
        share_status: p.status,
        share_task: p.task,
        share_hours: p.hours
    }, hours);
    const json = JSON.stringify(row);
    const now = new Date().toISOString();
    frLastPush = Date.now();   // also when it fails, so a broken connection is not tried every 5 seconds
    const { error } = await sb.from('friend_profiles').update(Object.assign(row, { last_seen: now, updated_at: now })).eq('user_id', user.id);
    if (error) console.warn('Friends: could not update my profile and last_seen', error.message || error);
    else frLastRow = json;
}

// The console line for a status channel (the secret key shortened, so it is not copied around)
const frShowTopic = (topic) => topic.replace(/:([0-9a-f]{4})[0-9a-f]+$/i, ':$1…');
function frLogSub(who, topic) {
    return (status, err) => {
        const why = err && (err.message || String(err));
        const hint = status === 'CHANNEL_ERROR' && /unauthori[sz]ed|permission/i.test(why || '')
            ? ' (refused by the Realtime policies "friend presence: …" in docs/sql/friends.sql)'
            : status === 'TIMED_OUT' ? ' (no answer from Realtime)' : '';
        const line = `Friends: ${who} ${frShowTopic(topic)}: ${status}${why ? ` (${why})` : ''}${hint}`;
        if (status === 'SUBSCRIBED') console.info(line); else console.warn(line);
    };
}

// My live status, from the timer (timer.js). Paused or stopped: Online.
function frMyState() {
    if (!frPriv().status) return null;
    let st = { s: 'idle', since: 0 };
    if (running && flow) st = { s: 'flow', since: flowFrom };
    else if (running) st = { s: mode === 'focus' ? 'focus' : 'break', since: Date.now() - (duration() - (endTime - Date.now())) };
    if ((st.s === 'focus' || st.s === 'flow') && frPriv().task) {
        const t = tasks.find((x) => x.id === currentTaskId && !x.done);
        if (t) st.task = String(t.text).slice(0, 80);
    }
    return st;
}

function frTrack(force) {
    if (!frPriv().status) { frLeaveMine(); return; }   // "My status" off: no presence at all (see frLeaveMine)
    if (!frMine) return;
    const st = frMyState();
    const key = `${st.s}|${Math.round(st.since / 60000)}|${st.task || ''}`;
    if (!force && key === frLastTrack) return;
    frLastTrack = key;
    try {
        const ch = frMine;
        Promise.resolve(ch.track(st)).then((res) => {
            if (res && res !== 'ok' && ch === frMine) console.warn(`Friends: my status was not sent on ${frShowTopic(frMineTopic)} (${res})`);
        }, (e) => console.warn('Friends: my status was not sent', (e && e.message) || e));
    } catch (e) { console.warn('Friends: my status was not sent', (e && e.message) || e); }
}

// "My status" off: leave my own friend:… channel altogether. Leaving takes my presence away on the server; nothing is
// tracked or untracked on it any more. Turned on again: frStatusSwitch() joins it again.
function frLeaveMine() {
    if (frMine && sb) sb.removeChannel(frMine);
    frMine = null;
    frMineTopic = '';
    frLastTrack = '';
}
function frStatusSwitch() {
    if (frPriv().status) frJoinMine().then(() => frTrack(true));
    else frLeaveMine();
}

// ---------- Loading ----------
async function frSetup() {
    const uid = user.id;
    const ascii = displayName().normalize('NFD').replace(/[̀-ͯ]/g, '');
    frState = 'loading';
    frRender();
    let data = null;
    let error = null;
    try { ({ data, error } = await sb.rpc('friend_setup', { p_name: ascii })); } catch (e) { error = e; }
    if (!user || user.id !== uid) return;
    frReady = !error && typeof data === 'string';
    frCode = frReady ? data : '';
    if (!frReady) {
        // No Friends tables yet (docs/sql/friends.sql), offline, or another error: a quiet line, the rest of the profile stays
        if (error) console.warn('Friends: could not set up', error.message || error);
        frState = 'error';
        frRender();
        return;
    }
    try {
        const { data: s } = await sb.auth.getSession();
        if (s && s.session) await sb.realtime.setAuth(s.session.access_token);   // private channels need the person's token
    } catch {}
    await frJoinMine();
    frDb = sb.channel(`friends-db:${uid}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => frLoad())
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'friend_nudges', filter: `to_id=eq.${uid}` }, () => frNudges())
        .subscribe();
    await frPushProfile(true);
    await frLoad();
    frNudges();
    frInvite();
}

let frLoading = null;
async function frLoad() {
    if (!sb || !user || !frReady) return;
    if (frLoading) return frLoading;
    const uid = user.id;
    frLoading = (async () => {
        let data = null;
        let error = null;
        try { ({ data, error } = await sb.rpc('my_friends')); } catch (e) { error = e; }
        if (!user || user.id !== uid) return;
        if (error) {
            console.warn('Friends: could not load', error.message || error);
            if (frState !== 'ok') { frState = 'error'; frRender(); }   // a list already shown stays
            return;
        }
        frState = 'ok';
        frList = Array.isArray(data) ? data : [];
        frJoinMine();   // my key changes when a friend removes me (or I remove one)
        frJoinFriends();
        frRender();
        if (frShown) {
            const f = frList.find((x) => x.user === frShown.user && x.state === 'accepted');
            if (f) frFillProfile(f); else frCloseProfile();
        }
    })();
    try { await frLoading; } finally { frLoading = null; }
}

// My own status channel, "friend:<my id>:<my presence_key>" (the key is read from my own row; it can change)
let frJoiningMine = null;
async function frJoinMine() {
    if (frJoiningMine) return frJoiningMine;
    frJoiningMine = (async () => {
        const uid = user && user.id;
        if (!sb || !uid) return;
        if (!frPriv().status) { frLeaveMine(); return; }   // "My status" off: no channel
        let key = '';
        try {
            const { data, error } = await sb.from('friend_profiles').select('presence_key').eq('user_id', uid).maybeSingle();
            if (error) throw error;
            key = data && typeof data.presence_key === 'string' ? data.presence_key : '';
        } catch (e) {
            console.warn('Friends: could not read my status key', (e && e.message) || e);
            return;   // keep the channel I have
        }
        if (!user || user.id !== uid) return;
        if (!frPriv().status) { frLeaveMine(); return; }   // switched off while the key was being read
        if (!key) console.warn('Friends: no presence_key yet: run the updated docs/sql/friends.sql in Supabase');
        const topic = key ? `friend:${uid}:${key}` : '';
        if (topic === frMineTopic) return;
        if (frMine) sb.removeChannel(frMine);
        frMine = null;
        frMineTopic = topic;
        frLastTrack = '';
        if (!topic) return;   // no key: my status is not sent anywhere
        frMine = sb.channel(topic, { config: { private: true, presence: { key: uid } } });
        const log = frLogSub('my status channel', topic);
        frMine.subscribe((status, err) => {
            log(status, err);
            if (status === 'SUBSCRIBED') frTrack(true);
        });
    })();
    try { await frJoiningMine; } finally { frJoiningMine = null; }
}

// Listen to the status of each friend who shares it, on their channel with their key; leave the ones that are gone
// or whose key changed
function frJoinFriends() {
    const want = new Map(frList
        .filter((f) => f.state === 'accepted' && f.shares_status && typeof f.presence_key === 'string' && f.presence_key)
        .map((f) => [f.user, `friend:${f.user}:${f.presence_key}`]));
    frChans.forEach(({ ch, topic }, id) => {
        if (want.get(id) === topic) return;
        sb.removeChannel(ch);
        frChans.delete(id);
        delete frPresence[id];
    });
    want.forEach((topic, id) => {
        if (frChans.has(id)) return;
        const ch = sb.channel(topic, { config: { private: true } });
        ch.on('presence', { event: 'sync' }, () => {
            const state = ch.presenceState();
            const metas = state[id] || [];
            frPresence[id] = metas.length ? metas[metas.length - 1] : null;
            frRender();
            if (frShown && frShown.user === id) frFillProfile(frShown);
        });
        ch.subscribe(frLogSub(`status channel of ${(frList.find((x) => x.user === id) || {}).name || 'a friend'}`, topic));
        frChans.set(id, { ch, topic });
    });
}

async function frNudges() {
    if (!sb || !user || !frReady) return;
    const { data, error } = await sb.rpc('my_nudges');
    if (error || !Array.isArray(data) || !data.length) return;
    data.forEach((n) => showToast({ type: 'info', title: `${n.name || 'A friend'} nudged you to focus 👋`, id: `nudge-${n.id}` }));
    await sb.from('friend_nudges').update({ seen: true }).in('id', data.map((n) => n.id));
}

function frTeardown() {
    if (sb) {
        frChans.forEach(({ ch }) => sb.removeChannel(ch));
        if (frMine) sb.removeChannel(frMine);
        if (frDb) sb.removeChannel(frDb);
    }
    frChans = new Map();
    frMine = frDb = null;
    frPresence = {};
    frList = [];
    frReady = false;
    frState = 'loading';
    frCode = '';
    frLastRow = frLastTrack = '';
    frMineTopic = '';
    frAll = false;
    frCloseProfile();
    frCloseAdd();
}

// auth.js calls this whenever the account changes
function friendsUserChanged() {
    const id = user ? user.id : null;
    if (id === frUid) return;
    frTeardown();
    frUid = id;
    frRender();
    if (id && sb) frSetup();
}

// ---------- The list in the pop-up ----------
function frStatus(f) {
    const p = f.shares_status ? frPresence[f.user] : null;
    if (p && p.s === 'focus') return { rank: 0, s: 'focus', text: `Focusing · ${frLive(Date.now() - p.since)}`, task: p.task };
    if (p && p.s === 'flow') return { rank: 0, s: 'flow', text: `In flow · ${frLive(Date.now() - p.since)}`, task: p.task };
    if (p && p.s === 'break') return { rank: 1, s: 'break', text: 'On break' };
    if (p) return { rank: 2, s: 'idle', text: 'Online' };
    const seen = f.last_seen ? Date.parse(f.last_seen) : 0;
    if (f.shares_status && seen && Date.now() - seen < FR_ONLINE_MS) return { rank: 2, s: 'idle', text: 'Online' };
    return { rank: 3, s: 'off', text: seen ? `Offline · ${frAgo(seen)}` : 'Offline' };
}

// The friend's own numbers, if they are from today (or this week); 0 when the last ones are older
function frNumbers(f) {
    const h = f.hours;
    if (!h) return null;
    const todayK = dayKey();
    const day = isDayKey(h.day) ? h.day : '';
    const sameWeek = day && dayKey(frMonday(keyToDate(day))) === dayKey(frMonday(new Date()));
    const fresh = day === todayK || day === dayKey(dateAgo(1));
    return {
        today: day === todayK ? Number(h.today) || 0 : 0,
        week: sameWeek ? Number(h.week) || 0 : 0,
        streak: fresh ? Number(h.streak) || 0 : 0,
        day,
        map: Array.isArray(h.map) ? h.map : []
    };
}

function frSorted() {
    return frList.filter((f) => f.state === 'accepted').map((f) => ({ f, st: frStatus(f), n: frNumbers(f) }))
        .sort((a, b) => a.st.rank - b.st.rank || ((b.n && b.n.today) || 0) - ((a.n && a.n.today) || 0) || frName(a.f).localeCompare(frName(b.f)));
}

function frRender() {
    const section = $('pf-friends');
    section.hidden = !user;
    if (section.hidden) return;
    const ok = frState === 'ok';
    $('pf-fr-add').hidden = !ok;
    $('pf-fr-state').hidden = ok;
    $('pf-fr-state-text').textContent = frState === 'error' ? 'Couldn’t load friends.' : 'Loading friends…';
    $('pf-fr-retry').hidden = frState !== 'error';
    if (!ok) {
        $('pf-fr-now').textContent = '';
        $('pf-fr-reqs').replaceChildren();
        $('pf-fr-list').replaceChildren();
        $('pf-fr-all').hidden = true;
        $('pf-fr-empty').hidden = true;
        return;
    }
    const reqs = frList.filter((f) => f.state === 'pending' && f.incoming);
    const friends = frSorted();
    const now = friends.filter((x) => x.st.rank === 0).length;
    $('pf-fr-now').textContent = now ? `${now} focusing now` : '';

    $('pf-fr-reqs').replaceChildren(...reqs.map((f) => {
        const row = makeEl('div', 'pf-fr-req');
        const av = makeEl('span', 'pf-avatar fr-av sm');
        av.setAttribute('aria-hidden', 'true');
        frAvatar(av, f);
        const text = makeEl('span', 'pf-fr-req-text');
        text.append(makeEl('b', '', frName(f)), ' wants to be friends');
        const yes = makeEl('button', 'pf-fr-accept', 'Accept');
        yes.type = 'button';
        yes.addEventListener('click', () => frAnswer(f, true, yes));
        const no = makeEl('button', 'pf-fr-decline', '×');
        no.type = 'button';
        no.setAttribute('aria-label', `Decline ${frName(f)}`);
        no.addEventListener('click', () => frAnswer(f, false, no));
        row.append(av, text, yes, no);
        return row;
    }));

    const shown = frAll ? friends : friends.slice(0, FR_SHOWN);
    $('pf-fr-list').replaceChildren(...shown.map(({ f, st, n }) => {
        const li = makeEl('li');
        const b = makeEl('button', 'pf-fr-row');
        b.type = 'button';
        const av = makeEl('span', 'pf-avatar fr-av');
        av.setAttribute('aria-hidden', 'true');
        frAvatar(av, f);
        const dot = makeEl('i', 'fr-dot');
        dot.dataset.s = st.s;
        dot.setAttribute('aria-hidden', 'true');
        const wrap = makeEl('span', 'fr-av-wrap');   // the avatar clips, so the dot sits next to it
        wrap.append(av, dot);
        const who = makeEl('span', 'pf-fr-who');
        who.append(makeEl('span', 'pf-fr-name', frName(f)), makeEl('span', 'pf-fr-status', st.text));
        b.append(wrap, who, makeEl('span', 'pf-fr-hours', n ? fmtDuration(n.today) : ''));
        b.setAttribute('aria-label', `${frName(f)}, ${st.text}${n ? `, ${fmtDuration(n.today)} today` : ''}`);
        b.addEventListener('click', () => frOpenProfile(f));
        li.append(b);
        // Focus together (rooms.js): on friends who are online
        if (st.rank < 3 && typeof roomStart === 'function') {
            const t = makeEl('button', 'pf-fr-together', 'Focus together');
            t.type = 'button';
            t.setAttribute('aria-label', `Focus together with ${frName(f)}`);
            t.addEventListener('click', () => { setAccountMenu(false); roomStart(); });
            li.classList.add('has-together');
            li.append(t);
        }
        return li;
    }));

    const all = $('pf-fr-all');
    all.hidden = friends.length <= FR_SHOWN;
    all.textContent = frAll ? 'Show less' : `See all (${friends.length})`;
    $('pf-fr-empty').hidden = !!(friends.length || reqs.length);
}

async function frAnswer(f, accept, btn) {
    btn.disabled = true;
    const { data, error } = await sb.rpc('answer_friend_request', { p_id: f.id, p_accept: accept });
    if (error) showToast({ type: 'error', title: 'Could not answer the request', text: 'Check your connection and try again.' });
    else if (data === 'full') showToast({ type: 'warning', title: 'You already have 50 friends', duration: 5000 });
    else if (data === 'accepted') showToast({ type: 'success', title: `You and ${frName(f)} are now friends` });
    await frLoad();
}

// ---------- Add a friend ----------
const frAddModal = $('fr-add-modal');
const frInviteLink = () => `${location.origin}/app.html?friend=${encodeURIComponent(frCode)}`;

function frOpenAdd(code) {
    if (!user) { setAccountMenu(true); return; }
    if (!frReady) return;
    setAccountMenu(false);
    $('fr-code').textContent = frCode;
    $('fr-input').value = code || '';
    $('fr-msg').textContent = '';
    frAddModal.hidden = false;
    $('fr-input').focus();
}
function frCloseAdd() {
    if (frAddModal.hidden) return;
    frAddModal.hidden = true;
    avatarBtn.focus();   // the pop-up it came from is closed: back to the avatar
}

async function frCopy(text, what) {
    try {
        await navigator.clipboard.writeText(text);
        showToast({ type: 'success', title: `${what} copied` });
    } catch {
        $('fr-msg').textContent = text;
    }
}

const FR_SEND_MSG = {
    sent: 'Request sent. They will see it in their profile.',
    accepted: 'You are now friends.',
    exists: 'You are already friends, or a request is waiting.',
    self: 'That is your own code.',
    not_found: 'No one has this code. Check it and try again.',
    closed: 'This person is not taking new requests.',
    full: 'You have 50 friends and requests, the most there can be.',
    their_full: 'They already have 50 friends.',
    limit: 'You’ve sent a lot of requests today. Try again tomorrow.'   // more than 20 in a day (friends.sql)
};

$('fr-copy-code').addEventListener('click', () => frCopy(frCode, 'Friend code'));
$('fr-copy-link').addEventListener('click', () => frCopy(frInviteLink(), 'Invite link'));
$('fr-send').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = $('fr-input').value.trim().toUpperCase();
    const msg = $('fr-msg');
    if (!FR_CODE_RE.test(code)) { msg.textContent = 'A code looks like ANA-7K2Q.'; return; }
    const btn = e.submitter || $('fr-send').querySelector('button');
    btn.disabled = true;
    const { data, error } = await sb.rpc('send_friend_request', { p_code: code });
    btn.disabled = false;
    msg.textContent = error ? 'Could not send. Check your connection and try again.' : FR_SEND_MSG[data] || '';
    if (!error && (data === 'sent' || data === 'accepted')) { $('fr-input').value = ''; frLoad(); }
});

// The invite link: ?friend=CODE opens Add a friend, filled in, once signed in
const FR_PENDING = 'clockusFriend';
(function frReadInvite() {
    const q = new URLSearchParams(location.search);
    const code = (q.get('friend') || '').trim().toUpperCase();
    if (!q.has('friend')) return;
    q.delete('friend');
    history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
    if (!FR_CODE_RE.test(code)) return;
    try { sessionStorage.setItem(FR_PENDING, code); } catch {}
    // Not signed in: the sign-in card, with the reason
    if (sb) sb.auth.getSession().then(({ data }) => {
        if (data && data.session) return;
        setAccountMenu(true);
        showToast({ type: 'info', title: 'Sign in to add friends', text: `Then the request to ${code} is ready to send.` });
    }).catch(() => {});
})();
function frInvite() {
    let code = '';
    try { code = sessionStorage.getItem(FR_PENDING) || ''; sessionStorage.removeItem(FR_PENDING); } catch {}
    if (code) frOpenAdd(code);
}

// ---------- A friend's profile ----------
const frProModal = $('fr-pro-modal');

function frFillProfile(f) {
    frShown = f;
    const st = frStatus(f);
    const n = frNumbers(f);
    const banner = pfBannerOk(f.banner || '') ? f.banner : 'accent';
    const ban = $('fr-pro-banner');
    fillBanner(ban, banner);   // profile.js
    if (frAccentOk(f.accent)) ban.style.setProperty('--p4', f.accent); else ban.style.removeProperty('--p4');
    frAvatar($('fr-pro-av'), f);
    $('fr-pro-name').textContent = frName(f);
    $('fr-pro-status').textContent = st.task ? `${st.text} · ${st.task}` : st.text;
    $('fr-pro-dot').dataset.s = st.s;
    $('fr-pro-today').textContent = n ? fmtDuration(n.today) : '–';
    $('fr-pro-week').textContent = n ? (n.week >= HOUR_MS ? `${Math.floor(n.week / HOUR_MS)}h` : fmtDuration(n.week)) : '–';
    $('fr-pro-streak').textContent = n ? String(n.streak) : '–';
    $('fr-pro-private').hidden = !!n;
    $('fr-pro-private').textContent = `${frName(f)} keeps their focus hours private.`;
    $('fr-pro-maps').hidden = !n;
    if (n) {
        // 12 columns of weeks (Monday on top), ending with the friend's own week
        const cells = [];
        let total = 0;
        for (let i = 0; i < 84; i++) {
            const has = i < n.map.length;
            const min = has ? Number(n.map[i]) || 0 : 0;
            total += min;
            cells.push(makeEl('i', has ? `l${Math.min(4, Math.floor(min / 60))}` : 'fr-later'));
        }
        $('fr-pro-map').replaceChildren(...cells);
        $('fr-pro-map').setAttribute('aria-label', `${Math.floor(total / 60)} hours of focus in the last 12 weeks`);
    }
    const nudge = $('fr-nudge');
    nudge.disabled = !!f.nudged;
    nudge.textContent = f.nudged ? 'Nudged today' : 'Nudge 👋';
}

function frOpenProfile(f) {
    setAccountMenu(false);
    frConfirm(false);
    frFillProfile(f);
    frProModal.hidden = false;
    $('fr-pro-x').focus();
}
function frCloseProfile() {
    frShown = null;
    if (frProModal.hidden) return;
    frProModal.hidden = true;
    avatarBtn.focus();
}

$('fr-nudge').addEventListener('click', async () => {
    const f = frShown;
    if (!f) return;
    const btn = $('fr-nudge');
    btn.disabled = true;
    const { data, error } = await sb.rpc('nudge_friend', { p_other: f.user });
    if (error) { btn.disabled = false; showToast({ type: 'error', title: 'Could not send the nudge', text: 'Check your connection and try again.' }); return; }
    if (data === 'sent') showToast({ type: 'success', title: `Nudge sent to ${frName(f)}` });
    f.nudged = data === 'sent' || data === 'already';
    if (frShown === f) frFillProfile(f);
});

// Remove friend: a second tap confirms
let frConfirmTimer = null;
function frConfirm(on) {
    clearTimeout(frConfirmTimer);
    const b = $('fr-remove');
    b.classList.toggle('confirm', on);
    b.textContent = on && frShown ? `Remove ${frName(frShown)}?` : 'Remove friend';
    if (on) frConfirmTimer = setTimeout(() => frConfirm(false), 4000);
}
$('fr-remove').addEventListener('click', async () => {
    const f = frShown;
    if (!f) return;
    if (!$('fr-remove').classList.contains('confirm')) { frConfirm(true); return; }
    frConfirm(false);
    const { error } = await sb.rpc('remove_friend', { p_other: f.user });
    if (error) { showToast({ type: 'error', title: 'Could not remove the friend', text: 'Check your connection and try again.' }); return; }
    frCloseProfile();
    await frLoad();
});

// ---------- Both windows: ×, a click outside, Esc ----------
[[frAddModal, frCloseAdd], [frProModal, frCloseProfile]].forEach(([m, close]) => {
    m.addEventListener('pointerdown', (e) => { if (e.target === m) close(); });
    m.querySelectorAll('[data-fr-close]').forEach((b) => b.addEventListener('click', close));
});
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!frAddModal.hidden) { e.stopPropagation(); frCloseAdd(); } else if (!frProModal.hidden) { e.stopPropagation(); frCloseProfile(); }
}, true);

// ---------- The pop-up buttons ----------
$('pf-fr-add').addEventListener('click', () => frOpenAdd(''));
$('pf-fr-all').addEventListener('click', () => { frAll = !frAll; frRender(); });
$('pf-fr-retry').addEventListener('click', () => {
    if (!user || !sb) return;
    if (frReady) { frState = 'loading'; frRender(); frLoad(); } else frSetup();
});
avatarBtn.addEventListener('click', () => {
    if (accountMenu.hidden) return;
    frAll = false;
    frRender();
    if (frReady) frLoad(); else if (user && sb && frState === 'error') frSetup();   // try again on each open
});

// ---------- What friends see (Settings › Account) ----------
const FR_SWITCHES = [['fr-share-status', 'status'], ['fr-share-task', 'task'], ['fr-share-hours', 'hours'], ['fr-share-requests', 'requests']];
// From a switch, or from another device (sync.js): only when something really changed
function frPrivacyChanged() {
    const p = frPriv();
    if (FR_SWITCHES.every(([id, k]) => $(id).checked === p[k]) && frLastRow) return;
    FR_SWITCHES.forEach(([id, k]) => { $(id).checked = p[k]; });
    frPushProfile(true);
    frStatusSwitch();   // "My status": join or leave my friend:… channel
}
FR_SWITCHES.forEach(([id, k]) => $(id).addEventListener('change', () => {
    changeUi('friends', Object.assign(frPriv(), { [k]: $(id).checked }));   // appearance.js: saved and synced
    frPushProfile(true);
    frStatusSwitch();   // "My status": join or leave my friend:… channel
}));
FR_SWITCHES.forEach(([id, k]) => { $(id).checked = frPriv()[k]; });

// ---------- Keeping it current ----------
setInterval(() => { frTrack(); frPushProfile(); }, 5000);
// The list once a minute: who was seen lately, and new status keys (a friend removed and added again) without a reload
setInterval(() => { if (user && frReady && !document.hidden) frLoad(); }, 60000);
setInterval(() => { if (!accountMenu.hidden || frShown) { frRender(); if (frShown) frFillProfile(frShown); } }, 30000);   // "32 min" moves on
document.addEventListener('visibilitychange', () => {
    if (document.hidden || !user) return;
    frPushProfile(true);
    frLoad();
    frNudges();
});

friendsUserChanged();
