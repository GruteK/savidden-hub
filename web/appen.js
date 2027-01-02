/* Savidden Hub i Androidappen (app/, Niklas 2026-12-27). Gör ingenting i webbläsaren: datorn och den vanliga webbappen ser ut som förut.
 *
 * Appen visar samma sida, men med en rad längst ner, egna kort först på Översikt, El och Smarta hem, och kort som går att
 * välja bort utan att datorn påverkas (korten sparas i appens eget localStorage). Laddas i <head> utan defer, eftersom sidans bredd
 * måste vara satt innan något ritas.
 *
 * Textstorleken följer telefonens inställning (Jessi har större text): appen skickar den i sin user agent, och sidan läggs ut på en
 * smalare yta som sedan visas i skärmens fulla bredd. Då växer allt lika mycket och inget kapas. */
(function () {
  'use strict';
  var ua = /SaviddenApp\/(\d+)(?: text\/([\d.]+))?/.exec(navigator.userAgent);
  if (!ua) return;
  var rot = document.documentElement, SKALA = Math.max(0.85, Math.min(1.6, Number(ua[2]) || 1));
  rot.classList.add('appen');
  function bredd() {
    var m = document.querySelector('meta[name="viewport"]');
    if (m && SKALA !== 1) m.setAttribute('content', 'width=' + Math.round(screen.width / SKALA) + ', viewport-fit=cover');
  }
  bredd();
  if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', bredd);

  var C = null, vy = 'now', agare = localStorage.getItem('hub:agare') === '1', jessi = localStorage.getItem('hub:jessi') === '1', SM = null;
  var IK = {
    hem: '<path d="M3 11 12 4l9 7M5 10v10h14V10"/>', el: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    lampa: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z"/>',
    admin: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    ekonomi: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/>', annat: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
    jessi: '<path d="M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6zM9 3v18M4 7h3M4 12h3M4 17h3"/>',
    recept: '<path d="M6 13.9A4 4 0 0 1 7.5 6a5 5 0 0 1 9 0A4 4 0 0 1 18 13.9V20H6z"/><path d="M6 17h12"/>', uttag: '<path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4"/>', kamera: '<path d="M15 10l5-3v10l-5-3z"/><rect x="2" y="6" width="13" height="12" rx="2"/>',
    platta: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M11 16h2"/>', pil: '<path d="m9 6 6 6-6 6"/>', varning: '<path d="M12 4 2.5 20h19zM12 10v4.5M12 17v.5"/>',
    sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    mane: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
    halvklart: '<path d="M8.5 3v1.5M3 8.5h1.5M4.6 4.6l1 1M12.4 4.6l-1 1M5.8 10.6a3.6 3.6 0 0 1 6-3.8"/><path d="M9.5 20a3.8 3.8 0 0 1 0-7.6 5 5 0 0 1 9.4 1.2A3.2 3.2 0 0 1 18.2 20z"/>',
    moln: '<path d="M7 19a4.5 4.5 0 0 1 0-9 6 6 0 0 1 11.3 1.4A3.8 3.8 0 0 1 17.5 19z"/>', dimma: '<path d="M4 8h12M7 12h13M4 16h11M18 16h2"/>',
    regn: '<path d="M7 14.5a4 4 0 0 1 0-8 5.6 5.6 0 0 1 10.6 1.3 3.4 3.4 0 0 1-.6 6.7zM8.5 18l-1 3M12.5 18l-1 3M16.5 18l-1 3"/>',
    slask: '<path d="M7 14.5a4 4 0 0 1 0-8 5.6 5.6 0 0 1 10.6 1.3 3.4 3.4 0 0 1-.6 6.7zM8 18l-1 3M16.5 18l-1 3M12 18v3M10.7 18.8l2.6 1.4M13.3 18.8l-2.6 1.4"/>',
    sno: '<path d="M7 14.5a4 4 0 0 1 0-8 5.6 5.6 0 0 1 10.6 1.3 3.4 3.4 0 0 1-.6 6.7zM8 18v.01M12 18v.01M16 18v.01M10 21v.01M14 21v.01"/>',
    aska: '<path d="M7 14.5a4 4 0 0 1 0-8 5.6 5.6 0 0 1 10.6 1.3 3.4 3.4 0 0 1-.6 6.7zM12.5 12.5 10 17h3.5L11 21.5"/>'
  };
  function ikon(n) { var s = document.createElement('span'); s.className = 'ap-ik'; s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + IK[n] + '</svg>'; return s; }
  function el(tag, cls, barn) {
    var e = document.createElement(tag); if (cls) e.className = cls; if (tag === 'button') e.type = 'button';
    [].concat(barn == null ? [] : barn).forEach(function (b) { if (b != null) e.append(b); });
    return e;
  }
  function knapp(cls, barn, fn) { var b = el('button', cls, barn); b.addEventListener('click', fn); return b; }
  function pahubben() { return !document.body.classList.contains('eko'); }
  function tillFlik(v) {
    if (!pahubben()) { location.href = './#' + v; return; }
    if (v === 'now') document.getElementById('logga').click(); else location.hash = v;
    if (v === vy || !window.HubFlikbyte.pa()) window.scrollTo(0, 0);   // med flikbytet rullas sidan upp när den nya fliken visas
  }

  /* ---------- Appens egna val ---------- */
  /* Raden, startsidan, loggan och maskinerna följer med layouten som ägaren skickar ut från Mobilkontroll, Savidden-appen (Niklas 2026-12-29).
     Saknas något gäller det som står här. */
  var VALNYCKEL = 'hub:app:val', FLIKAR = {
    el: ['el', 'El'], smart: ['lampa', 'Hemma'], kameror: ['annat', 'Annat'], recept: ['recept', 'Recept'], jessi: ['jessi', 'Mina'], ekonomi: ['ekonomi', 'Ekonomi'], launcher: ['admin', 'Admin']
  }, UNDER = { elanalys: 'el', solceller: 'el', regler: 'smart', ekoanalys: 'ekonomi', inkop: 'recept', bujobok: 'jessi', bujo: 'jessi', fjarrhjalp: 'launcher', kontakter: 'launcher', savidden: 'launcher', installningar: 'launcher' };
  var VAL = lasVal();
  function lasVal() {
    var v = {}; try { v = JSON.parse(localStorage.getItem(VALNYCKEL)) || {}; } catch (e) { /* trasigt */ }
    var r = (Array.isArray(v.rad) ? v.rad : []).filter(function (f, i, l) { return FLIKAR.hasOwnProperty(f) && l.indexOf(f) === i; }).slice(0, 4);
    return {
      start: FLIKAR.hasOwnProperty(v.start) ? v.start : 'now', rad: r.length ? r : ['el', 'smart', 'kameror', 'launcher'], logga: v.logga !== false,
      maskiner: Array.isArray(v.maskiner) ? v.maskiner : [['Tvättmaskin', 1.5, 2], ['Torktumlare', 2.5, 1.5], ['Diskmaskin', 1.2, 2], ['Elbil', 22, 6]]
    };
  }
  /** Admin är bara ägarens: de andra får Ekonomi på den platsen. */
  function forMig(f) { return f === 'launcher' && !agare ? 'ekonomi' : f; }
  /** Knapparna i raden. Jessi har sin egen sida direkt i raden, på platsen för Annat som finns kvar i menyn (Niklas 2026-12-29).
     Gäller vilken rad som än skickas ut, om inte Jessis redan är med i den. */
  function minRad() {
    var byt = jessi && VAL.rad.indexOf('jessi') < 0;
    return VAL.rad.map(function (f) { return byt && f === 'kameror' ? 'jessi' : forMig(f); }).filter(function (f, i, l) { return l.indexOf(f) === i; });
  }
  function sattVal(v) {
    if (v) localStorage.setItem(VALNYCKEL, JSON.stringify(v)); else localStorage.removeItem(VALNYCKEL);
    VAL = lasVal();
    if (!document.body) return;
    if (rad) ritaRad();
    if (C) { visaDelar(); ritaPris(); }
  }
  /* Startsidan gäller när appen öppnas, inte när sidan laddas om eller öppnas från en notis. Körs innan app.js läser adressen. */
  (function () {
    var forsta = true;
    try { forsta = !sessionStorage.getItem('hub:app:oppnad'); sessionStorage.setItem('hub:app:oppnad', '1'); } catch (e) { /* utan lager: varje gång */ }
    if (rot.classList.contains('appvy')) forsta = true;
    if (forsta && VAL.start !== 'now' && !location.hash && !location.search && /\/(index\.html)?$/.test(location.pathname) && localStorage.getItem('hub:token')) history.replaceState(null, '', '#' + forMig(VAL.start));
  })();

  /* ---------- Raden längst ner ---------- */
  var ADMINVYER = ['launcher', 'fjarrhjalp', 'kontakter', 'samtalsappen', 'savidden', 'installningar'], rad = null, ritad = '', grepp = null;
  /* Menyn (alla flikar, avdelningar, tema) dras upp ur raden. Strecket visar var, och går också att trycka på (Niklas 2026-12-27). */
  function ritaRad() {
    if (!rad) {
      rad = el('nav', 'ap-rad'); rad.setAttribute('aria-label', 'Meny');
      grepp = knapp('ap-grepp', el('i'), function () { window.HubSvepmeny.oppna(); }); grepp.setAttribute('aria-label', 'Öppna hela menyn');
      document.body.appendChild(rad);
      window.HubSvepmeny.drag(rad);
    }
    var eko = !pahubben(), poster = minRad(), nyckel = [vy, agare, jessi, eko].concat(poster).join();
    if (nyckel === ritad) return;
    ritad = nyckel;
    rad.replaceChildren.apply(rad, [grepp].concat([['now', 'hem', 'Översikt']].concat(poster.map(function (f) { return f === 'jessi' ? [f, 'jessi', agare ? 'Niklas' : jessi ? 'Jessis' : FLIKAR.jessi[1]] : [f].concat(FLIKAR[f]); })).map(function (p) {
      var b = knapp('ap-flik', [ikon(p[1]), el('span', null, p[2])], function () { tillFlik(p[0]); });
      b.dataset.flik = p[0];
      var nu = eko ? p[0] === 'ekonomi' : (UNDER[vy] || vy) === p[0];
      if (nu) b.setAttribute('aria-current', 'page');
      return b;
    })));
  }
  /* Fliken Kameror heter Annat i appen och har även vädret (Niklas 2026-12-27). Kort från andra flikar går att välja dit, som på Översikt.
     Körs när sidan är läst men före app.js, som visar flikens namn. */
  document.addEventListener('readystatechange', function () {
    if (document.readyState !== 'interactive') return;
    var b = document.getElementById('tab-kameror'), sek = document.querySelector('main .view[data-view="kameror"]');
    if (!b || !sek) return;
    b.querySelector('span').textContent = 'Annat'; b.querySelector('svg').innerHTML = IK.annat;
    sek.dataset.gaster = '';
    sek.querySelector('[data-id="egna"]').dataset.agare = '';   // bara ägaren ser kamerorna hemma
  });

  /** Appens egen del överst på en flik, ovanför korten. */
  function del(flik) {
    var id = 'ap-' + flik, d = document.getElementById(id), sek = document.querySelector('main .view[data-view="' + flik + '"]');
    if (!d && sek) { d = el('div', 'ap-del'); d.id = id; sek.before(d); }
    return d;
  }
  function visaDelar() {
    var d = del('launcher'); if (d) d.hidden = ADMINVYER.indexOf(vy) < 0;
    document.body.classList.toggle('ap-admin', ADMINVYER.indexOf(vy) >= 0);
    document.body.classList.toggle('ap-forst', pahubben() && vy === 'now' && VAL.logga);   // loggan i stället för rubriken Översikt
  }

  /* ---------- Appens egna kort ---------- */
  /* Vanliga kort i kortmotorn (Niklas 2026-12-27): ikon, kugghjul, dölja, flytta, stapla och välja till Översikt som alla andra.
     kort.js ropar på egnaKort innan den bygger fliken. [id, rubrik, ikon, bara ägaren, val under Visning i kugghjulet] */
  var EGNA = {
    now: [['ap-nu', 'Just nu', 'klocka']],
    el: [['ap-pris', 'Elpriset just nu', 'blixt'], ['ap-tid', 'Bästa tid att köra', 'klocka'], ['ap-dygn', 'I dag och i morgon', 'diagram']],
    smart: [['ap-lampor', 'Lampor', 'lampa', false, 'Rader|Bollar'], ['ap-kameror', 'Kameror', 'kamera', true], ['ap-uttag', 'Stickproppar', 'uttag', false, 'Rader|Bollar'], ['ap-forbruk', 'Förbrukning', 'diagram']],
    kameror: [['ap-varning', 'Vädervarningar', 'varning'], ['ap-vader', 'Väderprognos', 'sol']]
  };
  function egnaKort(flik, sek) {
    if (flik === 'smart') {
      // Appen har egna Lampor och Stickproppar. Favoriterna ligger först, de är till för telefonen och plattan (Niklas 2027-01-02)
      ['lampor', 'uttag'].forEach(function (id) { var k = sek.querySelector('.kort[data-id="' + id + '"]'); if (k) k.remove(); });
    }
    (EGNA[flik] || []).slice().reverse().forEach(function (x) {
      var k = el('article', 'kort ap-kort', [el('h2', null, [x[1], el('small', 'dov')]), el('div', 'ap-kropp')]);
      k.dataset.id = x[0]; k.dataset.ikon = x[2]; k.dataset.w = 2; k.dataset.h = 'a';
      if (x[3]) k.dataset.agare = '';
      if (x[4]) k.dataset.layouter = x[4];
      sek.prepend(k);
    });
    var fav = flik === 'smart' && sek.querySelector('.kort[data-id="favoriter"]');
    if (fav) sek.prepend(fav);
  }
  /** Fyller ett av appens kort. barn = null: kortet har inget att visa nu, till exempel inga stickproppar. */
  function fyll(id, info, barn) {
    var k = document.querySelector('.ap-kort[data-id$="' + id + '"]');
    if (!k) return;
    if (k.hasAttribute('data-dold') !== !barn) k.toggleAttribute('data-dold', !barn);
    var i = k.querySelector('.kort-info'); i.hidden = !info; i.firstChild.textContent = info || '';
    var kropp = k.querySelector('.ap-kropp');
    barn = [].concat(barn || []).filter(Boolean);
    if (window.HubBollar) window.HubBollar.byt(kropp, barn); else kropp.replaceChildren.apply(kropp, barn);   // bollarna ska ligga kvar
  }
  /** Ligger något av flikens egna kort framme, på fliken eller valt till Översikt? */
  function framme(flik) { return vy === flik || EGNA[flik].some(function (x) { return window.HubKort.visad(flik, x[0]); }); }
  /** Första gången på en telefon med sparade platser: appens kort ska ligga först, som rutorna gjorde, och de sparade under. */
  function plats(flik) {
    var flagga = 'hub:app:egna:' + flik;
    if (localStorage.getItem(flagga)) return;
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf('hub:kort2:' + flik + ':') !== 0) return;
        var s = JSON.parse(localStorage.getItem(k)) || {};
        Object.keys(s).forEach(function (id) { if (s[id] && s[id].y != null) s[id].y += 100; });
        s._packa = true;
        localStorage.setItem(k, JSON.stringify(s));
      });
      var n = 'hub:kortval:' + flik, g = JSON.parse(localStorage.getItem(n) || 'null');
      if (g && g._ordning) { g._ordning = EGNA[flik].map(function (x) { return x[0]; }).concat(g._ordning); localStorage.setItem(n, JSON.stringify(g)); }
      localStorage.setItem(flagga, '1');
    } catch (e) { /* fullt eller trasigt: korten hamnar där det är ledigt */ }
  }

  /* ---------- Elpriset: nu, idag och imorgon, bästa tid ---------- */
  var H = 3600000;
  /** Timmens snitt av kvartspriserna: [{ t, p }], t = timmens början. */
  function timmar(slots) {
    var h = {}, ut = [];
    slots.forEach(function (s) { if (s.p == null) return; var t = Math.floor(Date.parse(s.t) / H) * H; (h[t] = h[t] || []).push(s.p); });
    Object.keys(h).map(Number).sort(function (a, b) { return a - b; }).forEach(function (t) { ut.push({ t: t, p: h[t].reduce(function (a, b) { return a + b; }, 0) / h[t].length }); });
    return ut;
  }
  function snitt(l) { return l.reduce(function (a, x) { return a + x.p; }, 0) / l.length; }
  /** Under en krona är alltid billigt (Niklas 2026-12-27). Däröver jämförs med dygnets snitt, så att det säger något om när man ska köra. Skiljer det mindre än 5 öre är det normalt. */
  function niva(p, medel) { var d = p - medel; return p < C.BILLIGT ? 'billigt' : Math.abs(d) < 0.05 ? 'normalt' : d < -0.12 * Math.abs(medel) ? 'billigt' : d > 0.12 * Math.abs(medel) ? 'dyrt' : 'normalt'; }
  function dagnyckel(t) { return new Date(t).toLocaleDateString('sv-SE'); }
  function narText(t) {
    var d = dagnyckel(t), h = new Date(t).getHours(), imorgon = d !== dagnyckel(Date.now());
    return (imorgon ? h < 5 ? 'i natt ' : 'i morgon ' : 'i dag ') + C.hhmm(t);
  }
  /** Billigaste starten för n timmar med effekten jämnt fördelad. filter(start) kan begränsa till dagtid. */
  function basta(slots, kwh, tim, filter) {
    var nu = C.currentSlot(slots), fram = slots.filter(function (s) { return s === nu || Date.parse(s.t) > Date.now(); });
    if (fram.length < 2) return null;
    var steg = (Date.parse(fram[1].t) - Date.parse(fram[0].t)) / 60000 || 60, n = Math.max(1, Math.round(tim * 60 / steg)), b = null, forst = null;
    for (var i = 0; i + n <= fram.length; i++) {
      var s = 0; for (var j = i; j < i + n; j++) s += fram[j].p;
      var kr = s / n * kwh; if (i === 0) forst = kr;
      if (filter && !filter(new Date(i ? fram[i].t : Date.now()), tim)) continue;
      if (!b || kr < b.kr - 0.005) b = { t: i ? Date.parse(fram[i].t) : Date.now(), kr: kr, nu: i === 0 };
    }
    if (b) b.kostarNu = forst;
    return b;
  }
  function dagtid(d, tim) { var h = d.getHours() + d.getMinutes() / 60; return h >= 7 && h + tim <= 22; }
  var valdTimme = null;
  function dagStaplar(namn, dag, medel, max) {
    var info = el('span', 'ap-dag-info'), nuT = Math.floor(Date.now() / H) * H;
    var lag = dag.reduce(function (a, x) { return x.p < a.p ? x : a; }), hog = dag.reduce(function (a, x) { return x.p > a.p ? x : a; });
    function text(x) { info.textContent = x ? 'kl ' + C.hhmm(x.t) + ': ' + C.ore(x.p) + ' öre' : 'snitt ' + C.ore(snitt(dag)) + ' öre'; }
    var staplar = el('div', 'ap-staplar', dag.map(function (x) {
      var b = knapp('ap-stapel ' + niva(x.p, medel) + (x.t < nuT ? ' forbi' : x.t === nuT ? ' nu' : ''), el('i'), function () { valdTimme = valdTimme === x.t ? null : x.t; markera(); });
      b.firstChild.style.height = Math.max(3, Math.max(0, x.p) / max * 100) + '%';
      b.dataset.t = x.t; b.setAttribute('aria-label', 'Klockan ' + C.hhmm(x.t) + ', ' + C.ore(x.p) + ' öre, ' + niva(x.p, medel));
      return b;
    }));
    function markera() {
      document.querySelectorAll('.ap-stapel').forEach(function (b) { b.classList.toggle('vald', Number(b.dataset.t) === valdTimme); });
      document.querySelectorAll('.ap-dag').forEach(function (d) { d.visa(); });
    }
    var d = el('div', 'ap-dag', [
      el('div', 'ap-dag-topp', [el('b', null, namn), info]), staplar,
      el('div', 'ap-tider', dag.filter(function (x) { return new Date(x.t).getHours() % 6 === 0; }).map(function (x) { return el('span', null, ('0' + new Date(x.t).getHours()).slice(-2)); })),
      el('div', 'ap-lagt', [el('span', null, ['Lägst ', el('b', 'billigt', C.ore(lag.p) + ' öre'), ' kl ' + C.hhmm(lag.t)]), el('span', null, ['Högst ', el('b', hog.p < C.BILLIGT ? '' : 'dyrt', C.ore(hog.p) + ' öre'), ' kl ' + C.hhmm(hog.t)])])
    ]);
    d.visa = function () { text(dag.filter(function (x) { return x.t === valdTimme; })[0]); };
    d.visa();
    return d;
  }
  function ritaEl() {
    var slots = C.prices(), nu = C.currentSlot(slots), tim = timmar(slots), idag = dagnyckel(Date.now());
    var d1 = tim.filter(function (x) { return dagnyckel(x.t) === idag; }), d2 = tim.filter(function (x) { return dagnyckel(x.t) > idag; });
    if (!nu || !d1.length) { EGNA.el.forEach(function (x) { fyll(x[0], '', el('p', 'dov', 'Hämtar priserna …')); }); return; }
    var medel = snitt(d1), n = niva(nu.p, medel), nasta = tim.filter(function (x) { return x.t > Date.now(); })[0];
    var max = Math.max.apply(null, tim.map(function (x) { return x.p; }).concat(0.01));
    var rader = C.dailyRows().filter(function (r) { return r.date === idag; })[0];
    fyll('ap-pris', '', [
      el('div', 'ap-pris', [el('span', 'ap-tal', C.ore(nu.p)), el('span', 'ap-enhet', 'öre per kWh'), el('span', 'ap-niva ' + n, n.charAt(0).toUpperCase() + n.slice(1))]),
      el('p', 'dov', [nasta ? 'Nästa timme ' + C.ore(nasta.p) + ' öre. ' : '', rader && rader.cost != null ? 'Köpt el i dag: ' + C.kr(rader.cost) + '.' : ''].join(''))
    ]);
    fyll('ap-tid', '', [
      el('div', 'ap-maskiner', VAL.maskiner.map(function (m) {
        var b = basta(slots, m[1], m[2]), dag = basta(slots, m[1], m[2], dagtid);
        if (!b) return el('div', 'ap-maskin', [el('b', null, m[0]), el('span', 'dov', 'För få priser än')]);
        var kor = b.nu || b.kostarNu - b.kr < Math.max(0.1, Math.abs(b.kostarNu) * 0.08);
        return el('div', 'ap-maskin', [
          el('div', null, [el('b', null, m[0]), el('span', 'dov', 'Nu ' + C.kr(b.kostarNu))]),
          el('div', null, kor ? [el('b', 'billigt', 'Kör nu'), el('span', 'dov', 'Blir knappt billigare')] :
            [el('b', 'billigt', narText(b.t)), el('span', 'dov', C.kr(b.kr))]),
          !kor && dag && !dagtid(new Date(b.t), m[2]) ? el('p', 'dov', 'På dagen: ' + narText(dag.t) + ', ' + C.kr(dag.kr)) : null
        ]);
      })),
      el('p', 'dov small', 'Räknat på vanlig förbrukning, till exempel 1,5 kWh för en tvätt på två timmar. Elpris med skatt och moms, utan nätavgift.')
    ]);
    fyll('ap-dygn', 'öre per kWh', [
      dagStaplar('I dag', d1, medel, max),
      d2.length ? dagStaplar('I morgon', d2, snitt(d2), max) : el('p', 'dov', 'Morgondagens priser brukar komma strax efter klockan 13.')
    ]);
    plats('el');
  }

  /* ---------- Smarta hem: lampor, stickproppar, kameror, förbrukning ---------- */
  function watt(w) { return C.nf(w < 10 ? 1 : 0).format(w) + ' W'; }
  function enhetsrad(d) {
    var p = SM.pa(d) && d.online, l = SM.ljus(d), lampa = SM.typ(d) === 'lampa', w = SM.watt(d), far = SM.styrbar(d) && d.online && p != null, b = SM.bekraftas(d);
    var lage = !d.online ? 'Svarar inte' : b ? 'Tryck igen för att stänga av' : (p ? lampa ? l ? SM.procent(l) + ' %' : 'Tänd' : 'På' : lampa ? 'Släckt' : 'Av') + (w ? ', ' + watt(w) : '');
    var under = el('span', b ? 'warn' : 'dov', lage), topp = el(far ? 'button' : 'div', 'ap-enhet-topp', [ikon(lampa ? 'lampa' : 'uttag'), el('span', 'ap-enhet-namn', [el('b', null, d.name), under])]);
    if (far) {
      topp.setAttribute('role', 'switch'); topp.setAttribute('aria-checked', String(!!p)); topp.disabled = SM.vantar(d);
      topp.append(el('span', 'ap-vaxel')); topp.addEventListener('click', function () { SM.klick(d); });
    }
    var r = el('div', 'ap-enhetsrad' + (p ? ' pa' : '') + (d.online ? '' : ' borta') + (SM.vantar(d) ? ' vantar' : ''), topp);
    if (far && lampa && l) {
      var s = el('input', 'ap-dimmer'); s.type = 'range'; s.min = 1; s.max = 100; s.value = SM.procent(l); s.setAttribute('aria-label', 'Ljusstyrka för ' + d.name);
      var fyll = function () { s.style.setProperty('--p', s.value + '%'); }; fyll();
      s.addEventListener('input', function () { drar = d.id; fyll(); under._utanHojd = true; under.textContent = s.value + ' %'; });
      s.addEventListener('change', function () { drar = ''; SM.dimma(d, Number(s.value)); });
      // Avbryts draget utan att värdet ändrats kommer ingen change
      ['pointerup', 'pointercancel', 'blur'].forEach(function (h) { s.addEventListener(h, function () { setTimeout(function () { if (drar === d.id) { drar = ''; ritaSmart(); } }, 50); }); });
      r.append(s);
    }
    return r;
  }
  /** Lampor och stickproppar som rader, eller som bollar när det är valt i kortets kugghjul (Niklas 2026-12-31). */
  function enhetsdel(id, lista) {
    var k = document.querySelector('.ap-kort[data-id$="' + id + '"]');
    if (!k || k.dataset.vald !== 'bollar' || !window.HubBollar) return el('div', 'ap-enheter', lista.map(enhetsrad));
    return window.HubBollar.rita(k.querySelector('.bo'), lista, SM);
  }
  var drar = '', slacker = false;
  function slackAlla(lista) {
    if (slacker) return;
    slacker = true;
    // En i taget: Smart Life svarar fel när för många kommandon kommer samtidigt
    lista.reduce(function (p, d) { return p.then(function () { return SM.pa(d) ? SM.klick(d) : null; }); }, Promise.resolve()).then(function () { slacker = false; ritaSmart(); });
    ritaSmart();
  }
  function ritaSmart() {
    if (!SM || !C || drar || !framme('smart')) return;
    var alla = SM.enheter(), fel = SM.fel();
    if (!alla) { EGNA.smart.forEach(function (x, i) { fyll(x[0], '', i ? null : el('p', 'dov', fel || 'Hämtar enheterna …')); }); return; }
    function av(t) { return alla.filter(function (d) { return SM.typ(d) === t; }); }
    var lampor = av('lampa'), uttag = av('uttag'), kameror = av('kamera');
    var tanda = lampor.filter(function (d) { return d.online && SM.pa(d); }), slackbara = tanda.filter(SM.styrbar);
    var nu = alla.reduce(function (s, d) { return s + (SM.watt(d) || 0); }, 0);
    var idag = alla.filter(function (d) { return d.todayKwh > 0; }).sort(function (a, b) { return b.todayKwh - a.todayKwh; }), sumIdag = idag.reduce(function (s, d) { return s + d.todayKwh; }, 0);
    var manad = alla.reduce(function (s, d) { return s + (d.monthKwh || 0); }, 0);
    fyll('ap-lampor', !lampor.length ? '' : tanda.length ? tanda.length + (tanda.length === 1 ? ' tänd' : ' tända') : 'alla släckta', lampor.length || fel ? [
      fel ? el('p', 'ap-fel', fel) : null,
      slackbara.length > 1 ? knapp('knapp ap-bred', slacker ? 'Släcker …' : 'Släck alla lampor', function () { slackAlla(slackbara); }) : null,
      enhetsdel('ap-lampor', lampor),
      agare ? null : el('p', 'dov small', 'Bara Niklas kan tända och släcka härifrån.')
    ] : null);
    function kaninKnapp() {                                        // först bland kamerorna, med båda hagarnas stillbilder
      var bilder = SM.kaninKameror().map(SM.bild), har = bilder.every(function (b) { return b && b.url; });
      var k = knapp('ap-kamera', [har ? null : ikon('kamera'), el('span', null, [el('b', null, 'Bunny tracker'), el('small', null, 'Båda hagarna')])], SM.visaKanin);
      if (har) { var par = el('span', 'ap-kanin'); bilder.forEach(function (b) { var i = el('img'); i.src = b.url; i.alt = ''; par.appendChild(i); }); k.prepend(par); }
      k.dataset.vaxer = 'kam:kanin';
      return k;
    }
    fyll('ap-kameror', '', kameror.length && agare ? el('div', 'ap-kameror', (SM.kaninKameror() ? [kaninKnapp()] : []).concat(kameror.map(function (d) {
      var b = SM.bild(d), k = knapp('ap-kamera', [b && b.url ? null : ikon('kamera'), el('span', null, [el('b', null, d.name), el('small', null, !d.online ? 'Svarar inte' : b && b.url ? b.nar : 'Tryck för livebild')])], function () { SM.visaKamera(d); });
      if (b && b.url) { var i = el('img'); i.src = b.url; i.alt = ''; k.prepend(i); }
      k.disabled = !d.online || !d.cameraAllowed;
      k.dataset.vaxer = 'kam:' + d.id;
      return k;
    }))) : null);
    fyll('ap-uttag', '', uttag.length ? enhetsdel('ap-uttag', uttag) : null);
    if (!idag.length) fyll('ap-forbruk', '', null);
    else {
      var mest = idag[0].todayKwh, pris = C.currentSlot(C.prices());
      fyll('ap-forbruk', 'enheter som mäter', [
        el('div', 'ap-tre', [['Just nu', watt(nu), pris && nu ? C.kr(nu / 1000 * pris.p) + ' i timmen' : ''], ['I dag', C.kwh(sumIdag), ''], ['Månaden', C.kwh(manad, 0), '']].map(function (x) {
          return el('div', null, [el('span', 'dov', x[0]), el('b', null, x[1]), x[2] ? el('span', 'dov small', x[2]) : null]);
        })),
        el('div', 'ap-topp', idag.slice(0, 5).map(function (d) {
          var i = el('i'); i.style.width = Math.max(2, d.todayKwh / mest * 100) + '%';
          return el('div', null, [el('span', null, d.name), el('b', null, C.kwh(d.todayKwh, 2)), el('span', 'ap-streck', i)]);
        }))
      ]);
    }
    plats('smart');
  }

  /* ---------- Annat: vädervarningar och prognos (backend/Vader.js) ---------- */
  var NIVA = { RED: 'Röd varning', ORANGE: 'Orange varning', YELLOW: 'Gul varning', MESSAGE: 'Meddelande' }, oppnaVarningar = {};
  function vaderord(k, ljust) {
    return k === 0 ? [ljust ? 'sol' : 'mane', ljust ? 'Sol' : 'Klart'] : k === 1 ? [ljust ? 'sol' : 'mane', 'Mest klart'] : k === 2 ? [ljust ? 'halvklart' : 'moln', 'Halvklart'] :
      k === 45 || k === 48 ? ['dimma', 'Dimma'] : k >= 95 ? ['aska', 'Åska'] : k === 56 || k === 57 || k === 66 || k === 67 ? ['slask', 'Blötsnö eller underkylt regn'] :
      k >= 71 && k <= 77 ? ['sno', 'Snö'] : k === 85 || k === 86 ? ['sno', 'Snöbyar'] : k >= 80 ? ['regn', 'Regnskurar'] : k >= 61 ? ['regn', 'Regn'] : k >= 51 ? ['regn', 'Duggregn'] : ['moln', 'Mulet'];
  }
  function grader(v) { v = Math.round(v); return (v < 0 ? '\u2212' + -v : v) + '°'; }
  function mm(v) { return C.nf(1).format(v) + ' mm'; }
  function dagOrd(t) {
    var n = Math.round((new Date(t).setHours(12, 0, 0, 0) - new Date().setHours(12, 0, 0, 0)) / 864e5);
    return n === 0 ? 'i dag' : n === 1 ? 'i morgon' : n === -1 ? 'i går' : n > 1 && n < 7 ? new Date(t).toLocaleDateString('sv-SE', { weekday: 'long' }) : C.dayName(t);
  }
  function versal(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function varningstid(v) {
    if (v.start && v.start > Date.now()) return versal(dagOrd(v.start)) + ' ' + C.hhmm(v.start) + (v.slut ? ' till ' + (dagOrd(v.slut) === dagOrd(v.start) ? '' : dagOrd(v.slut) + ' ') + C.hhmm(v.slut) : '');
    return v.slut ? 'Pågår till ' + dagOrd(v.slut) + ' ' + C.hhmm(v.slut) : 'Gäller tills vidare';
  }
  /** Det som sägs i stället för innehåll när en källa saknas, eller null. */
  function hinder(s, vad) {
    if (s.data && s.data.saknarPlats) return el('p', 'dov', 'Hemmets läge är inte känt. Ägaren fyller i det under Inställningar, i listan Nycklar.');
    if (s.data) return null;
    return el('p', s.fel ? 'ap-fel' : 'dov', s.fel ? versal(vad) + ' gick inte att hämta: ' + s.fel : 'Hämtar ' + vad + ' …');
  }
  function gammal(s) { return s.fel && s.data ? el('p', 'dov small', 'Kunde inte uppdateras. Hämtat ' + dagOrd(s.data.t) + ' ' + C.hhmm(s.data.t) + '.') : null; }
  function ritaVarning() {
    var s = window.HubOppnaData.las('varningar'), h = hinder(s, 'varningarna');
    if (h) { fyll('ap-varning', '', h); return; }
    var lista = s.data.varningar.filter(function (v) { return !v.slut || v.slut > Date.now(); });
    fyll('ap-varning', '', [
      lista.length ? null : el('div', 'ap-lugnt', [ikon('sol'), el('span', null, [el('b', null, 'Inga varningar'), el('small', 'dov', 'Inget att se upp med här hemma')])]),
      el('div', 'ap-varningar', lista.map(function (v) {
        var id = v.namn + v.start, d = el('details', 'ap-varning ' + v.niva.toLowerCase(), [
          el('summary', null, [ikon('varning'), el('span', null, [el('small', 'ap-niv', NIVA[v.niva] || 'Varning'), el('b', null, v.namn), el('small', 'dov', varningstid(v) + (v.omrade ? ', ' + v.omrade : ''))]), v.texter.length ? ikon('pil') : null])
        ].concat(v.texter.map(function (t) { return el('p', null, [t[0] ? el('b', null, t[0]) : null, t[1]]); })));
        d.open = !!oppnaVarningar[id];
        d.addEventListener('toggle', function () { if (oppnaVarningar[id] !== d.open) { oppnaVarningar[id] = d.open; window.HubKort.layout(vy); } });
        return d;
      })), gammal(s), el('p', 'dov small', 'Källa: SMHI')
    ]);
  }
  function ritaVader() {
    var s = window.HubOppnaData.las('vader'), h = hinder(s, 'prognosen');
    if (h) { fyll('ap-vader', '', h); return; }
    var tim = s.data.timmar.filter(function (x) { return x.t > Date.now() - H; }).slice(0, 24), idag = dagnyckel(Date.now()), dagar = s.data.dagar.filter(function (d) { return d.d >= idag; });
    if (!tim.length || !dagar.length) { fyll('ap-vader', '', el('p', 'dov', 'Prognosen är för gammal, väntar på en ny.')); return; }
    var nu = tim[0], o = vaderord(nu.kod, nu.ljust), lo = Math.min.apply(null, dagar.map(function (d) { return d.min; })), hi = Math.max(lo + 1, Math.max.apply(null, dagar.map(function (d) { return d.max; })));
    var gamla = document.querySelector('.ap-timmar'), x = gamla ? gamla.scrollLeft : 0;
    var rulle = el('div', 'ap-timmar', tim.map(function (t, i) {
      var v = vaderord(t.kod, t.ljust);
      var r = el('div', null, [el('span', 'dov', i ? ('0' + new Date(t.t).getHours()).slice(-2) : 'Nu'), ikon(v[0]), el('b', null, grader(t.temp)), el('span', 'ap-mm', t.regn >= 0.05 ? C.nf(1).format(t.regn) : ''), el('span', 'dov', t.vind == null ? '' : t.vind + ' m/s')]);
      r.setAttribute('role', 'img'); r.setAttribute('aria-label', 'Klockan ' + C.hhmm(t.t) + ', ' + v[1] + ', ' + grader(t.temp) + (t.regn >= 0.05 ? ', ' + mm(t.regn) : ''));
      return r;
    }));
    fyll('ap-vader', '', [
      el('div', 'ap-vadernu', [ikon(o[0]), el('span', 'ap-tal', grader(nu.temp)), el('span', null, [el('b', null, o[1]),
        el('span', 'dov', [nu.kanns == null ? '' : 'Känns som ' + grader(nu.kanns), nu.vind == null ? '' : 'vind ' + nu.vind + ' m/s' + (nu.byar > nu.vind ? ' (' + nu.byar + ')' : '')].filter(Boolean).join(', '))])]),
      rulle,
      el('div', 'ap-dagar', dagar.map(function (d) {
        var v = vaderord(d.kod, true), i = el('i'), t = Date.parse(d.d + 'T12:00');
        i.style.left = (d.min - lo) / (hi - lo) * 100 + '%'; i.style.right = (hi - d.max) / (hi - lo) * 100 + '%';
        var mer = [d.regn >= 0.2 ? mm(d.regn) : '', d.byar >= 10 ? 'byar ' + d.byar + ' m/s' : ''].filter(Boolean).join(', ');
        var ik = ikon(v[0]); ik.title = v[1];
        return el('div', null, [ik, el('span', 'ap-dagnamn', [versal(dagOrd(t)), mer ? el('small', null, mer) : null]), el('span', 'dov', grader(d.min)), el('span', 'ap-spann', i), el('b', null, grader(d.max))]);
      })),
      gammal(s), el('p', 'dov small', 'Blå siffror är nederbörd i millimeter. Källa: ' + s.data.kalla + '.')
    ]);
    rulle.scrollLeft = x;
  }
  function ritaAnnat() {
    if (!C || !window.HubOppnaData || !framme('kameror')) return;
    plats('kameror');
    ritaVarning(); ritaVader();
    ['varningar', 'vader'].forEach(function (k) { window.HubOppnaData.hamta(C, k, ritaAnnat); });
  }

  /* ---------- Översikt: det viktigaste på en rad ---------- */
  function ritaNu() {
    var slots = C.prices(), nu = C.currentSlot(slots), nuL = C.now(), sol = nuL && nuL.vrm, idag = dagnyckel(Date.now());
    var d1 = timmar(slots).filter(function (x) { return dagnyckel(x.t) === idag; }), lampor = SM && SM.enheter();
    var n = nu && d1.length ? niva(nu.p, snitt(d1)) : '';
    var tanda = lampor ? lampor.filter(function (d) { return SM.typ(d) === 'lampa' && d.online && SM.pa(d); }).length : null;
    function bricka(ik, rub, tal, cls, info, flik) { return knapp('ap-bricka', [ikon(ik), el('span', 'dov', rub), el('b', cls, tal), el('small', 'dov', info)], function () { tillFlik(flik); }); }
    fyll('ap-nu', '', el('div', 'ap-brickor', [
      bricka('el', 'Elpris', nu ? C.ore(nu.p) + ' öre' : '–', n, n || 'hämtas', 'el'),
      bricka('lampa', 'Lampor', tanda == null ? '–' : String(tanda), '', tanda === 1 ? 'tänd' : 'tända', 'smart'),
      sol && sol.batterySoc != null ? bricka('el', 'Solbatteri', Math.round(sol.batterySoc) + ' %', sol.batterySoc < 30 ? 'dyrt' : '', sol.pvPower ? 'sol ' + watt(sol.pvPower) : 'ingen sol nu', 'el') : null
    ]));
    plats('now');
  }

  /* ---------- Admin: bara ägaren. Servern kontrollerar varje anrop, det här är bara vägen dit. ---------- */
  var ronny = null, ronnyTid = 0;
  function hamtaRonny() {
    if (Date.now() - ronnyTid < 60000) return;
    ronnyTid = Date.now();
    C.api('hjalpAgare', { gor: 'las' }).then(function (s) {
      ronny = (s.enheter || []).filter(function (e) { return e.grupp === 'ronny' && e.status === 'godkand'; })[0] || false;
      if (ADMINVYER.indexOf(vy) >= 0) ritaAdmin(del('launcher'));
    }).catch(function () { ronnyTid = 0; });
  }
  function sedan(ms) { var m = Math.round((Date.now() - ms) / 60000); return m < 2 ? 'nyss' : m < 60 ? 'för ' + m + ' min sedan' : m < 2160 ? 'för ' + Math.round(m / 60) + ' tim sedan' : 'för ' + Math.round(m / 1440) + ' dagar sedan'; }
  function ritaAdmin(host) {
    if (!agare) { host.replaceChildren(); return; }
    var l = ronny && ronny.lage;
    var flikar = el('div', 'ap-val', [['launcher', 'Enheter'], ['fjarrhjalp', 'Fjärrhjälp'], ['kontakter', 'Kontakter'], ['samtalsappen', 'Samtal'], ['savidden', 'Appen'], ['installningar', 'Hubben']].map(function (x) {
      var b = knapp(null, x[1], function () { tillFlik(x[0]); }); b.setAttribute('aria-pressed', String(vy === x[0])); return b;
    }));
    var delar = [flikar];
    if (vy === 'launcher') {
      if (ronny) delar.push(knapp('ap-hjalp', [ikon('platta'), el('span', null, [el('b', null, 'Hjälp Ronny'), el('small', null, l ? [
        'Plattan hördes av ' + sedan(l.tid), l.batteri >= 0 ? 'batteri ' + l.batteri + ' %' + (l.laddar ? ', laddar' : '') : '', l.wifi ? '' : 'inget wifi just nu'].filter(Boolean).join(', ') : 'Plattan har inte hörts av')]), ikon('pil')],
      function () { window.HubHjalp.visa(ronny); window.scrollTo(0, 0); }));
      delar.push(el('div', 'ap-genvagar', [['gk0', 'Bygge och backend'], ['mk3', 'Enheter'], ['mk2', 'Uppdateringar'], ['mk5', 'Kopior']].map(function (x) {
        return knapp('knapp', x[1], function () {
          var k = document.querySelector('[data-view="launcher"] .kort[data-id="' + x[0] + '"]');
          if (k && k.hidden) { window.HubKort.visa('launcher', x[0], true); }
          if (k) k.scrollIntoView({ block: 'start', behavior: 'smooth' });
        });
      })));
    }
    host.replaceChildren.apply(host, delar);
    // Flikarna rullar i sidled när de inte får plats: den valda ska synas
    var vald = flikar.querySelector('[aria-pressed="true"]');
    if (vald) flikar.scrollLeft = vald.offsetLeft - (flikar.clientWidth - vald.offsetWidth) / 2;
    hamtaRonny();
  }

  /* ---------- Välj kort: gäller bara i appen ---------- */
  function valjKort() {
    var bg = el('div', 'kp-bg ap-kortval'), lista = el('div', 'ap-kortlista'), fler = pahubben() && (vy === 'now' || vy === 'jessi' || vy === 'kameror');
    function stang() { bg.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') stang(); }
    var flik = window.HubKort.sidans().map(function (s) { return s.vy; }).filter(function (v) { var s = document.querySelector('main .view[data-view="' + v + '"]'); return s && !s.hidden; })[0];
    function rita() {
      lista.replaceChildren.apply(lista, window.HubKort.korten(flik, agare).map(function (k) {
        var b = knapp('ap-kortpost', [el('span', null, k.namn), el('span', 'ap-vaxel')], function () { window.HubKort.visa(flik, k.id, k.dold); rita(); tomma.rita(); });
        b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(!k.dold));
        return b;
      }));
    }
    var tomma = window.HubKort.tomKnappar(flik, rita);
    rita();
    var x = knapp('kp-stang', '×', stang); x.setAttribute('aria-label', 'Stäng');
    var r = el('div', 'kp', [el('div', 'kp-huv', [el('b', null, 'Välj kort'), x]), el('p', 'dov', 'Gäller bara i appen på den här enheten. Datorn ändras inte.'), lista,
      el('div', 'kp-fot', [fler ? knapp('knapp', 'Hämta kort från andra flikar', function () { stang(); window.HubKort.laggTill(flik); }) : null, tomma.nod, knapp('knapp prim', 'Klar', stang)])]);
    r.setAttribute('role', 'dialog'); r.setAttribute('aria-label', 'Välj kort');
    bg.append(r); bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.addEventListener('keydown', esc); document.body.append(bg);
  }
  /* Kort som säger samma sak som appens egna kort är bortvalda från början. De går att ta fram igen under Välj kort. */
  var DUBBLETTER = { el: ['pris', 'kostnad', 'psnitt', 'pc1', 'pc3', 'pe3', 'prisdiagram', 'pdiagram', 'smdag', 'smmanad', 'an0'], smart: ['enheter', 'kameror', 'dag', 'manad'] };
  function forstaGangen() {
    if (localStorage.getItem('hub:app:start')) return;
    Object.keys(DUBBLETTER).forEach(function (f) {
      var k = 'hub:kortval:' + f, g = {}; try { g = JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { /* trasigt */ }
      DUBBLETTER[f].forEach(function (id) { (g[id] = g[id] || {}).bort = true; });
      localStorage.setItem(k, JSON.stringify(g));
    });
    localStorage.setItem('hub:app:start', '1');
    localStorage.setItem('hub:app:ny', '1');   // layout.js: en ny installation får ägarens standard, när den finns
  }
  try { forstaGangen(); } catch (e) { /* fullt lager */ }
  /* Kortet Favoriter kom 2027-01-02. Där korten redan har sparade platser läggs det överst en gång, resten ligger kvar i sin ordning under. */
  function favoriterOverst() {
    if (localStorage.getItem('hub:app:fav')) return;
    Object.keys(localStorage).forEach(function (k) {
      if (k.indexOf('hub:kort2:smart:') !== 0) return;
      var s = JSON.parse(localStorage.getItem(k)) || {};
      Object.keys(s).forEach(function (id) { if (s[id] && s[id].y != null) s[id].y += 100; });
      ['sensorer', 'varme', 'ovrigt'].forEach(function (id, i) { if (!s[id]) s[id] = { x: 0, y: 1000 + i * 100 }; });
      s.favoriter = { x: 0, y: 0 }; s._packa = true;
      localStorage.setItem(k, JSON.stringify(s));
    });
    var n = 'hub:kortval:smart', g = JSON.parse(localStorage.getItem(n) || 'null');
    if (g && g._ordning) { g._ordning.unshift('favoriter'); localStorage.setItem(n, JSON.stringify(g)); }
    localStorage.setItem('hub:app:fav', '1');
  }
  try { favoriterOverst(); } catch (e) { /* trasigt: kortet hamnar där det är ledigt */ }

  /* ---------- Androids bakåtknapp: stäng det som ligger överst, annars till Översikt. false = appen går till bakgrunden. ---------- */
  function bak() {
    if (document.fullscreenElement) { document.exitFullscreen(); return true; }
    if (rot.classList.contains('svep-oppen')) { window.HubSvepmeny.stang(); return true; }
    var d = Array.prototype.slice.call(document.querySelectorAll('dialog[open]')).pop();
    if (d) { var x = d.querySelector('.kp-stang'); if (x) x.click(); else d.close(); return true; }
    var bg = Array.prototype.slice.call(document.querySelectorAll('.kp-bg')).pop();
    if (bg) { var s = bg.querySelector('.kp-stang'); if (s) s.click(); else bg.remove(); return true; }
    if (window.HubKortram && window.HubKortram.pa()) { window.HubKortram.stang(); return true; }
    if (document.getElementById('side').hidden) return false;
    if (!pahubben() || vy !== 'now') { tillFlik(!pahubben() ? 'now' : ADMINVYER.indexOf(vy) > 0 ? 'launcher' : 'now'); return true; }
    return false;
  }

  /** Det som följer elpriset. */
  function ritaPris() { if (framme('el')) ritaEl(); if (vy === 'now') ritaNu(); }

  window.HubAppen = {
    skala: SKALA, egnaKort: egnaKort, bak: bak, valjKort: valjKort,
    enhet: function () { var m = /Android [\d.]+; ([^;)]+?)(?: Build\/| wv|[;)])/.exec(navigator.userAgent); return 'Appen (' + (m ? m[1] : 'Android') + ')'; },
    /* Till layout.js och sidan Savidden-appen */
    val: function () { return JSON.parse(JSON.stringify(VAL)); }, sattVal: sattVal, flikar: FLIKAR,
    arAgare: function () { return agare; },
    agare: function (ja, arJessi) { if (agare !== !!ja || jessi !== !!arJessi) { agare = !!ja; jessi = !!arJessi; if (document.body) ritaRad(); } },
    smart: function (api) { SM = api; if (C) { ritaSmart(); if (vy === 'now') ritaNu(); } },
    render: function (core, v, ag) {
      C = core; vy = v; agare = !!ag;
      ritaRad(); visaDelar();
      ritaPris(); ritaSmart(); ritaAnnat(); if (ADMINVYER.indexOf(v) >= 0) ritaAdmin(del('launcher'));
    },
    /* Recept delat från en annan app. Adressen kommer utifrån: bara https, och servern avgör vilka sidor som går att läsa. */
    delad: function (url) {
      if (!C) return false;   // sidan är inte klar än, appen frågar igen
      if (!/^https:\/\/\S{4,500}$/.test(url)) return true;
      tillFlik('recept');
      C.api('recept', { op: 'spara', url: url }).then(function () { window.HubRecept.ritaOm(); }, function (e) { window.alert('Receptet gick inte att spara: ' + e.message); });
      return true;
    }
  };
  /** Reglerna gäller datorns meny och inloggningen. Menyn syns inte i appen, och inloggningen har en egen klass i appen.css. */
  function forenkla() {
    // Ljusa toningar på kort blandas med --platta. Den är genomskinlig (samma utseende som i webben) utom i Grafit, där allt ska vara täckande.
    function tackande(st, namn) {
      var v = st.getPropertyValue(namn);
      if (v.indexOf('var(--ink)') < 0) return;
      st.setProperty(namn, v.replace(/rgb\(var\(--ink\)\s*\/\s*([\d.]+)\)/g, function (_, a) { return 'color-mix(in srgb, rgb(var(--ink)) ' + +(a * 100).toFixed(1) + '%, var(--platta))'; }), st.getPropertyPriority(namn));
    }
    function rensa(l) {
      for (var i = l.cssRules.length - 1; i >= 0; i--) {
        var r = l.cssRules[i];
        if (r.selectorText) {
          if (/\bbody[^,]*#_/.test(r.selectorText)) { l.deleteRule(i); continue; }   // lägena sköts i appen.css
          tackande(r.style, 'background'); tackande(r.style, 'background-color');
        } else if (r.cssRules) rensa(r);
      }
    }
    Array.prototype.forEach.call(document.styleSheets, function (m) { try { rensa(m); } catch (e) { /* stilmallen är inte hämtad */ } });
  }
  document.addEventListener('DOMContentLoaded', function () {
    forenkla();
    [['side', 'ap-inne'], ['login', 'ap-inlogg']].forEach(function (x) {
      var e = document.getElementById(x[0]), satt = function () { document.body.classList.toggle(x[1], !!e && !e.hidden); };
      satt(); if (e) new MutationObserver(satt).observe(e, { attributes: true, attributeFilter: ['hidden'] });
    });
    if (!pahubben()) ritaRad();
    var l = document.getElementById('layout-knapp');
    if (l) { var k = knapp('knapp', 'Välj kort', valjKort); k.id = 'ap-valj'; l.after(k); }
  });
  // Priset och tiderna ska stämma när timmen byts, även om sidan bara ligger framme
  setInterval(function () { if (!document.hidden && C && !document.getElementById('app').hidden) { ritaPris(); ritaAnnat(); } }, 60000);
})();
