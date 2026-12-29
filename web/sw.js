// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v231';
var SHELL = ['./', 'index.html', 'styles.css?v=231', 'app.js?v=231', 'diagram.js?v=231', 'visning.js?v=231', 'stapel.js?v=231', 'stapel.css?v=231', 'kort.js?v=231', 'layout.js?v=231', 'appvy.js?v=231', 'appvisning.js?v=231', 'saviddensida.js?v=231', 'appen.js?v=231', 'appen.css?v=231', 'analys.js?v=231', 'oversikt.js?v=231', 'smart.js?v=231', 'reflektion.js?v=231', 'kamfolj.js?v=231', 'luft.js?v=231', 'karusell.js?v=231', 'webbkam.js?v=231', 'nyheter.js?v=231', 'oppnadata.js?v=231', 'experiment.html', 'experiment.js?v=231', 'experimentsida.js?v=231', 'regler.js?v=231', 'inkop.js?v=231', 'lappar.js?v=231', 'recept.js?v=231', 'bujo.js?v=231', 'jessi.js?v=231', 'dagen.js?v=231', 'utskrift.html', 'utskrift.js?v=231', 'bujo.css?v=231', 'papper-a5.css?v=231', 'fonts/allison-latin.woff2', 'insikt.js?v=231', 'ekokort.js?v=231', 'ekoflik.js?v=231', 'logga.js?v=231', 'tema.js?v=231', 'icons/logo-anim.svg?v=8', 'admin.js?v=231', 'bytmobil.js?v=231', 'mobil.js?v=231', 'kopiavisning.js?v=231', 'hjalp.js?v=231', 'mobil-visning.html', 'mobil-visning.js?v=231', 'mobil-visning.css?v=231', 'ekonomi.html', 'svepmeny.js?v=231', 'avdelningar.js?v=231', 'ekoberakna.js?v=231', 'ekovyer.js?v=231', 'ekoskriv.js?v=231', 'ekoftg.js?v=231', 'ekoinst.js?v=231', 'ekonomi.js?v=231', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=231', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png'];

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
// Hubbens filer laddas med ?v=231, och samma adress ger samma innehåll: de visas direkt ur lagret i stället för att varje sidvisning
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
