/* Sidan Jessis grejer (Niklas 2026-12-29), kortet Utskrifter: färdiga bujosidor i A5 att skriva ut för valfri tid.
 * Sidorna ritas av bujo.js i utskrift.html, här som förhandsvisning i en ram. Valen sparas i webbläsaren, inget skickas till hubben.
 * Fler saker till Jessi läggs som nya kort i samma vy i index.html. */
(function () {
  'use strict';
  var C = null, dagar = null, dagfel = '', hamtar = false, NYCKEL = 'hub:bujo', BILD = 'hub:bujo:bild', ritat = false, ram = null, delar = {}, val;
  var KRYSS = [['namn', 'Namnsdagar'], ['temadagar', 'Temadagar, som kanelbullens dag'], ['manen', 'Månens faser'], ['manader', 'Ett uppslag för varje månad'], ['hal', 'Ringar där hålen ska sitta']];
  var PLATSER = [['ls', 'Listan bredvid veckan'], ['ms', 'Månadens sida'], ['es', 'Månadens extrasida']], galler = 0, visa = 'vecka';   // galler: 0 = alla månader
  var PAPPER = [['a4', 'A4, dubbelsidigt, klipps i mitten'], ['a5', 'A5, dubbelsidigt'], ['enkel', 'A4, enkelsidigt, klipps i mitten']];

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function knapp(text, cls, fn) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function tva(x) { return ('0' + x).slice(-2); }
  function las() {
    var nu = new Date(), nasta = new Date(nu.getFullYear(), nu.getMonth() + (nu.getDate() > 19 ? 1 : 0), 1), s = {};   // sent i månaden är det nästa man vill ha
    try { s = JSON.parse(localStorage.getItem(NYCKEL)) || {}; } catch (e) { /* trasigt */ }
    var v = { tid: 'manad', man: nasta.getMonth() + 1, ar: nasta.getFullYear(), fran: '', till: '', tema: 'arstid', papper: 'a4', namn: true, temadagar: true, manen: true, hal: true, manader: true, sidor: {}, utan: [] };
    ['tema', 'papper', 'namn', 'temadagar', 'manen', 'hal', 'manader'].forEach(function (k) { if (typeof s[k] === typeof v[k]) v[k] = s[k]; });
    Object.keys(s.sidor || {}).forEach(function (k) { if (/^[lme]s\d*$/.test(k) && typeof s.sidor[k] === 'string') v.sidor[k] = s.sidor[k]; });
    if (Array.isArray(s.utan)) v.utan = s.utan.map(String);   // födelsedagar som inte ska med: bara deras id sparas här
    if (!PAPPER.some(function (p) { return p[0] === v.papper; })) v.papper = 'a4';
    v.fran = v.ar + '-' + tva(v.man) + '-01'; v.till = slut(v.ar, v.man);
    return v;
  }
  function spara() { try { localStorage.setItem(NYCKEL, JSON.stringify({ tema: val.tema, papper: val.papper, namn: val.namn, temadagar: val.temadagar, manen: val.manen, hal: val.hal, manader: val.manader, sidor: val.sidor, utan: val.utan })); } catch (e) { /* fullt */ } }
  function slut(ar, man) { return ar + '-' + tva(man) + '-' + tva(new Date(ar, man, 0).getDate()); }
  function bild() { try { return localStorage.getItem(BILD); } catch (e) { return null; } }
  function tider() {
    if (val.tid === 'manad') return [val.ar + '-' + tva(val.man) + '-01', slut(val.ar, val.man)];
    if (val.tid === 'ar') return [val.ar + '-01-01', val.ar + '-12-31'];
    return [val.fran, val.till];
  }
  function fel() {
    var t = tider(), a = Bujo.tid(t[0]), b = Bujo.tid(t[1]);
    return a === null || b === null ? 'Välj båda datumen.' : b < a ? 'Slutdatumet ligger före startdatumet.' : b - a > 800 * 864e5 ? 'Välj högst två år åt gången.' : '';
  }
  function fraga() {
    var t = tider(), q = new URLSearchParams({ fran: t[0], till: t[1], tema: val.tema, papper: val.papper });
    KRYSS.forEach(function (k) { if (!val[k[0]]) q.set(k[0], '0'); });
    Object.keys(val.sidor).forEach(function (k) { q.set(k, val.sidor[k]); });
    (dagar || []).forEach(function (f) { if (val.utan.indexOf(f.id) < 0) q.append('fest', f.man + '-' + f.d + '-' + (f.ar || '') + '-' + f.namn); });
    return q.toString();
  }
  function iAppen() { return document.documentElement.classList.contains('appen') || /SaviddenApp\//.test(navigator.userAgent); }

  /* ---------- Kortet ---------- */
  function valjare(poster, nu, namn, fn) {
    var s = el('select'); s.setAttribute('aria-label', namn);
    poster.forEach(function (p) { var o = el('option', null, p[1]); o.value = p[0]; s.appendChild(o); });
    s.value = String(nu); s.addEventListener('change', function () { fn(s.value); andrad(); });
    return s;
  }
  function datum(k, namn) {
    var l = el('label', 'jg-datum', namn), f = el('input'); f.type = 'date'; f.value = val[k]; f.min = '2020-01-01'; f.max = '2099-12-31';
    f.addEventListener('change', function () { val[k] = f.value; andrad(); }); l.appendChild(f); return l;
  }
  function ritaTid() {
    var ar = [], nu = new Date().getFullYear(); for (var i = nu - 1; i <= nu + 5; i++) ar.push([i, String(i)]);
    delar.lagen.replaceChildren.apply(delar.lagen, [['manad', 'En månad'], ['ar', 'Hela året'], ['eget', 'Eget']].map(function (x) {
      var b = knapp(x[1], val.tid === x[0] ? 'active aktiv' : '', function () { if (x[0] === 'eget' && val.tid !== 'eget') { var t = tider(); val.fran = t[0]; val.till = t[1]; } val.tid = x[0]; ritaTid(); andrad(); });
      b.setAttribute('aria-pressed', String(val.tid === x[0])); return b;
    }));
    delar.tid.replaceChildren.apply(delar.tid, val.tid === 'eget' ? [datum('fran', 'Från och med'), datum('till', 'Till och med')] :
      (val.tid === 'manad' ? [valjare(Bujo.MAN.map(function (m, i) { return [i + 1, m]; }), val.man, 'Månad', function (v) { val.man = +v; })] : []).concat(valjare(ar, val.ar, 'År', function (v) { val.ar = +v; })));
  }
  /** Vilken sorts sida som ligger var, för alla månader eller en i taget. En egen månad går före. */
  function ritaSidor() {
    var man = valjare([[0, 'Alla månader']].concat(Bujo.MAN.map(function (m, i) { return [i + 1, m + (PLATSER.some(function (p) { return val.sidor[p[0] + (i + 1)]; }) ? ' (egen)' : '')]; })), galler, 'Gäller', function (v) { galler = +v; ritaSidor(); });
    delar.sidor.replaceChildren.apply(delar.sidor, [falt('Gäller', man)].concat(PLATSER.map(function (p) {
      var sorter = Bujo.SORTER.filter(function (s) { return p[0] !== 'ls' || !s.manad; }).map(function (s) { return [s.id, s.namn]; }), k = p[0] + (galler || '');
      if (galler) sorter.unshift(['', 'Samma som alla månader']);
      return falt(p[1], valjare(sorter, val.sidor[k] || (galler ? '' : Bujo.FORVAL[p[0]]), p[1], function (v) {
        if (v && !(!galler && v === Bujo.FORVAL[p[0]])) val.sidor[k] = v; else delete val.sidor[k];
        visa = p[0] === 'ls' ? 'vecka' : 'manad'; ritaVisa(); if (galler) ritaSidor();
      }));
    })));
  }
  /* ---------- Födelsedagar: ligger privat i hubben (backend Dagar.js), aldrig i koden eller i webbläsarens lager ---------- */
  function dagAnrop(p, klar) {
    if (hamtar || !C) return;
    hamtar = true;
    C.api('hubbDagar', p).then(function (d) { dagar = d.dagar || []; dagfel = ''; hamtar = false; if (klar) klar(); ritaDagar(); andrad(); }, function (e) {
      hamtar = false; dagfel = /Okänd|unknown/i.test(e.message) ? 'Födelsedagarna kommer om några minuter, hubben uppdateras.' : e.message; ritaDagar();
    });
  }
  function nyttId() { var a = crypto.getRandomValues(new Uint8Array(8)), s = ''; a.forEach(function (x) { s += ('0' + x.toString(16)).slice(-2); }); return s; }
  function ritaDagar() {
    var h = delar.dagar; if (!h) return;
    h.replaceChildren.apply(h, (dagar || []).map(function (f) {
      var r = el('div', 'jg-dag'), l = el('label'), c = el('input'), b = knapp('Ta bort', 'jg-bort', function () {
        if (b.dataset.saker) { dagAnrop({ gor: 'bort', id: f.id }); return; }
        b.dataset.saker = '1'; b.textContent = 'Tryck igen'; setTimeout(function () { delete b.dataset.saker; b.textContent = 'Ta bort'; }, 4000);
      });
      c.type = 'checkbox'; c.checked = val.utan.indexOf(f.id) < 0; b.setAttribute('aria-label', 'Ta bort ' + f.namn);
      c.addEventListener('change', function () { val.utan = val.utan.filter(function (x) { return x !== f.id; }); if (!c.checked) val.utan.push(f.id); andrad(); });
      l.append(c, f.namn + ', ' + f.d + ' ' + Bujo.MAN[f.man - 1].toLowerCase()); r.append(l, b); return r;
    }).concat(dagfel ? el('p', 'muted small', dagfel) : dagar ? [] : el('p', 'muted small', 'Hämtar födelsedagarna …')));
  }
  function dagform() {
    var f = el('form', 'jg-ny'), namn = el('input'), d = el('input'), ar = el('input'), m = el('select');
    namn.maxLength = 30; namn.placeholder = 'Namn'; namn.required = true; namn.setAttribute('aria-label', 'Namn'); namn.autocomplete = 'off';
    d.type = 'number'; d.min = 1; d.max = 31; d.required = true; d.placeholder = 'Dag'; d.setAttribute('aria-label', 'Dag');
    ar.type = 'number'; ar.min = 1900; ar.max = new Date().getFullYear(); ar.placeholder = 'Födelseår (valfritt)'; ar.setAttribute('aria-label', 'Födelseår, valfritt');
    m.setAttribute('aria-label', 'Månad'); Bujo.MAN.forEach(function (x, i) { var o = el('option', null, x); o.value = i + 1; m.appendChild(o); });
    var b = el('button', 'rc-knapp', 'Lägg till'); b.type = 'submit';
    f.append(namn, d, m, ar, b);
    f.addEventListener('submit', function (e) { e.preventDefault(); dagAnrop({ gor: 'ny', id: nyttId(), namn: namn.value, man: +m.value, d: +d.value, ar: ar.value ? +ar.value : null }, function () { f.reset(); }); });
    var ruta = el('details', 'jg-lagg'); ruta.append(el('summary', null, 'Lägg till en födelsedag'), f); return ruta;
  }
  function falt(namn, inne) { var l = el('label', 'jg-datum', namn); l.appendChild(inne); return l; }
  function ritaVisa() {
    delar.visa.replaceChildren.apply(delar.visa, [['vecka', 'Vecka'], ['manad', 'Månad']].map(function (x) {
      var b = knapp(x[1], visa === x[0] ? 'active aktiv' : '', function () { visa = x[0]; ritaVisa(); andrad(); }); b.setAttribute('aria-pressed', String(visa === x[0])); return b;
    }));
  }
  function temaknapp(id, namn, prov) {
    var b = knapp('', 'jg-tema', function () { val.tema = id; ritaTeman(); andrad(); });
    var ruta = el('span', 'jg-prov'); prov(ruta);
    b.append(ruta, el('span', 'jg-namn', namn)); b.setAttribute('aria-pressed', String(val.tema === id));
    return b;
  }
  function ritaTeman() {
    var b = bild(), alla = [temaknapp('arstid', 'Byter varje månad', function (r) {
      ['m1', 'm4', 'm8', 'm12'].forEach(function (id) { var d = el('i'); d.innerHTML = Bujo.prov(id); r.appendChild(d); }); r.classList.add('jg-fyra');
    })].concat(Bujo.TEMAN.map(function (t) { return temaknapp(t.id, t.namn, function (r) { r.innerHTML = Bujo.prov(t.id); }); }));
    if (b) alla.push(temaknapp('egen', 'Egen bild', function (r) { var i = el('img'); i.src = b; i.alt = ''; r.appendChild(i); }));
    delar.teman.replaceChildren.apply(delar.teman, alla);
    delar.valjBild.textContent = b ? 'Byt egen bild' : 'Välj egen bild';
    delar.taBort.hidden = !b;
  }
  /** Bilden beskärs till listens form och krymps, så att den ryms i webbläsarens lager. Den lämnar aldrig enheten. */
  function lasBild(fil) {
    var url = new FileReader(); delar.fel.textContent = '';
    url.onerror = trasig;
    url.onload = function () {
      var i = new Image(); i.onerror = trasig;
      i.onload = function () {
        var c = document.createElement('canvas'), W = 1536, H = 180, s = Math.max(W / i.naturalWidth, H / i.naturalHeight), x = c.getContext('2d');
        c.width = W; c.height = H; x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
        x.drawImage(i, (W - i.naturalWidth * s) / 2, (H - i.naturalHeight * s) / 2, i.naturalWidth * s, i.naturalHeight * s);
        try { localStorage.setItem(BILD, c.toDataURL('image/jpeg', .86)); } catch (e) { delar.fel.textContent = 'Bilden fick inte plats i webbläsaren.'; return; }
        val.tema = 'egen'; ritaTeman(); andrad();
      };
      i.src = url.result;
    };
    function trasig() { delar.fel.textContent = 'Bilden gick inte att läsa. Prova en JPG eller PNG.'; }
    url.readAsDataURL(fil);
  }

  function andrad() {
    spara();
    var f = fel(), t = tider(); delar.fel.textContent = f; delar.skriv.disabled = !!f;
    if (f) { delar.antal.textContent = ''; return; }
    var v = Bujo.veckor(Bujo.tid(t[0]), Bujo.tid(t[1])).length, S = Bujo.steg(val.papper, Bujo.plan({ fran: Bujo.tid(t[0]), till: Bujo.tid(t[1]), manader: val.manader }).length);
    delar.antal.textContent = v + (v === 1 ? ' vecka, ' : ' veckor, ') + S.ark + (val.papper === 'a5' ? ' A5-ark' : ' A4-ark');
    delar.steg.replaceChildren.apply(delar.steg, S.steg.map(function (x) { return el('li', null, x); }));
    delar.hur.textContent = S.info; delar.hur.hidden = !S.info;
    var w = ram.contentWindow;
    if (w && w.Utskrift) w.Utskrift.forhand(fraga() + '&visa=' + visa + (galler ? '&visaman=' + galler : ''));
  }
  function skriv() {
    var mal = 'utskrift.html#' + fraga();
    // Appen öppnar bara adresser utanför hubben i webbläsaren. Med http räknas den dit, och GitHub skickar vidare till https.
    if (iAppen()) location.href = new URL(mal, location.href).href.replace(/^https:/, 'http:');
    else window.open(mal, '_blank');
  }
  /** Tillbaka till det som gällde från början. Födelsedagarna och den egna bilden ligger kvar, men bilden är inte vald. */
  function aterstall() {
    var b = delar.nollstall;
    if (!b.dataset.saker) { b.dataset.saker = '1'; b.textContent = 'Tryck igen för att återställa'; setTimeout(function () { delete b.dataset.saker; b.textContent = 'Återställ till standard'; }, 4000); return; }
    try { localStorage.removeItem(NYCKEL); } catch (e) { /* spärrat */ }
    val = las(); galler = 0; visa = 'vecka'; bygg(delar.host);
  }
  function bygg(host) {
    ritat = true; delar.host = host; delar.nollstall = knapp('Återställ till standard', 'rc-knapp', aterstall);
    var vanster = el('div', 'jg-val'), hoger = el('div', 'jg-visa'), fil = el('input'); fil.type = 'file'; fil.accept = 'image/*'; fil.hidden = true;
    fil.addEventListener('change', function () { if (fil.files[0]) lasBild(fil.files[0]); fil.value = ''; });
    delar.lagen = el('div', 'seg'); delar.visa = el('div', 'seg'); delar.sidor = el('div', 'jg-sidor'); delar.dagar = el('div', 'jg-kryss'); delar.visa.setAttribute('role', 'group'); delar.visa.setAttribute('aria-label', 'Visa uppslag'); delar.tid = el('div', 'jg-tid'); delar.teman = el('div', 'jg-teman'); delar.fel = el('p', 'error jg-fel'); delar.fel.setAttribute('role', 'alert');
    delar.valjBild = knapp('', 'rc-knapp', function () { fil.click(); });
    delar.taBort = knapp('Ta bort egen bild', 'rc-knapp', function () { localStorage.removeItem(BILD); if (val.tema === 'egen') val.tema = 'arstid'; ritaTeman(); andrad(); });
    delar.skriv = knapp('Skriv ut', 'rc-knapp rc-prim', skriv); delar.antal = el('span', 'muted small'); delar.hur = el('p', 'muted small'); delar.steg = el('ol', 'jg-steg');
    var app = el('p', 'muted small', 'Appen kan inte skriva ut själv, så sidorna öppnas i webbläsaren. En egen bild följer inte med dit.'); app.hidden = !iAppen();
    var kryss = el('div', 'jg-kryss');
    KRYSS.forEach(function (k) { var l = el('label'), c = el('input'); c.type = 'checkbox'; c.checked = val[k[0]]; c.addEventListener('change', function () { val[k[0]] = c.checked; andrad(); }); l.append(c, k[1]); kryss.appendChild(l); });
    var bilder = el('div', 'jg-rad'); bilder.append(delar.valjBild, delar.taBort, fil);
    var ut = el('div', 'jg-rad'); ut.append(delar.skriv, delar.antal);
    vanster.append(el('h3', null, 'Tid'), delar.lagen, delar.tid, el('h3', null, 'Med på sidorna'), kryss, el('h3', null, 'Födelsedagar'), delar.dagar, dagform(), el('h3', null, 'Sidorna'), delar.sidor, el('h3', null, 'Papper'), valjare(PAPPER, val.papper, 'Papper', function (v) { val.papper = v; }), delar.fel, ut, app, el('h3', null, 'Så gör du'), delar.steg, delar.hur, delar.nollstall);
    ram = el('iframe', 'jg-ram'); ram.title = 'Så ser ett uppslag ut'; ram.tabIndex = -1; ram.src = 'utskrift.html#forhand=1&' + fraga();
    ram.addEventListener('load', function () { andrad(); });
    hoger.append(delar.visa, ram, el('h3', null, 'Bildlist'), delar.teman, bilder);
    host.replaceChildren(vanster, hoger);
    ritaDagar(); dagAnrop({ gor: 'las' }); ritaTid(); ritaSidor(); ritaVisa(); ritaTeman(); andrad();
  }

  window.HubJessi = {
    /** Utloggad: namnen ska inte ligga kvar på sidan. */
    glom: function () { dagar = null; dagfel = ''; ritat = false; ram = null; delar = {}; var h = document.querySelector('.jg'); if (h) h.replaceChildren(); },
    render: function (core) {
    C = core;
    var k = window.HubKort && HubKort.visad('jessi', 'utskrifter'), host = k && k.querySelector('.jg');
    if (host && !ritat) { val = las(); bygg(host); }
  } };
})();
