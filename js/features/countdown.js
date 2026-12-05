// Clockus — countdown for the top task (board "Countdown for the top task")
// Loaded as a classic script (shared global scope). Load order is set in app.html (after task-notes.js).
//
// The task counted down to is the top priority task (tasks.js: only one at a time), when it has a day.
// Its deadline is that day at the task's time (t.time, set in the date picker), or 23:59 without one; the device's
// clock and time zone are used, so daylight saving is the browser's job. Changing the day or the time restarts it.
// Shown as the big number on Home's Up next card, as a line above the timer on Focus, as one line in Aesthetic mode
// (only if its switch is on), and as a chip on every open task with a day in To do.
//
// Five states: more than 7 days (grey, hourly), 1 to 7 days (white, every minute), under 24 h (pink outline, every
// minute), under 1 h (filled pink, a live dot, every second, only while the tab is visible), overdue (red, no updates).
// At 1 day, 1 hour and 10 minutes before, a reminder (toast and chime, a notification if the page is not in view);
// at zero, "Time's up", once. Screen readers hear only those moments, never every second.

// ---------- Settings (this device only, key `countdown`) ----------
const CD_DEFAULTS = { show: true, aes: false, remind: true };
function cleanCountdown(c) {
    const x = Object.assign({}, CD_DEFAULTS, c && typeof c === 'object' ? c : {});
    return { show: x.show !== false, aes: x.aes === true, remind: x.remind !== false };
}
let countdown = cleanCountdown(store.get('countdown', null));

const cdShowSwitch = $('cd-show');
const cdAesSwitch = $('cd-aes');
const cdRemindSwitch = $('cd-remind');

function renderCountdownSettings() {
    cdShowSwitch.checked = countdown.show;
    cdAesSwitch.checked = countdown.aes;
    cdRemindSwitch.checked = countdown.remind;
}

function changeCountdown(key, value) {
    countdown[key] = value;
    countdown = cleanCountdown(countdown);
    store.set('countdown', countdown);
    renderCountdownSettings();
    cdRedrawAll();
}

cdShowSwitch.addEventListener('change', () => changeCountdown('show', cdShowSwitch.checked));
cdAesSwitch.addEventListener('change', () => changeCountdown('aes', cdAesSwitch.checked));
cdRemindSwitch.addEventListener('change', () => changeCountdown('remind', cdRemindSwitch.checked));

// ---------- Time left ----------
const CD_MIN = 60000;
const CD_HOUR = 60 * CD_MIN;
const CD_DAY = 24 * CD_HOUR;

// The deadline of a day and an optional time, in ms (null without a day)
function cdDeadlineOf(date, time) {
    if (!isDayKey(date)) return null;
    const d = keyToDate(date);
    const [h, m] = (isTime(time) ? time : '23:59').split(':').map(Number);
    d.setHours(h, m, 0, 0);
    return d.getTime();
}
const cdDeadline = (t) => (t && !t.done ? cdDeadlineOf(t.date, t.time) : null);

// The task on Home, Focus and in Aesthetic mode: the open top priority task (with or without a day)
const cdTopTask = () => (topPriorityId === null ? null : tasks.find((t) => t.id === topPriorityId && !t.done) || null);

function cdState(left) {
    if (left <= 0) return 'over';
    if (left < CD_HOUR) return 'hour';
    if (left < CD_DAY) return 'hours';
    if (left <= 7 * CD_DAY) return 'days';
    return 'far';
}

// "in 12 days", "in 2 d 14 h", "in 5 h 42 min", "in 42:10", "2 h overdue"; short: "2d 14h", "5h 42m" (the big number)
function cdText(left, short) {
    const st = cdState(left);
    const d = Math.floor(left / CD_DAY);
    const h = Math.floor((left % CD_DAY) / CD_HOUR);
    const m = Math.floor((left % CD_HOUR) / CD_MIN);
    if (st === 'over') {
        const o = -left;
        return o < CD_HOUR ? `${Math.max(1, Math.floor(o / CD_MIN))} min overdue`
            : o < CD_DAY ? `${Math.floor(o / CD_HOUR)} h overdue` : `${Math.floor(o / CD_DAY)} d overdue`;
    }
    if (st === 'hour') {
        const s = Math.ceil(left / 1000);
        const mmss = `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
        return short ? mmss : `in ${mmss}`;
    }
    if (st === 'hours') return short ? `${h}h ${m}m` : `in ${h} h ${m} min`;
    if (st === 'days') return short ? `${d}d ${h}h` : h ? `in ${d} d ${h} h` : `in ${d} d`;
    return short ? `${d} days` : `in ${d} days`;
}

// "Fri 4 Dec" and ", 18:00" (the time only when the task has one)
function cdUntil(t) {
    const d = keyToDate(t.date);
    return { day: `${CAL_DOW[(d.getDay() + 6) % 7]} ${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`, time: isTime(t.time) ? `, ${t.time}` : '' };
}

// ---------- The pieces (each one is painted again on every tick) ----------
const CD_CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';

// The chip: a clock (or the live dot in the last hour) and the text; the text is always there, never colour alone
function cdChipEl(t) {
    const c = makeEl('span', 'cd-chip');
    c.dataset.cdTask = String(t.id);
    c.dataset.cdKind = 'chip';
    c.insertAdjacentHTML('beforeend', CD_CLOCK);   // fixed markup
    c.append(makeEl('span', 'cd-dot'), makeEl('span', 'cd-text'));
    cdPaint(c, t);
    return c;
}

// To do list and the task panel: a chip on every open task with a day (null otherwise, or when switched off)
function cdChip(t) {
    if (!countdown.show || cdDeadline(t) === null) return null;
    return cdChipEl(t);
}

// The date picker's preview: "in 2 d 14 h" for the day and time being chosen
function cdPreview(date, time) {
    const at = cdDeadlineOf(date, time);
    const c = makeEl('span', 'cd-chip');
    c.insertAdjacentHTML('beforeend', CD_CLOCK);   // fixed markup
    c.append(makeEl('span', 'cd-dot'), makeEl('span', 'cd-text', at === null ? 'Pick a day' : cdText(at - Date.now())));
    c.classList.add(at === null ? 'far' : cdState(at - Date.now()));
    return c;
}

function cdPaint(el, t) {
    const at = cdDeadline(t);
    if (at === null) return;
    const left = at - Date.now();
    const st = cdState(left);
    const kind = el.dataset.cdKind;
    if (kind === 'chip') {
        el.className = `cd-chip ${st}`;
        el.querySelector('.cd-text').textContent = cdText(left);
    } else if (kind === 'big') {
        el.className = `cd-big ${st}`;
        setDigits(el, cdText(left, true));   // only the changed digit moves, like the clock (digit-motion.js)
    } else if (kind === 'line') {
        // How much of the time between adding the task and its deadline has passed
        const from = Number(t.id) || at;
        const part = at > from ? (Date.now() - from) / (at - from) : 1;
        el.className = `cd-line ${st}`;
        el.firstChild.style.width = `${Math.round(Math.max(0, Math.min(1, part)) * 1000) / 10}%`;
    } else if (kind === 'aes') {
        el.textContent = `${t.text} · ${st === 'over' ? cdText(left) : `${cdText(left).replace(/^in /, '')} left`}`;
    }
}

function cdPaintAll() {
    document.querySelectorAll('[data-cd-task]').forEach((el) => {
        const t = tasks.find((x) => x.id === Number(el.dataset.cdTask));
        if (t) cdPaint(el, t);
    });
}

// ---------- Home: the Up next card ----------
// What Home needs to know (part of its redraw signature): the deadline of the top task, or a hint without a day
function cdHomeInfo(taskId) {
    if (!countdown.show || taskId !== topPriorityId) return null;
    const t = cdTopTask();
    if (!t) return null;
    const at = cdDeadline(t);
    return at === null ? { hint: true } : { at, time: t.time || '' };
}

const CD_FLAG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 21V4M6 4h11l-2.5 4.5L17 13H6"/></svg>';

function cdFlagEl(text) {
    const f = makeEl('span', 'cd-flag');
    f.insertAdjacentHTML('beforeend', CD_FLAG);   // fixed markup
    if (text) f.append(makeEl('span', '', text));
    return f;
}

function cdOpenTask(id) {
    openTasks();   // Focus with the Tasks panel open (tasks-panel.js)
    if (typeof openTask === 'function') openTask(id);
}

// Fills Home's card (home.js calls it instead of the usual capsule when the top task has a day)
function cdRenderHomeCard(cap, taskId) {
    const t = tasks.find((x) => x.id === taskId);
    cap.classList.add('cd-card');
    const head = makeEl('div', 'cd-head');
    head.append(makeEl('span', 'hc-label', 'Up next'), cdFlagEl('Top priority'));
    const name = makeEl('div', 'cd-task', t.text);
    const row = makeEl('div', 'cd-row');
    const big = makeEl('span', 'cd-big');
    big.dataset.cdTask = String(t.id);
    big.dataset.cdKind = 'big';
    const u = cdUntil(t);
    const until = makeEl('span', 'cd-until', `until ${u.day}`);
    if (u.time) until.append(makeEl('span', 'cd-until-time', u.time));
    row.append(big, until);
    const line = makeEl('div', 'cd-line');
    line.dataset.cdTask = String(t.id);
    line.dataset.cdKind = 'line';
    line.setAttribute('aria-hidden', 'true');
    line.append(document.createElement('i'));
    const actions = makeEl('div', 'hc-actions');
    actions.append(
        homeBtn('hc-primary', 'play', 'Start session', () => homeStart(t.id)),
        homeBtn('hc-ghost', null, 'Open task', () => cdOpenTask(t.id))
    );
    cap.replaceChildren(head, name, row, line, actions);
    cdPaint(big, t);
    cdPaint(line, t);
}

// The quiet hint under a top task without a day; it opens the date picker
function cdHomeHint(taskId) {
    const b = makeEl('button', 'cd-hint', 'Add a date to see a countdown');
    b.type = 'button';
    b.addEventListener('click', () => {
        const t = tasks.find((x) => x.id === taskId);
        if (t) openDatePicker(b, t.date, (date, time) => planTask(t, date, time), { time: t.time, onTime: (time) => planTask(t, t.date, time) });
    });
    return b;
}

// ---------- Focus tab and Aesthetic mode ----------
const cdFocus = $('cd-focus');
const cdAes = $('aes-cd');

function cdRenderLines() {
    const t = cdTopTask();
    const on = countdown.show && cdDeadline(t) !== null;
    cdFocus.hidden = !on;
    if (on) {
        cdFocus.replaceChildren(cdFlagEl(''), makeEl('span', 'visually-hidden', 'Top priority: '), makeEl('span', 'cd-focus-task', t.text), cdChipEl(t));
    } else {
        cdFocus.replaceChildren();
    }
    const aesOn = on && countdown.aes;
    cdAes.hidden = !aesOn;
    if (aesOn) { cdAes.dataset.cdTask = String(t.id); cdAes.dataset.cdKind = 'aes'; cdPaint(cdAes, t); }
    else delete cdAes.dataset.cdTask;
}

// ---------- Reminders and "Time's up" ----------
// Each moment once per deadline (shared by the tabs of this browser). A moment missed by more than its grace
// (the page was closed) is skipped quietly, so an old reminder never shows up late.
const CD_MARKS = [
    { key: 'day', at: CD_DAY, grace: CD_HOUR, say: 'due in 1 day' },
    { key: 'hour', at: CD_HOUR, grace: 10 * CD_MIN, say: 'due in 1 hour' },
    { key: 'min10', at: 10 * CD_MIN, grace: 3 * CD_MIN, say: 'due in 10 minutes' },
    { key: 'up', at: 0, grace: CD_HOUR, say: "time's up" }
];

const cdLive = makeEl('div', 'visually-hidden');
cdLive.setAttribute('aria-live', 'polite');
document.body.append(cdLive);
function cdSay(text) {
    cdLive.textContent = '';
    setTimeout(() => { cdLive.textContent = text; }, 50);
}

function cdNotify(title, body) {
    const looking = document.visibilityState === 'visible' && document.hasFocus();
    if (looking || typeof notifyOn !== 'function' || !notifyOn()) return;
    try {
        const n = new Notification(title, { body, icon: 'icon-192.png', tag: 'clockus-countdown' });
        n.onclick = () => { window.focus(); n.close(); };
    } catch {}
}

function cdCheckMarks() {
    const t = cdTopTask();
    const at = cdDeadline(t);
    if (at === null) return;
    const left = at - Date.now();
    let fired = store.get('countdownFired', null);
    if (!fired || fired.id !== t.id || fired.at !== at) fired = { id: t.id, at, done: [] };   // new task or new deadline: restart
    let changed = false;
    for (const m of CD_MARKS) {
        if (left > m.at || fired.done.includes(m.key)) continue;
        fired.done.push(m.key);
        changed = true;
        if (left <= m.at - m.grace) continue;   // missed while the page was closed
        const up = m.key === 'up';
        const u = cdUntil(t);
        const open = () => cdOpenTask(t.id);
        const title = up ? `Time's up for ${t.text}` : `${t.text} · ${m.say}`;
        if (up ? countdown.show || countdown.remind : countdown.remind) {
            showToast({ type: 'info', id: 'countdown', title, text: up ? '' : `Due ${u.day}${u.time}`, action: { label: 'Open', run: open } });
            if (typeof chime === 'function') chime();
            cdNotify(title, up ? 'Open Clockus to mark it done or change its date.' : `Due ${u.day}${u.time}`);
        } else if (countdown.show) {
            cdSay(title);   // no toast: screen readers still hear these moments
        }
    }
    if (changed) store.set('countdownFired', fired);
}

// ---------- The ticks ----------
// One timer for everything on screen: it wakes when the next shown number changes (every second only in the last
// hour and only while the tab is visible, otherwise every minute or every hour), and at every reminder moment.
let cdTimer = null;
function cdSchedule() {
    clearTimeout(cdTimer);
    cdTimer = null;
    if (!countdown.show && !countdown.remind) return;
    const now = Date.now();
    const visible = document.visibilityState === 'visible';
    let delay = Infinity;
    tasks.forEach((t) => {
        const at = cdDeadline(t);
        if (at === null || at <= now) return;   // overdue: nothing changes any more
        if (!countdown.show && t.id !== topPriorityId) return;
        const left = at - now;
        const st = cdState(left);
        const step = st === 'hour' ? (visible ? 1000 : CD_MIN) : st === 'far' ? CD_HOUR : CD_MIN;
        delay = Math.min(delay, left % step || step);
        if (t.id === topPriorityId) CD_MARKS.forEach((m) => { if (left > m.at) delay = Math.min(delay, left - m.at); });
        if (left > 7 * CD_DAY) delay = Math.min(delay, left - 7 * CD_DAY);
    });
    if (delay === Infinity) return;
    cdTimer = setTimeout(cdTick, Math.min(delay, CD_HOUR) + 30);
}

function cdTick() {
    cdPaintAll();
    cdCheckMarks();
    cdSchedule();
}

// Called by renderTasks() (tasks.js) whenever tasks change: the Focus and Aesthetic lines, then the ticks again
function cdRefresh() {
    cdRenderLines();
    cdTick();
}

function cdRedrawAll() {
    renderTasks();
    if (typeof renderHome === 'function') renderHome(true);
}

// Back to the tab: recalculated at once (and every second again in the last hour)
document.addEventListener('visibilitychange', cdTick);

// Other tabs of this browser: same settings
window.addEventListener('storage', (e) => {
    if (e.storageArea !== localStorage || e.key !== 'countdown') return;
    countdown = cleanCountdown(store.get('countdown', null));
    renderCountdownSettings();
    cdRedrawAll();
});

renderCountdownSettings();   // the first drawing comes with renderTasks() in main.js
