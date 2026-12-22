// Clockus — timer profiles: one chip under the timer and its list (Pomodoro 25 / 5, Study 50 / 10, …)
// Loaded as a classic script (shared global scope). Load order is set in app.html (after stats.js: it uses makeEl).
//
// Each profile: name, Focus, Break, Long break and "long break after N sessions". They live in the timer settings
// (settings.profiles, settings.active, settings.def), saved and synced like before; settings.focus / brk / long / every
// always hold the active profile's values, so the rest of Clockus reads the lengths as it always did.
// One chip under the buttons shows the active profile; a click opens a small list of all of them (not changeable
// while a session runs: the chip is dimmed then). "+ New profile" at its bottom opens the card (up to 8).
// Right-click or long-press on a profile in the list: Edit, Make default, Move left, Delete (not the last one). The default one is picked
// when Clockus opens. The old Focus and Break fields became a profile called "My timer".

const TP_MAX = 8;
const TP_START = [
    { id: 'pomodoro', name: 'Pomodoro', focus: 25, brk: 5, long: 15, every: 4 },
    { id: 'study', name: 'Study', focus: 50, brk: 10, long: 20, every: 4 },
    { id: 'deep', name: 'Deep work', focus: 90, brk: 15, long: 30, every: 3 },
    { id: 'quick', name: 'Quick', focus: 15, brk: 3, long: 10, every: 4 }
];

const tpRow = $('tp-row');
const tpCard = $('tp-card');
const tpMenu = $('tp-menu');

// ---------- The data ----------
function tpCleanOne(p) {
    if (!p || typeof p !== 'object' || !/^[a-z0-9-]{1,24}$/.test(String(p.id))) return null;
    const name = String(p.name || '').trim().slice(0, 24);
    if (!name) return null;
    return {
        id: String(p.id), name,
        focus: clamp(p.focus, 1, 180), brk: clamp(p.brk, 1, 60),
        long: clamp(p.long, 1, 60), every: clamp(p.every, 2, 12)
    };
}

function tpClean(list) {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).map(tpCleanOne)
        .filter((p) => p && !seen.has(p.id) && seen.add(p.id)).slice(0, TP_MAX);
}

const tpActive = () => settings.profiles.find((p) => p.id === settings.active) || settings.profiles[0];

// A valid default and active one; the active one's lengths copied to settings.focus / brk / long / every
function tpFix() {
    const has = (id) => settings.profiles.some((p) => p.id === id);
    if (!has(settings.def)) settings.def = settings.profiles[0].id;
    if (!has(settings.active)) settings.active = settings.def;
    const p = tpActive();
    Object.assign(settings, { focus: p.focus, brk: p.brk, long: p.long, every: p.every });
}

// The old Focus and Break (this device before profiles, or a device that has none yet) go into "My timer"
function tpMine(focus, brk) {
    const mine = settings.profiles.find((p) => p.id === 'mine');
    if (mine) Object.assign(mine, { focus, brk });
    else if (settings.profiles.length < TP_MAX) settings.profiles.push({ id: 'mine', name: 'My timer', focus, brk, long: 15, every: 4 });
}

// Start-up: the four to start with, plus "My timer" (selected) when Focus and Break were saved before
(() => {
    settings.profiles = tpClean(settings.profiles);
    if (!settings.profiles.length) {
        const old = store.get('settings', null);
        settings.profiles = TP_START.map((p) => ({ ...p }));
        if (old) {
            tpMine(clamp(old.focus, 1, 180), clamp(old.brk, 1, 60));
            settings.active = settings.def = 'mine';
        }
    }
    // The default one when Clockus opens (a session that was running or paused keeps its profile)
    if (!store.get('timer', null)) settings.active = settings.def;
    tpFix();
    store.set('settings', settings);
    if (!store.get('timer', null)) remaining = duration();
})();

// Saved and synced. reset: the timer (when it is not running) shows the new length right away.
function tpSave(reset) {
    tpFix();
    settings.at = Date.now();   // when it changed: the newest profiles win between devices
    store.set('settings', settings);
    pushSettings();
    if (reset && !running) {
        paused = false;
        remaining = duration();
        saveTimer();
    }
    renderProfiles();
    render();
}

function tpPick(id) {
    if (running || id === settings.active) return;
    settings.active = id;
    tpSave(true);
}

// Home's Focus length picker (home.js): changes the active profile's Focus
function tpSetFocus(min) {
    tpActive().focus = clamp(min, 1, 180);
    tpSave(true);
}

// From another device (sync.js), when its timer settings are newer
function tpFromRemote(t) {
    const before = `${settings.focus}/${settings.brk}/${settings.long}`;
    const list = tpClean(t.profiles);
    if (list.length) {
        settings.profiles = list;
        settings.def = t.def;
        // the profile picked there, unless a session runs here
        if (!running && !paused) settings.active = t.active;
    } else {
        tpMine(clamp(t.focus, 1, 180), clamp(t.brk, 1, 60));
    }
    tpFix();
    settings.at = Number(t.at) || 0;
    store.set('settings', settings);
    if (before !== `${settings.focus}/${settings.brk}/${settings.long}` && !running && !paused) remaining = duration();
    renderProfiles();
    render();
}

// ---------- The chip and its list ----------
// One small chip under the buttons shows the active profile ("Study 50 / 10 ▾"); a click opens a small glass list
// of all of them, with "+ New profile" at the bottom.
const tpLen = (p) => `${p.focus} / ${p.brk}`;
const TP_CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 10l5 5 5-5"/></svg>';
let tpListOpen = false;
const tpChip = () => tpRow.querySelector('.tp-chip');
const tpBack = () => { const c = tpChip(); if (c) c.focus({ preventScroll: true }); };

function renderProfiles() {
    const focused = tpRow.contains(document.activeElement) ? document.activeElement.dataset.tp : null;
    const a = tpActive();
    const chip = makeEl('button', 'range-btn tp-chip');
    chip.type = 'button';
    chip.dataset.tp = 'chip';
    // On the break screen the chip says which break it is; Timer | Flow moves into its menu
    const brk = mode === 'break';
    const every = settings.every || 4;
    const brkName = `${longBrk ? 'Long break' : 'Break'} · ${Math.min(longBrk ? every : rounds, every)} of ${every}`;
    if (brk) chip.append(makeEl('span', 'tp-pill-name', brkName));
    else chip.append(makeEl('span', 'tp-pill-name', a.name), makeEl('span', 'tp-len', tpLen(a)));
    chip.insertAdjacentHTML('beforeend', TP_CHEVRON);   // fixed markup
    chip.setAttribute('aria-haspopup', 'true');
    chip.setAttribute('aria-expanded', String(tpListOpen));
    chip.setAttribute('aria-label', (brk ? `${brkName}. ` : '') + `Timer profile: ${a.name}, ${a.focus} minutes focus, ${a.brk} minutes break. Change`);

    const list = makeEl('div', 'tp-list');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'Timer profiles');
    list.hidden = !tpListOpen;
    if (brk) {
        const seg = makeEl('div', 'seg flow-switch tp-flow');
        seg.setAttribute('role', 'group');
        seg.setAttribute('aria-label', 'Timer or Flow (W)');
        ['timer', 'flow'].forEach((k) => {
            const b = makeEl('button', '', k === 'flow' ? 'Flow' : 'Timer');
            b.type = 'button';
            b.dataset.timerChoice = k;
            seg.append(b);
        });
        list.append(seg);
    }
    settings.profiles.forEach((p) => {
        const on = p.id === settings.active;
        const b = makeEl('button', 'hc-opt tp-item' + (on ? ' on' : ''));
        b.type = 'button';
        b.dataset.tp = p.id;
        b.append(makeEl('span', 'tp-pill-name', p.name), makeEl('span', 'tp-len', tpLen(p)));
        b.setAttribute('aria-pressed', String(on));
        b.setAttribute('aria-label', `${p.name}: ${p.focus} minutes focus, ${p.brk} minutes break`
            + (p.id === settings.def ? ', default' : ''));
        b.title = `Long break ${p.long} min after ${p.every} sessions` + (p.id === settings.def ? ' · default' : '');
        list.append(b);
    });
    if (settings.profiles.length < TP_MAX) {
        const add = makeEl('button', 'hc-opt tp-new', '+ New profile');
        add.type = 'button';
        add.dataset.tp = '+';
        list.append(add);
    }
    tpRow.replaceChildren(chip, list);
    tpRow.classList.remove('busy');   // tpBusy() sets it again on the new elements
    const again = focused && tpRow.querySelector(`[data-tp="${focused}"]`);
    if (again && (again === chip || tpListOpen)) again.focus({ preventScroll: true });
    tpBusy();
    if (typeof renderFlowSwitch === 'function') renderFlowSwitch();   // the break menu's switch (timer.js)
}

function tpList(open) {
    if (tpListOpen === open) return;
    tpListOpen = open;
    const list = tpRow.querySelector('.tp-list');
    list.hidden = !open;
    tpChip().setAttribute('aria-expanded', String(open));
    if (open) {
        tpPlaceList();
        (list.querySelector('.tp-item.on') || list.querySelector('button')).focus({ preventScroll: true });
    }
}

// Above the chip, centred on it; below when there is not enough room above; if it fits on neither side, on the
// roomier one with a max height, scrolling inside itself. The page itself never scrolls for it.
// The screen's usable top and bottom: on a phone the tab bar sits over the bottom. clip: also the scrolling area
// under the timer (.below, overflow auto), which cuts off what is drawn inside it, like the list.
function tpBounds(clip) {
    const nav = document.querySelector('.nav');
    const n = nav && nav.getBoundingClientRect();
    let top = 0;
    let bottom = n && n.height && n.top > window.innerHeight / 2 ? n.top : window.innerHeight;
    const box = clip && tpRow.closest('.below');
    if (box) {
        const b = box.getBoundingClientRect();
        top = Math.max(top, b.top);
        bottom = Math.min(bottom, b.bottom);
    }
    return { top, bottom };
}

function tpPlaceList() {
    const list = tpRow.querySelector('.tp-list');
    if (!list || list.hidden) return;
    list.style.maxHeight = '';
    const r = tpChip().getBoundingClientRect();
    const { top, bottom } = tpBounds(true);
    const gap = 8;
    const edge = 8;
    const above = r.top - gap - edge - top;
    const below = bottom - r.bottom - gap - edge;
    const h = list.scrollHeight;
    const up = h <= above || (h > below && above >= below);
    list.classList.toggle('up', up);
    const room = Math.floor(up ? above : below);
    if (h > room) list.style.maxHeight = `${Math.max(80, room)}px`;
}
window.addEventListener('resize', tpPlaceList);

// Dimmed while a session runs: it changes the next session, never the current one (called by render() in timer.js)
let tpMode = mode;
function tpBusy() {
    if (tpMode !== mode) { tpMode = mode; renderProfiles(); return; }   // the chip and its menu differ in a break
    if (tpRow.classList.contains('busy') === running) return;
    tpRow.classList.toggle('busy', running);
    tpRow.querySelectorAll('.tp-item').forEach((b) => b.setAttribute('aria-disabled', String(running)));
}

let tpLongPressed = false;
tpRow.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !b.dataset.tp) return;   // the Timer | Flow switch in the break menu has its own handler (timer.js)
    if (tpLongPressed) { tpLongPressed = false; return; }   // the long press opened the menu
    if (b.dataset.tp === 'chip') tpList(!tpListOpen);
    else if (b.dataset.tp === '+') { tpList(false); tpOpenCard(null); }
    else if (!running) { tpList(false); tpPick(b.dataset.tp); tpBack(); }
});

// The list: ↑ ↓ move, Esc and Tab close it
tpRow.addEventListener('keydown', (e) => {
    if (!tpListOpen || !e.target.closest('.tp-list')) return;
    const items = [...tpRow.querySelectorAll('.tp-list button')];
    const at = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.stopPropagation(); tpList(false); tpBack(); }
    else if (e.key === 'Tab') { e.preventDefault(); tpList(false); tpBack(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
    }
});

// A click outside closes it (the Edit / Delete menu belongs to it)
document.addEventListener('pointerdown', (e) => {
    if (tpListOpen && !e.target.closest('.tp-row, .tp-menu')) tpList(false);
});

// ---------- New profile / Edit ----------
let tpEditing = null;   // the profile being edited; null: a new one

function tpOpenCard(p) {
    tpCloseMenu();
    tpList(false);
    tpEditing = p;
    const v = p || { name: '', focus: 25, brk: 5, long: 15, every: 4 };
    $('tp-card-title').textContent = p ? 'Edit profile' : 'New profile';
    $('tp-name').value = v.name;
    $('tp-focus').value = v.focus;
    $('tp-break').value = v.brk;
    $('tp-long').value = v.long;
    $('tp-every').value = v.every;
    tpCard.hidden = false;
    tpPlaceCard();
    $('tp-name').focus({ preventScroll: true });
}

// back: the focus goes back to the chip (Esc, Cancel, Save); not after a click elsewhere
function tpCloseCard(back = true) {
    if (tpCard.hidden) return;
    tpCard.hidden = true;
    tpDim.hidden = true;
    if (back) tpBack();
}

// The card floats over the page (in <body>, so the scrolling area under the timer neither cuts it off nor grows):
// above the chip, centred on it; when it does not fit there, in the middle of the screen over a light dim; when it
// does not fit at all, a max height and its own scroll.
const tpDim = makeEl('div', 'tp-dim');
tpDim.hidden = true;
document.body.append(tpDim, tpCard);

function tpPlaceCard() {
    if (tpCard.hidden) return;
    tpCard.style.maxHeight = '';
    tpCard.classList.remove('mid');
    const r = tpChip().getBoundingClientRect();
    const { top, bottom } = tpBounds(false);
    const gap = 8;
    const edge = 8;
    const vw = document.documentElement.clientWidth;
    const w = tpCard.offsetWidth;
    const h = tpCard.offsetHeight;
    const up = r.bottom > top && r.top < bottom && r.top - gap - h >= top + edge;   // the chip on screen, and room above it
    tpDim.hidden = up;
    if (up) {
        tpCard.style.left = `${Math.round(Math.min(Math.max(edge, (r.left + r.right) / 2 - w / 2), vw - w - edge))}px`;
        tpCard.style.top = `${Math.round(r.top - gap - h)}px`;
        return;
    }
    tpCard.classList.add('mid');
    const room = bottom - top - edge * 2;
    if (h > room) tpCard.style.maxHeight = `${Math.max(120, Math.floor(room))}px`;
    tpCard.style.left = `${Math.round((vw - w) / 2)}px`;
    tpCard.style.top = `${Math.round(top + edge + Math.max(0, (room - Math.min(h, room)) / 2))}px`;
}
window.addEventListener('resize', tpPlaceCard);
window.addEventListener('scroll', (e) => { if (!tpCard.contains(e.target)) tpPlaceCard(); }, true);   // not its own scroll

// A click outside closes it. On the dim it closes on the click itself, so that click reaches nothing else.
document.addEventListener('pointerdown', (e) => {
    if (!tpCard.hidden && !e.target.closest('.tp-card, .tp-dim')) tpCloseCard(false);
});
tpDim.addEventListener('click', () => tpCloseCard(false));
// Another tab: closed
new MutationObserver(() => { if (document.body.dataset.tab !== 'focus') tpCloseCard(false); })
    .observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });

tpCard.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = {
        name: $('tp-name').value.trim().slice(0, 24),
        focus: clamp($('tp-focus').value, 1, 180), brk: clamp($('tp-break').value, 1, 60),
        long: clamp($('tp-long').value, 1, 60), every: clamp($('tp-every').value, 2, 12)
    };
    if (!v.name) { $('tp-name').focus(); return; }
    let id;
    if (tpEditing) {
        id = tpEditing.id;
        Object.assign(tpEditing, v);
    } else {
        if (settings.profiles.length >= TP_MAX) return;
        id = 'p' + Date.now().toString(36);
        settings.profiles.push({ id, ...v });
        if (!running) settings.active = id;   // a new one is picked, when no session runs
    }
    const resets = id === settings.active;
    tpCloseCard(false);
    tpSave(resets);
    tpBack();
});
$('tp-cancel').addEventListener('click', () => tpCloseCard());
tpCard.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    tpCloseCard();
});

// ---------- Right-click or long-press: the menu ----------
let tpMenuFor = null;

function tpOpenMenu(id, x, y) {
    const i = settings.profiles.findIndex((p) => p.id === id);
    if (i < 0) return;
    tpMenuFor = id;
    const act = (a) => tpMenu.querySelector(`[data-tp-act="${a}"]`);
    act('default').disabled = id === settings.def;
    act('left').disabled = i === 0;
    act('delete').disabled = settings.profiles.length < 2;
    tpMenu.hidden = false;
    const w = tpMenu.offsetWidth;
    const h = tpMenu.offsetHeight;
    tpMenu.style.left = `${Math.round(Math.min(Math.max(8, x), window.innerWidth - w - 8))}px`;
    tpMenu.style.top = `${Math.round(y + h + 8 > window.innerHeight ? Math.max(8, y - h - 8) : y + 8)}px`;
    tpMenu.querySelector('button:not(:disabled)').focus();
}

function tpCloseMenu(back) {
    if (tpMenu.hidden) return;
    tpMenu.hidden = true;
    const b = back && tpRow.querySelector(`[data-tp="${tpMenuFor}"]`);
    if (b) b.focus({ preventScroll: true });
    tpMenuFor = null;
}

tpRow.addEventListener('contextmenu', (e) => {
    const b = e.target.closest('.tp-item');
    if (!b) return;
    e.preventDefault();
    const r = b.getBoundingClientRect();
    // the keyboard's menu key has no pointer position: under the profile
    tpOpenMenu(b.dataset.tp, e.clientX || r.left, e.clientY && e.button === 2 ? e.clientY : r.bottom);
});

// Phones: a long press (iPhones send no contextmenu event)
let tpPress = null;
tpRow.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.tp-item');
    if (!b || e.pointerType === 'mouse') return;
    const { clientX: x, clientY: y } = e;
    tpPress = setTimeout(() => {
        tpLongPressed = true;
        tpOpenMenu(b.dataset.tp, x, y);
    }, 500);
});
['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => tpRow.addEventListener(t, () => clearTimeout(tpPress)));
tpRow.addEventListener('pointerdown', () => { tpLongPressed = false; }, true);

tpMenu.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tp-act]');
    if (!b || b.disabled) return;
    const id = tpMenuFor;
    const list = settings.profiles;
    const i = list.findIndex((p) => p.id === id);
    if (i < 0) return tpCloseMenu();
    const a = b.dataset.tpAct;
    if (a === 'edit') { tpCloseMenu(); tpOpenCard(list[i]); return; }
    tpCloseMenu();
    if (a === 'default') settings.def = id;
    else if (a === 'left' && i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]];
    else if (a === 'delete' && list.length > 1) {
        list.splice(i, 1);
        if (settings.def === id) settings.def = list[0].id;
        if (settings.active === id) settings.active = settings.def;
    }
    tpSave(a === 'delete');
    const next = tpRow.querySelector(`[data-tp="${a === 'delete' ? settings.active : id}"]`);
    if (next) next.focus({ preventScroll: true });
});

tpMenu.addEventListener('keydown', (e) => {
    const items = [...tpMenu.querySelectorAll('button:not(:disabled)')];
    const at = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.stopPropagation(); tpCloseMenu(true); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
    } else if (e.key === 'Tab') { e.preventDefault(); tpCloseMenu(true); }
});

document.addEventListener('pointerdown', (e) => {
    if (!tpMenu.hidden && !e.target.closest('.tp-menu')) tpCloseMenu();
});
window.addEventListener('resize', () => tpCloseMenu());
window.addEventListener('scroll', () => tpCloseMenu(), true);

renderProfiles();
