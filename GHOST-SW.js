/* GHOST-SW.js — Service Worker کنسول روح (مستقل) — ghost-v1.4.0 */
'use strict';
const CACHE = 'ghost-console-v1.4.0';   // 🔧 v1.4.0: هماهنگ با GHOST_VER   // 🔧 v1.3.0: هماهنگ با GHOST_VER   // 🔧 v1.2.0: هماهنگ با GHOST_VER   // 🔧 v1.1.1: هماهنگ با GHOST_VER   // 🔧 v1.1.0: هماهنگ با GHOST_VER
const PRE = [
  './GHOST-CONSOLE.html',
  './GHOST-MANIFEST.json',
  './GHOST-ICON-192.png',
  './GHOST-ICON-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) =>
    Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET') return;                        // فقط GET کش می‌شود
  const u = new URL(r.url);
  if (u.origin !== location.origin) {
    // درخواست‌های سرور (REST/Auth/Realtime) هرگز کش نشوند — دادهٔ زنده است
    if (/supabase\.co/.test(u.hostname)) return;
    return;                                              // بقیهٔ دامنه‌ها: شبکه
  }
  // پوستهٔ خود برنامه: کش-اول + به‌روزرسانی پس‌زمینه
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(r, { ignoreSearch: true });
      const net = fetch(r).then((res) => { if (res && res.ok) c.put(r, res.clone()); return res; })
        .catch(() => hit);
      return hit || net;
    })
  );
});
