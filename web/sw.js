// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v255';
var SHELL = ['./', 'index.html', 'styles.css?v=255', 'app.js?v=255', 'diagram.js?v=255', 'visning.js?v=255', 'stapel.js?v=255', 'stapel.css?v=255', 'kort.js?v=255', 'layout.js?v=255', 'appvy.js?v=255', 'appvisning.js?v=255', 'saviddensida.js?v=255', 'appen.js?v=255', 'appen.css?v=255', 'analys.js?v=255', 'oversikt.js?v=255', 'smart.js?v=255', 'reflektion.js?v=255', 'kamfolj.js?v=255', 'luft.js?v=255', 'karusell.js?v=255', 'webbkam.js?v=255', 'nyheter.js?v=255', 'oppnadata.js?v=255', 'experiment.html', 'experiment.js?v=255', 'experimentsida.js?v=255', 'regler.js?v=255', 'inkop.js?v=255', 'lappar.js?v=255', 'recept.js?v=255', 'bujo.js?v=255', 'bujomarken.js?v=255', 'bujobok.js?v=255', 'bujobok.css?v=255', 'jessi.js?v=255', 'dagen.js?v=255', 'utskrift.html', 'utskrift.js?v=255', 'bujo.css?v=255', 'papper-a5.css?v=255', 'fonts/allison-latin.woff2', 'insikt.js?v=255', 'ekokort.js?v=255', 'ekoflik.js?v=255', 'logga.js?v=255', 'tema.js?v=255', 'icons/logo-anim.svg?v=8', 'admin.js?v=255', 'bytmobil.js?v=255', 'mobil.js?v=255', 'kopiavisning.js?v=255', 'hjalp.js?v=255', 'mobil-visning.html', 'mobil-visning.js?v=255', 'mobil-visning.css?v=255', 'ekonomi.html', 'svepmeny.js?v=255', 'avdelningar.js?v=255', 'ekoberakna.js?v=255', 'ekovyer.js?v=255', 'ekoskriv.js?v=255', 'ekoftg.js?v=255', 'ekoinst.js?v=255', 'ekonomi.js?v=255', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=255', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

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
// Hubbens filer laddas med ?v=255, och samma adress ger samma innehåll: de visas direkt ur lagret i stället för att varje sidvisning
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
