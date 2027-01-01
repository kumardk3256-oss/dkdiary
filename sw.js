// Keeps the whole app on the device so it opens and saves without internet.
// Change VERSION whenever you change any file, so installed copies update.
const VERSION = 'dk-3';
const FILES = ['./', 'index.html', 'style.css', 'manifest.webmanifest',
  ...['app', 'config', 'dates', 'merge', 'db', 'drive', 'tags', 'speech', 'reminders', 'export', 'insights', 'lock'].map(f => `js/${f}.js`),
  ...['mukta-latin-400', 'mukta-latin-600', 'mukta-devanagari-400', 'mukta-devanagari-600', 'rozha-one-latin-400'].map(f => `fonts/${f}-normal.woff2`),
  ...['exceljs', 'docx', 'jspdf.umd', 'jspdf.plugin.autotable'].map(f => `vendor/${f}.min.js`),
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/badge.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^(roz|dk)-/.test(k) && k !== VERSION).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener('message', e => { if (e.data === 'update') skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async c =>
    await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }) || fetch(e.request)));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    if (ws[0]) { ws[0].postMessage('tasks'); return ws[0].focus(); }
    return clients.openWindow('./?tab=tasks');
  }));
});
