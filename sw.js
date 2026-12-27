const scope = self.registration.scope;
const cachePrefix = `memorez:${scope}:`;
const cacheName = `${cachePrefix}1.4.0`;
const files = [
  './', './index.html', './styles.css', './config.js', './manifest.webmanifest',
  './src/app.mjs', './src/domain.mjs', './src/db.mjs', './src/sync.mjs',
  './src/notes.mjs', './src/device-settings.mjs', './src/experience.mjs',
  './src/completion-sound.mjs', './src/motion.mjs', './assets/icon.svg',
  './assets/icon-192.png', './assets/icon-512.png', './assets/icon-maskable-512.png',
];
const urls = files.map(file => new URL(file, scope).href);
const resources = new Set(urls);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(urls.map(url => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(cachePrefix) && key !== cacheName)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !resources.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(request)) || fetch(request);
  })());
});
