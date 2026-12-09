// Clockus — Google Analytics 4 with Consent Mode v2, and the small cookie banner. One file for every page
// (landing, app, privacy, terms, 404), loaded in <head> so the "denied" default is set before anything else.
//
// - Everything starts "denied" (analytics_storage, ad_storage, ad_user_data, ad_personalization).
// - Google's script (gtag.js) is only loaded after "Accept": before that, nothing is sent to Google and no cookie is set.
//   Accept grants analytics_storage only; the ad_* signals stay denied, Google Signals and ad personalisation are off.
// - The choice is kept in localStorage ('cookieConsent' = 'granted' | 'denied'); the banner is not shown again after it.
//   Any element with data-cookie-prefs opens the banner again (Settings › Account, the privacy page);
//   an element with data-cookie-state shows the current choice.
// - clockusTrack(name, params) sends an event, only while the choice is "granted".
// - <script ... data-landing>: on the landing page, clicks on the "Open Clockus" links send open_app.
// GoatCounter is separate and unchanged (no cookies). The service worker never caches gtag.js (another origin).
(function () {
    var GA_ID = 'G-PQLL27HSRD';
    var KEY = 'cookieConsent';
    var landing = document.currentScript && document.currentScript.hasAttribute('data-landing');

    window.dataLayer = window.dataLayer || [];
    function gtag() { window.dataLayer.push(arguments); }
    gtag('consent', 'default', {
        analytics_storage: 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied'
    });
    gtag('set', 'ads_data_redaction', true);

    function read() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
    function save(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }

    var loaded = false;
    function load() {
        if (loaded) return;
        loaded = true;
        gtag('js', new Date());
        gtag('config', GA_ID, { allow_google_signals: false, allow_ad_personalization_signals: false });
        var s = document.createElement('script');
        s.async = true;
        s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
        document.head.appendChild(s);
    }

    // Declining after accepting: stop, and remove the Analytics cookies (_ga, _ga_<id>) this site set
    function dropCookies() {
        var host = location.hostname;
        document.cookie.split(';').forEach(function (c) {
            var name = c.split('=')[0].trim();
            if (!/^_ga/.test(name)) return;
            ['', '; domain=' + host, '; domain=.' + host, '; domain=.' + host.replace(/^www\./, '')].forEach(function (d) {
                document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + d;
            });
        });
    }

    function apply(v) {
        if (v === 'granted') {
            gtag('consent', 'update', { analytics_storage: 'granted' });
            load();
        } else {
            gtag('consent', 'update', { analytics_storage: 'denied' });
            dropCookies();
        }
    }

    window.clockusTrack = function (name, params) {
        if (read() === 'granted' && loaded) gtag('event', name, params || {});
    };

    if (read() === 'granted') apply('granted');

    // ---------- The banner ----------
    var bar = null;
    function el(tag, attrs, text) {
        var e = document.createElement(tag);
        for (var k in attrs) e.setAttribute(k, attrs[k]);
        if (text) e.textContent = text;
        return e;
    }
    function privacyHref() { return location.pathname.indexOf('/privacy') === 0 ? '#storage' : '/privacy.html'; }

    function build() {
        bar = el('div', { class: 'ck-consent', role: 'region', 'aria-label': 'Cookie preferences', hidden: '' });
        var text = el('p', { class: 'ck-text' }, 'Clockus uses Google Analytics cookies to see how the site is used, only if you agree. ');
        text.appendChild(el('a', { href: privacyHref() }, 'Privacy'));
        var btns = el('div', { class: 'ck-btns' });
        var no = el('button', { class: 'btn ck-btn', type: 'button', 'data-choice': 'denied' }, 'Decline');
        var yes = el('button', { class: 'btn ck-btn', type: 'button', 'data-choice': 'granted' }, 'Accept');
        btns.appendChild(no);
        btns.appendChild(yes);
        bar.appendChild(text);
        bar.appendChild(btns);
        [no, yes].forEach(function (b) {
            b.addEventListener('click', function () {
                var v = b.getAttribute('data-choice');
                save(v);
                apply(v);
                bar.hidden = true;
                renderState();
            });
        });
        bar.addEventListener('keydown', function (e) { if (e.key === 'Escape' && read()) bar.hidden = true; });
        document.body.appendChild(bar);
    }

    function open(focus) {
        if (!bar) build();
        var v = read();
        bar.querySelectorAll('.ck-btn').forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-choice') === v)); });
        bar.hidden = false;
        if (focus) bar.querySelector('.ck-btn').focus();
    }

    function renderState() {
        var v = read();
        var label = v === 'granted' ? 'Now: accepted.' : v === 'denied' ? 'Now: declined.' : 'Not chosen yet.';
        document.querySelectorAll('[data-cookie-state]').forEach(function (e) { e.textContent = label; });
    }

    function start() {
        if (!read()) open(false);
        renderState();
        document.addEventListener('click', function (e) {
            var t = e.target.closest && e.target.closest('[data-cookie-prefs]');
            if (t) { e.preventDefault(); open(true); return; }
            if (landing) {
                var a = e.target.closest && e.target.closest('a[href="app"]');
                if (a) window.clockusTrack('open_app', { link_text: a.textContent.trim(), transport_type: 'beacon' });
            }
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
