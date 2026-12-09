// Clockus — digit motion: on the Home clock, the Focus timer and the countdown only the digit that changes moves.
// Settings → Appearance → Clock animation (ui.clockMotion):
//   classic: no effect, the digit changes instantly
//   blur (default): the new digit comes in blurred and sharpens; the old one blurs and fades at the same moment, in the same place
//   swipe: a rolling counter; the old digit drops one digit height and fades, the new one drops in from one digit height above
// With Animations off, or when the device asks for reduced motion, digits change instantly.
// Loaded as a classic script (shared global scope). Load order is set in app.html.

const dmReduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const digitMotionOn = () => ui.animations && !(dmReduceMq && dmReduceMq.matches);
const CLOCK_MOTIONS = ['classic', 'blur', 'swipe'];
const clockMotion = () => (CLOCK_MOTIONS.includes(ui.clockMotion) ? ui.clockMotion : 'blur');
const DM_CLASSES = { blur: 'dm-go', swipe: 'dm-sw' };

// Writes `text` into `el`, one span per character. The element's textContent always stays exactly `text`
// (the old digit is drawn by CSS from data-old), so whatever reads the clock text keeps working.
// `motion` is only given by the previews in Settings; everything else follows the setting.
function setDigits(el, text, motion) {
    const cells = el.children;
    const same = cells.length === text.length && el.textContent.length === text.length;
    if (!same) {
        // First draw, or the shape changed (seconds on/off, 9:59 → 10:00 on a long timer): no motion
        el.textContent = '';
        for (const ch of text) {
            const c = document.createElement('span');
            c.className = 'dm';
            c.textContent = ch;
            el.appendChild(c);
        }
        return;
    }
    const cls = DM_CLASSES[motion || clockMotion()];
    const animate = !!cls && digitMotionOn() && !document.hidden;
    for (let i = 0; i < text.length; i++) {
        const c = cells[i];
        const prev = c.textContent;
        if (prev === text[i]) continue;
        c.textContent = text[i];
        c.classList.remove('dm-go', 'dm-sw');
        if (!animate) continue;
        c.dataset.old = prev;
        c.dataset.new = text[i];
        void c.offsetWidth;   // restart the animation if the digit changed again before it ended
        c.classList.add(cls);
    }
}

document.addEventListener('animationend', (e) => {
    const c = e.target;
    if (!c.classList || e.pseudoElement) return;
    if (e.animationName === 'dm-hold') c.classList.remove('dm-go');
    if (e.animationName === 'dm-sw-hold') c.classList.remove('dm-sw');
});

// ---------- Settings → Appearance → Clock animation: the three previews change a digit by themselves ----------
// They only tick while Settings is open and the page is visible.
// The cards of Settings › Clock on a wide screen show "24:1" + the digit (data-pre) and change every 2 seconds.
const moNums = document.querySelectorAll('.mo-num[data-mo]:not([data-pre])');
const moWide = document.querySelectorAll('.mo-num[data-pre]');
let moDigit = 8;
let moWideDigit = 3;
moWide.forEach((n) => setDigits(n, n.dataset.pre + moWideDigit));
setInterval(() => {
    if (document.hidden || document.body.dataset.tab !== 'settings') return;
    moWideDigit = (moWideDigit + 1) % 10;
    moWide.forEach((n) => setDigits(n, n.dataset.pre + moWideDigit, n.dataset.mo));
}, 2000);
moNums.forEach((n) => setDigits(n, String(moDigit)));   // one cell each, so the first change already moves
setInterval(() => {
    if (document.hidden || document.body.dataset.tab !== 'settings') return;
    moDigit = (moDigit + 1) % 10;
    moNums.forEach((n) => setDigits(n, String(moDigit), n.dataset.mo));
}, 1400);
