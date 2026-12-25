// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v84';
var SHELL = ['./', 'index.html', 'styles.css?v=84', 'app.js?v=84', 'diagram.js?v=84', 'visning.js?v=84', 'stapel.js?v=84', 'stapel.css?v=84', 'kort.js?v=84', 'analys.js?v=84', 'oversikt.js?v=84', 'smart.js?v=84', 'kamfolj.js?v=84', 'luft.js?v=84', 'karusell.js?v=84', 'webbkam.js?v=84', 'nyheter.js?v=84', 'regler.js?v=84', 'recept.js?v=84', 'insikt.js?v=84', 'ekokort.js?v=84', 'ekoflik.js?v=84', 'logga.js?v=84', 'tema.js?v=84', 'icons/logo-anim.svg?v=2', 'admin.js?v=84', 'mobil.js?v=84', 'mobil-visning.html', 'mobil-visning.js?v=84', 'mobil-visning.css?v=84', 'ekonomi.html', 'svepmeny.js?v=84', 'avdelningar.js?v=84', 'ekonomi.js?v=84', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=84', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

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
