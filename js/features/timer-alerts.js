// Clockus — timer alerts: the tab title and icon for each timer state, and what happens when a session ends
// (the chime, the flashing title, the end card on the widget, the optional browser notification),
// plus Settings › Timer alerts.
// Loaded as a classic script (shared global scope). Load order is set in app.html.
// Uses playChime() from reminders.js, so it loads after it. The widget (aesthetic-mode.js) reads `timerEnd`.

// ---------- Settings (this device only) ----------
const TA_DEFAULTS = { title: true, sound: true, volume: 60, flash: true, notify: false };

function cleanTimerAlerts(a) {
    const x = Object.assign({}, TA_DEFAULTS, a && typeof a === 'object' ? a : {});
    x.title = x.title !== false;
    x.sound = x.sound !== false;
    x.flash = x.flash !== false;
    x.notify = x.notify === true;
    x.volume = clamp(x.volume, 0, 100);
    return x;
}

let timerAlerts = cleanTimerAlerts(store.get('timerAlerts', null));

const taTitle = $('ta-title');
const taSound = $('ta-sound');
const taVolume = $('ta-volume');
const taFlash = $('ta-flash');
const taNotify = $('ta-notify');
const taNotifyNote = $('ta-notify-note');
const TA_NOTIFY_NOTE = taNotifyNote.textContent;

const canNotify = () => 'Notification' in window;
const notifyOn = () => timerAlerts.notify && canNotify() && Notification.permission === 'granted';

function renderTimerAlertSettings() {
    taTitle.checked = timerAlerts.title;
    taSound.checked = timerAlerts.sound;
    taFlash.checked = timerAlerts.flash;
    taNotify.checked = notifyOn();
    setRange(taVolume, timerAlerts.volume, 100);
    taVolume.setAttribute('aria-valuetext', `${timerAlerts.volume}%`);
    $('ta-volume-row').classList.toggle('off', !timerAlerts.sound);
    if (!canNotify()) {
        taNotify.disabled = true;
        taNotifyNote.textContent = 'Not available in this browser.';
    } else if (Notification.permission === 'denied') {
        taNotifyNote.textContent = 'Blocked in your browser settings.';
    } else {
        taNotifyNote.textContent = TA_NOTIFY_NOTE;
    }
    const on = [timerAlerts.title && 'Title', timerAlerts.sound && 'Sound', notifyOn() && 'Notification'].filter(Boolean);
    $('sum-timer-alerts').textContent = on.length ? on.join(' · ') : 'Off';
}

function changeTimerAlerts(key, value) {
    timerAlerts[key] = value;
    timerAlerts = cleanTimerAlerts(timerAlerts);
    store.set('timerAlerts', timerAlerts);
    renderTimerAlertSettings();
    renderTabTitle();
}

taTitle.addEventListener('change', () => changeTimerAlerts('title', taTitle.checked));
taFlash.addEventListener('change', () => changeTimerAlerts('flash', taFlash.checked));
taSound.addEventListener('change', () => {
    changeTimerAlerts('sound', taSound.checked);
    if (timerAlerts.sound) playChime(timerAlerts.volume);   // a preview
});
taVolume.addEventListener('input', () => {
    taVolume.style.setProperty('--pct', `${taVolume.value}%`);
    taVolume.setAttribute('aria-valuetext', `${taVolume.value}%`);
});
taVolume.addEventListener('change', () => {
    changeTimerAlerts('volume', Number(taVolume.value));
    playChime(timerAlerts.volume);   // a preview at the new volume
});
// The browser asks for permission the first time; if you decline, the switch stays off and the rest still works
taNotify.addEventListener('change', () => {
    if (!taNotify.checked || !canNotify()) { changeTimerAlerts('notify', false); return; }
    if (Notification.permission === 'granted') { changeTimerAlerts('notify', true); return; }
    if (Notification.permission === 'denied') { changeTimerAlerts('notify', false); return; }
    taNotify.checked = false;   // until the browser answers
    const ask = Notification.requestPermission((p) => changeTimerAlerts('notify', p === 'granted'));
    if (ask && ask.then) ask.then((p) => changeTimerAlerts('notify', p === 'granted')).catch(() => changeTimerAlerts('notify', false));
});

// ---------- Tab icon ----------
// While a timer runs the tab icon is a progress ring, drawn on a canvas: it fills as the session goes on.
// Focus in the accent colour, a break in a calm green, a pause in grey; a full ring with a check when time is up.
// With no timer the site's own icons come back.
const iconLinks = [...document.querySelectorAll('link[rel="icon"]')];
const iconDefaults = iconLinks.map((l) => [l.getAttribute('href'), l.getAttribute('type')]);
const iconCanvas = document.createElement('canvas');
iconCanvas.width = iconCanvas.height = 64;
const TAB_GREEN = '#3fbf7f';
const TAB_GREY = '#8a8a8a';
let iconNow = '';

// The browser's tab strip is light or dark (it follows the system). A very light or very dark colour, like the
// text colour of the colour themes (Forest's cream, Vanilla's navy), would vanish on it: keep the colour's hue
// but lighten or darken it step by step until it stands out (contrast 3:1).
const tabStripDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
const mixHex = (a, b, k) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k)
    .toString(16).padStart(2, '0')).join('');
function tabIconColor(base = accentNow()) {
    const dark = !!(tabStripDark && tabStripDark.matches);
    const strip = dark ? '#202124' : '#dee1e6';
    const toward = dark ? '#ffffff' : '#000000';
    let c = base;
    for (let k = 0.1; contrast(c, strip) < 3 && k < 1; k += 0.1) c = mixHex(base, toward, k);
    return c;
}

// kind: 'focus' | 'break' | 'paused' | 'done' | 'flag'; frac: how much of the session has passed, 0 to 1
function drawTabIcon(kind, frac) {
    const g = iconCanvas.getContext('2d');
    const acc = tabIconColor();
    const W = 8;   // the ring's width (of 64)
    const R = 32 - W / 2 - 2;
    g.clearRect(0, 0, 64, 64);
    g.lineCap = 'round';
    const ring = (color, alpha, part) => {
        if (part <= 0) return;
        g.beginPath();
        g.globalAlpha = alpha;
        g.strokeStyle = color;
        g.lineWidth = W;
        if (part >= 1) g.arc(32, 32, R, 0, Math.PI * 2);
        else g.arc(32, 32, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * part);
        g.stroke();
        g.globalAlpha = 1;
    };
    if (kind === 'focus' || kind === 'break' || kind === 'paused') {
        const color = kind === 'focus' ? acc : kind === 'break' ? tabIconColor(TAB_GREEN) : TAB_GREY;
        ring(TAB_GREY, 0.35, 1);       // the track
        ring(color, 1, frac);          // the part that has passed
    } else if (kind === 'done') {
        ring(acc, 1, 1);
        g.beginPath();
        g.strokeStyle = acc;
        g.lineWidth = 7;
        g.lineJoin = 'round';
        g.moveTo(21, 33); g.lineTo(29, 41); g.lineTo(44, 25);
        g.stroke();
    } else if (kind === 'flag') {
        g.fillStyle = acc;
        g.strokeStyle = acc;
        g.lineWidth = 6;
        g.beginPath(); g.moveTo(18, 56); g.lineTo(18, 10); g.stroke();
        g.beginPath(); g.moveTo(20, 10); g.lineTo(48, 10); g.lineTo(41, 21); g.lineTo(48, 32); g.lineTo(20, 32); g.closePath(); g.fill();
    }
    return iconCanvas.toDataURL('image/png');
}

function setTabIcon(kind, frac) {
    const f = Math.round(Math.max(0, Math.min(1, frac)) * 100) / 100;   // redrawn at most once per 1%
    const key = kind ? `${kind}|${f}|${accentNow()}|${tabStripDark && tabStripDark.matches}` : '';
    if (key === iconNow) return;
    iconNow = key;
    const href = kind ? drawTabIcon(kind, f) : null;
    iconLinks.forEach((l, i) => {
        l.setAttribute('href', href || iconDefaults[i][0]);
        if (href) l.setAttribute('type', 'image/png');
        else if (iconDefaults[i][1]) l.setAttribute('type', iconDefaults[i][1]);
        else l.removeAttribute('type');
    });
}

// ---------- When a session ends ----------
// The end card on the widget: { kind: 'focus' | 'break', label, text, sig, seenAt }
let timerEnd = null;
let flashing = null;          // 'focus' | 'break' while the title flashes
let goalPending = false;      // the daily goal was reached during the running focus session
let goalShowUntil = 0;
let goalSeen = goalWasReached;
let lastFocusAt = 0;          // the goal line catches up about a second after the session, so allow a few seconds

// Looking at the page: the tab is shown and its window is the active one
const lookingAtPage = () => document.visibilityState === 'visible' && document.hasFocus();
const timerSig = () => `${mode}|${running}|${paused}`;

// Called by timer.js when time is up, before it moves on to the next part ('focus' = focus finished)
// The break screen: one tip, a different one each break, and today against the goal
const BREAK_TIPS = ['Look at something far away for 20 seconds.', 'Drink some water.', 'Stand up and stretch.', 'Take a few deep breaths.'];
let breakTip = Math.floor(Math.random() * BREAK_TIPS.length), wasBreak = false;
function renderBreak() {
    const tip = $('break-tip'), today = $('break-today'), label = $('break-label');
    tip.hidden = today.hidden = label.hidden = mode !== 'break';
    label.textContent = running ? 'Break' : 'Break · paused';
    if (mode === 'break' && !wasBreak) breakTip = (breakTip + 1) % BREAK_TIPS.length;
    wasBreak = mode === 'break';
    if (!wasBreak) return;
    tip.textContent = BREAK_TIPS[breakTip];
    const ms = totalsByDay()[dayKey()] || 0, left = goals && isActiveDay(dayKey()) ? goals.focus * 60000 - ms : 0;
    today.textContent = `${fmtDuration(ms)} today` + (left > 0 ? ` · ${fmtDuration(left)} left to your goal` : '');
}

// The end screen: ring (today against the goal), the minutes just done, today, streak, sessions. The break has
// already started (timer.js): "Start break" restarts it from its full length, "Next session" skips it.
const seModal = $('se-modal');
function seClose() { if (!seModal.hidden) { seModal.hidden = true; startBtn.focus({ preventScroll: true }); } }
function showSessionEnd(brk) {
    const today = totalsByDay()[dayKey()] || 0;
    const goalMs = goals ? goals.focus * 60000 : 0;
    const pct = goalMs ? Math.min(100, Math.round(today / goalMs * 100)) : 100;
    const streak = homeStreak(totalsByDay());
    $('se-added').textContent = `+${settings.focus}m`;
    $('se-pct').textContent = goalMs ? `${Math.round(today / goalMs * 100)}% of ${fmtGoal(goals.focus)}` : '';
    $('se-fill').style.strokeDasharray = `${pct} 100`;
    $('se-today').textContent = fmtDuration(today);
    $('se-streak').textContent = `${streak} day${streak === 1 ? '' : 's'}`;
    $('se-count').textContent = Math.max(1, pomodorosOn(dayKey()));
    $('se-break').textContent = `Start break · ${brk} min`;
    seModal.hidden = false;
    $('se-break').focus({ preventScroll: true });
}
$('se-break').addEventListener('click', () => {
    if (mode === 'break') { remaining = duration(); endTime = Date.now() + remaining; saveTimer(); render(); }
    seClose();
});
$('se-next').addEventListener('click', () => { seClose(); skipBreak(); startTimer(); });
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !seModal.hidden) { e.stopPropagation(); e.preventDefault(); seClose(); }
}, true);

function onSessionEnd(finished) {
    if (timerAlerts.sound) playChime(timerAlerts.volume);
    const looking = lookingAtPage();
    flashing = timerAlerts.flash && !looking ? finished : null;

    const brk = breakMin();   // the long break after every N sessions (timer.js)
    if (finished === 'focus') {
        const n = Math.max(1, pomodorosOn(dayKey()));
        timerEnd = { kind: 'focus', label: `Session ${n} complete`, text: `Take ${brk} minute${brk === 1 ? '' : 's'}` };
    } else {
        timerEnd = { kind: 'break', label: 'Break over', text: 'Ready to focus' };
    }
    if (finished === 'focus') showSessionEnd(brk); else seClose();
    timerEnd.sig = null;      // set right after the timer has moved on
    timerEnd.seenAt = null;
    if (typeof wakeAesthetic === 'function') wakeAesthetic();

    // Skipped on purpose when you are already looking at the page: the ring and the chime are enough
    if (!looking && notifyOn()) {
        try {
            const n = new Notification(finished === 'focus' ? 'Focus session finished' : 'Break finished', {
                body: finished === 'focus' ? `Time for a ${brk} minute break.` : 'Ready for the next focus session?',
                icon: 'icon-192.png',
                tag: 'clockus-timer'
            });
            n.onclick = () => { window.focus(); n.close(); };
        } catch {}
    }
}

// The end card stays until you have looked at it for 10 s, or until the timer is started, paused or skipped
function checkTimerEnd() {
    if (!timerEnd) return;
    if (timerEnd.sig === null) timerEnd.sig = timerSig();
    else if (timerEnd.sig !== timerSig()) timerEnd = null;
    if (!timerEnd) return;
    if (lookingAtPage() && timerEnd.seenAt === null) timerEnd.seenAt = Date.now();
    if (timerEnd.seenAt !== null && Date.now() - timerEnd.seenAt > 10000) timerEnd = null;
}

function stopFlashing() {
    if (!flashing || !lookingAtPage()) return;
    flashing = null;
    renderTabTitle();
}
window.addEventListener('focus', stopFlashing);
document.addEventListener('visibilitychange', stopFlashing);

// "Daily goal reached" for a minute after the session that reaches the goal
function checkGoal() {
    const focusing = running && mode === 'focus';
    if (focusing) lastFocusAt = Date.now();
    if (goalSeen === false && goalWasReached === true && Date.now() - lastFocusAt < 5000) goalPending = true;
    goalSeen = goalWasReached;
    if (goalPending && !focusing) {
        goalPending = false;
        goalShowUntil = Date.now() + 60000;
    }
}

// ---------- Tab title ----------
// Exactly on time: besides the timer's own tick, a single wake-up at the end of the session,
// so a throttled background tab does not end the session late
let endWake = null;
let endWakeFor = null;
function scheduleEndWake() {
    const at = running ? endTime : null;
    if (at === endWakeFor) return;
    endWakeFor = at;
    clearTimeout(endWake);
    if (at) endWake = setTimeout(() => { if (running) update(); }, Math.max(0, at - Date.now()) + 30);
}

const shorten = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function renderTabTitle() {
    scheduleEndWake();
    checkTimerEnd();
    checkGoal();
    const time = format(remaining);
    let title = 'Clockus';
    let icon = null;
    const frac = timerFrac();   // the ring fills as the session goes on (full in Flow: timer.js)

    if (flashing) {
        const tick = Math.floor(Date.now() / 1000) % 2;
        title = tick ? 'Back to Clockus' : flashing === 'focus' ? "✓ Time's up · Clockus" : 'Break over · Focus?';
        icon = 'done';
    } else if (timerAlerts.title) {
        const reminderTask = reminderVisible() && topTask();
        if (reminderTask) {
            title = `Reminder · ${shorten(reminderTask.text, 18)}`;
            icon = 'flag';
        } else if (goals && Date.now() < goalShowUntil) {
            title = `Daily goal reached · ${fmtGoal(goals.focus)}`;
            icon = 'done';
        } else if (running) {
            title = mode === 'focus' ? `${time} · ${flow ? 'Flow' : 'Focus'}` : `Break ${time}`;   // Flow counts up
            icon = mode === 'focus' ? 'focus' : 'break';
        } else if (paused) {
            title = mode === 'focus' ? `⏸ ${time} · Paused` : `⏸ ${time} · Break paused`;
            icon = 'paused';
        } else if (document.body.dataset.tab === 'clock') {
            title = `${rtMain.textContent}${rtAmpm.textContent ? ' ' + rtAmpm.textContent : ''} · Clockus`;
        }
    }
    if (document.title !== title) document.title = title;
    setTabIcon(icon, frac);
}

setInterval(renderTabTitle, 1000);

// Other tabs of this browser: same settings
window.addEventListener('storage', (e) => {
    if (e.storageArea !== localStorage || e.key !== 'timerAlerts') return;
    timerAlerts = cleanTimerAlerts(store.get('timerAlerts', null));
    renderTimerAlertSettings();
    renderTabTitle();
});

renderTimerAlertSettings();
