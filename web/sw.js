// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v256';
var SHELL = ['./', 'index.html', 'styles.css?v=256', 'app.js?v=256', 'diagram.js?v=256', 'visning.js?v=256', 'stapel.js?v=256', 'stapel.css?v=256', 'kort.js?v=256', 'layout.js?v=256', 'appvy.js?v=256', 'appvisning.js?v=256', 'saviddensida.js?v=256', 'appen.js?v=256', 'appen.css?v=256', 'analys.js?v=256', 'oversikt.js?v=256', 'smart.js?v=256', 'reflektion.js?v=256', 'kamfolj.js?v=256', 'luft.js?v=256', 'karusell.js?v=256', 'webbkam.js?v=256', 'nyheter.js?v=256', 'oppnadata.js?v=256', 'experiment.html', 'experiment.js?v=256', 'experimentsida.js?v=256', 'regler.js?v=256', 'inkop.js?v=256', 'lappar.js?v=256', 'recept.js?v=256', 'bujo.js?v=256', 'bujomarken.js?v=256', 'bujobok.js?v=256', 'bujobok.css?v=256', 'jessi.js?v=256', 'dagen.js?v=256', 'utskrift.html', 'utskrift.js?v=256', 'bujo.css?v=256', 'papper-a5.css?v=256', 'fonts/allison-latin.woff2', 'insikt.js?v=256', 'ekokort.js?v=256', 'ekoflik.js?v=256', 'logga.js?v=256', 'tema.js?v=256', 'icons/logo-anim.svg?v=8', 'admin.js?v=256', 'bytmobil.js?v=256', 'mobil.js?v=256', 'kopiavisning.js?v=256', 'hjalp.js?v=256', 'mobil-visning.html', 'mobil-visning.js?v=256', 'mobil-visning.css?v=256', 'ekonomi.html', 'svepmeny.js?v=256', 'avdelningar.js?v=256', 'ekoberakna.js?v=256', 'ekovyer.js?v=256', 'ekoskriv.js?v=256', 'ekoftg.js?v=256', 'ekoinst.js?v=256', 'ekonomi.js?v=256', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=256', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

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
// Hubbens filer laddas med ?v=256, och samma adress ger samma innehåll: de visas direkt ur lagret i stället för att varje sidvisning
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
