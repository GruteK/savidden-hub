// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v71';
var SHELL = ['./', 'index.html', 'styles.css?v=71', 'app.js?v=71', 'diagram.js?v=71', 'visning.js?v=71', 'stapel.js?v=71', 'stapel.css?v=71', 'kort.js?v=71', 'analys.js?v=71', 'oversikt.js?v=71', 'smart.js?v=71', 'kamfolj.js?v=71', 'luft.js?v=71', 'nyheter.js?v=71', 'regler.js?v=71', 'recept.js?v=71', 'insikt.js?v=71', 'ekokort.js?v=71', 'ekoflik.js?v=71', 'logga.js?v=71', 'tema.js?v=71', 'icons/logo-anim.svg?v=2', 'admin.js?v=71', 'mobil.js?v=71', 'mobil-visning.html', 'mobil-visning.js?v=71', 'mobil-visning.css?v=71', 'ekonomi.html', 'svepmeny.js?v=71', 'avdelningar.js?v=71', 'ekonomi.js?v=71', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=71', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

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
