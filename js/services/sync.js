// Clockus — cloud sync with Supabase (tasks, settings, focus log), and sync between tabs of one browser
// Loaded as a classic script (shared global scope). Load order is set in app.html.
//
// How devices stay in step:
// - Tasks are rows in the `tasks` table. A change that could not be uploaded (offline) is remembered
//   ("dirty") and sent again on the next sync, so it is never replaced by the older cloud copy.
// - Everything else is one JSON record in `user_settings`. Before saving it, the app reads the cloud copy
//   and merges it, so one device never wipes out what another saved in the meantime:
//   focus time and sessions add up per device, the plan of each task / the look / the timer / the goals
//   keep the newest change (each carries the time it was changed).

// ---------- Cloud sync (Supabase) ----------
const SUPABASE_URL = 'https://bdlrjmcrmlaqwuzynvtz.supabase.co';
const SUPABASE_KEY = 'sb_publishable_vWR5en-EDQdOO66ZbOzklQ_E1PdcAKI';

const googleBtn = $('google-btn');
const signoutBtn = $('signout-btn');
const accountOut = $('account-out');
const accountIn = $('account-in');
const accountEmail = $('account-email');
const accountNote = $('account-note');
const syncStatus = $('sync-status');

// Without an account nothing goes to Supabase: its library (js/vendor/) is loaded only when the person signs in, when a
// session is already saved in this browser, or when Google sends them back after signing in.
let sb = null;
let sbLoading = null;
function loadSupabase() {
    if (!sbLoading) sbLoading = new Promise((resolve) => {
        const s = document.createElement('script');
        s.src = 'js/vendor/supabase.min.js?v=2.45.4';
        s.onload = () => { try { sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY); } catch {} resolve(sb); };
        s.onerror = () => { sbLoading = null; resolve(null); };
        document.head.append(s);
    });
    return sbLoading;
}
function sbHint() {
    try {
        if (sessionStorage.getItem('clockusSignIn') === '1') return true;
        for (let i = 0; i < localStorage.length; i++) if (/^sb-.*-auth-token$/.test(localStorage.key(i))) return true;
    } catch {}
    return /[#&?](access_token|code|error_description)=/.test(location.hash + location.search);
}
// The saved session, or null for sure (no hint: Supabase is not even loaded)
const sbSession = () => (sbHint()
    ? loadSupabase().then((c) => (c ? c.auth.getSession().then(({ data }) => data && data.session) : null)).catch(() => null)
    : Promise.resolve(null));
let user = null;
let pending = 0;

// due_date: the task's day (a date, no time), or null. Until the column is added in Supabase
// (docs/sql/tasks-due-date.sql), rows are sent without it and the day travels only in data.plan.
let dueCol = true;
// note: the task's note (plain text, up to 2000 characters). Until the column is added in Supabase
// (docs/sql/tasks-note.sql), rows are sent without it and notes stay on this device.
let noteCol = true;
const toRow = (t) => {
    const row = { id: t.id, text: t.text, done: t.done, done_on: t.doneOn };
    if (dueCol) row.due_date = t.date || null;
    if (noteCol) row.note = t.note || null;
    return row;
};
const fromRow = (r) => {
    const t = { id: Number(r.id), text: r.text, done: r.done, doneOn: r.done_on };
    const due = typeof r.due_date === 'string' ? r.due_date.slice(0, 10) : null;
    if (isDayKey(due)) t.date = due;
    if ('note' in r) t.note = typeof r.note === 'string' ? r.note.slice(0, 2000) : '';
    return t;
};
const missingCol = (error, col) => !!error && new RegExp(col).test(`${error.message || ''} ${error.details || ''}`);

// Upserts task rows; if the database has no due_date or note column yet, sends them again without it
async function upsertTasks(list) {
    let res = await sb.from('tasks').upsert(list.map(toRow));
    for (let i = 0; i < 2 && res.error; i++) {
        if (dueCol && missingCol(res.error, 'due_date')) dueCol = false;
        else if (noteCol && missingCol(res.error, 'note')) noteCol = false;
        else break;
        res = await sb.from('tasks').upsert(list.map(toRow));
    }
    // Sent without the note column: remember which notes the cloud does not have yet
    if (!res.error && !noteCol && list.some((t) => t.note)) {
        list.forEach((t) => { if (t.note) noteUnsent.add(t.id); });
        store.set('noteUnsent', [...noteUnsent]);
    }
    return res;
}
const noteUnsent = new Set(store.get('noteUnsent', []));

// Settings › Account and data: a short state ("Up to date") and when the last sync worked
let lastSyncedAt = 0;
function setSync(msg) {
    const ok = msg === 'Synced';
    if (ok) lastSyncedAt = Date.now();
    syncStatus.textContent = ok ? 'Up to date' : msg.startsWith('Syncing') ? 'Syncing…' : msg.startsWith('Offline') ? 'Offline'
        : msg === 'Not signed in' ? msg : 'Not synced';
    syncStatus.parentElement.dataset.state = ok ? 'ok' : msg.startsWith('Syncing') ? 'busy' : 'off';
    syncStatus.parentElement.title = msg;
    renderSyncWhen();
    if (typeof renderAccountMenu === 'function') renderAccountMenu();   // the avatar menu in the top bar
}

function renderSyncWhen() {
    const el = $('sync-when');
    if (!user) { el.textContent = 'Sign in to sync.'; return; }
    if (!lastSyncedAt) { el.textContent = 'Changes are saved on this device and sent when you are online.'; return; }
    const min = Math.floor((Date.now() - lastSyncedAt) / 60000);
    el.textContent = `Last synced ${min < 1 ? 'a moment ago' : min < 60 ? `${min} min ago` : `at ${clockTime(lastSyncedAt)}`}.`;
}
setInterval(renderSyncWhen, 30000);

// Runs one request; true when it worked
async function track(query) {
    pending++;
    try {
        const { error } = await query;
        setSync(error ? 'Sync failed. Changes are saved on this device.' : 'Synced');
        return !error;
    } catch {
        setSync('Offline. Changes are saved on this device.');
        return false;
    } finally {
        pending--;
    }
}

// ---------- Tasks not uploaded yet ----------
// up: tasks added or changed here since their last successful upload; del: tasks deleted here
const dirtyUp = new Set(store.get('dirtyUp', []));
const dirtyDel = new Set(store.get('dirtyDel', []));
const upSeq = {};
function saveDirty() {
    store.set('dirtyUp', [...dirtyUp]);
    store.set('dirtyDel', [...dirtyDel]);
}

function cloudUpsert(t) {
    dirtyUp.add(t.id);   // also when signed out: uploaded at the next sign-in
    saveDirty();
    if (!linked()) return;
    const seq = upSeq[t.id] = (upSeq[t.id] || 0) + 1;
    track(upsertTasks([t])).then((ok) => {
        if (ok && upSeq[t.id] === seq) { dirtyUp.delete(t.id); saveDirty(); }   // only if not changed again meanwhile
    });
}

// Nothing goes up until this browser is linked to the signed in account (loadCloud, after the question below)
const linked = () => !!(sb && user && store.get('acct', null) === user.id);

function cloudDelete(ids) {
    if (!ids.length) return;
    ids.forEach((id) => { dirtyUp.delete(id); dirtyDel.add(id); });
    saveDirty();
    if (!linked()) return;
    track(sb.from('tasks').delete().in('id', ids)).then((ok) => {
        if (ok) { ids.forEach((id) => dirtyDel.delete(id)); saveDirty(); }
    });
}

// ---------- Settings record ----------
function settingsPayload() {
    const data = { timer: settings, ui, order: tasks.map((t) => t.id), focus: focusLog, plan: planMap(), planV: 3, sessions, goals: goalsPayload(),
        focusLongest, records: store.get('records', {}) };   // Longest session and the other records (focus-log.js, stats.js)
    // profile.js: the display name and choices of the profile pop-up, and the all-time counters (focus, tasks done)
    if (typeof profilePayload === 'function') Object.assign(data, profilePayload());
    return data;
}

// The other version wins when it is at least as new (records from older versions have no time: 0)
const isNewer = (remote, local) => (Number(remote && remote.at) || 0) >= (Number(local && local.at) || 0);

// Brings in what another device saved. Safe to run any time: nothing newer on this device is replaced.
// quiet: the caller redraws the task list itself.
function applyRemoteSettings(data, opts = {}) {
    if (data.ui && 'ambient' in data.ui) pushSettings();   // the removed ambient sound: the next save drops it from the cloud copy
    if (data.focusLongest) mergeLongest(data.focusLongest);   // before the focus log, whose pruning updates the records
    if (data.records) mergeRecords(data.records);
    if (data.focus) mergeFocus(data.focus);
    if (typeof applyRemoteProfile === 'function') applyRemoteProfile(data);   // profile.js
    if (data.sessions) mergeSessions(data.sessions);
    if (data.goals) applyRemoteGoals(data.goals);
    if (data.plan && typeof data.plan === 'object') {
        const legacy = !(data.planV >= 3) && Array.isArray(data.order) ? new Set(data.order.map(Number)) : new Set();
        const before = JSON.stringify(planMap());
        mergePlan(data.plan, legacy);
        // redraw only when something changed, so a task being edited right now is not interrupted
        if (!opts.quiet && JSON.stringify(planMap()) !== before) renderTasks();
    }
    if (data.timer && isNewer(data.timer, settings)) tpFromRemote(data.timer);   // the timer profiles (profiles.js)
    if (data.ui && isNewer(data.ui, ui)) {
        ui.theme = data.ui.theme;   // checked below, after an old theme name (Wine, Electric Blue) is moved to the new one
        ui.bg = BACKGROUNDS.includes(data.ui.bg) ? data.ui.bg : 'solid';
        ui.format = data.ui.format === '12' ? '12' : '24';
        ui.seconds = data.ui.seconds !== false;
        ui.font = ['sora', 'dmsans', 'bricolage'].includes(data.ui.font) ? data.ui.font : 'sora';   // a removed font (Inter, Mono) becomes Sora
        if (TEXT_WEIGHTS.includes(Number(data.ui.textWeight))) ui.textWeight = Number(data.ui.textWeight);
        for (const f of Object.keys(FONT_WEIGHTS)) {
            const w = Number(data.ui.weights && data.ui.weights[f]);
            if (FONT_WEIGHTS[f].includes(w)) ui.weights[f] = w;
        }
        if (typeof data.ui.animations === 'boolean') ui.animations = data.ui.animations;
        if (['classic', 'blur', 'roll'].includes(data.ui.clockMotion)) ui.clockMotion = data.ui.clockMotion;
        else if (data.ui.clockMotion === 'swipe') ui.clockMotion = 'blur';   // Swipe was removed
        if (GLOW_LEVELS.includes(data.ui.glow)) ui.glow = data.ui.glow;   // Glow (appearance.js)
        if (['off', 'on'].includes(data.ui.clockShadow)) ui.clockShadow = data.ui.clockShadow;   // Clock shadow (appearance.js)
        if (['small', 'medium', 'large'].includes(data.ui.clockSize)) ui.clockSize = data.ui.clockSize;   // Clock size (appearance.js)
        if (typeof data.ui.tasksPanel === 'boolean') ui.tasksPanel = data.ui.tasksPanel;   // the Tasks panel on Focus, open or closed (tasks-panel.js)
        if (typeof data.ui.moreGrads === 'boolean') ui.moreGrads = data.ui.moreGrads;   // Gradients › Show all (appearance.js)
        if (typeof data.ui.gradMotion === 'boolean') ui.gradMotion = data.ui.gradMotion;   // Gradients › Slow motion (appearance.js)
        // Clockus Lite (lite.js): the Today card hidden until, and the sessions finished on a phone (never counts down)
        if (Number.isFinite(Number(data.ui.liteHide))) ui.liteHide = Number(data.ui.liteHide);
        if (Number(data.ui.liteDone) > (Number(ui.liteDone) || 0)) ui.liteDone = Math.floor(Number(data.ui.liteDone));   // More colours in Settings › Appearance (appearance.js)
        if (['week', 'month'].includes(data.ui.tasksCal) && data.ui.tasksCal !== ui.tasksCal) {   // the calendar in the Tasks panel (tasks-cal.js)
            ui.tasksCal = data.ui.tasksCal;
            if (typeof tcSyncMode === 'function') tcSyncMode();
        }
        if (GLASS_LEVELS.includes(data.ui.glass)) ui.glass = data.ui.glass;   // Glass (appearance.js)
        if (THEMES.includes(data.ui.lastFree)) ui.lastFree = data.ui.lastFree;   // the last free theme, for when Plus ends (plus.js)
        if (data.ui.friends && typeof data.ui.friends === 'object') {   // What friends see (friends.js)
            ui.friends = data.ui.friends;
            if (typeof frPrivacyChanged === 'function') setTimeout(frPrivacyChanged, 0);
        }
        if (/^#[0-9a-f]{6}$/i.test(data.ui.accent)) ui.accent = data.ui.accent;
        if (typeof data.ui.creator === 'string') ui.creator = cleanCodes([data.ui.creator])[0] || '';   // the creator theme in use (creators.js)
        if (typeof data.ui.ownAccent === 'string') ui.ownAccent = data.ui.ownAccent;
        migrateTheme(ui);   // appearance.js
        if (!THEMES.includes(ui.theme)) ui.theme = 'dark';
        ui.at = Number(data.ui.at) || 0;
        store.set('ui', ui);
        applyUi();
    }
    // Creator themes: unlocked on one device means unlocked on all, whichever look is newer
    const codes = cleanCodes(data.ui && data.ui.creators).filter((c) => !ui.creators.includes(c));
    if (codes.length) {
        ui.creators.push(...codes);
        store.set('ui', ui);
        applyUi();
    }
    // The first-visit tour (onboarding.js): seen on one device means seen on all, whichever look is newer
    if (data.ui && data.ui.onboarded === true && !ui.onboarded) {
        ui.onboarded = true;
        store.set('ui', ui);
    }
}

// Saving is "read, merge, write", one at a time, and grouped when many changes come at once
let pushTimer = null;
let pushing = null;
let pushAgain = false;

function pushSettings() {
    if (!linked()) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(flushSettings, 400);
}

async function flushSettings() {
    clearTimeout(pushTimer);
    if (!linked()) return;
    if (pushing) { pushAgain = true; return pushing; }
    const uid = user.id;
    pending++;
    pushing = (async () => {
        try {
            const { data: s, error } = await sb.from('user_settings').select('data').maybeSingle();
            if (error) throw error;
            if (!user || user.id !== uid) return;
            if (s && s.data) applyRemoteSettings(s.data);
            const { error: e2 } = await sb.from('user_settings').upsert({ user_id: uid, data: settingsPayload() });
            if (e2) throw e2;
            setSync('Synced');
        } catch {
            setSync('Offline. Changes are saved on this device.');
        } finally {
            pending--;
        }
    })();
    await pushing;
    pushing = null;
    if (pushAgain) { pushAgain = false; return flushSettings(); }
}

// ---------- Load from the cloud ----------
async function loadCloud() {
    if (!sb || !user || pending) return;
    const uid = user.id;
    setSync('Syncing…');
    pending++;
    try {
        // Data made in this browser without an account goes up only if the person says so (askGuestUpload)
        const acct = store.get('acct', undefined);
        const fromGuest = acct === undefined ? !store.get('synced:' + uid, false) : acct !== uid;
        if (fromGuest && !askGuestUpload()) { setGuestDataAside(uid); return; }   // the page reloads
        if (!user || user.id !== uid) return;
        store.set('acct', uid);
        // First, what this device could not send before
        if (dirtyDel.size) {
            const ids = [...dirtyDel];
            const { error } = await sb.from('tasks').delete().in('id', ids);
            if (!error) { ids.forEach((id) => dirtyDel.delete(id)); saveDirty(); }
        }
        const { data: remote, error } = await sb.from('tasks').select('*').order('id');
        if (error) throw error;
        if (!user || user.id !== uid) return;

        const remoteIds = new Set(remote.map((r) => Number(r.id)));
        // The rows show whether the due_date column exists yet
        if (remote.length) dueCol = 'due_date' in remote[0];
        if (remote.length) noteCol = 'note' in remote[0];
        const rowDue = new Map(remote.map((r) => [Number(r.id), fromRow(r).date || null]));
        const firstTime = !store.get('synced:' + uid, false);
        const mine = tasks.filter((t) => dirtyUp.has(t.id) || (firstTime && !remoteIds.has(t.id)));
        if (mine.length) {
            const { error: e2 } = await upsertTasks(mine);
            if (e2) throw e2;
            mine.forEach((t) => dirtyUp.delete(t.id));
            saveDirty();
        }
        store.set('synced:' + uid, true);

        // The cloud rows, with this device's version of the ones it just sent, minus pending deletions.
        // Day / time / length are not columns: carry them over from this device, then merge the cloud plan.
        const local = new Map(tasks.map((t) => [t.id, t]));
        const merged = new Map();
        remote.forEach((r) => { if (!dirtyDel.has(Number(r.id))) merged.set(Number(r.id), fromRow(r)); });
        mine.forEach((t) => merged.set(t.id, fromRow(toRow(t))));
        tasks = [...merged.values()].map((t) => {
            const old = local.get(t.id);
            if (old) { setPlanFields(t, [old.date, old.time, old.dur]); t.pAt = old.pAt || 0; }
            // No note column in the cloud yet: the note stays the one on this device
            if (old && (!('note' in t) || (noteCol && noteUnsent.has(t.id))) && old.note) t.note = old.note;
            if (!t.note) delete t.note;
            return t;
        });

        const { data: s, error: e3 } = await sb.from('user_settings').select('data').maybeSingle();
        if (e3) throw e3;
        if (!user || user.id !== uid) return;
        const data = (s && s.data) || {};
        if (Array.isArray(data.order)) {
            const pos = new Map(data.order.map((id, i) => [Number(id), i]));
            const rank = (t) => (pos.has(t.id) ? pos.get(t.id) : Infinity);
            tasks.sort((a, b) => (rank(a) === rank(b) ? a.id - b.id : rank(a) - rank(b)));
        } else {
            tasks.sort((a, b) => a.id - b.id);
        }
        applyRemoteSettings(data, { quiet: true });
        // Saved by a version from before "To do = today": its tasks without a day were meant for now
        if (!(data.planV >= 2)) giveUndatedToday();
        renderTasks();
        // Fill the due_date column for tasks whose day it does not hold yet (older tasks, or older versions)
        if (dueCol) tasks.forEach((t) => { if (rowDue.has(t.id) && rowDue.get(t.id) !== (t.date || null)) cloudUpsert(t); });
        // The note column exists now: send the notes written before it was there
        if (noteCol && noteUnsent.size) {
            tasks.forEach((t) => { if (noteUnsent.has(t.id) && t.note) cloudUpsert(t); });
            noteUnsent.clear();
            store.set('noteUnsent', []);
        }
        setSync('Synced');
    } catch {
        setSync('Sync failed. Working offline.');
    } finally {
        pending--;
    }
    pushSettings();   // send back the merged result (this device may have had newer changes)
}

// ---------- Data from before signing in ----------
// Everything this browser saved without an account: tasks, focus, goals, but also the look, the timer and the rest.
// Not: the Supabase session, this device's id, and the keys of this mechanism itself.
const KEEP_KEYS = /^(sb-.*|deviceId|guestData|acct)$/;
const guestKeys = () => { const k = []; try { for (let i = 0; i < localStorage.length; i++) if (!KEEP_KEYS.test(localStorage.key(i))) k.push(localStorage.key(i)); } catch {} return k; };
function askGuestUpload() {
    if (!guestKeys().length) return true;
    return window.confirm('This browser has data made without an account: tasks, focus time, goals, settings and the look.\n\n'
        + 'OK: add it to your account (it is uploaded to Clockus).\n'
        + 'Cancel: upload nothing. It stays only in this browser and comes back when you sign out.');
}
// Cancel: every local key is put aside (in this browser only), the page starts again empty for the account
function setGuestDataAside(uid) {
    const saved = {};
    for (const k of guestKeys()) { saved[k] = localStorage.getItem(k); localStorage.removeItem(k); }
    store.set('guestData', saved);
    store.set('acct', uid);
    location.reload();
}
// Sign-out: what was put aside comes back as it was (auth.js). False when there was nothing.
function restoreGuestData() {
    const saved = store.get('guestData', null);
    if (!saved || typeof saved !== 'object') return false;
    for (const k of guestKeys()) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(saved)) if (typeof v === 'string') localStorage.setItem(k, v);
    localStorage.removeItem('guestData');
    return true;
}
// The local copy of the data, emptied (sign-out, or the guest data set aside)
function clearLocalData() {
    tasks = [];
    dirtyUp.clear();
    dirtyDel.clear();
    saveDirty();
    for (const dev of Object.keys(focusLog)) delete focusLog[dev];
    store.set('focus', focusLog);
    sessions = [];
    saveSessions();
    goals = null;
    store.set('goals', null);
    store.set('goalsOffAt', 0);
}

// ---------- Tabs of the same browser ----------
// They share this browser's storage: when another tab saves, take its version instead of overwriting it.
window.addEventListener('storage', (e) => {
    if (e.storageArea !== localStorage || e.newValue === null) return;
    switch (e.key) {
        case 'tasks':
            tasks = store.get('tasks', []);
            renderTasks();
            break;
        case 'currentTask':
            currentTaskId = store.get('currentTask', null);
            renderTasks();
            break;
        case 'focus':
            mergeFocus(store.get('focus', {}));
            break;
        case 'sessions':
            mergeSessions(store.get('sessions', []));
            break;
        case 'goals':
            goals = cleanGoals(store.get('goals', null));
            refreshGoals();
            break;
        case 'ui':
        case 'settings':
            applyRemoteSettings(e.key === 'ui' ? { ui: store.get('ui', {}) } : { timer: store.get('settings', {}) });
            break;
        case 'dirtyUp':
        case 'dirtyDel':
            (e.key === 'dirtyUp' ? dirtyUp : dirtyDel).clear();
            store.get(e.key, []).forEach((id) => (e.key === 'dirtyUp' ? dirtyUp : dirtyDel).add(id));
            break;
    }
});
