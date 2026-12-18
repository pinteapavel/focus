// Clockus — the profile pop-up (board "Profile pop-up", look A) and the all-time counters it shows
// Loaded as a classic script (shared global scope). Load order is set in app.html (after auth.js).
//
// The round avatar at the top right opens it. Signed out: "Sign in to Clockus" with the Google button. Signed in:
// a card with a banner (the accent colour, a gradient or a background's still: Edit profile), the name, the address, total focus, day streak and tasks done,
// "Buy me a coffee" under Open Stats, Edit profile (a display name, Google photo or initial, the banner, show my hours
// in groups) and Sign out.
// Computer: a small card under the avatar, the page dims a little. Phone: a sheet from the bottom, with Settings in it.
// Closes on a tap outside, Esc or the avatar again; the focus goes back to the avatar.
//
// Saved and synced in user_settings.data (sync.js), no new tables:
// - profile:  { name, photo: 'google' | 'initial', hours, banner, at }   the newest change wins
//   banner: 'accent' (the default, follows the accent colour), one of the gradients, or 'bg:<scene>' (the .webp poster
//   of an animated background, so the pop-up stays light)
// - lifetime: { arch: { to, ms }, done: { 'YYYY-MM-DD': [task ids] | count } }
//   arch: focus time of the days the 365-day focus log no longer holds (days before `to`), so total focus never drops.
//   done: the tasks completed each day (by id, so devices merge without counting a task twice); after 60 days
//   a day becomes just its count. A task that was unticked again does not count.

// ---------- Profile settings ----------
const PF_PHOTOS = ['google', 'initial'];
// The same link as the rest of Support Clockus
const SUPPORT_URL = 'https://buymeacoffee.com/clockus';
// Banners: six gradients (app.css), then the animated backgrounds (aesthetic-mode.js: AES_SCENES / AES_VIDEOS)
const PF_GRADIENTS = [['accent', 'Accent'], ['dusk', 'Dusk'], ['sea', 'Sea'], ['forest', 'Forest'], ['butter', 'Butter'], ['mono', 'Mono']];
const pfBgScenes = () => AES_SCENES.filter((k) => AES_VIDEOS[k] && AES_VIDEOS[k].poster);
const pfBannerOk = (b) => PF_GRADIENTS.some(([k]) => k === b) || (/^bg:/.test(b) && pfBgScenes().includes(b.slice(3)));
function cleanProfile(p) {
    const x = p && typeof p === 'object' ? p : {};
    return {
        name: typeof x.name === 'string' ? x.name.trim().slice(0, 40) : '',
        photo: PF_PHOTOS.includes(x.photo) ? x.photo : 'google',
        hours: x.hours === true,
        banner: typeof x.banner === 'string' && pfBannerOk(x.banner) ? x.banner : 'accent',
        at: Number(x.at) || 0
    };
}
let profile = cleanProfile(store.get('profile', null));

// ---------- All-time counters ----------
const LIFE_COLLAPSE_DAYS = 60;
function cleanLifetime(l) {
    const x = l && typeof l === 'object' ? l : {};
    const a = x.arch && typeof x.arch === 'object' ? x.arch : {};
    const arch = { to: isDayKey(a.to) ? a.to : '', ms: Math.max(0, Number(a.ms) || 0) };
    const done = {};
    if (x.done && typeof x.done === 'object') {
        for (const [k, v] of Object.entries(x.done)) {
            if (!isDayKey(k)) continue;
            if (Array.isArray(v)) done[k] = [...new Set(v.map(Number).filter(Number.isFinite))];
            else if (Number.isFinite(Number(v)) && Number(v) >= 0) done[k] = Math.round(Number(v));
        }
    }
    return { arch, done };
}
let lifetime = cleanLifetime(store.get('lifetime', null));
const saveLifetime = () => store.set('lifetime', lifetime);

// The days pruned from the focus log on this device (stats.js keeps their total in `records`)
function lifeTakeArchive() {
    const rec = store.get('records', {}) || {};
    const to = isDayKey(rec.archivedTo) ? rec.archivedTo : '';
    const ms = Number(rec.archived) || 0;
    if (to > lifetime.arch.to || (to === lifetime.arch.to && ms > lifetime.arch.ms)) {
        lifetime.arch = { to, ms };
        saveLifetime();
    }
}

const doneDay = (t) => { const d = new Date(t.doneOn); return isNaN(d) ? dayKey() : dayKey(d); };

// Called by renderTasks() (tasks.js) before old done tasks leave the list: every done task is written down once
function lifeNoteDone() {
    let changed = false;
    tasks.forEach((t) => {
        if (!t.done) return;
        const k = doneDay(t);
        const day = lifetime.done[k];
        if (typeof day === 'number') return;   // an old day, already counted
        const ids = day || (lifetime.done[k] = []);
        if (!ids.includes(t.id)) { ids.push(t.id); changed = true; }
    });
    const open = new Set(tasks.filter((t) => !t.done).map((t) => t.id));
    const old = dayKey(dateAgo(LIFE_COLLAPSE_DAYS));
    for (const [k, v] of Object.entries(lifetime.done)) {
        if (k < old && Array.isArray(v)) { lifetime.done[k] = v.filter((id) => !open.has(id)).length; changed = true; }
    }
    if (changed) { saveLifetime(); pushSettings(); }
}

function lifeFocusMs() {
    lifeTakeArchive();
    let ms = lifetime.arch.ms;
    for (const [k, v] of Object.entries(totalsByDay())) if (k >= lifetime.arch.to) ms += v;
    return ms;
}

function lifeDoneCount() {
    const open = new Set(tasks.filter((t) => !t.done).map((t) => t.id));
    const ids = new Set();
    let n = 0;
    for (const v of Object.values(lifetime.done)) {
        if (typeof v === 'number') n += v;
        else v.forEach((id) => { if (!open.has(id)) ids.add(id); });
    }
    return n + ids.size;
}

// ---------- Sync (sync.js) ----------
function profilePayload() {
    lifeTakeArchive();
    return { profile, lifetime };
}

function applyRemoteProfile(data) {
    if (data.profile && isNewer(data.profile, profile)) {
        profile = cleanProfile(data.profile);
        store.set('profile', profile);
    }
    if (data.lifetime) {
        const r = cleanLifetime(data.lifetime);
        if (r.arch.to > lifetime.arch.to || (r.arch.to === lifetime.arch.to && r.arch.ms > lifetime.arch.ms)) lifetime.arch = r.arch;
        const size = (v) => (typeof v === 'number' ? v : v.length);
        for (const [k, v] of Object.entries(r.done)) {
            const mine = lifetime.done[k];
            if (mine === undefined) lifetime.done[k] = v;
            else if (Array.isArray(mine) && Array.isArray(v)) v.forEach((id) => { if (!mine.includes(id)) mine.push(id); });
            else lifetime.done[k] = Math.max(size(mine), size(v));
        }
        saveLifetime();
    }
    renderAccountMenu();
}

// Sign out (auth.js): the next person who signs in on this device starts clean
function resetProfileData() {
    profile = cleanProfile(null);
    lifetime = cleanLifetime(null);
    store.set('profile', profile);
    saveLifetime();
}

// ---------- Who ----------
const pfMeta = () => (user && user.user_metadata) || {};
const googleName = () => {
    const m = pfMeta();
    const n = m.full_name || m.name || '';
    return n || (user && user.email ? user.email.split('@')[0] : '');
};
const googlePhoto = () => { const m = pfMeta(); return /^https:\/\//.test(m.avatar_url || m.picture || '') ? (m.avatar_url || m.picture) : ''; };
const displayName = () => profile.name || googleName();
const initialOf = (name) => (name ? [...name.trim()][0].toUpperCase() : '');

// A round picture: the Google photo, or the initial (also when the photo does not load)
function fillAvatar(el, photo, name) {
    el.replaceChildren();
    const letter = makeEl('span', 'pf-initial', initialOf(name));
    if (photo) {
        const img = makeEl('img');
        img.alt = '';
        img.referrerPolicy = 'no-referrer';
        img.src = photo;
        img.addEventListener('error', () => { img.remove(); letter.hidden = false; });
        letter.hidden = true;
        el.append(img);
    }
    el.append(letter);
}

// ---------- The pop-up ----------
const avatarBtn = $('avatar-btn');
const accountMenu = $('account-menu');
const avatarImg = $('avatar-img');
const pfOut = $('pf-out');
const pfCard = $('pf-card');
const pfForm = $('pf-form');
const pfNameInput = $('pf-name-input');
const pfHours = $('pf-hours');
const pfPhotoBtns = document.querySelectorAll('[data-pf-photo]');
const pfDim = makeEl('div', 'pf-dim');
pfDim.hidden = true;
pfDim.setAttribute('aria-hidden', 'true');
document.body.append(pfDim);

let pfEditing = false;
let pfDraftPhoto = 'google';
let pfDraftBanner = 'accent';

$('pf-coffee').href = SUPPORT_URL;
$('sp-support').href = SUPPORT_URL;   // Settings › Account (settings.js)

// A banner element shows a gradient (data-banner; the accent one has none) or a background's poster
function fillBanner(el, banner) {
    const bg = /^bg:/.test(banner) && AES_VIDEOS[banner.slice(3)];
    if (banner === 'accent' || bg) el.removeAttribute('data-banner'); else el.dataset.banner = banner;
    el.style.background = bg ? `#05050a url("${bg.poster}") center / cover no-repeat` : '';
}

// The name of a background, from its card in Settings › Appearance
const pfSceneName = (k) => {
    const n = document.querySelector(`[data-anim-scene="${k}"] .set-tile-name`);
    return n ? n.textContent.trim() : k;
};

function buildBannerPicker() {
    const tile = (key, name) => {
        const b = makeEl('button', 'pf-bn');
        b.type = 'button';
        b.dataset.pfBanner = key;
        const sw = makeEl('span', 'pf-bn-sw pf-banner');
        fillBanner(sw, key);
        b.append(sw, makeEl('span', 'pf-bn-name', name));
        return b;
    };
    $('pf-banners').replaceChildren(...PF_GRADIENTS.map(([k, n]) => tile(k, n)));
    $('pf-bg-banners').replaceChildren(...pfBgScenes().map((k) => tile(`bg:${k}`, pfSceneName(k))));
}
buildBannerPicker();

function renderBannerChoice() {
    document.querySelectorAll('[data-pf-banner]').forEach((b) => {
        const on = b.dataset.pfBanner === pfDraftBanner;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
    });
    fillBanner($('pf-form-banner'), pfDraftBanner);   // the top of the pop-up previews it right away
}

pfForm.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pf-banner]');
    if (!b) return;
    pfDraftBanner = b.dataset.pfBanner;
    renderBannerChoice();
});

document.querySelectorAll('.pf-icon').forEach((s) => s.insertAdjacentHTML('beforeend', HOME_ICONS[s.dataset.icon]));   // fixed markup

function renderPfStats() {
    const ms = lifeFocusMs();
    $('pf-focus').textContent = ms >= HOUR_MS ? `${Math.floor(ms / HOUR_MS)}h` : fmtDuration(ms);
    $('pf-streak').textContent = String(homeStreak(totalsByDay()));
    $('pf-done').textContent = String(lifeDoneCount());
}

function renderAccountMenu() {
    const email = user ? (user.email || '') : '';
    const name = user ? displayName() : '';
    const photo = user && profile.photo === 'google' ? googlePhoto() : '';

    // The avatar: "Sign in" before, the photo or the initial after
    avatarBtn.classList.toggle('signed', !!user);
    $('avatar-initial').textContent = user ? initialOf(name || email) : '';
    if (photo && avatarImg.getAttribute('src') !== photo) avatarImg.src = photo;
    avatarImg.hidden = !photo || avatarImg.dataset.failed === photo;
    avatarBtn.classList.toggle('has-photo', !avatarImg.hidden);
    avatarBtn.title = user ? `Profile: ${name}` : 'Sign in';
    avatarBtn.setAttribute('aria-label', user ? `Profile: ${name}, ${email}` : 'Sign in');
    accountMenu.setAttribute('aria-label', user ? 'Profile' : 'Sign in');

    pfOut.hidden = !!user;
    pfCard.hidden = !user || pfEditing;
    pfForm.hidden = !user || !pfEditing;
    $('am-signin').hidden = !!user;
    $('am-signout').hidden = !user;
    $('am-sync').hidden = !user;
    if (!user) return;

    fillBanner($('pf-banner'), profile.banner);
    $('pf-name').textContent = name;
    $('pf-name').title = name;
    $('am-who').textContent = email;
    fillAvatar($('pf-avatar'), photo, name || email);
    $('am-status').textContent = syncStatus.textContent;
    $('am-pill').dataset.state = syncStatus.parentElement.dataset.state || 'off';
    $('am-when').textContent = $('sync-when').textContent;
    if (!accountMenu.hidden) renderPfStats();
}
avatarImg.addEventListener('error', () => {
    avatarImg.dataset.failed = avatarImg.getAttribute('src');
    avatarImg.hidden = true;
    avatarBtn.classList.remove('has-photo');
});

const pfVisible = (el) => !!el && el.offsetParent !== null;
const pfFirst = () => [...accountMenu.querySelectorAll('button, input')].find((b) => !b.disabled && pfVisible(b));

let pfTick = null;
function setAccountMenu(open) {
    if (open === !accountMenu.hidden) return;
    pfEditing = false;
    accountMenu.hidden = !open;
    pfDim.hidden = !open;
    document.body.classList.toggle('pf-shown', open);
    avatarBtn.setAttribute('aria-expanded', String(open));
    clearInterval(pfTick);
    if (open) {
        renderAccountMenu();
        pfTick = setInterval(() => { if (user && !pfEditing) renderPfStats(); }, 5000);   // focus time grows while the timer runs
        const first = pfFirst();
        if (first) first.focus();
    }
}

function closeAccountMenu() {
    setAccountMenu(false);
    avatarBtn.focus();   // keyboard use stays easy
}

// ---------- Edit profile ----------
function renderPhotoChoice() {
    const hasPhoto = !!googlePhoto();
    pfPhotoBtns.forEach((b) => {
        const on = b.dataset.pfPhoto === pfDraftPhoto;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
        if (b.dataset.pfPhoto === 'google') { b.disabled = !hasPhoto; b.title = hasPhoto ? '' : 'Your Google account has no photo'; }
    });
    fillAvatar($('pf-form-avatar'), pfDraftPhoto === 'google' ? googlePhoto() : '', pfNameInput.value.trim() || googleName());
}

function openEdit() {
    pfEditing = true;
    pfDraftPhoto = googlePhoto() ? profile.photo : 'initial';
    pfNameInput.value = displayName();
    pfNameInput.placeholder = googleName();
    pfHours.checked = profile.hours;
    pfDraftBanner = profile.banner;
    renderAccountMenu();
    renderPhotoChoice();
    renderBannerChoice();
    pfNameInput.focus();
}

function closeEdit() {
    pfEditing = false;
    renderAccountMenu();
    const back = pfVisible($('pf-edit')) ? $('pf-edit') : $('pf-edit-row');
    back.focus();
}

pfPhotoBtns.forEach((b) => b.addEventListener('click', () => { pfDraftPhoto = b.dataset.pfPhoto; renderPhotoChoice(); }));
pfNameInput.addEventListener('input', renderPhotoChoice);
pfForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = pfNameInput.value.trim().slice(0, 40);
    // The Google name typed back means "no display name of my own"
    profile = cleanProfile({ name: name === googleName() ? '' : name, photo: pfDraftPhoto, hours: pfHours.checked, banner: pfDraftBanner, at: Date.now() });
    store.set('profile', profile);
    pushSettings();
    closeEdit();
});
$('pf-cancel').addEventListener('click', closeEdit);
$('pf-x').addEventListener('click', closeEdit);

// ---------- Buttons ----------
avatarBtn.addEventListener('click', () => setAccountMenu(accountMenu.hidden));
$('am-signin').addEventListener('click', () => googleBtn.click());
$('am-signout').addEventListener('click', () => { setAccountMenu(false); signoutBtn.click(); });
$('pf-edit').addEventListener('click', openEdit);
$('pf-edit-row').addEventListener('click', openEdit);
const pfGo = (tab) => { setAccountMenu(false); showTab(tab); };
$('pf-gear').addEventListener('click', () => pfGo('settings'));
$('pf-settings').addEventListener('click', () => pfGo('settings'));
$('pf-open').addEventListener('click', () => pfGo('stats'));

// Outside tap closes (the avatar toggles it itself)
document.addEventListener('pointerdown', (e) => {
    if (accountMenu.hidden || e.target.closest('#account-menu, #avatar-btn')) return;
    setAccountMenu(false);
});
pfDim.addEventListener('pointerdown', (e) => e.preventDefault());   // the tap that closes does not reach the page

// Esc: from Edit profile back to the card first, then closed (before any other use of the key)
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || accountMenu.hidden) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (pfEditing) closeEdit(); else closeAccountMenu();
}, true);

// Other tabs of this browser: the same profile
window.addEventListener('storage', (e) => {
    if (e.storageArea === localStorage && (e.key === 'profile' || e.key === 'lifetime')) {
        if (e.key === 'profile') profile = cleanProfile(store.get('profile', null));
        else lifetime = cleanLifetime(store.get('lifetime', null));
        renderAccountMenu();
    }
});

renderAccountMenu();
