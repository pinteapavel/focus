// Clockus — Pomodoro timer and custom focus/break durations
// Loaded as a classic script (shared global scope). Load order is set in app.html.

// ---------- Timer ----------
let settings = store.get('settings', { focus: 25, brk: 5 });
let mode = 'focus';            // 'focus' | 'break'
let running = false;
let paused = false;
let endTime = null;
let tick = null;

const duration = () => (mode === 'focus' ? settings.focus : settings.brk) * 60000;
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
    remaining = duration();
    saveTimer();
    render();
}
skipBtn.addEventListener('click', skipBreak);

// ---------- Custom duration ----------
function applySettings() {
    settings.focus = clamp(focusInput.value, 1, 180);
    settings.brk = clamp(breakInput.value, 1, 60);
    focusInput.value = settings.focus;
    breakInput.value = settings.brk;
    settings.at = Date.now();   // when it changed: the newest durations win between devices
    store.set('settings', settings);
    pushSettings();
    // If the timer is running, new values apply after the next Reset
    if (!running) {
        paused = false;
        remaining = duration();
    }
    render();
}

focusInput.addEventListener('change', applySettings);
breakInput.addEventListener('change', applySettings);

// Phone: the − and + next to Focus and Break (hidden on a computer). One minute a press, within the field's limits;
// saved the same way as typing a number.
document.querySelectorAll('.step-btn').forEach((b) => b.addEventListener('click', () => {
    const input = $(b.dataset.stepInput);
    const next = clamp(Number(input.value) + Number(b.dataset.step), Number(input.min), Number(input.max));
    if (String(next) === input.value) return;
    input.value = next;
    input.dispatchEvent(new Event('change'));
}));
