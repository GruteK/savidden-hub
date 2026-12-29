// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v211';
var SHELL = ['./', 'index.html', 'styles.css?v=211', 'app.js?v=211', 'diagram.js?v=211', 'visning.js?v=211', 'stapel.js?v=211', 'stapel.css?v=211', 'kort.js?v=211', 'layout.js?v=211', 'appvy.js?v=211', 'appvisning.js?v=211', 'saviddensida.js?v=211', 'appen.js?v=211', 'appen.css?v=211', 'analys.js?v=211', 'oversikt.js?v=211', 'smart.js?v=211', 'reflektion.js?v=211', 'kamfolj.js?v=211', 'luft.js?v=211', 'karusell.js?v=211', 'webbkam.js?v=211', 'nyheter.js?v=211', 'oppnadata.js?v=211', 'experiment.html', 'experiment.js?v=211', 'experimentsida.js?v=211', 'regler.js?v=211', 'recept.js?v=211', 'insikt.js?v=211', 'ekokort.js?v=211', 'ekoflik.js?v=211', 'logga.js?v=211', 'tema.js?v=211', 'icons/logo-anim.svg?v=8', 'admin.js?v=211', 'bytmobil.js?v=211', 'mobil.js?v=211', 'kopiavisning.js?v=211', 'hjalp.js?v=211', 'mobil-visning.html', 'mobil-visning.js?v=211', 'mobil-visning.css?v=211', 'ekonomi.html', 'svepmeny.js?v=211', 'avdelningar.js?v=211', 'ekoberakna.js?v=211', 'ekovyer.js?v=211', 'ekoskriv.js?v=211', 'ekoftg.js?v=211', 'ekoinst.js?v=211', 'ekonomi.js?v=211', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=211', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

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

// Sidorna hämtas från nätet först, så att en ny version alltid syns direkt; sparad kopia när nätet saknas eller servern svarar med fel.
// Hubbens filer laddas med ?v=211, och samma adress ger samma innehåll: de visas direkt ur lagret i stället för att varje sidvisning
// väntar på ett trettiotal frågor. Är kopian äldre än tio minuter hämtas den om i bakgrunden, om två ändringar råkat få samma nummer.
// Går en stilmall inte att hämta visas hellre förra versionens utseende än inget alls (2026-12-26 stod hubben helt utan stil).
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!url.searchParams.has('v') || req.mode === 'navigate' || url.href.indexOf(self.registration.scope) !== 0) { e.respondWith(hamta(req, url)); return; }
  e.respondWith(caches.open(CACHE).then(function (c) { return c.match(req); }).catch(function () { return null; }).then(function (hit) {
    if (!hit) return hamta(req, url);
    // Efter tio minuter, inte vid varje sidvisning. Saknas datumet räknas kopian som gammal.
    if (!(Date.now() - Date.parse(hit.headers.get('date')) < 600000)) e.waitUntil(franNatet(req).catch(function () { /* nästa gång */ }));
    return hit;
  }));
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
