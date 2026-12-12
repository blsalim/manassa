// المنصة — Service Worker: بيخزّن الواجهة للعمل بدون نت، وبيستقبل الإشعارات.
const V = 'manassa-v10';
const SHELL = ['./', 'index.html', 'styles.css?v=10', 'config.js?v=10', 'data.js?v=10', 'occasions.js?v=10', 'app.js?v=10', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/badge.png',
  'fonts/ibm-plex-sans-arabic-arabic-400-normal.woff2', 'fonts/ibm-plex-sans-arabic-arabic-500-normal.woff2', 'fonts/ibm-plex-sans-arabic-arabic-600-normal.woff2',
  'fonts/ibm-plex-sans-arabic-arabic-700-normal.woff2', 'fonts/ibm-plex-sans-arabic-latin-400-normal.woff2', 'fonts/ibm-plex-sans-arabic-latin-500-normal.woff2',
  'fonts/ibm-plex-sans-arabic-latin-600-normal.woff2', 'fonts/ibm-plex-sans-arabic-latin-700-normal.woff2',
  'fonts/readex-pro-arabic-wght-normal.woff2', 'fonts/readex-pro-latin-wght-normal.woff2', 'fonts/ibm-plex-mono-latin-500-normal.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api')) return;
  // الشبكة أولاً للصفحة والكود (تحديث فوري)، والكاش احتياط؛ الخطوط والصور من الكاش أولاً
  if (/\.(woff2|png)$/.test(u.pathname)) { e.respondWith(caches.match(e.request).then(r => r || fetch(e.request))); return; }
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: false }).then(r => r || caches.match('index.html'))));
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch (x) { d = { title: 'المنصة', body: e.data && e.data.text() }; }
  e.waitUntil((async () => {
    await self.registration.showNotification(d.title || 'المنصة', { body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/badge.png', tag: d.tag, dir: 'rtl', lang: 'ar', data: { url: d.url || './#/home' } });
    if (self.navigator && navigator.setAppBadge && d.badge) navigator.setAppBadge(d.badge).catch(() => {});
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const url = (e.notification.data && e.notification.data.url) || './#/home';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    for (const c of cs) { if ('focus' in c) { c.postMessage({ url }); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
