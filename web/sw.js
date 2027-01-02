// Cachar bara appens egna filer. API-svar cachas aldrig här (de sparas per partition i appen).
var CACHE = 'savidden-shell-v348';
var SHELL = ['./', 'index.html', 'styles.css?v=348', 'app.js?v=348', 'appbygge.js?v=348', 'bollar.js?v=348', 'bollar.css?v=348', 'tidval.js?v=348', 'byggdator.js?v=348', 'byggandringar.js?v=348', 'diagram.js?v=348', 'visning.js?v=348', 'stapel.js?v=348', 'stapel.css?v=348', 'kortny.css?v=348', 'kortinfo.js?v=348', 'kortram.js?v=348', 'kort.js?v=348', 'layout.js?v=348', 'appvy.js?v=348', 'appvisning.js?v=348', 'saviddensida.js?v=348', 'samtalsida.js?v=348', 'appen.js?v=348', 'appen.css?v=348', 'analys.js?v=348', 'oversikt.js?v=348', 'smart.js?v=348', 'reflektion.js?v=348', 'kamfolj.js?v=348', 'luft.js?v=348', 'hogtalare.js?v=348', 'solceller.js?v=348', 'solruta.js?v=348', 'elnat.js?v=348', 'solceller.css?v=348', 'karusell.js?v=348', 'vaxfram.js?v=348', 'webbkam.js?v=348', 'nyheter.js?v=348', 'oppnadata.js?v=348', 'experiment.html', 'experiment.js?v=348', 'experimentsida.js?v=348', 'regler.js?v=348', 'kontakter.js?v=348', 'kontakter.css?v=348', 'inkop.js?v=348', 'lappar.js?v=348', 'recept.js?v=348', 'bujo.js?v=348', 'bujomarken.js?v=348', 'bujobok.js?v=348', 'bujobok.css?v=348', 'bujotid.js?v=348', 'jessi.js?v=348', 'dagen.js?v=348', 'dindag.js?v=348', 'utskrift.html', 'utskrift.js?v=348', 'bujo.css?v=348', 'papper-a5.css?v=348', 'fonts/allison-latin.woff2', 'insikt.js?v=348', 'ekokort.js?v=348', 'ekoflik.js?v=348', 'logga.js?v=348', 'tema.js?v=348', 'icons/logo-anim.svg?v=8', 'admin.js?v=348', 'bytmobil.js?v=348', 'mobil.js?v=348', 'kopiavisning.js?v=348', 'hjalp.js?v=348', 'mobil-visning.html', 'mobil-visning.js?v=348', 'mobil-visning.css?v=348', 'ekonomi.html', 'svepmeny.js?v=348', 'avdelningar.js?v=348', 'menyrull.js?v=348', 'laddar.js?v=348', 'flikbyte.js?v=348', 'ekoberakna.js?v=348', 'ekovyer.js?v=348', 'ekoskriv.js?v=348', 'ekoftg.js?v=348', 'ekoinst.js?v=348', 'ekonomi.js?v=348', 'fonts/barlow-condensed-latin-400.woff2', 'fonts/barlow-condensed-latin-500.woff2', 'fonts/barlow-condensed-latin-300.woff2', 'fonts/barlow-condensed-latin-200.woff2', 'fonts/tal-inter.woff2', 'fonts/typ-manrope.woff2', 'fonts/tal-manrope.woff2', 'fonts/typ-nunito.woff2', 'fonts/tal-nunito.woff2', 'typsnitt-inter.css?v=348', 'typsnitt-manrope.css?v=348', 'typsnitt-nunito.css?v=348', 'fonts/inter-latin-wght-normal.woff2', 'fonts/inter-latin-ext-wght-normal.woff2', 'config.js?v=348', 'manifest.webmanifest', 'icons/logo.svg', 'icons/hdr-ljus.png', 'icons/hubb-4-192.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { 
    // Förbi webbläsarens egen cache, annars kan en gammal index.html sparas ihop med de nya filerna.
    return c.addAll(SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE && !(nummer(k) > EGEN); }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// Sidorna hämtas från nätet först, så att en ny version alltid syns direkt; sparad kopia när nätet saknas eller servern svarar med fel.
// Hubbens filer laddas med ?v=348, och samma adress ger samma innehåll: de visas direkt ur lagret i stället för att varje sidvisning
// väntar på ett trettiotal frågor. Är kopian äldre än tio minuter hämtas den om i bakgrunden, om två ändringar råkat få samma nummer.
// Går en stilmall inte att hämta visas hellre förra versionens utseende än inget alls (2026-12-26 stod hubben helt utan stil).
self.addEventListener('fetch', function (e) {
  var req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.href.indexOf(self.registration.scope) !== 0) { e.respondWith(hamta(req, url)); return; }
  if (req.mode === 'navigate') e.waitUntil(kollaRepot());
  e.respondWith(urReserven(req).then(function (hit) { return hit || vanlig(e, req, url); }));
});

function vanlig(e, req, url) {
  if (!url.searchParams.has('v') || req.mode === 'navigate') return hamta(req, url);
  return caches.open(CACHE).then(function (c) { return c.match(req); }).catch(function () { return null; }).then(function (hit) {
    if (!hit) return hamta(req, url);
    // Efter tio minuter, inte vid varje sidvisning. Saknas datumet räknas kopian som gammal.
    if (!(Date.now() - Date.parse(hit.headers.get('date')) < 600000)) e.waitUntil(franNatet(req).catch(function () { /* nästa gång */ }));
    return hit;
  });
}

/*
 * Står GitHub Pages still hämtas en nyare version direkt ur repot (Niklas 2026-12-30). Adressen är densamma, så inloggning och sparade kort
 * påverkas inte. Hela versionen tas ur en och samma commit som har legat där i minst en kvart, annars är en vanlig publicering på väg, och den används
 * först när alla filer är på plats. När Pages hunnit ikapp tar den nya sw.js över och reserven tas bort. Appen gör likadant i Skal.java.
 */
var REPO = 'https://raw.githubusercontent.com/GruteK/savidden-hub/';
var COMMITS = 'https://api.github.com/repos/GruteK/savidden-hub/commits?sha=main&path=web/sw.js&per_page=1&until=';
var EGEN = Number(CACHE.replace(/\D/g, '')), VANTA = 15 * 60000, GLEST = 10 * 60000;
var TYPER = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
var reserv = null, kollad = 0;

function nummer(k) { var m = /^savidden-reserv-v(\d+)$/.exec(k); return m ? Number(m[1]) : 0; }
function shellNummer(t) { var m = /var CACHE = 'savidden-shell-v(\d+)'/.exec(t); return m ? Number(m[1]) : 0; }

/** Numret på den nyaste hela reserven, 0 när det inte finns någon som är nyare än den här versionen. */
function reservNu() {
  if (!reserv) reserv = caches.keys().then(function (keys) {
    var n = keys.map(nummer).filter(function (x) { return x > EGEN; }).sort(function (a, b) { return b - a; });
    return n.reduce(function (p, x) {
      return p.then(function (hittad) {
        return hittad || caches.open('savidden-reserv-v' + x).then(function (c) { return c.match('klar'); }).then(function (k) { return k ? x : 0; });
      });
    }, Promise.resolve(0));
  }).catch(function () { return 0; });
  return reserv;
}

function urReserven(req) {
  return reservNu().then(function (n) {
    return n && caches.open('savidden-reserv-v' + n).then(function (c) { return c.match(req, { ignoreSearch: req.mode === 'navigate' }); });
  }).catch(function () { return null; });
}

function textFran(u, val) {
  return fetch(u, val || {}).then(function (r) { if (!r.ok) throw new Error(u + ' ' + r.status); return r.text(); });
}

function kollaRepot() {
  if (Date.now() - kollad < GLEST) return Promise.resolve();
  kollad = Date.now();
  return Promise.all([reservNu(), textFran('sw.js', { cache: 'no-store' }).catch(function () { return ''; }), textFran(REPO + 'main/web/sw.js')]).then(function (s) {
    var har = Math.max(EGEN, s[0], shellNummer(s[1]));
    if (shellNummer(s[2]) <= har) return;
    return textFran(COMMITS + new Date(Date.now() - VANTA).toISOString().slice(0, 19) + 'Z').then(function (t) {
      var c = JSON.parse(t)[0], bas = c && /^[0-9a-f]{40}$/.test(c.sha) ? REPO + c.sha + '/web/' : null;
      return bas && textFran(bas + 'sw.js').then(function (sw) {
        var n = shellNummer(sw), lista = /var SHELL = (\[[^\]]*\]);/.exec(sw);
        if (n > har && lista) return hamtaReserv(bas, n, lista[1].match(/'[^']+'/g).map(function (f) { return f.slice(1, -1); }));
      });
    });
  }).catch(function () { /* repot svarar inte: nästa gång */ });
}

function hamtaReserv(bas, n, filer) {
  var namn = 'savidden-reserv-v' + n;
  return caches.open(namn).then(function (c) {
    return Promise.all(filer.map(function (f) {
      var fil = f === './' ? 'index.html' : f;
      return fetch(bas + fil).then(function (r) {
        if (!r.ok) throw new Error(fil + ' ' + r.status);
        return r.arrayBuffer();
      }).then(function (b) {   // repot svarar med ren text, och då vägrar webbläsaren köra skripten
        return [f, new Response(b, { headers: { 'Content-Type': (TYPER[fil.split('?')[0].split('.').pop()] || 'application/octet-stream') + '; charset=utf-8', Date: new Date().toUTCString() } })];
      });
    })).then(function (alla) { return Promise.all(alla.map(function (x) { return c.put(x[0], x[1]); })); })
      .then(function () { return c.put('klar', new Response(String(n))); });
  }).then(function () {
    reserv = null;
    return self.clients.matchAll({ type: 'window' });
  }).then(function (l) { l.forEach(function (k) { k.postMessage({ reserv: n }); }); }, function (x) {
    return caches.delete(namn).then(function () { throw x; });
  });
}

function franNatet(req) {
  return fetch(req, { cache: 'no-cache' }).then(function (res) {
    if (res.ok && !/[?&]code=/.test(req.url)) {   // Googles engångskod (kontakter.js) ska inte ligga kvar i lagret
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
