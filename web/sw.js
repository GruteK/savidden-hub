// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v61';
var SHELL = ['./', 'index.html', 'styles.css?v=64', 'app.js?v=64', 'diagram.js?v=64', 'visning.js?v=64', 'kort.js?v=64', 'analys.js?v=64', 'oversikt.js?v=64', 'smart.js?v=64', 'kamfolj.js?v=64', 'luft.js?v=64', 'nyheter.js?v=64', 'regler.js?v=64', 'recept.js?v=64', 'insikt.js?v=64', 'logga.js?v=64', 'tema.js?v=64', 'icons/logo-anim.svg?v=2', 'admin.js?v=64', 'ekonomi.html', 'svepmeny.js?v=64', 'avdelningar.js?v=64', 'ekonomi.js?v=64', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=64', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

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
