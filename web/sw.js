// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v74';
var SHELL = ['./', 'index.html', 'styles.css?v=74', 'app.js?v=74', 'diagram.js?v=74', 'visning.js?v=74', 'stapel.js?v=74', 'stapel.css?v=74', 'kort.js?v=74', 'analys.js?v=74', 'oversikt.js?v=74', 'smart.js?v=74', 'kamfolj.js?v=74', 'luft.js?v=74', 'nyheter.js?v=74', 'regler.js?v=74', 'recept.js?v=74', 'insikt.js?v=74', 'ekokort.js?v=74', 'ekoflik.js?v=74', 'logga.js?v=74', 'tema.js?v=74', 'icons/logo-anim.svg?v=2', 'admin.js?v=74', 'mobil.js?v=74', 'mobil-visning.html', 'mobil-visning.js?v=74', 'mobil-visning.css?v=74', 'ekonomi.html', 'svepmeny.js?v=74', 'avdelningar.js?v=74', 'ekonomi.js?v=74', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=74', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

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
