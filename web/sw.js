// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v70';
var SHELL = ['./', 'index.html', 'styles.css?v=70', 'app.js?v=70', 'diagram.js?v=70', 'visning.js?v=70', 'stapel.js?v=70', 'stapel.css?v=70', 'kort.js?v=70', 'analys.js?v=70', 'oversikt.js?v=70', 'smart.js?v=70', 'kamfolj.js?v=70', 'luft.js?v=70', 'nyheter.js?v=70', 'regler.js?v=70', 'recept.js?v=70', 'insikt.js?v=70', 'logga.js?v=70', 'tema.js?v=70', 'icons/logo-anim.svg?v=2', 'admin.js?v=70', 'mobil.js?v=70', 'mobil-visning.html', 'mobil-visning.js?v=70', 'mobil-visning.css?v=70', 'ekonomi.html', 'svepmeny.js?v=70', 'avdelningar.js?v=70', 'ekonomi.js?v=70', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=70', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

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
