/* Savidden Hub – utskrifter i avdelningen Ekonomi (från gamla ekonomisidan, Niklas 2026-12-29: "Allt som saknas").
 * Först delarna ett papper byggs av (dok, del, tabell, kpi), sedan rapporterna och vyn Utskrifter (eq).
 * Pappret ligger som ett lager över sidan. Vid utskrift döljs allt annat (styles.css, @media print). */
(function () {
  'use strict';
  var K = window.HubEkoRakna, el = window.HubEkoKort.el, V = window.HubEkoVyer, D = V.del, kr = K.kr, C, state;
  var $ = function (id) { return document.getElementById(id); };
  function las(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function idag() { return new Date().toLocaleDateString('sv-SE'); }
  function sg(v) { return (Math.round(v) > 0 ? '+' : '') + kr(v); }

  /* ---------- pappret ---------- */
  function tot(rad) { rad.tot = true; return rad; }
  function not(text) { return el('p', 'pp-not', text); }
  function tabell(rub, rader, num) {
    var t = el('table'), th = el('thead'), tb = el('tbody'), hr = el('tr');
    if (rub.some(Boolean)) { rub.forEach(function (h, i) { hr.appendChild(el('th', num.indexOf(i) >= 0 ? 'num' : null, h)); }); th.appendChild(hr); t.appendChild(th); }
    rader.forEach(function (r) { var tr = el('tr', r.tot ? 'tot' : null); r.forEach(function (c, i) { tr.appendChild(el('td', num.indexOf(i) >= 0 ? 'num' : null, c == null ? '' : String(c))); }); tb.appendChild(tr); });
    if (!rader.length) { var tr0 = el('tr'), td = el('td', null, 'Inget att visa.'); td.colSpan = rub.length; tr0.appendChild(td); tb.appendChild(tr0); }
    t.appendChild(tb); return t;
  }
  function kpi(l) { var h = el('div', 'pp-kpi'); l.forEach(function (x) { var d = el('div'); d.append(el('span', null, x[0]), el('b', null, x[1]), el('em', null, x[2] || '')); h.appendChild(d); }); return h; }
  function del(rub, nod, text) { var s = el('section'); s.append.apply(s, [el('h2', null, rub), nod, text ? not(text) : null].filter(Boolean)); return s; }
  function staplar(l, na, nb) {
    var NS = 'http://www.w3.org/2000/svg', W = 700, H = 170, mx = Math.max.apply(null, l.map(function (x) { return Math.max(x.a, x.b); }).concat([1])), gw = W / l.length, h = el('div'), s = document.createElementNS(NS, 'svg');
    function e(tag, a, text) { var x = document.createElementNS(NS, tag); Object.keys(a).forEach(function (k) { x.setAttribute(k, a[k]); }); if (text) x.textContent = text; s.appendChild(x); }
    s.setAttribute('viewBox', '0 0 ' + W + ' ' + H); s.setAttribute('class', 'pp-diagram');
    l.forEach(function (x, i) {
      var ha = (H - 24) * Math.max(0, x.a) / mx, hb = (H - 24) * Math.max(0, x.b) / mx;
      e('rect', { x: i * gw + gw * 0.12, y: H - 20 - ha, width: gw * 0.36, height: Math.max(ha, 0.5), fill: '#555' }); e('rect', { x: i * gw + gw * 0.52, y: H - 20 - hb, width: gw * 0.36, height: Math.max(hb, 0.5), fill: '#aab' });
      if (l.length <= 14 || i % 2 === 0) e('text', { x: i * gw + gw / 2, y: H - 6, 'text-anchor': 'middle', 'font-size': 9, fill: '#444' }, x.l);
    });
    h.append(s, not('Mörk stapel: ' + na.toLowerCase() + '. Ljus stapel: ' + nb.toLowerCase() + '. Minus visas utan stapel.')); return h;
  }
  /** Ett papper. fot = egen fottext, namn = rubriken i verktygsraden och filnamnet när man sparar som PDF. */
  function dok(titel, under, delar, fot, namn) {
    var d = el('div', 'pp' + (las('hub:eko:utskrift-svartvit') === '1' ? ' svartvit' : '')), h = el('header');
    h.append(el('h1', null, titel), el('p', null, under)); d.appendChild(h);
    delar.filter(Boolean).forEach(function (x) { d.appendChild(x); });
    d.appendChild(el('footer', null, fot || (las('hub:eko:utskrift-fot') || 'Savidden Ekonomi') + ' · Utskrivet ' + idag() + ' · Belopp i kronor'));
    return { titel: namn || titel, nod: d };
  }
  var fore = null, sidtitel = '';
  function stang() { var p = $('papper'); if (p.hidden) return; p.hidden = true; p.replaceChildren(); document.body.classList.remove('papper-uppe'); document.title = sidtitel; if (fore && fore.focus) fore.focus(); }
  function visa(d) {
    var p = $('papper'), rad = el('div', 'pp-rad'), app = !!window.HubAppen, skriv = D.knapp('Skriv ut', function () { window.print(); }, 'prim');
    if (p.hidden) { fore = document.activeElement; sidtitel = document.title; }
    rad.append(el('b', null, d.titel), el('span', 'dov small', app ? 'Appen kan inte skriva ut. Öppna hubben i webbläsaren för att skriva ut.' : 'A4. Går också att spara som PDF i utskriftsrutan.'), el('span', 'sp'));
    if (!app) rad.appendChild(skriv); rad.appendChild(D.knapp('Stäng', stang));
    p.setAttribute('aria-label', d.titel); p.replaceChildren(rad, d.nod); p.hidden = false; p.scrollTop = 0; document.body.classList.add('papper-uppe'); document.title = d.titel;
    (app ? rad.lastChild : skriv).focus();
  }

  /* ---------- rapporterna ---------- */
  function R() { return V.R(); }
  function andring(a, b) { if (!(b > 0)) return '–'; var p = Math.round((a - b) / b * 100); return (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p) + ' %'; }
  function andel(a, b) { return b > 0 ? String(Math.round(a / b * 100)).replace('-', '−') + ' %' : '–'; }
  /** Summor för alla rader som f släpper igenom, totalt och per person. */
  function summor(f) {
    var r = R(), o = { ink: 0, utg: 0, spar: 0, p: {}, kalla: {}, kat: {} }; r.vem.forEach(function (v) { o.p[v.id] = { ink: 0, utg: 0, spar: 0 }; });
    r.alla().forEach(function (x) {
      if (x.bort || !f(x)) return; var t = { Inkomst: 'ink', Utgift: 'utg', Sparande: 'spar' }[x.typ]; if (!t) return; var v = t === 'ink' ? x.a : x.v;
      o[t] += v; o.p[x.p][t] += v; if (t === 'ink') o.kalla[x.co] = (o.kalla[x.co] || 0) + v; if (t === 'utg') o.kat[x.cat] = (o.kat[x.cat] || 0) + v;
    });
    o.netto = o.ink - o.utg; return o;
  }
  function manad(k) { return summor(function (x) { return K.mk(x.d) === k; }); }
  function ordna(o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; }); }
  function storst(l, n) { return l.slice().sort(function (a, b) { return b.v - a.v; }).slice(0, n).map(function (x) { return [x.d, x.pn, x.co, x.cat, kr(x.v)]; }); }
  var STORST = ['Datum', 'Vem', 'Företag', 'Kategori', 'Belopp'];

  function rapManad(k) {
    var T = manad(k), F = manad(K.plusM(k, -1)), r = R(), G = (r.inst.budget || {}).kat || {}, rader = r.utg().filter(function (x) { return K.mk(x.d) === k; }), M = r.matMan(r.mat().filter(function (x) { return K.mk(x.d) === k; }))[k] || { v: {}, n: {} };
    function mv(a) { return K.summa(a, function (x) { return M.v[x] || 0; }); }
    return dok('Månadsrapport ' + K.lang(k), 'Hela hushållet. Överföringar mellan er räknas inte.', [
      kpi([['Inkomster', kr(T.ink), andring(T.ink, F.ink) + ' mot förra månaden'], ['Utgifter', kr(T.utg), andring(T.utg, F.utg) + ' mot förra månaden'], ['Resultat', kr(T.netto), T.netto >= 0 ? 'över' : 'underskott'], ['Sparat', kr(T.spar), andring(T.spar, F.spar) + ' mot förra månaden']]),
      del('Per person', tabell(['', 'Inkomster', 'Utgifter', 'Sparat', 'Resultat'], r.vem.filter(function (v) { return v.id !== 'gem' || T.p.gem.utg; }).map(function (v) { var p = T.p[v.id]; return v.id === 'gem' ? [v.namn, '–', kr(p.utg), '–', '–'] : [v.namn, kr(p.ink), kr(p.utg), kr(p.spar), kr(p.ink - p.utg)]; }).concat([tot(['Totalt', kr(T.ink), kr(T.utg), kr(T.spar), kr(T.netto)])]), [1, 2, 3, 4])),
      del('Utgifter per kategori', tabell(['Kategori', 'Belopp', 'Andel', 'Mot förra mån', 'Budget', 'Kvar'], ordna(T.kat).slice(0, 15).map(function (c) { return [c, kr(T.kat[c]), andel(T.kat[c], T.utg), F.kat[c] ? andring(T.kat[c], F.kat[c]) : 'ny', G[c] ? kr(G[c]) : '–', G[c] ? kr(G[c] - T.kat[c]) : '–']; }), [1, 2, 3, 4, 5]), 'Minus under Kvar betyder över budget.'),
      del('Mat och nöje', tabell(['', 'Belopp'], [['Livsmedel', kr(mv(['liv']))], ['Restaurang, snabbmat och café, ' + r.besok(M) + ' besök', kr(mv(['rest', 'snabb', 'cafe']))], ['Alkohol', kr(mv(['alk']))]], [1])),
      del('Största utgifterna', tabell(STORST, storst(rader, 10), [4])), del('Inkomster', tabell(['Källa', 'Belopp'], ordna(T.kalla).slice(0, 6).map(function (c) { return [c, kr(T.kalla[c])]; }), [1]))]);
  }
  function budgetDelar(k) {
    var B = R().budget(k), med = B.lista.filter(function (x) { return x.grans > 0; }), utan = B.lista.filter(function (x) { return !(x.grans > 0) && x.utfall > 0; });
    return { B: B, med: med, utan: utan, g: K.summa(med, function (x) { return x.grans; }), u: K.summa(med, function (x) { return x.utfall; }), o: K.summa(utan, function (x) { return x.utfall; }) };
  }
  function rapBudget(k) {
    var X = budgetDelar(k), B = X.B, kvar = X.g - X.u, el0 = B.el ? B.el.v : 0;
    return dok('Budgetuppföljning ' + K.lang(k), 'Förbrukat mot månadens budget, per kategori.', [
      kpi([['Budget', kr(X.g)], ['Förbrukat', kr(X.u), andel(X.u, X.g) + ' av budgeten'], ['Kvar', kr(kvar), kvar < 0 ? 'över budget' : ''], ['Utan budget', kr(X.o), 'kategorier utan gräns']]),
      del('Att röra er med', tabell(['', 'Belopp'], [['Snittinkomst per månad', kr(B.ink.snitt)], ['Sparmål', kr(-B.spar)], ['Budgeterat', kr(-X.g)]].concat(el0 ? [['El', kr(-el0)]] : [], [['Extra utgifter', kr(-(B.extraSumma - el0))], tot(['Kvar att fördela', kr(B.ram - X.g)])]), [1]), 'Snittinkomsten bygger på de ' + B.ink.n + ' senaste hela månaderna.'),
      del('Kategorier med budget', tabell(['Kategori', 'Budget', 'Förbrukat', 'Kvar', 'Använt', 'Snitt 3 mån'], X.med.map(function (x) { return [x.c, kr(x.grans), kr(x.utfall), kr(x.grans - x.utfall), andel(x.utfall, x.grans) + (x.utfall > x.grans ? ' !' : ''), kr(x.snitt)]; }), [1, 2, 3, 4, 5]), 'Utropstecken betyder över budget.'),
      X.utan.length ? del('Kategorier utan budget', tabell(['Kategori', 'Förbrukat', 'Snitt 3 mån'], X.utan.map(function (x) { return [x.c, kr(x.utfall), kr(x.snitt)]; }), [1, 2])) : null]);
  }
  function rapUtfall(k) {
    var X = budgetDelar(k), B = X.B, T = manad(k), inom = X.med.filter(function (x) { return x.utfall <= x.grans; }).length, plan = B.ram - X.g, fakt = T.ink - T.spar - T.utg, senast = R().sist(R().utg()), klar = k < K.mk(senast) || !K.pagar(k, senast);
    return dok('Budget mot utfall ' + K.lang(k), klar ? 'Så gick det jämfört med planen.' : 'Månaden är inte slut. Siffrorna är preliminära.', [
      kpi([['Inom budget', inom + ' av ' + X.med.length, X.med.length ? andel(inom, X.med.length) + ' av kategorierna' : 'ingen budget satt'], ['Budget', kr(X.g)], ['Utfall', kr(X.u), andel(X.u, X.g) + ' av budgeten'], ['Avvikelse', sg(X.u - X.g), X.u > X.g ? 'över budget' : 'under budget']]),
      del('Planerat mot faktiskt', tabell(['', 'Planerat', 'Faktiskt', 'Skillnad'], [['Inkomster, snitt mot faktiskt', kr(B.ink.snitt), kr(T.ink), sg(T.ink - B.ink.snitt)], ['Sparande', kr(B.spar), kr(T.spar), sg(T.spar - B.spar)], ['Utgifter med budget', kr(X.g), kr(X.u), sg(X.u - X.g)]]
        .concat(B.el ? [['El', kr(B.el.v), kr(B.elUtfall), sg(B.elUtfall - B.el.v)]] : [], [['Utgifter utan budget', '–', kr(X.o), '–'], tot(['Kvar efter allt', kr(plan), kr(fakt), sg(fakt - plan)])]), [1, 2, 3]), 'Plus på utgifter betyder mer än planerat.'),
      del('Kategorier med budget', tabell(['Kategori', 'Budget', 'Utfall', 'Avvikelse', 'Använt', 'Resultat'], X.med.map(function (x) { return [x.c, kr(x.grans), kr(x.utfall), sg(x.utfall - x.grans), andel(x.utfall, x.grans), x.utfall > x.grans ? 'Över' : 'Inom']; }), [1, 2, 3, 4]), 'Gränserna är de som är sparade nu.'),
      X.utan.length ? del('Kategorier utan budget', tabell(['Kategori', 'Utfall'], X.utan.map(function (x) { return [x.c, kr(x.utfall)]; }), [1])) : null]);
  }
  function rapKommande() {
    var r = R(), l = r.kommande(), k = K.mk(r.idag), dgr = r.paminn().days, v = {};
    function s(f) { return K.summa(l.filter(f), function (i) { return i.v; }); }
    var nu = s(function (i) { return K.mk(i.d) <= k; }), sen = s(function (i) { return K.mk(i.d) > k; });
    l.forEach(function (i) { var w = K.lang(i.d) + ', dag ' + (Math.floor((+i.d.slice(8) - 1) / 7) * 7 + 1) + ' och framåt'; v[w] = (v[w] || 0) + i.v; });
    return dok('Kommande betalningar', 'Beräknat från det som betalats varje månad, de närmaste ' + dgr + ' dagarna. En prognos, inte en räkning.', [
      kpi([['Resten av ' + K.manad(k), kr(nu)], ['Senare', kr(sen)], ['Totalt', kr(nu + sen), 'inom ' + dgr + ' dagar'], ['Ej sett än', String(l.filter(function (i) { return i.sen; }).length)]]),
      del('Att betala', tabell(['Datum', 'Namn', 'Kategori', 'Vem', 'Belopp', 'Status'], l.map(function (i) { return [i.d, i.x.co, i.x.cat, r.namn(i.x.p), r.ca(i.x, i.v), i.sen ? 'Ej sett än' : 'Väntas']; }), [4]), 'Ej sett än betyder att betalningen borde ha skett men inte syns i importerna.'),
      del('Per vecka', tabell(['Från', 'Summa'], Object.keys(v).map(function (x) { return [x, kr(v[x])]; }), [1]))]);
  }
  function rapKalender(k) {
    var r = R(), dag = {}, l = [], n = K.dagarI(k), t = el('table', 'pp-kal'), th = el('tr'), rad = el('tr'), forst = (new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1).getDay() + 6) % 7;
    r.ater().lista.forEach(function (x) { for (var i = 1; i <= 3; i++) { var d = K.plusManDatum(x.sista, i); if (K.mk(d) === k) { var o = { d: d, x: x, v: r.aterBel(x) }; (dag[+d.slice(8)] = dag[+d.slice(8)] || []).push(o); l.push(o); break; } } });
    ['Mån', 'Tis', 'Ons', 'Tors', 'Fre', 'Lör', 'Sön'].forEach(function (d) { th.appendChild(el('th', null, d)); }); t.appendChild(th);
    for (var i = 0; i < forst; i++) rad.appendChild(el('td'));
    for (var d = 1; d <= n; d++) {
      var td = el('td'), p = (dag[d] || []).sort(function (a, b) { return b.v - a.v; }); td.appendChild(el('b', null, String(d)));
      p.slice(0, 4).forEach(function (o) { td.appendChild(el('div', null, o.x.co.slice(0, 16) + ' ' + r.ca(o.x, o.v))); }); if (p.length > 4) td.appendChild(el('div', null, 'och ' + (p.length - 4) + ' till'));
      rad.appendChild(td); if ((forst + d) % 7 === 0) { t.appendChild(rad); rad = el('tr'); }
    }
    if (rad.children.length) { while (rad.children.length < 7) rad.appendChild(el('td')); t.appendChild(rad); }
    var s = K.summa(l, function (o) { return o.v; });
    return dok('Betalningskalender ' + K.lang(k), 'Beräknad från det som betalats tidigare månader. En prognos, inte en räkning.', [kpi([['Väntas dras', kr(s), l.length + ' betalningar'], ['Per dag', kr(s / n), 'i snitt']]), del('Kalender', t),
      del('Lista', tabell(['Datum', 'Namn', 'Belopp'], l.sort(function (a, b) { return a.d < b.d ? -1 : 1; }).map(function (o) { return [o.d, o.x.co, r.ca(o.x, o.v)]; }), [2]))]);
  }
  function rapAter() {
    var r = R(), l = r.ater().lista, fast = l.filter(function (x) { return x.fast && x.manad <= 1500; }), ovr = l.filter(function (x) { return fast.indexOf(x) < 0; });
    function s(a) { return K.summa(a, function (x) { return x.manad; }); }
    function tb(a) { return tabell(['Namn', 'Kategori', 'Vem', 'Per månad', 'Per år', 'Dras ca', 'Ändring'], a.map(function (x) { return [x.co, x.cat, r.namn(x.p), r.ca(x, x.manad), kr(x.ar), x.dag + ':e', Math.abs(x.andr) >= 0.05 ? (x.andr > 0 ? '+' : '−') + Math.abs(Math.round(x.andr * 100)) + ' %' : '–']; }), [3, 4, 6]); }
    return dok('Prenumerationer och återkommande kostnader', 'Kostnader som återkommit i minst 4 av de senaste 12 månaderna. Mat och restaurang ingår inte.', [
      kpi([['Fast belopp', kr(s(fast)), 'per månad, ' + kr(s(fast) * 12) + ' per år'], ['Övriga', kr(s(ovr)), 'per månad, ' + kr(s(ovr) * 12) + ' per år'], ['Totalt', kr(s(l)), 'per månad, ' + kr(s(l) * 12) + ' per år'], ['Antal', String(l.length)]]),
      del('Prenumerationer, fast belopp upp till 1 500 kr', tb(fast), 'Används alla fortfarande?'), del('Övriga återkommande kostnader', tb(ovr), 'Ändring jämför första och senaste månaden i perioden.')]);
  }
  function kontoMan(roll, n) { var k = R().gemKonto(roll); return tabell(['Månad', 'Insatt', 'Utgifter', 'Netto', 'Saldo vid slutet'], ((k && k.manader) || []).slice().sort(function (a, b) { return a.m < b.m ? 1 : -1; }).slice(0, n).map(function (m) { return [K.lang(m.m), kr(m.inn), kr(m.ut), sg(m.inn - m.ut), m.saldo == null ? '–' : kr(m.saldo)]; }), [1, 2, 3, 4]); }
  function allaKonton() { var S = state.d.sparande, ut = []; if (S && S.personer) S.personer.concat([S.gemensam]).filter(Boolean).forEach(function (p) { (p.konton || []).forEach(function (k) { ut.push({ k: k, vem: p.namn }); }); }); return ut.sort(function (a, b) { return b.k.v - a.k.v; }); }
  function rapKonton() {
    var r = R(), l = allaKonton(), v = ['ica', 'rak'].map(function (x) { return r.kontoLage(x); }).filter(Boolean), t = K.summa(l, function (x) { return x.k.v; });
    return dok('Kontoöversikt', 'Alla konton och de gemensamma kontona. Saldona är de senast kända.', [
      kpi([['Totalt', kr(t), l.length + ' konton']].concat(['ica', 'rak'].map(function (x) { var k = r.gemKonto(x), s = k && k.senast; return [k ? k.namn : 'Gemensamt', s && s.saldo != null ? kr(s.saldo) : '–', s ? 'per ' + s.d : 'ingen import']; }), [['Varningar', String(v.length)]])),
      del('Alla konton', tabell(['Konto', 'Ägare', 'Typ', 'Saldo', 'Per'], l.map(function (x) { return [x.k.n, x.vem, x.k.t, kr(x.k.v), x.k.per]; }), [3])), v.length ? del('Varningar', tabell(['Läge', ''], v.map(function (x) { return [x.titel, x.text]; }), [])) : null]
      .concat(['ica', 'rak'].map(function (x) { var k = r.gemKonto(x); return k ? del(k.namn + ', senaste månaderna', kontoMan(x, 6)) : null; })));
  }
  function rapMat() {
    var r = R(), F = r.flodeKonto(r.gemKonto('ica')), liv = {}, food = r.ext.food || 0; r.mat().forEach(function (x) { if (x.g === 'liv') liv[K.mk(x.d)] = (liv[K.mk(x.d)] || 0) + x.v; });
    function namn(x) { var k = r.gemKonto(x); return k ? k.namn : ''; }
    return dok('Matpengar och ' + (namn('ica') || 'matkontot'), 'Hur matpengarna används, och hur kontot för räkningar ligger till.', [
      kpi([['Insatt per månad', F ? kr(F.inn) : '–', F ? 'snitt ' + F.n + ' hela månader' : ''], ['Utgifter per månad', F ? kr(F.ut) : '–'], ['Netto per månad', F ? sg(F.netto) : '–', F ? (F.netto < -150 ? 'kontot sinar' : 'går ihop') : ''], ['Förslag matpengar', F ? kr(Math.ceil(F.ut / 100) * 100) : '–', food ? 'inställt: ' + kr(food) : 'avrundat uppåt']]),
      del((namn('ica') || 'Matkontot') + ' per månad', kontoMan('ica', 12)), del((namn('rak') || 'Räkningar') + ' per månad', kontoMan('rak', 12)),
      del('Livsmedel enligt kategorierna', tabell(['Månad', 'Livsmedel'], Object.keys(liv).sort().reverse().slice(0, 12).map(function (k) { return [K.lang(k), kr(liv[k])]; }), [1]), 'Alla livsmedelsköp, oavsett konto.')]);
  }
  function rapSpar() {
    var r = R(), l = allaKonton(), t = K.summa(l, function (x) { return x.k.v; }), S = state.d.sparande || {}, P = S.personer || [], mal = r.inst.mal || {};
    return dok('Sparande och förmögenhet', 'Saldo per konto, sparmål och insättningar. Siffrorna är de senast inlagda.', [
      kpi([['Totalt', kr(t), l.length + ' konton']].concat(P.concat(S.gemensam ? [{ namn: 'Gemensamt', totalt: K.summa(S.gemensam.konton || [], function (k) { return k.v; }) }] : []).map(function (p) { return [p.namn, kr(p.totalt)]; }))),
      del('Konton', tabell(['Konto', 'Ägare', 'Typ', 'Saldo', 'Andel', 'Per'], l.map(function (x) { return [x.k.n, x.vem, x.k.t, kr(x.k.v), andel(x.k.v, t), x.k.per]; }), [3, 4])),
      P.some(function (p) { return mal[p.id] && mal[p.id].kr; }) ? del('Sparmål', tabell(['', 'Mål', 'Nu', 'Hur långt', 'Måldatum'], P.filter(function (p) { return mal[p.id] && mal[p.id].kr; }).map(function (p) { return [p.namn, kr(mal[p.id].kr), kr(p.totalt), andel(p.totalt, mal[p.id].kr), mal[p.id].datum || '–']; }), [1, 2, 3])) : null]
      .concat(l.filter(function (x) { return (x.k.manader || []).length && x.vem !== 'Gemensamt'; }).map(function (x) { return del(x.k.n + ', insatt och uttag', tabell(['Månad', 'Insatt', 'Uttag', 'Netto'], x.k.manader.slice(-12).reverse().map(function (m) { return [K.lang(m.m), kr(m.inn), kr(m.ut), sg(m.inn - m.ut)]; }), [1, 2, 3])); }),
        P.filter(function (p) { return p.avanza; }).map(function (p) { return del('Avanza år för år, ' + p.namn, tabell(['År', 'Nysparande', 'Ränta minus skatt', 'Total ökning'], p.avanza.ar.slice().reverse().map(function (a) { return [a.ar, kr(a.nytt), kr(a.netto), kr(a.nytt + a.netto)]; }), [1, 2, 3])); })));
  }
  function rapAr(y) {
    var T = summor(function (x) { return x.d.slice(0, 4) === y; }), fj = String(+y - 1), F = summor(function (x) { return x.d.slice(0, 4) === fj; }), ms = [], i, m;
    for (i = 1; i <= 12; i++) { m = manad(y + '-' + ('0' + i).slice(-2)); if (m.ink || m.utg || m.spar) ms.push([y + '-' + ('0' + i).slice(-2), m]); }
    return dok('Årssammanfattning ' + y, 'Hela hushållet. Överföringar mellan er räknas inte. Jämfört med ' + fj + '.', [
      kpi([['Inkomster', kr(T.ink), andring(T.ink, F.ink) + ' mot ' + fj], ['Utgifter', kr(T.utg), andring(T.utg, F.utg) + ' mot ' + fj], ['Sparat', kr(T.spar), andring(T.spar, F.spar) + ' mot ' + fj], ['Resultat', kr(T.netto), ms.length ? 'snitt ' + kr(T.netto / ms.length) + ' per månad' : '']]),
      del('Per månad', tabell(['Månad', 'Inkomster', 'Utgifter', 'Sparat', 'Resultat'], ms.map(function (x) { return [K.lang(x[0]), kr(x[1].ink), kr(x[1].utg), kr(x[1].spar), sg(x[1].netto)]; }).concat([tot(['Totalt', kr(T.ink), kr(T.utg), kr(T.spar), sg(T.netto)])]), [1, 2, 3, 4])),
      del('Utgifter per kategori', tabell(['Kategori', 'Belopp', 'Andel', 'Per månad', 'Mot ' + fj], ordna(T.kat).slice(0, 15).map(function (c) { return [c, kr(T.kat[c]), andel(T.kat[c], T.utg), kr(T.kat[c] / Math.max(1, ms.length)), F.kat[c] ? andring(T.kat[c], F.kat[c]) : 'ny']; }), [1, 2, 3, 4])),
      del('Största utgifterna', tabell(STORST, storst(R().utg().filter(function (x) { return x.d.slice(0, 4) === y; }), 10), [4]))]);
  }
  function rapKategori(c, y) {
    var l = R().utg().filter(function (x) { return x.cat === c && x.d.slice(0, 4) === y; }), t = K.summa(l, function (x) { return x.v; }), M = {}, F = {};
    l.forEach(function (x) { var m = M[K.mk(x.d)] || (M[K.mk(x.d)] = { s: 0, n: 0 }); m.s += x.v; m.n++; F[x.co] = (F[x.co] || 0) + x.v; }); var ms = Object.keys(M).sort();
    return dok(c + ' ' + y, 'Alla utgifter i kategorin under året, hela hushållet.', [
      kpi([['Totalt', kr(t), l.length + ' köp'], ['Snitt per månad', ms.length ? kr(t / ms.length) : '–', ms.length + ' månader med köp'], ['Snitt per köp', l.length ? kr(t / l.length) : '–'], ['Största köp', kr(l.reduce(function (a, x) { return Math.max(a, x.v); }, 0))]]),
      del('Per månad', tabell(['Månad', 'Summa', 'Antal'], ms.map(function (k) { return [K.lang(k), kr(M[k].s), M[k].n]; }), [1, 2])), del('Största mottagare', tabell(['Företag', 'Summa', 'Andel'], ordna(F).slice(0, 10).map(function (f) { return [f, kr(F[f]), andel(F[f], t)]; }), [1, 2])),
      del('Största köpen', tabell(STORST, storst(l, 12), [4]))]);
  }
  /** Underlag för en persons deklaration. Mönstren är desamma som i gamla sidan. */
  function rapDeklaration(pid, y) {
    var r = R(), l = r.alla().filter(function (x) { return x.p === pid && x.d.slice(0, 4) === y; }).sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; }), namn = r.namn(pid);
    function t(x) { return x.r[1] + ' ' + x.co; } function s(a) { return K.summa(a, function (x) { return x.v; }); } function f(a, rx) { return a.filter(function (x) { return rx.test(t(x)); }); }
    function vad(x) { return x.co && x.co !== 'Övriga inköp' && x.co !== '(okänd)' ? x.co : String(x.r[1] || 'Okänd').replace(/\s+/g, ' ').slice(0, 40); }
    function rader(a, n) { return tabell(['Datum', 'Text', 'Belopp'], a.slice(0, n).map(function (x) { return [x.d, (vad(x) === x.co ? x.co + ', ' : '') + String(x.r[1]).slice(0, 60), kr(x.a)]; }), [2]); }
    function grupp(a, n, summa) { var g = {}; a.forEach(function (x) { var o = g[vad(x)] || (g[vad(x)] = { s: 0, n: 0 }); o.s += x.v; o.n++; }); return tabell(['Namn', 'Antal', 'Summa'], Object.keys(g).sort(function (p, q) { return g[q].s - g[p].s; }).slice(0, n).map(function (k) { return [k, g[k].n, kr(g[k].s)]; }).concat(summa ? [tot(['Totalt', a.length, kr(s(a))])] : []), [1, 2]); }
    var ink = l.filter(function (x) { return x.typ === 'Inkomst' && !x.bort; }), utg = l.filter(function (x) { return x.typ === 'Utgift' && !x.bort; }), spar = l.filter(function (x) { return x.typ === 'Sparande' && !x.bort; }), ranta = f(ink, /ränta/i);
    var sk = ((state.d.skatt || {}).personer || []).filter(function (p) { return p.id === pid; })[0], Y = sk && sk.ar[y], av = 0, avs = 0; if (Y) Object.keys(Y.konton).forEach(function (k) { av += Y.konton[k].ranta; avs += Math.abs(Y.konton[k].skatt); });
    var lan = utg.filter(function (x) { return x.cat === 'Avbetalningar' || /räntekostnad|ränta\b|amortering|bolån|hypotek|\blån\b|lånebetalning/i.test(t(x)); });
    var resor = utg.filter(function (x) { return /transport|resor|kollektiv|drivmedel|bensin|diesel|bil/i.test(x.cat) || /\bSL\b|\bSJ\b|västtrafik|skånetrafiken|\bUL\b|storstockholms|okq8|circle ?k|preem|\bshell\b|\bingo\b|\bst1\b|tanka|parkering/i.test(t(x)); });
    var rot = f(utg, /städ|hemstäd|\brut\b|\brot\b|snickar|elektriker|rörmokare|\bvvs\b|målare|hantverk|byggfirma|trädgårds|flyttfirma|flytthjälp|reparation/i);
    var ovr = ink.filter(function (x) { return x.v >= 200 && !/l[öo]n|arbetsgivare|pension|försäkringskassan|csn|skatteverket|a-?kassa|ersättning|ränta/i.test(t(x)); }).sort(function (a, b) { return b.v - a.v; });
    var konton = ((state.d.sparande || {}).personer || []).filter(function (p) { return p.id === pid; })[0];
    // Avanzas ränta kan också synas som rader i samma import. Finns Avanzas egna siffror räknas bara de, plus bankens när personen saknar Avanza.
    return dok('Inför deklarationen ' + y + ', ' + namn, 'Underlag från transaktionerna. Det är inget skatteråd. Jämför alltid med Skatteverkets förifyllda deklaration.', [
      kpi([['Inkomster', kr(s(ink)), ink.length + ' poster'], ['Ränteintäkter', kr(Y ? av : s(ranta)), Y ? 'från Avanza' : 'från transaktionerna'], ['Skatt på ränta', Y ? kr(avs) : '–', 'preliminärskatt'], ['Lån och ränta', kr(s(lan)), lan.length + ' poster']]),
      del('Inkomster per källa', grupp(ink, 25, true), 'Lön, pension och ersättningar är oftast förifyllda. Använd listan som kontroll.'),
      del('Övriga insättningar att kontrollera', rader(ovr, 25), 'Försäljning av prylar, återbetalningar och Swish från andra. Vinst när man säljer privata saker kan vara skattepliktig.'),
      del('Skatteverket', rader(f(l, /skatteverket|skattekonto/i), 30), 'Återbäring är plus, inbetalning eller restskatt är minus.'),
      Y ? del('Avanza per konto', tabell(['Konto', 'Insättningar', 'Uttag', 'Ränta', 'Skatt på ränta', 'Resultat sälj'], Object.keys(Y.konton).sort().map(function (k) { var a = Y.konton[k]; return [k, kr(a.inn), kr(a.ut), kr(a.ranta), kr(Math.abs(a.skatt)), a.res ? sg(a.res) : '–']; }), [1, 2, 3, 4, 5]), 'Banken lämnar kontrolluppgift, så siffrorna är till för kontroll.') : del('Avanza', not('Inga Avanza-transaktioner för ' + y + '.')),
      Y ? del('Avanza, alla transaktionstyper', tabell(['Typ', 'Antal', 'Summa'], Object.keys(Y.typer).sort(function (a, b) { return Math.abs(Y.typer[b].s) - Math.abs(Y.typer[a].s); }).slice(0, 14).map(function (k) { return [k, Y.typer[k].n, sg(Y.typer[k].s)]; }), [1, 2])) : null,
      del('Ränta på bankkonton', rader(ranta, 30)), del('Sparande under året', tabell(['', 'Belopp'], [['Överfört till sparande', kr(s(spar))], ['Antal överföringar', spar.length]], [1])),
      del('Konton och värden', tabell(['Konto', 'Typ', 'Värde', 'Per'], ((konton && konton.konton) || []).map(function (k) { return [k.n, k.t, kr(k.v), k.per]; }), [2]), 'De senast kända saldona, inte värdet vid årsskiftet. För ISK och kapitalförsäkring behövs bankens kapitalunderlag.'),
      del('Lån och räntekostnader', grupp(lan, 40), 'Räntekostnader kan ge skattereduktion. Kontrollera mot bankens uppgift.'), del('Resor, underlag för reseavdrag', grupp(resor, 15, true), 'Avdraget gäller resor till och från jobbet över en viss gräns och kräver avstånd och tid.'),
      del('Möjliga ROT- och RUT-tjänster', rader(rot, 30), 'Reduktionen görs oftast direkt på fakturan.')]);
  }

  /* ---------- vyn Utskrifter ---------- */
  var VAL = {};
  function vyUtskrifter() {
    var r = R(), nu = K.mk(r.idag), utg = r.utg(), man = {}, ar = {}, kat = {}; if (!utg.length) return;
    utg.forEach(function (x) { man[K.mk(x.d)] = 1; ar[x.d.slice(0, 4)] = 1; kat[x.cat] = (kat[x.cat] || 0) + x.v; });
    man = Object.keys(man).sort().reverse().slice(0, 24); ar = Object.keys(ar).sort().reverse();
    function m(l) { return l.map(function (k) { return [k, K.lang(k)]; }); } function a(l) { return l.map(function (x) { return [x, x]; }); }
    var senaste = man.length > 1 && man[0] === nu ? man[1] : man[0], fram = [nu, 1, 2, 3].map(function (x, i) { return i ? K.plusM(nu, i) : nu; }), bud = [K.plusM(nu, 2), K.plusM(nu, 1), nu].concat(man.filter(function (k) { return k < nu; }));
    function rad(id, titel, text, val, fn) {
      var h = el('div', 'eq-rad'), t = el('div'), v = el('div', 'calc'), e = val.map(function (x, i) { var s = D.valj(x[1], VAL[id + i] || x[2]); s.setAttribute('aria-label', x[0]); s.addEventListener('change', function () { VAL[id + i] = s.value; }); v.appendChild(s); return s; });
      t.append(el('b', null, titel), el('p', 'dov small', text)); v.appendChild(D.knapp('Visa', function () { try { visa(fn.apply(null, e.map(function (s) { return s.value; }))); } catch (x) { C.meddela(x.message); } })); h.append(t, v); return h;
    }
    D.lagg('eq-man', [rad('m', 'Månadsrapport', 'Inkomster, utgifter, sparande, kategorier, största köpen och mat.', [['Månad', m(man), senaste]], rapManad), rad('b', 'Budgetuppföljning', 'Förbrukat mot budget per kategori.', [['Månad', m(bud), nu]], rapBudget), rad('u', 'Budget mot utfall', 'Hur väl budgeten stämde. Bäst när månaden är slut.', [['Månad', m(man), senaste]], rapUtfall)]);
    D.lagg('eq-bet', [rad('k', 'Kommande betalningar', 'Det som väntas dras de närmaste dagarna.', [], rapKommande), rad('c', 'Betalningskalender', 'Månaden med allt som väntas dras, att sätta på kylskåpet.', [['Månad', m(fram), nu]], rapKalender), rad('p', 'Prenumerationer och återkommande', 'Allt som dras återkommande, per månad och år.', [], rapAter)]);
    D.lagg('eq-konto', [rad('o', 'Kontoöversikt', 'Alla konton, saldon, in och ut per månad och varningar.', [], rapKonton), rad('f', 'Matpengar', 'Insatt mot köpt per månad, och kontot för räkningar.', [], rapMat), rad('s', 'Sparande och förmögenhet', 'Saldo per konto, sparmål och insättningar.', [], rapSpar)]);
    D.lagg('eq-ar', [rad('a', 'Årssammanfattning', 'Året månad för månad, jämfört med förra året.', [['År', a(ar), ar[0]]], rapAr), rad('g', 'Kategorirapport', 'En kategori under ett år, med mottagare och största köpen.', [['Kategori', a(ordna(kat)), ordna(kat)[0]], ['År', a(ar), ar[0]]], rapKategori)]
      .concat(r.personer.map(function (p) { return rad('d' + p.id, 'Inför deklarationen: ' + p.namn, 'Inkomster, ränta, Skatteverket, sparande, lån, resor och ROT/RUT.', [['År', a(ar), ar[0]]], function (y) { return rapDeklaration(p.id, y); }); })));
  }

  window.HubEkoSkriv = {
    dok: dok, del: del, tabell: tabell, kpi: kpi, not: not, tot: tot, staplar: staplar, visa: visa,
    rapporter: { manad: rapManad, budget: rapBudget, utfall: rapUtfall, kommande: rapKommande, kalender: rapKalender, ater: rapAter, konton: rapKonton, mat: rapMat, spar: rapSpar, ar: rapAr, kategori: rapKategori, deklaration: rapDeklaration },
    rita: function (vy) { if (vy === 'eq' && V.redo()) vyUtskrifter(); },
    start: function (c) { C = c; state = c.state; document.addEventListener('keydown', function (e) { if (e.key === 'Escape') stang(); }); }
  };
})();
