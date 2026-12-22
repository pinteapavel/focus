// Clockus — Clockus Lite: the phone version (board "Clockus Lite, on phones")
// Loaded as a classic script (shared global scope). Load order is set in app.html (last before main.js).
//
// Not a second app: under 700px the same app.html, data and account show a simpler layout (body.lite, app.css).
// - Three tabs in the bottom bar: Today (the Home tab, 'clock' in the code), Focus, Stats. Settings is reached from
//   the profile pop-up.
// - Today: the date and a greeting, the streak, one card about the full version (× hides it for two weeks), today's
//   tasks with a tick and "Add a task", one big "Start focus · N min" (the active timer profile).
// - Focus: only the timer, the current task, Start/Pause and Reset. Stats: this week in big numbers and seven bars.
// - Animated backgrounds are still pictures (animated-theme.js).
// - Settings: only the theme (Dark or Light), the account, the creator themes and the sounds; the rest is greyed, "On your computer".
// - The computer is suggested in two places here: the Today card, and a card after the 1st, 3rd and 10th finished
//   session on a phone (then never again). Both counters live in ui (liteHide, liteDone), saved and synced.
// Guides, never blocks: everything on the phone works.

const LITE_MQ = window.matchMedia('(max-width: 700px)');
const isLite = () => LITE_MQ.matches;
const LITE_URL = 'https://clockus.live/app';
const LITE_HIDE_MS = 14 * 86400000;
const LITE_NUDGE_AT = [1, 3, 10];
const LITE_SECTIONS = ['appearance', 'timer-alerts', 'account', 'creators'];   // the Settings sections that work on a phone
const LITE_THEMES = ['dark', 'light'];

const ltList = $('lt-list');
const ltAdd = $('lt-add');
const ltStart = $('lt-start');
const liteNudge = $('lite-nudge');

// ---------- "Send link": the phone's share sheet, or the link copied ----------
async function liteSend() {
    if (navigator.share) {
        try { await navigator.share({ title: 'Clockus', text: 'Open Clockus on your computer', url: LITE_URL }); } catch {}
        return;
    }
    try {
        await navigator.clipboard.writeText(LITE_URL);
        showToast({ type: 'success', title: 'Link copied', text: LITE_URL });
    } catch {
        showToast({ type: 'info', title: 'Open it on your computer', text: LITE_URL });
    }
}
document.addEventListener('click', (e) => {
    if (e.target.closest('[data-lite-send]')) liteSend();
});

// ---------- Today ----------
const liteGreeting = (h) => (h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening');

// Today's tasks: open ones planned for today or earlier, or with no day (like "tasks left" on Home), and the ones
// ticked off today; open first
function liteTodayTasks() {
    const k = dayKey();
    const open = tasks.filter((t) => !t.done && (!t.date || t.date <= k));
    const done = tasks.filter((t) => t.done && t.doneOn === today());
    return { open, list: open.concat(done) };
}

let liteSig = '';
function renderLiteToday(force) {
    if (!isLite() || document.body.dataset.tab !== 'clock') return;
    const d = new Date();
    const totals = totalsByDay();
    const streak = homeStreak(totals);
    const { open, list } = liteTodayTasks();
    const p = tpActive();
    const active = running || paused || mode === 'break';
    const showFull = Date.now() > (Number(ui.liteHide) || 0);
    const sig = JSON.stringify([d.getDate(), d.getHours() < 12, d.getHours() < 18, streak, list.map((t) => [t.id, t.text, t.done, t.date]),
        p.focus, active, showFull, currentTaskId]);
    if (!force && sig === liteSig) return;
    liteSig = sig;

    $('lt-date').textContent = `${HOME_DAYS[d.getDay()]}, ${d.getDate()} ${CAL_MONTHS[d.getMonth()]}`;
    $('lt-hello').textContent = liteGreeting(d.getHours());
    const chip = $('lt-streak');
    chip.innerHTML = HOME_ICONS.flame;   // fixed markup
    chip.append(String(streak));
    chip.setAttribute('aria-label', `${streak} day streak`);
    chip.title = `${streak} day streak`;
    $('lt-full').hidden = !showFull;

    $('lt-left').textContent = open.length ? `${open.length} left` : list.length ? 'All done' : '';
    const k = dayKey();
    const items = list.map((t) => {
        const li = makeEl('li', 'lt-item' + (t.done ? ' done' : ''));
        li.dataset.id = t.id;
        const label = makeEl('label');
        const box = makeEl('input');
        box.type = 'checkbox';
        box.checked = t.done;
        label.append(box, makeEl('span', 'lt-text', t.text));
        li.append(label);
        if (!t.done && t.date && t.date < k) li.append(makeEl('span', 'lt-due', dueLabel(t)));
        return li;
    });
    if (!items.length) items.push(makeEl('li', 'lt-empty', 'Nothing for today yet.'));
    ltList.replaceChildren(...items);

    ltStart.replaceChildren();
    ltStart.insertAdjacentHTML('beforeend', HOME_ICONS.play);   // fixed markup
    ltStart.append(active ? 'Back to focus' : `Start focus · ${p.focus} min`);
}

ltList.addEventListener('change', (e) => {
    const li = e.target.closest('li');
    const t = li && tasks.find((x) => x.id === Number(li.dataset.id));
    if (t && e.target.type === 'checkbox') { setTaskDone(t, e.target.checked); renderLiteToday(true); }
});
$('lt-add-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = ltAdd.value.trim();
    if (!text) return;
    addTask(text, dayKey());   // tasks.js: planned for today
    ltAdd.value = '';
    renderLiteToday(true);
});
ltStart.addEventListener('click', () => {
    if (running || paused || mode === 'break') { showTab('focus'); return; }
    const next = homeUpNext(dayKey());   // home.js: the top priority task, else today's first
    homeStart(next ? next.id : null);
});
$('lt-full-x').addEventListener('click', () => {
    changeUi('liteHide', Date.now() + LITE_HIDE_MS);   // saved and synced
    renderLiteToday(true);
    ltStart.focus();
});

// ---------- Stats: this week ----------
const LITE_DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
let liteStatsSig = '';
function renderLiteStats() {
    if (!isLite() || document.body.dataset.tab !== 'stats') return;
    const totals = totalsByDay();
    const k = dayKey();
    const mon = mondayOf(k);
    const days = LITE_DOW.map((_, i) => addDays(mon, i));
    const ms = days.map((d) => totals[d] || 0);
    const streak = homeStreak(totals);
    const sig = JSON.stringify([k, ms, streak]);
    if (sig === liteStatsSig) return;
    liteStatsSig = sig;
    $('ls-focus').textContent = fmtDuration(ms.reduce((a, b) => a + b, 0));
    $('ls-streak').textContent = `${streak} ${streak === 1 ? 'day' : 'days'}`;
    const max = Math.max(...ms, 1);
    const bars = days.map((d, i) => {
        const col = makeEl('span', 'ls-col' + (d === k ? ' today' : ''));
        const bar = makeEl('span', 'ls-bar');
        bar.style.height = `${Math.max(4, Math.round((ms[i] / max) * 100))}%`;
        col.append(bar, makeEl('span', 'ls-day', LITE_DOW[i]));
        return col;
    });
    const box = $('ls-bars');
    box.replaceChildren(...bars);
    box.setAttribute('aria-label', 'Focus this week: ' + days.map((d, i) => `${CAL_DAY_FULL[keyToDate(d).getDay()]} ${fmtDuration(ms[i])}`).join(', '));
}

// ---------- After a finished session: the nudge (timer.js calls this when a focus session ends) ----------
function liteSessionDone() {
    if (!isLite()) return;
    const n = (Number(ui.liteDone) || 0) + 1;
    changeUi('liteDone', n);   // saved and synced like the other settings
    if (LITE_NUDGE_AT.includes(n)) liteNudge.hidden = false;
}
$('lite-nudge-no').addEventListener('click', () => { liteNudge.hidden = true; startBtn.focus({ preventScroll: true }); });
liteNudge.addEventListener('click', (e) => { if (e.target.closest('[data-lite-send]')) liteNudge.hidden = true; });

// ---------- Settings: the theme, the account and the sounds; the rest "On your computer" ----------
const liteOffEls = [];   // what Lite greyed, to give back on a wider screen
function liteSettings(on) {
    liteOffEls.forEach(([el, wasDisabled]) => {
        el.classList.remove('lite-off');
        el.inert = false;
        if ('disabled' in el && el.matches('button')) el.disabled = wasDisabled;
    });
    liteOffEls.length = 0;
    if (!on) return;
    const off = (el, disable) => {
        liteOffEls.push([el, el.disabled]);
        el.classList.add('lite-off');
        if (disable) el.disabled = true; else el.inert = true;
    };
    document.querySelectorAll('.set-nav-item').forEach((b) => { if (!LITE_SECTIONS.includes(b.dataset.sec)) off(b, true); });
    // Appearance: only the Dark and Light tiles; everything after the themes is greyed
    document.querySelectorAll('[data-theme-choice]').forEach((b) => { if (!LITE_THEMES.includes(b.dataset.themeChoice)) off(b, true); });
    document.querySelectorAll('#set-appearance .set-more, #set-appearance .set-more-row').forEach((el) => off(el, false));
    const themes = document.querySelector('#set-appearance .set-themes');
    let after = themes && themes.nextElementSibling;
    for (; after; after = after.nextElementSibling) off(after, false);
}

// ---------- Lite on or off ----------
const liteToday = $('lite-today');
const clockLabel = $('clock-btn').querySelector('.nav-label');
function applyLite() {
    const on = isLite();
    document.body.classList.toggle('lite', on);
    // The first tab is "Today" here; Settings comes from the profile pop-up
    clockLabel.textContent = on ? 'Today' : 'Home';
    $('clock-btn').title = on ? 'Today' : 'Home';
    $('clock-btn').setAttribute('aria-label', on ? 'Today' : 'Home');
    if (typeof placeSettings === 'function') placeSettings();   // the rows back in their phone sections first (settings.js)
    liteSettings(on);
    if (!on) liteNudge.hidden = true;
    if (typeof syncThemeBg === 'function') syncThemeBg();   // the background as a still picture (animated-theme.js)
    liteSig = '';
    liteStatsSig = '';
    renderLiteToday(true);
    renderLiteStats();
}
LITE_MQ.addEventListener('change', applyLite);
new MutationObserver(() => { renderLiteToday(true); renderLiteStats(); })
    .observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });
setInterval(() => {
    if (document.hidden) return;
    renderLiteToday(false);   // a new day, a session, tasks from another device
    renderLiteStats();
}, 2000);
applyLite();
