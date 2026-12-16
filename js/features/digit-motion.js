// Clockus — digit motion: on the Home clock, the Focus timer and the countdown only the digit that changes moves.
// Settings → Appearance → Clock animation (ui.clockMotion):
//   classic: no effect, the digit changes instantly
//   blur (default): the new digit comes in blurred and sharpens; the old one blurs and fades at the same moment, in the same place
//   roll: each changing column is a vertical strip that rolls down like an odometer (a few digits fly past on a bigger jump),
//         blurred only vertically (SVG feGaussianBlur "0 N", strongest mid-move), a small spring at the stop; columns start
//         40 ms apart, right to left; ~350 ms
// With Animations off, or when the device asks for reduced motion, digits change instantly.
// Loaded as a classic script (shared global scope). Load order is set in app.html.

const dmReduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const digitMotionOn = () => ui.animations && !(dmReduceMq && dmReduceMq.matches);
const CLOCK_MOTIONS = ['classic', 'blur', 'roll'];
const clockMotion = () => (CLOCK_MOTIONS.includes(ui.clockMotion) ? ui.clockMotion : 'blur');
const DM_CLASSES = { blur: 'dm-go', roll: 'dm-rl' };

// ---------- Roll ----------
const ROLL_MS = 310, ROLL_STAGGER = 40, ROLL_OVERSHOOT = 0.08;   // 310 + one 40 ms step per column to the left
let rollSeq = 0, rollSvg = null;
function rollFilter() {
    // One feGaussianBlur per running column (stdDeviation "0 N": vertical only), made on first use and reused
    if (!rollSvg) {
        rollSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        rollSvg.setAttribute('width', '0'); rollSvg.setAttribute('height', '0');
        rollSvg.setAttribute('aria-hidden', 'true'); rollSvg.style.position = 'absolute';
        document.body.appendChild(rollSvg);
    }
    const id = 'dm-rb-' + (rollSeq++ % 24);
    let f = rollSvg.querySelector('#' + id);
    if (!f) {
        f = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
        f.id = id;
        f.setAttribute('x', '-0.3'); f.setAttribute('width', '1.6'); f.setAttribute('y', '-0.2'); f.setAttribute('height', '1.4');
        f.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'feGaussianBlur'));
        rollSvg.appendChild(f);
    }
    return f;
}
// The characters on the strip, top to bottom: the new one first, the old one last, so rolling down shows
// the new one coming from above. Digits count through the shorter way round the dial (at most 5 steps).
function rollChars(from, to) {
    if (!/^\d$/.test(from) || !/^\d$/.test(to)) return [to, from];
    const a = Number(from), b = Number(to);
    const up = (b - a + 10) % 10;
    const steps = up <= 5 ? up : 10 - up;
    const list = [];
    for (let k = 0; k <= steps; k++) list.push(String((up <= 5 ? b - k + 10 : b + k) % 10));
    return list;
}
function stopRoll(c) {
    if (c.dmRoll) { c.dmRoll.cancel(); c.dmRoll = null; }
    const old = c.querySelector(':scope > .dm-win');
    if (old) old.remove();
    c.classList.remove('dm-rl');
}
function rollCell(c, from, to, col) {
    stopRoll(c);
    if (!c.animate) return;
    const chars = rollChars(from, to);
    const n = chars.length;
    const strip = document.createElement('span');
    strip.className = 'dm-strip';
    strip.setAttribute('aria-hidden', 'true');
    for (const ch of chars) { const i = document.createElement('i'); i.dataset.c = ch; strip.appendChild(i); }   // drawn by CSS: textContent stays the clock text
    const win = document.createElement('span');   // a soft-edged window around the cell: nothing is cut by a box
    win.className = 'dm-win';
    win.appendChild(strip);
    c.appendChild(win);
    c.classList.add('dm-rl');
    const filter = rollFilter();
    const blur = filter.firstChild;
    strip.style.filter = `url(#${filter.id})`;
    const peak = parseFloat(getComputedStyle(c).fontSize) * 0.1 * (1 + (n - 2) * 0.2);
    const item = 100 / n;   // one character, in % of the strip
    const delay = col * ROLL_STAGGER;
    const anim = strip.animate([
        { transform: `translateY(${-item * (n - 1)}%)`, easing: 'cubic-bezier(0.5, 0, 0.3, 1)' },
        { transform: `translateY(${item * ROLL_OVERSHOOT}%)`, offset: 0.72, easing: 'ease-in-out' },
        { transform: 'translateY(0)' }
    ], { duration: ROLL_MS, delay, fill: 'both' });
    c.dmRoll = anim;
    const tick = () => {
        if (c.dmRoll !== anim) return;
        const t = (anim.currentTime - delay) / (ROLL_MS * 0.72);   // 0 → 1 over the move itself, 1 after it
        blur.setAttribute('stdDeviation', `0 ${t > 0 && t < 1 ? (peak * Math.sin(Math.PI * t)).toFixed(2) : 0}`);
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    anim.onfinish = () => { if (c.dmRoll === anim) stopRoll(c); };
}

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
            if (cls === 'dm-rl') { rollCell(c, prev, c.textContent, i - 1); continue; }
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
        c.classList.remove('dm-go');
        stopRoll(c);
        if (!animate) continue;
        if (cls === 'dm-rl') { rollCell(c, prev, text[i], text.length - 1 - i); continue; }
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
});

// ---------- Settings → Appearance → Clock animation: the previews change a digit by themselves ----------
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
