// Clockus — Clockus Plus (board "Clockus Plus"): the five premium themes, 2 € a month or 10 € once on Buy Me a Coffee,
// unlocked on the Clockus account. Loaded as a classic script (shared global scope), after premium-fx.js.
//
// The database side is docs/sql/plus.sql and the Edge Function supabase/functions/bmc-webhook (Buy Me a Coffee tells
// it the buyer's email). Plus goes only to the account whose sign-in email is exactly that email; someone who paid with
// another email writes to us. The page only reads its own Plus (my_plus); it never writes the membership.
// - Settings › Look › Theme: a 6th row, Premium, locked. A click on a locked theme starts a 10-minute preview (once per
//   theme per day): it applies everywhere, a small pill shows the time left (Keep it, End preview), then your own
//   theme comes back. The preview never changes ui.theme, so nothing of it is saved or synced.
// - Get Clockus Plus: the window with Monthly (2 €) and Lifetime (10 €, Best value). Both open Buy Me a Coffee in a new
//   tab; the window then waits by itself (checks every 10 seconds) and shows a gold welcome when Plus is active.
// - Settings › Account: the plan and the email that pays. The profile: a thin gold ring and a PLUS badge.
// - Plus ends (a monthly that was cancelled, after its paid month): a premium theme goes back to your last free one.
// Signed out: themes can be tried; getting Plus asks to sign in.

const PLUS_NAMES = { obsidian: 'Lucent Obsidian', nacre: 'Nacre', molten: 'Molten Gold', nebula: 'Nebula', frost: 'Frost' };
const PLUS_PREVIEW_MS = 10 * 60000;
const BMC_MONTHLY = 'https://buymeacoffee.com/clockus/membership';
const BMC_LIFETIME = 'https://buymeacoffee.com/clockus/extras';   // the lifetime Extra (replace with its own link when it exists)
const BMC_MANAGE = 'https://buymeacoffee.com/clockus/membership';
const PLUS_CONTACT = 'clockus.focus@proton.me';   // the site's contact address (privacy.html)

let plusInfo = store.get('plus', null);   // the last answer of my_plus(), for this device: { uid, plan, active_until, since, source, email }
let plusKnown = false;                    // a real answer for this account (or signed out for sure): only then a theme is taken back
let plusCheckedAt = 0;
const isPremium = (t) => PREMIUM_THEMES.includes(t);
const plusActive = () => !!(user && plusInfo && plusInfo.uid === user.id
    && (plusInfo.plan === 'lifetime' || (plusInfo.active_until && Date.parse(plusInfo.active_until) > Date.now())));
const plusDate = (iso, year) => new Date(iso).toLocaleDateString('en-GB', year ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });

// ---------- Reading Plus ----------
async function plusLoad() {
    if (!sb || !user) return false;
    const uid = user.id;
    plusCheckedAt = Date.now();
    let data = null;
    let error = null;
    try { ({ data, error } = await sb.rpc('my_plus')); } catch (e) { error = e; }
    if (!user || user.id !== uid) return false;
    if (error) {
        console.warn('Plus: could not read Clockus Plus', error.message || error);
        if (plusInfo && plusInfo.uid === uid) plusKnown = true;   // offline: the last answer on this device stands
        plusRender();
        return false;
    }
    const was = plusActive();
    plusInfo = Object.assign({ uid }, data || {});
    store.set('plus', plusInfo);
    plusKnown = true;
    plusRender();
    plusEnforce();
    if (!was && plusActive()) plusEndPreview(true);
    return true;
}

// auth.js calls this whenever the account changes
let plusUid;
function plusUserChanged() {
    const id = user ? user.id : null;
    if (id === plusUid) return;
    plusUid = id;
    plusKnown = false;
    if (id) { plusLoad(); return; }
    plusRender();
    // Signed out for sure (not just "not known yet" while the page opens): no Plus
    if (sb) sb.auth.getSession().then(({ data }) => { if (!data || !data.session) { plusKnown = true; plusEnforce(); } }).catch(() => {});
}

// Plus gone (or never there) while a premium theme is chosen: back to the last free theme. Nothing else is lost.
function plusEnforce() {
    if (!plusKnown || plusActive() || !isPremium(ui.theme)) return;
    const back = ui.lastFree && THEMES.includes(ui.lastFree) && !isPremium(ui.lastFree) ? ui.lastFree : 'dark';
    changeUi('theme', back);
    showToast({ type: 'info', title: 'Clockus Plus has ended', text: 'Your theme is back to your last free one.', duration: 6000 });
}

// ---------- The theme on screen: the preview, or ui.theme (appearance.js calls this at the end of applyUi) ----------
function plusPreviewNow() {
    const p = store.get('plusPreview', null);
    if (!p || !isPremium(p.theme) || !(p.until > Date.now())) return null;
    return p;
}
function plusAfterApply() {
    const root = document.documentElement;
    const pv = plusPreviewNow();
    if (pv) root.dataset.theme = pv.theme;
    const t = root.dataset.theme;
    if (isPremium(t)) root.dataset.premium = t; else delete root.dataset.premium;
    if (typeof pfxSet === 'function') pfxSet(isPremium(t) ? t : null);
    plusRenderTiles();
    plusRenderPill();
}

// ---------- Premium tiles ----------
const plusTiles = document.querySelectorAll('[data-premium-choice]');
function plusRenderTiles() {
    const pv = plusPreviewNow();
    const on = pv ? pv.theme : ui.theme;
    plusTiles.forEach((b) => {
        const t = b.dataset.premiumChoice;
        b.classList.toggle('on', t === on);
        b.setAttribute('aria-pressed', String(t === on));
        b.setAttribute('aria-label', plusActive() ? PLUS_NAMES[t] : `${PLUS_NAMES[t]}, locked: try it for 10 minutes`);
    });
}

plusTiles.forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.premiumChoice;
    if (plusActive()) {
        plusEndPreview(true);
        if (!isPremium(ui.theme)) ui.lastFree = ui.theme;   // where Plus ending would take you back to
        if (t !== ui.theme && typeof clockusTrack === 'function') clockusTrack('theme_change', { theme: t });   // js/consent.js
        changeUi('theme', t);
        return;
    }
    const pv = plusPreviewNow();
    if (pv && pv.theme === t) return;   // already trying it
    const tried = store.get('plusTried', {}) || {};
    if (tried[t] === dayKey()) {
        showToast({ type: 'info', title: `You tried ${PLUS_NAMES[t]} today`, text: 'Each theme can be tried once a day.', action: { label: 'Get Plus', run: () => plusOpen() } });
        return;
    }
    tried[t] = dayKey();
    store.set('plusTried', tried);
    store.set('plusPreview', { theme: t, until: Date.now() + PLUS_PREVIEW_MS });
    applyUi();
}));

// Choosing a free theme ends a preview
document.querySelectorAll('[data-theme-choice]').forEach((b) => b.addEventListener('click', () => plusEndPreview(true), true));

// ---------- The preview pill: "Premium preview · Molten Gold · 9 min left", Keep it, End preview ----------
const pvPill = $('pv-pill');
function plusRenderPill() {
    const pv = plusPreviewNow();
    pvPill.hidden = !pv;
    if (!pv) return;
    $('pv-name').textContent = PLUS_NAMES[pv.theme];
    $('pv-left').textContent = `${Math.max(1, Math.ceil((pv.until - Date.now()) / 60000))} min left`;
}
function plusEndPreview(quiet) {
    const p = store.get('plusPreview', null);
    if (!p) return;
    store.set('plusPreview', null);
    applyUi();
    if (!quiet && isPremium(p.theme)) showToast({ type: 'info', title: `Your preview of ${PLUS_NAMES[p.theme]} ended`, action: { label: 'Get Plus', run: () => plusOpen() } });
}
setInterval(() => {
    const p = store.get('plusPreview', null);
    if (!p) return;
    if (!(p.until > Date.now())) plusEndPreview(false);   // time is up: your own theme comes back
    else plusRenderPill();
}, 5000);
$('pv-keep').addEventListener('click', () => plusOpen());
$('pv-end').addEventListener('click', () => plusEndPreview(true));
// Another tab started or ended a preview
window.addEventListener('storage', (e) => { if (e.key === 'plusPreview') applyUi(); });

// ---------- The Clockus Plus window ----------
const plusModal = $('plus-modal');
let plusPoll = null;
function plusState(s) {
    plusModal.dataset.state = s;
    $('plus-hero').classList.toggle('gold', s === 'welcome');
    plusModal.querySelector('[role=dialog]').setAttribute('aria-label',
        s === 'waiting' ? 'Waiting for your payment' : s === 'welcome' ? 'Welcome to Plus' : 'Clockus Plus');
    clearInterval(plusPoll);
    if (s === 'waiting') {
        const until = Date.now() + 15 * 60000;   // waits by itself for a while, then Check again stays
        plusPoll = setInterval(async () => {
            if (plusModal.hidden || Date.now() > until) { clearInterval(plusPoll); return; }
            await plusLoad();
            if (plusActive()) plusState('welcome');
        }, 10000);
    }
}
function plusRenderWindow() {
    const signed = !!user;
    $('plus-email').textContent = signed ? (plusInfo && plusInfo.uid === user.id && plusInfo.email) || user.email || '' : '';
    $('plus-mail').hidden = !signed;
    $('plus-foot').hidden = !signed;
    plusModal.querySelectorAll('[data-plus-plan]').forEach((b) => {
        b.textContent = signed ? (b.dataset.plusPlan === 'monthly' ? 'Choose monthly' : 'Get lifetime') : 'Sign in to get Plus';
    });
    const life = plusInfo && plusInfo.plan === 'lifetime';
    $('plus-welcome-text').textContent = plusActive() && !life && plusInfo.active_until
        ? `All premium themes are yours until ${plusDate(plusInfo.active_until)}, and every month you stay. Thank you for supporting Clockus.`
        : 'All premium themes are yours. Thank you for supporting Clockus.';
}
function plusOpen() {
    setAccountMenu(false);
    plusRenderWindow();
    $('plus-msg').textContent = '';
    $('plus-wait-msg').textContent = '';
    plusState(plusActive() ? 'welcome' : 'offer');
    plusModal.hidden = false;
    plusModal.querySelector('.plus-x').focus();
}
function plusClose() {
    if (plusModal.hidden) return;
    plusModal.hidden = true;
    clearInterval(plusPoll);
}

plusModal.querySelectorAll('[data-plus-plan]').forEach((b) => b.addEventListener('click', () => {
    if (!user) { plusClose(); setAccountMenu(true); return; }   // signed in only: Plus lives on the account
    window.open(b.dataset.plusPlan === 'monthly' ? BMC_MONTHLY : BMC_LIFETIME, '_blank', 'noopener');
    plusState('waiting');
}));
async function plusCheck(msgId) {
    const ok = await plusLoad();
    if (plusActive()) { plusState('welcome'); return; }
    $(msgId).textContent = ok
        ? 'No payment found yet. It usually takes under a minute; if you paid with another email, write to us.'
        : 'Couldn’t check right now. Try again in a moment.';
}
plusModal.querySelectorAll('[data-plus-check]').forEach((b) => b.addEventListener('click', () => plusCheck(plusModal.dataset.state === 'waiting' ? 'plus-wait-msg' : 'plus-msg')));
// Paid with another email: we sort it out by hand (an email is never linked to an account from the page)
function plusContactHref() {
    const body = `Hi, I paid for Clockus Plus with another email.\n\nMy Clockus account: ${user ? user.email || '' : ''}\nThe email I paid with: \n`;
    return `mailto:${PLUS_CONTACT}?subject=${encodeURIComponent('Clockus Plus payment')}&body=${encodeURIComponent(body)}`;
}
$('plus-choose').addEventListener('click', () => { plusClose(); plusShowPremiumRow(); });
plusModal.addEventListener('pointerdown', (e) => { if (e.target === plusModal) plusClose(); });
plusModal.querySelectorAll('[data-plus-close]').forEach((b) => b.addEventListener('click', plusClose));
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !plusModal.hidden) { e.stopPropagation(); plusClose(); }
}, true);

// Settings › Look, with the Premium row in view
function plusShowPremiumRow() {
    showTab('settings');
    const look = document.querySelector('.set-nav-item[data-sec="look"], .set-nav-item[data-sec="appearance"]');
    if (look) look.click();
    const chip = document.querySelector('.set-chip[data-theme-row="premium"]');
    if (chip && chip.offsetParent) chip.click();
    setTimeout(() => { const l = $('premium-label'); if (l) l.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 60);
}

// ---------- Everywhere it shows: the Premium row, Settings › Account, the profile ----------
function plusRender() {
    const active = plusActive();
    const life = active && plusInfo.plan === 'lifetime';
    $('set-premium').classList.toggle('unlocked', active);
    $('premium-get').hidden = active;
    $('premium-unlocked').hidden = !active;
    $('premium-note').textContent = !active ? 'Click one to try it for 10 minutes'
        : life ? 'Yours forever' : `Active until ${plusDate(plusInfo.active_until)}`;
    plusRenderTiles();

    // Settings › Account
    const ending = active && !life && /cancel/.test(plusInfo.source || '');
    $('plus-row-text').textContent = !user ? 'Sign in to get Plus: premium themes, 2 € a month or 10 € once.'
        : life ? `Since ${plusDate(plusInfo.since || Date.now(), true)}`
        : active ? (ending ? `Ends ${plusDate(plusInfo.active_until)}` : `Renews ${plusDate(plusInfo.active_until)} · Manage on Buy Me a Coffee`)
        : 'Premium themes with moving light and special digits. 2 € a month or 10 € once.';
    const badge = $('plus-row-badge');
    badge.hidden = !active;
    badge.textContent = life ? '✦ Lifetime' : '✦ Monthly';
    $('plus-row-get').hidden = active && life;
    $('plus-row-get').textContent = !user ? 'Sign in' : active ? 'Manage' : 'Get Clockus Plus';
    $('plus-emails-row').hidden = !user;
    if (user) {
        const mine = plusInfo && plusInfo.uid === user.id ? plusInfo : null;
        $('plus-emails-text').textContent = `${(mine && mine.email) || user.email || ''}: pay on Buy Me a Coffee with this email`;
    }
    $('plus-contact').href = plusContactHref();

    // The profile: a thin gold ring and a PLUS badge
    $('pf-plus').hidden = !active;
    $('pf-avatar').classList.toggle('plus', active);
    document.querySelector('.pf-id').classList.toggle('has-plus', active);
    $('avatar-btn').classList.toggle('plus', active);
}

$('premium-get').addEventListener('click', () => plusOpen());
$('plus-row-get').addEventListener('click', () => {
    if (!user) { setAccountMenu(true); return; }
    if (plusActive()) { window.open(BMC_MANAGE, '_blank', 'noopener'); return; }
    plusOpen();
});

// A monthly can end while the page stays open: look again now and then
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && user && Date.now() - plusCheckedAt > 30 * 60000) plusLoad();
});

plusAfterApply();
plusRender();
