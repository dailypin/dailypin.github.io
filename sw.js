// Daily pin service worker: only shows notifications (the daily reminder and 1v1 matches). It doesn't cache anything.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Daily pin', {
    body: d.body || "Today's pin is waiting. You've got one shot.",
    icon: 'icon-192.png',
    badge: 'badge-96.png',
    tag: d.tag || 'daily-pin',
    renotify: !!d.tag,
    data: { url: d.url || './' }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(wins => {
    for (const w of wins) if (w.url.startsWith(self.registration.scope) && 'focus' in w) {
      if (/[?&]match=/.test(url)) w.postMessage({ open: url });
      return w.focus();
    }
    return clients.openWindow(url);
  }));
});
