'use strict';

const PREFIX = 'doujin-pos-shell-';
const CACHE = PREFIX + '10';
const SHELL = [
  './index.html', './manifest.json', './styles.css', './app.js',
  './assets/lucide.min.js', './assets/icon-192.png', './assets/icon-512.png',
  './assets/moonlit.webp', './assets/astral.webp', './assets/stand.webp', './assets/bundle.webp',
];
const cachedPaths = new Set(SHELL.map((path) => new URL(path, self.registration.scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll(SHELL.map((path) => new Request(path, { cache: 'reload' })))
  ).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key))
  )).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (!url.href.startsWith(self.registration.scope)) return;
  url.search = '';
  if (event.request.mode === 'navigate') {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match('./index.html')).then((response) => response || fetch(event.request)));
  } else if (cachedPaths.has(url.href)) {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(url.href)).then((response) => response || fetch(event.request)));
  }
});
