// Pocket Pals service worker: makes the game open fast (especially on phones) and lets the installed app open offline.
//  - Pictures, sprites and icons (assets/): kept on the device and served from there.
//  - Game code with a version in its name (js/…?v=55, css/…?v=55): kept and served from the device. A new
//    version has a new name, so updates still arrive. Only the newest copy of each file is kept.
//  - The page itself (index.html, admin.html): asked from the site first (so updates show up), but after
//    a few seconds without an answer the saved copy is used, so a slow connection can't keep the game shut.
//    With no saved copy at all (never opened before), offline.html explains what's going on.
//  - The sign-in library (www.gstatic.com/firebasejs/<version>/…): versioned, so kept on the device too.
//  - Everything else on other websites (sign-in itself, the database, cries): never touched.
// The player's save lives in the page's own storage (localStorage, and online in the database), never in these
// caches, so installing, updating or clearing the service worker can't touch it.
const ASSETS = 'pp-assets-v1';
const CODE = 'pp-code-v2';
const PAGES = 'pp-pages-v2';
const MAX_ASSETS = 4000;                                     // pictures kept on the device (oldest go first)

// on install: keep the page, the offline page, the icons and the game code the page uses, so the installed app
// can open offline right away. Anything that fails to download is simply fetched later; installing never fails.
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const pages = await caches.open(PAGES), code = await caches.open(CODE), assets = await caches.open(ASSETS);
    const get = u => fetch(u, { cache: 'no-cache' }).then(r => (r.ok ? r : Promise.reject(r)));
    let html = '';
    await Promise.allSettled([
      get('./index.html').then(async r => { html = await r.clone().text(); await pages.put('./index.html', r.clone()); await pages.put('./', r); }),
      get('./offline.html').then(r => pages.put('./offline.html', r)),
      get('./manifest.webmanifest').then(r => pages.put('./manifest.webmanifest', r)),
      ...['icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'icon-32.png', 'icon.svg'].map(f => get('./assets/icons/' + f).then(r => assets.put('./assets/icons/' + f, r))),
    ]);
    const urls = [...new Set([...html.matchAll(/(?:src|href)="([^"]+\?v=\d+)"/g)].map(m => m[1]))];
    await Promise.allSettled(urls.map(u => code.match(u).then(hit => hit || get(u).then(r => code.put(u, r)))));
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => ![ASSETS, CODE, PAGES].includes(k)).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

const keep = (cache, req, res) => {
  // opaque = a cross-site script loaded without CORS (the sign-in library); only that is allowed to be kept unseen
  if (res && (res.ok || (res.type === 'opaque' && new URL(req.url).origin === 'https://www.gstatic.com'))) {
    const copy = res.clone();
    caches.open(cache).then(c => c.put(req, copy).then(() => tidy(c, cache, req))).catch(() => {});
  }
  return res;
};
/** keep the device's storage in check: only the newest version of each code file, and a cap on pictures */
function tidy(c, cache, req) {
  if (cache === CODE && new URL(req.url).origin === self.location.origin) {
    const path = new URL(req.url).pathname;
    return c.keys().then(keys => Promise.all(keys.filter(k => k.url !== req.url && new URL(k.url).pathname === path).map(k => c.delete(k))));
  }
  if (cache === ASSETS && Math.random() < .05) {               // now and then is enough
    return c.keys().then(keys => Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_ASSETS)).map(k => c.delete(k))));
  }
}
function cacheFirst(cache, req, ignoreSearch) {
  return caches.open(cache).then(c => c.match(req, { ignoreSearch })).then(hit => hit || fetch(req).then(res => keep(cache, req, res)));
}
function networkFirst(req, wait) {
  return new Promise(resolve => {
    let done = false;
    const fallback = () => caches.open(PAGES).then(c => c.match(req, { ignoreSearch: true })
      .then(hit => hit || (req.mode !== 'navigate' ? null
        : /\/(index\.html)?$/.test(new URL(req.url).pathname) ? c.match('./index.html').then(h => h || c.match('./offline.html'))
        : c.match('./offline.html'))));
    const timer = setTimeout(() => fallback().then(hit => { if (hit && !done) { done = true; resolve(hit); } }), wait);
    fetch(req).then(res => { keep(PAGES, req, res); if (!done) { done = true; clearTimeout(timer); resolve(res); } })
      .catch(() => fallback().then(hit => { if (!done) { done = true; clearTimeout(timer); resolve(hit || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } })); } }));
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  // the sign-in library: a versioned URL never changes, so the device copy is always right
  if (url.origin === 'https://www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) return e.respondWith(cacheFirst(CODE, req, false));
  if (url.origin !== self.location.origin) return;
  if (url.searchParams.has('check')) return;                       // the update check always asks the site
  if (url.pathname.includes('/assets/')) return e.respondWith(cacheFirst(ASSETS, req, true));
  if (/\.(js|css)$/.test(url.pathname) && url.searchParams.has('v')) return e.respondWith(cacheFirst(CODE, req, false));
  e.respondWith(networkFirst(req, req.mode === 'navigate' ? 3000 : 5000));
});
