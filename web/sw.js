// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v265';
var SHELL = ['./', 'index.html', 'styles.css?v=265', 'app.js?v=265', 'diagram.js?v=265', 'visning.js?v=265', 'stapel.js?v=265', 'stapel.css?v=265', 'kort.js?v=265', 'layout.js?v=265', 'appvy.js?v=265', 'appvisning.js?v=265', 'saviddensida.js?v=265', 'appen.js?v=265', 'appen.css?v=265', 'analys.js?v=265', 'oversikt.js?v=265', 'smart.js?v=265', 'reflektion.js?v=265', 'kamfolj.js?v=265', 'luft.js?v=265', 'karusell.js?v=265', 'webbkam.js?v=265', 'nyheter.js?v=265', 'oppnadata.js?v=265', 'experiment.html', 'experiment.js?v=265', 'experimentsida.js?v=265', 'regler.js?v=265', 'inkop.js?v=265', 'lappar.js?v=265', 'recept.js?v=265', 'bujo.js?v=265', 'bujomarken.js?v=265', 'bujobok.js?v=265', 'bujobok.css?v=265', 'jessi.js?v=265', 'dagen.js?v=265', 'utskrift.html', 'utskrift.js?v=265', 'bujo.css?v=265', 'papper-a5.css?v=265', 'fonts/allison-latin.woff2', 'insikt.js?v=265', 'ekokort.js?v=265', 'ekoflik.js?v=265', 'logga.js?v=265', 'tema.js?v=265', 'icons/logo-anim.svg?v=8', 'admin.js?v=265', 'bytmobil.js?v=265', 'mobil.js?v=265', 'kopiavisning.js?v=265', 'hjalp.js?v=265', 'mobil-visning.html', 'mobil-visning.js?v=265', 'mobil-visning.css?v=265', 'ekonomi.html', 'svepmeny.js?v=265', 'avdelningar.js?v=265', 'ekoberakna.js?v=265', 'ekovyer.js?v=265', 'ekoskriv.js?v=265', 'ekoftg.js?v=265', 'ekoinst.js?v=265', 'ekonomi.js?v=265', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=265', 'manifest.webmanifest', 'icons/logo.svg', 'icons/hubb-3-192.png'];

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
// Hubbens filer laddas med ?v=265, och samma adress ger samma innehåll: de visas direkt ur lagret i stället för att varje sidvisning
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
