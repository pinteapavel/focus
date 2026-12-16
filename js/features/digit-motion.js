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
    const cls = DM_CLASSES[motion || clockMotion()];
    const animate = !!cls && digitMotionOn() && !document.hidden;
    if (!same) {
        // First draw, or the number of characters changed (10:00 → 9:59, 1:00:00 → 59:59, seconds on/off)
        const prevText = el.textContent;
        const last = el.lastElementChild;
        const oldRight = prevText && last ? last.getBoundingClientRect().right : null;
        el.textContent = '';
        for (const ch of text) {
            const c = document.createElement('span');
            c.className = 'dm';
            c.textContent = ch;
            el.appendChild(c);
        }
        if (oldRight === null || !text || !digitMotionOn() || document.hidden) return;
        // The text re-centres: glide there from where the last digit was, instead of jumping sideways.
        // `translate`, not `transform`: the timer's own transform (Tasks panel open) stays as it is.
        const delta = oldRight - el.lastElementChild.getBoundingClientRect().right;
        if (Math.abs(delta) > 0.5 && el.animate) {
            el.animate([{ translate: `${delta}px 0` }, { translate: '0 0' }], { duration: 350, easing: 'cubic-bezier(0.22, 0.75, 0.3, 1)' });
        }
        // and the digits that changed (counted from the right: 10:00 → 9:59 is 0→9, 0→5, 0→9) move as usual
        if (!animate) return;
        for (let i = 1; i <= text.length; i++) {
            const c = el.children[text.length - i];
            const prev = prevText[prevText.length - i];
            if (prev === undefined || prev === c.textContent) continue;
            c.dataset.old = prev;
            c.dataset.new = c.textContent;
            c.classList.add(cls);
        }
        return;
    }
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
