// Clockus — a quiet calendar at the top of the Tasks panel (tasks-panel.js)
// Loaded as a classic script (shared global scope). Load order is set in app.html (after tasks-panel.js).
//
// A week strip: 7 day pills (weekday, date, one dot per open task of the day, up to three), today outlined, arrows
// to change week, and "Month", which unfolds it into a small month with the same dots ("Week" folds it back; the
// choice is ui.tasksCal, saved and synced). Under it the list is grouped by when: Today, This week, Later, No date
// (tasks.js). A tap on a day shows only that day, and the add field gives new tasks that day; "Show all" goes back.
// A task dragged onto a day gets that day (task-reorder.js). The same dates as the Calendar tab (t.date, planTask).

const tcTitle = $('tc-title');
const tcGrid = $('tc-grid');
const tcMode = $('tc-mode');
const tcDayRow = $('tc-day');
const tcDayName = $('tc-day-name');
const tcHint = $('tc-hint');
const tcSum = $('tc-sum');

if (!['week', 'month'].includes(ui.tasksCal)) ui.tasksCal = 'week';
const tcMonth = () => ui.tasksCal === 'month';
let tcAnchor = mondayOf(dayKey());   // the first day shown: a Monday (week) or the 1st (month)
let tcDay = null;                    // the tapped day; null: all tasks
let tcDrop = null;                   // the day under a dragged task

const tcName = (k) => { const d = keyToDate(k); return `${CAL_DAY_FULL[d.getDay()]} ${d.getDate()}`; };
const tcShort = (k) => { const d = keyToDate(k); return `${CAL_DOW[(d.getDay() + 6) % 7]} ${d.getDate()}`; };

// ISO week number (the week of its Thursday)
function tcWeekNo(k) {
    const th = keyToDate(addDays(mondayOf(k), 3));
    const jan1 = new Date(th.getFullYear(), 0, 1, 12);
    return Math.floor(Math.round((th - jan1) / 86400000) / 7) + 1;
}

// ---------- The list grouped by when (used by tasks.js) ----------
// Overdue first (open tasks from earlier days, with "Move to today"; shown only when there are some)
const TC_GROUPS = ['Overdue', 'Today', 'This week', 'Later', 'No date'];
function tcGroup(t) {
    if (!t.date) return 4;
    if (isOverdue(t)) return 0;
    const k = dayKey();
    if (t.date <= k) return 1;   // done today, from an earlier day
    return t.date <= addDays(mondayOf(k), 6) ? 2 : 3;
}

// The group's title above its first task; none when one day is shown
function tcHead(t, visible) {
    if (tcDay) return null;
    const i = visible.indexOf(t);
    const g = tcGroup(t);
    if (i > 0 && tcGroup(visible[i - 1]) === g) return null;
    const li = makeEl('li', 'todo-group');
    li.append(makeEl('span', '', g === 1 ? `${TC_GROUPS[1]} · ${tcShort(dayKey())}` : TC_GROUPS[g]));
    if (g === 0) {
        const move = makeEl('button', 'tc-move', 'Move to today');
        move.type = 'button';
        move.addEventListener('click', tcMoveLate);
        li.append(move);
    }
    li.append(makeEl('span', 'todo-group-n', String(visible.filter((x) => tcGroup(x) === g).length)));
    return li;
}

// Every overdue task gets today (keeps its time), as one change
function tcMoveLate() {
    const k = dayKey();
    const late = tasks.filter(isOverdue);
    late.forEach((t) => { setPlanFields(t, [k, t.time, t.dur]); t.pAt = Date.now(); });
    renderTasks();
    late.forEach(cloudUpsert);
    pushSettings();
    taskInput.focus({ preventScroll: true });   // the button is gone with its group
}

const tcFilter = (list) => (tcDay ? list.filter((t) => t.date === tcDay) : list);
const tcEmptyText = () => (tcDay ? `Nothing planned for ${tcName(tcDay)}.` : null);

// ---------- The strip ----------
function renderTasksCal() {
    const k = dayKey();
    const month = tcMonth();
    const counts = {};
    tasks.forEach((t) => { if (!t.done && t.date) counts[t.date] = (counts[t.date] || 0) + 1; });

    const a = keyToDate(tcAnchor);
    tcTitle.textContent = month ? `${CAL_MONTHS[a.getMonth()]} ${a.getFullYear()}`
        : `${CAL_MONTHS[keyToDate(addDays(tcAnchor, 3)).getMonth()]} · week ${tcWeekNo(tcAnchor)}`;
    tcMode.textContent = month ? 'Week' : 'Month';
    tcMode.setAttribute('aria-expanded', String(month));
    $('tc-prev').setAttribute('aria-label', month ? 'Previous month' : 'Previous week');
    $('tc-next').setAttribute('aria-label', month ? 'Next month' : 'Next week');

    const days = [];
    if (month) {
        const end = addMonths(tcAnchor, 1);
        for (let d = mondayOf(tcAnchor); d < end; d = addDays(d, 1)) days.push(d);
    } else {
        for (let i = 0; i < 7; i++) days.push(addDays(tcAnchor, i));
    }
    const cells = month ? CAL_DOW.map((n) => makeEl('span', 'tc-dow', n[0])) : [];
    days.forEach((d) => {
        if (d < tcAnchor) { cells.push(makeEl('span', 'tc-blank')); return; }   // before the 1st
        const dt = keyToDate(d);
        const n = counts[d] || 0;
        const b = makeEl('button', 'tc-pill' + (d === k ? ' today' : '') + (d === tcDay ? ' on' : '')
            + (month && d < k ? ' past' : '') + (d === tcDrop ? ' drop' : ''));
        b.type = 'button';
        b.dataset.day = d;
        if (!month) b.append(makeEl('span', 'tc-dow', CAL_DOW[(dt.getDay() + 6) % 7]));
        b.append(makeEl('span', 'tc-num', String(dt.getDate())));
        const dots = makeEl('span', 'tc-dots');
        for (let i = 0; i < Math.min(n, 3); i++) dots.append(makeEl('i'));
        b.append(dots);
        b.setAttribute('aria-pressed', String(d === tcDay));
        b.setAttribute('aria-label', `${CAL_DAY_FULL[dt.getDay()]} ${dt.getDate()} ${CAL_MONTHS[dt.getMonth()]}, `
            + (n ? `${n} ${n === 1 ? 'task' : 'tasks'}` : 'no tasks'));
        cells.push(b);
    });
    const focused = tcGrid.contains(document.activeElement) ? document.activeElement.dataset.day : null;
    tcGrid.classList.toggle('month', month);
    tcGrid.replaceChildren(...cells);
    // Redrawn under the keyboard: the focus stays on the same day
    const again = focused && tcGrid.querySelector(`[data-day="${focused}"]`);
    if (again) again.focus({ preventScroll: true });

    // One day shown: its name, "Show all", the add field for that day and how full the day is
    tcDayRow.hidden = !tcDay;
    taskInput.placeholder = tcDay ? `Add a task for ${tcDay <= addDays(k, 6) && tcDay >= k ? CAL_DAY_FULL[keyToDate(tcDay).getDay()] : tcName(tcDay)}` : 'Add a task...';
    if (tcDay) {
        tcDayName.textContent = tcName(tcDay);
        const list = tasks.filter((t) => onTodoList(t) && t.date === tcDay);
        const mins = list.reduce((s, t) => s + (!t.done && t.dur ? t.dur : 0), 0);
        // The length kept from older versions (t.dur), when there is one
        const hm = [mins >= 60 ? `${Math.floor(mins / 60)}h` : '', mins % 60 ? `${mins % 60}m` : ''].filter(Boolean).join(' ');
        const planned = mins ? ` · about ${hm} planned` : '';
        tcSum.textContent = list.length ? `${list.length} ${list.length === 1 ? 'task' : 'tasks'}${planned}` : '';
    }
    tcSum.hidden = !tcDay || !tcSum.textContent;
}

// The day the view keeps when it changes: the tapped one, else today if shown, else the first one shown
function tcKeepDay() {
    if (tcDay) return tcDay;
    const k = dayKey();
    const end = tcMonth() ? addMonths(tcAnchor, 1) : addDays(tcAnchor, 7);
    return k >= tcAnchor && k < end ? k : tcAnchor;
}

function tcShow(day) {
    tcDay = day;
    renderTasks();   // the list and the strip
}

tcGrid.addEventListener('click', (e) => {
    const b = e.target.closest('.tc-pill');
    if (b) tcShow(tcDay === b.dataset.day ? null : b.dataset.day);
});
$('tc-all').addEventListener('click', () => tcShow(null));
$('tc-prev').addEventListener('click', () => tcStep(-1));
$('tc-next').addEventListener('click', () => tcStep(1));
tcMode.addEventListener('click', () => {
    const keep = tcKeepDay();
    changeUi('tasksCal', tcMonth() ? 'week' : 'month');   // saved and synced like the other settings
    tcAnchor = tcMonth() ? monthOf(keep) : mondayOf(keep);
    renderTasksCal();
});

// The view moves by a week or a month (the arrows, and ← → while the panel is open: shortcuts.js)
function tcStep(dir) {
    tcAnchor = tcMonth() ? addMonths(tcAnchor, dir) : addDays(tcAnchor, 7 * dir);
    renderTasksCal();
}

// T: back to today (a day that was tapped becomes today)
function tcToday() {
    const k = dayKey();
    tcAnchor = tcMonth() ? monthOf(k) : mondayOf(k);
    if (tcDay) tcShow(k); else renderTasksCal();
}

// From Home (the calendar chip) and the "Coming up" notification: Focus, the panel open, that day selected
function openTasksDay(k) {
    openTasks();
    tcDay = k || null;
    if (k) tcAnchor = tcMonth() ? monthOf(k) : mondayOf(k);
    renderTasks();
}

// Settings from another device (sync.js): the view follows week or month
function tcSyncMode() {
    const keep = tcKeepDay();
    tcAnchor = tcMonth() ? monthOf(keep) : mondayOf(keep);
    renderTasksCal();
}

// ---------- Drag a task onto a day (task-reorder.js) ----------
function tcDragOver(x, y) {
    const pill = document.elementsFromPoint(x, y).find((el) => el.classList.contains('tc-pill'));
    const day = pill ? pill.dataset.day : null;
    if (day !== tcDrop) {
        tcDrop = day;
        tcGrid.querySelectorAll('.tc-pill').forEach((p) => p.classList.toggle('drop', p.dataset.day === day));
    }
    tcHint.hidden = false;
    tcHint.textContent = 'Drop on a day to plan it' + (day ? ` · ${tcShort(day)}` : '');
    return day;
}

function tcDragEnd() {
    tcDrop = null;
    tcGrid.querySelectorAll('.tc-pill.drop').forEach((p) => p.classList.remove('drop'));
    tcHint.hidden = true;
}
// The first drawing comes with renderTasks() in main.js
