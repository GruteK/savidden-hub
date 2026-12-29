// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v260';
var SHELL = ['./', 'index.html', 'styles.css?v=260', 'app.js?v=260', 'diagram.js?v=260', 'visning.js?v=260', 'stapel.js?v=260', 'stapel.css?v=260', 'kort.js?v=260', 'layout.js?v=260', 'appvy.js?v=260', 'appvisning.js?v=260', 'saviddensida.js?v=260', 'appen.js?v=260', 'appen.css?v=260', 'analys.js?v=260', 'oversikt.js?v=260', 'smart.js?v=260', 'reflektion.js?v=260', 'kamfolj.js?v=260', 'luft.js?v=260', 'karusell.js?v=260', 'webbkam.js?v=260', 'nyheter.js?v=260', 'oppnadata.js?v=260', 'experiment.html', 'experiment.js?v=260', 'experimentsida.js?v=260', 'regler.js?v=260', 'inkop.js?v=260', 'lappar.js?v=260', 'recept.js?v=260', 'bujo.js?v=260', 'bujomarken.js?v=260', 'bujobok.js?v=260', 'bujobok.css?v=260', 'jessi.js?v=260', 'dagen.js?v=260', 'utskrift.html', 'utskrift.js?v=260', 'bujo.css?v=260', 'papper-a5.css?v=260', 'fonts/allison-latin.woff2', 'insikt.js?v=260', 'ekokort.js?v=260', 'ekoflik.js?v=260', 'logga.js?v=260', 'tema.js?v=260', 'icons/logo-anim.svg?v=8', 'admin.js?v=260', 'bytmobil.js?v=260', 'mobil.js?v=260', 'kopiavisning.js?v=260', 'hjalp.js?v=260', 'mobil-visning.html', 'mobil-visning.js?v=260', 'mobil-visning.css?v=260', 'ekonomi.html', 'svepmeny.js?v=260', 'avdelningar.js?v=260', 'ekoberakna.js?v=260', 'ekovyer.js?v=260', 'ekoskriv.js?v=260', 'ekoftg.js?v=260', 'ekoinst.js?v=260', 'ekonomi.js?v=260', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=260', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/hubb-2-192.png'];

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
// Hubbens filer laddas med ?v=260, och samma adress ger samma innehåll: de visas direkt ur lagret i stället för att varje sidvisning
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
