// Clockus — the animated backgrounds (the Animated theme's videos) and Dim; the Clean mode pill on Focus
// Loaded as a classic script (shared global scope). Load order is set in app.html (after clean-mode.js).
//
// Aesthetic mode is gone (board "Flow mode, and goodbye Aesthetic mode"): Clean mode on the Animated theme shows the
// video with only the digits and the line (app.css). Its saved choices stay where they were, so nobody loses them:
// the background and Dim in the device-only key `aesthetic`.

// ---------- Settings (this device only) ----------
const AES_SCENES = ['autumn', 'winter', 'cherry-grove', 'rainy-garden', 'samurai', 'lofi-coffee'];
// Backgrounds that are a looping video; the picture is the poster and the still image when Animations is off
const AES_VIDEOS = {
    autumn: { src: 'backgrounds/autumn.mp4', poster: 'backgrounds/autumn.jpg' },
    winter: { src: 'backgrounds/winter.mp4', poster: 'backgrounds/winter.jpg' },
    'cherry-grove': { src: 'backgrounds/cherry-grove.mp4', poster: 'backgrounds/cherry-grove.jpg' },
    'rainy-garden': { src: 'backgrounds/rainy-garden.mp4', poster: 'backgrounds/rainy-garden.jpg' },
    samurai: { src: 'backgrounds/samurai.mp4', poster: 'backgrounds/samurai.jpg' },
    'lofi-coffee': { src: 'backgrounds/lofi-coffee.mp4', poster: 'backgrounds/lofi-coffee.jpg' }
};
// Christmas Specials (Settings › Appearance, under Animated background), in this order. Their videos are not on the
// site yet: a card stays disabled until its name is in AES_XMAS_READY. To add one, put backgrounds/<name>.mp4 and
// backgrounds/<name>.jpg in site/ (compressed like the others), then add the name below. Nothing else to change.
const AES_XMAS = ['christmas', 'minecraft-fireplace', 'adventure-time', 'forest-snowfall', 'winter-evening', 'northern-landscape'];
const AES_XMAS_READY = ['christmas', 'minecraft-fireplace', 'adventure-time', 'forest-snowfall', 'winter-evening', 'northern-landscape'];
AES_XMAS_READY.filter((k) => AES_XMAS.includes(k)).forEach((k) => {
    AES_SCENES.push(k);
    AES_VIDEOS[k] = { src: `backgrounds/${k}.mp4`, poster: `backgrounds/${k}.jpg` };
});
// The still picture of a Christmas background comes from its .jpg (the first five have theirs in app.css)
function aesPicture(el, scene) {
    el.style.background = AES_XMAS.includes(scene) && AES_VIDEOS[scene]
        ? `#05050a url("${AES_VIDEOS[scene].poster}") center / cover no-repeat` : '';
}
const AES_DEFAULTS = { scene: 'autumn', dim: 40 };

function cleanAesthetic(a) {
    const x = Object.assign({}, AES_DEFAULTS, a && typeof a === 'object' ? a : {});
    if (!AES_SCENES.includes(x.scene)) x.scene = AES_DEFAULTS.scene;
    delete x.minimise;   // the widget's setting, gone with it
    x.dim = Math.round(clamp(x.dim, 0, 100) / 5) * 5;
    return x;
}

let aesthetic = cleanAesthetic(store.get('aesthetic', null));
// First visit (see appearance.js): the Animated theme starts with the Samurai background
if (window.clockusFirstVisit && !store.get('aesthetic', null)) {
    aesthetic.scene = 'samurai';
    store.set('aesthetic', aesthetic);
}

const cleanPill = $('clean-pill');
const aesDimRange = $('aes-dim');

// Dim (Settings › Appearance, under the animated backgrounds): the dark layer over the video in Clean mode (app.css
// reads --aes-dim, 0 to 0.8)
function setAesDim(dim) {
    document.documentElement.style.setProperty('--aes-dim', String((dim / 100) * 0.8));
}

function renderAestheticSettings() {
    setRange(aesDimRange, aesthetic.dim, 100);
    aesDimRange.setAttribute('aria-valuetext', `${aesthetic.dim}%`);
    setAesDim(aesthetic.dim);
    if (typeof syncThemeBg === 'function') syncThemeBg();
}

function changeAesthetic(key, value) {
    aesthetic[key] = value;
    aesthetic = cleanAesthetic(aesthetic);
    store.set('aesthetic', aesthetic);
    renderAestheticSettings();
}

aesDimRange.addEventListener('input', () => {
    aesDimRange.style.setProperty('--pct', `${aesDimRange.value}%`);
    setAesDim(Number(aesDimRange.value));   // live preview
});
aesDimRange.addEventListener('change', () => changeAesthetic('dim', Number(aesDimRange.value)));

cleanPill.addEventListener('click', () => setClean(!document.body.classList.contains('clean')));

renderAestheticSettings();
