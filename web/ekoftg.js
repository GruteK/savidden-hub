/* Savidden Hub – Företaget i avdelningen Ekonomi (från gamla ekonomisidan, Niklas 2026-12-29: "Allt som saknas"):
 * snabb försäljning, produktion och lager, kostnader, produkter med bild, fakturor, moms och deklarationsunderlag.
 * rakna() är bara räkning och går att prova i node. Allt sparas av backend/EkoMer.js, som svarar med hela företaget. */
(function (rot) {
  'use strict';
  var MOMSFRI = 120000;   // omsättning per år utan moms som gäller sedan 2025
  var MAN = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  function r2(n) { return Math.round(n * 100) / 100; }
  function p2(n) { return ('0' + n).slice(-2); }

  function rakna(f, tax) {
    var T = tax || {}; T = { reg: !!T.reg, incl: T.incl !== false, rate: T.rate || 25, cr: T.cr === undefined ? 25 : T.cr, per: T.per || 'year', nov: T.nov || '', ea: T.ea === undefined ? 28.97 : T.ea, kom: T.kom === undefined ? 32 : T.kom };
    var S = f.sales || [], C = f.costs || [];
    function oms(s) { return s.q * s.pr; }
    function vk(s) { return s.q * s.c + s.f + s.fee; }
    function i(y) { return function (r) { return !y || String(r.d).slice(0, 4) === y; }; }
    function sum(l, g) { return l.reduce(function (a, x) { return a + g(x); }, 0); }
    /** Resultat för ett år, eller alla år när y är tomt. */
    function ar(y) {
      var s = S.filter(i(y)), c = C.filter(i(y)), o = { S: s, C: c, oms: sum(s, oms), vk: sum(s, vk), antal: sum(s, function (x) { return x.q; }), ovr: sum(c, function (x) { return x.a; }) }, M = {};
      o.res = o.oms - o.vk - o.ovr;
      function m(k) { return M[k] || (M[k] = { m: k, q: 0, oms: 0, vk: 0, ovr: 0 }); }
      s.forEach(function (x) { var a = m(x.d.slice(0, 7)); a.q += x.q; a.oms += oms(x); a.vk += vk(x); }); c.forEach(function (x) { m(x.d.slice(0, 7)).ovr += x.a; });
      o.man = Object.keys(M).sort().map(function (k) { return M[k]; });
      return o;
    }
    function grupp(s, namn) {
      var g = {}; s.forEach(function (x) { var k = namn(x) || '(ingen)', o = g[k] || (g[k] = { n: k, q: 0, oms: 0, vk: 0 }); o.q += x.q; o.oms += oms(x); o.vk += vk(x); });
      return Object.keys(g).map(function (k) { return g[k]; }).sort(function (a, b) { return b.oms - a.oms; });
    }
    /** Producerat minus sålt. null när inget producerat är inlagt för produkten. */
    function lager(namn) {
      var k = String(namn).toLowerCase(), m = (f.made || []).filter(function (x) { return x.p.toLowerCase() === k; });
      return m.length ? r2(sum(m, function (x) { return x.q; }) - sum(S.filter(function (x) { return x.p.toLowerCase() === k; }), function (x) { return x.q; })) : null;
    }
    function faktura(rader, vr, incl) {
      var s = r2(sum(rader, function (l) { return (+l.q || 0) * (+l.pr || 0); }));
      if (!(vr > 0)) return { netto: s, moms: 0, summa: s };
      if (incl) { var n = r2(s / (1 + vr / 100)); return { netto: n, moms: r2(s - n), summa: s }; }
      var v = r2(s * vr / 100); return { netto: s, moms: v, summa: r2(s + v) };
    }
    /** Underlag för moms och deklaration: varje rad uppdelad i belopp utan moms och moms. */
    function skatt(y) {
      var nov = T.nov.toLowerCase().split(',').map(function (x) { return x.trim(); }).filter(Boolean), rader = [], t = { sNet: 0, sMoms: 0, varor: 0, frakt: 0, avg: 0, ovr: 0, inMoms: 0 }, kat = {};
      function ut(g) { if (!T.reg) return [g, 0]; var n = T.incl ? g / (1 + T.rate / 100) : g; return [n, n * T.rate / 100]; }
      function inn(g, ok) { if (!T.reg || !ok || !T.cr) return [g, 0]; var n = g / (1 + T.cr / 100); return [n, g - n]; }
      S.filter(i(y)).forEach(function (s) { var a = ut(oms(s)), g = inn(s.q * s.c, true), fr = inn(s.f, true); rader.push({ d: s.d, salj: true, kat: '', sNet: a[0], sMoms: a[1], varor: g[0], frakt: fr[0], avg: s.fee, ovr: 0, inMoms: g[1] + fr[1] }); });
      C.filter(i(y)).forEach(function (c) { var o = inn(c.a, nov.indexOf((c.k || '').toLowerCase()) < 0); rader.push({ d: c.d, salj: false, kat: c.k || 'Övrigt', sNet: 0, sMoms: 0, varor: 0, frakt: 0, avg: 0, ovr: o[0], inMoms: o[1] }); });
      rader.forEach(function (r) { Object.keys(t).forEach(function (k) { t[k] += r[k]; }); if (r.ovr) kat[r.kat] = (kat[r.kat] || 0) + r.ovr; });
      t.kost = t.varor + t.frakt + t.avg + t.ovr; t.res = t.sNet - t.kost;
      return { y: y, T: T, rader: rader.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; }), t: t, kat: kat };
    }
    function perioder(y) {
      var n = T.per === 'month' ? 12 : T.per === 'quarter' ? 4 : 1, len = 12 / n, ut = [];
      for (var q = 0; q < n; q++) {
        var a = q * len + 1, b = a + len - 1, sista = (+y + 1) + '-05-12', namn = 'Hela ' + y;
        if (n > 1) { var tm = b + 2, ty = +y; if (tm > 12) { tm -= 12; ty++; } sista = ty + '-' + p2(tm) + '-' + (tm === 1 || tm === 8 ? '17' : '12'); namn = n === 4 ? 'Kvartal ' + (q + 1) + ' (' + MAN[a - 1] + '–' + MAN[b - 1] + ')' : MAN[a - 1] + ' ' + y; }
        ut.push({ a: a, b: b, namn: namn, sista: sista });
      }
      return ut;
    }
    function moms(D) {
      return perioder(D.y).map(function (p) {
        var o = { p: p, s: 0, ut: 0, inn: 0 };
        D.rader.forEach(function (r) { var m = +r.d.slice(5, 7); if (m >= p.a && m <= p.b) { o.s += r.sNet; o.ut += r.sMoms; o.inn += r.inMoms; } });
        o.netto = o.ut - o.inn; return o;
      });
    }
    /** Egenavgifter med 25 % schablonavdrag och en grov skatt. */
    function egen(res) {
      if (!(res > 0)) return { avg: 0, avdrag: 0, ink: Math.max(res, 0), skatt: 0, tot: 0 };
      var r = T.ea / 100, a = r * res / (1 + 0.25 * r), avd = 0.25 * a, ik = res - avd, sk = ik * T.kom / 100;
      return { avg: a, avdrag: avd, ink: ik, skatt: sk, tot: a + sk };
    }
    function momsfri(y) { function v(n) { return sum(S.filter(i(String(+y - n))), oms); } var o = { nu: v(0), f1: v(1), f2: v(2) }; o.over = o.nu > MOMSFRI || o.f1 > MOMSFRI || o.f2 > MOMSFRI; o.del = o.nu / MOMSFRI; return o; }
    return { T: T, oms: oms, vk: vk, ar: ar, grupp: grupp, lager: lager, faktura: faktura, skatt: skatt, perioder: perioder, moms: moms, egen: egen, momsfri: momsfri };
  }
  if (typeof window === 'undefined') { module.exports = rakna; return; }

  /* ================= Vyerna ================= */
  var K = window.HubEkoRakna, el = window.HubEkoKort.el, V = window.HubEkoVyer, D = V.del, P = window.HubEkoSkriv, kr = K.kr, C, state;
  var $ = function (id) { return document.getElementById(id); };
  var lagg = D.lagg, knapp = D.knapp, not = D.not, tal = D.tal, tabell = D.tabell, falt = D.falt, inmat = D.inmat;
  var KORG = {}, SALJ = { d: '', ch: '' }, GJORT = {}, FAKT = null, FH = { st: '', sok: '' }, visat = {};
  function F() { return state.d.foretag; }
  function ext() { return (state.d.inst && state.d.inst.ext) || {}; }
  function R() { return rakna(F(), ext().tax); }
  function idag() { return new Date().toLocaleDateString('sv-SE'); }
  function antal(n) { return String(r2(n)).replace('.', ',').replace('-', '−'); }
  function ore(v) { return kr(v, Math.abs(v - Math.round(v)) > 0.004 ? 2 : 0); }
  function talet(v) { return v ? String(v).replace('.', ',') : ''; }
  function dagText(d) { return +d.slice(8) + ' ' + MAN[+d.slice(5, 7) - 1] + ' ' + d.slice(0, 4); }
  function valtAr() { return state.arAlla ? '' : state.ar; }
  function stor(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  function fakturaLage(x) { return x.st === 'skickad' && x.due && x.due < idag() ? 'förfallen' : x.st; }
  function gor(atgard, params) { return C.api(atgard, params).then(function (d) { state.d.foretag = d; visat = {}; return d; }); }
  function rita() { C.renderAll(); }
  /** Las fältet som tal. Tomt = 0. */
  function lasTal(inp, namn) { var v = inp.value.trim() ? C.parseKr(inp.value) : 0; if (v === null || isNaN(v) || v < 0) throw new Error('Ogiltigt värde för ' + namn + '.'); return v; }
  function produkt(namn) { var k = String(namn).trim().toLowerCase(); return (F().prods || []).filter(function (p) { return p.p.toLowerCase() === k; })[0]; }
  function lista(id, namn) { var d = el('datalist'); d.id = id; namn.forEach(function (n) { var o = el('option'); o.value = n; d.appendChild(o); }); return d; }
  function unika(l, f) { var o = {}; l.forEach(function (x) { var k = f(x); if (k) o[k] = (o[k] || 0) + 1; }); return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }); }
  function rad(nodes, cls) { var h = el('div', cls || 'calc'); h.append.apply(h, nodes.filter(Boolean)); return h; }

  /* ---------- ändra och lägga till rader ---------- */
  var FALT = {
    sales: [['d', 'Datum', 'dag'], ['p', 'Produkt', 'prod'], ['q', 'Antal', 'tal'], ['pr', 'Styckpris (kr)', 'tal'], ['c', 'Styckkostnad (kr)', 'tal'], ['f', 'Frakt ni betalat (kr)', 'tal'], ['fee', 'Avgifter (kr)', 'tal'], ['ch', 'Kanal eller kund', 'text'], ['n', 'Anteckning', 'text']],
    costs: [['d', 'Datum', 'dag'], ['t', 'Beskrivning', 'text'], ['k', 'Kategori', 'kat'], ['a', 'Belopp (kr)', 'tal'], ['n', 'Anteckning', 'text']],
    prods: [['p', 'Produktnamn', 'text'], ['pr', 'Pris (kr)', 'tal'], ['c', 'Kostnad per styck (kr)', 'tal'], ['act', 'Säljs nu', 'ja'], ['n', 'Anteckning', 'text']],
    made: [['d', 'Datum', 'dag'], ['p', 'Produkt', 'prod'], ['q', 'Antal', 'tal'], ['n', 'Anteckning', 'text']]
  };
  var NAMN = { sales: 'försäljning', costs: 'kostnad', prods: 'produkt', made: 'produktion' };
  function redigera(slag, r) {
    var ny = !r, inp = {}, status = el('p', 'small'), privat = r && r.src && !/^faktura:/.test(r.src); r = r || {};
    var nodes = FALT[slag].map(function (f) {
      var k = f[0], i, v = r[k];
      if (f[2] === 'dag') i = inmat(v || idag(), { type: 'date' });
      else if (f[2] === 'ja') i = D.valj([['1', 'Ja'], ['0', 'Nej']], v === false ? '0' : '1');
      else if (f[2] === 'tal') { i = inmat(ny && k === 'q' ? '1' : talet(v), { placeholder: '0' }); i.inputMode = 'decimal'; }
      else { i = inmat(v || '', { maxLength: 120 }); if (f[2] === 'prod') i.setAttribute('list', 'ftg-prod'); if (f[2] === 'kat') { i.setAttribute('list', 'ftg-kat'); i.placeholder = 'till exempel Material'; } }
      inp[k] = i; return falt(f[1], i);
    });
    if (slag === 'sales') inp.p.addEventListener('change', function () { var p = produkt(inp.p.value); if (p) { if (!inp.pr.value.trim()) inp.pr.value = talet(p.pr); if (!inp.c.value.trim()) inp.c.value = talet(p.c); } });
    var spara = D.sparKnapp('Spara', status, function () {
      var o = { id: r.id || '' }; FALT[slag].forEach(function (f) { var k = f[0]; o[k] = f[2] === 'tal' ? lasTal(inp[k], f[1]) : f[2] === 'ja' ? inp[k].value === '1' : inp[k].value.trim(); });
      return gor('ekoForetagSpara', { slag: slag, rad: o });
    }, function () { D.stang(); rita(); });
    var bort = ny ? null : D.sparKnapp(privat ? 'Flytta tillbaka till privat' : 'Ta bort', status, function () {
      if (!privat && bort.dataset.s !== '1') { bort.dataset.s = '1'; bort.textContent = 'Tryck igen för att ta bort'; return null; }
      return gor('ekoForetagTaBort', { slag: slag, id: r.id });
    }, function () { D.stang(); if (privat) C.laddaAllt(true); else rita(); }, 'fara');
    D.ruta((ny ? 'Ny ' : 'Ändra ') + NAMN[slag], [privat ? not('Raden kommer från en privat transaktion. Flyttas den tillbaka räknas den som vanligt bland era privata inkomster och utgifter igen.') : null].concat(nodes,
      [lista('ftg-prod', (F().prods || []).map(function (p) { return p.p; })), lista('ftg-kat', unika(F().costs || [], function (c) { return c.k; })), status]), [spara, bort]);
  }

  /* ---------- flytt från privat ---------- */
  function monster() {
    return String(ext().biz || '').split(/\n+/).map(function (l) {
      var a = l.split('|').map(function (x) { return x.trim(); }), o = { t: (a[0] || '').toLowerCase(), d: '', m: 0 };
      a.slice(1).forEach(function (x) { if (/^\d{4}-\d{2}-\d{2}$/.test(x)) o.d = x; else { var n = C.parseKr(x); if (n > 0) o.m = n; } }); return o;
    }).filter(function (o) { return o.t.length >= 3; });
  }
  /** Privata rader i företagets kategori ("… ark" i gamla arken) eller som liknar det som står i inställningarna. */
  function kandidater() {
    if (!state.d.trans) return []; var mon = monster(), ut = [];
    state.d.trans.personer.forEach(function (p) {
      p.rader.forEach(function (r) {
        if (r[10] || (r[4] !== 'Utgift' && r[4] !== 'Inkomst')) return;
        var t = (r[1] + ' ' + r[2]).toLowerCase();
        if (/^(företaget|\S+s ark)$/i.test(r[3]) || mon.some(function (o) { return t.indexOf(o.t) >= 0 && (!o.d || o.d === r[0]) && (!o.m || Math.abs(Math.abs(r[5]) - o.m) < 0.5); })) ut.push({ pid: p.id, vem: p.namn, r: r });
      });
    });
    return ut.sort(function (a, b) { return a.r[0] < b.r[0] ? 1 : -1; });
  }
  function txUt(x, spec) { var r = x.r; return { pid: x.pid, datum: r[0], beskrivning: r[1], belopp: r[5], typ: r[4], foretag: r[2] === 'Övriga inköp' ? '' : r[2], spec: spec || {} }; }
  function flyttaRuta(l) {
    var kryss = l.map(function () { var c = el('input'); c.type = 'checkbox'; c.checked = true; c.setAttribute('aria-label', 'Flytta raden'); return c; }), status = el('p', 'small');
    var spara = D.sparKnapp('Flytta valda', status, function () { var v = l.filter(function (x, i) { return kryss[i].checked; }); if (!v.length) throw new Error('Välj minst en rad.'); return gor('ekoForetagFlytta', { tx: v.map(function (x) { return txUt(x); }) }); }, function () { D.stang(); C.laddaAllt(true); });
    D.ruta('Flytta till företaget', [not('Utgifter blir kostnader och inkomster blir försäljning. Ta bort krysset för det som inte hör hit. En rad går alltid att flytta tillbaka.'),
      tabell(['', 'Datum', 'Vem', 'Typ', 'Beskrivning', 'Belopp'], l.map(function (x, i) { return [kryss[i], x.r[0], x.vem, x.r[4], { t: x.r[7] || x.r[1], cls: 'ev-bryt' }, kr(x.r[5], 2)]; }), [5]), status], [spara], true);
  }
  /** Knappen i transaktionsrutan. */
  function flyttaEn(x) {
    var ink = x.r[4] === 'Inkomst', status = el('p', 'small'), kort = x.r[2] && x.r[2] !== 'Övriga inköp' ? x.r[2] : x.r[1];
    var a = inmat(ink ? '' : kort, { maxLength: 100 }), b = inmat(ink ? '1' : ''), c = inmat(ink ? kort : '', { maxLength: 80 });
    if (ink) { a.setAttribute('list', 'ftg-prod'); a.placeholder = 'Övrig försäljning'; b.inputMode = 'decimal'; } else b.setAttribute('list', 'ftg-kat');
    D.ruta('Flytta till företaget', [not(x.r[0] + ', ' + kr(x.r[5], 2) + '. Raden räknas då inte längre som privat, men går att flytta tillbaka.'),
      falt(ink ? 'Produkt' : 'Beskrivning', a), falt(ink ? 'Antal' : 'Kategori', b), ink ? falt('Kanal eller kund', c) : null, lista('ftg-prod', (F().prods || []).map(function (p) { return p.p; })), lista('ftg-kat', unika(F().costs || [], function (k) { return k.k; })), status],
      [D.sparKnapp('Flytta', status, function () { return gor('ekoForetagFlytta', { tx: [txUt(x, ink ? { p: a.value.trim(), q: lasTal(b, 'Antal') || 1, ch: c.value.trim() } : { t: a.value.trim(), k: b.value.trim() })] }); }, function () { D.stang(); C.laddaAllt(true); })]);
  }
  /** Raden i företaget som kommer från en privat transaktion, eller null. */
  function flyttad(x) {
    var f = F(); if (!f) return null; var start = x.pid + ':' + x.r[0] + '|' + String(x.r[1]).trim() + '|', ut = null;
    ['sales', 'costs'].forEach(function (s) { (f[s] || []).forEach(function (r) { if (r.src && r.src.indexOf(start) === 0 && Math.abs(+r.src.slice(start.length) - x.r[5]) < 0.005) ut = { slag: s, rad: r }; }); });
    return ut;
  }

  /* ---------- Sålt nu ---------- */
  function stegare(v, min, fn) {
    var i = inmat(antal(v)); i.inputMode = 'decimal'; i.setAttribute('aria-label', 'Antal');
    function satt(d) { var n = C.parseKr(i.value || '0') || 0; i.value = antal(Math.max(min, n + d)); fn(C.parseKr(i.value) || 0); }
    i.addEventListener('input', function () { fn(Math.max(0, C.parseKr(i.value || '0') || 0)); });
    var a = knapp('−', function () { satt(-1); }), b = knapp('+', function () { satt(1); }); a.setAttribute('aria-label', 'Minska'); b.setAttribute('aria-label', 'Öka');
    return rad([a, i, b], 'ftg-steg');
  }
  function ritaSalt(tvinga) {
    if (visat.salt && !tvinga) return; visat.salt = 1;
    var f = F(), r = R(), salt = {}, status = el('p', 'small'); if (!SALJ.d) SALJ.d = idag();
    f.sales.forEach(function (s) { var k = s.p.toLowerCase(); salt[k] = (salt[k] || 0) + s.q; });
    var ps = f.prods.filter(function (p) { return p.act; }).sort(function (a, b) { return (salt[b.p.toLowerCase()] || 0) - (salt[a.p.toLowerCase()] || 0) || a.p.localeCompare(b.p, 'sv'); });
    var ruta = el('div', 'ftg-rutor');
    ps.forEach(function (p) {
      var l = r.lager(p.p), b = el('button', 'ftg-ruta' + (KORG[p.p] ? ' vald' : '')), bild = el('div', 'ftg-bild'); b.type = 'button';
      if (p.img) { var im = el('img'); im.src = p.img; im.alt = ''; bild.appendChild(im); } else bild.appendChild(el('span', null, p.p.slice(0, 1).toUpperCase()));
      b.append(bild, el('b', null, p.p), el('span', null, kr(p.pr))); if (l !== null) b.appendChild(el('span', l <= 0 ? 'bad' : 'dov', 'Lager ' + antal(l)));
      if (KORG[p.p]) b.appendChild(el('i', null, antal(KORG[p.p].q)));
      b.addEventListener('click', function () { var k = KORG[p.p] || (KORG[p.p] = { q: 0, pr: p.pr, c: p.c }); k.q += 1; ritaSalt(true); C.relayout(); }); ruta.appendChild(b);
    });
    var egen = inmat('', { placeholder: 'Annan produkt', maxLength: 80 }), pris = inmat('', { placeholder: 'Pris' }); pris.inputMode = 'decimal';
    var egenRad = rad([egen, pris, knapp('Lägg i korgen', function () { var n = egen.value.trim(), v = C.parseKr(pris.value || '0'); if (!n || v === null || v < 0) return; var k = KORG[n] || (KORG[n] = { q: 0, pr: v, c: 0 }); k.q += 1; k.pr = v; ritaSalt(true); C.relayout(); })], 'ftg-egen');
    var namn = Object.keys(KORG), summa = el('b'), korg = el('div', 'ftg-korg');
    var spara = D.sparKnapp('', status, function () {
      var l = namn.map(function (n) { var k = KORG[n]; return { d: SALJ.d || idag(), p: n, q: k.q, pr: k.pr, c: k.c, f: 0, fee: 0, ch: SALJ.ch.trim(), n: '' }; }).filter(function (x) { return x.q > 0; });
      return l.length ? gor('ekoForetagSpara', { slag: 'sales', rader: l }) : null;
    }, function () { KORG = {}; rita(); C.meddela('Försäljningen är sparad.'); });
    function upp() { var n = 0, s = 0; namn.forEach(function (k) { n += KORG[k].q; s += KORG[k].q * KORG[k].pr; }); summa.textContent = ore(s); spara.textContent = n ? 'Spara försäljning, ' + antal(n) + ' st' : 'Välj något att sälja'; spara.disabled = !n; }
    namn.forEach(function (n) {
      var k = KORG[n], pr = inmat(talet(k.pr) || '0'), radsumma = el('span', null, ore(k.q * k.pr)); pr.inputMode = 'decimal'; pr.setAttribute('aria-label', 'Pris');
      pr.addEventListener('input', function () { k.pr = Math.max(0, C.parseKr(pr.value || '0') || 0); radsumma.textContent = ore(k.q * k.pr); upp(); });
      var x = knapp('Ta bort', function () { delete KORG[n]; ritaSalt(true); C.relayout(); });
      korg.appendChild(rad([el('b', null, n), stegare(k.q, 0, function (v) { k.q = v; radsumma.textContent = ore(k.q * k.pr); upp(); }), rad([document.createTextNode('à '), pr, document.createTextNode(' kr')], 'ftg-pris'), radsumma, x], 'ftg-korgrad'));
    });
    var dag = inmat(SALJ.d, { type: 'date' }), kanal = inmat(SALJ.ch, { placeholder: 'Valfritt', maxLength: 80 }); dag.addEventListener('input', function () { SALJ.d = dag.value; }); kanal.addEventListener('input', function () { SALJ.ch = kanal.value; });
    kanal.setAttribute('list', 'ftg-kanal'); upp();
    lagg('ef-salt', [ps.length ? ruta : not('Inga produkter än. Lägg till dem under Produkter och lager, eller skriv en egen rad här.'), egenRad, namn.length ? korg : null,
      rad([falt('Datum', dag), falt('Kanal eller kund', kanal)], 'ftg-tva'), lista('ftg-kanal', unika(f.sales, function (s) { return /^Faktura /.test(s.ch) ? '' : s.ch; }).slice(0, 20)), rad([document.createTextNode('Summa '), summa, spara]), status]);
  }
  function ritaSenast() {
    var l = F().sales.map(function (s, i) { return { s: s, i: i }; }).sort(function (a, b) { return a.s.d < b.s.d ? 1 : a.s.d > b.s.d ? -1 : b.i - a.i; }).slice(0, 6);
    lagg('ef-senast', !l.length ? [not('Ingen försäljning än.')] : [tabell(['Datum', 'Produkt', 'Antal', 'Summa'], l.map(function (x) { return [x.s.d, x.s.p, antal(x.s.q), ore(x.s.q * x.s.pr)]; }), [2, 3], function (i) { return function () { redigera('sales', l[i].s); }; }, 'Ändra eller ta bort')]);
  }

  /* ---------- Översikt ---------- */
  function vyOversikt() {
    var y = valtAr(), r = R(), X = r.ar(y), k = kandidater();
    $('ef-info').textContent = y || 'alla år';
    lagg('ef-kand', !k.length ? [] : [D.tipsLista([{ k: 'warn', titel: k.length + (k.length === 1 ? ' privat transaktion' : ' privata transaktioner') + ' verkar höra till företaget', text: 'Välj vilka som ska flyttas. De räknas då inte längre som privata.' }]), knapp('Visa och flytta', function () { flyttaRuta(k); })]);
    lagg('ef-cards', [tal('Omsättning', kr(X.oms), X.antal ? antal(X.antal) + ' sålda' : 'inget sålt'), tal('Kostnader', kr(X.vk + X.ovr), 'varor, frakt, avgifter och övrigt'), tal('Resultat', kr(X.res), X.oms > 0 ? andel(X.res, X.oms) + ' av omsättningen' : '', X.res < 0 ? 'bad' : 'good'),
      tal('Snitt per sålt', X.antal ? kr(X.oms / X.antal) : '–', X.antal ? 'vinst ' + kr(X.res / X.antal) + ' per styck' : ''), tal('Obetalda fakturor', String(F().inv.filter(function (x) { return x.st === 'skickad'; }).length))]);
    lagg('ef-knappar', [rad([knapp('Ny försäljning', function () { redigera('sales'); }), knapp('Ny kostnad', function () { redigera('costs'); }), knapp('Skriv ut resultat', function () { P.visa(skrivResultat(X, y || 'Alla år')); })])]);
    ritaSalt(); ritaSenast();
    lagg('ef-man', [tabell(['Månad', 'Sålda', 'Omsättning', 'Kostnader', 'Resultat'], X.man.slice().reverse().map(function (m) { var v = m.oms - m.vk - m.ovr; return [K.lang(m.m), antal(m.q), kr(m.oms), kr(m.vk + m.ovr), { t: kr(v), cls: v < 0 ? 'bad' : 'good' }]; }), [1, 2, 3, 4])]);
    lagg('ef-prod', [tabell(['Produkt', 'Antal', 'Omsättning', 'Vinst', 'Marginal'], r.grupp(X.S, function (s) { return s.p; }).map(function (g) { var v = g.oms - g.vk; return [g.n, antal(g.q), kr(g.oms), { t: kr(v), cls: v < 0 ? 'bad' : 'good' }, g.oms > 0 ? Math.round(v / g.oms * 100) + ' %' : '–']; }), [1, 2, 3, 4]), not('Vinst före övriga kostnader.')]);
    lagg('ef-kanal', [tabell(['Kanal eller kund', 'Antal', 'Omsättning'], r.grupp(X.S, function (s) { return s.ch; }).map(function (g) { return [g.n, antal(g.q), kr(g.oms)]; }), [1, 2])]);
    function nyast(a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; }
    var S = X.S.slice().sort(nyast), Ko = X.C.slice().sort(nyast);
    $('ef-salj-info').textContent = S.length + ' st'; $('ef-kost-info').textContent = Ko.length + ' st, ' + kr(X.ovr);
    lagg('ef-salj', [tabell(['Datum', 'Produkt', 'Antal', 'Styckpris', 'Summa', 'Kanal', 'Vinst'], S.map(function (s) { var v = r.oms(s) - r.vk(s); return [s.d, s.p, antal(s.q), ore(s.pr), ore(r.oms(s)), s.ch, { t: kr(v), cls: v < 0 ? 'bad' : 'good' }]; }), [2, 3, 4, 6], function (i) { return function () { redigera('sales', S[i]); }; }, 'Ändra eller ta bort')]);
    lagg('ef-kost', [tabell(['Datum', 'Beskrivning', 'Kategori', 'Belopp'], Ko.map(function (c) { return [c.d, { t: c.t, cls: 'ev-bryt' }, c.k, ore(c.a)]; }), [3], function (i) { return function () { redigera('costs', Ko[i]); }; }, 'Ändra eller ta bort')]);
  }

  /* ---------- Produkter och lager ---------- */
  function krymp(fil) {
    return new Promise(function (ok, nej) {
      if (!fil || !/^image\//.test(fil.type)) { nej(new Error('Det där är inte en bild.')); return; }
      var las = new FileReader(), im = new Image();   // data: och inte blob:, som sidans CSP stoppar
      im.onerror = las.onerror = function () { nej(new Error('Bilden gick inte att läsa.')); };
      im.onload = function () {
        var mx = 360, q = 0.82, ut = '';
        for (var t = 0; t < 8; t++) {
          var s = Math.min(1, mx / Math.max(im.width, im.height)), c = el('canvas'); c.width = Math.max(1, Math.round(im.width * s)); c.height = Math.max(1, Math.round(im.height * s));
          var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height); ut = c.toDataURL('image/jpeg', q);
          if (ut.length <= 44000) break; if (q > 0.5) q -= 0.12; else mx = Math.round(mx * 0.8);
        }
        if (ut.length <= 45000) ok(ut); else nej(new Error('Bilden är för stor.'));
      };
      las.onload = function () { im.src = las.result; }; las.readAsDataURL(fil);
    });
  }
  function bildRuta(p) {
    var b = el('div', 'ftg-bild ftg-bildval'), i = el('input'); i.type = 'file'; i.accept = 'image/*'; i.hidden = true;
    if (p.img) { var im = el('img'); im.src = p.img; im.alt = p.p; b.appendChild(im); } else b.appendChild(el('span', null, '+'));
    b.appendChild(i); b.tabIndex = 0; b.setAttribute('role', 'button'); b.setAttribute('aria-label', 'Bild för ' + p.p); b.title = 'Välj bild eller dra hit en';
    function ta(fil) { if (!fil) return; C.meddela('Sparar bilden…'); krymp(fil).then(function (d) { return gor('ekoForetagSpara', { slag: 'prods', rad: { id: p.id, p: p.p, pr: p.pr, c: p.c, act: p.act, n: p.n, img: d } }); }).then(function () { C.meddela(''); rita(); }).catch(function (e) { C.meddela(e.message); }); }
    b.addEventListener('click', function (e) { e.stopPropagation(); if (e.target !== i) i.click(); });
    b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); i.click(); } });
    i.addEventListener('change', function () { ta(i.files[0]); i.value = ''; });
    ['dragenter', 'dragover'].forEach(function (t) { b.addEventListener(t, function (e) { e.preventDefault(); b.classList.add('over'); }); });
    b.addEventListener('dragleave', function () { b.classList.remove('over'); });
    b.addEventListener('drop', function (e) { e.preventDefault(); b.classList.remove('over'); ta(e.dataTransfer && e.dataTransfer.files[0]); });
    return b;
  }
  function ritaGjort(tvinga) {
    if (visat.gjort && !tvinga) return; visat.gjort = 1;
    var G = GJORT, status = el('p', 'small'), ps = F().prods.slice().sort(function (a, b) { return a.p.localeCompare(b.p, 'sv'); });
    var val = D.valj([['', 'Välj produkt']].concat(ps.map(function (p) { return [p.id, p.p]; }), [['ny', 'Ny produkt']]), G.p || ''), namn = inmat(G.n, { maxLength: 80 }), pris = inmat(G.pr), kost = inmat(G.c), n = inmat(G.not, { maxLength: 300 }), q = G.q || 1;
    pris.inputMode = kost.inputMode = 'decimal'; var nytt = rad([falt('Namn', namn), falt('Pris (kr)', pris), falt('Kostnad per styck (kr)', kost)], 'ftg-tva'); nytt.hidden = val.value !== 'ny';
    val.addEventListener('change', function () { G.p = val.value; nytt.hidden = val.value !== 'ny'; C.relayout(); });
    [[namn, 'n'], [pris, 'pr'], [kost, 'c'], [n, 'not']].forEach(function (x) { x[0].addEventListener('input', function () { G[x[1]] = x[0].value; }); });
    var spara = D.sparKnapp('Lägg till i lager', status, function () {
      var ny = val.value === 'ny', p = ny ? namn.value.trim() : (ps.filter(function (x) { return x.id === val.value; })[0] || {}).p;
      if (!p) throw new Error(ny ? 'Skriv vad produkten heter.' : 'Välj produkt.'); if (!(q > 0)) throw new Error('Skriv antal.');
      return gor('ekoForetagSpara', { slag: 'made', rad: { d: idag(), p: p, q: q, n: n.value.trim() }, nyProdukt: ny ? { pr: lasTal(pris, 'pris'), c: lasTal(kost, 'kostnad') } : undefined });
    }, function () { GJORT = {}; rita(); C.meddela('Lagt till i lager.'); });
    lagg('fl-gjort', [rad([falt('Produkt', val), falt('Antal', stegare(q, 1, function (v) { q = G.q = v; }))], 'ftg-tva'), nytt, falt('Anteckning (valfritt)', n), rad([spara]), status]);
  }
  function vyLager() {
    var r = R(), f = F(), ps = f.prods.slice().sort(function (a, b) { return a.p.localeCompare(b.p, 'sv'); }), made = f.made.slice().sort(function (a, b) { return a.d < b.d ? 1 : -1; });
    ritaGjort();
    var lager = ps.map(function (p) { return [p.p, r.lager(p.p)]; }).filter(function (x) { return x[1] !== null; });
    lagg('fl-lager', [lager.length ? tabell(['Produkt', 'I lager'], lager.map(function (x) { return [x[0], { t: antal(x[1]) + ' st', cls: x[1] <= 0 ? 'bad' : '' }]; }), [1]) : null, not('Lager är producerat minus sålt. Det visas för produkter där något producerat är inlagt.')]);
    $('fl-prod-info').textContent = ps.length + ' st';
    lagg('fl-prod', [rad([knapp('Ny produkt', function () { redigera('prods'); })]), tabell(['Bild', 'Produkt', 'Pris', 'Kostnad', 'Vinst per styck', 'Marginal', 'Säljs nu'], ps.map(function (p) { var m = p.pr - p.c; return [bildRuta(p), p.p, ore(p.pr), ore(p.c), { t: ore(m), cls: m < 0 ? 'bad' : 'good' }, p.pr > 0 ? Math.round(m / p.pr * 100) + ' %' : '–', p.act ? 'Ja' : 'Nej']; }), [2, 3, 4, 5], function (i) { return function () { redigera('prods', ps[i]); }; }, 'Ändra eller ta bort'),
      not('Tryck på bildrutan eller dra dit en bild. Produkterna föreslås när ni lägger in försäljning.')]);
    lagg('fl-hist', [tabell(['Datum', 'Produkt', 'Antal', 'Anteckning'], made.map(function (m) { return [m.d, m.p, antal(m.q), { t: m.n, cls: 'ev-bryt' }]; }), [2], function (i) { return function () { redigera('made', made[i]); }; }, 'Ändra eller ta bort')]);
  }

  /* ---------- Fakturor ---------- */
  function nyFaktura() { return { id: '', no: '', cu: '', ci: '', d: idag(), due: '', n: '', st: 'utkast', li: [{ p: '', q: '1', pr: '' }] }; }
  function franFaktura(x, kopia) { return { id: kopia ? '' : x.id, no: kopia ? '' : x.no, cu: x.cu, ci: x.ci, d: kopia ? idag() : x.d, due: kopia ? '' : x.due, n: x.n, st: kopia ? 'utkast' : x.st, li: x.li.map(function (l) { return { p: l.p, q: antal(l.q), pr: talet(l.pr) || '0' }; }) }; }
  function oppnaFormular(f) { FAKT = f; ritaFormular(true); C.relayout(); $('ff-form').scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  function ritaFormular(tvinga) {
    if (visat.fakt && !tvinga) return; visat.fakt = 1;
    var I = FAKT || (FAKT = nyFaktura()), r = R(), T = r.T, S = ext().inv || {}, vr = T.reg ? T.rate : 0, dgr = S.days === undefined ? 30 : S.days, status = el('p', 'small'), kunder = {};
    F().inv.forEach(function (x) { if (x.cu) kunder[x.cu] = x; });
    $('ff-form-rub').textContent = I.id ? 'ändrar ' + I.no : 'ny';
    function txt(k, a) { var i = inmat(I[k], a); i.addEventListener('input', function () { I[k] = i.value; }); return i; }
    function yta(k, rader, ph) { var i = el('textarea'); i.rows = rader; i.placeholder = ph; i.value = I[k]; i.maxLength = 400; i.addEventListener('input', function () { I[k] = i.value; }); return i; }
    var cu = txt('cu', { placeholder: 'Kundens namn', maxLength: 120 }), ci = yta('ci', 3, 'Adress, organisationsnummer, e-post'), d = txt('d', { type: 'date' }), du = txt('due', { type: 'date' });
    cu.setAttribute('list', 'ftg-kund'); cu.addEventListener('change', function () { var o = kunder[cu.value]; if (o && !ci.value.trim()) ci.value = I.ci = o.ci; });
    function forfall() { return I.due || (I.d ? K.plusDagar(I.d, dgr) : ''); } du.value = forfall(); d.addEventListener('input', function () { if (!I.due) du.value = forfall(); });
    var summa = el('div', 'ftg-summa'), rader = el('div', 'ftg-rader');
    function rakn() {
      var c = r.faktura(I.li.map(function (l) { return { q: C.parseKr(l.q || '0') || 0, pr: C.parseKr(l.pr || '0') || 0 }; }), vr, T.incl);
      summa.replaceChildren(document.createTextNode(vr > 0 ? 'Utan moms ' + ore(c.netto) + ', moms ' + vr + ' % ' + ore(c.moms) + '. ' : ''), document.createTextNode('Att betala '), el('b', null, ore(c.summa)));
    }
    I.li.forEach(function (l, i) {
      var p = inmat(l.p, { placeholder: 'Produkt eller beskrivning', maxLength: 100 }), q = inmat(l.q, { placeholder: 'Antal' }), pr = inmat(l.pr, { placeholder: 'À-pris' }); q.inputMode = pr.inputMode = 'decimal'; p.setAttribute('list', 'ftg-prod'); q.setAttribute('aria-label', 'Antal'); pr.setAttribute('aria-label', 'À-pris'); p.setAttribute('aria-label', 'Beskrivning');
      p.addEventListener('input', function () { l.p = p.value; }); p.addEventListener('change', function () { var o = produkt(p.value); if (o && !pr.value.trim()) { pr.value = l.pr = talet(o.pr); rakn(); } });
      q.addEventListener('input', function () { l.q = q.value; rakn(); }); pr.addEventListener('input', function () { l.pr = pr.value; rakn(); });
      rader.appendChild(rad([p, q, pr, knapp('Ta bort', function () { if (I.li.length > 1) I.li.splice(i, 1); else I.li[0] = { p: '', q: '1', pr: '' }; ritaFormular(true); C.relayout(); })], 'ftg-rad'));
    });
    rakn();
    function spara(skicka) {
      if (!I.cu.trim()) throw new Error('Skriv vem kunden är.');
      var li = I.li.map(function (l) { return { p: l.p.trim(), q: C.parseKr(l.q || '0'), pr: C.parseKr(l.pr || '0') }; });
      if (li.some(function (l) { return !l.p || !(l.q > 0) || l.pr === null || l.pr < 0; })) throw new Error('Alla rader behöver beskrivning, antal och pris.');
      var fore = {}, id = I.id; F().inv.forEach(function (x) { fore[x.id] = 1; });
      return gor('ekoForetagSpara', { slag: 'inv', rad: { id: I.id, d: I.d, due: forfall(), cu: I.cu.trim(), ci: I.ci.trim(), n: I.n.trim(), li: li, vr: vr, in: T.incl } }).then(function (f) {
        id = id || (f.inv.filter(function (x) { return !fore[x.id]; })[0] || {}).id; FAKT = null;
        return skicka && I.st === 'utkast' && id ? gor('ekoFakturaStatus', { id: id, status: 'skickad' }) : f;
      }).then(function (f) { return f.inv.filter(function (x) { return x.id === id; })[0]; });
    }
    var saknas = !(S.name && S.addr);
    lagg('ff-form', [saknas ? D.tipsLista([{ k: 'warn', titel: 'Avsändarens uppgifter saknas', text: 'Lägg in namn och adress i inställningarna, så hamnar de på alla fakturor.' }]) : null, saknas && C.oppnaInst ? knapp('Öppna inställningarna', C.oppnaInst) : null,
      rad([falt('Kund', cu), falt('Kundens uppgifter', ci), falt('Fakturadatum', d), falt('Förfallodatum', du)], 'ftg-tva'), lista('ftg-kund', Object.keys(kunder)), lista('ftg-prod', F().prods.map(function (p) { return p.p; })),
      el('h3', null, 'Rader, ' + (T.reg ? (T.incl ? 'priser med moms' : 'priser utan moms') : 'ingen moms')), rader, rad([knapp('Lägg till rad', function () { I.li.push({ p: '', q: '1', pr: '' }); ritaFormular(true); C.relayout(); })]), summa, falt('Meddelande på fakturan (valfritt)', yta('n', 2, '')), status,
      rad([D.sparKnapp('Spara och visa', status, function () { return spara(true); }, function (x) { rita(); if (x) P.visa(skrivFaktura(x)); }), D.sparKnapp('Spara som utkast', status, function () { return spara(false); }, rita, ''), knapp('Rensa', function () { FAKT = null; ritaFormular(true); C.relayout(); })]),
      not('Fakturanumret ges automatiskt. När fakturan markeras som betald bokförs försäljningen på betalningsdagen.')]);
  }
  function oppnaFaktura(x) {
    var r = R(), c = r.faktura(x.li, x.vr, x['in']), status = el('p', 'small'), dag = inmat(idag(), { type: 'date' });
    dag.setAttribute('aria-label', 'Betalningsdag');
    function lage(text, st, cls) { return D.sparKnapp(text, status, function () { return gor('ekoFakturaStatus', { id: x.id, status: st, betald: st === 'betald' ? dag.value : '' }); }, function () { D.stang(); rita(); }, cls || ''); }
    var oppen = x.st === 'utkast' || x.st === 'skickad', bort = D.sparKnapp('Ta bort', status, function () { if (bort.dataset.s !== '1') { bort.dataset.s = '1'; bort.textContent = 'Tryck igen för att ta bort'; return null; } return gor('ekoForetagTaBort', { slag: 'inv', id: x.id }); }, function () { D.stang(); rita(); }, 'fara');
    D.ruta('Faktura ' + x.no + ', ' + fakturaLage(x), [el('p', 'ftg-kundruta', x.cu + (x.ci ? '\n' + x.ci : '')), not('Datum ' + x.d + (x.due ? ', förfaller ' + x.due : '') + (x.pd ? ', betald ' + x.pd : '') + '.'),
      tabell(['Beskrivning', 'Antal', 'À-pris', 'Belopp'], x.li.map(function (l) { return [{ t: l.p, cls: 'ev-bryt' }, antal(l.q), ore(l.pr), ore(l.q * l.pr)]; }), [1, 2, 3]),
      el('p', null, (x.vr > 0 ? 'Utan moms ' + ore(c.netto) + ', moms ' + x.vr + ' % ' + ore(c.moms) + '. ' : '') + 'Att betala ' + ore(c.summa) + '.'), x.st === 'betald' ? not('Försäljningen är bokförd på betalningsdagen. Ångra betald för att kunna ändra fakturan.') : null,
      oppen ? rad([falt('Betald', dag), lage('Markera som betald', 'betald')], 'ftg-betald') : null, status],
      [knapp('Skriv ut', function () { D.stang(); P.visa(skrivFaktura(x)); }, 'prim'), x.st === 'utkast' ? lage('Markera som skickad', 'skickad') : null, x.st === 'betald' ? lage('Ångra betald', 'skickad') : null,
        x.st === 'betald' ? null : knapp('Ändra', function () { D.stang(); oppnaFormular(franFaktura(x)); }), knapp('Kopiera till ny', function () { D.stang(); oppnaFormular(franFaktura(x, true)); }), x.st === 'makulerad' ? lage('Återställ', 'utkast') : lage('Makulera', 'makulerad'), bort], true);
  }
  function ritaFaktLista() {
    var r = R(), q = FH.sok.toLowerCase(), l = F().inv.slice().sort(function (a, b) { return a.no < b.no ? 1 : a.no > b.no ? -1 : 0; }).filter(function (x) { return (!FH.st || fakturaLage(x) === FH.st) && (!q || (x.cu + ' ' + x.no).toLowerCase().indexOf(q) >= 0); });
    lagg('ff-lista', [tabell(['Nr', 'Datum', 'Kund', 'Förfaller', 'Belopp', 'Status'], l.map(function (x) { var s = fakturaLage(x); return [x.no, x.d, x.cu, x.due || '–', ore(r.faktura(x.li, x.vr, x['in']).summa), { t: stor(s), cls: s === 'betald' ? 'good' : s === 'förfallen' ? 'bad' : '' }]; }), [4], function (i) { return function () { oppnaFaktura(l[i]); }; }, 'Öppna fakturan')]);
  }
  function vyFakturor() {
    var r = R(), i = idag(), ute = 0, nu = 0, sen = 0, ns = 0, bet = 0, ar = i.slice(0, 4);
    F().inv.forEach(function (x) { var s = r.faktura(x.li, x.vr, x['in']).summa; if (x.st === 'skickad') { ute += s; nu++; if (x.due && x.due < i) { sen += s; ns++; } } if (x.st === 'betald' && (x.pd || x.d).slice(0, 4) === ar) bet += s; });
    lagg('ff-kpi', [tal('Utestående', kr(ute), nu + ' skickade, inte betalda'), tal('Förfallet', kr(sen), ns + ' st', sen > 0 ? 'bad' : ''), tal('Betalt ' + ar, kr(bet), 'fakturor betalda i år'), tal('Fakturor', String(F().inv.length), 'totalt')]);
    ritaFormular(); ritaFaktLista();
  }

  /* ---------- Moms och deklaration ---------- */
  function neRader(D0) { var t = D0.t; return [['R1', 'Försäljning och utfört arbete', kr(t.sNet)], ['R5', 'Varuinköp', kr(t.varor)], ['R6', 'Övriga externa kostnader', kr(t.frakt + t.avg + t.ovr)], [t.res >= 0 ? 'R10' : 'R11', t.res >= 0 ? 'Överskott' : 'Underskott', kr(Math.abs(t.res))]]; }
  function momsRader(l, T) {
    function s(k) { return K.summa(l, function (x) { return x[k]; }); }
    function en(namn, x, sista) { return [namn, kr(x.s), kr(T.rate === 25 ? x.ut : 0), kr(T.rate === 12 ? x.ut : 0), kr(T.rate === 6 ? x.ut : 0), kr(x.inn), kr(x.netto), sista]; }
    return l.map(function (x) { return en(x.p.namn, x, dagText(x.p.sista) + (x.p.sista < idag() ? ' (passerad)' : '')); }).concat([en('Summa', { s: s('s'), ut: s('ut'), inn: s('inn'), netto: s('netto') }, '')]);
  }
  var MOMSRUB = ['Period', '05 Försäljning', '10 (25 %)', '11 (12 %)', '12 (6 %)', '48 Ingående', '49 Netto', 'Sista dag'];
  function proc(v) { return String(v).replace('.', ',') + ' %'; }
  function egenRader(r, D0) { var E = r.egen(D0.t.res); return [['Överskott', kr(D0.t.res)], ['Egenavgifter ' + proc(r.T.ea) + ', efter schablonavdrag', kr(E.avg)], ['Schablonavdrag för egenavgifter, 25 %', kr(E.avdrag)], ['Skattepliktig inkomst från företaget', kr(E.ink)], ['Skatt vid ' + proc(r.T.kom) + ', före grundavdrag', kr(E.skatt)], ['Att lägga undan, ungefär', kr(E.tot)]]; }
  function vyMoms() {
    var y = state.ar, r = R(), T = r.T, D0 = r.skatt(y), t = D0.t, E = r.egen(t.res), f = F();
    $('fm-moms-info').textContent = $('fm-dek-info').textContent = y;
    var ut = knapp('Skriv ut momsunderlag', function () { P.visa(skrivMoms(r, D0)); });
    if (!T.reg) {
      var M = r.momsfri(y), kvar = MOMSFRI - M.nu;
      lagg('fm-moms', [D.talrad([tal('Omsättning ' + y, kr(M.nu), Math.round(M.del * 100) + ' % av gränsen', M.over ? 'bad' : ''), tal('Kvar till gränsen', kr(Math.max(kvar, 0)), 'gräns ' + kr(MOMSFRI)), tal(String(+y - 1), kr(M.f1), M.f1 > MOMSFRI ? 'över gränsen' : 'under gränsen'), tal(String(+y - 2), kr(M.f2), M.f2 > MOMSFRI ? 'över gränsen' : 'under gränsen')]),
        D.staplar([{ n: 'Använt av gränsen', v: M.nu, text: Math.round(M.del * 100) + ' %', farg: M.over ? 'var(--bad)' : M.del >= 0.8 ? 'var(--warn)' : 'var(--good)' }], MOMSFRI),
        D.tipsLista([{ k: M.over ? 'bad' : M.del >= 0.8 ? 'warn' : 'good', titel: M.over ? 'Över gränsen för momsbefrielse' : M.del >= 0.8 ? 'Nära gränsen för momsbefrielse' : 'Under gränsen, ingen moms att redovisa',
          text: M.over ? 'Omsättningen har passerat ' + kr(MOMSFRI) + ' i år eller något av de två åren innan. Då behöver företaget momsregistreras. Kontakta Skatteverket, och ändra Momsregistrerad i inställningarna när det är klart.'
            : 'Ingen moms behöver redovisas så länge årsomsättningen utan moms är högst ' + kr(MOMSFRI) + ' och gränsen inte passerats något av de två åren innan.' }]), rad([ut])]);
      lagg('fm-period', [not('Företaget är inställt som momsbefriat. Ändra till momsregistrerat i inställningarna, så räknas utgående och ingående moms ut per period här.')]);
    } else {
      var l = r.moms(D0), a = K.summa(l, function (x) { return x.ut; }), b = K.summa(l, function (x) { return x.inn; }), nasta = l.filter(function (x) { return x.p.sista >= idag() && (x.s || x.ut || x.inn); })[0];
      lagg('fm-moms', [D.talrad([tal('Försäljning utan moms', kr(t.sNet)), tal('Utgående moms', kr(a), 'på försäljningen'), tal('Ingående moms', kr(b), 'avdrag på inköp'), tal(a - b >= 0 ? 'Moms att betala' : 'Moms att få tillbaka', kr(Math.abs(a - b)), 'ruta 49')]),
        nasta ? D.tipsLista([{ k: 'warn', titel: 'Nästa momsdeklaration: ' + nasta.p.namn + ', senast ' + dagText(nasta.p.sista), text: (nasta.netto >= 0 ? 'Att betala ' : 'Att få tillbaka ') + kr(Math.abs(nasta.netto)) + '.' }]) : null, rad([ut])]);
      lagg('fm-period', [tabell(MOMSRUB, momsRader(l, T), [1, 2, 3, 4, 5, 6]), not('Rutorna följer Skatteverkets momsdeklaration (SKV 4700). Försäljning ' + (T.incl ? 'antas vara med ' : 'antas vara utan ') + 'moms, ' + T.rate + ' %. Ingående moms, ' + (T.cr || 0) + ' %, dras på varor, frakt och kostnader utom avgifter och de kategorier ni undantagit.')]);
    }
    lagg('fm-dek', [D.talrad([tal('Överskott', kr(t.res), 'före egenavgifter och skatt', t.res < 0 ? 'bad' : 'good'), tal('Egenavgifter', kr(E.avg), proc(T.ea) + ' med schablonavdrag'), tal('Skattepliktig inkomst', kr(E.ink)), tal('Lägg undan ungefär', kr(E.tot), 'egenavgifter och skatt vid ' + proc(T.kom))]), rad([knapp('Skriv ut deklarationsunderlag', function () { P.visa(skrivDek(r, D0)); })])]);
    lagg('fm-ne', [tabell(['Ruta', 'Uppgift', 'Belopp'], neRader(D0), [2]), not('Efter betalningsdag' + (T.reg ? ', utan moms' : '') + '. Kontrollera rutorna mot årets NE-bilaga innan den lämnas in.')]);
    lagg('fm-kost', [tabell(['Post', 'Belopp'], [['Kostnad för sålda varor', kr(t.varor)], ['Frakt', kr(t.frakt)], ['Avgifter vid försäljning', kr(t.avg)]].concat(Object.keys(D0.kat).sort().map(function (k) { return [k, kr(D0.kat[k])]; })), [1])]);
    lagg('fm-skatt', [tabell(['Post', 'Belopp'], egenRader(r, D0), [1]), not('En uppskattning. Grundavdrag, lön, statlig skatt och andra justeringar ingår inte. Skatteverket räknar ut den slutliga skatten.')]);
    var k = kandidater().length, utan = f.costs.filter(function (c) { return c.d.slice(0, 4) === y && !c.k; }).length, noll = f.sales.filter(function (s) { return s.d.slice(0, 4) === y && !(s.pr > 0); }).length, np = T.reg ? r.perioder(y).filter(function (p) { return p.sista >= idag(); })[0] : null;
    function lage(fel, text) { return { t: text || (fel ? 'Kontrollera' : 'Okej'), cls: fel ? 'bad' : text ? '' : 'good' }; }
    lagg('fm-koll', [tabell(['Vad', 'Status', 'Läge'], [
      ['Momsdeklaration', lage(false, T.reg ? 'Gäller' : ''), { t: T.reg ? (np ? 'Nästa: ' + np.namn + ', senast ' + dagText(np.sista) : 'Alla perioder för ' + y + ' har passerat') : 'Inte aktuellt, momsbefriad', cls: 'ev-bryt' }],
      ['Inkomstdeklaration med NE-bilaga', lage(false, 'Att göra'), { t: 'Lämnas året efter, vanligen i början av maj.', cls: 'ev-bryt' }],
      ['Egenavgifter och skatt', lage(false, 'Att göra'), { t: 'Betalas som preliminär skatt eller slutskatt.', cls: 'ev-bryt' }],
      ['Bokföring och kvitton', lage(false, 'Löpande'), { t: 'Sparas i 7 år efter räkenskapsårets slut.', cls: 'ev-bryt' }],
      ['Arbetsgivardeklaration', lage(false), { t: 'Bara om företaget har anställda.', cls: 'ev-bryt' }],
      ['Privata transaktioner', lage(k > 0), { t: k ? k + ' ser ut att höra till företaget, se Översikt.' : 'Inga som ser ut att höra till företaget.', cls: 'ev-bryt' }],
      ['Kostnader utan kategori', lage(utan > 0), { t: utan ? utan + ' st under ' + y + '.' : 'Alla har kategori.', cls: 'ev-bryt' }],
      ['Försäljning utan pris', lage(noll > 0), { t: noll ? noll + ' st under ' + y + '.' : 'Alla har pris.', cls: 'ev-bryt' }]], [])]);
  }

  /* ---------- utskrifter ---------- */
  function firma() { return (ext().inv || {}).name || 'Företaget'; }
  function andel(a, b) { return b > 0 ? String(Math.round(a / b * 100)).replace('-', '−') + ' %' : '–'; }
  function skrivResultat(X, namn) {
    var r = R(), varor = K.summa(X.S, function (s) { return s.q * s.c; }), fr = K.summa(X.S, function (s) { return s.f; }), av = K.summa(X.S, function (s) { return s.fee; }), kat = {};
    X.C.forEach(function (c) { var k = c.k || 'Övrigt'; kat[k] = (kat[k] || 0) + c.a; });
    return P.dok(firma() + ', resultat', 'Period: ' + namn + '. Upprättad ' + idag() + '.', [
      P.kpi([['Försäljning', kr(X.oms), antal(X.antal) + ' sålda'], ['Kostnader', kr(X.vk + X.ovr), 'varor, frakt, avgifter och övrigt'], ['Resultat', kr(X.res), 'före skatt'], ['Marginal', andel(X.res, X.oms), 'av försäljningen']]),
      P.del('Resultaträkning', P.tabell(['', 'Belopp'], [['Försäljning', kr(X.oms)], ['Kostnad för sålda varor', kr(-varor)], ['Frakt', kr(-fr)], ['Avgifter vid försäljning', kr(-av)], P.tot(['Bruttovinst', kr(X.oms - X.vk)])].concat(Object.keys(kat).sort().map(function (k) { return [k, kr(-kat[k])]; }), [P.tot(['Resultat före skatt', kr(X.res)])]), [1]), 'Kostnad för sålda varor är styckkostnad gånger antal.'),
      X.man.length > 1 ? P.del('Utveckling per månad', P.staplar(X.man.slice(-24).map(function (m) { return { l: K.kort(m.m), a: m.oms, b: m.oms - m.vk - m.ovr }; }), 'Försäljning', 'Resultat')) : null,
      P.del('Per månad', P.tabell(['Månad', 'Sålda', 'Försäljning', 'Kostnader', 'Resultat'], X.man.map(function (m) { return [K.lang(m.m), antal(m.q), kr(m.oms), kr(m.vk + m.ovr), kr(m.oms - m.vk - m.ovr)]; }).concat([P.tot(['Totalt', antal(X.antal), kr(X.oms), kr(X.vk + X.ovr), kr(X.res)])]), [1, 2, 3, 4])),
      P.del('Per produkt', P.tabell(['Produkt', 'Antal', 'Snittpris', 'Försäljning', 'Kostnad', 'Vinst', 'Marginal'], r.grupp(X.S, function (s) { return s.p; }).map(function (g) { return [g.n, antal(g.q), g.q ? kr(g.oms / g.q) : '–', kr(g.oms), kr(g.vk), kr(g.oms - g.vk), andel(g.oms - g.vk, g.oms)]; }).concat([P.tot(['Totalt', antal(X.antal), '', kr(X.oms), kr(X.vk), kr(X.oms - X.vk), andel(X.oms - X.vk, X.oms)])]), [1, 2, 3, 4, 5, 6]), 'Vinst före övriga kostnader.'),
      P.del('Per kanal eller kund', P.tabell(['Kanal eller kund', 'Antal', 'Försäljning', 'Andel'], r.grupp(X.S, function (s) { return s.ch; }).map(function (g) { return [g.n, antal(g.q), kr(g.oms), andel(g.oms, X.oms)]; }), [1, 2, 3])),
      P.del('Försäljningar, ' + X.S.length + ' st', P.tabell(['Datum', 'Produkt', 'Antal', 'Styckpris', 'Summa', 'Kostnad', 'Vinst'], stigande(X.S).map(function (s) { return [s.d, s.p, antal(s.q), ore(s.pr), ore(r.oms(s)), ore(r.vk(s)), ore(r.oms(s) - r.vk(s))]; }), [2, 3, 4, 5, 6])),
      X.C.length ? P.del('Övriga kostnader, ' + X.C.length + ' st', P.tabell(['Datum', 'Beskrivning', 'Kategori', 'Belopp'], stigande(X.C).map(function (c) { return [c.d, c.t, c.k, ore(c.a)]; }).concat([P.tot(['Totalt', '', '', kr(X.ovr)])]), [3])) : null]);
  }
  function stigande(l) { return l.slice().sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; }); }
  function skrivFaktura(x) {
    var S = ext().inv || {}, r = R(), c = r.faktura(x.li, x.vr, x['in']), vr = x.vr;
    function ruta(rub, rader) { var h = el('div', 'pp-ruta'); h.appendChild(el('h3', null, rub)); rader.filter(Boolean).forEach(function (t) { h.appendChild(el('div', null, t)); }); return h; }
    var tva = rad([ruta('Från', [S.name || 'Fyll i namnet i inställningarna'].concat((S.addr || '').split('\n'), [S.org ? 'Org.nr ' + S.org : '', S.vat ? 'Momsreg.nr ' + S.vat : '', S.mail, S.phone])), ruta('Till', [x.cu].concat((x.ci || '').split('\n')))], 'pp-tva');
    var slut = P.tabell(['', ''], (vr > 0 ? [[x['in'] ? 'Summa utan moms' : 'Summa', kr(c.netto, 2)], ['Moms ' + vr + ' %', kr(c.moms, 2)]] : []).concat([P.tot(['Att betala', kr(c.summa, 2)])]), [1]); slut.classList.add('pp-slut');
    return P.dok(x.st === 'makulerad' ? 'Faktura (makulerad)' : 'Faktura', (S.name ? S.name + ', faktura ' : 'Faktura ') + x.no, [tva,
      P.tabell(['Fakturanummer', 'Fakturadatum', 'Förfallodatum', 'Betalningsvillkor'], [[x.no, x.d, x.due || '–', x.due ? Math.max(0, K.dagar(x.d, x.due)) + ' dagar netto' : '–']], []),
      P.tabell(vr > 0 ? ['Beskrivning', 'Antal', 'À-pris', 'Moms', 'Belopp'] : ['Beskrivning', 'Antal', 'À-pris', 'Belopp'], x.li.map(function (l) { return [l.p, antal(l.q), kr(l.pr, 2)].concat(vr > 0 ? [vr + ' %'] : [], [kr(l.q * l.pr, 2)]); }), vr > 0 ? [1, 2, 3, 4] : [1, 2, 3]), slut,
      vr ? null : P.not('Ingen moms har debiterats eftersom verksamheten är undantagen från momsregistrering (momsbefrielse).'), x.n ? P.not(x.n) : null, S.note ? P.not(S.note) : null,
      S.pay ? P.del('Betalning', P.not(S.pay + '\nAnge fakturanummer ' + x.no + ' vid betalning.')) : null],
      [S.name, S.org ? 'Org.nr ' + S.org : '', S.vat ? 'Momsreg.nr ' + S.vat : '', S.ftax ? 'Godkänd för F-skatt' : ''].filter(Boolean).join(' · ') || ' ', 'Faktura ' + x.no);
  }
  function skrivMoms(r, D0) {
    var y = D0.y, T = r.T;
    if (!T.reg) { var M = r.momsfri(y); return P.dok('Momsunderlag ' + y, firma() + '. Momsbefriad verksamhet. Upprättad ' + idag() + '.', [P.kpi([['Omsättning ' + y, kr(M.nu), Math.round(M.del * 100) + ' % av gränsen'], ['Gräns', kr(MOMSFRI), 'försäljning utan moms'], ['Kvar', kr(Math.max(0, MOMSFRI - M.nu))], ['Status', M.over ? 'Över gränsen' : 'Under gränsen']]),
      P.del('Omsättning mot gränsen', P.tabell(['År', 'Omsättning', 'Gräns', 'Status'], [[y, M.nu], [String(+y - 1), M.f1], [String(+y - 2), M.f2]].map(function (x) { return [x[0], kr(x[1]), kr(MOMSFRI), x[1] > MOMSFRI ? 'Över' : 'Under']; }), [1, 2]), 'Momsbefrielse gäller om omsättningen inte passerat gränsen i år eller något av de två åren innan. Ingen moms redovisas och ingående moms dras normalt inte av.')]); }
    var l = r.moms(D0), a = K.summa(l, function (x) { return x.ut; }), b = K.summa(l, function (x) { return x.inn; });
    return P.dok('Momsunderlag ' + y, firma() + '. Redovisning per ' + (T.per === 'year' ? 'år' : T.per === 'quarter' ? 'kvartal' : 'månad') + '. Upprättad ' + idag() + '.', [P.kpi([['Försäljning utan moms', kr(D0.t.sNet)], ['Utgående moms', kr(a), 'ruta 10–12'], ['Ingående moms', kr(b), 'ruta 48'], [a - b >= 0 ? 'Att betala' : 'Att få tillbaka', kr(Math.abs(a - b)), 'ruta 49']]),
      P.del('Per period', P.tabell(MOMSRUB, momsRader(l, T), [1, 2, 3, 4, 5, 6]), 'Rutor enligt SKV 4700. Ruta 49 är utgående moms minus ingående moms.'),
      P.del('Underlag per rad', P.tabell(['Datum', 'Typ', 'Belopp utan moms', 'Utgående moms', 'Ingående moms'], D0.rader.map(function (x) { return [x.d, x.salj ? 'Försäljning' : x.kat, kr(x.sNet || x.ovr, 2), kr(x.sMoms, 2), kr(x.inMoms, 2)]; }), [2, 3, 4]))]);
  }
  function skrivDek(r, D0) {
    var y = D0.y, t = D0.t, T = r.T, M = {}; D0.rader.forEach(function (x) { var m = M[x.d.slice(0, 7)] || (M[x.d.slice(0, 7)] = { s: 0, k: 0 }); m.s += x.sNet; m.k += x.varor + x.frakt + x.avg + x.ovr; });
    var l = T.reg ? r.moms(D0) : null, a = l ? K.summa(l, function (x) { return x.netto; }) : 0;
    return P.dok('Deklarationsunderlag ' + y, firma() + '. Enskild näringsverksamhet. Upprättad ' + idag() + '.', [P.kpi([['Försäljning', kr(t.sNet), T.reg ? 'utan moms' : 'momsfri'], ['Kostnader', kr(t.kost), andel(t.kost, t.sNet) + ' av försäljningen'], ['Överskott', kr(t.res), 'före egenavgifter och skatt'], ['Lägg undan', kr(r.egen(t.res).tot), 'uppskattning']]),
      P.del('Resultaträkning', P.tabell(['', y], [['Försäljning', kr(t.sNet)], ['Kostnad för sålda varor', kr(-t.varor)], ['Frakt', kr(-t.frakt)], ['Avgifter vid försäljning', kr(-t.avg)]].concat(Object.keys(D0.kat).sort().map(function (k) { return [k, kr(-D0.kat[k])]; }), [P.tot([t.res >= 0 ? 'Överskott' : 'Underskott', kr(t.res)])]), [1]), 'Efter betalningsdag (kontantmetoden)' + (T.reg ? ', utan moms' : '') + '.'),
      P.del('Till NE-bilagan', P.tabell(['Ruta', 'Uppgift', 'Belopp'], neRader(D0), [2]), 'Kontrollera rutorna mot årets NE-bilaga innan den lämnas in.'),
      P.del('Per månad', P.tabell(['Månad', 'Försäljning', 'Kostnader', 'Resultat'], Object.keys(M).sort().map(function (k) { return [K.lang(k), kr(M[k].s), kr(M[k].k), kr(M[k].s - M[k].k)]; }).concat([P.tot(['Totalt', kr(t.sNet), kr(t.kost), kr(t.res)])]), [1, 2, 3])),
      P.del('Egenavgifter och skatt, uppskattning', P.tabell(['Post', 'Belopp'], egenRader(r, D0), [1]), 'Grundavdrag, andra inkomster, statlig skatt och andra justeringar ingår inte. Skatteverket räknar ut den slutliga skatten.'),
      l ? P.del('Moms', P.tabell(['Post', 'Belopp'], [[a >= 0 ? 'Moms att betala' : 'Moms att få tillbaka', kr(Math.abs(a))]], [1]), 'Se momsunderlaget för perioder och rutor.') : null,
      P.del('Underlag per rad, ' + D0.rader.length + ' st', P.tabell(['Datum', 'Typ', 'Intäkt', 'Kostnad'], D0.rader.map(function (x) { return [x.d, x.salj ? 'Försäljning' : x.kat, x.salj ? kr(x.sNet) : '', kr(x.varor + x.frakt + x.avg + x.ovr)]; }), [2, 3]))]);
  }

  var VYER = { ef: vyOversikt, fl: vyLager, ff: vyFakturor, fm: vyMoms };
  window.HubEkoFtg = {
    rakna: rakna, kandidater: kandidater, flyttaEn: flyttaEn, flyttad: flyttad, taBort: function (x) { return gor('ekoForetagTaBort', { slag: x.slag, id: x.rad.id }); },
    rita: function (vy) { if (VYER[vy] && F() && F().sales) VYER[vy](); },
    /** Inställningarna har ändrats: fakturaformuläret ska räkna med de nya. */
    glom: function () { visat = {}; },
    start: function (c) {
      C = c; state = c.state;
      $('ff-st').addEventListener('change', function () { FH.st = this.value; ritaFaktLista(); C.relayout(); });
      $('ff-sok').addEventListener('input', function () { FH.sok = this.value.trim(); ritaFaktLista(); C.relayout(); });
    }
  };
})(this);
