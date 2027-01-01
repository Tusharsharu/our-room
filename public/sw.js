// Keeps one small page in the browser, so there is something to do while a sleeping free host starts up.
const CACHE = 'our-room-wait-2', KEEP = ['/wait.html', '/wait.js', '/img/bg-night.jpg', '/fonts/inter.woff2', '/icon.svg'];
let ready = 0; // until when the server is known to be up
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(KEEP.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith('our-room-wait-') && x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('message', (e) => { if (e.data === 'ready') ready = Date.now() + 60e3; });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (u.origin !== location.origin || e.request.method !== 'GET') return;
  if (KEEP.includes(u.pathname)) return e.respondWith(caches.match(u.pathname).then((r) => r || fetch(e.request)));
  if (e.request.mode !== 'navigate' || !(u.pathname === '/' || /^\/r\/[a-z0-9]{10}$/.test(u.pathname))) return;
  if (Date.now() < ready) return e.respondWith(fetch(e.request).catch(async () => (await caches.match('/wait.html')) || Response.error()));
  // our own server marks its pages; anything else, or silence, means it is still starting
  const real = fetch(e.request).then((r) => (r.headers.has('x-our-room') ? r : null)).catch(() => null);
  e.respondWith(Promise.race([real, new Promise((ok) => setTimeout(ok, 3000, null))]).then(async (r) => r || (await caches.match('/wait.html')) || fetch(e.request)));
});
