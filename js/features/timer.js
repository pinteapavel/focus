// Clockus — Pomodoro timer (its lengths come from the active timer profile: profiles.js)
// Loaded as a classic script (shared global scope). Load order is set in app.html.

// ---------- Timer ----------
let settings = store.get('settings', { focus: 25, brk: 5 });
let mode = 'focus';            // 'focus' | 'break'
let running = false;
let paused = false;
let endTime = null;
let tick = null;

// Long break: after every N focus sessions (the profile's "after N sessions"), counted on this device
let rounds = Number(store.get('rounds', 0)) || 0;
let longBrk = false;           // the break now running (or next) is the long one
const breakMin = () => (longBrk ? settings.long || settings.brk : settings.brk);
const duration = () => (mode === 'focus' ? settings.focus : breakMin()) * 60000;

// A focus session finished: decides whether the break after it is the long one
function countRound() {
    rounds += 1;
    longBrk = rounds >= (settings.every || 4);
    if (longBrk) rounds = 0;
    store.set('rounds', rounds);
}
let remaining = duration();

function format(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const m = Math.floor(s / 60);
    return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function render() {
    const time = format(remaining);
    const label = paused ? 'Paused' : mode === 'focus' ? 'Focus Time' : 'Break Time';
    setDigits(clockEl, time);   // only the changed digit moves: digit-motion.js
    clockEl.classList.toggle('clock-long', time.length > 5);   // 100 minutes or more: a smaller clock on a phone (app.css)
    bar.style.width = `${Math.max(0, Math.min(100, (remaining / duration()) * 100))}%`;
    statusEl.textContent = label;
    document.body.dataset.mode = mode;
    startBtn.textContent = running ? 'Pause' : 'Start';   // one button: Start when stopped or paused, Pause while it runs
    skipBtn.hidden = mode !== 'break';
    if (typeof renderTabTitle === 'function') renderTabTitle();   // tab title and icon: timer-alerts.js
    if (typeof renderMini === 'function') renderMini();   // the pill and the floating window: miniplayer.js
    if (typeof tpBusy === 'function') tpBusy();   // the profiles row is dimmed while a session runs (profiles.js)
}

function startTimer() {
    if (running) return;
    if (remaining <= 0) remaining = duration();
    endTime = Date.now() + remaining;
    lastTickAt = Date.now();
    running = true;
    paused = false;
    tick = setInterval(update, 250);
    saveTimer();
    render();
}

function pauseTimer() {
    if (!running) return;
    accrueFocus();
    remaining = endTime - Date.now();
    clearInterval(tick);
    running = false;
    paused = true;
    saveTimer();
    render();
    pushSettings();
}

function resetTimer() {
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
    remaining = endTime - Date.now();
    if (remaining > 0) return render();

    if (mode === 'focus') countRound();   // before the alerts, so they name the right break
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

