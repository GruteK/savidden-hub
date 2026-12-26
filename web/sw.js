// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v102';
var SHELL = ['./', 'index.html', 'styles.css?v=102', 'app.js?v=102', 'diagram.js?v=102', 'visning.js?v=102', 'stapel.js?v=102', 'stapel.css?v=102', 'kort.js?v=102', 'analys.js?v=102', 'oversikt.js?v=102', 'smart.js?v=102', 'kamfolj.js?v=102', 'luft.js?v=102', 'karusell.js?v=102', 'webbkam.js?v=102', 'nyheter.js?v=102', 'regler.js?v=102', 'recept.js?v=102', 'insikt.js?v=102', 'ekokort.js?v=102', 'ekoflik.js?v=102', 'logga.js?v=102', 'tema.js?v=102', 'icons/logo-anim.svg?v=2', 'admin.js?v=102', 'mobil.js?v=102', 'hjalp.js?v=102', 'mobil-visning.html', 'mobil-visning.js?v=102', 'mobil-visning.css?v=102', 'ekonomi.html', 'svepmeny.js?v=102', 'avdelningar.js?v=102', 'ekonomi.js?v=102', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=102', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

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
// Filerna laddas med ?v=N i index.html, så en gammal kopia kan aldrig blandas med ny HTML. Undantaget är stilmallen:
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
