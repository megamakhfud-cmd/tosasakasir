// Service worker: menyimpan file aplikasi di HP agar bisa dibuka tanpa internet.
const VERSION = 'notajadi-v49';
const FILES = ['./', 'index.html', 'style.css', 'db.js', 'core.js', 'laporan.js', 'tren.js', 'nota.js', 'opname.js', 'aman.js', 'qr.js', 'qris.js', 'kasbon.js', 'retur.js', 'beli.js', 'kelola.js', 'label.js', 'ekspor.js', 'pilih.js', 'struk.js', 'biaya.js', 'rugi.js', 'wa.js', 'titip.js', 'lisensi.js', 'starter.js', 'app.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache dulu; kalau belum ada baru ke internet. Versi baru diambil di latar belakang.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      const net = fetch(req).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
