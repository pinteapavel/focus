// Clockus — onboarding for new people: the first-visit tour, and the first session on Home
// Loaded as a classic script (shared global scope). Load order is set in app.html (after share-week.js).
//
// The tour: three steps. Each opens its tab, rings the real element in the accent colour and dims the rest of
// the page (not clickable); a small frosted card points at the element. Next (Enter), Skip tour (Esc), Done.
// Focus stays in the card. On a phone the card sits full width above the bottom bar.
// Shown once, only to someone new: nothing of Clockus saved before this visit, no tasks, no sessions.
// Done or Skip end it for good: ui.onboarded, saved with the other settings and synced (sync.js keeps it once
// any device has it).
// The empty screens live with what they describe: Home (home.js), To do (tasks.js), Stats (stats.js).

const obTour = $('ob-tour');
const obBlock = $('ob-block');
const obHole = $('ob-hole');
const obArrow = $('ob-arrow');
const obStepEl = $('ob-step');
const obDots = $('ob-dots');
const obTitle = $('ob-title');
const obText = $('ob-text');
const obSkip = $('ob-skip');
const obNext = $('ob-next');

const OB_STEPS = [
    {
        tab: 'focus',
        title: 'Pick a task, press Start',
        text: 'The timer counts down your focus time. Choose what you are working on and Clockus keeps track of it.',
        ring: () => [startBtn]
    },
    {
        tab: 'focus',
        title: 'Plan your day',
        text: 'Open Tasks to add what you want to do and drag tasks onto days in the week at the top. Today’s tasks show up on Home.',
        ring: () => [tasksBtn]
    },
    {
        tab: 'stats',
        title: 'Watch your streak grow',
        text: 'An hour of focus in a day keeps your streak alive. Every session fills a square on your map.',
        ring: () => [$('streak-card')]
    }
];

// Someone who already has tasks or sessions is not new
const obHasData = () => tasks.length > 0 || sessions.length > 0 || Object.values(totalsByDay()).some((v) => v > 0);

// The first visit: nothing of Clockus saved before it (decided in app.html's head), no tasks, no sessions
const obFirst = !!window.clockusFirstVisit && !ui.onboarded && !obHasData();

// Home (home.js): the Up next capsule is "Your first session" until the first session starts
function obFirstSession() {
    return obFirst && !obHasData();
}

// Saved without a new time (ui.at), so the look saved on the account still wins between devices
function obMarkSeen() {
    if (ui.onboarded) return;
    ui.onboarded = true;
    store.set('ui', ui);
    pushSettings();
}

// ---------- The tour ----------
let obIndex = -1;          // the open step, -1 when closed
let obInert = [];          // what the tour made inert, to give back
const obPhone = () => window.matchMedia('(max-width: 600px)').matches;
const obVisible = (el) => !!el && el.getClientRects().length > 0;

// The ring round the element(s); its shadow dims everything else
function obPlace() {
    if (obIndex < 0) return;
    const els = OB_STEPS[obIndex].ring().filter(obVisible);
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const m = 12;
    let r = null;
    if (els.length) {
        const rs = els.map((el) => el.getBoundingClientRect());
        r = {
            left: Math.min(...rs.map((x) => x.left)),
            right: Math.max(...rs.map((x) => x.right)),
            top: Math.min(...rs.map((x) => x.top)),
            bottom: Math.max(...rs.map((x) => x.bottom))
        };
        // Off screen counts as missing
        if (r.bottom < 0 || r.top > vh) r = null;
    }

    if (r) {
        const pad = 6;
        const br = parseFloat(getComputedStyle(els[0]).borderTopLeftRadius) || 0;
        const h = r.bottom - r.top + pad * 2;
        obHole.classList.remove('none');
        obHole.style.left = `${Math.round(r.left - pad)}px`;
        obHole.style.top = `${Math.round(r.top - pad)}px`;
        obHole.style.width = `${Math.round(r.right - r.left + pad * 2)}px`;
        obHole.style.height = `${Math.round(h)}px`;
        obHole.style.borderRadius = `${Math.round(Math.min(br + pad, h / 2))}px`;
    } else {
        obHole.classList.add('none');   // only the dim
    }

    // On a phone the card sits full width above the bottom bar (CSS), without the arrow
    if (obPhone()) {
        obTour.dataset.side = 'phone';
        obTour.style.left = '';
        obTour.style.top = '';
        return;
    }
    const cw = obTour.offsetWidth;
    const ch = obTour.offsetHeight;
    if (!r) {
        // The element is not on screen: the card in the middle, without the arrow
        obTour.dataset.side = 'none';
        obTour.style.left = `${Math.round((vw - cw) / 2)}px`;
        obTour.style.top = `${Math.round((vh - ch) / 2)}px`;
        return;
    }
    const gap = 18;
    const below = r.bottom + gap + ch + m <= vh || r.top - gap - ch < m;
    const top = below ? r.bottom + gap : r.top - gap - ch;
    const cx = (r.left + r.right) / 2;
    const left = Math.min(Math.max(cx - cw / 2, m), vw - cw - m);
    obTour.dataset.side = below ? 'below' : 'above';
    obTour.style.left = `${Math.round(left)}px`;
    obTour.style.top = `${Math.round(Math.min(Math.max(top, m), vh - ch - m))}px`;
    obArrow.style.left = `${Math.round(Math.min(Math.max(cx - left, 22), cw - 22))}px`;
}

function obShow(i) {
    obIndex = i;
    const step = OB_STEPS[i];
    const last = i === OB_STEPS.length - 1;
    if (document.body.dataset.tab !== step.tab) showTab(step.tab);
    if (typeof tasksPanelTemp === 'function') tasksPanelTemp(step.tasks ? true : null);
    obStepEl.textContent = `${i + 1} of ${OB_STEPS.length}`;
    [...obDots.children].forEach((d, k) => d.classList.toggle('on', k === i));
    obTitle.textContent = step.title;
    obText.textContent = step.text;
    obSkip.hidden = last;
    obNext.textContent = last ? 'Done' : 'Next';
    // The element in view first (on a phone, clear of the card at the bottom)
    const el = step.ring().find(obVisible);
    if (el && !el.closest('.nav')) el.scrollIntoView({ block: 'center' });
    else window.scrollTo(0, 0);
    obPlace();
    obNext.focus({ preventScroll: true });
}

function obStart() {
    // The rest of the page: not clickable (the dim) and out of reach of Tab and screen readers (inert)
    // the cookie banner (js/consent.js) stays usable: it is answered on the first visit, often during the tour
    obInert = [...document.body.children].filter((el) => ![obTour, obBlock, obHole].includes(el) && !el.inert && el.tagName !== 'SCRIPT' && !el.classList.contains('ck-consent'));
    obInert.forEach((el) => { el.inert = true; });
    obBlock.hidden = false;
    obHole.hidden = false;
    obTour.hidden = false;
    obShow(0);
    requestAnimationFrame(obFollow);
}

// quiet: closed because another device saw it; the page stays as it is
function obClose(quiet) {
    if (obIndex < 0) return;
    obIndex = -1;
    obTour.hidden = true;
    obBlock.hidden = true;
    obHole.hidden = true;
    obInert.forEach((el) => { el.inert = false; });
    obInert = [];
    if (typeof tasksPanelTemp === 'function') tasksPanelTemp(null);   // the Tasks panel back as it was
    obMarkSeen();
    if (quiet) return;
    // Done (and Skip) go back to Home
    showTab('clock');
    window.scrollTo(0, 0);
    const first = homeCap.querySelector('.hc-primary') || document.querySelector('.nav-button.active');
    if (first) first.focus({ preventScroll: true });
}

obNext.addEventListener('click', () => {
    if (obIndex >= OB_STEPS.length - 1) obClose();
    else obShow(obIndex + 1);
});
obSkip.addEventListener('click', () => obClose());

// Keys, before the app's shortcuts: Enter = Next (or Skip tour, when that has focus), Esc = Skip tour,
// Tab stays in the card; nothing else reaches the page
document.addEventListener('keydown', (e) => {
    if (obIndex < 0) return;
    if (e.key === 'Escape') {
        e.preventDefault();
        obClose();
    } else if (e.key === 'Enter') {
        e.preventDefault();
        (document.activeElement === obSkip ? obSkip : obNext).click();
    } else if (e.key === 'Tab') {
        const btns = [obSkip, obNext].filter((b) => !b.hidden);
        const at = btns.indexOf(document.activeElement);
        e.preventDefault();
        btns[(at + (e.shiftKey ? btns.length - 1 : 1)) % btns.length].focus();
    } else if (e.key !== ' ') {
        // Space still presses the focused button; other keys (the app's shortcuts) wait for the tour to end
    } else return;
    e.stopPropagation();
}, true);

// Follows the page while the tour is open (tab changes glide and fade, the page scrolls, the window resizes)
function obFollow() {
    if (obIndex < 0) return;
    obPlace();
    requestAnimationFrame(obFollow);
}

// ---------- When to start ----------
// After the page settles. Signed in: after the account's tasks and settings have arrived, so someone who is
// new only on this device is not shown it.
const obSignedIn = (() => {
    try {
        return Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k));
    } catch {
        return false;
    }
})();
const obT0 = Date.now();

function obCheck() {
    if (ui.onboarded) return;
    const waited = Date.now() - obT0;
    if (obSignedIn && waited < 10000 && (!user || pending || waited < 2500)) {
        setTimeout(obCheck, 500);
        return;
    }
    if (obHasData()) { obMarkSeen(); return; }
    // Not over Aesthetic mode or an open window; tried again a little later
    const busy = document.body.classList.contains('aesthetic')
        || document.querySelector('.goals-modal:not([hidden])');
    if (busy) { setTimeout(obCheck, 2000); return; }
    obStart();
}
if (obFirst) setTimeout(obCheck, 1200);

// Seen on another device while open here
setInterval(() => {
    if (obIndex >= 0 && ui.onboarded) obClose(true);
}, 1000);
