// Clockus — service worker: the app opens without a connection.
// Registered by js/pwa.js with scope /app, so it controls only the app page (not the landing pages).
//
// After a deploy that changes cached files without changing their address (icons, the manifest),
// raise CACHE_VERSION. Pages and the versioned CSS/JS (?v=) are refreshed anyway:
// - the app page is fetched from the network first; the cached copy is only for offline,
// - CSS and JS carry ?v= in their address, so a new version is a new file in the cache.
// Only this site's own files are handled: Supabase, the Google sign-in and GoatCounter go straight to the network.

const CACHE_VERSION = 'v12';   // v12: no Google Fonts or CDN, every file from this site
const CACHE = `clockus-${CACHE_VERSION}`;            // the app shell, filled at install
const RUNTIME = `clockus-runtime-${CACHE_VERSION}`;  // files met later
const VIDEOS = 'clockus-videos';                     // background videos once seen; kept across versions
const APP_PAGE = '/app';

const STATIC_FILES = [
    '/manifest.json',
    '/icon-192.png',
    '/icon-512.png',
    '/icon-maskable-512.png',
    '/apple-touch-icon.png',
    '/favicon.svg',
    '/favicon.ico',
    '/fonts/sora-latin-ext.woff2',   // the latin file is preloaded by the page, so it is found there
    '/js/vendor/supabase.min.js?v=2.45.4'   // loaded by sync.js only when signed in
];

// ---------- Install: the page, every CSS/JS file it loads, icons, fonts ----------
self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        const res = await fetch(APP_PAGE, { cache: 'reload' });
        if (!res.ok) throw new Error(`App page: HTTP ${res.status}`);
        const html = await res.clone().text();
        await cache.put(APP_PAGE, res);

        // The files the page loads, read from the page itself, so this list never goes out of date
        const local = new Set(STATIC_FILES);
        for (const m of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)) {
            const url = new URL(m[1], self.location.origin + APP_PAGE);
            if (url.origin === self.location.origin) {
                if (/\.(css|js|woff2)$/.test(url.pathname)) local.add(url.pathname + url.search);
            }
        }
        await cache.addAll([...local]);
        await self.skipWaiting();   // take over at once: nobody stays on the old version
    })());
});

// ---------- Activate: remove old versions, control open pages ----------
self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keep = new Set([CACHE, RUNTIME, VIDEOS]);
        const names = await caches.keys();
        await Promise.all(names.filter((n) => n.startsWith('clockus-') && !keep.has(n)).map((n) => caches.delete(n)));
        await self.clients.claim();
    })());
});

// ---------- Fetch ----------
self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;
    const url = new URL(req.url);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
    if (url.origin !== self.location.origin) return;   // Supabase, Google sign-in, GoatCounter: straight to the network

    if (req.mode === 'navigate') { event.respondWith(appPage(req)); return; }
    if (/\.mp4$/.test(url.pathname)) { event.respondWith(video(req)); return; }
    if (url.pathname === '/themes/creators.json') { event.respondWith(networkFirst(req)); return; }
    event.respondWith(cacheFirst(req));
});

// The app page: newest from the network; the cached copy when offline
async function appPage(req) {
    try {
        const res = await fetch(req);
        if (res.ok) (await caches.open(CACHE)).put(APP_PAGE, res.clone());
        return res;
    } catch (err) {
        const cached = await caches.match(APP_PAGE);
        if (cached) return cached;
        throw err;
    }
}

// The list of creator themes: a new code works at once; the last copy when offline
async function networkFirst(req) {
    const cache = await caches.open(RUNTIME);
    try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
    } catch (err) {
        const cached = await cache.match(req);
        if (cached) return cached;
        throw err;
    }
}

async function cacheFirst(req) {
    const cached = await caches.match(req);
    if (cached) return cached;
    const res = await fetch(req);
    if (res.ok && res.status === 200) (await caches.open(RUNTIME)).put(req, res.clone());
    return res;
}

// Background videos: fetched whole the first time one is chosen (the poster shows meanwhile), then served from the
// cache, also offline. The <video> asks for byte ranges, so the answer is cut to the range it asked for.
// shortcut: every video seen stays cached (about 20 MB for all ten), add a limit if the list grows a lot
async function video(req) {
    const cache = await caches.open(VIDEOS);
    const key = new URL(req.url).pathname;
    let res = await cache.match(key);
    if (!res) {
        try {
            res = await fetch(key);
        } catch {
            return fetch(req);
        }
        if (res.status !== 200) return res;
        await cache.put(key, res.clone());
    }
    const blob = await res.blob();
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
    if (!m) return new Response(blob, { headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(blob.size), 'Accept-Ranges': 'bytes' } });
    const start = m[1] ? Number(m[1]) : Math.max(0, blob.size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), blob.size - 1) : blob.size - 1;
    if (start >= blob.size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${blob.size}` } });
    return new Response(blob.slice(start, end + 1), {
        status: 206,
        headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${blob.size}`, 'Accept-Ranges': 'bytes' }
    });
}
