const CACHE_NAME = 'mech-toeic-pwa-v2';

const CORE_ASSETS = [
  './',
  './index.html',
  './app.js',
  './vocab.json',
  './manifest.json',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

const CDN_ASSETS = [
  'https://cdn.tailwindcss.com'
];

// Cài đặt Service Worker & lưu cache toàn bộ tài nguyên cốt lõi
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(CORE_ASSETS);
      // Cache thêm Tailwind CDN để dùng mượt ngay cả khi bật Chế độ máy bay trên iPhone
      for (const url of CDN_ASSETS) {
        try {
          const req = new Request(url, { mode: 'no-cors' });
          const res = await fetch(req);
          await cache.put(req, res);
        } catch (err) {
          // Bỏ qua nếu lúc cài mạng chập chờn; sẽ tự cache ở sự kiện fetch
        }
      }
    })
  );
  self.skipWaiting();
});

// Dọn cache phiên bản cũ khi cập nhật
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

// Chiến lược Stale-While-Revalidate: ưu tiên phản hồi tức thì từ Cache (hỗ trợ Offline 100%)
// đồng thời âm thầm làm mới cache khi có mạng.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith('http')) {
    return;
  }

  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      const networkFetch = fetch(request)
        .then((networkResponse) => {
          if (
            networkResponse &&
            (networkResponse.status === 200 || networkResponse.type === 'opaque')
          ) {
            const cloned = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, cloned));
          }
          return networkResponse;
        })
        .catch(() => null);

      if (cachedResponse) {
        return cachedResponse;
      }

      return networkFetch.then((res) => {
        if (res) return res;
        // Fallback cho điều hướng trang khi mất mạng hoàn toàn trên Safari iOS
        if (request.mode === 'navigate') {
          return caches.match('./index.html') || caches.match('./');
        }
        return new Response('Offline', { status: 503, statusText: 'Offline' });
      });
    })
  );
});
