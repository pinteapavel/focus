// Clockus — the bottom bar on phones in the phone's own style (board "Native-looking bar on phones")
// Loaded as a classic script (shared global scope). Load order is set in app.html (after appearance.js).
//
// The system is checked once and set as body[data-os="ios" | "android"]; any other device keeps today's bar.
// The look is in app.css (only at phone width, so a computer or an iPad in desktop mode is unchanged).
// - iPhone: a floating glass capsule; while a page scrolls down it shrinks to one round button with the open tab's
//   icon, and comes back on scroll up or a tap on it.
// - Android: a short bar on the bottom edge; a 56 × 32 pill behind the open tab's icon slides between tabs, and a
//   tap gives a short 10 ms vibration.
// Both: the same tabs and actions; theme-color follows the theme so the system bars blend in. Animations off
// (Settings): no slide, no shrink motion (app.css).

const PB_OS = (() => {
    const p = (navigator.userAgentData && navigator.userAgentData.platform) || '';
    const ua = navigator.userAgent || '';
    if (/android/i.test(p) || /Android/.test(ua)) return 'android';
    // iPadOS asks for desktop pages and says "Macintosh"; a touch screen gives it away
    if (/ios/i.test(p) || /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
    return '';
})();

if (PB_OS) {
    document.body.dataset.os = PB_OS;
    const nav = document.querySelector('.topbar .nav');
    const phone = window.matchMedia('(max-width: 600px)');

    // ---------- theme-color: the status bar and the Android gesture area take the theme's background ----------
    const probe = document.createElement('span');
    probe.hidden = true;
    probe.style.color = 'var(--bg)';
    document.body.append(probe);
    const pbMeta = document.querySelector('meta[name="theme-color"]');
    function syncThemeColor() {
        const c = getComputedStyle(probe).color;   // var(--bg) resolved to rgb()
        if (c && pbMeta.content !== c) pbMeta.content = c;
    }
    new MutationObserver(syncThemeColor).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-bg', 'style'] });
    syncThemeColor();

    if (PB_OS === 'android') {
        // ---------- Android: the pill behind the open tab's icon ----------
        const pill = document.createElement('span');
        pill.className = 'nav-pill';
        pill.setAttribute('aria-hidden', 'true');
        nav.prepend(pill);
        let placed = false;
        function placePill() {
            const on = nav.querySelector('.nav-button.active svg');
            if (!on || !phone.matches) return;
            const n = nav.getBoundingClientRect();
            const r = on.getBoundingClientRect();
            const x = r.left + r.width / 2 - n.left - 28;
            const y = r.top + r.height / 2 - n.top - 16;
            if (!placed) pill.classList.add('still');   // the first time: no slide from the left edge
            pill.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
            if (!placed) { void pill.offsetWidth; pill.classList.remove('still'); placed = true; }
        }
        new MutationObserver(placePill).observe(nav, { subtree: true, attributes: true, attributeFilter: ['class'] });
        window.addEventListener('resize', placePill);
        phone.addEventListener('change', placePill);
        placePill();
        if (document.fonts) document.fonts.ready.then(placePill);   // the labels' width can move the icons

        nav.addEventListener('click', (e) => {
            if (e.target.closest('.nav-button') && navigator.vibrate) navigator.vibrate(10);
        });
    } else {
        // ---------- iPhone: shrinks while scrolling down, back on scroll up or a tap ----------
        const pos = new WeakMap();   // the last scroll position of each scrolling area (the page, the panels)
        const setSmall = (on) => nav.classList.toggle('small', on);
        document.addEventListener('scroll', (e) => {
            if (!phone.matches) return;
            const el = e.target === document ? document.scrollingElement : e.target;
            if (!el || nav.contains(el)) return;
            const y = el.scrollTop;
            const last = pos.has(el) ? pos.get(el) : y;
            pos.set(el, y);
            if (y < 40) setSmall(false);
            else if (y - last > 6) setSmall(true);
            else if (last - y > 6) setSmall(false);
        }, true);
        // A tap on the round button opens the bar again (and does nothing else)
        nav.addEventListener('click', (e) => {
            if (!nav.classList.contains('small')) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            setSmall(false);
        }, true);
        // Another tab: the whole bar again
        new MutationObserver(() => setSmall(false)).observe(document.body, { attributes: true, attributeFilter: ['data-tab'] });
    }
}
