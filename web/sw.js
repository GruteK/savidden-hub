// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v110';
var SHELL = ['./', 'index.html', 'styles.css?v=110', 'app.js?v=110', 'diagram.js?v=110', 'visning.js?v=110', 'stapel.js?v=110', 'stapel.css?v=110', 'kort.js?v=110', 'analys.js?v=110', 'oversikt.js?v=110', 'smart.js?v=110', 'kamfolj.js?v=110', 'luft.js?v=110', 'karusell.js?v=110', 'webbkam.js?v=110', 'nyheter.js?v=110', 'regler.js?v=110', 'recept.js?v=110', 'insikt.js?v=110', 'ekokort.js?v=110', 'ekoflik.js?v=110', 'logga.js?v=110', 'tema.js?v=110', 'icons/logo-anim.svg?v=2', 'admin.js?v=110', 'mobil.js?v=110', 'hjalp.js?v=110', 'mobil-visning.html', 'mobil-visning.js?v=110', 'mobil-visning.css?v=110', 'ekonomi.html', 'svepmeny.js?v=110', 'avdelningar.js?v=110', 'ekonomi.js?v=110', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=110', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { 
    // Förbi webbläsarens egen cache, annars kan en gammal index.html sparas ihop med de nya filerna.
    return c.addAll(SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Nätet först så att en ny version alltid syns direkt; sparad kopia när nätet saknas eller servern svarar med fel.
// Filerna laddas med ?v=110 i index.html, så en gammal kopia kan aldrig blandas med ny HTML. Undantaget är stilmallen:
// hellre förra versionens utseende än inget alls (2026-12-26 stod hubben helt utan stil).
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(hamta(req, url));
});

function franNatet(req) {
  return fetch(req, { cache: 'no-cache' }).then(function (res) {
    if (res.ok) {
      var kopia = res.clone();
      caches.open(CACHE).then(function (c) { return c.put(req, kopia); }).catch(function () { /* fullt lager: visa ändå */ });
    }
    return res;
  });
}

function sparad(req, url) {
  return caches.match(req).then(function (hit) {
    if (hit) return hit;
    if (/\.css$/.test(url.pathname)) return caches.match(req, { ignoreSearch: true });
    // Startsidan ersätter bara sidor, aldrig stilmallar, skript eller bilder.
    if (req.mode === 'navigate') return caches.match('index.html');
  }).catch(function () { /* lagret går inte att läsa */ });
}

function hamta(req, url) {
  var fel = function () { return null; };
  return franNatet(req).catch(fel).then(function (res) {
    if (res && (res.ok || res.type === 'opaqueredirect')) return res;
    return sparad(req, url).then(function (hit) {
      if (hit) return hit;
      if (res && res.status < 500 && res.status !== 429) return res; // finns verkligen inte
      return new Promise(function (klar) { setTimeout(klar, 600); })
        .then(function () { return franNatet(req).catch(fel); })
        .then(function (igen) { return igen || res || Response.error(); });
    });
  });
}
