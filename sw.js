/* keeps only the app's own files for offline use; family data is cached by Firestore and cleared at sign-out */
const C = 'ilan-1', AI = 'ilan-ai';
/* the files of the picture editor are large and never change under the same address, so they are downloaded once */
const once = async q => {
  const c = await caches.open(AI).catch(() => null), h = await c?.match(q); if (h) return h;
  const r = await fetch(q);
  if (r.ok && c) { const k = r.clone(), p = new URL(q.url); (async () => { for (const o of await c.keys()) { const u = new URL(o.url); if (u.pathname === p.pathname && u.search !== p.search) await c.delete(o); } await c.put(q, k); })().catch(() => {}); }
  return r;
};
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C && x !== AI).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.endsWith('.apk')) return;
  if (/\/ai\/[\w.-]+\.(bin|mjs)$/.test(u.pathname)) return e.respondWith(once(e.request));
  /* always ask the server whether a newer version exists */
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const c = r.clone(); caches.open(C).then(x => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match('./') : null) || Response.error())));
});
