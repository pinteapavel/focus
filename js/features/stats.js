// Clockus — Stats tab: cards, streak, chart and the yearly focus map
// Loaded as a classic script (shared global scope). Load order is set in app.html.

// ---------- Stats dashboard ----------
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const rangeBtns = document.querySelectorAll('[data-range]');
let statsRange = 'week';
let statsTimer = null;

// n days before today, at noon (avoids daylight-saving edge cases)
function dateAgo(n) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return d;
}

function totalsByDay() {
    const totals = {};
    for (const days of Object.values(focusLog)) {
        for (const [day, ms] of Object.entries(days)) totals[day] = (totals[day] || 0) + ms;
    }
    return totals;
}

function makeEl(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

function renderStatsSoon() {
    if (statsTimer) return;
    statsTimer = setTimeout(() => { statsTimer = null; renderStats(); }, 1000);
}

const HOUR_MS = 3600000;
// Focus map colour of a day (l0..l4): 0 min empty, under 1h, 1h, 2h, 3h+. Also the weekly card (share-week.js)
// and a friend's map (friends.js)
const mapLevel = (ms) => (ms > 0 ? Math.min(4, Math.floor(ms / HOUR_MS) + 1) : 0);

// Streak = consecutive days with 1h+ of focus. If today has not reached 1h yet,
// the streak is still alive and counts back from yesterday ("at risk" until midnight).
function renderStreak(ms) {
    const todayCounted = ms(dateAgo(0)) >= HOUR_MS;
    const startOffset = todayCounted ? 0 : 1;
    let n = 0;
    while (n < 365 && ms(dateAgo(startOffset + n)) >= HOUR_MS) n++;

    let best = 0;
    let run = 0;
    for (let i = 364; i >= 0; i--) {
        if (ms(dateAgo(i)) >= HOUR_MS) { run++; best = Math.max(best, run); } else run = 0;
    }
    const savedBest = store.get('bestStreak', 0);
    best = Math.max(best, savedBest, n);
    if (best > savedBest) store.set('bestStreak', best);

    $('streak-n').textContent = n;
    $('streak-unit').textContent = n === 1 ? ' day' : ' days';
    $('streak-best').textContent = `best: ${best}`;

    // day -> position inside the current streak (1 = first day), for the map
    const map = {};
    for (let k = 0; k < n; k++) map[dayKey(dateAgo(startOffset + k))] = n - k;
    return map;
}

function renderStats() {
    renderGoals();
    const totals = totalsByDay();
    // No focus session yet: the numbers and the Focus map faded, one card over the map with a button to start
    const noFocus = !(sessions.length > 0 || Object.values(totals).some((v) => v > 0));
    $('map-empty').hidden = !noFocus;
    $('stats-container').classList.toggle('stats-empty', noFocus);
    const ms = (d) => totals[dayKey(d)] || 0;
    const now = dateAgo(0);
    const month = statsRange === 'month';

    // Cards
    const today = ms(now);
    const diff = today - ms(dateAgo(1));
    const goalMs = goals ? goals.focus * 60000 : 0;
    const over = today - goalMs;
    $('sc-today').textContent = fmtDuration(today);
    // Against the daily goal; without one (or on a rest day) against yesterday
    $('sc-today-sub').textContent = isActiveDay(dayKey(now))
        ? (over < 0 ? `${fmtDuration(-over)} left of your ${fmtGoal(goals.focus)} goal`
            : over < 60000 ? `${fmtGoal(goals.focus)} goal reached`
            : `${fmtDuration(over)} over your ${fmtGoal(goals.focus)} goal`)
        : !today && !ms(dateAgo(1)) ? 'No focus yet'
        : Math.abs(diff) < 60000 ? 'Same as yesterday'
        : `${diff > 0 ? '+' : '-'}${fmtDuration(Math.abs(diff))} vs yesterday`;

    const elapsed = month ? now.getDate() : ((now.getDay() + 6) % 7) + 1;
    let sum = 0;
    for (let i = 0; i < elapsed; i++) sum += ms(dateAgo(i));
    $('sc-period-label').textContent = month ? 'This month' : 'This week';
    $('sc-period').textContent = fmtDuration(sum);
    $('sc-period-sub').textContent = goals && !month ? `of ${fmtGoal(weeklyGoalMin())} goal` : `avg ${fmtDuration(sum / elapsed)} / day`;
    const streakMap = renderStreak(ms);
    renderRecords(totals);

    // Chart: last 7 or 30 days
    const span = month ? 30 : 7;
    const bars = [];
    for (let i = span - 1; i >= 0; i--) {
        const d = dateAgo(i);
        bars.push({ d, v: ms(d), today: i === 0 });
    }
    const maxV = Math.max(...bars.map((b) => b.v), goalMs, HOUR_MS);
    const chart = $('chart');
    chart.replaceChildren();
    chart.classList.toggle('month', month);
    chart.classList.toggle('has-goal', !!goals);
    bars.forEach((b, idx) => {
        const col = makeEl('div', 'chart-col' + (b.today ? ' today' : ''));
        const date = `${DAY_NAMES[b.d.getDay()]} ${b.d.getDate()} ${MONTH_NAMES[b.d.getMonth()]}`;
        col.title = `${date} · ${b.v ? fmtDuration(b.v) : 'No focus'}`;
        const area = makeEl('div', 'chart-area');
        const bar = makeEl('div', 'chart-bar');
        bar.style.height = `${(b.v / maxV) * 100}%`;
        area.append(bar);
        const label = month ? (idx % 5 === 4 ? String(b.d.getDate()) : '') : b.today ? 'Today' : DAY_NAMES[b.d.getDay()];
        col.append(area, makeEl('span', 'chart-lbl', label));
        chart.append(col);
    });
    if (goals) {
        const line = makeEl('div', 'chart-goal');
        line.style.setProperty('--at', goalMs / maxV);
        line.append(makeEl('span', '', `goal ${fmtGoal(goals.focus)}`));
        chart.append(line);
    }
    chart.setAttribute('aria-label', 'Focus per day: ' + [...chart.querySelectorAll('.chart-col')].map((c) => c.title).join(', '));
    $('chart-title').textContent = month ? 'Last 30 days' : 'Last 7 days';

    renderMap(totals, now, streakMap);
}

// ---------- Records ----------
// Saved on their own under 'records' (like bestStreak), so pruning the focus log after 365 days never lowers them:
// { day, week, streak, session: { v: value, id: its day / first day, newOn: day it was beaten, to: streak end },
//   since: first day with focus, archived: ms of pruned days, archivedTo: days before this are in 'archived' }
const parseDay = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d, 12);
};
const shiftDay = (key, n) => {
    const d = parseDay(key);
    d.setDate(d.getDate() + n);
    return dayKey(d);
};

// A record only goes up. Beating one set on another day shows NEW until midnight.
function bumpRecord(rec, name, v, id, extra) {
    const prev = rec[name];
    if (v <= 0 || (prev && v <= prev.v)) return;
    const newOn = prev && prev.v > 0 && prev.id !== id ? dayKey() : (prev ? prev.newOn || null : null);
    rec[name] = { v, id, newOn, ...extra };
}

function updateRecords(totals) {
    const saved = store.get('records', {});
    const rec = saved && typeof saved === 'object' ? { ...saved } : {};
    const days = Object.keys(totals).filter((k) => totals[k] > 0).sort();

    let bestDay = null;
    for (const k of days) if (!bestDay || totals[k] > totals[bestDay]) bestDay = k;
    if (bestDay) bumpRecord(rec, 'day', totals[bestDay], bestDay);

    const weeks = {};                                   // Monday -> total
    for (const k of days) {
        const w = shiftDay(k, -((parseDay(k).getDay() + 6) % 7));
        weeks[w] = (weeks[w] || 0) + totals[k];
    }
    let bestWeek = null;
    for (const w of Object.keys(weeks)) if (!bestWeek || weeks[w] > weeks[bestWeek]) bestWeek = w;
    if (bestWeek) bumpRecord(rec, 'week', weeks[bestWeek], bestWeek);

    let best = null;                                    // longest run of 1h+ days
    let run = null;
    for (const k of days) {
        if (totals[k] < HOUR_MS) continue;
        run = run && shiftDay(run.to, 1) === k ? { ...run, v: run.v + 1, to: k } : { v: 1, id: k, to: k };
        if (!best || run.v > best.v) best = run;
    }
    if (best) bumpRecord(rec, 'streak', best.v, best.id, { to: best.to });

    let bestSession = null;
    for (const [k, v] of Object.entries(focusLongest)) if (!bestSession || v > focusLongest[bestSession]) bestSession = k;
    if (bestSession) bumpRecord(rec, 'session', focusLongest[bestSession], bestSession);

    if (days.length && (!rec.since || days[0] < rec.since)) rec.since = days[0];
    if (JSON.stringify(rec) !== JSON.stringify(saved)) store.set('records', rec);
    return rec;
}

// Records from another device (sync.js): each one keeps the larger value; "since" the earlier day, the archived
// total the newer one (the same pair the device that pruned more days has)
function mergeRecords(remote) {
    if (!remote || typeof remote !== 'object') return;
    const saved = store.get('records', {});
    const rec = saved && typeof saved === 'object' ? { ...saved } : {};
    const isDay = (k) => typeof k === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k);
    for (const name of ['day', 'week', 'streak', 'session']) {
        const r = remote[name];
        const v = r && Number(r.v);
        if (!r || !Number.isFinite(v) || v <= 0 || !isDay(r.id) || (rec[name] && v <= rec[name].v)) continue;
        rec[name] = { v, id: r.id, newOn: isDay(r.newOn) ? r.newOn : null, ...(isDay(r.to) ? { to: r.to } : {}) };
    }
    if (isDay(remote.since) && (!rec.since || remote.since < rec.since)) rec.since = remote.since;
    if (isDay(remote.archivedTo) && Number.isFinite(Number(remote.archived)) && (!rec.archivedTo || remote.archivedTo > rec.archivedTo)) {
        rec.archivedTo = remote.archivedTo;
        rec.archived = Number(remote.archived);
    }
    if (JSON.stringify(rec) !== JSON.stringify(saved)) store.set('records', rec);
}

// Called before old days are pruned: their records stay, and their time is added to the all-time total once
function archiveOldFocus(cutoff) {
    const totals = totalsByDay();
    const rec = updateRecords(totals);
    if (rec.archivedTo && rec.archivedTo >= cutoff) return;
    let add = 0;
    for (const [k, ms] of Object.entries(totals)) if (k < cutoff && k >= (rec.archivedTo || '')) add += ms;
    rec.archived = (rec.archived || 0) + add;
    rec.archivedTo = cutoff;
    store.set('records', rec);
}

function renderRecords(totals) {
    const rec = updateRecords(totals);
    const todayKey = dayKey();
    // The year is written only when it is not this one
    const withYear = (text, d) => text + (d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '');
    const show = (name, r, value, sub) => {
        $(`rec-${name}`).classList.toggle('new', !!r && r.newOn === todayKey);
        $(`rec-${name}-v`).textContent = value;
        $(`rec-${name}-sub`).textContent = sub;
    };

    const day = rec.day && parseDay(rec.day.id);
    show('day', rec.day, fmtDuration(day ? rec.day.v : 0),
        day ? withYear(`${DAY_NAMES[day.getDay()]} ${day.getDate()} ${MONTH_NAMES[day.getMonth()]}`, day) : '');

    // ISO week number (share-week.js); its Thursday decides which year the week belongs to
    show('week', rec.week, fmtDuration(rec.week ? rec.week.v : 0),
        rec.week ? withYear(`week ${isoWeek(parseDay(rec.week.id))}`, parseDay(shiftDay(rec.week.id, 3))) : '');

    // Longest streak (bestStreak may know a longer one from before the log was pruned: no date then)
    const streak = Math.max(rec.streak ? rec.streak.v : 0, store.get('bestStreak', 0));
    const known = rec.streak && rec.streak.v === streak ? rec.streak : null;
    let when = '';
    if (known) {
        const a = parseDay(known.id);
        const b = parseDay(known.to);
        when = withYear(a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()
            ? b.toLocaleDateString('en', { month: 'long' })
            : `${MONTH_NAMES[a.getMonth()]} – ${MONTH_NAMES[b.getMonth()]}`, b);
    }
    show('streak', known, `${streak} ${streak === 1 ? 'day' : 'days'}`, when);

    // Average and number of active days, over the last 365 days
    const cutoff = dayKey(dateAgo(364));
    let active = 0;
    let sum = 0;
    for (const [k, ms] of Object.entries(totals)) if (k >= cutoff && ms > 0) { active++; sum += ms; }
    $('rec-avg-v').textContent = fmtDuration(active ? sum / active : 0);

    // Total: the log plus the days already pruned from it
    let total = rec.archived || 0;
    for (const ms of Object.values(totals)) total += ms;
    $('rec-all-v').textContent = total >= HOUR_MS ? `${Math.floor(total / HOUR_MS)}h` : fmtDuration(total);
    $('rec-all-sub').textContent = `${active} active ${active === 1 ? 'day' : 'days'}`;
}

const mapGrid = $('map-grid');
const mapWrap = $('map-wrap');
const mapTip = $('map-tip');

function renderMap(totals, now, streakMap) {
    const offset = (now.getDay() + 6) % 7;      // days since Monday
    const count = 364 + offset + 1;
    if (mapGrid.dataset.count !== String(count)) {   // build once, then only update colors
        mapGrid.replaceChildren();
        for (let i = 0; i < count; i++) {
            const cell = makeEl('i', 'map-cell l0');
            cell.style.gridColumn = String(Math.floor(i / 7) + 1);
            cell.style.gridRow = String((i % 7) + 1);
            mapGrid.append(cell);
        }
        mapGrid.dataset.count = String(count);
    }
    mapGrid.querySelectorAll('.map-cell').forEach((cell, i) => {
        const d = dateAgo(offset + 364 - i);
        const ms = totals[dayKey(d)] || 0;
        const streakDay = streakMap[dayKey(d)];
        cell.className = `map-cell l${mapLevel(ms)}`;
        cell.dataset.ms = ms;
        cell.dataset.streak = streakDay || '';
        cell.dataset.label = `${DAY_NAMES[d.getDay()]} ${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`
            + (d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : '');
    });
}

function showTip(cell) {
    const ms = Number(cell.dataset.ms);
    mapTip.textContent = `${cell.dataset.label} · ${ms ? fmtDuration(ms) : 'No focus'}`
        + (cell.dataset.streak ? ` · streak day ${cell.dataset.streak}` : '');
    mapTip.hidden = false;
    const box = mapTip.parentElement.getBoundingClientRect();
    const c = cell.getBoundingClientRect();
    const tw = mapTip.offsetWidth;
    const th = mapTip.offsetHeight;
    const center = c.left - box.left + c.width / 2;
    const left = Math.max(0, Math.min(box.width - tw, center - tw / 2));
    mapTip.style.left = `${left}px`;
    mapTip.style.top = `${c.top - box.top - th - 8}px`;
    mapTip.style.setProperty('--arrow', `${Math.max(8, Math.min(tw - 8, center - left))}px`);
}

mapGrid.addEventListener('mouseover', (e) => {
    const cell = e.target.closest('.map-cell');
    if (cell) showTip(cell);
});
mapGrid.addEventListener('click', (e) => {
    const cell = e.target.closest('.map-cell');
    if (cell) showTip(cell);
});
mapGrid.addEventListener('mouseleave', () => { mapTip.hidden = true; });
mapWrap.addEventListener('scroll', () => { mapTip.hidden = true; });
document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.map-cell')) mapTip.hidden = true;
});

rangeBtns.forEach((b) => b.addEventListener('click', () => {
    statsRange = b.dataset.range;
    rangeBtns.forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', String(x === b));
    });
    renderStats();
}));

// "Start focusing": starts a focus session with the Focus length, on the Focus tab (home.js)
$('stats-start').addEventListener('click', () => homeStart(null));
