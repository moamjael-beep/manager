const CACHE = 'yadavar-shell-v2.0.0';
const SHELL = [
  '/', '/index.html', '/css/app.css', '/icons.svg',
  '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png',
  '/fonts/Vazirmatn-Light.woff2', '/fonts/Vazirmatn-Regular.woff2', '/fonts/Vazirmatn-Medium.woff2',
  '/fonts/Vazirmatn-SemiBold.woff2', '/fonts/Vazirmatn-Bold.woff2', '/fonts/Vazirmatn-ExtraBold.woff2',
  '/js/app.js', '/js/api.js', '/js/store.js', '/js/utils.js', '/js/jalali.js', '/js/icons.js', '/js/ui.js',
  '/js/datepicker.js', '/js/voice.js', '/js/task-modal.js', '/js/accounting.js',
  '/js/pages/dashboard.js', '/js/pages/tasks.js', '/js/pages/calendar.js', '/js/pages/contacts.js',
  '/js/pages/accounting.js', '/js/pages/network.js', '/js/pages/backup.js', '/js/pages/settings.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // درخواست‌های API و جریان زنده هرگز کش نمی‌شوند
  if (url.pathname.startsWith('/api/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((cache) => cache.put('/index.html', copy)).catch(() => {});
        return res;
      }).catch(() => caches.match('/index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
