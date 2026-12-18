// Clockus — Focus together: rooms, and inviting a friend (boards "Invite a friend to focus together" and "Focus room")
// Loaded as a classic script (shared global scope). Load order is set in app.html (after friends.js).
//
// The database side is docs/sql/rooms-account-only.sql (after friends.sql). A room stores only its code, its host and when it was
// last used; who is inside travels live over Realtime Presence on "room:<code>" and is never saved.
// - Two ways in: "Focus together" on an online friend in the profile pop-up, or the Focus together pill on Focus
//   (next to Timer | Flow). Both create a room if you are not in one (signed in only) and open the invite list:
//   online friends with Invite / Invited · waiting / In the room, offline ones greyed out, and Copy room link.
// - An invite reaches the friend at once (room_invites, Realtime) and lasts 10 minutes: a banner on any tab with
//   Join (×: Not now, silent).
// - Everyone keeps their own timer (timer.js): joining never stops or changes it. Presence carries each person's
//   state and when their timer ends or started, so the others count it on their own device without drifting.
// - In the room (Focus): a capsule with the avatars, "N focusing together", Invite and Leave; and on the right a small
//   "In the room" card with each person's time or state and the 🔥 ☕ 👏 reactions (no chat). Clean mode: only "N here".
// - The room link, /app.html?room=CODE, opens "You are invited": your name and Join room. Rooms need an account:
//   signed out, the link asks to sign in first (and comes back to the room). The name is shown only in the room.
// - Up to 8 people. A room ends when nobody has been in it for 2 minutes. Join and leave show small toasts.

const ROOM_MAX = 8;
const ROOM_INVITE_MS = 10 * 60000;
const ROOM_RE = /^[a-z0-9]{8}$/;
const ROOM_SAVED = 'clockusRoom';   // sessionStorage: { code, name }, so a reload keeps you in the room

const roomClient = (() => {   // this tab's place in a room (two tabs are two places)
    try {
        let id = sessionStorage.getItem('clockusRoomClient');
        if (!id) { id = Math.random().toString(36).slice(2, 12); sessionStorage.setItem('clockusRoomClient', id); }
        return id;
    } catch { return Math.random().toString(36).slice(2, 12); }
})();

let room = null;            // { code, name, ch, people: { key: meta }, ready, offline, ping }
let roomInvited = {};       // friend id -> when I invited them (to this room)
let roomInvUid = null;      // whose invites are listened to
let roomInvCh = null;
const roomShownInv = new Set();
let roomLastTrack = '';

const roomLink = (code) => `${location.origin}/app.html?room=${code}`;
const roomClock = (ms) => format(ms);   // the same timer format as everywhere (timer.js)

// ---------- My state in the room: from my own timer ----------
function roomMyState() {
    if (running && flow) return { s: 'flow', from: flowFrom };
    if (running) return { s: mode === 'focus' ? 'focus' : 'break', end: endTime };
    if (paused) return { s: 'paused' };
    return { s: 'idle' };
}
function roomMeta() {
    const photo = user && profile.photo === 'google' ? googlePhoto() : '';
    return Object.assign({ name: room.name, uid: user ? user.id : null, accent: ui.accent, photo: photo || null, at: room.at }, roomMyState());
}
function roomTrack(force) {
    if (!room || !room.ready || room.offline) return;
    const meta = roomMeta();
    const key = JSON.stringify(meta);
    if (!force && key === roomLastTrack) return;
    roomLastTrack = key;
    room.ch.track(meta).catch(() => {});
}

// What a person's line says, and its colour
function roomLine(p) {
    const now = Date.now();
    if (p.s === 'focus') return { cls: 'focus', text: roomClock(p.end - now) };
    if (p.s === 'flow') return { cls: 'focus', text: roomClock(now - p.from) };
    if (p.s === 'break') return { cls: 'break', text: `Break ${roomClock(p.end - now)}` };
    if (p.s === 'paused') return { cls: 'idle', text: 'Paused' };
    return { cls: 'idle', text: 'Ready' };
}

// Everyone in the room, me first, then in the order they came
function roomPeople() {
    if (!room) return [];
    return Object.entries(room.people).map(([key, p]) => Object.assign({ key, me: key === roomClient }, p))
        .sort((a, b) => (b.me - a.me) || (a.at || 0) - (b.at || 0));
}

function roomAvatar(p, cls) {
    const wrap = makeEl('span', 'fr-av-wrap');
    const av = makeEl('span', `pf-avatar fr-av ${cls || ''}`);
    av.setAttribute('aria-hidden', 'true');
    fillAvatar(av, /^https:\/\//.test(p.photo || '') ? p.photo : '', p.name || '?');   // profile.js
    av.style.background = /^#[0-9a-f]{6}$/i.test(p.accent || '') ? p.accent : '';
    const dot = makeEl('i', 'fr-dot');
    dot.dataset.s = p.s === 'focus' || p.s === 'flow' ? 'focus' : p.s === 'break' ? 'break' : 'idle';
    wrap.append(av, dot);
    return wrap;
}

// ---------- Drawing ----------
function roomRender() {
    const inRoom = !!(room && room.ready);
    document.body.classList.toggle('in-room', inRoom);
    $('room-pill').hidden = inRoom;
    $('room-capsule').hidden = !inRoom;
    $('room-card').hidden = !inRoom;
    $('room-here').hidden = !inRoom;
    if (!inRoom) return;
    const people = roomPeople();
    const n = people.length;
    const avs = $('room-avs');
    avs.replaceChildren(...people.slice(0, 4).map((p) => roomAvatar(p, 'xs')));
    $('room-count').textContent = n > 1 ? `${n} focusing together` : 'Waiting for others';
    $('room-here').textContent = `${n} here`;
    $('room-capsule').setAttribute('aria-label', n > 1 ? `Focus room, ${n} people` : 'Focus room, only you');

    const list = $('room-list');
    list.replaceChildren(...people.map((p) => {
        const row = makeEl('div', 'room-row');
        row.dataset.key = p.key;
        const line = roomLine(p);
        const t = makeEl('span', `room-time ${line.cls}`, line.text);
        row.append(roomAvatar(p, 'sm'), makeEl('span', 'room-name', p.me ? 'You' : p.name || 'Someone'), t);
        if (p.react && Date.now() - p.react.at < 2500) row.append(makeEl('span', 'room-react', p.react.e));
        return row;
    }));
    $('room-alone').hidden = n > 1;
}

// The times move every second (only the text, the rows stay)
setInterval(() => {
    roomTrack();
    if (!room || !room.ready || document.hidden) return;
    $('room-list').querySelectorAll('.room-row').forEach((row) => {
        const p = room.people[row.dataset.key];
        if (!p) return;
        const line = roomLine(p);
        const t = row.querySelector('.room-time');
        t.textContent = line.text;
        t.className = `room-time ${line.cls}`;
        const r = row.querySelector('.room-react');
        if (r && !(p.react && Date.now() - p.react.at < 2500)) r.remove();
    });
}, 1000);

// ---------- Errors: the real one in the console ("Rooms: …"), and whether it is really the connection ----------
let roomLastOffline = false;
function roomError(where, e) {
    const msg = e && (e.message || e.error_description || e.error) ? (e.message || e.error_description || e.error) : String(e);
    const extra = e && typeof e === 'object' ? [e.code && `code ${e.code}`, e.details, e.hint].filter(Boolean).join(' · ') : '';
    // PGRST202 / PGRST205 / 42883 / 42P01: the room functions or tables are missing, docs/sql/rooms-account-only.sql was not run
    const missing = e && /^(PGRST202|PGRST205|42883|42P01)$/.test(e.code || '') ? ' (run docs/sql/rooms-account-only.sql in Supabase › SQL Editor)' : '';
    console.error(`Rooms: ${where}: ${msg}${extra ? ` (${extra})` : ''}${missing}`);
    roomLastOffline = !navigator.onLine || (e instanceof TypeError && /fetch|network/i.test(msg));
}
const roomFailText = () => (roomLastOffline ? 'Check your connection and try again.' : 'Try again in a moment.');

// ---------- Joining and leaving ----------
function roomSave() {
    try {
        if (room) sessionStorage.setItem(ROOM_SAVED, JSON.stringify({ code: room.code, name: room.name }));
        else sessionStorage.removeItem(ROOM_SAVED);
    } catch {}
}

// The people the channel knows, as { key: meta } (the newest meta of each place)
function roomReadPeople(ch) {
    const out = {};
    for (const [key, metas] of Object.entries(ch.presenceState())) if (metas.length) out[key] = metas[metas.length - 1];
    return out;
}

// Opens the channel, waits for who is already there, then joins if there is room. Resolves to
// 'joined' | 'full' | 'ended' | 'error'.
// Room channels are private: the database policies (docs/sql/rooms-account-only.sql) need the person's token
async function roomChannel(code, key) {
    try {
        const { data: s } = await sb.auth.getSession();
        if (s && s.session) await sb.realtime.setAuth(s.session.access_token);
    } catch {}
    return sb.channel(`room:${code}`, { config: { private: true, presence: { key } } });
}

async function roomEnter(code, name) {
    if (!(await sbSession())) return 'signin';   // rooms need an account
    if (!sb) { roomError('could not open the room', new Error('the Supabase library did not load')); return 'error'; }
    let info = null;
    try {
        const { data, error } = await sb.rpc('room_info', { p_code: code });
        if (error) throw error;
        info = data;
    } catch (e) {
        roomError('could not open the room (room_info)', e);
        return 'error';
    }
    if (!info || !info.exists || info.ended) return 'ended';
    if (room && room.code === code) return 'joined';
    roomLeave(true);

    const ch = await roomChannel(code, roomClient);
    const r = { code, name: String(name || '').trim().slice(0, 40) || 'Guest', ch, people: {}, ready: false, offline: false, at: Date.now(), ping: null };
    room = r;
    return new Promise((resolve) => {
        let done = false;
        const finish = (res) => { if (!done) { done = true; resolve(res); } };
        // The first time: full (8 others already here), or in. Called on the first "sync", or 1.5 s after subscribing
        // when none came (Supabase sends no presence to an empty room until someone is in it).
        const enter = () => {
            if (room !== r || r.ready || done) return;
            r.people = roomReadPeople(ch);
            if (Object.keys(r.people).filter((k) => k !== roomClient).length >= ROOM_MAX) {
                room = null;
                sb.removeChannel(ch);
                finish('full');
                return;
            }
            r.ready = true;
            roomTrack(true);
            roomSave();
            const ping = () => sb.rpc('room_ping', { p_code: code }).then(({ error }) => { if (error) roomError('could not keep the room going (room_ping)', error); }, (e) => roomError('could not keep the room going (room_ping)', e));
            r.ping = setInterval(ping, 60000);
            ping();
            finish('joined');
            roomRender();
        };
        ch.on('presence', { event: 'sync' }, () => {
            if (room !== r) return;
            if (!r.ready) { enter(); return; }
            const before = r.people;
            r.people = roomReadPeople(ch);
            for (const k of Object.keys(before)) if (before[k].react && r.people[k]) r.people[k].react = before[k].react;
            roomRender();
        });
        // Small toasts when someone comes or goes (names only, no sound); not for the people already there
        ch.on('presence', { event: 'join' }, ({ key, newPresences }) => {
            if (room !== r || !r.ready || key === roomClient || r.people[key]) return;
            const p = newPresences && newPresences[0];
            if (p) showToast({ type: 'info', title: `${p.name || 'Someone'} joined the room`, id: `room-in-${key}`, duration: 3000 });
        });
        ch.on('presence', { event: 'leave' }, ({ key, leftPresences }) => {
            if (room !== r || !r.ready || key === roomClient) return;
            const p = leftPresences && leftPresences[0];
            if (p && !roomReadPeople(ch)[key]) showToast({ type: 'info', title: `${p.name || 'Someone'} left the room`, id: `room-out-${key}`, duration: 3000 });
        });
        ch.on('broadcast', { event: 'react' }, ({ payload }) => roomGotReact(payload));
        ch.subscribe((status, err) => {
            if (room !== r) return;
            if (status === 'SUBSCRIBED') {
                if (!r.ready) setTimeout(enter, 1500);
                if (r.offline) {
                    r.offline = false;
                    closeToastById('room-offline');
                    roomTrack(true);
                }
            } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
                if (!r.ready) {
                    roomError(`could not join the room channel (Realtime ${status})`, err || new Error(status === 'CHANNEL_ERROR' ? 'the channel was refused' : 'no answer from Realtime'));
                    room = null;
                    sb.removeChannel(ch);
                    finish('error');
                    return;
                }
                if (!r.offline) {
                    r.offline = true;
                    showToast({ type: 'warning', title: 'You’re offline. Reconnecting…', text: 'Your own timer keeps running.', id: 'room-offline', duration: 0 });
                }
            }
        });
        setTimeout(() => {
            if (done || room !== r) return;
            roomError('could not join the room channel', new Error('Realtime did not answer in 15 seconds'));
            room = null;
            sb.removeChannel(ch);
            finish('error');
        }, 15000);
    });
}

function roomLeave(quiet) {
    if (!room) return;
    const r = room;
    room = null;
    clearInterval(r.ping);
    try { r.ch.untrack(); } catch {}
    sb.removeChannel(r.ch);
    roomLastTrack = '';
    roomInvited = {};
    closeToastById('room-offline');
    roomSave();
    roomRender();
    roomCloseInvite();
    if (!quiet) showToast({ type: 'info', title: 'You left the room', duration: 3000 });
}

// The toast component has no "close by id": a new toast with the same id replaces the old one, then goes at once
function closeToastById(id) {
    const t = typeof toastList !== 'undefined' && toastList.find((x) => x.opts.id === id);
    if (t) closeToast(t);
}

// ---------- Reactions: 🔥 ☕ 👏 (broadcast to the room, nothing saved) ----------
let roomReactAt = 0;
function roomGotReact(payload) {
    if (!room || !payload || !room.people[payload.key] || !['🔥', '☕', '👏'].includes(payload.e)) return;
    room.people[payload.key].react = { e: payload.e, at: Date.now() };
    roomRender();
}
document.querySelectorAll('[data-room-react]').forEach((b) => b.addEventListener('click', () => {
    if (!room || !room.ready || Date.now() - roomReactAt < 1500) return;
    roomReactAt = Date.now();
    const payload = { key: roomClient, e: b.dataset.roomReact };
    room.ch.send({ type: 'broadcast', event: 'react', payload }).catch(() => {});
    roomGotReact(payload);
}));

// ---------- Starting: create a room if needed, then the invite list ----------
async function roomStart() {
    roomLastOffline = false;
    if (!user) {
        setAccountMenu(true);
        showToast({ type: 'info', title: 'Sign in to focus together', text: 'Friends can join with just a name.' });
        return;
    }
    if (!room) {
        let code = null;
        try {
            const { data, error } = await sb.rpc('create_room');
            if (error) throw error;
            code = data;
        } catch (e) {
            roomError('could not create a room (create_room)', e);
            showToast(roomLastOffline
                ? { type: 'error', title: 'Couldn’t start a room', text: roomFailText() }
                : { type: 'error', title: 'Couldn’t start a room. Try again in a moment.' });
            return;
        }
        if (code === 'limit') { showToast({ type: 'warning', title: 'You’ve started a lot of rooms today', text: 'Try again tomorrow.', duration: 6000 }); return; }
        const res = await roomEnter(code, displayName());
        if (res !== 'joined') {
            if (res !== 'error') console.error(`Rooms: the new room ${code} could not be joined (${res})`);
            showToast(roomLastOffline
                ? { type: 'error', title: 'Couldn’t start a room', text: roomFailText() }
                : { type: 'error', title: 'Couldn’t start a room. Try again in a moment.' });
            return;
        }
        showTab('focus');
    }
    roomOpenInvite();
}

// ---------- The invite list ----------
const roomInviteModal = $('room-invite-modal');

function roomRenderInvite() {
    if (roomInviteModal.hidden) return;
    const signed = !!user && typeof frReady !== 'undefined' && frReady;
    $('room-inv-signin').hidden = !!user;
    const inRoom = new Set(roomPeople().map((p) => p.uid).filter(Boolean));
    const friends = signed ? frSorted() : [];   // friends.js: focusing first, then on break, online, offline
    $('room-inv-empty').hidden = !user || friends.length > 0;
    $('room-inv-list').replaceChildren(...friends.map(({ f, st }) => {
        const row = makeEl('div', 'room-inv-row');
        const online = st.rank < 3;
        row.classList.toggle('off', !online && !inRoom.has(f.user));
        const av = makeEl('span', 'pf-avatar fr-av');
        av.setAttribute('aria-hidden', 'true');
        frAvatar(av, f);
        const dot = makeEl('i', 'fr-dot');
        dot.dataset.s = st.s;
        const wrap = makeEl('span', 'fr-av-wrap');
        wrap.append(av, dot);
        const who = makeEl('span', 'pf-fr-who');
        who.append(makeEl('span', 'pf-fr-name', frName(f)), makeEl('span', 'pf-fr-status', st.text));
        row.append(wrap, who);
        const sent = roomInvited[f.user] && Date.now() - roomInvited[f.user] < ROOM_INVITE_MS;
        if (inRoom.has(f.user)) row.append(makeEl('span', 'room-inv-state in', 'In the room'));
        else if (sent) row.append(makeEl('span', 'room-inv-state', 'Invited · waiting'));
        else if (!online) row.append(makeEl('span', 'room-inv-state', 'Offline'));
        else {
            const b = makeEl('button', 'room-inv-btn', 'Invite');
            b.type = 'button';
            b.setAttribute('aria-label', `Invite ${frName(f)}`);
            b.addEventListener('click', () => roomInvite(f, b));
            row.append(b);
        }
        return row;
    }));
}

async function roomInvite(f, btn) {
    if (!room) return;
    btn.disabled = true;
    let res = null;
    try {
        const { data, error } = await sb.rpc('invite_to_room', { p_friend: f.user, p_room: room.code });
        if (error) throw error;
        res = data;
    } catch {
        btn.disabled = false;
        showToast({ type: 'error', title: 'Couldn’t send the invite', text: 'Check your connection and try again.' });
        return;
    }
    if (res === 'sent' || res === 'waiting') {
        roomInvited[f.user] = Date.now();
        setTimeout(roomRenderInvite, ROOM_INVITE_MS + 500);   // "waiting" goes away by itself
    } else if (res === 'limit') showToast({ type: 'warning', title: 'You’ve sent a lot of invites today', text: 'Try again tomorrow.', duration: 6000 });
    else if (res === 'ended') showToast({ type: 'warning', title: 'This room has ended', duration: 5000 });
    roomRenderInvite();
}

function roomOpenInvite() {
    if (!room) return;
    setAccountMenu(false);
    roomInviteModal.hidden = false;
    roomRenderInvite();
    if (typeof frLoad === 'function') frLoad().then(roomRenderInvite);
    $('room-inv-x').focus();
}
function roomCloseInvite() {
    if (roomInviteModal.hidden) return;
    roomInviteModal.hidden = true;
}

$('room-copy').addEventListener('click', async () => {
    if (!room) return;
    try {
        await navigator.clipboard.writeText(roomLink(room.code));
        showToast({ type: 'success', title: 'Room link copied' });
    } catch {
        $('room-link-text').textContent = roomLink(room.code);
    }
});

// ---------- Getting an invite: a banner on any tab, Join or Not now ----------
async function roomCheckInvites() {
    if (!sb || !user) return;
    let list = [];
    try {
        const { data, error } = await sb.rpc('my_room_invites');
        if (error) return;
        list = Array.isArray(data) ? data : [];
    } catch { return; }
    list.forEach((inv) => {
        if (roomShownInv.has(inv.id) || (room && room.code === inv.room)) return;
        const left = Date.parse(inv.at) + ROOM_INVITE_MS - Date.now();
        if (!(left > 0)) return;
        roomShownInv.add(inv.id);
        let joined = false;
        showToast({
            type: 'info',
            title: `${inv.name || 'A friend'} invites you to focus together`,
            text: 'Your timer keeps running.',
            id: `room-inv-${inv.id}`,
            timer: true,   // shown in Clean mode too
            duration: left,
            action: { label: 'Join', run: async () => {
                joined = true;
                roomDismiss(inv.id);
                const res = await roomEnter(inv.room, displayName());
                if (res === 'joined') showTab('focus');
                else roomShowJoin(inv.room, res);
            } },
            onClose: () => { if (!joined) roomDismiss(inv.id); }   // Not now: silent
        });
    });
}
function roomDismiss(id) {
    sb.from('room_invites').update({ dismissed: true }).eq('id', id).then(() => {}, () => {});
}

// auth.js calls this whenever the account changes
function roomsUserChanged() {
    const id = user ? user.id : null;
    if (id === roomInvUid) return;
    if (roomInvCh && sb) sb.removeChannel(roomInvCh);
    roomInvCh = null;
    roomInvUid = id;
    if (!id || !sb) return;
    roomInvCh = sb.channel(`room-invites:${id}`)
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'room_invites', filter: `to_id=eq.${id}` }, () => roomCheckInvites())
        .subscribe();
    roomCheckInvites();
}

// ---------- Opening a room link: You are invited / full / ended ----------
const roomJoinModal = $('room-join-modal');
let roomJoinCode = null;
const ROOM_JOIN_LABELS = { loading: 'Opening the room', invited: 'You are invited', full: 'This room is full', ended: 'This room has ended', error: 'Couldn’t open the room', signin: 'Sign in to join this room' };
function roomJoinState(s) {
    roomJoinModal.dataset.state = s;
    roomJoinModal.querySelector('[role=dialog]').setAttribute('aria-label', ROOM_JOIN_LABELS[s] || 'Focus room');
}

async function roomShowJoin(code, state) {
    roomJoinCode = code;
    roomJoinModal.hidden = false;
    roomJoinState(state || 'loading');
    $('room-join-msg').textContent = '';
    if (state) return;
    if (!(await sbSession())) { roomJoinState('signin'); return; }   // rooms need an account
    // Peek at who is there, without joining
    let people = {};
    try {
        if (!sb) throw new Error('the Supabase library did not load (check the connection, or a blocker)');
        const { data, error } = await sb.rpc('room_info', { p_code: code });
        if (error) throw error;
        if (!data || !data.exists || data.ended) { roomJoinState('ended'); return; }
        const ch = await roomChannel(code, `peek-${roomClient}`);
        people = await new Promise((resolve) => {
            const t = setTimeout(() => resolve({}), 4000);
            ch.on('presence', { event: 'sync' }, () => { clearTimeout(t); resolve(roomReadPeople(ch)); }).subscribe();
        });
        sb.removeChannel(ch);
    } catch (e) {
        roomError('could not open the room link (room_info)', e);
        roomJoinState('error');
        return;
    }
    const list = Object.values(people);
    if (list.length >= ROOM_MAX) { roomJoinState('full'); return; }
    const first = list.sort((a, b) => (a.at || 0) - (b.at || 0))[0];
    const busy = list.filter((p) => p.s === 'focus' || p.s === 'flow').length;
    $('room-join-title').textContent = first ? `${first.name || 'Someone'} is focusing. Join the room.` : 'Join the focus room.';
    $('room-join-avs').replaceChildren(...list.slice(0, 4).map((p) => roomAvatar(p, 'xs')));
    $('room-join-count').textContent = list.length
        ? `${list.length} ${list.length === 1 ? 'person' : 'people'} here${busy ? ` · ${busy === list.length ? (list.length === 1 ? 'focusing' : 'all focusing') : `${busy} focusing`}` : ''}`
        : 'Nobody here yet';
    $('room-join-name').value = user ? displayName() : '';
    $('room-join-google').hidden = !!user;
    roomJoinState('invited');
    $('room-join-name').focus();
}
function roomCloseJoin() {
    roomJoinModal.hidden = true;
    roomJoinCode = null;
}

$('room-join-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('room-join-name').value.trim();
    if (!name) { $('room-join-msg').textContent = 'Write a name so the others know who you are.'; return; }
    const btn = $('room-join-go');
    btn.disabled = true;
    const res = await roomEnter(roomJoinCode, name);
    btn.disabled = false;
    if (res === 'joined') { roomCloseJoin(); showTab('focus'); return; }
    if (res === 'error') { $('room-join-msg').textContent = 'Couldn’t join. Check your connection and try again.'; return; }
    roomJoinState(res);
});
$('room-join-signin').addEventListener('click', () => $('room-join-google').click());
$('room-join-google').addEventListener('click', () => {
    try { sessionStorage.setItem('clockusRoomLink', roomJoinCode); } catch {}   // back to this room after signing in
    googleBtn.click();
});
$('room-own').addEventListener('click', () => { roomCloseJoin(); roomStart(); });

// ---------- Buttons, closing ----------
$('room-pill').addEventListener('click', roomStart);
$('room-inv-open').addEventListener('click', roomOpenInvite);
$('room-leave').addEventListener('click', () => roomLeave(false));
[[roomInviteModal, roomCloseInvite], [roomJoinModal, roomCloseJoin]].forEach(([m, close]) => {
    m.addEventListener('pointerdown', (e) => { if (e.target === m) close(); });
    m.querySelectorAll('[data-room-close]').forEach((b) => b.addEventListener('click', close));
});
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!roomInviteModal.hidden) { e.stopPropagation(); roomCloseInvite(); } else if (!roomJoinModal.hidden) { e.stopPropagation(); roomCloseJoin(); }
}, true);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { roomCheckInvites(); roomTrack(true); } });
window.addEventListener('pagehide', () => { if (room) try { room.ch.untrack(); } catch {} });

// ---------- On load: a room link, or the room this tab was in before a reload ----------
(function roomStartup() {
    const q = new URLSearchParams(location.search);
    let code = (q.get('room') || '').trim().toLowerCase();
    if (q.has('room')) {
        q.delete('room');
        history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
    }
    try {
        if (!code) { code = sessionStorage.getItem('clockusRoomLink') || ''; }
        sessionStorage.removeItem('clockusRoomLink');
    } catch {}
    if (ROOM_RE.test(code)) { setTimeout(() => roomShowJoin(code), 400); return; }   // after the account is known
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(ROOM_SAVED) || 'null'); } catch {}
    if (saved && ROOM_RE.test(saved.code || '')) {
        roomEnter(saved.code, saved.name).then((res) => {
            if (res === 'ended' || res === 'full' || res === 'signin') roomSave();
            if (res !== 'joined') showToast({ type: 'info', title: res === 'ended' ? 'The room has ended' : 'You left the room', duration: 4000 });
        });
    }
})();

roomRender();
