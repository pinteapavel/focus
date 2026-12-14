// Clockus — the effects of the five premium themes (board "Premium themes, 5 ideas"): one layer behind the page.
// Loaded as a classic script (shared global scope). Load order is set in app.html (after timer.js and appearance.js).
//
// The look itself is CSS (css/premium.css). This file only builds the layer for the theme on screen (pfxSet, called
// by plus.js after every theme change) and feeds it three things:
// - the cursor: --mx / --my, so the light follows the mouse like tilting something real (computers only); it fades
//   when the mouse rests;
// - the session: --pfx-p from 0 to 1 while a focus session or a flow runs (the nebula grows brighter, the frost grows
//   in from the corners); on a break it goes back to 0 slowly (the frost melts);
// - the end of a focus session: Molten Gold's gold sweep, once, and the embers flare up.
// The layer is paused while the tab is hidden. Particle places come from a fixed seed, so a theme always looks the same.

let pfxEl = null;
let pfxTheme = null;

// A small fixed random sequence (mulberry32), so the stars do not jump around between visits
function pfxRand(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function pfxPart(cls, style) {
    const e = document.createElement('i');
    e.className = cls;
    Object.assign(e.style, style);
    return e;
}

// n four-point stars, twinkling at their own pace, in the lower part of the screen or anywhere
function pfxStars(r, n, top0, top1) {
    return Array.from({ length: n }, () => {
        const s = 6 + Math.round(r() * 8);
        return pfxPart('pfx-star', {
            left: `${(r() * 96 + 2).toFixed(1)}%`, top: `${(top0 + r() * (top1 - top0)).toFixed(1)}%`,
            width: `${s}px`, height: `${s}px`,
            animationDelay: `${(r() * 5).toFixed(1)}s`, animationDuration: `${(3.2 + r() * 1.8).toFixed(1)}s`
        });
    });
}
function pfxRising(r, n, cls, d0, d1) {
    return Array.from({ length: n }, () => pfxPart(cls, {
        left: `${Math.round(r() * 96 + 2)}%`,
        animationDelay: `${(r() * d1).toFixed(1)}s`, animationDuration: `${(d0 + r() * (d1 - d0)).toFixed(1)}s`
    }));
}
// A sky of tiny dots as one background (no elements)
function pfxSky(r, n, size, alpha0) {
    const g = Array.from({ length: n }, () =>
        `radial-gradient(${size}px ${size}px at ${(r() * 100).toFixed(1)}% ${(r() * 100).toFixed(1)}%, rgba(255,255,255,${(alpha0 + r() * 0.3).toFixed(2)}) 50%, transparent)`);
    return g.join(',');
}

const PFX_BUILD = {
    obsidian(r) {
        const rings = [[-10, -20, 70, -12], [40, 10, 80, 8], [10, 55, 60, -4], [55, 60, 70, 14]].map(([l, t, w, deg]) =>
            pfxPart('pfx-ob-ring', { left: `${l}%`, top: `${t}%`, width: `${w}%`, transform: `rotate(${deg}deg)` }));
        return [pfxPart('pfx-ob-beam'), pfxPart('pfx-ob-beam2'), pfxPart('pfx-ob-glow'), ...rings, pfxPart('pfx-ob-sheen'),
            ...pfxStars(r, 14, 40, 95), ...pfxRising(r, 10, 'pfx-dust', 11, 16)];
    },
    nacre(r) {
        const bubbles = Array.from({ length: 11 }, () => {
            const s = 14 + Math.round(r() * 26);
            return pfxPart('pfx-bubble', {
                left: `${Math.round(r() * 94 + 2)}%`, width: `${s}px`, height: `${s}px`,
                animationDelay: `${(r() * 15).toFixed(1)}s`, animationDuration: `${(13 + r() * 6).toFixed(1)}s`
            });
        });
        bubbles.forEach((b) => b.style.setProperty('--a', `${Math.round(r() * 360)}deg`));
        return [pfxPart('pfx-na-base'), pfxPart('pfx-na-rings'), pfxPart('pfx-na-glow'), pfxPart('pfx-na-holo'), ...bubbles];
    },
    molten(r) {
        return [pfxPart('pfx-mo-glow'), ...pfxRising(r, 8, 'pfx-ember', 8, 12), pfxPart('pfx-mo-sweep')];
    },
    nebula(r) {
        const galaxy = pfxPart('pfx-galaxy');
        galaxy.append(document.createElement('i'));
        return [
            pfxPart('pfx-ne-far', { background: pfxSky(r, 70, 1, 0.3) }),
            pfxPart('pfx-ne-near', { background: pfxSky(r, 30, 1.6, 0.45) }),
            galaxy, pfxPart('pfx-ne-drift'),
            ...pfxStars(r, 16, 5, 95), ...pfxRising(r, 9, 'pfx-dust', 11, 16), pfxPart('pfx-shoot')
        ];
    },
    frost(r) {
        const snow = Array.from({ length: 14 }, () => {
            const s = 5 + Math.round(r() * 6);
            return pfxPart('pfx-snow', {
                left: `${(r() * 96 + 2).toFixed(1)}%`, width: `${s}px`, height: `${s}px`,
                animationDelay: `${(r() * 12).toFixed(1)}s`, animationDuration: `${(10 + r() * 6).toFixed(1)}s`
            });
        });
        return [pfxPart('pfx-fr-corners'), pfxPart('pfx-fr-crystals'), pfxPart('pfx-fr-glow'), ...snow];
    }
};

// Show the layer for a premium theme, or remove it (theme null)
function pfxSet(theme) {
    if (theme === pfxTheme) return;
    pfxTheme = theme;
    if (pfxEl) { pfxEl.remove(); pfxEl = null; }
    if (!theme || !PFX_BUILD[theme]) return;
    pfxEl = document.createElement('div');
    pfxEl.className = 'pfx';
    pfxEl.id = 'pfx';
    pfxEl.dataset.theme = theme;
    pfxEl.setAttribute('aria-hidden', 'true');
    const seed = [...theme].reduce((n, c) => n * 31 + c.charCodeAt(0), 7);
    pfxEl.append(...PFX_BUILD[theme](pfxRand(seed)), pfxPart('pfx-light'), pfxPart('pfx-grain'));
    document.body.prepend(pfxEl);
    pfxPaused();
    pfxSession(true);
}

// ---------- The cursor light (computers only; one update per frame) ----------
const pfxFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
let pfxFrame = 0;
let pfxRest = null;
let pfxPos = null;
document.addEventListener('pointermove', (e) => {
    if (!pfxEl || !pfxFinePointer.matches || e.pointerType !== 'mouse') return;
    pfxPos = [e.clientX, e.clientY];
    if (pfxFrame) return;
    pfxFrame = requestAnimationFrame(() => {
        pfxFrame = 0;
        if (!pfxEl || !pfxPos) return;
        pfxEl.style.setProperty('--mx', `${pfxPos[0]}px`);
        pfxEl.style.setProperty('--my', `${pfxPos[1]}px`);
        pfxEl.classList.add('moving');
        clearTimeout(pfxRest);
        pfxRest = setTimeout(() => { if (pfxEl) pfxEl.classList.remove('moving'); }, 1400);   // the mouse rests: the light fades
    });
}, { passive: true });

// ---------- The session: --pfx-p (timer.js) ----------
let pfxWasFocus = false;
function pfxSession(force) {
    const inFocus = running && !flow && mode === 'focus';
    // A focus session just ended (the break started by itself): Molten Gold's sweep, once
    if (pfxWasFocus && !inFocus && mode === 'break' && pfxEl && pfxTheme === 'molten') {
        pfxEl.classList.remove('sweep');
        void pfxEl.offsetWidth;   // restart the animation
        pfxEl.classList.add('sweep');
        setTimeout(() => { if (pfxEl) pfxEl.classList.remove('sweep'); }, 2600);
    }
    pfxWasFocus = inFocus;
    if (!pfxEl) return;
    let p = null;
    if (inFocus) p = timerFrac();
    else if (running && flow) p = Math.min(1, (Date.now() - flowFrom) / 3600000);   // a flow: full after an hour
    else if (mode === 'break') p = 0;                                                // a break: it melts away
    if (p === null) { if (force) pfxEl.style.setProperty('--pfx-p', '0'); return; }   // paused or stopped: as it was
    pfxEl.classList.toggle('melting', mode === 'break');
    pfxEl.style.setProperty('--pfx-p', p.toFixed(3));
}
setInterval(() => pfxSession(false), 1000);

// ---------- Hidden tab: everything holds still ----------
function pfxPaused() {
    const hidden = document.hidden;
    document.documentElement.toggleAttribute('data-pfx-paused', hidden);
    if (pfxEl) pfxEl.classList.toggle('paused', hidden);
}
document.addEventListener('visibilitychange', pfxPaused);
