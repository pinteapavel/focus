// Clockus — task days: the dates, the plan and its syncing (the calendar itself is in the Tasks panel, tasks-cal.js)
// Loaded as a classic script (shared global scope). Load order is set in app.html.
//
// A task can have a day: t.date = 'YYYY-MM-DD' (no time). The Tasks panel is the one list; a day puts a task in the
// week strip at its top. The day is saved with the task in localStorage, in the `due_date` column of `tasks` and in
// user_settings.data.plan (the plan carries the time of each change, so the newest change wins between devices).
// A task can have a time (t.time): the deadline of its countdown (countdown.js), set in the date picker. The length
// (t.dur) from older versions is kept and synced, but not shown.

// ---------- Dates as 'YYYY-MM-DD' keys ----------
const CAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CAL_DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const CAL_DAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SNAP_MIN = 15;
const DEFAULT_DUR = 30;

const keyToDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (k, n) => { const d = keyToDate(k); d.setDate(d.getDate() + n); return dayKey(d); };
const addMonths = (k, n) => { const d = keyToDate(k); return dayKey(new Date(d.getFullYear(), d.getMonth() + n, 1, 12)); };
const monthOf = (k) => k.slice(0, 8) + '01';
const mondayOf = (k) => addDays(k, -((keyToDate(k).getDay() + 6) % 7));
const isDayKey = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(keyToDate(s));
const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const isOverdue = (t) => !t.done && !!t.date && t.date < dayKey();
const clockTime = (ms) => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };

// Short label for a task's day, as on the chips: "Today", "Tomorrow", "Fri 20", "3 Dec", "3 Dec 2027"
function dueLabel(t) {
    if (!t.date) return '';
    const d = keyToDate(t.date);
    const diff = Math.round((d - keyToDate(dayKey())) / 86400000);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    if (diff === -1) return 'Yesterday';
    if (Math.abs(diff) < 7) return `${CAL_DOW[(d.getDay() + 6) % 7]} ${d.getDate()}`;
    return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]}` + (d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '');
}

// ---------- Plan: the day of every task (and the time / length kept from older versions) ----------
function setPlanFields(t, entry) {
    const [date, time, dur] = Array.isArray(entry) ? entry : [];
    if (isDayKey(date)) t.date = date; else delete t.date;
    if (t.date && isTime(time)) t.time = time; else delete t.time;
    if (t.time && Number(dur) >= SNAP_MIN) t.dur = clamp(dur, SNAP_MIN, 720); else delete t.dur;
}

// Compact form for syncing: { id: [date, time, minutes, changed at] }. Every task is listed, also the
// ones without a day, so "no day" is a choice the other devices see (newest change wins).
function planMap() {
    const plan = {};
    tasks.forEach((t) => { plan[t.id] = [t.date || '', t.time || '', t.dur || 0, t.pAt || 0]; });
    return plan;
}

// Merges the plan saved by another device: for each task, the newest change wins.
// legacyIds: tasks the cloud knew in an older format without times of change (their missing entry = no day).
function mergePlan(remotePlan, legacyIds) {
    tasks.forEach((t) => {
        const e = remotePlan && remotePlan[t.id];
        const rAt = e ? Number(e[3]) || 0 : legacyIds.has(t.id) ? 0 : -1;
        if (rAt < 0 || rAt < (t.pAt || 0)) return;   // the cloud never saw it, or this device changed it later
        setPlanFields(t, e);
        t.pAt = rAt;
    });
}

// Gives a task a day, or takes it away (date null). Saved here, in the task's row and in the plan.
// time: the deadline time from the date picker (countdown.js); left out, the task keeps its own
function planTask(t, date, time = t.time) {
    setPlanFields(t, [date, time, t.dur]);
    t.pAt = Date.now();
    renderTasks();       // saves and redraws the To do list and the calendar
    cloudUpsert(t);
    pushSettings();
}

// Focus sessions of a day (used by the goals)
function sessionsOn(k) {
    return sessions
        .filter((s) => s.e - s.s >= 60000 && dayKey(new Date(s.s)) === k)
        .sort((a, b) => a.s - b.s);
}

// The tasks of a day: open first (the top priority one on top), then done; list order inside each (coming-up.js)
function tasksOn(k) {
    const list = tasks.filter((t) => t.date === k);
    return [...list.filter((t) => !t.done && t.id === topPriorityId), ...list.filter((t) => !t.done && t.id !== topPriorityId), ...list.filter((t) => t.done)];
}
