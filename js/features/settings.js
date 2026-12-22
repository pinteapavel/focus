// Clockus — Settings tab: categories, phone view, export and reset
// Loaded as a classic script (shared global scope). Load order is set in app.html.
// The settings themselves (theme, fonts, accent...) are handled in appearance.js and the account in auth.js.
//
// Two layouts of the same settings, so nothing changes in what a setting does or how it is saved:
// - Phone (700px and under): the list of the sections in app.html, one section opened at a time (as before).
// - Wider (board "Settings, idea A"): search and eight categories on the left, one glass panel with the open category.
//   Each row is moved, as the same element with its listeners, from its section ([data-row]) to its place in a
//   category ([data-slot]), and back when the window becomes phone-sized. A few rows exist only here: other controls
//   for the same setting (font, digit animation, Timer or Flow) and links (profiles, daily target, support, pages).

const setNavItems = document.querySelectorAll('.set-nav-item');
const setCards = document.querySelectorAll('.set-main > .set-card[data-sec]');   // the phone's sections
const setPanel = $('set-panel');
const setPages = [...document.querySelectorAll('.set-page')];
const phoneSettings = window.matchMedia('(max-width: 700px)');
// A phone section opened on a wide screen (Ctrl+K, Clockus Lite): its category
const SET_CAT = { appearance: 'look', 'timer-alerts': 'alerts', notifications: 'alerts' };
let setCat = store.get('setCat', 'look');   // the last category opened, remembered on this device

// ---------- Where the rows are ----------
const setSlots = new Map();   // key → a marker in a category
const setHomes = new Map();   // row → a marker where it sits in the phone's section
document.querySelectorAll('[data-slot]').forEach((el) => {
    const mark = document.createComment(el.dataset.slot);   // a comment, so the CSS of the rows around it is unchanged
    el.replaceWith(mark);
    setSlots.set(el.dataset.slot, mark);
});
document.querySelectorAll('[data-row]').forEach((el) => {
    const mark = document.createComment('');
    el.before(mark);
    setHomes.set(el, mark);
});
let setWide = null;
function placeSettings() {
    const wide = !phoneSettings.matches;
    if (wide === setWide) return;
    setWide = wide;
    setHomes.forEach((home, el) => (wide ? setSlots.get(el.dataset.row) : home).before(el));   // in order, before the marker
    setCards.forEach((c) => { c.hidden = wide; });
    setPanel.hidden = !wide;
    if (wide) { markSetCats(); showSetCat(setCat); } else clearSetSearch();
}

function showSetCat(cat) {
    if (!setPages.some((p) => p.dataset.sec === cat)) cat = 'look';
    setCat = cat;
    store.set('setCat', cat);
    clearSetSearch();
    setPages.forEach((p) => p.classList.toggle('on', p.dataset.sec === cat));
    markSettingsNav(cat);
    renderSetLinks();
}

// Phone: the list opens one category at a time. Wider: the category's page (a phone section: its category).
function openSettingsSection(sec) {
    const card = $(`set-${sec}`);
    if (phoneSettings.matches && card) {
        settingsContainer.dataset.open = sec;
        setCards.forEach((c) => c.classList.toggle('open', c === card));   // the one card shown (app.css)
        window.scrollTo(0, 0);
        const back = card.querySelector('.set-back');
        if (back) back.focus();
    } else if (!phoneSettings.matches) {
        showSetCat(SET_CAT[sec] || sec);
    }
}

function closeSettingsSection() {
    const sec = settingsContainer.dataset.open;
    delete settingsContainer.dataset.open;
    setCards.forEach((c) => c.classList.remove('open'));
    const item = sec && document.querySelector(`.set-nav-item[data-sec="${sec}"]`);
    if (item) item.focus();
}

function markSettingsNav(sec) {
    if (!phoneSettings.matches) sec = setCat;   // wider: the open category stays marked
    setNavItems.forEach((b) => {
        const on = b.dataset.sec === sec;
        b.classList.toggle('on', on);
        if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
}

setNavItems.forEach((b) => b.addEventListener('click', () => openSettingsSection(b.dataset.sec)));
document.querySelectorAll('.set-back').forEach((b) => b.addEventListener('click', closeSettingsSection));
phoneSettings.addEventListener('change', () => {
    delete settingsContainer.dataset.open;
    setCards.forEach((c) => c.classList.remove('open'));
    placeSettings();
});

// ---------- Search (wider): the matching rows of every category in place of the page, each with its category ----------
const setSearch = $('set-search');
const setResults = $('set-results');
// What one result is: a row, a key of Shortcuts, or the whole Theme part of Look
function setUnits(page) {
    const theme = [...page.querySelectorAll('[data-row="theme"]')];
    const rows = [...page.querySelectorAll('.set-row, .set-keys > div, .cr-box')].filter((r) => !r.closest('[hidden]'));
    return (theme.length ? [theme] : []).concat(rows.map((r) => [r]));
}
// What a search looks at: the names (a row's name, a key, the Theme headings and tiles), not the explanations
function setFindText(el) {
    if (el.matches('.cr-box')) return 'Creator code and themes';
    if (el.matches('.set-keys > div, .set-label, .set-anim-label')) return el.textContent;
    const name = el.querySelector(':scope > .set-row-text > :first-child');
    if (name) return name.textContent;
    return [...el.querySelectorAll('.set-tile-name')].map((t) => t.textContent).join(' ');
}

// The grey line under a result: its category (shown only while searching, app.css)
function markSetCats() {
    setPages.forEach((page) => {
        const name = page.querySelector('h3').textContent;
        setUnits(page).forEach(([el]) => { (el.querySelector('.set-row-text, dt') || el).dataset.cat = name; });
    });
}

function runSetSearch() {
    const typed = setSearch.value.trim();
    const q = typed.toLowerCase();
    settingsContainer.classList.toggle('searching', !!q);
    setPanel.querySelectorAll('.hit').forEach((el) => el.classList.remove('hit'));
    setPanel.querySelectorAll('details').forEach((d) => {   // "More options" opens while searching
        if (q && !('was' in d.dataset)) { d.dataset.was = d.open ? '1' : ''; d.open = true; }
        if (!q && 'was' in d.dataset) { d.open = !!d.dataset.was; delete d.dataset.was; }
    });
    if (!q) { setResults.textContent = ''; return; }
    let n = 0;
    setPages.forEach((page) => setUnits(page).forEach((els) => {
        if (!els.some((el) => setFindText(el).toLowerCase().includes(q))) return;
        els.forEach((el) => el.classList.add('hit'));
        n += 1;
    }));
    setResults.textContent = n ? `${n} ${n === 1 ? 'result' : 'results'} for “${typed}”` : `No settings match “${typed}”`;
}
function clearSetSearch() {
    if (!setSearch.value) return;
    setSearch.value = '';
    runSetSearch();
}
setSearch.addEventListener('input', runSetSearch);
setSearch.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();   // clears the search, nothing else
    clearSetSearch();
});

// ---------- Look › Theme (wider): the chips show one row of themes; All, the default, shows every row (app.css) ----------
const themeChips = document.querySelectorAll('.set-chip[data-theme-row]');   // not the panel, which holds the choice
themeChips.forEach((c) => c.addEventListener('click', () => {
    setPanel.dataset.themeRow = c.dataset.themeRow;
    press(themeChips, (b) => b === c);   // appearance.js
}));

// ---------- The rows that only link somewhere (wider) ----------
const spProfiles = $('sp-profiles');
const spGoal = $('sp-goal');
function renderSetLinks() {
    const p = tpActive();
    spProfiles.textContent = `${p.name} · ${tpLen(p)} \u203A`;
    spGoal.textContent = goals ? `${fmtGoal(goals.focus)} \u203A` : 'Set \u203A';
    $('sp-profile-row').hidden = !(typeof user !== 'undefined' && user);
}
spProfiles.addEventListener('click', () => {
    showTab('focus');
    requestAnimationFrame(() => tpList(true));   // the profiles list on Focus (profiles.js)
});
spGoal.addEventListener('click', openGoalEditor);   // goals.js
$('sp-profile').addEventListener('click', () => { setAccountMenu(true); openEdit(); });   // profile.js
// The daily target after the editor closes
new MutationObserver(() => { if (setWide) renderSetLinks(); }).observe($('goals-modal'), { attributes: true, attributeFilter: ['hidden'] });

// Phone list: a short summary next to each category ("Dark · Violet", "Sora · 24h", "Synced")
function renderSettingsSummary() {
    const name = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    const swatch = [...document.querySelectorAll('.swatch[data-color]')].find((b) => b.dataset.color.toLowerCase() === accentNow().toLowerCase());
    const themeTile = document.querySelector(`[data-theme-choice="${ui.theme}"] .set-tile-name`);
    const creator = creatorNow();
    $('sum-appearance').textContent = `${creator ? creator.name || 'Creator' : themeTile ? themeTile.textContent : name(ui.theme)} · ${swatch ? swatch.getAttribute('aria-label') : 'Custom'}`;
    const font = document.querySelector(`[data-font-choice="${ui.font}"] span:last-child`);
    $('sum-clock').textContent = `${font ? font.textContent : ''} · ${ui.format}h`;
    $('sum-account').textContent = typeof user !== 'undefined' && user ? 'Synced' : 'Signed out';
    if (setWide) renderSetLinks();
}

// ---------- Export my data: JSON (also importable) or CSV, with tasks, sessions, goals and settings ----------
// Signed in: the newest copy is fetched from the cloud first. Signed out: what is saved in this browser.
const exportBtn = $('export-btn');
const exportCsvBtn = $('export-csv-btn');
const importBtn = $('import-btn');
const importFile = $('import-file');

async function exportData() {
    try {
        if (user && typeof loadCloud === 'function') await loadCloud();
    } catch {}   // offline: the copy in this browser is exported
    return {
        app: 'Clockus',
        exportedAt: new Date().toISOString(),
        account: user ? (user.email || null) : null,
        tasks: tasks.map((t) => ({
            id: t.id, text: t.text, done: t.done, doneOn: t.doneOn || null, note: t.note || null,
            date: t.date || null, time: t.time || null, minutes: t.time ? t.dur || DEFAULT_DUR : null
        })),
        settings: {
            timer: { focus: settings.focus, break: settings.brk, at: settings.at || 0 },
            appearance: ui,
            goals
        },
        stats: {
            focusMinutesByDay: Object.fromEntries(Object.entries(totalsByDay()).sort().map(([d, ms]) => [d, Math.round(ms / 60000)])),
            sessions: sessions.map((s) => ({ id: s.id, start: new Date(s.s).toISOString(), end: new Date(s.e).toISOString(), task: s.x || null }))
        }
    };
}

// One CSV table: the first column says what each row is (task, session, goal, setting)
const CSV_HEAD = ['type', 'text', 'done', 'done_on', 'day', 'time', 'minutes', 'note', 'start', 'end', 'key', 'value'];
function csvOf(d) {
    const row = (o) => CSV_HEAD.map((k) => {
        let v = o[k] === undefined || o[k] === null ? '' : String(o[k]);
        if (/^[=+\-@\t\r]/.test(v) && k !== 'day' && k !== 'time') v = "'" + v;   // a spreadsheet must not run it as a formula
        return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
    }).join(',');
    const rows = [CSV_HEAD.join(',')];
    d.tasks.forEach((t) => rows.push(row({ type: 'task', text: t.text, done: t.done, done_on: t.doneOn, day: t.date, time: t.time, minutes: t.minutes, note: t.note })));
    d.stats.sessions.forEach((s) => rows.push(row({ type: 'session', text: s.task, start: s.start, end: s.end, minutes: Math.round((Date.parse(s.end) - Date.parse(s.start)) / 60000) })));
    Object.entries(d.stats.focusMinutesByDay).forEach(([day, m]) => rows.push(row({ type: 'focus_day', day, minutes: m })));
    const g = d.settings.goals;
    if (g) Object.entries(g).forEach(([k, v]) => rows.push(row({ type: 'goal', key: k, value: Array.isArray(v) ? v.join(' ') : v })));
    const flat = { 'timer.focus': d.settings.timer.focus, 'timer.break': d.settings.timer.break };
    Object.entries(d.settings.appearance).forEach(([k, v]) => { flat['appearance.' + k] = v !== null && typeof v === 'object' ? JSON.stringify(v) : v; });
    Object.entries(flat).forEach(([k, v]) => rows.push(row({ type: 'setting', key: k, value: v })));
    return rows.join('\r\n') + '\r\n';
}

function download(content, type, name) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function wireExport(btn, make) {
    btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const label = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Preparing…';
        try { make(await exportData()); } finally { btn.textContent = label; btn.disabled = false; }
    });
}
wireExport(exportBtn, (d) => download(JSON.stringify(d, null, 2), 'application/json', `clockus-data-${dayKey()}.json`));
// The BOM makes Excel read the file as UTF-8, so ă, â, î, ș, ț stay intact
wireExport(exportCsvBtn, (d) => download('\uFEFF' + csvOf(d), 'text/csv;charset=utf-8', `clockus-data-${dayKey()}.csv`));

// ---------- Import: a JSON made by Export data. Adds what is missing; nothing is deleted or doubled. ----------
function importError(text) { showToast({ type: 'error', title: 'Could not import', text }); }

importBtn.addEventListener('click', () => importFile.click());
importFile.addEventListener('change', async () => {
    const file = importFile.files[0];
    importFile.value = '';   // the same file can be chosen again
    if (!file) return;
    let d = null;
    if (file.size <= 5e6) {
        try { d = JSON.parse((await file.text()).replace(/^\uFEFF/, '')); } catch {}
    }
    if (!d || d.app !== 'Clockus' || !Array.isArray(d.tasks)) {
        importError('This is not a Clockus export. Choose the .json file from Export data (JSON), not the CSV.');
        return;
    }
    // Tasks: the same text on the same day is the same task
    const key = (t) => `${t.text}|${t.date || ''}`;
    const have = new Set(tasks.map(key));
    let id = Date.now();
    const added = [];
    for (const r of d.tasks) {
        const text = r && typeof r.text === 'string' ? r.text.trim().slice(0, 120) : '';
        if (!text) continue;
        const t = { id, text, done: r.done === true, doneOn: null, pAt: Date.now() };
        if (t.done) t.doneOn = typeof r.doneOn === 'string' && !isNaN(Date.parse(r.doneOn)) ? r.doneOn : today();
        if (typeof r.note === 'string' && r.note) t.note = r.note.slice(0, 2000);
        setPlanFields(t, [r.date, r.time, r.minutes]);
        if (have.has(key(t))) continue;
        have.add(key(t));
        id++;
        tasks.push(t);
        added.push(t);
    }
    // Sessions, goals, timer and look go through the same merge as a sync: the newer one wins, sessions join by id
    const st = d.settings && typeof d.settings === 'object' ? d.settings : {};
    const incoming = (d.stats && Array.isArray(d.stats.sessions) ? d.stats.sessions : []).map((x) => {
        const s = Date.parse(x && x.start);
        return { id: x && typeof x.id === 'string' ? x.id : `imp-${s}`, s, e: Date.parse(x && x.end), t: null, x: x && x.task };
    });
    const known = new Set(sessions.map((s) => s.id));
    const remote = { sessions: incoming };
    if (st.goals && typeof st.goals === 'object') remote.goals = st.goals;
    if (st.appearance && typeof st.appearance === 'object' && !Array.isArray(st.appearance)) remote.ui = st.appearance;
    if (st.timer && typeof st.timer === 'object') remote.timer = { focus: st.timer.focus, brk: st.timer.break, at: st.timer.at };
    applyRemoteSettings(remote, { quiet: true });
    const newSessions = sessions.filter((s) => !known.has(s.id) && incoming.some((i) => i.id === s.id)).length;
    renderTasks();   // saves and redraws
    added.forEach(cloudUpsert);
    pushSettings();
    showToast({ type: 'success', title: 'Import done', text: `${added.length} new tasks, ${newSessions} new focus sessions. What you already had was kept.` });
});

// ---------- Reset on this device: clears local data only, the cloud copy stays ----------
$('reset-btn-local').addEventListener('click', async () => {
    const msg = user
        ? 'Clear all Clockus data on this device? Your cloud copy stays, and you will need to sign in again.'
        : 'Clear all Clockus data on this device? You are not signed in, so your tasks and focus history will be gone.';
    if (!window.confirm(msg)) return;
    if (user) await flushSettings();   // send the last changes first
    store.set = () => {};              // nothing may write back while the page closes (e.g. the focus log)
    try { localStorage.clear(); } catch {}
    location.reload();
});

placeSettings();
