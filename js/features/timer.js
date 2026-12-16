// Clockus — Pomodoro timer (its lengths come from the active timer profile: profiles.js)
// Loaded as a classic script (shared global scope). Load order is set in app.html.

// ---------- Timer ----------
let settings = store.get('settings', { focus: 25, brk: 5 });
let mode = 'focus';            // 'focus' | 'break'
let running = false;
let paused = false;
let endTime = null;
let tick = null;

// Flow (the Timer | Flow switch on Focus, key W, remembered on this device): counts up from 00:00, no end, no
// breaks. It runs as a focus session (mode 'focus', endTime Infinity), so its time is counted by accrueFocus() like
// any session: Stats, streak, goals, the current task, the weekly card. Here `remaining` holds the time so far.
let flow = store.get('flow', false) === true;
let flowFrom = 0;              // elapsed = now - flowFrom while it runs (moved on by a pause)
let flowSince = 0;             // when this flow started: "In flow · since 15:02"
// Away longer than this (page closed, computer asleep): the flow is paused at the last moment the page was seen,
// without the time away (focus-log.js). The normal timer is not affected.
const FLOW_IDLE = 15 * 60000;

// Long break: after every N focus sessions (the profile's "after N sessions"), counted on this device
let rounds = Number(store.get('rounds', 0)) || 0;
let longBrk = false;           // the break now running (or next) is the long one
const breakMin = () => (longBrk ? settings.long || settings.brk : settings.brk);
const duration = () => (flow ? 0 : (mode === 'focus' ? settings.focus : breakMin()) * 60000);   // Flow starts at 00:00
// How much of the session is done, 0 to 1 (the rings of the tab icon and the miniplayer); Flow is always full
const timerFrac = () => (flow ? 1 : 1 - Math.max(0, Math.min(1, remaining / duration())));

// A focus session finished: decides whether the break after it is the long one
function countRound() {
    rounds += 1;
    longBrk = rounds >= (settings.every || 4);
    if (longBrk) rounds = 0;
    store.set('rounds', rounds);
}
let remaining = duration();

// The timer everywhere (Focus, Flow, Clean mode, miniplayer, tab title, rooms): no leading zero on the first unit:
// 0:00, 5:33, 25:00, 1:05:12
function format(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor(s / 60) % 60;
    const ss = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const hhmm = (t) => {
    const d = new Date(t);
    const h = d.getHours();
    const m = String(d.getMinutes()).padStart(2, '0');
    return ui.format === '12' ? `${h % 12 || 12}:${m} ${h >= 12 ? 'PM' : 'AM'}` : `${String(h).padStart(2, '0')}:${m}`;
};

function render() {
    const time = format(remaining);
    const label = paused ? 'Paused'
        : flow ? (running ? `In flow · since ${hhmm(flowSince)}` : 'Flow')
        : mode === 'focus' ? 'Focus Time' : 'Break Time';
    setDigits(clockEl, time);   // only the changed digit moves: digit-motion.js
    clockEl.classList.toggle('clock-long', time.length > 5);   // 100 minutes or more: a smaller clock on a phone (app.css)
    // Flow: the line does not fill, it glows while flowing (app.css)
    bar.style.width = flow ? '100%' : `${Math.max(0, Math.min(100, (remaining / duration()) * 100))}%`;
    bar.classList.toggle('flowing', flow && running);
    statusEl.textContent = label;
    document.body.dataset.mode = mode;
    document.body.dataset.timer = flow ? 'flow' : 'timer';
    // One button: Start when stopped or paused, Pause while it runs. Flow: Start flow, Pause, Continue + End flow
    startBtn.textContent = running ? 'Pause' : !flow ? 'Start' : paused ? 'Continue' : 'Start flow';
    resetBtn.textContent = flow ? 'End flow' : 'Reset';
    resetBtn.hidden = flow && !paused;
    skipBtn.hidden = mode !== 'break';
    if (typeof renderFlowSwitch === 'function') renderFlowSwitch();
    if (typeof renderTabTitle === 'function') renderTabTitle();   // tab title and icon: timer-alerts.js
    if (typeof renderMini === 'function') renderMini();   // the pill and the floating window: miniplayer.js
    if (typeof tpBusy === 'function') tpBusy();   // the profiles row is dimmed while a session runs (profiles.js)
}

function startTimer() {
    if (running) return;
    // Analytics, only with consent (js/consent.js): a new session, not Continue after a pause
    if (!paused && (flow || mode === 'focus') && typeof clockusTrack === 'function') clockusTrack(flow ? 'start_flow' : 'start_focus');
    if (flow) {
        if (!paused) { remaining = 0; flowSince = Date.now(); }
        flowFrom = Date.now() - remaining;   // Continue picks up from the same time
    } else if (remaining <= 0) remaining = duration();
    endTime = flow ? Infinity : Date.now() + remaining;
    lastTickAt = Date.now();
    running = true;
    paused = false;
    tick = setInterval(update, 250);
    saveTimer();
    render();
}

// at: a flow paused after the page was away (accrueFocus): at that moment, the time away not counted
function pauseTimer(at) {
    if (!running) return;
    if (at === undefined) accrueFocus();
    if (!running) return;   // accrueFocus paused a flow that was away too long
    remaining = flow ? (at === undefined ? Date.now() : at) - flowFrom : endTime - Date.now();
    clearInterval(tick);
    running = false;
    paused = true;
    saveTimer();
    render();
    pushSettings();
}

// In Flow this is End flow: the time is already counted (accrueFocus), so the session is saved; back to 00:00
function resetTimer() {
    if (flow && (running || paused) && typeof clockusTrack === 'function') {
        clockusTrack('end_flow', { minutes: Math.round((running ? Date.now() - flowFrom : remaining) / 60000) });
    }
    accrueFocus();
    clearInterval(tick);
    running = false;
    paused = false;
    remaining = duration();
    saveTimer();
    render();
    pushSettings();
}

function update() {
    accrueFocus();
    if (!running) return;   // a flow away too long was paused (focus-log.js)
    if (flow) { remaining = Date.now() - flowFrom; return render(); }   // no end, no break, no alerts
    remaining = endTime - Date.now();
    if (remaining > 0) return render();

    if (mode === 'focus') countRound();   // before the alerts, so they name the right break
    if (mode === 'focus' && typeof liteSessionDone === 'function') liteSessionDone();   // phones: the nudge (lite.js)
    if (typeof onSessionEnd === 'function') onSessionEnd(mode);   // chime, flashing title, notification: timer-alerts.js
    if (mode === 'focus') {
        // Focus done: break starts automatically
        mode = 'break';
        pushSettings();
        remaining = duration();
        endTime = Date.now() + remaining;
        saveTimer();
        render();
    } else {
        // Break done: back to focus, waiting for Start
        mode = 'focus';
        longBrk = false;
        clearInterval(tick);
        running = false;
        paused = false;
        remaining = duration();
        saveTimer();
        render();
    }
}

startBtn.addEventListener('click', () => (running ? pauseTimer() : startTimer()));
resetBtn.addEventListener('click', resetTimer);

// Ends the break right away; focus is ready and waits for Start (like a break that ends on its own)
function skipBreak() {
    if (mode !== 'break') return;
    clearInterval(tick);
    running = false;
    paused = false;
    mode = 'focus';
    longBrk = false;
    remaining = duration();
    saveTimer();
    render();
}
skipBtn.addEventListener('click', skipBreak);

// ---------- The Timer | Flow switch (Focus, key W; also in Settings › Focus); it waits while a session or a break is on ----------
const flowBtns = document.querySelectorAll('[data-timer-choice]');
const flowBusy = () => running || paused || mode === 'break';
function renderFlowSwitch() {
    flowBtns.forEach((b) => {
        const on = (b.dataset.timerChoice === 'flow') === flow;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
        b.disabled = flowBusy();
    });
}
function setFlow(on) {
    if (on === flow || flowBusy()) return;
    flow = on;
    store.set('flow', on);
    remaining = duration();
    render();
    updateCurrentLine();   // the hint under the timer (tasks.js)
}
flowBtns.forEach((b) => b.addEventListener('click', () => setFlow(b.dataset.timerChoice === 'flow')));

