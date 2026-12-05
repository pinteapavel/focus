// Clockus — Ctrl+K (⌘K on a Mac): the command palette
// Loaded as a classic script (shared global scope). Load order is set in app.html (after onboarding.js).
//
// Opens on every tab, also while a session runs; Esc closes it. A centred frosted panel over the dimmed page.
// Empty: Suggested (Start focus with the active profile, Add a task, Clean mode), Go to (the tabs) and Recent (the
// last 3 commands, this device). Typing searches one ranked list: actions, tabs, themes, timer profiles, settings
// and tasks, best match first. A leading ">" turns the text into "Add … to today" / "Add … for tomorrow", with the
// matching tasks under it to start a session on. ↑ ↓ move, Enter runs; each row shows its own shortcut.

const cmdk = $('cmdk');
const cmdkInput = $('cmdk-input');
const cmdkList = $('cmdk-list');
const CMDK_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
if (CMDK_MAC) $('cmdk-mod').textContent = '⌘';

let cmdkItems = [];    // the rows shown, in order
let cmdkAt = 0;        // the highlighted row
let cmdkBack = null;   // where the focus goes back to

// ---------- Recent (this device) ----------
const cmdkRecent = () => (Array.isArray(store.get('cmdkRecent', null)) ? store.get('cmdkRecent', null) : []);
function cmdkRemember(id) {
    store.set('cmdkRecent', [id, ...cmdkRecent().filter((x) => x !== id)].slice(0, 3));
}

// ---------- Everything it can do ----------
const cmdkTab = (tab) => () => showTab(tab);

function cmdkClean() {
    if (!['clock', 'focus'].includes(document.body.dataset.tab)) showTab('focus');
    setClean(!document.body.classList.contains('clean'));
}

// "light" or "dark", from the colour a theme's tile shows
function cmdkTone(rgb) {
    const n = (rgb.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
    return n.length === 3 && n[0] * 0.299 + n[1] * 0.587 + n[2] * 0.114 > 140 ? 'light' : 'dark';
}

// Settings at that row: the tab, its section (a phone opens it like the list does), the row in view, briefly marked
function cmdkSetting(row, sec) {
    showTab('settings');
    openSettingsSection(sec);
    requestAnimationFrame(() => {
        row.scrollIntoView({ block: 'center', behavior: 'auto' });
        row.classList.remove('cmdk-flash');
        void row.offsetWidth;
        row.classList.add('cmdk-flash');
        const ctl = row.querySelector('button:not(:disabled), input, select');
        if (ctl) ctl.focus({ preventScroll: true });
    });
}

// The Tasks panel on that task (all days shown, so it is in the list)
function cmdkTask(t) {
    if (typeof tcShow === 'function' && tcDay && tcDay !== t.date) tcShow(null);
    openTasks();
    requestAnimationFrame(() => {
        const li = todoList.querySelector(`li[data-id="${t.id}"]`);
        if (!li) return;
        li.scrollIntoView({ block: 'center' });
        li.classList.remove('cmdk-flash');
        void li.offsetWidth;
        li.classList.add('cmdk-flash');
        const box = li.querySelector('input');
        if (box) box.focus({ preventScroll: true });
    });
}

function cmdkFocusOn(t) {
    if (running) { setCurrentTask(t.id); showTab('focus'); }
    else homeStart(t.id);   // home.js: the task becomes current, the session starts, Focus opens
}

function cmdkAdd(text, tomorrow) {
    const day = tomorrow ? addDays(dayKey(), 1) : dayKey();
    addTask(text, day);   // tasks.js
    showToast({ type: 'success', title: tomorrow ? 'Added for tomorrow' : 'Added to today', text });
}

// Visible only: hidden rows (a setting that does not apply here) are left out
const cmdkShown = (el) => !el.closest('[hidden]');
// The row's own text, without "New" badges and the explanation under it
const cmdkText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').replace(/\s+/g, ' ').trim();

function cmdkAll() {
    const p = tpActive();
    const items = [];
    const add = (o) => items.push(o);

    // Actions
    if (running) add({ id: 'act:pause', group: 'Actions', label: 'Pause focus', kbd: 'Space', run: pauseTimer });
    else add({ id: 'act:start', group: 'Actions', label: paused ? 'Resume' : 'Start focus', note: `${p.name} · ${p.focus} min`, kbd: 'Space', run: () => { startTimer(); showTab('focus'); } });
    add({ id: 'act:add', group: 'Actions', label: 'Add a task', kbd: 'N', run: () => openTasks('add') });
    add({ id: 'act:clean', group: 'Actions', label: 'Clean mode', kbd: 'F', run: cmdkClean });
    if (running || paused) add({ id: 'act:reset', group: 'Actions', label: 'Reset timer', kbd: 'R', run: resetTimer });
    if (mode === 'break') add({ id: 'act:skip', group: 'Actions', label: 'Skip break', kbd: 'S', run: skipBreak });
    if (ui.theme === 'animated') add({ id: 'act:aes', group: 'Actions', label: 'Aesthetic mode', kbd: 'A', run: () => { showTab('focus'); setAesthetic(true); } });
    add({ id: 'act:tasks', group: 'Actions', label: 'Open tasks', run: () => openTasks() });
    add({ id: 'act:search', group: 'Actions', label: 'Search tasks', kbd: '/', run: () => openTasks('search') });

    // Tabs
    [['clock', 'Home'], ['focus', 'Focus'], ['stats', 'Stats'], ['settings', 'Settings']]
        .forEach(([tab, name]) => add({ id: `tab:${tab}`, group: 'Go to', label: name, run: cmdkTab(tab) }));

    // Themes: their tiles in Settings › Appearance (a click picks the theme, with its accent)
    document.querySelectorAll('.set-tile[data-theme-choice]').forEach((tile) => {
        const prev = tile.querySelector('.set-prev');
        const bg = prev ? getComputedStyle(prev).backgroundColor : '';
        const time = tile.querySelector('.prev-time');
        add({
            id: `theme:${tile.dataset.themeChoice}`, group: 'Themes', kind: 'Theme',
            label: tile.querySelector('.set-tile-name').textContent.trim(), note: cmdkTone(bg),
            swatch: [(prev && getComputedStyle(prev).background) || bg, time ? getComputedStyle(time).color : ''],
            run: () => tile.click()
        });
    });

    // Timer profiles
    settings.profiles.forEach((x) => add({
        id: `profile:${x.id}`, group: 'Timer profiles', kind: 'Profile', label: x.name, note: tpLen(x),
        off: running && x.id !== settings.active ? 'not while a session runs' : '',
        run: () => { tpPick(x.id); showTab('focus'); }
    }));

    // Settings: every row and heading, with its section
    document.querySelectorAll('.set-card[data-sec]').forEach((card) => {
        const sec = card.dataset.sec;
        const where = card.querySelector('h3') ? card.querySelector('h3').textContent.trim() : '';
        card.querySelectorAll('.set-row, .set-label, .set-anim-label').forEach((row, i) => {
            if (!cmdkShown(row)) return;
            const head = row.classList.contains('set-row') ? row.querySelector('.set-row-text > div') : row;
            const label = head && cmdkText(head);
            if (!label) return;
            add({ id: `set:${sec}:${i}`, group: 'Settings', kind: 'Setting', label, note: where, run: () => cmdkSetting(row, sec) });
        });
    });

    // Tasks (open ones)
    tasks.filter((t) => !t.done).forEach((t) => add({
        id: `task:${t.id}`, group: 'Tasks', kind: 'Task', label: t.text,
        note: t.date ? dueLabel(t) : 'no date', run: () => cmdkTask(t)
    }));
    return items;
}

// ---------- Matching ----------
// 4: the whole label, 3: it starts with it, 2: a word starts with it, 1: inside, 0.5: every word inside; 0: no
function cmdkScore(label, q) {
    const l = label.toLowerCase();
    if (l === q) return 4;
    if (l.startsWith(q)) return 3;
    if (l.includes(' ' + q)) return 2;
    if (l.includes(q)) return 1;
    const words = q.split(/\s+/).filter(Boolean);
    return words.length > 1 && words.every((w) => l.includes(w)) ? 0.5 : 0;
}

function cmdkBuild(raw) {
    const q = raw.trim().toLowerCase();
    // ">": add a task
    if (q.startsWith('>')) {
        const text = raw.trim().slice(1).trim();
        if (!text) return [{ group: 'Add a task', label: 'Type the task after >', off: ' ', run: null }];
        const list = [
            { group: 'Add a task', label: `Add “${text}” to today`, kbd: 'Enter', run: () => cmdkAdd(text, false) },
            { group: 'Add a task', label: `Add “${text}” for tomorrow`, run: () => cmdkAdd(text, true) }
        ];
        const lq = text.toLowerCase();
        tasks.filter((t) => !t.done && cmdkScore(t.text, lq) > 0)
            .sort((a, b) => cmdkScore(b.text, lq) - cmdkScore(a.text, lq)).slice(0, 5)
            .forEach((t) => list.push({ id: `task:${t.id}`, group: 'Focus on', label: t.text, note: 'start a session on it', run: () => cmdkFocusOn(t) }));
        return list;
    }
    const all = cmdkAll();
    if (!q) {
        const byId = new Map(all.map((x) => [x.id, x]));
        const pick = (ids, group) => ids.map((id) => byId.get(id)).filter(Boolean).map((x) => ({ ...x, group }));
        const start = running ? 'act:pause' : 'act:start';
        const recent = cmdkRecent().map((id) => byId.get(id)).filter(Boolean)
            .map((x) => ({ ...x, group: 'Recent', label: x.kind ? `${x.kind}: ${x.label}` : x.label }));
        return [
            ...pick([start, 'act:add', 'act:clean'], 'Suggested'),
            ...pick(['tab:clock', 'tab:focus', 'tab:stats', 'tab:settings'], 'Go to'),
            ...recent
        ];
    }
    // One ranked list: groups in the order of their best match, at most 6 rows a group
    const scored = all.map((x) => ({ x, s: cmdkScore(x.label, q) })).filter((r) => r.s > 0);
    const groups = new Map();
    scored.sort((a, b) => b.s - a.s).forEach(({ x }) => {
        if (!groups.has(x.group)) groups.set(x.group, []);
        if (groups.get(x.group).length < 6) groups.get(x.group).push(x);
    });
    return [...groups.values()].flat();
}

// ---------- Drawing ----------
function cmdkRender() {
    cmdkItems = cmdkBuild(cmdkInput.value);
    cmdkAt = Math.max(0, cmdkItems.findIndex((x) => x.run && !x.off));
    const rows = [];
    let group = null;
    cmdkItems.forEach((x, i) => {
        if (x.group !== group) {
            group = x.group;
            rows.push(makeEl('div', 'cmdk-group', group));
        }
        const r = makeEl('div', 'cmdk-item' + (x.off ? ' off' : ''));
        r.id = `cmdk-o-${i}`;
        r.dataset.i = i;
        r.setAttribute('role', 'option');
        if (x.off) r.setAttribute('aria-disabled', 'true');
        if (x.swatch) {
            const sw = makeEl('span', 'cmdk-sw', 'Aa');
            sw.style.background = x.swatch[0];
            sw.style.color = x.swatch[1];
            r.append(sw);
        }
        r.append(makeEl('span', 'cmdk-label', x.label));
        if (x.note || (x.off && x.off.trim())) r.append(makeEl('span', 'cmdk-note', x.off && x.off.trim() ? x.off : x.note));
        if (x.kbd) r.append(makeEl('kbd', '', x.kbd));
        rows.push(r);
    });
    if (!cmdkItems.length) rows.push(makeEl('div', 'cmdk-empty', 'Nothing found. Start with > to add it as a task.'));
    cmdkList.replaceChildren(...rows);
    cmdkMark();
}

function cmdkMark() {
    cmdkList.querySelectorAll('.cmdk-item').forEach((r) => {
        const on = Number(r.dataset.i) === cmdkAt;
        r.classList.toggle('on', on);
        r.setAttribute('aria-selected', String(on));
        if (on) r.scrollIntoView({ block: 'nearest' });
    });
    if (cmdkItems.length) cmdkInput.setAttribute('aria-activedescendant', `cmdk-o-${cmdkAt}`);
    else cmdkInput.removeAttribute('aria-activedescendant');
}

function cmdkMove(dir) {
    const n = cmdkItems.length;
    for (let k = 1; k <= n; k++) {
        const i = (cmdkAt + dir * k + n * k) % n;
        if (cmdkItems[i].run && !cmdkItems[i].off) { cmdkAt = i; break; }
    }
    cmdkMark();
}

// ---------- Open, close, run ----------
const cmdkOpen = () => !cmdk.hidden;

function openCmdk() {
    if (cmdkOpen()) return;
    cmdkBack = document.activeElement;
    cmdk.hidden = false;
    cmdkInput.value = '';
    cmdkRender();
    cmdkInput.focus();
}

function closeCmdk(restore = true) {
    if (!cmdkOpen()) return;
    cmdk.hidden = true;
    if (restore && cmdkBack && document.body.contains(cmdkBack)) cmdkBack.focus({ preventScroll: true });
    cmdkBack = null;
}

function cmdkRun(i) {
    const x = cmdkItems[i];
    if (!x || !x.run || x.off) return;
    if (x.id) cmdkRemember(x.id);
    closeCmdk(false);
    x.run();
}

cmdkInput.addEventListener('input', cmdkRender);
cmdkList.addEventListener('pointermove', (e) => {
    const r = e.target.closest('.cmdk-item:not(.off)');
    if (r && Number(r.dataset.i) !== cmdkAt) { cmdkAt = Number(r.dataset.i); cmdkMark(); }
});
cmdkList.addEventListener('click', (e) => {
    const r = e.target.closest('.cmdk-item');
    if (r) cmdkRun(Number(r.dataset.i));
});
cmdkList.addEventListener('pointerdown', (e) => e.preventDefault());   // the cursor stays in the field
cmdk.addEventListener('pointerdown', (e) => { if (e.target === cmdk) closeCmdk(); });   // a click on the dimmed page

// Before every other key handler (window, capture): Ctrl+K anywhere; while open, the palette's own keys only
window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key || '').toLowerCase() === 'k') {
        e.preventDefault();
        e.stopPropagation();
        if (cmdkOpen()) closeCmdk(); else openCmdk();
        return;
    }
    if (!cmdkOpen()) return;
    const keys = { ArrowDown: () => cmdkMove(1), ArrowUp: () => cmdkMove(-1), Enter: () => cmdkRun(cmdkAt), Escape: () => closeCmdk(), Tab: () => {} };
    if (!keys[e.key] || e.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    keys[e.key]();
}, true);
