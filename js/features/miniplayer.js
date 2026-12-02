// Clockus — the Focus timer outside the Focus tab: the pill inside the site and the floating window (miniplayer).
// Both only show and control the timer of this tab (timer.js); they never run a timer of their own.
// - The pill: on every tab except Focus and Home, while a timer runs or is paused. A tap goes to Focus. Glass look (glass.css).
// - The floating window: Document Picture-in-Picture, opened from the round button in Focus or from the pill.
//   Only where the browser has it (Chrome, Edge, Opera on a computer); hidden elsewhere (Safari, phones).
//   It uses the theme, accent colour and fonts of the page, without the animated background and without glass.
//   Only its size is kept, on this device (localStorage 'miniplayer').
// The Start/Pause button is one button everywhere: Start when stopped or paused, Pause while it runs.
// Loaded as a classic script (shared global scope), after timer.js, tasks.js and timer-alerts.js.

const PIP_OK = 'documentPictureInPicture' in window;
const MP_GREEN = '#3fbf7f';   // a break: calm green, as in the tab icon (timer-alerts.js)
const MP_DONE_MS = 15000;     // "Done" stays in the window this long after a focus session, unless you start the break
const MP_ICONS = {
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.5 5.8v12.4a.8.8 0 0 0 1.2.7l9.6-6.2a.8.8 0 0 0 0-1.4L9.7 5.1a.8.8 0 0 0-1.2.7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/></svg>',
    skip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6.5v11l8-5.5z" fill="currentColor"/><path d="M18 6v12"/></svg>',
    open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5"/><rect x="11.5" y="11.5" width="7" height="5.5" rx="1.2" fill="currentColor" stroke="none"/></svg>'
};

// What the pill and the window show, from the timer's state
const mpTask = () => tasks.find((x) => x.id === currentTaskId && !x.done) || null;
let mpDone = null;            // { at, end }: the focus session that just ended (the window shows "Done")
let mpLastEnd = null;

function mpState() {
    // A focus session just ended: timer-alerts.js keeps it in timerEnd; the break has already started (timer.js)
    if (typeof timerEnd !== 'undefined' && timerEnd && timerEnd !== mpLastEnd) {
        mpLastEnd = timerEnd;
        mpDone = timerEnd.kind === 'focus' ? { at: Date.now(), end: timerEnd } : null;
    }
    if (mpDone && (mode !== 'break' || Date.now() - mpDone.at > MP_DONE_MS)) mpDone = null;
    const task = mpTask();
    const frac = 1 - Math.max(0, Math.min(1, remaining / duration()));
    const kind = mpDone ? 'done' : paused ? 'paused' : mode === 'break' ? 'break' : 'running';
    let label;
    if (kind === 'done') label = task ? task.text : 'Focus session';
    else if (kind === 'paused') label = 'Paused';
    else if (kind === 'break') label = 'Break · stretch your legs';
    else label = task ? task.text : 'Focus';
    return { kind, time: format(remaining), frac, label, task, active: running || paused };
}

// The one Start/Pause button
const mpToggle = () => (running ? pauseTimer() : startTimer());

// "Start break" in the window: the break starts now, from its full length
function mpStartBreak() {
    mpDone = null;
    if (mode !== 'break') return;
    remaining = duration();
    if (running) {
        endTime = Date.now() + remaining;
        saveTimer();
        render();
    } else {
        startTimer();
    }
}

// ---------- The pill ----------
const tpill = $('tpill');
const tpRing = $('tp-ring');
const tpTime = $('tp-time');
const tpTask = $('tp-task');
const tpToggle = $('tp-toggle');
const tpOpen = $('tp-open');
tpOpen.hidden = !PIP_OK;

function renderPill(s) {
    tpill.hidden = !s.active;
    document.body.classList.toggle('tp-on', s.active);
    if (!s.active) return;
    tpill.dataset.kind = s.kind === 'done' ? 'break' : s.kind;
    tpRing.style.strokeDasharray = `${Math.round(s.frac * 1000) / 10} 100`;
    if (tpTime.textContent !== s.time) tpTime.textContent = s.time;
    const text = s.kind === 'break' || s.kind === 'done' ? 'Break' : s.task ? s.task.text : 'Focus';
    if (tpTask.textContent !== text) tpTask.textContent = text;
    const icon = running ? 'pause' : 'play';
    if (tpToggle.dataset.icon !== icon) {
        tpToggle.dataset.icon = icon;
        tpToggle.innerHTML = MP_ICONS[icon];   // fixed markup
        tpToggle.setAttribute('aria-label', running ? 'Pause' : 'Start');
        tpToggle.title = running ? 'Pause' : 'Start';
    }
}

$('tp-main').addEventListener('click', () => showTab('focus'));
tpToggle.addEventListener('click', mpToggle);
tpOpen.addEventListener('click', openMiniplayer);

// ---------- The floating window ----------
const mpOpenBtn = $('mp-open');
mpOpenBtn.hidden = !PIP_OK;
mpOpenBtn.addEventListener('click', openMiniplayer);

let pipWin = null;
let pip = null;               // the elements inside the window
let pipVars = '';

const MP_CSS = `
*{box-sizing:border-box}
html,body{margin:0;height:100%}
body{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:14px 18px;overflow:hidden;
  background:var(--bg);color:var(--text);font-family:var(--font);font-weight:var(--w);-webkit-user-select:none;user-select:none}
.mp-label{max-width:100%;overflow:hidden;font-size:12px;color:var(--muted);white-space:nowrap;text-overflow:ellipsis;text-align:center}
.mp-time{font-family:var(--clock-font);font-weight:var(--clock-w);font-size:min(25vw,40vh);line-height:1;letter-spacing:-0.045em;
  font-variant-numeric:tabular-nums;white-space:nowrap}
.mp-line{width:min(100%,320px);height:3px;border-radius:3px;background:var(--line);overflow:hidden}
.mp-fill{height:100%;width:0;border-radius:3px;background:var(--acc)}
.mp-btns{display:flex;align-items:center;gap:8px}
button{height:32px;padding:0 16px;border:1px solid var(--line-strong);border-radius:999px;background:transparent;color:var(--text);
  font:inherit;font-size:13px;cursor:pointer}
button:hover{background:var(--hover)}
button:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
.mp-primary{min-width:76px;background:var(--text);color:var(--on-text);border-color:var(--text)}
.mp-primary:hover{background:var(--text);opacity:.85}
.mp-round{display:grid;place-items:center;width:32px;padding:0}
.mp-round svg{width:16px;height:16px}
.mp-only-compact{display:none}
[hidden]{display:none!important}
body.paused .mp-time{color:var(--muted)}
body.break .mp-time{color:var(--green)}
body.break .mp-fill{background:var(--green)}
body.paused .mp-fill{background:var(--muted)}
body.done .mp-fill{width:100%!important}
/* Small window: time and task on the left, one button on the right, the line at the bottom */
body.compact{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto auto auto;align-content:center;
  justify-items:start;gap:2px 12px;padding:10px 14px}
body.compact .mp-time{grid-column:1;grid-row:1;font-size:min(17vw,46vh)}
body.compact .mp-label{grid-column:1;grid-row:2;text-align:left}
body.compact .mp-btns{grid-column:2;grid-row:1/3;align-self:center}
body.compact .mp-line{grid-column:1/-1;grid-row:3;width:100%;margin-top:6px}
body.compact .mp-full{display:none}
body.compact .mp-only-compact{display:grid}
`;

// The page's look, read from the page itself: theme colours, accent, fonts
function pipStyleVars() {
    const root = getComputedStyle(document.documentElement);
    const clock = getComputedStyle(clockEl);
    const v = (n) => root.getPropertyValue(n).trim();
    return [
        ['--bg', v('--bg')], ['--text', v('--text')], ['--muted', v('--muted')], ['--on-text', v('--on-text')],
        ['--line', v('--line')], ['--line-strong', v('--line-strong')], ['--hover', v('--hover')],
        ['--acc', v('--cal-acc') || ui.accent], ['--green', MP_GREEN], ['--font', v('--font')], ['--w', v('--w')],
        ['--clock-font', clock.fontFamily], ['--clock-w', clock.fontWeight]
    ].map(([k, val]) => `${k}:${val}`).join(';');
}

function buildPip(win) {
    const d = win.document;
    // The fonts the page uses (Google Fonts), and the window's own small stylesheet
    document.querySelectorAll('link[rel="stylesheet"][href*="fonts.googleapis.com"]').forEach((l) => d.head.append(l.cloneNode()));
    const style = d.createElement('style');
    style.textContent = MP_CSS;
    d.head.append(style);
    d.documentElement.style.colorScheme = getComputedStyle(document.documentElement).colorScheme || 'dark';
    const el = (tag, cls, html) => { const x = d.createElement(tag); if (cls) x.className = cls; if (html) x.innerHTML = html; return x; };
    const p = {
        label: el('div', 'mp-label'),
        time: el('div', 'mp-time'),
        line: el('div', 'mp-line'),
        fill: el('div', 'mp-fill'),
        btns: el('div', 'mp-btns'),
        toggle: el('button', 'mp-primary mp-full'),
        reset: el('button', 'mp-full'),
        skip: el('button', 'mp-round mp-full', MP_ICONS.skip),
        mini: el('button', 'mp-round mp-only-compact')
    };
    p.reset.textContent = 'Reset';
    p.skip.setAttribute('aria-label', 'Skip break');
    p.skip.title = 'Skip break';
    p.line.append(p.fill);
    p.btns.append(p.toggle, p.reset, p.skip, p.mini);
    d.body.append(p.label, p.time, p.line, p.btns);
    // In the "Done" state the main button starts the break; otherwise it is Start or Pause
    const main = () => (mpDone ? mpStartBreak() : mpToggle());
    p.toggle.addEventListener('click', main);
    p.mini.addEventListener('click', main);
    p.reset.addEventListener('click', () => { mpDone = null; resetTimer(); });
    p.skip.addEventListener('click', () => { mpDone = null; skipBreak(); });
    d.addEventListener('keydown', (e) => {   // Space in the window does what it does in Focus: Start or Pause
        if (e.key !== ' ' || e.target.tagName === 'BUTTON') return;
        e.preventDefault();
        main();
    });
    return p;
}

function renderPip(s) {
    if (!pipWin || !pip) return;
    const d = pipWin.document;
    const vars = pipStyleVars();
    if (vars !== pipVars) { pipVars = vars; d.documentElement.style.cssText = vars + `;color-scheme:${getComputedStyle(document.documentElement).colorScheme || 'dark'}`; }
    d.body.className = s.kind + (pipWin.innerWidth < 300 || pipWin.innerHeight < 170 ? ' compact' : '');
    const time = s.kind === 'done' ? 'Done' : s.time;
    if (pip.time.textContent !== time) pip.time.textContent = time;
    if (pip.label.textContent !== s.label) pip.label.textContent = s.label;
    pip.fill.style.width = `${Math.round(s.frac * 1000) / 10}%`;
    const text = s.kind === 'done' ? 'Start break' : running ? 'Pause' : 'Start';
    if (pip.toggle.textContent !== text) pip.toggle.textContent = text;
    pip.skip.hidden = mode !== 'break' || s.kind === 'done';
    const icon = s.kind === 'done' || !running ? 'play' : 'pause';
    if (pip.mini.dataset.icon !== icon) {
        pip.mini.dataset.icon = icon;
        pip.mini.innerHTML = MP_ICONS[icon];   // fixed markup
    }
    pip.mini.setAttribute('aria-label', text);
    pip.mini.title = text;
    d.title = `${s.kind === 'done' ? 'Done' : s.time} · Clockus`;
}

// Browsers open the window only after a click, so this is only called from a button
async function openMiniplayer() {
    if (!PIP_OK) return;
    if (pipWin) { try { pipWin.focus(); } catch {} return; }
    const size = store.get('miniplayer', null);
    const w = size && size.w >= 200 && size.w <= 1200 ? Math.round(size.w) : 360;
    const h = size && size.h >= 90 && size.h <= 900 ? Math.round(size.h) : 220;
    let win;
    try {
        win = await documentPictureInPicture.requestWindow({ width: w, height: h });
    } catch {
        return;   // refused (no click, or already open in another tab): nothing changes
    }
    pipWin = win;
    pipVars = '';
    pip = buildPip(win);
    let sizeTimer = null;
    const saveSize = () => store.set('miniplayer', { w: win.innerWidth, h: win.innerHeight });
    win.addEventListener('resize', () => {
        clearTimeout(sizeTimer);
        sizeTimer = setTimeout(saveSize, 300);
        renderMini();
    });
    win.addEventListener('pagehide', () => {
        clearTimeout(sizeTimer);
        saveSize();
        pipWin = null;
        pip = null;
    });
    renderMini();
}

// ---------- Both, every time the timer draws (timer.js) and once a second ----------
function renderMini() {
    const s = mpState();
    renderPill(s);
    renderPip(s);
}

setInterval(renderMini, 1000);
renderMini();
