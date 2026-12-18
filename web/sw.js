// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v32';
var SHELL = ['./', 'index.html', 'styles.css?v=32', 'app.js?v=32', 'diagram.js?v=32', 'kort.js?v=32', 'analys.js?v=32', 'oversikt.js?v=32', 'smart.js?v=32', 'insikt.js?v=32', 'logga.js?v=32', 'tema.js?v=32', 'icons/logo-anim.svg?v=1', 'admin.js?v=32', 'ekonomi.html', 'svepmeny.js?v=32', 'avdelningar.js?v=32', 'ekonomi.js?v=32', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=32', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Nätet först så att en ny version alltid syns direkt; sparad kopia bara när nätet saknas (offline).
// Filerna laddas med ?v=N i index.html, så en gammal kopia kan aldrig blandas med ny HTML.
self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return fetch(e.request, { cache: 'no-cache' }).then(function (res) {
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }).catch(function () {
      return c.match(e.request).then(function (hit) { return hit || c.match('index.html'); });
    });
  }));
});
