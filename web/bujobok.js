/* Fliken Bujjo på Jessis grejer (Niklas 2026-12-29): en bujo att bläddra och skriva i direkt på skärmen, som en riktig filofax med ringar och flikar.
 *
 * Sidorna är desamma som i Bujjo utskrifter och ritas av bujo.js, så alla sidsorter, veckoupplägg, årsöversikter och teman går att välja här också, även
 * nya som läggs till där. lasSida() läser den färdiga sidan: prickade linjer går att skriva på, små stängda rutor går att bocka i, och de osynliga ytorna
 * dagyta och loggyta talar om vilken dag något hör till. Det som skrivs på en dag är en post och syns därför på alla sidor som visar dagen: veckan,
 * månaden och året. Resten hör till sin sida.
 *
 * Allt sparas i hubben (backend/Bujon.js, åtgärden hubbBujo), en bok per inloggning. Här ligger innehållet bara i minnet, aldrig i webbläsarens lager.
 * Måtten är millimeter på en A5-sida, som i bujo.js. */
(function () {
  'use strict';
  var DYGN = 864e5, B = 148, H = 210, NS = 'http://www.w3.org/2000/svg', N = 8;   // N = remsor per blad, så att pappret böjer sig
  var C = null, rot = null, bok = null, delar = {}, matt = { w: 0, h: 0, mm: 1, enkel: false }, varv = 0;
  var data = {}, ko = [], pagar = false, hamtas = {}, fel = '', kal = null, delade = [], kalTid = 0, dagTid = {}, fest = [], kanDagar = false, timer = null, sparTimer = null, lyssnare = [];
  var delaMed = '';   // namnet på den man kan dela med, tomt för andra än Niklas och Jessi
  var drar = null;   // det som just nu dras: { id: pekaren, om: sidorna ska ritas om när det är släppt }
  var ar = 0, sidor = [], i = 0, oppen = false, oppnar = false, bladdrar = null, hel = false, lada = '', bytSida = 'h', loggman = '', nyss = {}, elev = {}, skriver = null;
  var FARGER = [['blyerts', '#3c4048'], ['blå', '#1f4fa8'], ['lila', '#7b3fb5'], ['rosa', '#cf3a78'], ['grön', '#2c7d52'], ['röd', '#c4302b']];
  var MARK = [['gul', '#ffe34d'], ['rosa', '#ffabcd'], ['grön', '#aeea94'], ['blå', '#9cd8ff'], ['orange', '#ffc27a']], mark = null;   // mark = vad ett klick gör när pennan markerar: { mk: färg, ft: 1 }, en av dem eller båda, eller { sudda: 1 }
  var PARMAR = [['vin', 'Vinröd'], ['cognac', 'Cognac'], ['svart', 'Svart'], ['lila', 'Lila'], ['gron', 'Mossgrön'], ['rosa', 'Puderrosa']];
  var HUMOR = ['', 'Låg', 'Trött', 'Okej', 'Bra', 'Toppen'], PLATS = { ls: 'Listan', vecka: 'Veckan', es: 'Extrasidan', ms: 'Månaden', as: 'Årsöversikten', fs: 'Försättssidan', e: 'Den egna sidan' };
  var IK = {
    sok: '<circle cx="11" cy="11" r="6"/><path d="M15.5 15.5L20 20"/>', fram: '<path d="M9 5l7 7-7 7"/>', bak: '<path d="M15 5l-7 7 7 7"/>', idag: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4M12 13.5v3"/>', penna: '<path d="M4 20l1-4L16 5l3 3L8 19zM14 7l3 3"/>',
    klister: '<path d="M5 4h14v9l-6 7H5zM13 20v-7h6"/>', sida: '<path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5"/>', ny: '<path d="M6 3h9l4 4v14H6zM15 3v4h4M12.500 11v6M9.500 14h6"/>', parm: '<path d="M7 3h11a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 3v18M3 7h4M3 12h4M3 17h4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', stor: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', stang: '<path d="M6 6l12 12M18 6L6 18"/>'
  };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function knapp(text, cls, fn) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function ikon(id) { return '<svg viewBox="0 0 24 24" aria-hidden="true">' + IK[id] + '</svg>'; }
  function ikonknapp(id, namn, fn, text) { var b = knapp('', 'bb-kn', fn); b.innerHTML = ikon(id); if (text) b.append(el('span', null, text)); b.setAttribute('aria-label', namn); b.title = namn; return b; }
  function sv(tag, a, text) { var e = document.createElementNS(NS, tag); for (var k in a) e.setAttribute(k, a[k]); if (text != null) e.textContent = text; return e; }
  function r1(x) { return Math.round(x * 10) / 10; }
  function r2(x) { return Math.round(x * 100) / 100; }
  function tva(x) { return ('0' + x).slice(-2); }
  function id8() { var s = ''; crypto.getRandomValues(new Uint8Array(4)).forEach(function (x) { s += ('0' + x.toString(16)).slice(-2); }); return s; }
  function idag() { return Bujo.tid(new Date().toLocaleDateString('sv-SE')); }
  function man(t) { return Bujo.iso(t).slice(0, 7); }
  function dagText(d) { var x = Bujo.del(Bujo.tid(d)); return x.d + ' ' + Bujo.MAN[x.man - 1].toLowerCase(); }
  function lugn() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
  function kortet() { var k = window.HubKort && HubKort.visad('bujobok', 'boken'); return k && k.querySelector('.bb'); }
  function klam(x, a, b) { return Math.max(a, Math.min(b, x)); }

  /* ---------- Innehållet ---------- */
  function p_(fil) { return (data[fil] || {}).p || {}; }
  function val() {
    var v = p_('alltid')['v:val'];
    if (!v) { v = {}; try { var s = JSON.parse(localStorage.getItem('hub:bujo')) || {}; v = { tema: s.tema === 'egen' ? 'arstid' : s.tema, namn: s.namn, temadagar: s.temadagar, manen: s.manen, sidor: s.sidor }; } catch (e) { /* inget valt i utskrifterna */ } }
    return { tema: v.tema || 'arstid', namn: v.namn !== false, temadagar: v.temadagar !== false, manen: v.manen !== false, sidor: Object.assign({}, v.sidor), parm: v.parm || 'vin', mork: !!v.mork, penna: v.penna || FARGER[1][1] };
  }
  /* ---------- Mörka sidor (Niklas 2026-12-29). Valet ligger i boken och gäller därför även widgeten. Utskrifterna är alltid ljusa ----------
     Sidorna ritas som vanligt och färgas om sist. Figurer, bildlister och klistermärken behåller sina färger. */
  var morkt = {};
  /** Färgen i mörkt. typ: 'text', 'linje' (streck och ramar) eller 'yta'. Kulören är densamma, ljusheten vänds. */
  function mork(f, typ) {
    var k = f + typ, m; if (morkt[k]) return morkt[k]; if (!(m = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(f || ''))) return f;
    var a = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1], R = [0, 2, 4].map(function (i) { return parseInt(a.substr(i, 2), 16) / 255; }), hog = Math.max.apply(null, R), lag = Math.min.apply(null, R), L = (hog + lag) / 2, d = hog - lag, S = d ? d / (1 - Math.abs(2 * L - 1)) : 0,
      H_ = !d ? 0 : hog === R[0] ? ((R[1] - R[2]) / d + 6) % 6 : hog === R[1] ? (R[2] - R[0]) / d + 2 : (R[0] - R[1]) / d + 4, gra = d < (typ === 'yta' ? .02 : .1);
    if (gra) { H_ = typ === 'yta' ? 4.4 : .7; S = .1; }
    if (typ === 'text') L = gra ? (L < .3 ? .9 : L < .6 ? .68 : Math.max(L, .8)) : Math.max(L, .74); else if (typ === 'linje') L = gra ? (L < .2 ? .56 : L < .4 ? .5 : .38) : L < .6 ? Math.max(L, .64) : .5; else { L = L > .97 ? .19 : L > .6 ? .23 : L; S = Math.min(S, .32); }
    if (typ === 'text' && !gra) S = Math.min(S, .85);
    return (morkt[k] = 'hsl(' + Math.round(H_ * 60) + ' ' + Math.round(S * 100) + '% ' + Math.round(L * 100) + '%)');
  }
  /** Bläckets färg på sidorna som de är nu. */
  function black(f) { return val().mork ? mork(f, 'text') : f; }
  function morkna(svg) {
    [].forEach.call(svg.querySelectorAll('text, tspan, path, rect, circle, ellipse'), function (e) {
      if (e.closest('defs, clipPath, g[transform], g[clip-path]') && !e.closest('.bb-ifyllt')) { if (e.tagName === 'rect' && +e.getAttribute('width') > 20 && /^#f/i.test(e.getAttribute('fill'))) e.setAttribute('fill', mork(e.getAttribute('fill'), 'yta')); return; }   // festrutans botten
      if (e.closest('.bb-los[data-m]:not([data-m=""])') || e.classList.contains('smal60')) return;
      var f = e.getAttribute('fill'), l = e.getAttribute('stroke'), t = e.tagName;
      if (t === 'text' || t === 'tspan') { if (f) e.setAttribute('fill', mork(f, 'text')); else if (t === 'text') e.setAttribute('fill', mork('#222', 'text')); return; }
      if (e.classList.contains('bb-mk')) { e.setAttribute('stroke-opacity', .34); return; }
      if (l) e.setAttribute('stroke', mork(l, e.closest('.bb-ifyllt') ? 'text' : +e.getAttribute('stroke-width') > 2 ? 'yta' : 'linje'));   // breda streck är tonade rader
      if (f && f !== 'none' && f !== 'transparent') e.setAttribute('fill', t === 'circle' && !l && !e.closest('.bb-ifyllt') ? mork(f, 'linje') : e.closest('.bb-ifyllt') ? mork(f, 'text') : t === 'circle' && f === '#222' ? '#17151b' : t === 'circle' && f === '#fff' ? '#efeade' : mork(f, 'yta'));
    });
    [].forEach.call(svg.querySelectorAll('use'), function (e) { e.setAttribute('opacity', .82); });
  }
  function utseende() { var v = val(); bok.dataset.parm = v.parm; if (rot) rot.classList.toggle('mork', v.mork); if (delar.penna) delar.penna.style.setProperty('--f', black(v.penna)); }
  function sattVal(fn) { var v = val(); fn(v); satt('alltid', 'v:val', v); }
  /** logg: raden hubben skriver i loggen, null = ta bort raden, utelämnad = rör inte loggen. */
  function satt(fil, k, v, logg) {
    var d = data[fil] || (data[fil] = { v: -1, p: {} });
    if (v == null) delete d.p[k]; else d.p[k] = v;
    ko = ko.filter(function (a) { return a.skickas || a.fil !== fil || a.k !== k || logg === undefined && a.logg !== undefined; });
    var a = { fil: fil, k: k, v: v == null ? null : v }; if (logg !== undefined) a.logg = logg;
    ko.push(a); fel = '';
    clearTimeout(sparTimer); sparTimer = setTimeout(skicka, 700);
    ritaOm(); sag();
  }
  function skicka() {
    if (!C || pagar || !ko.length) return;
    var med = [], tecken = 0;
    ko.some(function (a) { tecken += JSON.stringify(a).length; if (med.length && (tecken > 7000 || med.length >= 40)) return true; a.skickas = true; med.push(a); });
    pagar = true; ritaStatus();
    var mitt = varv;
    C.api('hubbBujo', { andra: med.map(function (a) { var x = { fil: a.fil, k: a.k, v: a.v }; if (a.logg !== undefined) x.logg = a.logg; return x; }) }).then(function (d) {
      if (mitt !== varv) return;
      ko = ko.filter(function (a) { return med.indexOf(a) < 0; }); fel = '';
      Object.keys(d.sparat || {}).forEach(function (f) { if (data[f]) data[f].v = data[f].v === d.sparat[f] - 1 ? d.sparat[f] : -1; });   // -1: någon annan enhet har också skrivit, hämta om
      hamta();
    }, function (e) { if (mitt !== varv) return; med.forEach(function (a) { a.skickas = false; }); felet(e); sparTimer = setTimeout(skicka, 15000); })
      .then(function () { if (mitt !== varv) return; pagar = false; ritaStatus(); if (ko.length && !fel) skicka(); });
  }
  function felet(e) { var t = String(e && e.message || 'Hubben svarar inte').replace(/\.$/, ''); fel = /Okänd åtgärd/.test(t) ? 'Hubben håller på att uppdateras, det tar några minuter' : t; ritaStatus(); }
  /** Filerna som det som syns behöver, och sidorna närmast. */
  function behov() {
    var f = { alltid: 1 };
    for (var j = i - 2; j < i + 4; j++) if (sidor[j]) filer(sidor[j]).forEach(function (x) { f[x] = 1; });
    return Object.keys(f);
  }
  function hamta(aven, om) {
    if (!C || pagar) return;   // efter en sparning hämtas det ändå
    var fragar = {}, mitt = varv, nu = Date.now(), gick = false;
    behov().concat(aven || []).forEach(function (f) { if (Object.keys(fragar).length < 16 && !hamtas[f] && (om || !data[f] || data[f].v < 0)) fragar[f] = data[f] ? data[f].v : -1; });
    var medKal = nu - kalTid > 600000;
    if (!Object.keys(fragar).length && !medKal) return;
    Object.keys(fragar).forEach(function (f) { hamtas[f] = 1; }); if (medKal) kalTid = nu;
    var q = { filer: fragar }; if (medKal) q.kalender = 1;
    C.api('hubbBujo', q).then(function (d) {
      if (mitt !== varv) return; gick = true;
      Object.keys(fragar).forEach(function (f) { if (!data[f]) data[f] = { v: 0, p: {} }; });
      Object.keys(d.filer || {}).forEach(function (f) {
        data[f] = { v: d.filer[f].v, p: d.filer[f].p || {} };
        ko.forEach(function (a) { if (a.fil === f) { if (a.v === null) delete data[f].p[a.k]; else data[f].p[a.k] = a.v; } });   // det egna som inte hunnit fram ligger ovanpå
      });
      if (d.kalender) kal = d.kalender;
      if (d.delade) { delade = d.delade; delaMed = d.jag === 'jessi' ? 'Niklas' : 'Jessi'; }
      if (!ko.length) fel = '';
      if (d.filer && d.filer.alltid || Object.keys(d.filer || {}).some(function (f) { return /^logg/.test(f); })) nyaSidor();
      ritaOm(); ritaStatus(); sag();
    }, function (e) { if (mitt === varv) { if (medKal) kalTid = 0; felet(e); } }).then(function () { if (mitt === varv) { Object.keys(fragar).forEach(function (f) { delete hamtas[f]; }); if (gick) hamta(); } });   // högst 16 filer i taget, resten hämtas direkt efteråt
  }
  function sag() { lyssnare.forEach(function (f) { f(); }); }

  /* ---------- Poster: det som är skrivet på en dag ---------- */
  function dagensPoster(d) {
    var p = p_(d.slice(0, 7)), ut = [];
    for (var k in p) if (k[0] === 'p' && p[k].d === d) ut.push(Object.assign({ id: k }, p[k]));
    return ut.sort(function (a, b) { return (a.kl || '99').localeCompare(b.kl || '99') || a.s - b.s; });
  }
  /** Det den andra delat med sig av, och den vanliga kalendern. Går bara att läsa. */
  function dagensKal(d) { var G = stilar(); return dagensKal_(d).map(function (h) { return Object.assign(h, G[norm(h.text)]); }); }
  function dagensKal_(d) { return delade.filter(function (h) { return h.d === d; }).map(function (h) { var n = h.av.charAt(0).toUpperCase() + h.av.slice(1); return { d: d, t: h.t + ' (' + n + ')', text: h.t, kl: h.kl, sl: h.sl, k: h.k, las: true, vem: n, f: h.f || '#a0502c' }; }).concat((kal || []).filter(function (h) { return h.d === d; }).map(function (h) { return { d: d, t: h.titel, text: h.titel, kl: h.kl, las: true, f: '#5d6b86' }; })); }
  /** "14.30 Tandläkaren", "kl 14-15 Möte" och "Tandläkaren kl 14" får en tid. */
  function tolka(t) {
    t = t.replace(/\s+/g, ' ').trim();
    function kl(h, m) { return h > 23 || m > 59 ? null : tva(+h) + '.' + tva(+m || 0); }
    var a = /^(?:kl\.?\s*)?(\d{1,2})[:.](\d\d)(?:\s*[-–]\s*(\d{1,2})(?:[:.](\d\d))?)?\s+(.+)$/i.exec(t) || /^kl\.?\s*(\d{1,2})()(?:\s*[-–]\s*(\d{1,2})(?:[:.](\d\d))?)?\s+(.+)$/i.exec(t), b = a && [a[5], a[1], a[2], a[3], a[4]];
    if (!a && (a = /^(.+?),?\s+kl\.?\s*(\d{1,2})(?:[:.](\d\d))?(?:\s*[-–]\s*(\d{1,2})(?:[:.](\d\d))?)?$/i.exec(t))) b = [a[1], a[2], a[3], a[4], a[5]];
    if (b && /^(kg|g|l|dl|st|kr|km|m|mil|h|cm)(?![a-zåäöéü\d])/i.test(b[0]) && !/^kl/i.test(t)) b = null;   // "1.50 kg mjöl" är ingen tid
    var k = b && kl(b[1], b[2]);
    return k ? { t: b[0], kl: k, sl: b[3] ? kl(b[3], b[4]) || undefined : undefined } : { t: t };
  }
  function postText(p) { return (p.kl ? p.kl + (p.sl ? '–' + p.sl : '') + ' ' : '') + p.t; }
  function utan(p) { var x = Object.assign({}, p); delete x.id; return x; }
  function postLogg(p) { return { typ: p.k ? 'klar' : 'skrev', text: postText(p), d: p.d }; }
  function sparaPost(p) { satt(p.d.slice(0, 7), p.id, utan(p), postLogg(p)); }
  function nyPost(d, text, rad) {
    var x = tolka(text); if (!x.t) return null;
    var p = { id: 'p:' + id8(), d: d, t: x.t.slice(0, 200), s: Date.now(), f: val().penna };
    if (x.kl) p.kl = x.kl; if (x.sl) p.sl = x.sl; if (rad) p.r = rad;
    sparaPost(p); return p;
  }
  function tabortPost(p) { satt(p.d.slice(0, 7), p.id, null, null); }
  function flyttaPost(p, d) { if (!Bujo.tid(d) || d === p.d) return; var q = Object.assign({}, p, { d: d }); delete q.r; if (d.slice(0, 7) !== p.d.slice(0, 7)) satt(p.d.slice(0, 7), p.id, null, null); sparaPost(q); }
  function bockaPost(p) { var q = Object.assign({}, p); if (q.k) delete q.k; else { q.k = Date.now(); nyss[p.id] = performance.now(); } sparaPost(q); }
  /* ---------- Markeringspenna och fet text (Niklas 2026-12-29) ----------
     Det egna har mk (färg) och ft (fet) på sig själv. Det tryckta på en dag, som ett namn, en helgdag, en födelsedag eller något delat, känns igen på
     sin text: m: i filen alltid. Då följer markeringen med till alla sidor, till nästa år och till widgeten. Annat tryckt markeras på sin plats på sidan. */
  function norm(t) { return String(t).toLowerCase().replace(/ \d+ år$/, '').trim(); }
  function stilar() { var p = p_('alltid'), ut = {}; for (var k in p) if (k.indexOf('m:') === 0 && p[k].t) ut[p[k].t] = { mk: p[k].mk, ft: p[k].ft, ri: p[k].ri }; return ut; }
  function sattStil(text, q) { var t = norm(text), h = 2166136261, i; for (i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619) >>> 0; satt('alltid', 'm:' + ('0000000' + h.toString(16)).slice(-8), q.mk || q.ft || q.ri ? rensa({ t: t, mk: q.mk, ft: q.ft, ri: q.ri }) : null); }
  function rensa(q) { if (!q.mk) delete q.mk; if (!q.ft) delete q.ft; if (!q.ri) delete q.ri; return q; }
  /** Färg och fet sätts tillsammans när båda är valda (Niklas 2026-12-29). Ser texten redan ut så tas de bort igen. */
  function nyStil(nu, m) {
    nu = nu || {}; if (m.sudda) return {};
    var redan = (!m.mk || nu.mk === m.mk) && (!m.ft || !!nu.ft) && (!m.ri || nu.ri === m.ri);
    return { mk: m.mk ? (redan ? undefined : m.mk) : nu.mk, ft: m.ft ? (redan ? undefined : 1) : nu.ft, ri: m.ri ? (redan ? undefined : m.ri) : nu.ri };
  }
  function stilaPost(p, q) { p = rensa(Object.assign({}, p, { mk: q.mk, ft: q.ft, ri: q.ri })); satt(p.d.slice(0, 7), p.id, utan(p)); return p; }
  /** Ringen runt ett datum hör till dagen, m:d:<dag> i månadens fil, och syns därför på alla sidor där dagen står. */
  function dagring(d) { var a = p_(d.slice(0, 7))['m:d:' + d]; return a && a.ri; }
  /** Dagen som en tryckt siffra eller veckodag står för, annars ''. */
  function dagtalet(e, K) {
    var t = (e.firstElementChild && !e.dataset.delat ? e.firstElementChild : e).textContent.trim().toLowerCase(), x = +e.getAttribute('x'), y = +e.getAttribute('y'); if (e.closest('.bb-ifyllt') || e.parentNode !== K.svg || !/^(\d{1,2}|måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag)$/.test(t)) return '';
    var D = K.dagar.filter(function (r) { return x >= r.x - .5 && x <= r.x + r.w + .5 && y >= r.y && y <= r.y + r.h + .5; }).sort(function (a, b) { return a.w * a.h - b.w * b.h; })[0]; if (!D) return '';
    return /^\d/.test(t) ? +t === +D.d.slice(8) ? D.d : '' : Bujo.DAGAR[Bujo.del(Bujo.tid(D.d)).v].toLowerCase() === t ? D.d : '';
  }
  /** Orden som är tryckta på en dag. */
  function dagord(d) {
    var g = Bujo.dagen(Bujo.tid(d)); return (g.namn ? g.namn.split(', ') : []).concat(g.helg, g.tema, fest.filter(function (x) { return x.man === g.man && x.d === g.d; }).map(function (x) { return x.namn; }));
  }
  function dagar_(n) { return n + (n === 1 ? ' dag' : ' dagar'); }
  /** Dagarna med fältet i en månad ('2027-01') eller ett år ('2027'), äldst först. */
  function dagarMed(falt, fran) {
    var ut = [], M = fran.length > 4 ? [fran] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(function (m) { return fran + '-' + tva(m); });
    M.forEach(function (m) { var p = p_(m); for (var k in p) { var a = /^l:(\d{4}-\d\d-\d\d):(\w+)$/.exec(k); if (a && a[2] === falt && p[k]) ut.push(a[1]); } }); return ut.sort();
  }
  /** Finns sidan Migrän i boken går det att markera dagen från dagens lapp också. */
  function harMigran() { return egna().some(function (e) { return e.sort === 'migran'; }) || JSON.stringify(val().sidor).indexOf('"migran"') > 0 || Object.keys(p_('alltid')).some(function (k) { return k.indexOf('o:') === 0 && p_('alltid')[k] === 'migran'; }); }
  function dagvarde(d, falt) { return p_(d.slice(0, 7))['l:' + d + ':' + falt] || 0; }
  function sattDagvarde(d, falt, v) {
    if (dagvarde(d, falt) === v) v = falt === 'vatten' ? v - 1 : 0;   // samma en gång till suddar
    nyss[d + falt] = performance.now();
    satt(d.slice(0, 7), 'l:' + d + ':' + falt, v || null, v ? { typ: falt, text: falt === 'migran' ? 'Migrän' : falt === 'humor' ? HUMOR[v] : falt === 'somn' ? (v === 10 ? '10 timmar eller mer' : v + ' timmar') : v + ' glas', d: d } : null);
  }

  /* ---------- Bokens sidor i ordning. Jämna är vänstersidor, udda högersidor ---------- */
  function egna() { var p = p_('alltid'); return Object.keys(p).filter(function (k) { return k[0] === 'e'; }).map(function (k) { return Object.assign({ id: k.slice(2) }, p[k]); }).sort(function (a, b) { return a.o - b.o; }); }
  function loggrader() { var p = p_('logg-' + loggman); return Object.keys(p).map(function (k) { return p[k]; }).sort(function (a, b) { return b.t - a.t; }); }
  function byggSidor(a) {
    var o = { fran: Bujo.dag(a, 1, 1), till: Bujo.dag(a, 12, 31), manader: true, arsoversikt: true, sidor: val().sidor }, P = Bujo.plan(o).slice(0, -1), ut = [['insida', a]], e = egna(), n;
    while (P.length && /^(fs|as)$/.test(P[0][0])) { var q = P.shift(); ut.push(q[0] === 'fs' ? ['fs', a] : ['as', q[1]]); }
    ut.push(['innehall', a]); e.forEach(function (x) { ut.push(['e', x.id]); }); if (ut.length % 2) ut.push(['ny', a]);
    for (n = 0; n < Math.max(2, Math.ceil(loggrader().length / RADER_LOGG)) || ut.length % 2; n++) ut.push(['logg', n]);
    return ut.concat(P);
  }
  var RADER_LOGG = 29;
  function sid(p) { return p[0] + '.' + (p[0] === 'es' || p[0] === 'ms' ? p[1][0] + '-' + tva(p[1][1]) : p[0] === 'as' ? p[1].join('.') : p[0] === 'ls' || p[0] === 'vecka' ? Bujo.iso(p[1]) : p[1]); }
  function hitta(s) { for (var j = 0; j < sidor.length; j++) if (sid(sidor[j]) === s) return j; return -1; }
  /** Sidan ligger kvar uppslagen när antalet egna sidor eller loggrader ändras. */
  function nyaSidor() { var s = sidor[i] && sid(sidor[i]); sidor = byggSidor(ar); var j = s ? hitta(s) : -1; if (j >= 0) i = j; i = klam(matt.enkel ? i : i - i % 2, 0, sidor.length - 1); }
  function manadFor(p) { return p[0] === 'ls' || p[0] === 'vecka' ? Bujo.del(p[1] + 3 * DYGN) : p[0] === 'es' || p[0] === 'ms' ? { ar: p[1][0], man: p[1][1] } : { ar: ar, man: ar === Bujo.del(idag()).ar ? Bujo.del(idag()).man : 1 }; }
  /** Filen där sidans egna rader ligger. */
  function fil(p) { var m = manadFor(p); return p[0] === 'as' || p[0] === 'fs' ? 'ar-' + ar : p[0] === 'e' ? 'e-' + p[1] : p[0] === 'ls' || p[0] === 'vecka' || p[0] === 'es' || p[0] === 'ms' ? m.ar + '-' + tva(m.man) : 'alltid'; }
  /** Alla filer sidan visar något ur, även dagarna. */
  function filer(p) {
    var ut = [fil(p)], n;
    if (p[0] === 'vecka' || p[0] === 'ls') [0, 6, 13].forEach(function (d) { ut.push(man(p[1] + d * DYGN)); });
    if (p[0] === 'es') ut.push(p[1][1] === 12 ? p[1][0] + 1 + '-01' : p[1][0] + '-' + tva(p[1][1] + 1));
    if (p[0] === 'as' || /^(e|es|ms|ls)$/.test(p[0]) && sorten(p, installt(p)) === 'migran') for (n = 1; n <= 12; n++) ut.push((p[0] === 'as' ? ar : manadFor(p).ar) + '-' + tva(n));
    if (p[0] === 'logg') ut = ['logg-' + loggman, loggman];
    return ut;
  }
  var SIDA = { ls: 'v', vecka: 'h', es: 'v', ms: 'h', fs: 'h' };
  function sida(p) { return SIDA[p[0]] || (sidor.indexOf(p) % 2 ? 'h' : 'v'); }
  function plats(p) { return p[0] === 'vecka' ? 'vs' : p[0]; }
  function installt(p, sortId) {
    var v = val(), m = manadFor(p), o = { tema: v.tema, namn: v.namn, temadagar: v.temadagar, manen: v.manen, forsatt: true, sidor: v.sidor, fest: fest, fran: Bujo.dag(m.ar, m.man, 1), till: Bujo.dag(m.ar, m.man, 28) }, a = p_('alltid');
    if (p[0] === 'ls' || p[0] === 'vecka') { o.fran = p[1]; o.till = p[1] + 6 * DYGN; }
    function eget(pl, id) { if (id) { o.sidor[pl] = id; delete o.sidor[pl + m.man]; } }
    if (p[0] === 'ls' || p[0] === 'vecka') { eget('ls', a['o:ls.' + Bujo.iso(p[1])]); eget('vs', a['o:vecka.' + Bujo.iso(p[1])]); } else eget(p[0], a['o:' + sid(p)]);
    if (sortId) eget(plats(p), sortId);
    return o;
  }
  function sorten(p, o) {
    var m = manadFor(p);
    if (p[0] === 'e') return (egna().filter(function (e) { return e.id === p[1]; })[0] || {}).sort || 'linjer';
    if (p[0] === 'as') return Bujo.arlag(o).id;
    if (p[0] === 'fs') return o.sidor.fs || 'krans';
    return /^(ls|vecka|es|ms)$/.test(p[0]) ? Bujo.sort(plats(p), m.man, o).id : p[0];
  }
  function sidSvg(p, sortId) {
    var o = installt(p, sortId), s = sida(p), x = Bujo.X[s], m = manadFor(p), I = Bujo.INNER, T = Bujo.text, LB = 128, ut, r;
    if (p[0] === 'ls' || p[0] === 'vecka' || p[0] === 'es' || p[0] === 'ms') return Bujo.sidor(o, [p])[0];
    if (p[0] === 'fs') return Bujo.sidor(o, [['fs', [ar]]])[0];
    if (p[0] === 'as') return Bujo.sidor(o, [['as', p[1]]])[0];
    if (p[0] === 'e') {
      var e = egna().filter(function (q) { return q.id === p[1]; })[0] || { titel: '', sort: 'linjer' }, S = Bujo.SORTER.filter(function (q) { return q.id === (sortId || e.sort); })[0] || Bujo.SORTER[0], tm = Bujo.temat(e.tema || Bujo.ARSTID[m.man - 1]);
      return Bujo.ark(s, {}, Bujo.list(s, { tema: tm.id }, m.man, e.titel || 'Egen sida', true) + S.rita(x, { ar: m.ar, man: m.man, v: false, farg: tm.farg[1] === '#ffffff' ? '#dddddd' : tm.farg[1], o: o }));
    }
    if (p[0] === 'insida') return Bujo.ark(s, {}, T(x + LB / 2, 62, 'Den här bujon tillhör', 13, { s: 1, a: 'middle' }) + Bujo.rader(x + 24, 78, LB - 48, 2) + T(x + LB / 2 + 1, 104, ar, 8, { a: 'middle', w: 300, l: 2.5 }) +
      '<g transform="translate(' + (x + 52) + ' 150) scale(2.4)">' + Bujo.FIGURER.kanin() + '</g><g transform="translate(' + (x + 78) + ' 150) scale(1.7)">' + Bujo.FIGURER.kanin2() + '</g>' + T(x + LB / 2, 172, 'Om den kommer bort, hör av dig till', 2.8, { a: 'middle' }) + Bujo.rader(x + 24, 182, LB - 48, 1));
    if (p[0] === 'innehall') {
      ut = Bujo.list(s, o, m.man, 'Egna sidor'); r = egna().map(function (q) { return [q.titel || 'Egen sida', 'e.' + q.id]; });
      r.slice(0, 27).concat([['+ Lägg in en ny sida', 'ny']]).forEach(function (q, n) { var y = I + 12 + n * 6.2; ut += T(x + 6, y, q[0], 5.4, { f: q[1] === 'ny' ? '#777' : '#222' }).replace('"Inter"', '"Caveat"') + '<path d="M' + (x + 5) + ' ' + r1(y + 1) + 'H' + (x + LB - 5) + '" stroke="#999" stroke-width=".13"/><rect class="ga" data-ga="' + q[1] + '" x="' + (x + 3) + '" y="' + r1(y - 5) + '" width="' + (LB - 6) + '" height="6.2" fill="none"/>'; });
      return Bujo.ark(s, {}, ut);
    }
    if (p[0] === 'ny') return Bujo.ark(s, {}, Bujo.list(s, o, m.man, 'Tom sida') + T(x + LB / 2, 110, 'Lägg in en ny sida här', 9, { s: 1, a: 'middle', f: '#777' }) + '<rect class="ga" data-ga="ny" x="' + x + '" y="' + I + '" width="128" height="180" fill="none"/>');
    return loggsida(p[1], s, x, o, m);
  }
  function loggsida(n, s, x, o, m) {
    var alla = loggrader(), T = Bujo.text, y0 = Bujo.INNER + 15, lm = loggman.split('-'), namn = Bujo.MAN[lm[1] - 1] + ' ' + lm[0], ut = Bujo.list(s, o, +lm[1], 'Loggen'), forr = '';
    if (!n) {
      var l = p_(loggman), sum = { humor: [], somn: [], vatten: [], migran: [] }; Object.keys(l).forEach(function (k) { var a = /^l:.*:(\w+)$/.exec(k); if (a && sum[a[1]]) sum[a[1]].push(l[k]); });
      var sn = function (f) { return (sum[f].reduce(function (a, b) { return a + b; }, 0) / sum[f].length).toFixed(1).replace('.0', '').replace('.', ','); }, kl = alla.filter(function (r) { return r.typ === 'klar'; }).length;
      var bitar = [kl + ' avbockade'].concat(sum.humor.length ? ['humör ' + sn('humor') + ' av 5'] : [], sum.somn.length ? ['sömn ' + sn('somn') + ' h'] : [], sum.vatten.length ? ['vatten ' + sn('vatten') + ' glas'] : [], sum.migran.length ? ['migrän ' + dagar_(sum.migran.length)] : []);
      ut += T(x + 5, y0 - 7, '‹', 7, {}) + T(x + 12, y0 - 7, namn, 7.5, { s: 1 }) + T(x + 52, y0 - 7, '›', 7, {}) + T(x + 123, y0 - 7, bitar.join(' · '), 2.2, { a: 'end' }) +
        '<rect class="ga" data-ga="logg-1" x="' + (x + 2) + '" y="' + (y0 - 13) + '" width="9" height="9" fill="none"/><rect class="ga" data-ga="logg+1" x="' + (x + 49) + '" y="' + (y0 - 13) + '" width="9" height="9" fill="none"/>';
    }
    ut += Bujo.rader(x + 4, y0, 120, RADER_LOGG).replace('.25 .55', '.2 .7');
    if (!alla.length && !n) ut += T(x + 34, y0 - .8, data['logg-' + loggman] ? 'Här skrivs allt du gör i bujon upp av sig självt.' : 'Hämtar loggen …', 4.6, { f: '#777' }).replace('"Inter"', '"Caveat"');
    var fore = alla[n * RADER_LOGG - 1]; if (fore) forr = new Date(fore.t).toDateString();
    alla.slice(n * RADER_LOGG, (n + 1) * RADER_LOGG).forEach(function (r, j) {
      var t = new Date(r.t), y = r1(y0 + j * 5.7 - .9), dag = t.toDateString(), ord = { klar: '✓', humor: 'Humör:', somn: 'Sov', vatten: 'Drack' }[r.typ] || '', text = (ord ? ord + ' ' : '') + r.text + (r.d && r.d !== t.toLocaleDateString('sv-SE') ? ', ' + dagText(r.d) : '');
      if (dag !== forr) ut += T(x + 5, y, t.getDate() + ' ' + Bujo.MAN[t.getMonth()].slice(0, 3).toLowerCase(), 2.7, { w: 650 }); forr = dag;
      ut += T(x + 21, y, tva(t.getHours()) + '.' + tva(t.getMinutes()), 2.4, { f: '#777' }) + T(x + 32, y, passa(text, 91, 4.7, .75).t, passa(text, 91, 4.7, .75).s, { f: r.typ === 'klar' ? '#2c7d52' : '#3c4048' }).replace('"Inter"', '"Caveat"');
    });
    return Bujo.ark(s, {}, ut.replace('stroke-dasharray=".2 .7"', 'data-las="1" stroke-dasharray=".2 .7"'));
  }

  /* ---------- Läsa en färdig sida: var går det att skriva och bocka? ---------- */
  function lada_(d) {   // en stängd figur: { x, y, w, h } eller null
    var m = /^(-?[\d.]+)[ ,](-?[\d.]+)/.exec(d); if (!m || !/Z\s*$/.test(d) && !/^[^a]*a1\.5/.test(d)) return null;
    var x = +m[1], y = +m[2], x0 = x, x1 = x, y0 = y, y1 = y, re = /([hvqaLl])([^hvqaLlZM]*)/g, a, t;
    function med(px, py) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
    while ((a = re.exec(d))) {
      t = (a[2].match(/-?(?:\d+\.?\d*|\.\d+)/g) || []).map(Number);
      if (a[1] === 'h') x += t[0]; else if (a[1] === 'v') y += t[0]; else if (a[1] === 'L') { x = t[0]; y = t[1]; } else if (a[1] === 'q') { x += t[2]; y += t[3]; } else if (a[1] === 'a') { med(x, y - t[1]); med(x, y + t[1]); x += t[5]; y += t[6]; }
      med(x, y);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function lasSida(svg) {
    var L = [], K = [], D = [], G = [], T = [];
    [].forEach.call(svg.children, function (e) {
      if (e.tagName === 'text') T.push(e);
      else if (e.tagName === 'path') {
        var d = e.getAttribute('d'), prick = e.getAttribute('stroke-dasharray') === '.25 .55', tunn = e.getAttribute('stroke-width') === '0.13' && e.getAttribute('stroke') === '#aaa';
        if ((prick || tunn) && !/v/.test(d)) d.split('M').forEach(function (s) { var a = /^(-?[\d.]+) (-?[\d.]+)H(-?[\d.]+)\s*$/.exec(s); if (a && a[3] - a[1] >= 6 && a[3] - a[1] < 126) L.push({ x: +a[1], y: +a[2], w: a[3] - a[1], tunn: tunn }); });
        else if (e.getAttribute('fill') === 'none' && /[Za]/.test(d) && +e.getAttribute('stroke-width') <= .2) d.split('M').forEach(function (s) { var r = s && lada_(s); if (r && r.w > 1.5 && r.w < 10.5 && r.h > 1.5 && r.h < 10.5) { r.d = 'M' + s; r.rut = /^\S+ \S+?h/.test(s); K.push(r); } });
      } else if (e.classList.contains('dagyta') || e.classList.contains('loggyta')) {
        var y = { d: e.dataset.d, x: +e.getAttribute('x'), y: +e.getAttribute('y'), w: +e.getAttribute('width'), h: +e.getAttribute('height') };
        if (e.classList.contains('loggyta')) { y.falt = e.dataset.falt; y.varde = +e.dataset.varde; G.push(y); } else { y.rad = e.dataset.rad && e.dataset.rad.split(' ').map(Number); y.tim = +e.dataset.tim || 0; D.push(y); }
      }
    });
    function i_(y, px, py) { return px >= y.x - .1 && px <= y.x + y.w + .1 && py >= y.y - .1 && py <= y.y + y.h + .1; }
    D.forEach(function (y) {
      y.linjer = [];
      if (y.rad) { for (var n = 0; n < y.rad[4]; n++) y.linjer.push({ x: y.rad[0], y: y.rad[1] + n * y.rad[3], w: y.rad[2], s: y.rad[5], hog: y.rad[3] }); return; }
      L = L.filter(function (l) { if (!i_(y, l.x, l.y) || !i_(y, l.x + l.w, l.y)) return true; l.s = 4.8; l.hog = 5.3; y.linjer.push(l); return false; });
      y.linjer.sort(function (a, b) { return a.x - b.x > 1 ? 1 : b.x - a.x > 1 ? -1 : a.y - b.y; });
    });
    // En rad där det redan står något tryckt, som en helgdag eller en temadag, är upptagen: det skrivna hamnar under (Niklas 2026-12-29)
    T = T.map(tryckt);
    D.forEach(function (y) { y.linjer.forEach(function (l) { l.tryckt = T.some(function (t) { return t.x < l.x + l.w && t.x + t.w > l.x && Math.min(t.y + t.s * .1, l.y - .8) - Math.max(t.y - t.s * .74, l.y - .8 - l.s * .62) > .3; }); }); });
    K = K.filter(function (k) {
      k.logg = G.filter(function (g) { return i_(g, k.x + k.w / 2, k.y + k.h / 2); })[0];
      var hit = false;
      D.forEach(function (y) { if (i_(y, k.x, k.y)) y.linjer.forEach(function (l) { if (Math.abs(l.y - k.y - k.h) < 1 && l.x - k.x > 0 && l.x - k.x < 7) { l.bock = k; hit = true; } }); });
      return !hit;
    });
    L = L.filter(function (l) { return !l.tunn; });
    L.forEach(function (l) { l.s = 5; l.hog = 5.7; l.bock = K.filter(function (k) { return k.rut && Math.abs(l.y - k.y - k.h) < 1.2 && l.x - k.x > 0 && l.x - k.x < 7; })[0]; });
    return { linjer: L, lador: K, dagar: D };
  }

  /* ---------- Handstilen ---------- */
  var penslar = document.createElement('canvas').getContext('2d');
  function bredd(t, s, ft) { penslar.font = (ft ? '700 ' : '') + '100px Caveat'; return penslar.measureText(t).width * s / 100; }
  /** Markeringar på det som är tryckt. karta.G = färgerna per ord, F = sidans fil, s = sidan och sorten. */
  function stilaTryckt(svg, karta, F, s, dx) {
    var R = {}, G = stilar(), nagot = Object.keys(G).length, egna = Object.keys(F).filter(function (k) { return k.indexOf('m:' + s + ':') === 0; }); karta.dagar.forEach(function (y) { if (dagring(y.d)) R[y.d] = dagring(y.d); }); if (!nagot && !egna.length && !Object.keys(R).length) return;
    [].forEach.call(svg.querySelectorAll('text'), function (e) {
      var rd = /^\d/.test(e.textContent) && Object.keys(R).length && dagtalet(e, karta); if (rd && R[rd]) { var t_ = tryckt(e), sf = e.firstElementChild, st = sf ? +sf.getAttribute('font-size') || t_.s : t_.s; ringa(svg, t_.x, t_.y, sf ? delbredd(sf, e) : t_.w, st, R[rd], 1); }
      var a = e.parentNode === svg && F[tryckId(e, s, dx)], fs = +e.getAttribute('font-size') || 6;
      if (a) { if (a.ft) e.setAttribute('font-weight', 800); var q = tryckt(e); if (a.mk) overstruket(e.parentNode, e, q.x, q.y, q.w, fs, a.mk); if (a.ri) ringa(svg, q.x, q.y, q.w, fs, a.ri); return; }
      if (!nagot || e.firstElementChild) return;
      var delar_ = e.textContent.split(', '), S = delar_.map(function (t) { return G[norm(helt(e, t, karta))]; }); if (!S.some(Boolean)) return;
      e.textContent = ''; e.dataset.delat = 1; delar_.forEach(function (t, n) { var b = sv('tspan', {}, t); if (S[n] && S[n].ft) b.setAttribute('font-weight', 800); e.append(b, n < delar_.length - 1 ? ', ' : ''); });
      var x = tryckt(e).x; [].forEach.call(e.childNodes, function (b, n) { var w = delbredd(b, e), q = n % 2 ? null : S[n / 2]; if (q && q.mk) { overstruket(e.parentNode, e, x, +e.getAttribute('y'), w, fs, q.mk); if (e.getAttribute('fill') === '#fff') b.setAttribute('fill', '#33302a'); } if (q && q.ri) ringa(svg, x, +e.getAttribute('y'), w, fs, q.ri); x += w; });
    });
  }
  function tryckId(e, s, dx) { return 'm:' + s + ':' + r1(+e.getAttribute('x') - dx) + ',' + r1(+e.getAttribute('y')); }
  /** Hela ordet när texten bara är en del av det: långa namn delas på flera rader i smala kolumner. */
  function helt(e, t, karta) {
    var n = norm(t), x, y; if (e.parentNode !== karta.svg || n.length < 3) return t; x = +e.getAttribute('x'); y = +e.getAttribute('y');
    var d = karta.dagar.filter(function (r) { return x >= r.x - .1 && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; })[0], O = d ? dagord(d.d) : [];
    return O.filter(function (o) { return norm(o) === n; })[0] || O.filter(function (o) { return norm(o).indexOf(n) >= 0; })[0] || t;
  }
  function delbredd(b, e) {   // bredden på en bit av en tryckt text
    function a(k) { return b.getAttribute && b.getAttribute(k) || e.getAttribute(k); }
    penslar.font = (a('font-weight') || 400) + ' 100px ' + (a('font-family') || 'Inter'); return penslar.measureText(b.textContent).width * (+a('font-size') || 6) / 100 + (+a('letter-spacing') || 0) * b.textContent.length + (+(b.getAttribute && b.getAttribute('dx')) || 0);
  }
  /** Var en tryckt rad står på sidan. */
  function tryckt(e) {
    var s = +e.getAttribute('font-size') || 6, x = +e.getAttribute('x'), a = e.getAttribute('text-anchor'), w = 0; [].forEach.call(e.childNodes, function (b) { w += delbredd(b, e); });
    return { x: a === 'end' ? x - w : a === 'middle' ? x - w / 2 : x, y: +e.getAttribute('y'), w: w, s: s };
  }
  /** Texten i den storlek som får plats, ned till minst gånger s, sedan kapas den. */
  function passa(t, w, s, minst, ft) {
    var b = bredd(t, s, ft), q = klam(b ? w / b : 1, minst || .62, 1);
    if (b * q > w + .1) { while (t.length > 1 && bredd(t + '…', s * q, ft) > w) t = t.slice(0, -1); t += '…'; }
    return { t: t, s: Math.round(s * q * 100) / 100 };
  }
  function skrivet(g, x, y, t, s, f, klar, nyckel, stil) {
    stil = stil || {}; if (stil.mk) overstruket(g, null, x, y, bredd(t, s, stil.ft), s, stil.mk);
    var e = sv('text', { x: r1(x), y: r1(y), 'font-size': s, fill: f || '#3c4048', 'font-family': 'Caveat', 'class': 'bb-t' + (klar ? ' klar' : '') }, t); if (stil.ft) e.setAttribute('font-weight', 700); g.append(e);
    if (stil.ri) ringa(g, x, y, bredd(t, s, stil.ft), s, stil.ri);
    if (klar) streck(g, 'M' + r1(x - .4) + ' ' + r1(y - s * .27) + 'q' + r1(bredd(t, s) / 2) + ' ' + (t.length % 2 ? -.7 : .5) + ' ' + r1(bredd(t, s) + .8) + ' ' + (t.length % 2 ? .3 : -.2), f || '#3c4048', .32, nyckel);
    return e;
  }
  /** Överstrykningspennan, under texten så att den går att läsa. */
  function overstruket(g, fore, x, y, w, s, f) {
    var e = sv('path', { d: 'M' + r1(x - s * .12) + ' ' + r2(y - s * .28) + 'q' + r2(w / 2) + ' ' + r2(s * .06) + ' ' + r2(w + s * .24) + ' ' + r2(-s * .03), fill: 'none', stroke: f, 'stroke-width': r2(s * .98), 'stroke-opacity': .72, 'class': 'bb-mk', pathLength: 1 }), t = nyss['mk' + f];
    if (t && performance.now() - t < 500 && !lugn()) e.classList.add('ritas');
    g.insertBefore(e, fore); return e;
  }
  /** En ring dragen för hand med bläckpennan, runt en text som börjar i x, y. Den går lite förbi där den började. rader = mm ned till sista raden. */
  function ringa(g, x, y, w, s, f, tal, rader) {
    var h = rader || 0, rx = w / 2 + Math.min(2.6, s * (tal ? .42 : .55)), ry = s * (tal ? .62 : .66) + h / 2, cx = x + w / 2, cy = y - s * (tal ? .36 : .28) + h / 2, k = w > s * 4 ? .74 : .56, v = Math.sin(x * 7 + y * 3) * .06, d = 'M' + r2(cx - rx * .35) + ' ' + r2(cy - ry * 1.04);
    function b(x1, y1, x2, y2, x3, y3) { d += 'C' + [cx + rx * x1, cy + ry * y1, cx + rx * x2, cy + ry * y2, cx + rx * x3, cy + ry * y3].map(r2).join(' '); }
    b(k - .1, -1.16, 1.03, -k - v, 1, .04); b(.97 + v, k + .05, k, 1.03, -.04, 1); b(-k - .06, .98, -1.05, k, -1, -.06 + v); b(-.96, -k - .1, -k, -1.02, .3, -1.12 - v);
    var e = sv('path', { d: d, fill: 'none', stroke: f, 'stroke-width': r2(klam(s * .085, .28, .5)), 'stroke-linecap': 'round', 'stroke-opacity': .92, 'class': 'bb-ri', pathLength: 1 }), t = nyss['ri' + f];
    if (t && performance.now() - t < 500 && !lugn()) e.classList.add('ritas'); g.append(e); return e;
  }
  /** Ett drag med pennan. Ritas in om det nyss gjordes. */
  function streck(g, d, f, w, nyckel) {
    var e = sv('path', { d: d, fill: 'none', stroke: f, 'stroke-width': w, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', pathLength: 1 }), t = nyckel && nyss[nyckel];
    if (t && performance.now() - t < 700 && !lugn()) { e.classList.add('ritas'); e.style.animationDelay = Math.round(t - performance.now()) + 'ms'; }
    g.append(e); return e;
  }
  function fyll(g, k, f, nyckel) {   // k = en låda från lasSida
    if (!k.rut) { var e = sv('path', { d: k.d, fill: f, 'fill-opacity': .72 }), t = nyss[nyckel]; if (t && performance.now() - t < 500) e.classList.add('fylls'); g.append(e); return; }
    if (k.w < 3.4 && k.h < 3.4) { var x = k.x, y = k.y; streck(g, 'M' + r1(x + .4) + ' ' + r1(y + k.h * .5) + 'l' + r1(k.w * .32) + ' ' + r1(k.h * .42) + 'q' + r1(k.w * .3) + ' ' + r1(-k.h * .8) + ' ' + r1(k.w * .8) + ' ' + r1(-k.h * 1.15), f, .55, nyckel); return; }
    var d = 'M' + r1(k.x + .5) + ' ' + r1(k.y + k.h - .6), n = Math.max(3, Math.round(k.w / 1.1)), j;   // skraffering med färgpenna
    for (j = 0; j <= n; j++) { var a = k.x + .5 + (k.w - 1) * j / n; d += 'L' + r1(a) + ' ' + r1(k.y + .5 + (j % 2) * .2) + 'L' + r1(Math.min(a + .5, k.x + k.w - .5)) + ' ' + r1(k.y + k.h - .5); }
    streck(g, d, f, .75, nyckel).setAttribute('stroke-opacity', .75);
  }

  /** Allt som är ifyllt, ovanpå den tryckta sidan. Svarar med ytorna man kan klicka på. */
  function fyllSida(p, svg, sortId) {
    var karta = lasSida(svg), F = p_(fil(p)), s = sid(p) + '.' + sortId, dx = Bujo.X[sida(p)], g = sv('g', { 'class': 'bb-ifyllt' }), traffar = [];
    karta.svg = svg; karta.s = s; karta.dx = dx; stilaTryckt(svg, karta, F, s, dx);
    function nyckel(q) { return s + ':' + r1(q.x - dx) + ',' + r1(q.y); }
    karta.lador.forEach(function (k) {
      k.id = 'b:' + nyckel(k);
      if (k.logg && k.logg.falt !== 'vana') {
        var v = dagvarde(k.logg.d, k.logg.falt), pa = k.logg.falt === 'vatten' ? v >= k.logg.varde : v === k.logg.varde;
        if (pa) fyll(g, k, k.logg.falt === 'vatten' ? '#4b9fd0' : k.logg.falt === 'migran' ? '#b8436b' : k.logg.falt === 'somn' ? '#6b63b5' : ['', '#7d8bb0', '#8fb0c9', '#e6b84c', '#8cc084', '#e88aa5'][v], k.logg.d + k.logg.falt); return;
      }
      if (F[k.id]) fyll(g, k, F[k.id].f, k.id);
    });
    karta.linjer.forEach(function (l) {
      l.id = 't:' + nyckel(l); var x = F[l.id]; if (!x) return;
      var q = passa(x.t, l.w - 1, l.s, 0, x.ft); skrivet(g, l.x + .5, l.y - .9, q.t, q.s, x.f, l.bock && F[l.bock.id], l.bock && l.bock.id, x);
    });
    karta.dagar.forEach(function (y) { if (y.linjer.length) fyllDag(g, y, s.split('.')[0] + '.' + sortId, traffar); });
    Object.keys(F).forEach(function (k) {   // fri text och klistermärken
      if (k.indexOf('s:' + sid(p) + ':') !== 0) return;
      var a = F[k], e = sv('g', { 'class': 'bb-los', 'data-k': k, 'data-m': a.m || '', transform: 'translate(' + r1(a.x + dx) + ' ' + a.y + ') rotate(' + (a.r || 0) + ') scale(' + (a.z || 1) + ')' }), inre = sv('g', {});
      if (a.m) { if (!Bujo.FIGURER[a.m]) return; inre.innerHTML = Bujo.FIGURER[a.m](); inre.prepend(sv('rect', { x: -5, y: -10, width: 10, height: 11, fill: 'transparent' })); if (nyss[k] && performance.now() - nyss[k] < 600) inre.classList.add('klistras'); }
      else { a.t.split('\n').forEach(function (t, n) { skrivet(inre, 0, n * 5, t, 5, a.f, 0, '', a); }); inre.prepend(sv('rect', { x: -1, y: -4.5, width: Math.max(6, bredd(a.t, 5) + 2), height: 6, fill: 'transparent' })); }
      e.append(inre); g.append(e);
    });
    [].forEach.call(svg.querySelectorAll('.summa'), function (r) {   // antalet dagar i månaden och i året
      var fran = r.dataset.fran, D = dagarMed(r.dataset.falt, fran), x = +r.getAttribute('x'), y = +r.getAttribute('y'), w = +r.getAttribute('width'), arv = fran.length < 5; if (!D.length && !arv) return;
      var t = arv ? (D.length ? dagar_(D.length) + ' ' + fran + ', senast ' + dagText(D[D.length - 1]) : 'Tryck på en dag för att markera den') : D.length, e = skrivet(g, arv ? x + w : x + w / 2, y + 5.4, t, 5.4, arv && !D.length ? '#777777' : '#b8436b'); e.setAttribute('text-anchor', arv ? 'end' : 'middle');
    });
    flyttaIn(p, karta, F);
    svg.append(g); karta.traffar = traffar; karta.sort = s.split('.')[0] + '.' + sortId;
    return karta;
  }
  /** Det widgeten på telefonen lagt till (n:) får en ledig rad på sidan, helst med en ruta att bocka i. */
  function flyttaIn(p, karta, F) {
    var ny = Object.keys(F).filter(function (k) { return k[0] === 'n' && F[k].p === sid(p); }).sort(function (a, b) { return F[a].s - F[b].s; }); if (!ny.length) return;
    var led = karta.linjer.filter(function (l) { return !F[l.id]; }), f = fil(p), mitt = varv; led = led.filter(function (l) { return l.bock; }).concat(led.filter(function (l) { return !l.bock; }));
    setTimeout(function () {
      if (mitt !== varv) return;
      ny.forEach(function (k, n) {
        var x = p_(f)[k], l = led[n]; if (!x || !l || p_(f)[l.id]) return;
        satt(f, l.id, rensa({ t: x.t, f: x.f, b: l.bock ? l.bock.id : undefined, mk: x.mk, ft: x.ft, ri: x.ri })); if (x.k && l.bock) satt(f, l.bock.id, { t: x.k, f: x.f }); satt(f, k, null);
      });
    }, 0);
  }
  function fyllDag(g, y, sort, traffar) {
    var L = y.linjer, tagen = [], alla = dagensPoster(y.d), P = alla.concat(dagensKal(y.d)), kvar = [], over = 0;
    function lagg(p, n) { tagen[n] = p; }
    L.forEach(function (l, n) { if (l.tryckt) tagen[n] = 1; });
    P.forEach(function (p) {
      var n = p.r && p.r[0] === sort ? p.r[1] : y.tim && p.kl ? klam(parseInt(p.kl, 10) - y.tim, 0, L.length - 1) : -1;
      if (n >= 0 && n < L.length && !tagen[n]) lagg(p, n); else kvar.push(p);
    });
    var R = [], vantar = kvar.length;
    tagen.forEach(function (p, n) { if (p !== 1) R[n] = dela(p, n); });
    kvar.forEach(function (p) { vantar--; for (var n = 0; n < L.length; n++) if (!tagen[n]) { lagg(p, n); R[n] = dela(p, n); return; } over++; });
    /** Långa rader fortsätter på nästa tomma linje, så länge resten av dagens saker också får plats. */
    function dela(p, n) {
      var l = L[n], w = l.w - .8, ord = postText(p).split(' '), rader = [''], m = n, lediga = -vantar; L.forEach(function (x, j) { if (!tagen[j]) lediga++; });
      if (y.tim && p.kl) ord = p.t.split(' ');
      ord.forEach(function (o) {
        var j = rader.length - 1, nasta = rader[j] ? rader[j] + ' ' + o : o;
        if (rader[j] && lediga > 0 && bredd(nasta, l.s, p.ft) > w && L[m + 1] && !tagen[m + 1] && Math.abs(L[m + 1].x - l.x) < 1 && rader.length < 3) { m++; lediga--; tagen[m] = 1; rader.push(o); } else rader[j] = nasta;
      });
      return rader;
    }
    L.forEach(function (l, n) {
      var p = tagen[n], rader = R[n], s = l.s, w = l.w - .8; l.post = p; l.n = n; if (!p || p === 1) return;
      rader.forEach(function (t, j) { var q = passa(t, w, s, .7, p.ft), r = L[n + j]; skrivet(g, r.x + .3, r.y - .8, q.t, q.s, p.f, p.k, p.id, p.ri && rader.length > 1 ? Object.assign({}, p, { ri: 0 }) : p); });
      if (p.ri && rader.length > 1) ringa(g, l.x + .3, l.y - .8, Math.max.apply(null, rader.map(function (t) { return Math.min(w, bredd(t, s, p.ft)); })), s, p.ri, 0, (rader.length - 1) * l.hog);
      if (l.bock && p.k) fyll(g, l.bock, p.f, p.id);
      if (p.dl) g.append(sv('circle', { cx: r1(l.x + l.w - 1), cy: r1(l.y - 2.2), r: .75, fill: '#a0502c' }));   // delad
      traffar.push({ x: l.x - (l.bock ? 5.5 : 0), y: l.y - s, w: l.w + (l.bock ? 5.5 : 0), h: s + 1 + (rader.length - 1) * l.hog, post: p, bock: l.bock && !p.las });
    });
    if (over) { var e = sv('text', { x: r1(y.x + y.w - .8), y: r1(y.h < 22 ? y.y + 3 : y.y + y.h - .8), 'font-size': y.h < 22 ? 2 : 2.3, 'text-anchor': 'end', fill: '#c2246a', 'font-family': 'Inter', 'font-weight': 650 }, '+' + over + ' till'); g.append(e); }
  }

  /** En hel sida: papper, hål och innehåll. */
  function sidEl(p) {
    var e = el('div', 'bb-sida'); e.classList.add(p ? sida(p) : 'tom'); if (!p) return e;
    var o = installt(p), so = sorten(p, o);
    e.innerHTML = sidSvg(p); var svg = e.firstChild; svg.querySelectorAll('[data-las]').forEach(function (x) { x.removeAttribute('data-las'); });
    e.karta = p[0] === 'logg' || p[0] === 'innehall' || p[0] === 'ny' ? { linjer: [], lador: [], dagar: [], traffar: [], las: true } : fyllSida(p, svg, so);
    if (val().mork) morkna(svg);
    e.sid = p; for (var n = 0; n < 6; n++) e.append(el('i', 'bb-hal n' + n));
    return e;
  }

  /* ---------- Bladet som vänds ----------
     Remsorna sitter i varandra, så vinkeln på en remsa flyttar allt utanför den. Ytterkanten går före, som när man tar tag i hörnet. */
  function arket(fram, bak) {
    var b = el('div', 'bb-blad'), far = b, R = [], w = matt.w / N;
    for (var n = 0; n < N; n++) {
      var r = el('div', 'bb-remsa'), f = el('div', 'bb-yta'), a = el('div', 'bb-yta bak'), fi = fram.cloneNode(true), bi = bak.cloneNode(true), sf = el('b'), sa = el('b');
      r.style.width = w + 'px'; r.style.left = (n ? w : 0) + 'px'; f.style.width = a.style.width = w + .8 + 'px';
      fi.style.left = -n * w + 'px'; bi.style.left = -(N - 1 - n) * w + 'px'; f.append(fi, sf); a.append(bi, sa); r.append(f, a); far.append(r); far = r;
      R.push([r, sf, sa]);
    }
    b.vinkel = function (p, djup) {   // p 0 = ligger till höger, 1 = ligger till vänster
      var fore = 0, S = [], z = (1 - p) * (djup || 0) + p * -(djup || 0);
      b.style.transform = 'translateZ(' + r1(1 + z) + 'px)';
      R.forEach(function (q, n) {
        var u = n / (N - 1), t = klam(p * 1.42 - .42 * (1 - u), 0, 1), v = 180 * t * t * (3 - 2 * t), s = Math.sin(v * Math.PI / 180);
        q[0].style.transform = 'rotateY(' + (fore - v).toFixed(2) + 'deg)'; fore = v;
        S.push(s);
      });
      R.forEach(function (q, n) {   // skuggan tonas mellan remsorna, så att skarvarna inte syns
        var a = n ? (S[n - 1] + S[n]) / 2 : S[0], c = n < N - 1 ? (S[n] + S[n + 1]) / 2 : S[n];
        function ton(k, x, y) { return 'linear-gradient(90deg,rgba(42,28,16,' + (x * k).toFixed(3) + '),rgba(42,28,16,' + (y * k).toFixed(3) + '))'; }
        q[1].style.background = ton(.42, a, c); q[2].style.background = ton(.34, c, a);
      });
    };
    return b;
  }
  /** Vänder ett eller flera blad. under = [vänster, höger] som ligger kvar under dem. Svarar med ett handtag, så att man kan dra bladet själv. */
  function vand(framat, ark, under, klart) {
    var tid = ark.length > 1 ? 820 : 1050, glid = 150, start = 0, av = false, h = {};
    delar.v.replaceChildren(under[0]); delar.h.replaceChildren(under[1]);
    ark.forEach(function (a) { bok.insertBefore(a, delar.ringar); });
    function lage(p) { ark.forEach(function (a, n) { a.vinkel(klam(framat ? p[n] : 1 - p[n], 0, 1), framat ? ark.length - n : n + 1); }); var m = p[0]; delar.v.style.setProperty('--sk', (Math.sin(Math.PI * klam(m, 0, 1)) * .5).toFixed(3)); delar.h.style.setProperty('--sk', (Math.sin(Math.PI * klam(m, 0, 1)) * .5).toFixed(3)); }
    function steg(nu, fran, till, ms) {
      if (av) return; if (!start) start = nu;
      var p = ark.map(function (a, n) { var t = klam((nu - start - n * glid) / ms, 0, 1); return fran + (till - fran) * (t < .5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)); });
      lage(p);
      if (nu - start < ms + (ark.length - 1) * glid) requestAnimationFrame(function (t) { steg(t, fran, till, ms); }); else h.slut(till === 1);
    }
    h.p = 0;
    h.dra = function (p) { h.p = p; lage([p]); };
    h.kor = function (till) { start = 0; var fran = h.p; requestAnimationFrame(function (t) { steg(t, fran, till, Math.max(260, tid * Math.abs(till - fran))); }); };
    h.slut = function (gjort) { if (av) return; av = true; ark.forEach(function (a) { a.remove(); }); ['v', 'h'].forEach(function (s) { delar[s].style.removeProperty('--sk'); }); if (bladdrar === h) bladdrar = null; klart(gjort); };
    lage(ark.map(function () { return 0; }));
    return h;
  }
  function tomt(s) { var e = el('div', 'bb-sida ' + s); e.classList.add('radad'); for (var n = 0; n < 6; n++) e.append(el('i', 'bb-hal n' + n)); return e; }
  function uppslag(j) { return matt.enkel ? [tomt('v'), sidEl(sidor[j])] : [sidEl(sidor[j]), sidEl(sidor[j + 1])]; }
  function borja(j, antal) {
    if (bladdrar) bladdrar.slut(true);
    klarSkriven(); stangLapp();
    var framat = j > i, A = uppslag(i), Z = uppslag(j), ark = [], n;
    for (n = 0; n < antal; n++) {
      var forst = n === 0, sist = n === antal - 1;
      ark.push(framat ? arket(forst ? A[1] : tomt('h'), sist ? Z[0] : tomt('v')) : arket(sist ? Z[1] : tomt('h'), forst ? A[0] : tomt('v')));
    }
    var h = vand(framat, ark, framat ? [A[0], Z[1]] : [Z[0], A[1]], function (gjort) { if (gjort) i = j; visa(); hamta(); });
    bladdrar = h; return h;
  }
  /** Till sidan j (vänstersidan när hela uppslaget syns). Långt bort: flera blad efter varandra. */
  /** Boken i bild innan något rör sig, till exempel när man valt en sida längre ner. Svarar med hur länge det är värt att vänta. */
  function framme() {
    if (hel) return 0;
    var a = bok.getBoundingClientRect(); if (Math.min(a.bottom, innerHeight) - Math.max(a.top, 60) > Math.min(a.height, innerHeight - 60) * .7) return 0;
    var y = scrollY + a.top - Math.max(80, (innerHeight - a.height) / 2 + 20); scrollTo({ top: y, behavior: lugn() ? 'auto' : 'smooth' }); return lugn() ? 0 : 420;
  }
  function ga(j, tyst) {
    j = klam(matt.enkel ? j : j - j % 2, 0, sidor.length - 1);
    if (!oppen) { i = j; return; }
    if (j === i && !bladdrar) return;
    if (bladdrar) bladdrar.slut(true);
    if (j === i) return;
    var langt = Math.abs(j - i) > (matt.enkel ? 1 : 2);
    if (tyst || lugn()) { klarSkriven(); stangLapp(); i = j; visa(); hamta(); return; }
    var paus = framme(), blad = borja(j, langt ? 3 : 1); if (paus) setTimeout(function () { if (bladdrar === blad) blad.kor(1); }, paus); else blad.kor(1);
    hamta(filer(sidor[j]).concat(sidor[j + 1] ? filer(sidor[j + 1]) : []));
  }
  function nasta(steg) {
    var s = matt.enkel ? 1 : 2, j = i + steg * s;
    if (j >= sidor.length) { bytAr(ar + 1, 'es.' + (ar + 1) + '-01'); return; }
    if (j < 0) return;
    ga(j);
  }
  function bytAr(a, s) { if (a < 2020 || a > 2060) return; if (bladdrar) bladdrar.slut(true); var framat = a > ar; ar = a; var gamla = sidor, gi = i; sidor = byggSidor(a); var j = Math.max(0, hitta(s || 'fs.' + a)); if (!matt.enkel) j -= j % 2;
    // Bladen vänds från den gamla boken till den nya
    if (!oppen || lugn()) { i = j; visa(); hamta(); return; }
    var nya = sidor; sidor = gamla; ar = a + (framat ? -1 : 1); var A = uppslag(gi); sidor = nya; ar = a; var Z = uppslag(j);
    var ark = [0, 1, 2].map(function (n) { return framat ? arket(n ? tomt('h') : A[1], n === 2 ? Z[0] : tomt('v')) : arket(n === 2 ? Z[1] : tomt('h'), n ? tomt('v') : A[0]); });
    klarSkriven(); stangLapp();
    bladdrar = vand(framat, ark, framat ? [A[0], Z[1]] : [Z[0], A[1]], function () { i = j; visa(); hamta(); }); bladdrar.kor(1);
  }
  function gaDag(d) { var t = Bujo.mandag(Bujo.tid(d)), a = Bujo.del(t + 3 * DYGN).ar, s = (matt.enkel ? 'vecka.' : 'ls.') + Bujo.iso(t); if (a !== ar) bytAr(a, s); else ga(hitta(s)); }

  /* ---------- Sökrutan i menyn: skriv ett datum, en vecka, en månad eller en dags namn (Niklas 2026-12-29) ---------- */
  function langt(t) { var x = Bujo.del(t); return Bujo.DAGAR[x.v] + ' ' + x.d + ' ' + Bujo.MAN[x.man - 1].toLowerCase() + ' ' + x.ar; }
  /** Förslagen, bäst först: [{ d: dagen, namn, om, hel: hela veckan eller månaden }]. Utan årtal gäller nästa gång dagen kommer, sedan den förra. */
  function sokDatum(text) {
    var q = text.toLowerCase().trim().replace(/\s+/g, ' '), nu = idag(), n = Bujo.del(nu), ut = [], m;
    function lagg(t, om, namn, hel_) { var a = Bujo.del(t).ar, d = Bujo.iso(t); if (a < 2020 || a > 2060 || ut.length > 5 || ut.some(function (u) { return u.d === d && !u.hel === !hel_; })) return; ut.push({ d: d, namn: namn || langt(t), om: om || 'Vecka ' + Bujo.vecka(t), hel: hel_ }); }
    function arNr(a) { return a.length < 4 ? 2000 + +a : +a; }
    function giltig(a, man_, d) { return Bujo.tid(a + '-' + tva(man_) + '-' + tva(d)); }
    function dagen_(d, man_, a) {
      if (a) { var t = giltig(arNr(a), man_, d); if (t) lagg(t); return; }
      var T = [], b; for (b = n.ar - 1; b <= n.ar + 4; b++) { t = giltig(b, man_, d); if (t) T.push(t); }
      var fram = T.filter(function (t) { return t >= nu; }), bak = T.filter(function (t) { return t < nu; }).reverse(); fram.slice(0, 2).concat(bak.slice(0, 1)).forEach(function (t) { lagg(t); });
    }
    function manNr(o) { for (var j = 0; j < 12; j++) if (o.length > 2 && Bujo.MAN[j].toLowerCase().indexOf(o) === 0) return j + 1; return 0; }
    if (!q) return ut;
    var enkla = { 'i dag': 0, idag: 0, 'i morgon': 1, imorgon: 1, 'i övermorgon': 2, övermorgon: 2, 'i går': -1, igår: -1 }; if (enkla[q] != null) lagg(nu + enkla[q] * DYGN);
    q = q.replace(/^(mån|tis|ons|tors|fre|lör|sön)(dag(en)?)? (den )?(?=\d)/, '').replace(/^den (?=\d)/, '');
    if ((m = /^(\d{4})-?(\d\d)-?(\d\d)$/.exec(q))) dagen_(+m[3], +m[2], m[1]);
    else if ((m = /^(\d{1,2})(?:[\/.]| )(\d{1,2})(?:[-\/. ]+(\d{4}|\d\d))?$/.exec(q))) dagen_(+m[1], +m[2], m[3]);
    else if ((m = /^(\d{1,2})(?::?[ae])?\.? ?([a-zåäö]+)\.?(?: (\d{4}|\d\d))?$/.exec(q)) && manNr(m[2])) dagen_(+m[1], manNr(m[2]), m[3]);
    else if ((m = /^(?:v|v\.|vecka) ?(\d{1,2})(?: (\d{4}|\d\d))?$/.exec(q))) {
      (m[2] ? [arNr(m[2])] : [n.ar, n.ar + 1, n.ar - 1]).map(function (a) { return [a, Bujo.mandag(Bujo.dag(a, 1, 4)) + (m[1] - 1) * 7 * DYGN]; }).filter(function (x) { return Bujo.vecka(x[1]) === +m[1] && Bujo.del(x[1] + 3 * DYGN).ar === x[0]; })
        .sort(function (a, b) { return (a[1] + 6 * DYGN < nu) - (b[1] + 6 * DYGN < nu) || Math.abs(a[1] - nu) - Math.abs(b[1] - nu); }).slice(0, 2).forEach(function (x) { lagg(x[1], langt(x[1]), 'Vecka ' + m[1] + ' ' + x[0], 'vecka'); });
    } else if ((m = /^([a-zåäö]+)(?: (\d{4}))?$/.exec(q)) && manNr(m[1])) {
      var k = manNr(m[1]); (m[2] ? [+m[2]] : k < n.man ? [n.ar + 1, n.ar] : [n.ar, n.ar + 1]).forEach(function (a) { lagg(Bujo.dag(a, k, 1), 'Hela månaden', Bujo.MAN[k - 1] + ' ' + a, 'manad'); });
    } else if ((m = /^(\d{4})$/.exec(q))) lagg(Bujo.dag(+q, 1, 1), 'Från januari', 'År ' + q, 'manad');
    else if ((m = /^(\d{1,2})$/.exec(q)) && +q > 0) { for (var j = 0, hit = 0; j < 5 && hit < 3; j++) { var a = n.ar + Math.floor((n.man - 1 + j) / 12), t = giltig(a, (n.man - 1 + j) % 12 + 1, +q); if (t && t >= nu) { lagg(t); hit++; } } }
    if (/^[a-zåäöé]/.test(q)) {
      if (q.length > 2) Bujo.DAGAR.forEach(function (d, v) { if (d.toLowerCase().indexOf(q) === 0) { var t = nu + ((v - n.v + 7) % 7 || 7) * DYGN; lagg(t); lagg(t + 7 * DYGN); } });
      // Helger, temadagar, namnsdagar, födelsedagar och högtidsdagar det närmaste året. Det som börjar på ordet kommer först
      if (q.length > 2) { var B_ = [], S = []; for (j = 0; j < 366; j++) dagord(Bujo.iso(nu + j * DYGN)).forEach(function (o) { var x = o.toLowerCase().indexOf(q); if (!x) B_.push([nu + j * DYGN, o]); else if (x > 0) S.push([nu + j * DYGN, o]); }); B_.concat(S).forEach(function (x) { lagg(x[0], langt(x[0]), x[1]); }); }
    }
    return ut;
  }
  /** Slår upp förslaget och ringar in dagen en stund när bladen har landat. */
  function gaTraff(u) {
    klarSkriven(); stangLapp(); if (delar.ring) { delar.ring.remove(); delar.ring = null; }
    var x = Bujo.del(Bujo.tid(u.d)); if (u.hel === 'manad') { var s = 'es.' + u.d.slice(0, 7); if (x.ar !== ar) bytAr(x.ar, s); else ga(Math.max(0, hitta(s))); } else gaDag(u.d);
    if (!oppen) parmen(true); var mitt = delar.sokt = {}, slut = performance.now() + 5000; if (u.hel) return;
    (function leta() {
      if (delar.sokt !== mitt || performance.now() > slut) return; var Y = oppen && !oppnar && !bladdrar ? [].map.call(delar.bord.querySelectorAll('.bb-plats .dagyta[data-d="' + u.d + '"]'), function (e) { return e.getBoundingClientRect(); }).sort(function (a, b) { return b.width * b.height - a.width * a.height; }) : []; if (!Y.length) { setTimeout(leta, 80); return; }
      var a = Y[0], b = delar.bord.getBoundingClientRect(), r = delar.ring = el('div', 'bb-hittad'); r.style.cssText = 'left:' + (a.left - b.left - 3) + 'px;top:' + (a.top - b.top - 3) + 'px;width:' + (a.width + 6) + 'px;height:' + (a.height + 6) + 'px'; r.dataset.d = u.d; delar.bord.append(r); setTimeout(function () { r.remove(); }, 2600);
    })();
  }
  function sokrutan() {
    var h = el('div', 'bb-sok'), f = el('input'), l = el('div', 'bb-sokl'), T = [], vald = 0; h.innerHTML = ikon('sok'); f.type = 'text'; f.placeholder = 'Sök datum'; f.autocomplete = 'off'; f.spellcheck = false; f.enterKeyHint = 'go'; l.id = 'bb-sokl'; l.hidden = true; l.setAttribute('role', 'listbox');
    [['role', 'combobox'], ['aria-label', 'Sök datum, vecka eller dag i bujon'], ['aria-controls', l.id], ['aria-expanded', 'false'], ['aria-autocomplete', 'list']].forEach(function (q) { f.setAttribute(q[0], q[1]); });
    function stang() { l.hidden = true; f.setAttribute('aria-expanded', 'false'); f.removeAttribute('aria-activedescendant'); }
    function valj(n) { if (!T[n]) return; var u = T[n]; f.value = ''; T = []; stang(); f.blur(); gaTraff(u); }
    function rita() {
      l.replaceChildren(); T.forEach(function (u, n) { var b = knapp('', 'bb-sokr' + (n === vald ? ' vald' : ''), function () { valj(n); }); b.id = 'bb-sok' + n; b.tabIndex = -1; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(n === vald)); b.append(el('b', null, u.namn), el('span', null, u.om)); l.append(b); });
      if (!T.length) l.append(el('p', null, f.value.trim() ? 'Hittar inget. Prova till exempel 14 feb, 24/12, v 12 eller midsommar.' : 'Till exempel 14 feb, 24/12 2027, v 12, mars eller midsommar.'));
      l.hidden = false; f.setAttribute('aria-expanded', 'true'); if (T.length) f.setAttribute('aria-activedescendant', 'bb-sok' + vald); else f.removeAttribute('aria-activedescendant');
    }
    f.addEventListener('input', function () { T = sokDatum(f.value); vald = 0; rita(); }); f.addEventListener('focus', function () { T = sokDatum(f.value); vald = 0; rita(); }); f.addEventListener('blur', stang);
    l.addEventListener('pointerdown', function (e) { e.preventDefault(); });   // rutan behåller markören tills valet är gjort
    f.addEventListener('keydown', function (e) {
      e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); valj(vald); } else if (e.key === 'Escape') { e.preventDefault(); f.value = ''; f.blur(); rot.focus({ preventScroll: true }); }
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && T.length) { e.preventDefault(); vald = (vald + (e.key === 'ArrowDown' ? 1 : -1) + T.length) % T.length; rita(); }
    });
    h.append(f, l); return h;
  }

  /* ---------- Pärmen öppnas och stängs ---------- */
  function parmen(upp) {
    if (oppnar || oppen === upp) return;
    klarSkriven(); stangLapp(); if (bladdrar) bladdrar.slut(true); oppnar = true;
    var U = uppslag(i), lock = delar.lock, blad = arket(tomt('h'), U[0]), start = 0, tid = lugn() ? 1 : 1500, flytt = matt.enkel ? 0 : matt.w / 2;
    delar.v.replaceChildren(); delar.h.replaceChildren(U[1]); bok.insertBefore(blad, delar.ringar); lock.hidden = false; bok.classList.add('ror'); bok.classList.toggle('losspand', upp);
    function steg(nu) {
      if (!start) start = nu + (upp && !lugn() ? 380 : 0);   // spännet lossas först
      var t = klam((nu - start) / tid, 0, 1), p = upp ? t : 1 - t; function mjuk(q) { q = klam(q, 0, 1); return q * q * (3 - 2 * q); }
      lock.style.transform = 'translateZ(3px) rotateY(' + (-180 * mjuk(p * 1.25)).toFixed(2) + 'deg)'; blad.vinkel(mjuk(p * 1.3 - .3) , 1);
      bok.style.transform = 'translateX(' + (-flytt * (1 - mjuk(p * 1.25))).toFixed(1) + 'px)';
      if (t < 1) { requestAnimationFrame(steg); return; }
      blad.remove(); oppnar = false; oppen = upp; bok.classList.remove('ror'); bok.classList.toggle('oppen', upp); bok.classList.toggle('losspand', upp); lock.hidden = upp; visa(); hamta();
    }
    requestAnimationFrame(steg);
  }
  /** Ringarna öppnas, bladet byts och de slår igen. */
  function bytBlad(s, fn) {
    var gammal = delar[s].firstChild; klarSkriven(); var paus = framme();
    if (lugn() || !gammal || !oppen) { fn(); visa(); return; }
    var ut = s === 'h' || matt.enkel ? 1 : -1, spoke = gammal.cloneNode(true); bok.classList.add('ringoppen');
    spoke.classList.add('los'); delar[s].append(spoke);
    setTimeout(function () {
      fn(); visa(); delar[s].append(spoke); var ny = delar[s].firstChild; ny.classList.add('los');
      spoke.animate([{ transform: 'none' }, { transform: 'translate(' + ut * 14 + '%,-3%) rotate(' + ut * 3 + 'deg)', offset: .35 }, { transform: 'translate(' + ut * 120 + '%,-14%) rotate(' + ut * 11 + 'deg)', opacity: 0 }], { duration: 620, easing: 'ease-in', fill: 'forwards' });
      setTimeout(function () { spoke.remove(); }, 640);
      ny.animate([{ transform: 'translate(' + ut * 110 + '%,8%) rotate(' + ut * -7 + 'deg)', opacity: 0 }, { transform: 'translate(' + ut * 6 + '%,1%) rotate(' + ut * -1 + 'deg)', opacity: 1, offset: .75 }, { transform: 'none' }], { duration: 760, delay: 380, easing: 'ease-out', fill: 'backwards' });
      setTimeout(function () { ny.classList.remove('los'); bok.classList.remove('ringoppen'); }, 1160);
    }, 260 + paus);
  }

  /* ---------- Skriva ---------- */
  var PENNA = '<svg viewBox="0 0 40 120" aria-hidden="true"><path d="M20 118L13 98H27Z" fill="#e9c9a0"/><path d="M20 118L17.500 111H22.500Z" class="spets"/><path d="M13 98V22H27V98Z" class="skaft"/><path d="M17 98V22H20V98Z" fill="#fff" opacity=".28"/><path d="M13 22h14v-7H13Z" fill="#c9ccd2"/><path d="M13 15q0-11 7-11t7 11Z" fill="#e58aa0"/></svg>';
  function pennan(e, x, y, lyft) { var a = e.getBoundingClientRect(), b = bok.getBoundingClientRect(); delar.penna.classList.toggle('lyft', !!lyft); delar.penna.style.transform = 'translate(' + r1(a.left - b.left + x * matt.mm) + 'px,' + r1(a.top - b.top + y * matt.mm) + 'px)'; }
  function pennaBort() { delar.penna.classList.add('lyft'); }
  function klarSkriven() { if (skriver) skriver(); }
  /** Ett fält ovanpå linjen. klart(text, enter) när man är färdig. */
  function skriv(e, q, klart) {
    klarSkriven();
    var f = el('input', 'bb-falt'), liten = q.s * matt.mm < 15, px = Math.max(16, q.s * matt.mm), slut = false, w = liten ? Math.min(Math.max(q.w, 78), 122) : Math.max(q.w, 12), x = klam(q.x, 1, Math.max(1, B - w - 2));
    f.type = 'text'; f.maxLength = q.max || 160; f.value = q.t || ''; f.autocomplete = 'off'; f.enterKeyHint = 'done'; f.setAttribute('aria-label', q.namn || 'Skriv här'); f.classList.toggle('liten', liten);
    f.style.left = x * matt.mm + 'px'; f.style.width = w * matt.mm + 'px'; f.style.fontSize = px + 'px'; f.style.height = px * 1.25 + 'px'; f.style.top = (q.y + .5) * matt.mm - px * 1.25 + 'px'; f.style.color = black(q.f || val().penna);
    function folj() { pennan(e, x + Math.min(w, bredd(f.value.slice(0, f.selectionStart || 0), px / matt.mm)) + .6, q.y - .8); }
    function stang(spara, enter) {
      if (slut) return; slut = true; skriver = null; var t = f.value.replace(/\s+/g, ' ').trim(); f.remove(); pennaBort();
      if (spara && (t !== (q.t || '') )) klart(t, enter); else if (enter && t) klart(null, enter);
    }
    f.addEventListener('input', folj); f.addEventListener('keyup', folj);
    f.addEventListener('keydown', function (ev) { ev.stopPropagation(); if (ev.key === 'Enter') { ev.preventDefault(); stang(true, true); } else if (ev.key === 'Escape') stang(false); });
    f.addEventListener('blur', function () { stang(true); });
    skriver = function () { stang(true); };
    e.append(f); f.focus({ preventScroll: matchMedia('(pointer: fine)').matches }); f.setSelectionRange(f.value.length, f.value.length); folj();
  }
  /** Sidan ritas om efter varje ändring: ta fram den som ligger uppslagen nu. */
  function uppe(s) { return [delar.v.firstChild, delar.h.firstChild].filter(function (e) { return e && e.sid && sid(e.sid) === s; })[0]; }
  function skrivLinje(e, l) {
    var p = e.sid, x = p_(fil(p))[l.id];
    skriv(e, { x: l.x, y: l.y, w: l.w, s: l.s, t: x && x.t, f: x && x.f }, function (t, enter) {
      if (t !== null) satt(fil(p), l.id, t ? Object.assign({}, x, { t: t, f: x ? x.f : val().penna, b: l.bock ? l.bock.id : undefined }) : null, t ? { typ: 'skrev', text: t } : null);
      var ny = enter && uppe(sid(p)), n = ny && ny.karta.linjer.filter(function (q) { return Math.abs(q.x - l.x) < .5 && q.y > l.y + 1 && q.y < l.y + 8; })[0];
      if (n && !p_(fil(p))[n.id]) skrivLinje(ny, n);
    });
  }
  function skrivDag(e, y, l) {
    var p = e.sid, sort = e.karta.sort;
    skriv(e, { x: l.x, y: l.y, w: l.w, s: l.s, namn: 'Skriv på ' + dagText(y.d) }, function (t, enter) {
      if (!t) return; var ny = nyPost(y.d, t, [sort, l.n]); if (!ny) return;
      var e2 = enter && uppe(sid(p)), y2 = e2 && e2.karta.dagar.filter(function (q) { return q.d === y.d && Math.abs(q.x - y.x) < .5 && Math.abs(q.y - y.y) < .5; })[0], n = y2 && y2.linjer.filter(function (q, j) { return j > l.n && !q.post && Math.abs(q.x - l.x) < 1; })[0];
      if (n) skrivDag(e2, y2, n);
    });
  }
  function bocka(e, k) {
    if (k.logg && k.logg.falt !== 'vana') { pennan(e, k.x + k.w / 2, k.y + k.h / 2); setTimeout(pennaBort, 420); sattDagvarde(k.logg.d, k.logg.falt, k.logg.varde); return; }
    var p = e.sid, F = p_(fil(p)), pa = F[k.id], f = val().penna;
    if (pa && (pa.f === f || k.w < 4)) { satt(fil(p), k.id, null, null); return; }
    // Loggens text: det som står på raden, annars till vänster på samma höjd
    var l = e.karta.linjer.filter(function (q) { return q.bock === k; })[0] || e.karta.linjer.filter(function (q) { return q.y > k.y - 1 && q.y < k.y + k.h + 2.5 && q.x < k.x; }).sort(function (a, b) { return a.x - b.x; })[0], t = l && F[l.id];
    nyss[k.id] = performance.now(); pennan(e, k.x + k.w * .8, k.y + k.h * .5); setTimeout(pennaBort, 480);
    satt(fil(p), k.id, { t: Date.now(), f: f }, t ? { typ: 'klar', text: t.t, d: k.logg ? k.logg.d : undefined } : undefined);
  }
  function punkt(e, ev) { var a = e.getBoundingClientRect(); return { x: (ev.clientX - a.left) / a.width * B, y: (ev.clientY - a.top) / a.height * H }; }
  /** Vad ligger under pekaren? */
  function vad(e, q) {
    var K = e.karta, ut = null; if (!K || K.las) return null;
    function i_(r, m) { return q.x >= r.x - m && q.x <= r.x + r.w + m && q.y >= r.y - m && q.y <= r.y + r.h + m; }
    K.traffar.some(function (t) { if (i_(t, 0)) { ut = t.bock && q.x < t.bock.x + t.bock.w + .9 ? { bockpost: t.post } : { post: t.post }; return true; } });
    if (ut) return ut;
    var k = K.lador.filter(function (r) { return i_(r, .9); }).sort(function (a, b) { function av(r) { return Math.abs(q.x - r.x - r.w / 2) + Math.abs(q.y - r.y - r.h / 2); } return av(a) - av(b); })[0];
    if (k) return { lada: k };
    function linje(L) { return L.filter(function (l) { return q.x >= l.x - 1 && q.x <= l.x + l.w + 1 && q.y > l.y - (l.hog || 5) && q.y <= l.y + .7; })[0]; }
    var y = K.dagar.filter(function (r) { return i_(r, 0); })[0];
    if (y) { var l = linje(y.linjer); return l && !l.post ? { dag: y, linje: l } : { dagen: y.d, liten: !y.linjer.length }; }
    l = linje(K.linjer); if (l) return { linje: l };
    return q.y > Bujo.INNER + 1 && q.y < 203 && q.x > (sida(e.sid) === 'v' ? 7 : 15) && q.x < (sida(e.sid) === 'v' ? 133 : 141) && e.sid[0] !== 'fs' ? { fritt: true } : null;
  }
  /** Texten under pekaren när man markerar: { nu: hur den ser ut, satt(stil) }. Små tryckta namn räcker det att träffa nära. */
  function malet(e, ev, q) {
    var K = e.karta, F = fil(e.sid), los = ev.target.closest('.bb-los'), t, l; if (!K || !K.svg) return null;
    function egen(k) { var a = p_(F)[k]; return a && a.t && { nu: a, satt: function (x) { satt(F, k, rensa(Object.assign({}, a, { mk: x.mk, ft: x.ft, ri: x.ri }))); } }; }
    if (los && !los.dataset.m) return egen(los.dataset.k);
    t = K.traffar.filter(function (r) { return q.x >= r.x && q.x <= r.x + r.w && q.y >= r.y && q.y <= r.y + r.h; })[0];
    if (t) return t.post.las ? ord(t.post.text) : { nu: t.post, satt: function (x) { stilaPost(t.post, x); } };
    l = K.linjer.filter(function (r) { return p_(F)[r.id] && q.x >= r.x - 1 && q.x <= r.x + r.w + 1 && q.y > r.y - r.hog && q.y <= r.y + .9; })[0]; if (l) return egen(l.id);
    function ord(o) { return { nu: stilar()[norm(o)], satt: function (x) { sattStil(o, x); } }; }
    var bast = null, nara = 14; [].forEach.call(K.svg.querySelectorAll('text'), function (x) {
      if (x.closest('.bb-ifyllt')) return; var a = x.getBoundingClientRect(), d = Math.hypot(Math.max(a.left - ev.clientX, 0, ev.clientX - a.right), Math.max(a.top + a.height * .2 - ev.clientY, 0, ev.clientY - a.bottom + a.height * .2)); if (d < nara) { nara = d; bast = x; }
    });
    if (!bast) return null;
    var dt = dagtalet(bast, K); if (dt && mark && mark.ri) return { nu: { ri: dagring(dt) }, satt: function (y) { satt(dt.slice(0, 7), 'm:d:' + dt, y.ri ? { ri: y.ri } : null); } };
    var alla = K.dagar.reduce(function (u, y) { return u.indexOf(y.d) < 0 ? u.concat(y.d) : u; }, []).reduce(function (u, d) { return u.concat(dagord(d)); }, []).map(norm), delar_ = bast.firstElementChild && !bast.dataset.delat ? [] : bast.textContent.split(', '), a = bast.getBoundingClientRect(), n = 0, x = 0;
    if (delar_.length > 1) { var hela = delar_.map(function (t) { return t.length + 1.2; }), sum = hela.reduce(function (u, w) { return u + w; }, 0), vid = klam((ev.clientX - a.left) / a.width, 0, .999) * sum; while (n < delar_.length - 1 && (x += hela[n]) <= vid) n++; }
    var o = delar_.length ? helt(bast, delar_[n], K) : ''; if (o && alla.indexOf(norm(o)) >= 0) return ord(o);
    if (bast.parentNode !== K.svg) return null;
    var id = tryckId(bast, K.s, K.dx), nu = p_(F)[id]; return { nu: nu, satt: function (y) { if (dt && dagring(dt) && !y.mk && !y.ft && !y.ri) satt(dt.slice(0, 7), 'm:d:' + dt, null); satt(F, id, y.mk || y.ft || y.ri ? rensa({ mk: y.mk, ft: y.ft, ri: y.ri }) : null); } };
  }
  function klick(e, ev) {
    var g = ev.target.closest('[data-ga]'), q = punkt(e, ev), v;
    if (mark) {
      var mal = malet(e, ev, q); if (!mal) return; var fa = mark.ri || mark.mk; if (mark.mk) nyss['mk' + mark.mk] = performance.now(); if (mark.ri) nyss['ri' + mark.ri] = performance.now();
      function pennfarg(f) { if (f) delar.penna.style.setProperty('--f', black(f)); }
      pennan(e, q.x, q.y); setTimeout(function () { pennaBort(); pennfarg(val().penna); }, 480); mal.satt(nyStil(mal.nu, mark)); pennfarg(fa); return;
    }
    if (g) { var m = g.dataset.ga; if (m === 'ny') oppnaLada('ny'); else if (/^logg/.test(m)) { var d = Bujo.del(Bujo.dag(+loggman.slice(0, 4), +loggman.slice(5) + (m === 'logg+1' ? 1 : -1), 1)); loggman = d.ar + '-' + tva(d.man); nyaSidor(); ga(hitta('logg.0'), true); visa(); hamta(filer(['logg', 0])); } else ga(hitta(m)); return; }
    if (ev.target.closest('.bb-los')) return;
    v = vad(e, q); if (!v) return;
    if (v.bockpost) { pennan(e, q.x, q.y); setTimeout(pennaBort, 480); bockaPost(v.bockpost); }
    else if (v.post) { if (v.post.las) dagslapp(v.post.d); else postlapp(v.post, ev); }
    else if (v.lada) bocka(e, v.lada);
    else if (v.dag) skrivDag(e, v.dag, v.linje);
    else if (v.dagen) { if (v.liten) gaDag(v.dagen); else dagslapp(v.dagen); }
    else if (v.linje) skrivLinje(e, v.linje);
    else if (v.fritt) skriv(e, { x: q.x, y: q.y + 1.5, w: Math.min(80, 140 - q.x), s: 5, max: 80 }, function (t) { if (t) satt(fil(e.sid), 's:' + sid(e.sid) + ':' + id8(), { t: t, x: r1(q.x - Bujo.X[sida(e.sid)]), y: r1(q.y + .6), f: val().penna }, { typ: 'skrev', text: t }); });
  }

  /* ---------- Lösa saker: klistermärken och fri text går att flytta ---------- */
  /* Medan man drar ligger en kopia ovanpå boken och följer pekaren, så att märket kan byta sida. Sidorna ritas inte om förrän det är släppt (ritaOm),
     annars försvinner det man håller i när en sparning eller en ny hämtning kommer. */
  function skrivbar(p) { return !!p && !/^(logg|innehall|ny)$/.test(p[0]); }
  /** Sidan under pekaren, eller den närmaste, med var på den det är. */
  function under(ev) {
    var N = [delar.v.firstChild, delar.h.firstChild].filter(function (e, n) { return e && e.sid && skrivbar(e.sid) && !(matt.enkel && !n); }).map(function (e) { var a = e.getBoundingClientRect(); return { e: e, a: a, bort: Math.max(a.left - ev.clientX, 0, ev.clientX - a.right) }; }).sort(function (a, b) { return a.bort - b.bort; })[0];
    if (!N) return null; var q = punkt(N.e, ev); return { e: N.e, a: N.a, x: q.x - Bujo.X[sida(N.e.sid)], y: q.y };
  }
  /** Lyfter a (ett märke eller en text) och låter det följa pekaren. klart(träff, x, y) när det släpps, träff är null om det inte flyttats. */
  function lyft(halls, ev, a, inre, dx, dy, klart, over) {
    var B0 = delar.bord, sx = ev.clientX, sy = ev.clientY, id = ev.pointerId, svg = null, g = null, sist = null; drar = { id: id };
    function ror(m) {
      if (m.pointerId !== id) return; if (!svg && Math.hypot(m.clientX - sx, m.clientY - sy) < (ev.pointerType === 'mouse' ? 4 : 8)) return; m.preventDefault();
      if (!svg) { svg = sv('svg', { 'class': 'bb-lyft' }); g = sv('g', {}); g.append(inre.cloneNode(true)); svg.append(g); B0.append(svg); halls.classList.add('lyfts'); stangLapp(); }
      var t = under(m); if (!t) return; var b = B0.getBoundingClientRect(), k = t.a.width / B, x = r1(klam(t.x + dx, 0, 128)), y = r1(klam(t.y + dy, 8, 204)); sist = { e: t.e, x: x, y: y };
      g.setAttribute('transform', 'translate(' + r1(t.a.left - b.left + (x + Bujo.X[sida(t.e.sid)]) * k) + ' ' + r1(t.a.top - b.top + y * k) + ') scale(' + (k * (a.z || 1) * 1.08).toFixed(3) + ') rotate(' + (a.r || 0) + ')'); if (over) over(sist, svg, function (px, py) { return r1(t.a.left - b.left + px * k) + ' ' + r1(t.a.top - b.top + py * k); });
    }
    function slut(m) {
      if (m.pointerId !== id) return; removeEventListener('pointermove', ror, true); removeEventListener('pointerup', slut, true); removeEventListener('pointercancel', slut, true);
      if (svg) svg.remove(); halls.classList.remove('lyfts'); var om = drar.om; drar = null; klart(sist); if (om) ritaOm();
    }
    addEventListener('pointermove', ror, true); addEventListener('pointerup', slut, true); addEventListener('pointercancel', slut, true);
  }
  function draLos(e, ev, g, nara) {
    var k = g.dataset.k, p = e.sid, a = p_(fil(p))[k]; if (!a) return; var q = punkt(e, ev);
    ev.preventDefault(); ev.stopPropagation(); klarSkriven(); try { g.setPointerCapture(ev.pointerId); } catch (x) { /* fingret är redan släppt */ }
    lyft(g, ev, a, g.firstChild, a.x + Bujo.X[sida(p)] - q.x, a.y - q.y, function (t) {
      if (!t) { if (nara) klick(uppe(sid(p)) || e, ev); else loslapp(p, k, ev); return; }
      var nu = p_(fil(p))[k], ny = Object.assign({}, nu, { x: t.x, y: t.y }); if (!nu) return;
      if (sid(t.e.sid) === sid(p)) satt(fil(p), k, ny); else { satt(fil(t.e.sid), 's:' + sid(t.e.sid) + ':' + id8(), ny); satt(fil(p), k, null); }
    });
  }
  /* ---------- Raderna går att dra i annan ordning (Niklas 2026-12-29) ----------
     En rad på en lista byter linje, en post byter plats på dagen eller hamnar på en annan dag. Ordningen är densamma i widgeten: listans rader följer
     linjerna uppifrån, dagens poster följer s. Med musen drar man direkt, med fingret håller man kvar en stund först. */
  function radVid(e, q) {
    var K = e.karta, F = p_(fil(e.sid)); if (!K || K.las || !K.svg) return null;
    var t = K.traffar.filter(function (r) { return !r.post.las && q.x >= r.x + (r.bock ? 5 : 0) && q.x <= r.x + r.w && q.y >= r.y && q.y <= r.y + r.h; })[0], l;
    if (t) return { post: t.post, text: postText(t.post), x: t.x + (t.bock ? 5.5 : 0), y: t.y + (t.h > 9 ? 0 : t.h - 1), s: 4.8, f: t.post.f };
    l = K.linjer.filter(function (r) { return F[r.id] && q.x >= r.x - .5 && q.x <= r.x + r.w && q.y > r.y - r.hog && q.y <= r.y + .7; })[0];
    return l && { linje: l, text: F[l.id].t, x: l.x, y: l.y, s: l.s, f: F[l.id].f };
  }
  /** Linjen man släpper på: { l, dag } eller null. */
  function malrad(t, r) {
    if (!t) return null; var K = t.e.karta, x = t.x + Bujo.X[sida(t.e.sid)] + 3, ut = [];
    if (r.linje) K.linjer.forEach(function (l) { ut.push({ l: l }); }); else K.dagar.forEach(function (d) { d.linjer.forEach(function (l) { ut.push({ l: l, dag: d }); }); });
    ut = ut.filter(function (q) { q.bort = Math.abs(q.l.y - t.y) + Math.max(q.l.x - x, 0, x - q.l.x - q.l.w); return q.bort < 9 && !q.l.tryckt; }).sort(function (a, b) { return a.bort - b.bort; });
    return ut[0] || null;
  }
  function draRad(e, ev, r, klick_) {
    var p = e.sid, q = punkt(e, ev), g = sv('g', {}); klarSkriven(); skrivet(g, 0, 0, passa(r.text, 90, r.s, .8).t, r.s, black(r.f));
    lyft(el('i'), ev, { z: 1 }, g, r.x - q.x, r.y - q.y, function (t) {
      if (!t) { if (klick_) klick(uppe(sid(p)) || e, ev); return; } var m = malrad(t, r); if (!m) return;
      drar = {}; try { if (r.linje) flyttaRad(uppe(sid(p)) || e, r.linje, t.e, m.l); else flyttaDagrad(r.post, m.dag, m.l, t.e.karta.sort); } finally { drar = null; ritaOm(); }
    }, function (t, svg, plats) {
      var m = malrad(t, r), s = svg.querySelector('.bb-malrad'); if (!s) { s = sv('path', { 'class': 'bb-malrad' }); svg.prepend(s); }
      s.setAttribute('d', m ? 'M' + plats(m.l.x, m.l.y) + 'L' + plats(m.l.x + m.l.w, m.l.y) : '');
    });
  }
  function flyttaRad(e, fr, e2, till) {
    var f = fil(e.sid), f2 = fil(e2.sid), F = p_(f), sa = sid(e.sid) === sid(e2.sid); if (sa && fr.id === till.id) return;
    function las(q, l) { return [q[l.id], l.bock && q[l.bock.id]]; }
    function lagg(fi, l, c) { satt(fi, l.id, c[0] ? Object.assign({}, c[0], { b: l.bock ? l.bock.id : undefined }) : null); if (l.bock) satt(fi, l.bock.id, c[1] || null); }
    var a = las(F, fr), b = las(p_(f2), till);
    if (sa && b[0] && Math.abs(fr.x - till.x) < 1) {   // in mellan de andra: raderna däremellan flyttar ett steg
      var ner = till.y > fr.y, S = e.karta.linjer.filter(function (l) { return Math.abs(l.x - fr.x) < 1 && F[l.id] && l.y >= Math.min(fr.y, till.y) - .1 && l.y <= Math.max(fr.y, till.y) + .1; }).sort(function (q, r) { return ner ? q.y - r.y : r.y - q.y; }), C = S.map(function (l) { return las(F, l); });
      S.forEach(function (l, n) { lagg(f, l, C[(n + 1) % C.length]); }); return;
    }
    lagg(f2, till, a); lagg(f, fr, b);
  }
  function flyttaDagrad(p, y, l, sort) {
    while (l && l.post === 1 && !l.tryckt) l = y.linjer[l.n - 1]; if (!l || l.post === p) return;   // fortsättningen på en lång rad hör till raden ovanför
    if (y.d !== p.d) { var q = Object.assign({}, p, { d: y.d }); delete q.r; if (!l.post) q.r = [sort, l.n]; if (y.d.slice(0, 7) !== p.d.slice(0, 7)) satt(p.d.slice(0, 7), p.id, null, null); sparaPost(q); return; }
    var R = y.linjer.filter(function (x) { return x.post && x.post !== 1 && !x.post.las && !x.post.kl; }), P = R.map(function (x) { return x.post; }), N = R.map(function (x) { return x.n; }), fr = P.map(function (x) { return x.id; }).indexOf(p.id), till = R.indexOf(l);
    if (p.kl || fr < 0 || l.post && till < 0) return;   // det som har en tid ligger alltid i tidsordning
    if (l.post) { P.splice(till, 0, P.splice(fr, 1)[0]); } else { N[fr] = l.n; var O = P.map(function (x, n) { return [N[n], x]; }).sort(function (a, b) { return a[0] - b[0]; }); N = O.map(function (o) { return o[0]; }); P = O.map(function (o) { return o[1]; }); }
    var s = P.map(function (x) { return x.s || 0; }).sort(function (a, b) { return a - b; });
    P.forEach(function (x, n) { if (n && s[n] <= s[n - 1]) s[n] = s[n - 1] + 1; satt(y.d.slice(0, 7), x.id, utan(Object.assign({}, x, { s: s[n], r: [sort, N[n]] }))); });
  }
  /** Märket under pekaren. Med fingret räcker det att träffa bredvid, men ett tryck där gäller ändå det som ligger under. */
  function losVid(ev) {
    var g = ev.target.closest('.bb-los'); if (g || ev.pointerType === 'mouse') return g && { g: g };
    var bast = null, nara = 12; [].forEach.call(delar.bord.querySelectorAll('.bb-plats .bb-los'), function (x) { var a = x.getBoundingClientRect(), d = Math.hypot(Math.max(a.left - ev.clientX, 0, ev.clientX - a.right), Math.max(a.top - ev.clientY, 0, ev.clientY - a.bottom)); if (d < nara && x.dataset.m) { nara = d; bast = x; } });
    return bast && { g: bast, nara: true };
  }
  function nyttMarke(m, e, x, y) { var p = e.sid, f = 's:' + sid(p) + ':' + id8(); nyss[f] = performance.now(); satt(fil(p), f, { m: m, x: r1(x), y: r1(y), r: Math.round(Math.random() * 16 - 8), z: 1.6 }); }
  /** Ett klick lägger märket mitt på sidan, där lådan inte täcker, och bredvid det förra. */
  function klistra(m) {
    if (!oppen || bladdrar) return; var E = [delar.h.firstChild, delar.v.firstChild].filter(function (e, n) { return e && e.sid && skrivbar(e.sid) && !(matt.enkel && n); })[0]; if (!E) return;
    var a = E.getBoundingClientRect(), l = hel ? delar.lada.getBoundingClientRect() : null, ner = l && l.top < a.bottom && l.bottom > a.top && !delar.meny.classList.contains('uppe') ? (l.top - a.top) / a.height * H : H, upp = l && delar.meny.classList.contains('uppe') ? klam((l.bottom - a.top) / a.height * H, 0, 150) : 0, n = delar.klistrat = ((delar.klistrat || 0) + 1) % 6;
    nyttMarke(m, E, 34 + n % 3 * 28, klam((Math.min(ner, H) + upp) / 2 + 6 + (n < 3 ? -11 : 11), 24, 196));
  }
  /** Med musen går märket att dra rakt ur lådan till sin plats. */
  function draUr(b, m) {
    b.addEventListener('pointerdown', function (ev) {
      if (ev.button || ev.pointerType !== 'mouse' || !oppen || bladdrar) return; var i_ = sv('g', {}); i_.innerHTML = Bujo.FIGURER[m](); b.dataset.dragen = '';
      lyft(b, ev, { z: 1.6 }, i_, 0, 7, function (t) { if (!t) return; b.dataset.dragen = 1; setTimeout(function () { b.dataset.dragen = ''; }, 60); nyttMarke(m, t.e, t.x, t.y); });
    });
  }

  /* ---------- Lapparna som läggs ovanpå boken ---------- */
  function stangLapp() { if (delar.lapp) { delar.lapp.remove(); delar.lapp = null; document.removeEventListener('pointerdown', utanfor, true); } }
  function utanfor(ev) { if (delar.lapp && !delar.lapp.contains(ev.target)) stangLapp(); }
  function lappen(cls, ev) {
    klarSkriven(); stangLapp(); var l = el('div', 'bb-lapp ' + cls); l.setAttribute('role', 'dialog'); l.tabIndex = -1; delar.lapp = l; delar.bord.append(l);
    l.addEventListener('keydown', function (e) { e.stopPropagation(); if (e.key === 'Escape') { stangLapp(); rot.focus({ preventScroll: true }); } });
    setTimeout(function () {
      if (delar.lapp !== l) return; document.addEventListener('pointerdown', utanfor, true);
      if (ev) { var a = delar.bord.getBoundingClientRect(); l.style.left = klam(ev.clientX - a.left - l.offsetWidth / 2, 4, a.width - l.offsetWidth - 4) + 'px'; l.style.top = klam(ev.clientY - a.top + 14, 4, a.height - l.offsetHeight - 4) + 'px'; }
      if (!l.contains(document.activeElement)) l.focus({ preventScroll: true });
    }, 0);
    return l;
  }
  /** Markeringsfärgerna och Fet på en lapp. nu() = hur texten ser ut, fn(stil) sparar. */
  function stilrad(nu, fn) {
    var r = el('div', 'bb-lrad bb-stil');
    function rita() { var q = nu() || {}; r.replaceChildren.apply(r, [el('span', null, 'Markera')].concat(MARK.map(function (f) { var b = knapp('', 'bb-mark' + (q.mk === f[1] ? ' vald' : ''), function () { nyss['mk' + f[1]] = performance.now(); fn(nyStil(nu(), { mk: f[1] })); rita(); }); b.style.setProperty('--f', f[1]); b.setAttribute('aria-label', 'Markera med ' + f[0]); b.title = f[0]; b.setAttribute('aria-pressed', q.mk === f[1]); return b; }), (function () { var b = knapp('Fet', 'bb-lk bb-fet' + (q.ft ? ' vald' : ''), function () { fn(nyStil(nu(), { ft: 1 })); rita(); }); b.setAttribute('aria-pressed', !!q.ft); return b; })(), (function () { var b = knapp('Ringa in', 'bb-lk' + (q.ri ? ' vald' : ''), function () { var f = (nu() || {}).ri || val().penna; nyss['ri' + f] = performance.now(); fn(nyStil(nu(), { ri: f })); rita(); }); b.setAttribute('aria-pressed', !!q.ri); return b; })())); }
    rita(); return r;
  }
  function sattMark(m) {
    mark = m; delar.bord.classList.toggle('markerar', !!m); var b = delar.verktyg.querySelector('[data-lada="penna"]'); b.classList.toggle('pa', !!m);
    b.lastChild.textContent = !m ? 'Penna' : m.sudda ? 'Suddar' : m.ri ? 'Ringar in' : m.mk && m.ft ? 'Markerar fett' : m.mk ? 'Markerar' : 'Fet text';
    if (m) b.style.setProperty('--f', m.mk || m.ri || 'transparent'); pennval(); if (hel) placeraMeny(); if (lada === 'penna') ritaLada();
  }
  /** Pricken på knappen Penna visar vad som är valt när lådan är stängd: pennans färg, markeringens eller ringens. */
  function pennval() {
    var b = delar.verktyg && delar.verktyg.querySelector('[data-lada="penna"]'), e = b && b.querySelector('.bb-prick'); if (!b) return; if (!e) { e = el('i', 'bb-prick'); b.insertBefore(e, b.lastChild); }
    var m = mark || {}, f = FARGER.filter(function (x) { return x[1] === val().penna; })[0]; e.hidden = !!mark && !m.mk && !m.ri; e.className = 'bb-prick' + (m.mk ? ' mk' : m.ri ? ' ri' : ''); e.style.setProperty('--f', m.mk || black(m.ri || val().penna)); b.title = mark ? b.lastChild.textContent : 'Penna' + (f ? ', ' + f[0] : ''); b.setAttribute('aria-label', b.title);
  }
  /** Markering, Fet text och ring väljs var för sig och gäller tillsammans tills man väljer bort dem. */
  function valjMark(q) {
    var m = { mk: mark && mark.mk, ft: mark && mark.ft, ri: mark && mark.ri }; if (q.mk) m.mk = m.mk === q.mk ? undefined : q.mk; if (q.ft) m.ft = m.ft ? undefined : 1; if (q.ri) m.ri = m.ri === q.ri ? undefined : q.ri;
    sattMark(m.mk || m.ft || m.ri ? rensa(m) : null); valt(1600);
  }
  /** Pennans låda stänger sig när man har valt (Niklas 2026-12-29), i helskärm ligger den ju över boken. vantar = ms, så att man hinner välja färg och Fet text ihop. */
  function valt(vantar) { clearTimeout(delar.valtid); delar.valtid = setTimeout(function () { if (lada !== 'penna') return; if (delar.lada.contains(document.activeElement)) delar.verktyg.querySelector('[data-lada="penna"]').focus({ preventScroll: true }); lada = ''; ritaLada(); if (window.HubKort) HubKort.layout('bujobok'); framme(); }, vantar || 0); }
  /** Pluset i bokens hörn (Niklas 2026-12-29): en händelse på valfri dag, en födelsedag eller en högtidsdag. De två sista är samma dagar som i Bujjo utskrifter. */
  function nylapp(typ) {
    var l = lappen('dag'), topp = el('div', 'bb-ltopp'), val_ = el('div', 'bb-lrad'), f = el('form', 'bb-lform'), v = sidor[matt.enkel ? i : i + 1], t = idag(), hogtid = typ === 'hogtid', namn = el('input', 'bb-lfalt'), besked = el('p', 'bb-lom'), klar = el('button', 'bb-lk'), dl = el('label', 'bb-kryss'), dc = el('input');
    if (v && v[0] === 'vecka' && (t < v[1] || t > v[1] + 6 * DYGN)) t = v[1]; else if (v && v[0] === 'ms' && man(t) !== fil(v)) t = Bujo.dag(v[1][0], v[1][1], 1);
    l.setAttribute('aria-label', 'Lägg till'); topp.append(el('b', '', 'Lägg till'), ikonknapp('stang', 'Stäng', stangLapp));
    [['', 'Händelse'], ['dag', 'Födelsedag'], ['hogtid', 'Högtidsdag']].forEach(function (q) { var b = knapp(q[1], 'bb-lk' + (q[0] === (typ || '') ? ' vald' : ''), function () { nylapp(q[0]); }); b.setAttribute('aria-pressed', q[0] === (typ || '')); val_.append(b); });
    namn.type = 'text'; namn.required = true; namn.autocomplete = 'off'; besked.setAttribute('role', 'status'); besked.hidden = true; klar.type = 'submit'; klar.textContent = 'Lägg till'; dc.type = 'checkbox';
    function falt(typ_, etikett) { var e = el('input', 'bb-ldat'); e.type = typ_; e.setAttribute('aria-label', etikett); return e; }
    function sager(s) { besked.textContent = s; besked.hidden = !s; }
    if (!typ) {
      var dat = falt('date', 'Datum'), fr = falt('time', 'Från klockan'), ti = falt('time', 'Till klockan'), rad = el('div', 'bb-lrad');
      namn.maxLength = 160; namn.placeholder = 'Vad händer?'; namn.setAttribute('aria-label', 'Vad händer'); dat.value = Bujo.iso(t); dat.required = true; var tider = el('em'); tider.append('Klockan ', fr, ' till ', ti); rad.append(dat, tider); f.append(namn, rad);
      if (delaMed) { dl.append(dc, 'Dela med ' + delaMed); f.append(dl); }
      f.addEventListener('submit', function (e) {
        e.preventDefault(); if (Math.abs(+dat.value.slice(0, 4) - new Date().getFullYear()) > 5) { sager('Välj ett datum närmare i tiden'); return; } if (ti.value && !fr.value) { sager('Välj också när det börjar'); return; } if (ti.value && ti.value <= fr.value) { sager('Sluttiden är före starttiden'); return; }
        var x = tolka(namn.value); if (!x.t) return; if (fr.value) { x.kl = fr.value.replace(':', '.'); x.sl = ti.value.replace(':', '.') || undefined; }
        var d = dat.value, p = rensa({ id: 'p:' + id8(), d: d, t: x.t.slice(0, 200), s: Date.now(), f: val().penna, kl: x.kl, sl: x.sl }); if (dc.checked) p.dl = 1; if (!p.kl) delete p.kl; if (!p.sl) delete p.sl;
        sparaPost(p); stangLapp(); gaDag(d);
      });
    } else {
      var dn = falt('number', 'Dag'), ma = el('select', 'bb-ldat'), ar_ = falt('number', hogtid ? 'Vilket år' : 'Födelseår'), rad2 = el('div', 'bb-lrad'), mo = null, x = Bujo.del(t);
      namn.maxLength = 30; namn.placeholder = hogtid ? 'Vad ni firar, till exempel Blev ihop' : 'Vem fyller år?'; namn.setAttribute('aria-label', hogtid ? 'Vad ni firar' : 'Namn'); dn.min = 1; dn.max = 31; dn.required = true; dn.value = x.d; ma.setAttribute('aria-label', 'Månad');
      Bujo.MAN.forEach(function (m, n) { var o = el('option', null, m); o.value = n + 1; ma.append(o); }); ma.value = x.man; ar_.min = 1900; ar_.max = new Date().getFullYear() + (hogtid ? 20 : 0); ar_.placeholder = hogtid ? 'År, valfritt' : 'Födelseår, valfritt'; dn.classList.add('bb-dn'); rad2.append(dn, ma, ar_);
      if (hogtid) { mo = el('select', 'bb-ldat'); mo.setAttribute('aria-label', 'Motiv'); Object.keys(Bujo.MOTIV).forEach(function (k) { if (k === 'fest') return; var o = el('option', null, 'Motiv: ' + Bujo.MOTIV[k].namn.toLowerCase()); o.value = k; mo.append(o); }); rad2.append(mo); }
      dl.append(dc, 'Dela dagen. Utan bock är det bara du som ser den.'); f.append(namn, rad2, dl, el('p', 'bb-lom', 'Kommer tillbaka varje år. Ändra delning eller ta bort gör du i fliken Bujjo utskrifter.'));
      if (!kanDagar) { klar.disabled = true; sager('Dagarna är inte hämtade än. Försök igen om en stund.'); hamtaDagar(function () { klar.disabled = false; sager(''); }); }
      f.addEventListener('submit', function (e) {
        e.preventDefault(); if (klar.disabled) return; klar.disabled = true; var mitt = varv, p = { gor: 'ny', id: id8() + id8(), namn: namn.value, man: +ma.value, d: +dn.value, ar: ar_.value ? +ar_.value : null, dela: dc.checked }; if (mo) p.motiv = mo.value;
        C.api('hubbDagar', p).then(function (d) {
          if (mitt !== varv) return; taDagar(d); if (window.HubJessi && HubJessi.nyaDagar) HubJessi.nyaDagar(d); if (delar.lapp !== l) return; stangLapp();
          var nu = Bujo.del(idag()), a = Math.max(p.ar && mo ? p.ar : 0, nu.ar + (p.man < nu.man || p.man === nu.man && p.d < nu.d ? 1 : 0)); if (a <= nu.ar + 1) gaDag(Bujo.iso(Bujo.dag(a, p.man, p.d)));
        }, function (e_) { if (mitt !== varv) return; klar.disabled = false; sager(String(e_ && e_.message || 'Hubben svarar inte')); });
      });
    }
    f.append(besked, klar); l.append(topp, val_, f); if (matchMedia('(pointer: fine)').matches) namn.focus({ preventScroll: true });
  }
  function postlapp(p, ev) {
    var l = lappen('liten', ev), f = el('input', 'bb-lfalt'), dat = el('input', 'bb-ldat'), kl = el('input', 'bb-ldat'), besked = el('p', 'bb-lom'), nar = el('div', 'bb-lrad'), rad = el('div', 'bb-lrad'), rad2 = el('div', 'bb-lrad');
    function gor(fn) { return function () { stangLapp(); fn(); }; }
    f.type = 'text'; f.maxLength = 200; f.value = postText(p); f.setAttribute('aria-label', 'Texten'); f.style.color = black(p.f);
    function spara() { var x = tolka(f.value); if (!x.t || f.value === postText(p)) return; var q = Object.assign({}, p, { t: x.t, kl: x.kl, sl: x.sl }); if (!x.kl) { delete q.kl; delete q.sl; } if (q.kl !== p.kl) delete q.r; p = q; kl.value = (q.kl || '').replace('.', ':'); sparaPost(q); }
    f.addEventListener('keydown', function (e) { if (e.key === 'Enter') { spara(); stangLapp(); } }); f.addEventListener('blur', spara);
    dat.type = 'date'; dat.value = p.d; dat.setAttribute('aria-label', 'Datum'); besked.setAttribute('role', 'status'); besked.hidden = true;
    // Datum och klockslag för att skjuta på saken (Niklas 2026-12-29). Lappen ligger kvar så att båda går att välja. Medan man skriver årtalet är datumet orimligt.
    dat.addEventListener('change', function () {
      var ar = +dat.value.slice(0, 4) - new Date().getFullYear(); if (!dat.value || Math.abs(ar) > 5 || dat.value === p.d) return;
      spara(); flyttaPost(p, dat.value); p = Object.assign({}, p, { d: dat.value }); delete p.r; besked.hidden = false; besked.textContent = 'Flyttad till ' + dagText(p.d);
    });
    // Klockslaget är detsamma som står först i texten. En sluttid följer med.
    kl.type = 'time'; kl.value = (p.kl || '').replace('.', ':'); kl.setAttribute('aria-label', 'Klockslag'); kl.addEventListener('change', function () {
      var x = tolka(f.value), m = function (s) { return +s.slice(0, 2) * 60 + +s.slice(3); }, ny = kl.value, slut = x.kl && x.sl && ny ? m(x.sl) - m(x.kl) + m(ny) : 0; if (!x.t) return;
      f.value = postText({ t: x.t, kl: ny.replace(':', '.'), sl: slut > 0 && slut < 1440 ? tva(Math.floor(slut / 60)) + '.' + tva(slut % 60) : '' }); spara();
    });
    nar.append(el('span', null, 'Skjut upp till'), dat, kl);
    rad.append(knapp(p.k ? 'Inte klar' : 'Klar', 'bb-lk', gor(function () { bockaPost(p); })), knapp('I morgon', 'bb-lk', gor(function () { flyttaPost(p, Bujo.iso(Math.max(Bujo.tid(p.d), idag()) + DYGN)); })), knapp('Nästa vecka', 'bb-lk', gor(function () { flyttaPost(p, Bujo.iso(Bujo.tid(p.d) + 7 * DYGN)); })));
    if (delaMed) {
      var dl = el('label', 'bb-kryss'), c = el('input'); c.type = 'checkbox'; c.checked = !!p.dl; dl.append(c, 'Dela med ' + delaMed);
      c.addEventListener('change', function () { var q = Object.assign({}, p); if (c.checked) q.dl = 1; else delete q.dl; p = q; sparaPost(q); }); l.append(dl);
    }
    rad2.append(knapp('Ta bort', 'bb-lk fara', gor(function () { tabortPost(p); })));
    l.prepend(f, nar, besked, rad); l.append(stilrad(function () { return p; }, function (q) { p = stilaPost(p, q); }), rad2);
  }
  function loslapp(p, k, ev) {
    var l = lappen('liten', ev), rad = el('div', 'bb-lrad'), F = fil(p);
    function andra(fn) { return function () { var a = Object.assign({}, p_(F)[k]); fn(a); satt(F, k, a); }; }
    rad.append(knapp('Större', 'bb-lk', andra(function (a) { a.z = r1(Math.min(4, (a.z || 1) * 1.25)); })), knapp('Mindre', 'bb-lk', andra(function (a) { a.z = r1(Math.max(.6, (a.z || 1) / 1.25)); })), knapp('Vrid', 'bb-lk', andra(function (a) { a.r = ((a.r || 0) + 15) % 360; })), knapp('Ta bort', 'bb-lk fara', function () { stangLapp(); satt(F, k, null, p_(F)[k].t ? null : undefined); }));
    l.append(rad); if (p_(F)[k].t) l.append(stilrad(function () { return p_(F)[k]; }, function (q) { satt(F, k, rensa(Object.assign({}, p_(F)[k], { mk: q.mk, ft: q.ft, ri: q.ri }))); }));
  }
  /** Hela dagen på en lapp: allt som är skrivet, och humör, sömn och vatten. Fungerar oavsett vilka sidor som är valda. */
  function dagslapp(d) {
    var l = lappen('dag'), g = Bujo.dagen(Bujo.tid(d)), topp = el('div', 'bb-ltopp'), inne = el('div', 'bb-linne'), f = el('input', 'bb-lfalt');
    var namn = ['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag'][g.v] + ' ' + dagText(d);
    l.setAttribute('aria-label', namn); topp.append(el('b', g.rod ? 'rod' : '', namn), ikonknapp('stang', 'Stäng', stangLapp));
    var om = fest.filter(function (x) { return x.man === g.man && x.d === g.d && !(x.ar > g.ar); }).map(function (x) { return x.namn + (x.ar && g.ar > x.ar ? ' ' + (g.ar - x.ar) + ' år' : ''); }).concat(g.helg, g.tema, g.namn ? g.namn.split(', ') : []), orden = el('div', 'bb-ord'), valt = '';
    // Det som är tryckt på dagen går att markera härifrån också, för den som har svårt att träffa de små namnen på sidan
    function ritaOrden() {
      var G = stilar(); orden.replaceChildren.apply(orden, om.map(function (o) { var q = G[norm(o)] || {}, b = knapp(o, q.ft ? 'fet' : '', function () { valt = valt === o ? '' : o; ritaOrden(); }); stilad(b, q); b.setAttribute('aria-expanded', valt === o); b.title = 'Markera'; return b; }).concat(valt ? [stilrad(function () { return stilar()[norm(valt)]; }, function (q) { sattStil(valt, q); })] : []));
    }
    f.type = 'text'; f.maxLength = 160; f.placeholder = 'Skriv, t.ex. 14.30 Tandläkaren'; f.enterKeyHint = 'done'; f.setAttribute('aria-label', 'Skriv på ' + dagText(d));
    f.addEventListener('keydown', function (e) { if (e.key === 'Enter' && f.value.trim()) { nyPost(d, f.value); f.value = ''; } });
    f.addEventListener('blur', function () { if (f.value.trim()) { nyPost(d, f.value); f.value = ''; } });
    function stilad(e, p) { if (p.mk) e.style.background = p.mk + (val().mork ? '66' : ''); if (p.ft) e.style.fontWeight = 700; if (p.ri) { e.style.outline = '2px solid ' + black(p.ri); e.style.outlineOffset = '1px'; e.style.borderRadius = '14px'; } }
    l.rita = function () {
      var ut = []; ritaOrden();
      dagensKal(d).forEach(function (h) { var r = el('div', 'bb-lpost las', postText(h)); r.title = h.vem ? h.vem + ' har delat det här' : 'Från kalendern'; r.style.color = black(h.f); stilad(r, h); ut.push(r); });
      dagensPoster(d).forEach(function (p) {
        var r = el('div', 'bb-lpost' + (p.k ? ' klar' : '')), b = knapp('', 'bb-lbock', function () { bockaPost(p); }), t = knapp(postText(p), 'bb-ltext', function (ev) { postlapp(p, ev); });
        b.setAttribute('aria-label', (p.k ? 'Inte klar: ' : 'Bocka av ') + p.t); b.setAttribute('aria-pressed', !!p.k); b.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="4" width="13" height="13"/>' + (p.k ? '<path class="' + (nyss[p.id] && performance.now() - nyss[p.id] < 700 ? 'ritas' : '') + '" pathLength="1" d="M4 10l4 5Q11 7 18 2"/>' : '') + '</svg>';
        t.style.color = black(p.f); stilad(t, p); r.append(b, t); ut.push(r);
      });
      if (d <= Bujo.iso(idag())) {
        var igar = Bujo.iso(Bujo.tid(d) - DYGN), kvar = d === Bujo.iso(idag()) ? dagensPoster(igar).filter(function (p) { return !p.k && !p.kl; }) : [];
        if (kvar.length) ut.push(knapp(kvar.length === 1 ? 'Flytta hit det som blev kvar i går' : 'Flytta hit ' + kvar.length + ' saker som blev kvar i går', 'bb-lk', function () { kvar.forEach(function (p) { flyttaPost(p, d); }); }));
        if (harMigran() || dagvarde(d, 'migran')) { var mr = el('div', 'bb-lmat'), ma = dagvarde(d, 'migran'), mb = knapp(ma ? 'Ja' : 'Markera', 'bb-lval humor' + (ma ? ' vald' : ''), function () { sattDagvarde(d, 'migran', 1); }); mb.setAttribute('aria-pressed', !!ma); mr.append(el('span', null, 'Migrän'), mb); ut.push(mr); }
        [['humor', 'Humör', [1, 2, 3, 4, 5]], ['somn', 'Sömn', [4, 5, 6, 7, 8, 9, 10]], ['vatten', 'Vatten', [1, 2, 3, 4, 5, 6, 7, 8]]].forEach(function (q) {
          var r = el('div', 'bb-lmat'), nu = dagvarde(d, q[0]); r.append(el('span', null, q[1]));
          q[2].forEach(function (n) { var b = knapp(q[0] === 'humor' ? HUMOR[n] : q[0] === 'vatten' ? '' : n + (n === 10 ? '+' : ''), 'bb-lval ' + q[0] + ((q[0] === 'vatten' ? nu >= n : nu === n) ? ' vald' : ''), function () { sattDagvarde(d, q[0], n); }); b.setAttribute('aria-pressed', q[0] === 'vatten' ? nu >= n : nu === n); if (q[0] === 'vatten') { b.innerHTML = '<svg viewBox="0 0 12 16" aria-hidden="true"><path d="M6 1Q11 8 11 10.500A5 4.800 0 0 1 1 10.500Q1 8 6 1Z"/></svg>'; b.setAttribute('aria-label', n + ' glas'); } r.append(b); });
          ut.push(r);
        });
      }
      inne.replaceChildren.apply(inne, ut);
    };
    l.append(topp); if (om.length) l.append(orden); l.append(f, inne);
    var v = sidor[matt.enkel ? i : i + 1]; if (!v || v[0] !== 'vecka' || v[1] !== Bujo.mandag(g.t)) l.append(knapp('Slå upp veckan', 'bb-lk', function () { stangLapp(); gaDag(d); }));
    l.rita(); if (matchMedia('(pointer: fine)').matches) f.focus({ preventScroll: true });
    hamta([d.slice(0, 7)]);
  }

  /* ---------- Lådan under boken: byta sidor, klistermärken, pennor och pärm ---------- */
  function oppnaLada(n) { lada = lada === n ? '' : n; ritaLada(); if (window.HubKort) HubKort.layout('bujobok'); if (lada && delar.lada.firstChild) delar.lada.scrollIntoView({ block: 'nearest', behavior: lugn() ? 'auto' : 'smooth' }); }
  function valjare(namn, val_, nu, fn) {
    var l = el('label', 'bb-val'), s = el('select'), grupp = null, sist = ''; l.append(el('span', null, namn), s);
    val_.forEach(function (v) { if (v[2] && v[2] !== sist) { grupp = el('optgroup'); grupp.label = sist = v[2]; s.append(grupp); } var o = el('option', null, v[1]); o.value = v[0]; (v[2] ? grupp : s).append(o); });
    s.value = nu; s.addEventListener('change', function () { fn(s.value); }); return l;
  }
  function teman() { return [['arstid', 'En bild per månad']].concat(Bujo.TEMAN.map(function (t) { return [t.id, t.namn]; })); }
  /** Små bilder av sidsorterna, i grupper. rita(id) ger sidans SVG. */
  function galleri(sorter, nu, rita, fn) {
    var ut = el('div', 'bb-galleri'), sist = null, rutor;
    sorter.forEach(function (s) {
      if (s.g !== sist) { sist = s.g; if (s.g) ut.append(el('h4', null, s.g)); rutor = el('div', 'bb-rutor'); ut.append(rutor); }
      var b = knapp('', 'bb-prov' + (s.id === nu ? ' vald' : ''), function () { fn(s.id); }), r = el('span', 'bb-mini'); r.dataset.id = s.id; b.append(r, el('span', null, s.namn)); if (s.id === nu) b.setAttribute('aria-current', 'true'); rutor.append(b);
    });
    // Bilderna ritas först när de syns
    var ob = new IntersectionObserver(function (l) { l.forEach(function (x) { if (x.isIntersecting) { ob.unobserve(x.target); x.target.innerHTML = rita(x.target.dataset.id); } }); }, { rootMargin: '200px' });
    ut.querySelectorAll('.bb-mini').forEach(function (r) { ob.observe(r); });
    return ut;
  }
  function ritaLada() {
    var h = delar.lada, v = val(), ut = []; if (!h) return; delete rot.dataset.byt;
    delar.verktyg.querySelectorAll('[data-lada]').forEach(function (b) { b.setAttribute('aria-expanded', b.dataset.lada === lada); });
    if (lada === 'penna') {
      var r = el('div', 'bb-lrad'); FARGER.forEach(function (f) { var b = knapp('', 'bb-farg' + (v.penna === f[1] ? ' vald' : ''), function () { sattVal(function (q) { q.penna = f[1]; }); sattMark(null); ritaLada(); valt(); }); b.style.setProperty('--f', black(f[1])); b.setAttribute('aria-label', 'Skriv med ' + f[0]); b.title = f[0]; b.setAttribute('aria-pressed', v.penna === f[1]); r.append(b); });
      var m = el('div', 'bb-lrad'); function lage(b, q, pa) { b.setAttribute('aria-pressed', !!pa); if (pa) b.classList.add('vald'); m.append(b); }
      MARK.forEach(function (f) { var pa = mark && mark.mk === f[1], b = knapp('', 'bb-mark', function () { valjMark({ mk: f[1] }); }); b.style.setProperty('--f', f[1]); b.setAttribute('aria-label', 'Markera med ' + f[0]); b.title = f[0]; lage(b, f, pa); });
      lage(knapp('Fet text', 'rc-knapp bb-fet', function () { valjMark({ ft: 1 }); }), 0, mark && mark.ft); lage(knapp('Sudda markering', 'rc-knapp', function () { sattMark(mark && mark.sudda ? null : { sudda: 1 }); valt(); }), 0, mark && mark.sudda);
      var ri = el('div', 'bb-lrad'); FARGER.forEach(function (f) { var pa = !!mark && mark.ri === f[1], b = knapp('', 'bb-farg ring' + (pa ? ' vald' : ''), function () { valjMark({ ri: f[1] }); }); b.style.setProperty('--f', black(f[1])); b.setAttribute('aria-label', 'Ringa in med ' + f[0]); b.title = 'Ringa in, ' + f[0]; b.setAttribute('aria-pressed', pa); ri.append(b); });
      ut.push(el('h4', 'bb-lrub', 'Skriv med'), r, el('h4', 'bb-lrub', 'Markera'), m, el('h4', 'bb-lrub', 'Ringa in'), ri, el('p', 'muted small', mark ? 'Klicka på det du vill ändra, även datum, namnsdagar, helgdagar och rubriker. Färg, Fet text och ring går att ha på samtidigt. Samma en gång till tar bort. Välj en penna för att skriva igen.' : 'Välj en överstrykningspenna, Fet text eller en ring och klicka sedan på det du vill framhäva. Ett markerat namn är markerat på alla sidor och varje år.'));
    } else if (lada === 'klister') {
      var k = el('div', 'bb-klister'), G = Bujo.MARKEN || [['', Object.keys(Bujo.FIGURER).map(function (m) { return [m, m]; })]], flikar_ = el('div', 'bb-lrad'); if (!(delar.grupp < G.length)) delar.grupp = 0;
      G.forEach(function (g, n) { var b = knapp(g[0], 'rc-knapp' + (n === delar.grupp ? ' vald' : ''), function () { delar.grupp = n; ritaLada(); }); b.setAttribute('aria-pressed', n === delar.grupp); flikar_.append(b); });
      G[delar.grupp][1].forEach(function (m) { var b = knapp('', 'bb-marke', function () { if (!b.dataset.dragen) klistra(m[0]); }), bred = /^(e_|tejp|vimplar)/.test(m[0]); b.innerHTML = '<svg viewBox="' + (/^e_/.test(m[0]) ? '-6.8 -8 13.6 11.6' : bred ? '-9.5 -9 19 14' : '-7 -11.400 14 12.900') + '" aria-hidden="true">' + Bujo.FIGURER[m[0]]() + '</svg>'; b.title = m[1]; b.setAttribute('aria-label', 'Klistra in ' + m[1]); draUr(b, m[0]); k.append(b); });
      ut.push(flikar_, k, el('p', 'muted small', 'Klicka på ett märke eller dra det med musen dit det ska sitta. Det går att flytta hur mycket du vill, även till andra sidan. Klicka på det för att ändra storlek, vrida eller ta bort.'));
    } else if (lada === 'parm') {
      var pr = el('div', 'bb-lrad'); PARMAR.forEach(function (f) { var b = knapp('', 'bb-parmval' + (v.parm === f[0] ? ' vald' : ''), function () { sattVal(function (q) { q.parm = f[0]; }); ritaLada(); }); b.dataset.parm = f[0]; b.setAttribute('aria-label', f[1]); b.title = f[1]; b.setAttribute('aria-pressed', v.parm === f[0]); pr.append(b); });
      var kr = el('div', 'bb-lrad'); [['namn', 'Namnsdagar'], ['temadagar', 'Temadagar'], ['manen', 'Månens faser']].forEach(function (q) { var l = el('label', 'bb-kryss'), c = el('input'); c.type = 'checkbox'; c.checked = v[q[0]]; c.addEventListener('change', function () { sattVal(function (x) { x[q[0]] = c.checked; }); }); l.append(c, q[1]); kr.append(l); });
      kr.append(valjare('Bilder', teman(), v.tema, function (t) { sattVal(function (x) { x.tema = t; }); })); var sr = el('div', 'bb-lrad'); [['Ljusa sidor', false], ['Mörka sidor', true]].forEach(function (q) { var b = knapp(q[0], 'rc-knapp' + (v.mork === q[1] ? ' vald' : ''), function () { sattVal(function (x) { x.mork = q[1]; }); ritaLada(); }); b.setAttribute('aria-pressed', v.mork === q[1]); sr.append(b); }); sr.append(el('span', 'muted small', 'Gäller din bok överallt. Utskrifterna är alltid ljusa.')); ut.push(pr, sr, kr, telefonDel());
    } else if (lada === 'ny') {
      var titel = el('input', 'bb-titel'); titel.type = 'text'; titel.maxLength = 30; titel.placeholder = 'Vad ska sidan heta?'; titel.setAttribute('aria-label', 'Sidans namn');
      var S = Bujo.SORTER.filter(function (s) { return Bujo.passar(s, 'es'); });
      ut.push(titel, galleri(grupperat(S), '', function (id) { return sidSvg(['e', ''], id); }, function (id) {
        var ny = id8(), e = egna(), namn = titel.value.trim() || S.filter(function (s) { return s.id === id; })[0].namn; lada = ''; ritaLada();
        satt('alltid', 'e:' + ny, { titel: namn.slice(0, 30), sort: id, o: e.length ? e[e.length - 1].o + 1 : 1 }, { typ: 'skrev', text: 'Ny sida: ' + namn.slice(0, 30) }); data['e-' + ny] = { v: 0, p: {} }; nyaSidor();
        var j = hitta('e.' + ny); if (!matt.enkel) j -= j % 2; if (j === i) { visa(); bytBlad(sida(sidor[hitta('e.' + ny)]), function () { }); } else ga(j);
      }));
    } else if (lada === 'byt') ut = bytLada(v);
    h.hidden = !lada; h.replaceChildren.apply(h, ut); if (window.HubKort) HubKort.layout('bujobok');
  }
  /** Widgeten Bujjo i GK Launcher: koden som kopplar en telefon till just den här boken, och de som redan är kopplade. */
  function telefonDel() {
    var h = el('div', 'bb-telefon'), rad = el('div', 'bb-lrad'), lista = el('div', 'bb-lrad'), text = el('p', 'muted small', 'Widgeten Bujjo i GK Launcher visar din bok på telefonen och plattan. Ta fram en kod och skriv in den i widgeten. Flera enheter kan ha samma bok.');
    var kod = knapp('Koppla en telefon eller platta', 'rc-knapp', function () { fraga({ gor: 'kod' }); }), kollar = 0;
    // Medan koden är ny syns enheterna i listan när de kopplats, i högst tre minuter.
    function kolla() { if (h.isConnected && kollar-- > 0) { if (!document.hidden) fraga({}); vakt = setTimeout(kolla, 10000); } }
    var vakt = 0;
    function fraga(q) {
      if (!C) return; var mitt = varv; kod.disabled = !!q.gor;
      C.api('hubbBujoWidget', q).then(function (d) {
        if (mitt !== varv) return; kod.disabled = false;
        if (d.kod) { kod.textContent = 'Ny kod'; rad.replaceChildren(el('strong', 'bb-kod', d.kod), el('span', 'muted small', 'Skriv koden i widgeten på varje telefon och platta som ska ha boken. Den gäller i ' + d.minuter + ' minuter.'), kod); kollar = 18; clearTimeout(vakt); vakt = setTimeout(kolla, 10000); }
        lista.replaceChildren.apply(lista, d.telefoner.map(function (t) {
          var s = el('span', 'bb-tel', t.namn), b = knapp('Koppla från', 'rc-knapp', function () { fraga({ gor: 'bort', id: t.id }); }); b.setAttribute('aria-label', 'Koppla från ' + t.namn); s.append(b); return s;
        })); if (window.HubKort) HubKort.layout('bujobok');
      }, function (e) { if (mitt !== varv) return; kod.disabled = false; text.textContent = String(e && e.message || 'Hubben svarar inte'); });
    }
    rad.append(kod); h.append(el('h4', 'bb-lrub', 'Bujjo på telefonen och plattan'), text, rad, lista); fraga({}); return h;
  }
  function grupperat(l) { var g = []; l.forEach(function (s) { if (g.indexOf(s.g) < 0) g.push(s.g); }); return l.slice().sort(function (a, b) { return g.indexOf(a.g) - g.indexOf(b.g); }); }
  function bytbar(p) { return p && PLATS[p[0]]; }
  function bytlista(p) { return p[0] === 'vecka' ? Bujo.VECKOR : p[0] === 'as' ? Bujo.ARLAG : p[0] === 'fs' ? Bujo.FORSATT : Bujo.SORTER.filter(function (q) { return Bujo.passar(q, p[0] === 'e' ? 'es' : p[0]); }); }
  function bytLada(v) {
    var par = matt.enkel ? [['h', sidor[i]]] : [['v', sidor[i]], ['h', sidor[i + 1]]], val_ = par.filter(function (q) { return bytbar(q[1]); }), nu = val_.filter(function (q) { return q[0] === bytSida; })[0] || val_[0], ut = [];
    if (!nu) return [el('p', 'muted small', 'De här sidorna går inte att byta. Bläddra till en vecka, en månad, årsöversikten eller en egen sida.')];
    var p = nu[1], o = installt(p), so = sorten(p, o), m = manadFor(p), pl = plats(p), egenNyckel = 'o:' + sid(p), rad = el('div', 'bb-lrad'), alla = delar.alla !== false;
    // Vilken sida det gäller ska inte gå att missa (Niklas 2026-12-29): två stora knappar, den valda har en ram i boken och ett tryck på den andra väljer den.
    rot.dataset.byt = nu[0];
    if (!matt.enkel) {
      var s = el('div', 'bb-sidval'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', 'Sidan att byta');
      par.forEach(function (q) {
        var kan = bytbar(q[1]), l = kan && bytlista(q[1]).filter(function (x) { return x.id === sorten(q[1], installt(q[1])); })[0], b = knapp('', q === nu ? 'vald' : '', function () { bytSida = q[0]; ritaLada(); }), t = el('span');
        var bild = el('span', 'bb-uppsl ' + q[0]); bild.append(el('i'), el('i')); t.append(el('strong', null, q[0] === 'v' ? 'Vänster sida' : 'Höger sida'), el('span', null, kan ? PLATS[q[1][0]] + (l && l.namn !== PLATS[q[1][0]] ? ', ' + l.namn : '') : 'Går inte att byta'));
        b.append(bild, t); b.disabled = !kan; b.setAttribute('aria-pressed', q === nu); s.append(b);
      });
      ut.push(el('h4', 'bb-lrub', 'Vilken sida vill du byta?'), s);
    }
    var sorter = bytlista(p), flera = { ls: 'alla veckor', vecka: 'alla veckor', es: 'alla månader', ms: 'alla månader' }[p[0]];
    if (flera) rad.append(valjare('Gäller', [['alla', flera.charAt(0).toUpperCase() + flera.slice(1)], ['en', p[0] === 'ls' || p[0] === 'vecka' ? 'Bara den här veckan' : 'Bara den här månaden']], alla ? 'alla' : 'en', function (x) { delar.alla = x === 'alla'; }));
    if (p[0] === 'e') {
      var e = egna().filter(function (q) { return q.id === p[1]; })[0], t = el('input', 'bb-titel'); t.type = 'text'; t.maxLength = 30; t.value = e.titel; t.setAttribute('aria-label', 'Sidans namn');
      var andra = function (fn) { var a = Object.assign({}, p_('alltid')['e:' + p[1]]); fn(a); satt('alltid', 'e:' + p[1], a); };
      t.addEventListener('change', function () { andra(function (a) { a.titel = t.value.trim(); }); });
      var bort = knapp('Ta bort sidan', 'rc-knapp', function () { if (bort.dataset.saker) { satt('alltid', 'e:' + p[1], null, null); lada = ''; nyaSidor(); visa(); ritaLada(); } else { bort.dataset.saker = 1; bort.textContent = 'Säker? Det som står på den försvinner ur boken'; } });
      rad.append(t, valjare('Bild', teman(), e.tema || 'arstid', function (x) { andra(function (a) { if (x === 'arstid') delete a.tema; else a.tema = x; }); }), bort);
    } else rad.append(valjare(p[0] === 'as' || p[0] === 'fs' ? 'Bild' : 'Bild i ' + Bujo.MAN[m.man - 1].toLowerCase(), [['', 'Samma som i resten av boken']].concat(teman().slice(1)), v.sidor[p[0] === 'as' || p[0] === 'fs' ? 'ta' : 't' + m.man] || '', function (x) { sattVal(function (q) { var k = p[0] === 'as' || p[0] === 'fs' ? 'ta' : 't' + m.man; if (x) q.sidor[k] = x; else delete q.sidor[k]; }); }));
    ut.push(rad);
    var bredvid = p[0] === 'ls' && Bujo.sort('vs', m.man, o).form === 'uppslag';
    if (bredvid) { ut.push(el('p', 'muted small', 'Veckan ligger över hela uppslaget. Välj ett annat upplägg för Veckan för att få tillbaka listan.')); return ut; }
    ut.push(galleri(grupperat(sorter), so, function (id) { return sidSvg(p, id); }, function (id) {
      if (hel) lada = '';   // annars täcker lådan bladet som byts
      bytBlad(nu[0], function () {
        if (p[0] === 'e') { andra(function (a) { a.sort = id; }); }
        else if (flera && delar.alla === false) satt('alltid', egenNyckel, id);
        else { if (p_('alltid')[egenNyckel]) satt('alltid', egenNyckel, null); sattVal(function (q) { delete q.sidor[pl + m.man]; q.sidor[pl] = id; }); }
        if (p[0] === 'as') { var var_ = sidor; nyaSidor(); if (var_.length !== sidor.length) i = matt.enkel ? hitta('as.' + ar + '.0') : hitta('as.' + ar + '.0'); }
        ritaLada();
      });
    }), el('p', 'muted small', 'Det du redan skrivit ligger kvar på den gamla sidan och kommer tillbaka om du byter till den igen. Det som står på en dag följer med överallt.'));
    return ut;
  }

  /* ---------- Boken på bordet ---------- */
  function flikar() {
    var F = [['År', hitta('fs.' + ar), '#b9a98f'], ['Egna', hitta('innehall.' + ar), '#9fb4a0'], ['Logg', hitta('logg.0'), '#a6a6b4']], v = val();
    Bujo.MAN.forEach(function (m, n) { var id = v.sidor['t' + (n + 1)] || v.tema, t = Bujo.temat(id === 'arstid' ? Bujo.ARSTID[n] : id); F.push([m.slice(0, 3), hitta('es.' + ar + '-' + tva(n + 1)), t.farg[0], m, t.text]); });
    return F.filter(function (f) { return f[1] >= 0; });
  }
  function ritaFlikar() {
    var F = flikar(), nu = 0; F.forEach(function (f, n) { if (f[1] - (matt.enkel ? 0 : f[1] % 2) <= i) nu = n; });
    delar.flikar.replaceChildren.apply(delar.flikar, F.map(function (f, n) {
      var vanster = !matt.enkel && n <= nu, b = knapp(f[0], 'bb-flik' + (vanster ? ' v' : '') + (n === nu ? ' nu' : ''), function () { ga(f[1]); });
      b.style.top = 2.5 + n * 95 / F.length + '%'; b.style.height = 95 / F.length - .6 + '%'; b.style.setProperty('--f', f[2]); if (f[4]) b.style.setProperty('--ft', f[4]); if (f[3]) b.setAttribute('aria-label', f[3]); if (n === nu) b.setAttribute('aria-current', 'page'); return b;
    }));
  }
  function visa() {
    if (drar) drar.om = true;
    if (!bok || bladdrar || oppnar) return;
    if (oppen) { var U = uppslag(i); delar.v.replaceChildren(U[0]); delar.h.replaceChildren(U[1]); } else { delar.v.replaceChildren(); delar.h.replaceChildren(tomt('h')); }
    var f = i / sidor.length; bok.style.setProperty('--tv', r1(1 + f * 6) + 'px'); bok.style.setProperty('--th', r1(1 + (1 - f) * 6) + 'px'); utseende();
    ritaFlikar(); ritaRad();
    if (lada === 'byt') ritaLada();
  }
  /** Efter en ändring: bara sidorna, så att fältet man skriver i ligger kvar. */
  function ritaOm() {
    if (drar) { drar.om = true; return; }
    if (!bok || bladdrar || oppnar || !oppen) { if (bok) utseende(); return; }
    ['v', 'h'].forEach(function (s) {
      var g = delar[s].firstChild; if (!g || !g.sid) return;
      var p = sidor[matt.enkel ? i : s === 'v' ? i : i + 1]; if (!p) return;
      var ny = sidEl(p), falt = g.querySelector('.bb-falt');
      if (falt) { g.replaceChild(ny.querySelector('svg'), g.querySelector('svg')); g.karta = ny.karta; g.sid = p; } else delar[s].replaceChild(ny, g);
    });
    utseende();
    if (delar.lapp && delar.lapp.rita) delar.lapp.rita();
    ritaFlikar(); ritaRad();
  }
  function sidnamn(p) {
    if (!p) return ''; var m = p[1];
    return p[0] === 'ls' || p[0] === 'vecka' ? 'Vecka ' + Bujo.vecka(p[1]) : p[0] === 'es' || p[0] === 'ms' ? Bujo.MAN[m[1] - 1] : p[0] === 'as' || p[0] === 'fs' || p[0] === 'insida' ? 'Årsöversikt' : p[0] === 'logg' ? 'Loggen' : p[0] === 'e' ? (egna().filter(function (e) { return e.id === m; })[0] || {}).titel || 'Egen sida' : 'Egna sidor';
  }
  function ritaRad() { pennval(); var p = sidor[matt.enkel ? i : i + 1]; if (delar.namn) delar.namn.textContent = sidnamn(p) + (p && /^(logg|e|innehall|ny)$/.test(p[0]) ? '' : ' ' + ar); if (delar.stang) { delar.stang.lastChild.textContent = oppen ? 'Stäng' : 'Öppna'; } ritaStatus(); }
  function ritaStatus() { var s = delar.status; if (!s) return; s.classList.toggle('fel', !!fel); s.textContent = fel ? fel + (ko.length ? '. Det du skrivit skickas igen av sig själv.' : '.') : ko.length ? 'Sparar …' : data.alltid ? 'Sparat' : 'Hämtar …'; }
  function mata() {
    if (!rot || !rot.clientWidth) return false;
    var W = hel ? innerWidth : rot.clientWidth, enkel = W < 720, w = enkel ? Math.min(W - 50, 560) : (W - 100) / 2;
    if (hel) w = Math.min(w, (innerHeight - 44) * B / H); else if (!enkel) w = Math.min(w, Math.max(400, (innerHeight - 290) * B / H));
    w = Math.floor(w); if (w === matt.w && enkel === matt.enkel) return false;
    if (bladdrar) bladdrar.slut(true); klarSkriven();
    if (enkel !== matt.enkel && !enkel) i -= i % 2; else if (enkel && !matt.enkel && sidor[i + 1] && matt.w) i++;
    matt = { w: w, h: Math.round(w * H / B), mm: w / B, enkel: enkel };
    rot.classList.toggle('enkel', enkel); rot.style.setProperty('--w', w + 'px'); rot.style.setProperty('--h', matt.h + 'px'); rot.style.setProperty('--mm', matt.mm + 'px');
    return true;
  }
  function nyStorlek() { if (!mata()) return; if (!oppen && !oppnar) bok.style.transform = matt.enkel ? '' : 'translateX(' + -matt.w / 2 + 'px)'; visa(); if (window.HubKort) HubKort.layout('bujobok'); }

  /* ---------- Helskärm (Niklas 2026-12-29): boken så stor det går i en popup, med menyn flytande ovanpå och flyttbar ---------- */
  function helskarm(pa) {
    if (pa === hel || !rot) return; stangLapp(); klarSkriven(); if (bladdrar) bladdrar.slut(true);
    hel = pa; var kort = rot.parentNode;
    if (pa) { kort.style.minHeight = kort.offsetHeight + 'px'; rot.classList.add('hel'); if (rot.showPopover) { rot.setAttribute('popover', 'manual'); rot.showPopover(); } addEventListener('hashchange', utUr); addEventListener('resize', helStorlek); addEventListener('keydown', helEsc); }
    else { if (rot.hasAttribute('popover')) { rot.hidePopover(); rot.removeAttribute('popover'); } rot.classList.remove('hel'); kort.style.minHeight = ''; removeEventListener('hashchange', utUr); removeEventListener('resize', helStorlek); removeEventListener('keydown', helEsc); }
    document.documentElement.classList.toggle('bb-las', pa); delar.stor.lastChild.textContent = pa ? 'Avsluta helskärm' : 'Helskärm'; delar.stor.setAttribute('aria-label', delar.stor.lastChild.textContent); delar.stor.title = delar.stor.lastChild.textContent;
    matt.w = 0; nyStorlek(); placeraMeny(); rot.focus({ preventScroll: true });
  }
  function helEsc(e) { if (e.key !== 'Escape' || e.defaultPrevented || skriver) return; e.preventDefault(); if (delar.lapp) stangLapp(); else if (mark) sattMark(null); else if (lada) { lada = ''; ritaLada(); } else helskarm(false); }
  function utUr() { helskarm(false); }
  function helStorlek() { nyStorlek(); placeraMeny(); }
  /** Menyns plats i helskärm som andel av skärmen, så att den följer med när fönstret ändras. Från början längst ner i mitten. */
  function placeraMeny(x, y) {
    var m = delar.meny; if (!hel) { m.style.left = m.style.top = ''; m.classList.remove('uppe'); return; }
    var s = [.5, 1], b = innerWidth - m.offsetWidth, h = innerHeight - delar.verktyg.offsetHeight - 12;
    if (x === undefined) { try { s = JSON.parse(localStorage.getItem('hub:bujobok:meny')) || s; } catch (e) { /* mitten */ } } else { s = [klam(x / Math.max(1, b), 0, 1), klam((y - 6) / Math.max(1, h), 0, 1)]; localStorage.setItem('hub:bujobok:meny', JSON.stringify(s)); }
    m.style.left = Math.round(b * s[0]) + 'px'; m.style.top = Math.round(6 + h * s[1]) + 'px';
    m.classList.toggle('uppe', s[1] < .5);   // lådan öppnas dit det finns plats
    delar.lada.style.setProperty('--plats', Math.round(Math.max(h * s[1], h * (1 - s[1])) - 12) + 'px');
  }
  function greppet() {
    var g = knapp('', 'bb-grepp', function () { }), d = null; g.setAttribute('aria-label', 'Flytta menyn. Dra eller använd pilarna'); g.title = 'Dra för att flytta menyn';
    g.innerHTML = '<svg viewBox="0 0 12 20" aria-hidden="true"><path d="M3 4h.01M9 4h.01M3 10h.01M9 10h.01M3 16h.01M9 16h.01"/></svg>';
    g.addEventListener('pointerdown', function (e) { var a = delar.meny.getBoundingClientRect(); d = [e.clientX - a.left, e.clientY - a.top]; g.setPointerCapture(e.pointerId); e.preventDefault(); });
    g.addEventListener('pointermove', function (e) { if (d) placeraMeny(e.clientX - d[0], e.clientY - d[1]); });
    ['pointerup', 'pointercancel'].forEach(function (t) { g.addEventListener(t, function () { d = null; }); });
    g.addEventListener('keydown', function (e) { var q = { ArrowLeft: [-30, 0], ArrowRight: [30, 0], ArrowUp: [0, -30], ArrowDown: [0, 30] }[e.key]; if (!q) return; e.preventDefault(); e.stopPropagation(); var a = delar.meny.getBoundingClientRect(); placeraMeny(a.left + q[0], a.top + q[1]); });
    return g;
  }
  function ringarna() {
    var h = el('div', 'bb-ringar');
    for (var n = 0; n < 6; n++) { var r = el('i', 'bb-ring n' + n); r.innerHTML = '<svg viewBox="0 0 26 12" aria-hidden="true"><g class="rv"><path class="r1" d="M3 9C3 1 9 0 13 0"/><path class="r2" d="M3.600 8C3.600 2.200 9 .9 13 .9"/></g><g class="rh"><path class="r1" d="M23 9C23 1 17 0 13 0"/><path class="r2" d="M22.400 8C22.400 2.200 17 .9 13 .9"/></g></svg>'; h.append(r); }
    return h;
  }
  function bygg(host) {
    if (hel) helskarm(false);
    rot = host; delar = { alla: true }; host.tabIndex = 0; host.setAttribute('aria-label', 'Bujo. Vänd blad med pilarna');
    var t = idag(), x = Bujo.del(Bujo.mandag(t) + 3 * DYGN); ar = x.ar; loggman = man(t); sidor = byggSidor(ar); matt.w = 0;
    var motiv = el('div', 'bb-motiv'); motiv.innerHTML = Bujo.motiv(); var bord = delar.bord = el('div', 'bb-bord'); bord.dataset.fast = ''; bok = el('div', 'bb-bok');
    bok.append(el('div', 'bb-parm v'), el('div', 'bb-parm h'), el('div', 'bb-rygg'), delar.flikar = el('div', 'bb-flikar'), el('div', 'bb-bunt v'), el('div', 'bb-bunt h'), delar.v = el('div', 'bb-plats v'), delar.h = el('div', 'bb-plats h'), delar.ringar = ringarna());
    var lock = delar.lock = knapp('', 'bb-lock', function () { parmen(true); }); lock.setAttribute('aria-label', 'Öppna bujon'); lock.append(el('span', 'bb-lfram'), el('span', 'bb-lbak'));
    lock.firstChild.append(el('b', null, 'Bujjo'), el('i', 'bb-spanne'));
    delar.penna = el('div', 'bb-penna lyft'); delar.penna.innerHTML = PENNA; var plus = ikonknapp('plus', 'Lägg till en händelse, födelsedag eller högtidsdag', function () { if (oppen && !bladdrar) nylapp(''); }); plus.classList.add('bb-plus'); bok.append(lock, delar.penna, plus); bord.append(bok); mark = null;
    // Verktygen
    var v = delar.verktyg = el('div', 'bb-verktyg'), mitt = el('div', 'bb-mitt'), hoger = el('div', 'bb-lrad');
    mitt.append(ikonknapp('bak', 'Förra uppslaget', function () { nasta(-1); }), delar.namn = el('span', 'bb-namn'), ikonknapp('fram', 'Nästa uppslag', function () { nasta(1); }), ikonknapp('idag', 'Slå upp i dag', function () { if (!oppen) parmen(true); else gaDag(Bujo.iso(idag())); }, 'I dag'), sokrutan());
    [['byt', 'sida', 'Byt sida'], ['ny', 'ny', 'Ny sida'], ['penna', 'penna', 'Penna'], ['klister', 'klister', 'Klistermärken'], ['parm', 'parm', 'Pärm']].forEach(function (q) { var b = ikonknapp(q[1], q[2], function () { oppnaLada(q[0]); }, q[2]); b.dataset.lada = q[0]; b.setAttribute('aria-expanded', 'false'); hoger.append(b); });
    var stor = delar.stor = ikonknapp('stor', 'Helskärm', function () { helskarm(!hel); }, 'Helskärm'); stor.classList.add('bb-storkn');
    delar.stang = ikonknapp('stang', 'Öppna eller stäng bujon', function () { parmen(!oppen); }, 'Stäng'); hoger.append(stor, delar.stang); delar.status = el('span', 'bb-status'); delar.status.setAttribute('role', 'status');
    v.append(greppet(), mitt, hoger, delar.status); delar.lada = el('div', 'bb-lada'); delar.lada.hidden = true;
    delar.meny = el('div', 'bb-meny'); delar.meny.append(v, delar.lada); host.replaceChildren(motiv, bord, delar.meny);
    i = Math.max(0, hitta('ls.' + Bujo.iso(Bujo.mandag(t)))); mata(); if (matt.enkel) i++; oppen = false; visa(); lock.hidden = false; bok.style.transform = matt.enkel ? '' : 'translateX(' + -matt.w / 2 + 'px)';
    lyssna(bord);
    host.addEventListener('keydown', function (e) { if (e.target.closest('input, select, .bb-lapp')) return; if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); nasta(1); } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); nasta(-1); } });
    new ResizeObserver(nyStorlek).observe(host);
    var ob = new IntersectionObserver(function (l) { if (l.some(function (x) { return x.isIntersecting; })) { ob.disconnect(); setTimeout(function () { parmen(true); }, 650); } }, { threshold: .3 }); ob.observe(bord);
    document.fonts.load('20px Caveat').then(function () { ritaOm(); }); document.fonts.load('20px Allison');
  }
  /** Klick, drag i hörnen och svep. */
  function lyssna(bord) {
    var ned = null, hall = 0;
    // Efter att man hållit kvar fingret på en rad ska sidan inte rulla
    bord.addEventListener('touchmove', function (ev) { if (drar && ev.cancelable) ev.preventDefault(); }, { passive: false }); bord.addEventListener('contextmenu', function (ev) { if (drar || hall && ned) ev.preventDefault(); });
    function sidan(ev) { var e = ev.target.closest && ev.target.closest('.bb-plats > .bb-sida'); return e && e.sid ? e : null; }
    bord.addEventListener('pointerdown', function (ev) {
      if (hel && lada === 'penna') { lada = ''; ritaLada(); }   // valet är gjort, nu ska boken synas
      if (!oppen || oppnar || bladdrar || ev.button || ev.target.closest('.bb-lapp, .bb-flik, .bb-falt')) return;
      var e = sidan(ev); if (!e) return; if (drar) return; var los = losVid(ev); if (los && (!mark || los.g.dataset.m && !los.nara)) { draLos(e, ev, los.g, los.nara); return; }
      var q = punkt(e, ev), yttre = matt.enkel ? q.x > 132 || q.x < 12 : sida(e.sid) === 'v' ? q.x < 6 : q.x > 142, horn = yttre || q.y > 196 && (sida(e.sid) === 'v' && !matt.enkel ? q.x < 14 : q.x > 134);
      var ra = !mark && !horn && lada !== 'byt' && radVid(e, q);
      if (ra && ev.pointerType === 'mouse') { ev.preventDefault(); draRad(e, ev, ra, true); return; }
      if (ra) hall = setTimeout(function () { if (!ned || ned.id !== ev.pointerId || ned.blad) return; ned = null; if (navigator.vibrate) navigator.vibrate(12); draRad(e, ev, ra); }, 380);
      ned = { e: e, x: ev.clientX, y: ev.clientY, id: ev.pointerId, horn: horn, fram: matt.enkel ? q.x > 60 : sida(e.sid) === 'h', touch: ev.pointerType !== 'mouse' };
    });
    bord.addEventListener('pointermove', function (ev) {
      if (!ned) { if (ev.pointerType === 'mouse') hovra(sidan(ev), ev); return; }
      if (ev.pointerId !== ned.id) return; if (hall && Math.hypot(ev.clientX - ned.x, ev.clientY - ned.y) > 9) { clearTimeout(hall); hall = 0; }
      var dx = ev.clientX - ned.x, dy = ev.clientY - ned.y;
      if (!ned.blad) {
        if (Math.abs(dx) < 9 || Math.abs(dy) > Math.abs(dx) || !(ned.horn || ned.touch) || skriver) return;
        ned.fram = dx < 0; var j = i + (ned.fram ? 1 : -1) * (matt.enkel ? 1 : 2); if (j < 0 || j >= sidor.length || lugn()) { ned = null; return; }
        ned.blad = borja(j, 1); bord.setPointerCapture(ev.pointerId); ned.last = ev.clientX; ned.fart = 0;
      }
      ned.fart = ned.fart * .6 + (ev.clientX - ned.last) * .4; ned.last = ev.clientX; ned.blad.dra(klam((ned.fram ? -dx : dx) / (matt.w * (matt.enkel ? 1 : 1.7)), 0, 1));
    });
    function upp(ev) {
      clearTimeout(hall); hall = 0;
      if (!ned || ev.pointerId !== ned.id) return; var n = ned; ned = null;
      if (n.blad) { var f = n.fram ? -n.fart : n.fart; n.blad.kor(ev.type !== 'pointercancel' && (n.blad.p > .4 || f > 4) && f > -4 ? 1 : 0); return; }
      if (ev.type === 'pointercancel' || Math.hypot(ev.clientX - n.x, ev.clientY - n.y) > 9) return;
      if (n.horn) { klarSkriven(); nasta(n.fram ? 1 : -1); return; }
      n.klicka = true; elev = n;
    }
    bord.addEventListener('pointerup', upp); bord.addEventListener('pointercancel', upp);
    // Skrivfältet öppnas i click, annars visar telefonen inget tangentbord
    bord.addEventListener('click', function (ev) {
      var a = lada === 'byt' && rot.dataset.byt && ev.target.closest('.bb-plats'), sida = a && (a.classList.contains('v') ? 'v' : 'h');
      if (sida && sida !== rot.dataset.byt && elev.klicka && bytbar(sidor[sida === 'v' ? i : i + 1])) { elev = {}; bytSida = sida; ritaLada(); return; }
      if (!elev.klicka) return; elev = {}; var e = sidan(ev); if (e && !bladdrar && !ev.target.closest('.bb-falt')) { klarSkriven(); klick(uppe(sid(e.sid)) || e, ev); } });
    bord.addEventListener('pointerleave', function () { hovra(null); });
  }
  function hovra(e, ev) {
    var m = delar.hov; if (m) { m.remove(); delar.hov = null; }
    ['v', 'h'].forEach(function (s) { delar[s].classList.remove('horn'); }); if (!e || !oppen || bladdrar || skriver) return;
    var q = punkt(e, ev), v = vad(e, q), s = sida(e.sid), horn = s === 'v' && !matt.enkel ? q.x < 6 || q.y > 196 && q.x < 14 : q.x > 142 || q.y > 196 && q.x > 134;
    if (horn && !drar) { delar[s === 'v' && !matt.enkel ? 'v' : 'h'].classList.add('horn'); e.style.cursor = 'grab'; return; }
    if (mark) { e.style.cursor = malet(e, ev, q) ? 'pointer' : 'crosshair'; return; }
    e.style.cursor = ev.target.closest('.bb-los') ? 'move' : ev.target.closest('[data-ga]') || v && (v.lada || v.post || v.bockpost || v.dagen) ? 'pointer' : v ? 'text' : '';
    if (v && v.linje) { var l = v.linje; delar.hov = sv('rect', { 'class': 'bb-hov', x: l.x, y: l.y - Math.min(l.hog || 5, 5.2), width: l.w, height: Math.min(l.hog || 5, 5.2), rx: .6 }); e.querySelector('svg').append(delar.hov); }
  }

  function taDagar(d) { kanDagar = !!(d.hogtid && d.dela); fest = (d.dagar || []).map(function (f) { return { man: f.man, d: f.d, ar: f.ar || null, namn: f.namn, m: f.motiv || 'fest' }; }); ritaOm(); }
  function hamtaDagar(klar) { var mitt = varv; C.api('hubbDagar', { gor: 'las' }).then(function (d) { if (mitt !== varv) return; taDagar(d); if (klar && kanDagar) klar(); }, function () { /* boken fungerar utan */ }); }
  // Escape lägger ifrån sig markeringspennan, var man än klickade sist. I helskärm sköter helEsc det
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && mark && !hel && !e.defaultPrevented && rot && rot.offsetParent) sattMark(null); });
  addEventListener('beforeunload', function (e) { if (ko.length) { skicka(); e.preventDefault(); } });
  document.addEventListener('visibilitychange', function () { if (document.hidden) { if (ko.length) { clearTimeout(sparTimer); skicka(); } } else if (C && rot && kortet()) hamta(null, true); });

  window.HubBujobok = {
    /** Födelsedagarna eller högtidsdagarna har ändrats i Bujjo utskrifter. */
    nyaDagar: function () { if (C && rot) hamtaDagar(); },
    /** Dagens poster till kortet Dagen (dagen.js): [text], bara det som inte är klart. */
    dagen: function (d) { return dagensPoster(d).concat(delade.filter(function (h) { return h.d === d; })).filter(function (p) { return !p.k; }).map(postText); },
    /** De egna och det den andra delat, med klockslagen: [{ t, kl, sl, vem }], till Din dag (dindag.js). vem är null på de egna. Bara det som inte är klart. */
    poster: function (d) { return dagensPoster(d).concat(delade.filter(function (h) { return h.d === d; })).filter(function (p) { return !p.k && p.t; }).map(function (p) { return { t: p.t, kl: p.kl, sl: p.sl, vem: p.av ? p.av.charAt(0).toUpperCase() + p.av.slice(1) : null }; }); },
    /** Dagens månad till korten på Översikt, som inte öppnar boken. Hämtas om var tionde minut: det kan vara skrivet på en annan enhet. Hubben skickar bara det som ändrats. */
    hamtaDag: function (core, d) {
      C = core; var f = d.slice(0, 7), har = data[f], mitt = varv, q = {};
      if (hamtas[f] || har && (pagar || ko.length || Date.now() - (dagTid[f] || 0) < 600000)) return;
      hamtas[f] = 1; dagTid[f] = Date.now(); q[f] = har ? har.v : -1;
      C.api('hubbBujo', { filer: q }).then(function (r) {
        if (mitt !== varv) return;
        delete hamtas[f]; var ny = (r.filer || {})[f];
        // Har man hunnit skriva något själv under tiden gäller det som står här, och nästa hämtning får resten
        if (!data[f] || ny && !ko.length && !pagar) { data[f] = ny ? { v: ny.v, p: ny.p || {} } : { v: 0, p: {} }; if (har && rot) ritaOm(); }
        if (r.delade) { delade = r.delade; delaMed = r.jag === 'jessi' ? 'Niklas' : 'Jessi'; }
        sag();
      }, function () { if (mitt === varv) setTimeout(function () { delete hamtas[f]; }, 300000); });
    },
    andrad: function (fn) { lyssnare.push(fn); },
    render: function (core) {
      C = core; var h = kortet(); if (!h) return;
      if (rot !== h || !h.firstChild) { bygg(h); hamtaDagar(); } else if (mata()) visa();
      hamta();
      if (!timer) timer = setInterval(function () { if (!kortet()) { clearInterval(timer); timer = null; } else if (!document.hidden && !skriver && !bladdrar) hamta(null, true); }, 60000);
    },
    /** Utloggad: nästa som loggar in får inte se något av det som stod här. */
    glom: function () { helskarm(false); varv++; if (bladdrar) bladdrar.slut(false); skriver = null; stangLapp(); data = {}; ko = []; pagar = false; hamtas = {}; fel = ''; kal = null; delaMed = ''; delade = []; kalTid = 0; dagTid = {}; fest = []; kanDagar = false; mark = null; oppen = oppnar = false; lada = ''; clearTimeout(sparTimer); if (rot) rot.replaceChildren(); rot = bok = null; delar = {}; }
  };
})();
