// Clockus — the Tasks panel on Focus (To do and Focus are one tab)
// Loaded as a classic script (shared global scope). Load order is set in app.html (after task-notes.js).
//
// The whole To do list (add field, search with /, filters, drag to reorder, edit, notes, done tasks moving down)
// sits in a frosted panel on the right of Focus. Closed by default: the timer stays in the centre. Opening it
// (the Tasks button, N, /, or a click on "Working on") slides the panel in from the right while the timer glides
// to the left half, about 0.35 s (CSS); closing (×, Esc, the button, a click outside) plays it backwards.
// Open or closed is remembered like the other settings (ui.tasksPanel, synced). Clean mode and Aesthetic mode
// hide it. On a phone it is a sheet from the bottom.

const tasksPanel = $('tasks-panel');
const tasksBtn = $('tasks-btn');
const tasksBtnCount = $('tasks-btn-count');
const tpCount = $('tp-count');
let tpTemp = null;   // opened for the onboarding tour only, not remembered (null: follow ui.tasksPanel)

const tasksOpen = () => (tpTemp !== null ? tpTemp : !!ui.tasksPanel);
// On screen: Focus, open, and neither Clean mode nor Aesthetic mode
const tasksShown = () => document.body.dataset.tab === 'focus' && tasksOpen()
    && !document.body.classList.contains('clean') && !document.body.classList.contains('aesthetic');

function renderTasksPanel() {
    const open = tasksOpen();
    document.body.classList.toggle('tasks-open', open);
    tasksBtn.classList.toggle('on', open);
    tasksBtn.setAttribute('aria-expanded', String(open));
    // Out of reach of Tab and screen readers while it is not on screen
    const shown = tasksShown();
    if (!shown && tasksPanel.contains(document.activeElement)) tasksBtn.focus({ preventScroll: true });
    tasksPanel.inert = !shown;
}

// The number of open tasks on the button, "5 open · 1 done" in the panel
function renderTasksCount() {
    const list = tasks.filter(onTodoList);
    const done = list.filter((t) => t.done).length;
    const open = list.length - done;
    tasksBtnCount.textContent = open ? String(open) : '';
    tasksBtn.setAttribute('aria-label', open ? `Tasks, ${open} open` : 'Tasks');
    tpCount.textContent = list.length ? `${open} open · ${done} done` : '';
}

// save false: for the tour, not remembered
function setTasksOpen(open, save = true) {
    if (save) {
        tpTemp = null;
        if (!!ui.tasksPanel !== open) changeUi('tasksPanel', open);   // saved and synced like the other settings
    } else {
        tpTemp = open;
    }
    renderTasksPanel();
}

function tasksPanelTemp(open) {
    if (open === null) { tpTemp = null; renderTasksPanel(); } else setTasksOpen(open, false);
}

// Everything that used to open To do: Focus with the panel open; then: 'add' (the cursor in "Add a task"),
// 'search' (in the search)
function openTasks(then) {
    // Phones (Clockus Lite): the tasks are on Today, not in a panel
    if (typeof isLite === 'function' && isLite()) {
        showTab('clock');
        if (then === 'add') $('lt-add').focus({ preventScroll: true });
        return;
    }
    if (document.body.dataset.tab !== 'focus') showTab('focus');
    if (document.body.classList.contains('clean')) setClean(false);
    setTasksOpen(true);
    if (then === 'add') taskInput.focus({ preventScroll: true });
    else if (then === 'search') { tnQuery.focus({ preventScroll: true }); tnQuery.select(); }
}

function closeTasks() {
    if (typeof closeTask === 'function') closeTask();   // the note panel goes with it (task-notes.js)
    setTasksOpen(false);
}

function toggleTasks() {
    if (tasksOpen()) closeTasks(); else openTasks();
}

tasksBtn.addEventListener('click', toggleTasks);
$('tp-close').addEventListener('click', closeTasks);

// Esc closes it (after the note panel, a date picker, an edit or the tour have had theirs)
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !tasksShown()) return;
    if (typeof tnOpenId !== 'undefined' && tnOpenId !== null) return;
    if (typeof obIndex !== 'undefined' && obIndex >= 0) return;
    if (e.target.closest && e.target.closest('.pk, .mv-sheet, .edit-input, .tp-card, .tp-menu, .tp-row')) return;
    if (document.querySelector('.goals-modal:not([hidden]), .pk:not([hidden]), .mv-sheet:not([hidden])')) return;
    closeTasks();
}, true);

// A click on the empty space around the timer closes it (buttons, fields and the panels keep it open)
document.addEventListener('click', (e) => {
    if (!tasksShown() || !e.target.closest) return;
    if (e.target.closest('.tasks-panel, .tn-panel, .pk, .mv-sheet, .goals-modal, .toast, .topbar, .ob-tour, .ob-block, .tp-card, .tp-dim, .tp-menu, .cmdk-back, button, a, input, textarea, select, label, [role="dialog"]')) return;
    if (!document.body.contains(e.target)) return;   // redrawn while clicked
    closeTasks();
});

// A click on a task makes it the current one ("Working on"); the box still ticks it off
todoList.addEventListener('click', (e) => {
    const text = e.target.closest('label > span');
    if (!text) return;
    const li = text.closest('li');
    const t = li && tasks.find((x) => x.id === Number(li.dataset.id));
    if (!t) return;
    e.preventDefault();   // not the checkbox
    if (!t.done && currentTaskId !== t.id) setCurrentTask(t.id);
}, true);

// The tab, Clean mode and Aesthetic mode change what is on screen
new MutationObserver(renderTasksPanel).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-tab'] });

renderTasksPanel();
renderTasksCount();
