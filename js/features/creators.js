// Clockus — creator themes (boards "Settings, Creators tab" and "Creator themes with codes")
// Loaded as a classic script (shared global scope), right after appearance.js. Load order is set in app.html.
//
// The themes are in themes/creators.json (format: docs/creator-themes.md). A theme shows only once its code was entered.
// - ui.creators: the unlocked codes; ui.creator: the one in use ('' = none). Saved and synced with the rest of `ui`
//   (sync.js), so nothing goes to an account before the person agreed to it there.
// - A creator theme lies over the person's own theme and accent (ui.theme, ui.accent), which stay as they were and
//   come back. ui.ownAccent: the code of the theme over which the person picked their own accent.
// - app.html?theme=<code> shows the theme with a bar. Nothing is saved until "Keep it".

const CREATOR_CODE = /^[A-Z0-9_-]{2,24}$/;
const cleanCodes = (a) => (Array.isArray(a) ? a.filter((c) => typeof c === 'string' && CREATOR_CODE.test(c)) : []);
ui.creators = cleanCodes(ui.creators);
ui.creator = cleanCodes([ui.creator])[0] || '';

let creatorList = null;      // themes/creators.json, null until it was read
let creatorLoading = false;
let creatorTry = null;       // the theme opened from a link, before "Keep it" or "Use default"
const pageReady = new Promise((done) => document.addEventListener('DOMContentLoaded', done));   // after every deferred script
const findCreator = (code) => (creatorList || []).find((t) => t.code === code) || null;

function cleanCreator(t) {
    if (!t || typeof t.code !== 'string' || typeof t.name !== 'string' || !t.name) return null;
    const code = t.code.toUpperCase();
    const ok = CREATOR_CODE.test(code) && /^#[0-9a-f]{6}$/i.test(t.accent) && /^themes\/[\w-]+\/[\w.-]+$/.test(t.background);
    if (!ok) { console.warn('Creator theme skipped, see docs/creator-themes.md:', t.code); return null; }
    return { ...t, code, link: /^https:\/\//.test(t.link) ? t.link : '' };
}

// The newest list; when it cannot be read, the one already here (or null)
async function loadCreators() {
    creatorLoading = true;
    try {
        const res = await fetch('themes/creators.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const list = await res.json();
        await pageReady;
        creatorList = list.map(cleanCreator).filter(Boolean);
    } catch (err) {
        console.warn('Creator themes: could not read the list', err);
    }
    creatorLoading = false;
    return creatorList;
}

// The creator theme on screen, or null. A Premium preview (plus.js) goes over it.
function creatorNow() {
    if (typeof plusPreviewNow === 'function' && plusPreviewNow()) return null;
    if (creatorTry) return creatorTry;
    if (!ui.creator) return null;
    if (!creatorList) return { code: ui.creator, name: '', accent: ui.accent, background: '' };   // the list is on its way: dark meanwhile
    return findCreator(ui.creator);
}
function accentNow() {
    const t = creatorNow();
    return t && ui.ownAccent !== t.code ? t.accent : ui.accent;
}
function creatorAccentPicked() {
    const t = creatorNow();
    if (t) ui.ownAccent = t.code;
}

// Another theme is being chosen: the caller saves
function creatorOff() {
    creatorTry = null;
    ui.creator = '';
}

function creatorUse(t) {
    creatorTry = null;
    if (!ui.creators.includes(t.code)) {
        ui.creators.push(t.code);
        // GoatCounter: one event per unlock, only the code (missing when an ad blocker stops it)
        if (window.goatcounter && window.goatcounter.count) {
            window.goatcounter.count({ path: `creator-theme-${t.code}`, title: `Creator theme unlocked: ${t.name}`, event: true });
        }
    }
    ui.ownAccent = '';
    plusEndPreview(true);
    changeUi('creator', t.code);
}

// ---------- On screen (appearance.js calls this at the end of applyUi) ----------
const creatorBg = $('creator-bg');
const creatorBar = $('creator-bar');
const creatorCards = $('cr-cards');
const creatorMsg = $('cr-msg');
let creatorSig = null;

function creatorAfterApply() {
    const t = creatorNow();
    creatorBg.hidden = !t;
    $('creator-bg-scene').style.backgroundImage = t && t.background ? `url("${t.background}")` : '';
    creatorBar.hidden = !creatorTry || t !== creatorTry;
    if (!creatorBar.hidden) $('creator-bar-name').textContent = creatorTry.name + (/s$/i.test(creatorTry.name) ? '’' : '’s');
    renderCreators(t);
    if (!creatorList && !creatorLoading && ui.creators.length) loadCreators().then((list) => { if (list) applyUi(); });
}

function renderCreators(now) {
    const mine = ui.creators.map(findCreator).filter(Boolean);
    const sig = JSON.stringify([mine, now && now.code]);
    if (sig === creatorSig) return;
    creatorSig = sig;
    $('cr-empty').hidden = mine.length > 0;
    creatorCards.hidden = !mine.length;
    creatorCards.replaceChildren(...mine.map((t) => {
        const on = !!now && now.code === t.code;
        const card = makeEl('div', `cr-card${on ? ' on' : ''}`);
        const prev = makeEl('div', 'cr-prev');
        prev.style.setProperty('--c', t.accent);
        if (on) prev.style.backgroundImage = `url("${t.background}")`;   // the picture loads only for the theme in use
        const face = makeEl('span', 'cr-face', t.name.charAt(0).toUpperCase());
        face.setAttribute('aria-hidden', 'true');
        face.style.background = t.accent;
        face.style.color = contrast('#ffffff', t.accent) >= contrast('#111111', t.accent) ? '#ffffff' : '#111111';
        const sub = makeEl('div', 'cr-sub');
        if (t.handle) {
            const who = makeEl(t.link ? 'a' : 'span', '', t.link ? `${t.handle} ↗` : t.handle);
            if (t.link) { who.href = t.link; who.target = '_blank'; who.rel = 'noopener'; }
            sub.append(who, ' · ');
        }
        sub.append(`code ${t.code}`);
        const text = makeEl('div', 'cr-text');
        text.append(makeEl('div', 'cr-name', t.name), sub);
        const btn = makeEl('button', `btn${on ? ' primary' : ''}`, on ? 'Active' : 'Use theme');
        btn.type = 'button';
        btn.dataset.creator = t.code;
        btn.setAttribute('aria-pressed', String(on));
        btn.setAttribute('aria-label', `${on ? 'Active' : 'Use theme'}: ${t.name}`);
        btn.addEventListener('click', () => {
            creatorUse(t);
            creatorCards.querySelector(`[data-creator="${t.code}"]`).focus();   // the cards were drawn again
        });
        const foot = makeEl('div', 'cr-foot');
        foot.append(face, text, btn);
        card.append(prev, foot);
        return card;
    }));
}

// ---------- Settings › Creators: the code ----------
$('cr-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('cr-code');
    const code = input.value.trim().toUpperCase();
    if (!code) return;
    creatorMsg.textContent = '';
    const list = await loadCreators();
    const t = findCreator(code);
    creatorMsg.classList.toggle('ok', !!t);
    if (!list) creatorMsg.textContent = 'Couldn’t check the code. Try again in a moment.';
    else if (!t) creatorMsg.textContent = "This code doesn't exist.";
    else {
        creatorUse(t);
        input.value = '';
        creatorMsg.textContent = 'Theme unlocked. Enjoy!';
    }
});

// ---------- app.html?theme=<code> ----------
$('creator-keep').addEventListener('click', () => creatorUse(creatorTry));
$('creator-default').addEventListener('click', () => { creatorTry = null; applyUi(); });
(async () => {
    const q = new URLSearchParams(location.search);
    const code = q.get('theme');
    if (code === null) return;
    q.delete('theme');
    history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash);
    await loadCreators();
    const t = findCreator(code.trim().toUpperCase());
    if (!t || t.code === ui.creator) { applyUi(); return; }
    creatorTry = t;
    plusEndPreview(true);
    applyUi();
})();
