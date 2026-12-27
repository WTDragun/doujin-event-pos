'use strict';

const PREFIX = 'doujin-pos-shell-';
const VERSION = '1.6.6';
const CACHE = PREFIX + VERSION;
const SHELL = [
  './index.html', './manifest.json', './styles.css?v=' + VERSION, './app.js?v=' + VERSION,
  './assets/blue-archive-students.js?v=' + VERSION,
  './assets/lucide.min.js', './assets/icon-192.png', './assets/icon-512.png',
  './assets/moonlit.webp', './assets/astral.webp', './assets/stand.webp', './assets/bundle.webp',
];
const cachedPaths = new Set(SHELL.map((path) => new URL(path, self.registration.scope).href));

async function installShell() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL.map((path) => new Request(path, { cache: 'reload' })));
  const index = await (await cache.match('./index.html')).text();
  if (['app.js', 'styles.css', 'assets/blue-archive-students.js'].some((path) => !index.includes(path + '?v=' + VERSION + '"'))) {
    throw new Error('The deployed page does not match the offline shell version.');
  }
  await self.skipWaiting();
}

self.addEventListener('install', (event) => { event.waitUntil(installShell()); });
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('message', (event) => {
  if (event.data?.type === 'app-version') event.ports[0]?.postMessage({ version: VERSION });
});

async function loadAppPage(request) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(request, { cache: 'no-cache', signal: controller.signal });
    if (response.ok) return response;
  } catch { /* Try the installed version when the network is unavailable. */ }
  finally { clearTimeout(timeout); }
  const cache = await caches.open(CACHE);
  return (await cache.match('./index.html')) ?? Response.error();
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(loadAppPage(event.request));
  } else if (cachedPaths.has(event.request.url)) {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(event.request)).then((response) => response || fetch(event.request)));
  }
});
