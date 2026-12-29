/* Savidden Hub – uträkningarna i Ekonomi som gamla ekonomisidan hade och hubben saknade (Niklas 2026-12-29: "Allt som saknas").
 * Bara räkning: inget hämtas, ritas eller sparas här, så att allt går att prova utan webbläsare.
 *
 *   var R = HubEkoRakna.skapa({ trans, inst, sparande, konton, elrakning, idag });
 *
 * trans/inst/sparande/konton = svaren på ekoTransaktioner, ekoInstallningar, ekoSparande och ekoKonton. Det som inte hunnit
 * hämtas får saknas. Reglerna och gränserna är desamma som i gamla sidan. Personerna heter det de heter i svaren. */
(function (rot) {
  'use strict';
  var MAN = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  var MANL = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
  var NF = {};
  function nf(d) { return NF[d] || (NF[d] = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: d, maximumFractionDigits: d })); }
  function kr(v, d) { return v == null || isNaN(v) ? '–' : nf(d || 0).format(d ? v : Math.round(v) || 0) + ' kr'; }
  function p2(n) { return ('0' + n).slice(-2); }
  function mk(d) { return d.slice(0, 7); }
  function plusM(k, n) { var y = +k.slice(0, 4), m = +k.slice(5, 7) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + p2(m + 1); }
  function kort(k) { return MAN[+k.slice(5, 7) - 1] + ' ' + k.slice(2, 4); }
  function lang(k) { return MANL[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4); }
  function manad(k) { return MANL[+k.slice(5, 7) - 1]; }
  function dagNamn(d) { return +d.slice(8, 10) + ' ' + MAN[+d.slice(5, 7) - 1]; }
  function dagarI(k) { return new Date(+k.slice(0, 4), +k.slice(5, 7), 0).getDate(); }
  function plusDagar(d, n) { var t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() + n); return t.getFullYear() + '-' + p2(t.getMonth() + 1) + '-' + p2(t.getDate()); }
  function plusManDatum(d, n) { var k = plusM(mk(d), n); return k + '-' + p2(Math.min(+d.slice(8, 10), dagarI(k))); }
  function dagar(a, b) { return Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 864e5); }
  function median(a) { if (!a.length) return 0; var b = a.slice().sort(function (x, y) { return x - y; }), m = Math.floor(b.length / 2); return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; }
  function summa(a, f) { return a.reduce(function (s, x) { return s + (f ? f(x) : x); }, 0); }
  function snitt(a) { return a.length ? summa(a) / a.length : 0; }
  function pct(v, d) { return nf(d || 0).format(v * 100) + ' %'; }
  function teckenKr(v) { return (v < 0 ? '−' : '+') + kr(Math.abs(v)); }
  function pagar(k, senast) { return !!senast && k === mk(senast) && +senast.slice(8, 10) < 27; }

  // Kategorier utan tips: pengar som flyttas eller inte säger något om vanor
  var UTANTIPS = { 'Intern överföring': 1, Skatt: 1, 'Överföringar till andra': 1, 'Insättningar': 1, 'Privat & Swish': 1, 'Övrigt': 1, Sparande: 1 };
  var INTE_SKENA = ['Privat & Swish', 'Övrigt', 'Skatt', 'Överföringar till andra', 'Intern överföring', 'Insättningar'];
  var INTE_ATER = { Livsmedel: 1, Restaurang: 1, 'Café & Mys': 1, Alkohol: 1 };
  var NOJE = /restaurang|caf[eé]|alkohol|n[öo]je|shopping|kl[äa]der|snabbmat|take.?away|godis|spel|hobby|fika|bar\b|uteliv|mys/i;
  var BEKR = '✓ Bekräftad inkomst';
  var MAT = { liv: 'Livsmedel', rest: 'Restaurang', snabb: 'Snabbmat', cafe: 'Café & Mys', alk: 'Alkohol' };
  function bekraftad(not) { return String(not || '').indexOf(BEKR) === 0; }
  function utanBekr(not) { return String(not || '').replace(BEKR, '').replace(/^[\s.·-]+/, '').trim(); }
  function medBekr(not, ja) { return ja ? BEKR + (not ? ' ' + not : '') : not; }
  function arEl(r) { return /tibber|vattenfall/i.test((r.co || '') + ' ' + (r.desc || '')); }

  function skapa(X) {
    var minne = {}, idag = X.idag, trans = X.trans || { personer: [], gemensam: [] }, inst = X.inst || {}, ext = inst.ext || {}, B = inst.budget || {};
    var personer = trans.personer.map(function (p) { return { id: p.id, namn: p.namn }; }), vem = personer.concat([{ id: 'gem', namn: 'Gemensamt' }]);
    function en(nyckel, fn) { return function () { return nyckel in minne ? minne[nyckel] : (minne[nyckel] = fn()); }; }
    function namn(id) { if (id === 'båda') return 'Båda'; var p = vem.filter(function (x) { return x.id === id; })[0]; return p ? p.namn : id; }

    /* ---------- rader ---------- */
    var alla = en('alla', function () {
      var ut = [];
      trans.personer.concat([{ id: 'gem', namn: 'Gemensamt', rader: trans.gemensam }]).forEach(function (p) {
        p.rader.forEach(function (r) {
          ut.push({ d: r[0], p: p.id, pn: p.namn, co: r[2] || '(okänd)', cat: r[3] || '-', typ: r[4], a: r[5], v: Math.abs(r[5]), desc: r[7] || r[1] || '', not: r[8] || '', bort: !!r[10], kalla: r[11] || '', r: r });
        });
      });
      return ut;
    });
    function flode(typ) { return en('flode' + typ, function () { return alla().filter(function (x) { return x.typ === typ && !x.bort; }); })(); }
    function utg() { return flode('Utgift'); }
    function ink() { return flode('Inkomst'); }
    function sist(rader) { return rader.reduce(function (a, x) { return x.d > a ? x.d : a; }, ''); }

    /* ---------- månader (gamla sidans analyse) ---------- */
    var analys = en('analys', function () {
      var a = alla(); if (!a.length) return null;
      var mx = sist(a), mn = a.reduce(function (m, x) { return x.d < m ? x.d : m; }, '9999'), M = {};
      function g(k) { return M[k] || (M[k] = { ink: 0, utg: 0, spar: 0, kat: {} }); }
      a.forEach(function (x) {
        if (x.bort && (x.typ === 'Utgift' || x.typ === 'Inkomst')) return;
        var m = g(mk(x.d));
        if (x.typ === 'Utgift') { m.utg += x.v; m.kat[x.cat] = (m.kat[x.cat] || 0) + x.v; }
        else if (x.typ === 'Inkomst') m.ink += x.a;
        else if (x.typ === 'Sparande') m.spar += x.v;
      });
      var nu = mk(mx), forst = mk(mn), fran = plusM(nu, -12), klara = [];
      if (fran < forst) fran = forst;
      for (var k = fran; k < nu; k = plusM(k, 1)) { klara.push(k); g(k); }
      g(nu);
      return { M: M, g: g, nu: nu, klara: klara, senast: mx, forst: forst };
    });
    function manSumma(k, typ) { return summa(flode(typ).filter(function (x) { return mk(x.d) === k; }), function (x) { return typ === 'Inkomst' ? x.a : x.v; }); }
    /** Hur stor del av inkomsterna var och en står för, senaste 12 månaderna: { id: 0–1 }. */
    var andelar = en('andelar', function () {
      var s = trans.personer.reduce(function (a, p) { return p.rader.reduce(function (m, r) { return r[0] > m ? r[0] : m; }, a); }, ''), I = {}, tot = 0, ut = {};
      if (s) {
        var fran = plusM(mk(s), -11) + '-01';
        trans.personer.forEach(function (p) { I[p.id] = summa(p.rader.filter(function (r) { return r[4] === 'Inkomst' && !r[10] && r[0] >= fran && r[5] > 0; }), function (r) { return r[5]; }); tot += I[p.id]; });
      }
      personer.forEach(function (p) { ut[p.id] = tot > 0 ? I[p.id] / tot : 1 / personer.length; });
      return ut;
    });

    /* ---------- tips ur månaderna ---------- */
    var tips = en('tips', function () {
      var A = analys(); if (!A) return [];
      var kats = {}, varn = [], bra = [], info = [], n = A.klara.length;
      A.klara.forEach(function (k) { Object.keys(A.M[k].kat).forEach(function (c) { kats[c] = 1; }); });
      function serie(c) { return A.klara.slice(-6).map(function (k) { return A.M[k].kat[c] || 0; }).reverse(); }
      Object.keys(kats).forEach(function (c) {
        if (UTANTIPS[c] || n < 4) return;
        var s = serie(c), v1 = s[0] || 0, v2 = s[1] || 0, v3 = s[2] || 0, a3 = (v1 + v2 + v3) / 3, f3 = ((s[3] || 0) + (s[4] || 0) + (s[5] || 0)) / 3, fore = n >= 6;
        var vag = nf(0).format(v3) + ' → ' + nf(0).format(v2) + ' → ' + kr(v1);
        function sn(tecken) { return 'Ni la i snitt ' + kr(a3) + ' i månaden de senaste 3 månaderna mot ' + kr(f3) + ' månaderna innan (' + tecken + Math.abs(Math.round((a3 / f3 - 1) * 100)) + ' %).'; }
        if (v1 > v2 && v2 > v3 && v1 >= 300 && v1 >= v3 * 1.3) varn.push({ w: v1 - v3, titel: c + ' är på väg upp', text: 'Kostnaden har ökat två månader i rad (' + vag + '). Det kan vara värt att se över här.' });
        else if (fore && f3 >= 300 && a3 >= f3 * 1.25 && a3 - f3 >= 300) varn.push({ w: (a3 - f3) * 1.5, titel: c + ' är på väg upp', text: sn('+') });
        else if (v1 < v2 && v2 < v3 && v3 >= 300 && v1 <= v3 * 0.85) bra.push({ w: v3 - v1, titel: 'Bra jobbat med ' + c, text: 'Kostnaden har minskat två månader i rad (' + vag + ').' });
        else if (fore && f3 >= 300 && a3 <= f3 * 0.75 && f3 - a3 >= 300) bra.push({ w: (f3 - a3) * 1.5, titel: 'Bra jobbat med ' + c, text: sn('−') });
      });
      function tung(a, b) { return b.w - a.w; }
      var ut = varn.sort(tung).slice(0, 4).map(function (x) { return { k: 'warn', titel: x.titel, text: x.text }; }).concat(bra.sort(tung).slice(0, 3).map(function (x) { return { k: 'good', titel: x.titel, text: x.text }; }));
      var back = A.klara.filter(function (k) { return A.M[k].ink - A.M[k].utg < 0; }).length;
      if (n >= 3) info.push(back >= n / 2 ? { k: 'warn', titel: 'Utgifterna har oftast varit större än inkomsterna', text: 'I ' + back + ' av de senaste ' + n + ' månaderna gick ni back.' }
        : { k: '', titel: 'I plus de flesta månader', text: 'Inkomsterna översteg utgifterna i ' + (n - back) + ' av de senaste ' + n + ' månaderna.' });
      var ab = summa(['Streaming Tjänster', 'Abonnemang & Digitalt', 'Telefon & Internet'], function (c) { var s = serie(c); return ((s[0] || 0) + (s[1] || 0) + (s[2] || 0)) / 3; });
      if (ab > 0) info.push({ k: '', abonnemang: true, titel: 'Streaming, abonnemang och telefon', text: 'Det kostar ungefär ' + kr(ab) + ' i månaden (' + kr(ab * 12) + ' per år) enligt de senaste 3 månaderna. Se över vad ni faktiskt använder.' });
      if (n) {
        var dyr = A.klara.reduce(function (b, k) { return A.M[k].utg > A.M[b].utg ? k : b; }, A.klara[0]);
        info.push({ k: '', titel: 'Dyraste månaden: ' + lang(dyr), text: 'Utgifterna landade på ' + kr(A.M[dyr].utg) + ', mot ett snitt på ' + kr(summa(A.klara, function (k) { return A.M[k].utg; }) / n) + '.' });
      }
      return ut.concat(info);
    });

    /* ---------- återkommande kostnader ---------- */
    var ater = en('ater', function () {
      var rader = utg(), senast = sist(rader); if (!senast) return { lista: [], senast: '' };
      var nu = mk(senast), fran = plusM(nu, -11), G = {}, lista = [], norec = ext.norec || {};
      rader.forEach(function (r) {
        var k = r.co.toLowerCase();
        if (INTE_ATER[r.cat] || r.co === '(okänd)' || /^swish/i.test(r.co) || mk(r.d) < fran || norec[k]) return;
        (G[k] = G[k] || { co: r.co, rader: [] }).rader.push(r);
      });
      Object.keys(G).forEach(function (k) {
        var g = G[k], M = {}, kat = {}, ps = {};
        g.rader.forEach(function (r) { M[mk(r.d)] = (M[mk(r.d)] || 0) + r.v; kat[r.cat] = (kat[r.cat] || 0) + 1; ps[r.p] = (ps[r.p] || 0) + 1; });
        var ms = Object.keys(M).sort(); if (ms.length < 4 || g.rader.length / ms.length > 2.2) return;
        var sista = sist(g.rader); if (dagar(sista, senast) > 62) return;
        if (ms.filter(function (m) { return m >= plusM(nu, -3); }).length < 2) return;
        var s = ms.map(function (m) { return M[m]; }), med = median(s), fast = med > 0 && (Math.max.apply(null, s) - Math.min.apply(null, s)) / med < 0.04, per = fast ? med : snitt(s);
        function mest(o) { return Object.keys(o).sort(function (a, b) { return o[b] - o[a]; })[0]; }
        lista.push({ co: g.co, cat: mest(kat), p: Object.keys(ps).length > 1 ? 'båda' : mest(ps), n: ms.length, manad: per, ar: per * 12, fast: fast, sista: sista, sistBel: M[mk(sista)],
          dag: Math.round(median(g.rader.map(function (r) { return +r.d.slice(8, 10); }))), forst: s[0], nu: s[s.length - 1], andr: s[0] > 0 ? (s[s.length - 1] - s[0]) / s[0] : 0 });
      });
      lista.sort(function (a, b) { return b.ar - a.ar; });
      return { lista: lista, senast: senast };
    });
    function aterBel(x) { return x.fast ? x.sistBel : x.manad; }
    function ca(x, v) { return (x.fast ? '' : 'ca ') + kr(v); }
    function paminn() { var r = ext.remind || {}; return { late: +r.late || 0, days: +r.days || 35 }; }
    var kommande = en('kommande', function () {
      var P = paminn(), slut = plusDagar(idag, P.days), grans = plusDagar(idag, -P.late);
      return ater().lista.map(function (x) { var d = plusManDatum(x.sista, 1); return { x: x, d: d, sen: d < grans, v: aterBel(x) }; })
        .filter(function (i) { return i.d <= slut; }).sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
    });
    var kommandeTips = en('kommandeTips', function () {
      var ut = kommande().filter(function (i) { return i.sen; }).map(function (i) {
        return { k: 'warn', titel: i.x.co + ' syns inte än', text: 'Brukar dras runt den ' + i.x.dag + ':e och väntades ' + dagNamn(i.d) + ' (' + kr(i.v) + '). Importera senaste kontoutdraget eller kolla om det slutat dras.' };
      });
      ater().lista.filter(function (x) { return x.n >= 3 && Math.abs(x.andr) >= 0.05 && Math.abs(x.nu - x.forst) >= 20; })
        .sort(function (a, b) { return Math.abs(b.nu - b.forst) - Math.abs(a.nu - a.forst); }).slice(0, 6).forEach(function (x) {
          var upp = x.andr > 0;
          ut.push({ k: upp ? 'warn' : 'good', titel: x.co + (upp ? ' har blivit dyrare' : ' har blivit billigare'), text: 'Från ' + kr(x.forst) + ' till ' + kr(x.nu) + ' per månad (' + (upp ? '+' : '−') + Math.abs(Math.round(x.andr * 100)) + ' %), ungefär ' +
            kr(Math.abs(x.nu - x.forst) * 12) + (upp ? ' mer' : ' mindre') + ' per år.' });
        });
      return ut;
    });

    /* ---------- el ur betalningarna ---------- */
    // En betalning de första dagarna i månaden (dragningen den 26:e som hamnat efter en helg) räknas till månaden före
    var elRader = en('el', function () {
      return utg().filter(arEl).map(function (r) { return { d: r.d, m: +r.d.slice(8, 10) <= 5 ? plusM(mk(r.d), -1) : mk(r.d), co: /tibber/i.test(r.co + ' ' + r.desc + ' ' + r.r[1]) ? 'Tibber' : 'Vattenfall', v: r.v, desc: r.desc, p: r.p, pn: r.pn, cat: r.cat, r: r.r }; });
    });
    function elSumma(rader) {
      var M = {}, Y = {};
      rader.forEach(function (r) {
        var m = M[r.m] || (M[r.m] = { Tibber: 0, Vattenfall: 0, tot: 0 }), y = r.m.slice(0, 4), o = Y[y] || (Y[y] = { Tibber: 0, Vattenfall: 0, tot: 0, man: {} });
        m[r.co] += r.v; m.tot += r.v; o[r.co] += r.v; o.tot += r.v; o.man[r.m] = 1;
      });
      return { M: M, Y: Y, man: Object.keys(M).sort() };
    }
    var elAlla = en('elAlla', function () { return elSumma(elRader()); });
    function elHel(k) { var o = elAlla().M[k]; return !!o && o.Tibber > 0 && o.Vattenfall > 0; }
    /** Hur mycket mer eller mindre än samma månader året före: { text, v }. rader = [{ m, v }]. */
    function arsJmf(rader, y, man) {
      var fj = String(+y - 1), ms = Object.keys(man).length, fore = summa(rader.filter(function (r) { return r.m.slice(0, 4) === fj && man[y + r.m.slice(4)]; }), function (r) { return r.v; });
      var foreMan = {}; rader.forEach(function (r) { if (r.m.slice(0, 4) === fj && man[y + r.m.slice(4)]) foreMan[r.m] = 1; });
      if (!fore || Object.keys(foreMan).length < ms) return { text: '–', v: 0 };   // året före saknar månader: går inte att jämföra
      var p = (summa(rader.filter(function (r) { return r.m.slice(0, 4) === y; }), function (r) { return r.v; }) - fore) / fore;
      return { text: (Math.abs(p) < 0.005 ? '' : p > 0 ? '+' : '−') + Math.abs(Math.round(p * 100)) + ' %' + (ms < 12 ? ' (samma ' + ms + ' mån)' : ''), v: p };
    }
    /** Senaste månaden mot förra, mot fjolåret, 12 mot 12 och dyrast/billigast. ks = hela månader i ordning, t(k) = summan. */
    function manTips(ks, t, vad) {
      var ut = []; if (ks.length < 2) return ut;
      var nu = ks[ks.length - 1], fo = ks[ks.length - 2], d = t(nu) - t(fo), lov = plusM(nu, -12);
      function proc(a, b) { return b ? Math.abs(Math.round(a / b * 100)) + ' %' : ''; }
      ut.push({ k: d > t(fo) * 0.1 ? 'warn' : d < -t(fo) * 0.1 ? 'good' : '', titel: lang(nu) + ': ' + kr(t(nu)), text: (d >= 0 ? 'Upp ' : 'Ner ') + kr(Math.abs(d)) + ' (' + proc(d, t(fo)) + ') jämfört med ' + lang(fo) + '.' });
      if (t(lov) > 0) { var d2 = t(nu) - t(lov), q = d2 / t(lov); ut.push({ k: q > 0.1 ? 'warn' : q < -0.1 ? 'good' : '', titel: 'Jämfört med samma månad förra året', text: lang(lov) + ': ' + kr(t(lov)) + '. Nu är det ' + (d2 >= 0 ? 'upp ' : 'ner ') + kr(Math.abs(d2)) + ' (' + proc(d2, t(lov)) + ').' }); }
      if (vad === 'el') {
        var rad = 1, rikt = 0;
        for (var i = ks.length - 1; i > 0; i--) { var s = Math.sign(t(ks[i]) - t(ks[i - 1])); if (!s) break; if (!rikt) rikt = s; if (s !== rikt) break; rad++; }
        if (rad >= 3) ut.push({ k: rikt > 0 ? 'warn' : 'good', titel: 'Elräkningen har gått ' + (rikt > 0 ? 'upp ' : 'ner ') + (rad - 1) + ' månader i rad', text: 'Från ' + kr(t(ks[ks.length - rad])) + ' i ' + lang(ks[ks.length - rad]) + ' till ' + kr(t(nu)) + ' nu.' });
      }
      if (ks.length >= 24) { var a = summa(ks.slice(-12), t), b = summa(ks.slice(-24, -12), t), p3 = b ? (a - b) / b : 0; ut.push({ k: p3 > 0.05 ? 'warn' : p3 < -0.05 ? 'good' : '', titel: 'Senaste 12 månaderna: ' + kr(a), text: 'Föregående 12 månader: ' + kr(b) + '. ' + (p3 >= 0 ? 'Upp ' : 'Ner ') + Math.abs(Math.round(p3 * 100)) + ' %.' }); }
      return ut;
    }
    function dyrBillig(ks, t) {
      if (ks.length < 2) return [];
      var s = ks.slice().sort(function (x, y) { return t(y) - t(x); }), a = s[0], b = s[s.length - 1];
      return [{ k: '', titel: 'Dyrast och billigast', text: 'Dyrast: ' + lang(a) + ' (' + kr(t(a)) + '). Billigast: ' + lang(b) + ' (' + kr(t(b)) + ').' }];
    }
    function elTot(k) { var o = elAlla().M[k]; return o ? o.tot : 0; }
    var elTips = en('elTips', function () {
      var ks = elAlla().man.filter(elHel), ut = manTips(ks, elTot, 'el').concat(dyrBillig(ks, elTot)), tolv = ks.slice(-12);
      if (tolv.length >= 6) {
        var tot = summa(tolv, elTot), nat = summa(tolv, function (k) { return elAlla().M[k].Vattenfall; });
        var vi = tolv.filter(function (k) { var m = +k.slice(5, 7); return m === 12 || m <= 3; }), so = tolv.filter(function (k) { var m = +k.slice(5, 7); return m >= 5 && m <= 8; }), v = snitt(vi.map(elTot)), s = snitt(so.map(elTot));
        if (nat / tot >= 0.45) ut.push({ k: '', titel: 'Nätavgiften är ' + pct(nat / tot) + ' av elräkningen', text: 'Elnätet styrs av abonnemang och ofta av effekttoppar, inte bara av förbrukningen. Har ni effekttariff lönar det sig att sprida ut stora förbrukare.' });
        if (s && v / s > 1.8) ut.push({ k: 'warn', titel: 'Vintern är ungefär ' + nf(1).format(v / s) + ' gånger dyrare än sommaren', text: 'Snitt ' + kr(v) + ' mot ' + kr(s) + ' per månad. Det är uppvärmningen som driver kostnaden, så det är där besparingen finns.' });
      }
      return ut;
    });
    /** Vad elen väntas kosta en månad: samma månad i fjol, annars snittet av de tre senaste. */
    function elVantat(k) {
      var fj = plusM(k, -12); if (elHel(fj)) return { v: elTot(fj), grund: 'samma månad i fjol' };
      var ks = elAlla().man.filter(function (m) { return m < k && elHel(m); }).slice(-3);
      return ks.length ? { v: snitt(ks.map(elTot)), grund: 'de tre senaste månaderna' } : null;
    }
    /** Elens del av budgeten: det sparade planbeloppet eller det väntade, höjt om prognosen för elräkningen är högre. */
    function elBudget(k) {
      var spar = (B.el || {})[k], v = spar > 0 ? null : elVantat(k), plan = spar > 0 ? spar : v ? Math.round(v.v / 10) * 10 : 0, fj = plusM(k, -12), ut = null;
      if (k < mk(idag)) {
        var fakt = summa(utg().filter(function (r) { return arEl(r) && mk(r.d) === k; }), function (r) { return r.v; });
        if (fakt > 0) return { plan: plan || Math.round(fakt), prognos: null, hojd: 0, v: Math.round(fakt), faktisk: true, grund: 'faktisk kostnad', ifjol: elHel(fj) ? elTot(fj) : null };
      }
      if (plan > 0) {
        var E = X.elrakning, pr = E && E.manad === k && E.kr > 0 ? Math.round(E.kr / 10) * 10 : null, h = pr !== null && pr - plan >= 50 ? pr - plan : 0;
        ut = { plan: plan, prognos: pr, hojd: h, v: plan + h, faktisk: false, grund: v ? v.grund : 'er plan', ifjol: elHel(fj) ? elTot(fj) : null };
      }
      return ut;
    }
    /** Sparplan: snittet av senaste 12 hela månaderna plus buffert, fördelat lika eller efter inkomst. */
    function elPlan(buffert, efterInkomst) {
      var ks = elAlla().man.filter(elHel).slice(-12); if (ks.length < 3) return null;
      var v = ks.map(elTot), sn = snitt(v), mx = Math.max.apply(null, v), tot = Math.ceil(sn * (1 + buffert / 100) / 50) * 50, over = Math.max(0, mx - sn), extra = (tot - sn) * 12;
      return { n: ks.length, snitt: sn, tot: tot, max: mx, maxM: ks[v.indexOf(mx)], over: over, extraAr: extra, tacker: over > 0 ? extra / over : 0,
        delar: personer.map(function (p) { var a = efterInkomst ? andelar()[p.id] : 1 / personer.length; return { id: p.id, namn: p.namn, andel: a, v: Math.ceil(tot * a / 10) * 10 }; }) };
    }
    /** Räcker pengarna på elkontot vintern ut? Kontot används i november–mars för det som är över normalnivån. */
    var elSpar = en('elSpar', function () {
      var k = ((X.konton || {}).konton || []).filter(function (x) { return /elr[äa]kning|elkonto|elspar/i.test(x.namn); })[0];
      if (!k || !k.senast || k.senast.saldo == null || !k.manader.length) return null;
      function vint(m) { var n = +m.slice(5, 7); return n >= 11 || n <= 3; }
      var ks = elAlla().man.filter(elHel).slice(-12), som = ks.filter(function (m) { return !vint(m); }), ut = { konto: k.namn, saldo: k.senast.saldo, per: k.senast.d };
      if (ks.length < 3 || som.length < 2) { ut.forLite = true; return ut; }
      var norm = snitt(som.map(elTot)), nu = mk(idag), dm = k.manader.filter(function (m) { return m.m < nu; }).slice(-12), inn = snitt(dm.map(function (m) { return m.inn; }));
      var start = elHel(nu) ? plusM(nu, 1) : nu, r = ut.saldo, rader = [], lagst = null, behov = 0, forst = null, vin = ks.filter(vint);
      for (var i = 0; i < 12; i++) {
        var m = plusM(start, i), fj = plusM(m, -12), har = elHel(fj), v = har ? elTot(fj) : vint(m) ? snitt((vin.length ? vin : ks).map(elTot)) : norm, ex = vint(m) ? Math.max(0, v - norm) : 0;
        if (forst !== null && !vint(m)) break;
        r += inn - ex;
        if (vint(m)) { if (forst === null) forst = i; behov += ex; rader.push({ m: m, v: v, extra: ex, saldo: r, ifjol: har }); if (!lagst || r < lagst.saldo) lagst = { m: m, saldo: r, i: i }; }
      }
      var slut = rader.filter(function (x) { return x.saldo < 0; })[0];
      ut.norm = norm; ut.inn = inn; ut.innN = dm.length; ut.behov = behov; ut.rader = rader; ut.lagst = lagst; ut.slut = slut || null; ut.k = !slut ? 'good' : rader.indexOf(slut) <= 1 ? 'bad' : 'warn';
      ut.text = !slut ? 'Saldot på ' + kr(ut.saldo) + ' plus ' + kr(inn) + ' i månaden i insättningar täcker det som vintermånaderna väntas kosta över normalnivån (' + kr(norm) + ' per månad). Lägsta saldot blir cirka ' + kr(lagst.saldo) + ' (' + lang(lagst.m) + ').'
        : 'Det räcker inte hela vintern. Elsparet väntas ta slut i ' + lang(slut.m) + ' och saknar då cirka ' + kr(-lagst.saldo) + ' i ' + lang(lagst.m) + '. Höj insättningen med cirka ' + kr(Math.ceil(-lagst.saldo / (lagst.i + 1) / 10) * 10) + ' per månad eller räkna med att ta av den vanliga ekonomin.';
      return ut;
    });

    /* ---------- budget ---------- */
    function hel(rader) { var s = sist(rader); return s ? (pagar(mk(s), s) ? plusM(mk(s), -1) : mk(s)) : ''; }
    function ankare(k) { var h = hel(utg()); return h && k > h ? plusM(h, 1) : k; }
    function perKat(rader, k) { var o = {}; rader.forEach(function (r) { if (mk(r.d) === k) o[r.cat] = (o[r.cat] || 0) + r.v; }); return o; }
    function budgetInk(k) {
      var a = ankare(k), l = []; for (var i = 1; i <= 6; i++) { var t = manSumma(plusM(a, -i), 'Inkomst'); if (t > 0) l.push(t); }
      if (!l.length) { var n = manSumma(k, 'Inkomst'); return { snitt: n, n: n > 0 ? 1 : 0 }; }
      return { snitt: snitt(l), n: l.length };
    }
    function budget(k) {
      return en('budget' + k, function () {
        var E = elBudget(k), rader = E ? utg().filter(function (r) { return !arEl(r); }) : utg(), nu = perKat(rader, k), a = ankare(k), sn = {}, kats = {}, G = B.kat || {};
        [1, 2, 3].forEach(function (i) { var m = perKat(rader, plusM(a, -i)); Object.keys(m).forEach(function (c) { sn[c] = (sn[c] || 0) + m[c] / 3; }); });
        Object.keys(nu).concat(Object.keys(sn), Object.keys(G)).forEach(function (c) { kats[c] = 1; });
        var lista = Object.keys(kats).map(function (c) { return { c: c, utfall: nu[c] || 0, snitt: sn[c] || 0, grans: G[c] || 0 }; }).sort(function (x, y) { return (y.utfall - x.utfall) || (y.snitt - x.snitt); });
        var extra = (B.extra || {})[k] || [], ex = summa(extra, function (x) { return x.v; }), ik = budgetInk(k), sp = B.sparMal || 0;
        return { k: k, el: E, elUtfall: summa(utg().filter(function (r) { return arEl(r) && mk(r.d) === k; }), function (r) { return r.v; }), lista: lista, extra: extra, extraSumma: ex + (E ? E.v : 0), ink: ik, spar: sp,
          forbrukat: summa(lista, function (x) { return x.utfall; }), granser: summa(lista, function (x) { return x.grans; }), harBudget: Object.keys(G).length > 0, ram: ik.snitt - sp - ex - (E ? E.v : 0) };
      })();
    }

    /* ---------- kostnader som sticker ut ---------- */
    function sticker(k) {
      return en('sticker' + k, function () {
        var har = {}, fore = [], nu = perKat(utg(), k), vant = (inst.vantade || {})[k] || [];
        utg().forEach(function (r) { har[mk(r.d)] = 1; });
        for (var i = 1; i <= 6; i++) if (har[plusM(k, -i)]) fore.push(plusM(k, -i));
        if (fore.length < 3) return [];
        var hist = fore.map(function (m) { return { m: m, kat: perKat(utg(), m) }; });
        return Object.keys(nu).filter(function (c) { return INTE_SKENA.indexOf(c) < 0; }).map(function (c) {
          var h = hist.map(function (x) { return { m: x.m, v: x.kat[c] || 0 }; }), vs = h.map(function (x) { return x.v; }), v = nu[c], sn = snitt(vs), mx = Math.max.apply(null, vs);
          if (!(v >= 1500 && v >= sn * 1.5 && v - sn >= 1000 && v >= mx * 1.15)) return null;
          return { c: c, v: v, snitt: sn, max: mx, stor: (v >= sn * 3 && v - sn >= 2000) || v - sn >= 5000, vantad: vant.indexOf(c) >= 0, hist: h };
        }).filter(Boolean).sort(function (a, b) { return (a.vantad - b.vantad) || ((b.v - b.snitt) - (a.v - a.snitt)); });
      })();
    }

    /* ---------- ovanliga inkomster ---------- */
    var ovanliga = en('ovanliga', function () {
      var G = {}, ut = [];
      ink().forEach(function (r) { var g = G[r.p] || (G[r.p] = { l: [], o: [] }); (r.cat === 'Lön' ? g.l : g.o).push(r.v); });
      ink().forEach(function (r) {
        if (bekraftad(r.not) || r.r[6]) return;
        var g = G[r.p], lon = median(g.l), ovr = g.o.length >= 5 ? median(g.o) : 0, text = '';
        if (r.cat === 'Lön') { if (g.l.length >= 4 && lon > 0 && r.v > lon * 2.2) text = 'Ovanligt hög lön: ' + kr(r.v) + ' mot ' + kr(lon) + ' i typisk lön.'; }
        else if (r.v >= Math.max(5000, ovr * 3)) text = 'Ovanligt stor inkomst: ' + kr(r.v) + (ovr > 0 ? ', mot ' + kr(ovr) + ' i typiskt belopp för andra inkomster.' : '.');
        if (text) ut.push({ x: r, text: text, stor: r.cat !== 'Lön' && r.v >= Math.max(20000, ovr * 8) });
      });
      return ut.sort(function (a, b) { return a.x.d < b.x.d ? 1 : a.x.d > b.x.d ? -1 : 0; });
    });
    /* Transaktioner som hålls utanför ekonomin tills någon tagit ställning till dem (samma mönster som EkoData.js). */
    var faren = en('faren', function () {
      return alla().filter(function (x) { return /\bfaren/i.test(x.r[1]); }).map(function (x) { return { x: x, med: x.typ !== 'Överföring' }; }).sort(function (a, b) { return a.x.d < b.x.d ? 1 : -1; });
    });

    /* ---------- de gemensamma kontona ---------- */
    function gemKonto(roll) { return ((X.konton || {}).konton || []).filter(function (k) { return k.agare === 'gem' && k.roll === roll; })[0] || null; }
    function delat(v) { var a = andelar(); return personer.map(function (p) { return kr(Math.max(100, Math.ceil(v * a[p.id] / 100) * 100)) + ' från ' + p.namn; }).join(' och '); }
    function flodeKonto(k) {
      if (!k || !k.senast) return null;
      var f = k.manader.filter(function (m) { return m.m < mk(k.senast.d); }).slice(-6); if (f.length < 2) return null;
      var inn = snitt(f.map(function (m) { return m.inn; })), ut = snitt(f.map(function (m) { return m.ut; }));
      return { n: f.length, inn: inn, ut: ut, netto: inn - ut, saldo: k.senast.saldo };
    }
    function fyllPa(F) {
      if (!(F.netto < 0)) return '';
      function h(v) { return Math.max(100, Math.ceil(v / 100) * 100); }
      var st = h(-F.netto), ov = h(-F.netto + Math.max(200, F.ut * 0.03));
      return ' För att kontot ska bli stabilt behöver det fyllas på med ca ' + kr(st) + ' mer per månad (' + delat(st) + ', fördelat efter inkomst). Med ett litet överskott: ca ' + kr(ov) + ' (' + delat(ov) + ').';
    }
    function rackerTid(saldo, netto) { var m = saldo / -netto; return m >= 24 ? 'mer än två år' : Math.max(1, Math.round(m)) + ' månader'; }
    /** Varning när kontot sinar eller hamnar under bufferten, annars null. */
    function kontoLage(roll) {
      var k = gemKonto(roll), F = flodeKonto(k), w = (ext.warn || {})[roll] || {}, min = +w.min || 0, drop = w.drop == null ? 150 : +w.drop;
      if (!F || F.saldo == null) return null;
      var efter = F.saldo + F.netto, sinar = F.netto < -drop;
      if (!sinar && F.saldo >= min && efter >= min) return null;
      if (F.saldo < min || efter < min) return { roll: roll, k: 'bad', kort: 'Räcker troligen inte nästa månad', titel: k.namn + (F.saldo < 0 || efter < 0 ? ': saldot räcker troligen inte nästa månad' : ': saldot väntas hamna under bufferten nästa månad'),
        text: 'Saldot är ' + kr(F.saldo) + ' och kontot ' + (F.netto < 0 ? 'minskar' : 'ökar') + ' med ca ' + kr(Math.abs(F.netto)) + ' per månad. Räknat på snittet landar det på ca ' + kr(efter) + ' om en månad. ' + (min > 0 ? 'Gränsen är ' + kr(min) + '. ' : '') +
          'Sätt in minst ' + kr(Math.max(100, Math.ceil(Math.max(0, min - Math.min(efter, F.saldo)) / 100) * 100)) + ' extra innan nästa månadsskifte.' + fyllPa(F) };
      return { roll: roll, k: 'warn', kort: 'Sinar: mer ut än in', titel: k.namn + ': det sinar mer än det fylls på', text: 'Ut: ' + kr(F.ut) + ' i snitt per månad, in: ' + kr(F.inn) + ' (netto ' + kr(F.netto) + '). Saldot ' + kr(F.saldo) + ' räcker ungefär ' + rackerTid(F.saldo, F.netto) + '.' + fyllPa(F) };
    }
    /** Läget för ett gemensamt konto i ord, även när allt är bra. */
    function kontoInsikt(roll) {
      var k = gemKonto(roll); if (!k) return null;
      var F = flodeKonto(k), titel = k.namn + ': läget';
      if (!k.antal) return { k: '', titel: titel, text: 'Ingen import än.' };
      if (!F) return { k: '', titel: titel, text: 'För lite data för att se någon trend än, minst två hela månader behövs.' };
      var t = 'Snitt de senaste ' + F.n + ' hela månaderna: ' + kr(F.inn) + ' in och ' + kr(F.ut) + ' ut, netto ' + teckenKr(F.netto) + ' per månad. ', s = '';
      if (F.netto < -150 && F.saldo != null) { t += 'Kontot minskar. Med dagens takt räcker saldot ungefär ' + rackerTid(F.saldo, F.netto) + '.' + fyllPa(F); s = 'warn'; }
      else if (F.netto > 150) { t += 'Kontot växer. ' + (roll === 'ica' ? 'Ni kan sänka matpengarna med ca ' + kr(Math.floor(F.netto / 100) * 100) + ' i månaden och ändå gå runt.' : 'Ni lägger över mer än vad som går åt.'); s = 'good'; }
      else t += 'Det går ungefär jämnt ut.';
      if (roll === 'ica' && ext.food > 0) { var d = ext.food - F.ut; t += ' Matpengar ' + kr(ext.food) + ' per månad, snitt ut ' + kr(F.ut) + ' (' + kr(Math.abs(d)) + (d >= 0 ? ' över).' : ' under).'); }
      return { k: s, titel: titel, text: t };
    }

    /* ---------- sparande ---------- */
    function sparTot(id) { var S = X.sparande, p = S && (S.personer || []).filter(function (x) { return x.id === id; })[0]; return p ? p.totalt || 0 : 0; }
    function kapital() { return X.sparande && X.sparande.personer ? summa(X.sparande.personer, function (p) { return p.totalt || 0; }) : null; }
    var sparMan = en('sparMan', function () {
      var M = {}, s = '';
      alla().forEach(function (x) { if (x.p === 'gem') return; if (x.d > s) s = x.d; if (x.typ !== 'Sparande') return; var o = M[mk(x.d)] || (M[mk(x.d)] = { tot: 0 }); o.tot += x.v; o[x.p] = (o[x.p] || 0) + x.v; });
      return { M: M, senast: s, nu: s ? mk(s) : '' };
    });
    function sparat(k, id) { var o = sparMan().M[k]; return o ? (id ? o[id] : o.tot) || 0 : 0; }
    function spar12(id) { var n = sparMan().nu, s = 0; if (n) for (var i = 0; i < 12; i++) s += sparat(plusM(n, -i), id); return s; }
    /** Budgetens sparmål: månadens läge, fördelning efter inkomst och de senaste månaderna. */
    var budgetSpar = en('budgetSpar', function () {
      var mal = B.sparMal || 0, S = sparMan(); if (!(mal > 0) || !S.nu) return null;
      var delvis = pagar(S.nu, S.senast), hist = [], kvarMal = mal;
      for (var i = delvis ? 1 : 0; hist.length < 6; i++) { var k = plusM(S.nu, -i); if (!S.M[k] && k < plusM(S.nu, -24)) break; hist.push({ m: k, v: sparat(k), diff: sparat(k) - mal }); }
      return { mal: mal, m: S.nu, pagar: delvis, sparat: sparat(S.nu), kvar: Math.max(0, mal - sparat(S.nu)), hist: hist, klarat: hist.filter(function (h) { return h.diff >= 0; }).length, diff: summa(hist, function (h) { return h.diff; }),
        delar: personer.map(function (p, j) {
          var m = j === personer.length - 1 ? kvarMal : Math.round(mal * andelar()[p.id]), s = sparat(S.nu, p.id); kvarMal -= m;
          return { id: p.id, namn: p.namn, andel: andelar()[p.id], mal: m, sparat: s, kvar: Math.max(0, m - s) };
        }) };
    });
    function sparMalInfo(id) {
      var g = (inst.mal || {})[id]; if (!g || !g.kr) return null;
      var tot = sparTot(id), kvar = g.kr - tot, takt = spar12(id) / 12, rader = [['Sparmål', kr(g.kr)], ['Sparat hittills', kr(tot)], ['Kvar till målet', kr(Math.max(0, kvar))]], text = '';
      if (kvar <= 0) text = 'Målet är nått.';
      else {
        if (g.datum) {
          rader.push(['Måldatum', g.datum]);
          if (g.datum < idag) text = 'Måldatumet har passerat.';
          else {
            var mm = Math.max(1, (+g.datum.slice(0, 4) - +idag.slice(0, 4)) * 12 + +g.datum.slice(5, 7) - +idag.slice(5, 7) + (g.datum.slice(8) >= idag.slice(8) ? 0 : -1)), beh = kvar / mm;
            rader.push(['Behövs per månad', kr(beh)]);
            text = takt > 0 ? (takt >= beh ? 'I fas: takten är ' + kr(takt) + ' per månad.' : 'Takten är ' + kr(takt) + ' per månad, ' + kr(beh - takt) + ' under det som behövs.') : 'Ingen sparhistorik de senaste 12 månaderna.';
          }
        }
        if (takt > 0) { var n = Math.ceil(kvar / takt); rader.push(['Takt (senaste 12 mån)', kr(takt) + ' per månad'], ['Väntas nå målet', n > 1200 ? 'mycket långt fram' : lang(plusM(mk(idag), n)) + ' (om ' + n + ' mån)']); }
        else if (!g.datum) text = 'Ingen sparhistorik de senaste 12 månaderna att räkna takt på.';
      }
      return { andel: tot / g.kr, rader: rader, text: text };
    }
    /** Konton vars saldo är inskrivet för hand (eller räknat från ett handskrivet) och äldre än 30 dagar. */
    var gamlaSaldon = en('gamla', function () {
      var S = X.sparande, ut = []; if (!S || !S.personer) return ut;
      S.personer.concat([S.gemensam]).forEach(function (p) { p.konton.forEach(function (k) { if (k.auto || !(k.v > 0) || !k.per) return; var d = dagar(k.per, idag); if (d > 30) ut.push({ agare: p.id, namn: p.namn, k: k, dagar: d }); }); });
      return ut.sort(function (a, b) { return b.dagar - a.dagar; });
    });
    var sparTips = en('sparTips', function () {
      var ut = [], S = X.sparande, tot = kapital(), n = sparMan().nu; if (!S || !S.personer) return ut;
      gamlaSaldon().filter(function (g) { return g.agare !== 'gem'; }).slice(0, 3).forEach(function (g) { ut.push({ k: 'warn', titel: g.k.n + ' har inte uppdaterats på ' + g.dagar + ' dagar', text: 'Saldot (' + kr(g.k.v) + ', ' + g.namn + ') bygger på det som skrevs in ' + g.k.per + '. Klicka på kontot nedan och skriv in det nya saldot, så stämmer totalen.' }); });
      var storst = S.personer.reduce(function (a, p) { return a.concat(p.konton); }, []).sort(function (a, b) { return b.v - a.v; })[0];
      if (storst && tot > 0 && storst.v / tot >= 0.4) ut.push({ k: '', titel: storst.n + ' är ' + pct(storst.v / tot) + ' av sparkapitalet', text: kr(storst.v) + ' av totalt ' + kr(tot) + '.' });
      if (n) {
        var r3 = 0, o3 = 0; for (var i = 1; i <= 3; i++) { r3 += sparat(plusM(n, -i)); o3 += sparat(plusM(n, -i - 3)); }
        if (r3 > 0 && o3 > 0) { var p = (r3 - o3) / o3; if (Math.abs(p) >= 0.1) ut.push({ k: p > 0 ? 'good' : 'warn', titel: p > 0 ? 'Ni sparar mer nu' : 'Sparandet har minskat', text: 'Snitt ' + kr(r3 / 3) + ' per månad de tre senaste hela månaderna, mot ' + kr(o3 / 3) + ' de tre månaderna före (' + (p > 0 ? 'upp ' : 'ner ') + pct(Math.abs(p)) + ').' }); }
        var y = n.slice(0, 4), fj = String(+y - 1), ar = {}; Object.keys(sparMan().M).forEach(function (k) { ar[k.slice(0, 4)] = (ar[k.slice(0, 4)] || 0) + sparat(k); });
        if (ar[y] && ar[fj]) ut.push({ k: '', titel: 'Sparat ' + y + ': ' + kr(ar[y]), text: fj + ' sparade ni ' + kr(ar[fj]) + ' totalt.' + (+n.slice(5, 7) < 12 ? ' ' + y + ' är inte slut än.' : '') });
      }
      return ut;
    });

    /* ---------- räkningar (utan el) ---------- */
    var rakningar = en('rakningar', function () {
      return utg().filter(function (r) {
        if (r.p === 'gem' ? r.kalla !== 'rak' : ((inst.rakn || {})[r.p] || []).indexOf(r.cat) < 0) return false;
        return !arEl(r) && !arEl({ co: r.r[1] }) && !/^swish \(/i.test(r.r[2]);
      }).map(function (r) { r.m = mk(r.d); return r; });
    });
    /** Per månad och år: { M: { k: { tot, kat, p } }, Y, man }. */
    function perManad(rader) {
      var M = {}, Y = {};
      rader.forEach(function (r) {
        var k = mk(r.d), m = M[k] || (M[k] = { tot: 0, kat: {}, p: {} }), y = k.slice(0, 4), o = Y[y] || (Y[y] = { tot: 0, p: {}, man: {} });
        m.tot += r.v; m.kat[r.cat] = (m.kat[r.cat] || 0) + r.v; m.p[r.p] = (m.p[r.p] || 0) + r.v; o.tot += r.v; o.p[r.p] = (o.p[r.p] || 0) + r.v; o.man[k] = 1;
      });
      return { M: M, Y: Y, man: Object.keys(M).sort() };
    }
    function rakningTips(rader, senast) {
      var A = perManad(rader), ks = A.man.filter(function (k) { return !pagar(k, senast); }), t = function (k) { return A.M[k] ? A.M[k].tot : 0; }, ut = manTips(ks, t);
      if (ks.length >= 6) {
        var r3 = ks.slice(-3), o3 = ks.slice(-6, -3), C = {};
        r3.forEach(function (k) { Object.keys(A.M[k].kat).forEach(function (c) { C[c] = (C[c] || 0) + A.M[k].kat[c] / 3; }); });
        var D = Object.keys(C).map(function (c) { var o = summa(o3, function (k) { return A.M[k].kat[c] || 0; }) / 3; return { c: c, n: C[c], o: o, d: C[c] - o }; }).filter(function (x) { return x.o > 0; }).sort(function (x, y) { return y.d - x.d; });
        var upp = D[0], ner = D[D.length - 1];
        function s(x) { return 'Snitt ' + kr(x.n) + ' per månad de senaste tre månaderna, mot ' + kr(x.o) + ' de tre månaderna före.'; }
        if (upp && upp.d > 200 && upp.d > upp.o * 0.15) ut.push({ k: 'warn', titel: upp.c + ' är på väg upp', text: s(upp) });
        if (ner && ner.d < -200 && ner.d < -ner.o * 0.15) ut.push({ k: 'good', titel: ner.c + ' har minskat', text: s(ner) });
      }
      return ut.concat(dyrBillig(ks, t));
    }

    /* ---------- mat ---------- */
    var mat = en('mat', function () {
      var ut = [];
      utg().forEach(function (r) {
        var co = r.r[2] || '', g = r.cat === 'Livsmedel' ? 'liv' : r.cat === 'Café & Mys' ? 'cafe' : r.cat === 'Alkohol' ? 'alk' : '';
        if (r.cat === 'Restaurang') { if (/^swish/i.test(co) || /^swish/i.test(r.r[1])) return; g = co === 'Snabbmat' || co === 'Max Burgers' ? 'snabb' : 'rest'; }
        if (g) ut.push({ d: r.d, p: r.p, pn: r.pn, g: g, co: r.co, cat: MAT[g], desc: r.desc, v: r.v, r: r.r });
      });
      return ut;
    });
    function matMan(rader) { var M = {}; rader.forEach(function (r) { var m = M[mk(r.d)] || (M[mk(r.d)] = { v: {}, n: {} }); m.v[r.g] = (m.v[r.g] || 0) + r.v; m.n[r.g] = (m.n[r.g] || 0) + 1; }); return M; }
    function besok(m) { return m ? (m.n.rest || 0) + (m.n.snabb || 0) + (m.n.cafe || 0) : 0; }
    function matTips(rader, extra) {
      var M = matMan(rader), s = sist(mat()), nu = s ? mk(s) : '', ut = [], r3 = 0, o3 = 0, i; if (!nu) return ut;
      function ex(k, g) { return M[k] ? summa(g || extra, function (x) { return M[k].v[x] || 0; }) : 0; }
      for (i = 1; i <= 3; i++) { r3 += ex(plusM(nu, -i)); o3 += ex(plusM(nu, -i - 3)); }
      if (r3 > 0 && o3 > 0) { var p = (r3 - o3) / o3; if (Math.abs(p) >= 0.1) ut.push({ k: p > 0 ? 'warn' : 'good', titel: p > 0 ? 'Utgifterna för att äta ute är på väg upp' : 'Ni äter ute för mindre pengar', text: 'Snitt ' + kr(r3 / 3) + ' per månad de tre senaste hela månaderna, mot ' + kr(o3 / 3) + ' de tre månaderna före (' + (p > 0 ? 'upp ' : 'ner ') + pct(Math.abs(p)) + ').' }); }
      var f = plusM(nu, -1), v1 = besok(M[f]), v0 = 0; for (i = 2; i <= 7; i++) v0 += besok(M[plusM(nu, -i)]) / 6;
      if (M[f]) ut.push({ k: v1 > v0 * 1.25 ? 'warn' : v1 < v0 * 0.75 ? 'good' : '', titel: lang(f) + ': ' + v1 + ' besök på restaurang, snabbmat och café', text: 'Snitt de sex månaderna före: ' + nf(1).format(v0) + ' besök per månad.' });
      var topp = Object.keys(M).filter(function (k) { return k < nu; }).sort(function (a, b) { return ex(b) - ex(a); })[0];
      if (topp && ex(topp) > 0) ut.push({ k: '', titel: 'Dyraste månaden för att äta ute: ' + lang(topp), text: kr(ex(topp)) + ' på ' + besok(M[topp]) + ' besök.' });
      var a = 0, n = 0, b = 0; for (i = 1; i <= 12; i++) { var k = plusM(nu, -i); if (M[k]) { a += ex(k, ['rest', 'snabb', 'cafe']); b += besok(M[k]); n++; } }
      if (n && b) {
        ut.push({ k: '', titel: 'Snitt per besök: ' + kr(a / b), text: 'Ni lägger i snitt ' + kr(a / n) + ' per månad på restaurang, snabbmat och café, fördelat på ungefär ' + nf(1).format(b / n) + ' besök.' });
        ut.push({ k: 'good', titel: 'Halverar ni det sparar ni ' + kr(a / n * 6) + ' per år', text: 'Hälften så många restaurang-, snabbmats- och caféköp motsvarar ungefär ' + kr(a / n / 2) + ' per månad.' });
      }
      return ut;
    }

    /* ---------- analys av hela ekonomin ---------- */
    function helhet(period) {
      return en('helhet' + period, function () {
        var A = analys(); if (!A) return null;
        var man = [], i, k; if (period === 'allt') { for (k = A.forst; k < A.nu; k = plusM(k, 1)) man.push(k); } else man = A.klara.slice(-(+period));
        var n = man.length, med = {}; if (!n) return null; man.forEach(function (m) { med[m] = 1; });
        function ser(f) { return man.map(function (m) { return A.g(m)[f]; }); }
        var I = ser('ink'), U = ser('utg'), S = ser('spar'), R = { man: man, n: n, nu: A.nu, ink: I, utg: U, spar: S, sInk: snitt(I), sUtg: snitt(U), sSpar: snitt(S), tInk: summa(I), tUtg: summa(U), tSpar: summa(S) };
        R.netto = R.sInk - R.sUtg; R.kvot = R.tInk > 0 ? R.tSpar / R.tInk : 0; R.plus = man.filter(function (m) { return A.g(m).ink - A.g(m).utg >= 0; }).length;
        var h = Math.floor(n / 2); function halv(a) { return h >= 2 ? { a: snitt(a.slice(0, h)), b: snitt(a.slice(n - h)) } : null; }
        R.hInk = halv(I); R.hUtg = halv(U); R.hSpar = halv(S); R.h = h;
        var sx = 0, sy = 0, sxy = 0, sxx = 0; U.forEach(function (y, x) { sx += x; sy += y; sxy += x * y; sxx += x * x; }); var nam = n * sxx - sx * sx; R.lutning = n >= 3 && nam ? (n * sxy - sx * sy) / nam : 0;
        var C = {}; utg().forEach(function (x) { if (!med[mk(x.d)]) return; var o = C[x.cat] || (C[x.cat] = { c: x.cat, t: 0, m: {} }); o.t += x.v; o.m[mk(x.d)] = (o.m[mk(x.d)] || 0) + x.v; });
        R.kat = Object.keys(C).map(function (c) { var o = C[c], s = man.map(function (m) { return o.m[m] || 0; }), f = s.slice(-6, -3); return { c: c, t: o.t, snitt: o.t / n, andel: R.tUtg > 0 ? o.t / R.tUtg : 0, serie: s, l3: snitt(s.slice(-3)), f3: f.length === 3 ? snitt(f) : null }; }).sort(function (a, b) { return b.t - a.t; });
        R.vem = vem.map(function (p) { function t(l, f) { return summa(l.filter(function (x) { return x.p === p.id && med[mk(x.d)]; }), function (x) { return x[f]; }); } return { id: p.id, namn: p.namn, ink: t(ink(), 'a'), utg: t(utg(), 'v') }; });
        R.ater = ater().lista; R.fast = summa(R.ater, function (x) { return x.manad; }); R.fastAndel = R.sInk > 0 ? R.fast / R.sInk : 0;
        R.hojda = R.ater.filter(function (x) { return x.n >= 3 && x.andr >= 0.08 && x.nu - x.forst >= 20; }).sort(function (a, b) { return (b.nu - b.forst) - (a.nu - a.forst); });
        R.noje = R.kat.filter(function (c) { return NOJE.test(c.c); }); R.nojeM = summa(R.noje, function (c) { return c.snitt; });
        var at = {}, vs = [0, 0, 0, 0, 0, 0, 0], vn = [0, 0, 0, 0, 0, 0, 0]; R.ater.forEach(function (x) { at[x.co.toLowerCase()] = 1; });
        var slut = new Date(plusM(man[n - 1], 1) + '-01T12:00:00'); for (var d = new Date(man[0] + '-01T12:00:00'); d < slut; d.setDate(d.getDate() + 1)) vn[(d.getDay() + 6) % 7]++;
        utg().forEach(function (r) { if (!med[mk(r.d)] || at[r.co.toLowerCase()] || UTANTIPS[r.cat] || r.v > 5000) return; vs[(new Date(r.d + 'T12:00:00').getDay() + 6) % 7] += r.v; });
        R.vecka = vs.map(function (v, j) { return vn[j] ? v / vn[j] : 0; });
        R.kapital = kapital(); R.buffert = R.kapital != null && R.sUtg > 0 ? R.kapital / R.sUtg : null;
        function mellan(x) { return Math.max(0, Math.min(1, x)); }
        R.delar = [{ n: 'Sparkvot', p: mellan(R.kvot / 0.2), t: pct(R.kvot, 1) + ' av inkomsten sparas (mål 20 %)' }, { n: 'Månader i plus', p: R.plus / n, t: R.plus + ' av ' + n + ' månader' }];
        if (R.sInk > 0 && R.ater.length) R.delar.push({ n: 'Fasta kostnader', p: mellan((0.7 - R.fastAndel) / 0.35), t: pct(R.fastAndel) + ' av inkomsten går till återkommande kostnader' });
        if (R.buffert != null) R.delar.push({ n: 'Buffert', p: mellan(R.buffert / 6), t: nf(1).format(R.buffert) + ' månaders utgifter i sparkapital (mål 6)' });
        R.poang = Math.round(snitt(R.delar.map(function (x) { return x.p; })) * 100);
        return R;
      })();
    }
    function trender(R) {
      var ut = [];
      function j(h) { return h && h.a > 0 ? (h.b - h.a) / h.a : null; }
      function rad(h, q, vad, grans, upp, ner, efter) {
        ut.push({ k: q > grans ? upp : q < -grans ? ner : '', titel: vad + (Math.abs(q) < 0.02 ? ' ligger stilla' : q > 0 ? ' ökar' : ' minskar'), text: kr(h.a) + ' → ' + kr(h.b) + ' i snitt per månad (' + (q >= 0 ? '+' : '−') + pct(Math.abs(q)) + efter + ').' });
      }
      var u = j(R.hUtg), i = j(R.hInk), s = j(R.hSpar);
      if (u != null) rad(R.hUtg, u, 'Utgifterna', 0.05, 'warn', 'good', ', senaste ' + R.h + ' mån mot ' + R.h + ' mån innan');
      if (i != null) rad(R.hInk, i, 'Inkomsterna', 0.05, 'good', 'warn', '');
      if (s != null) rad(R.hSpar, s, 'Sparandet', 0.1, 'good', 'warn', '');
      else if (R.hSpar && R.hSpar.a === 0 && R.hSpar.b > 0) ut.push({ k: 'good', titel: 'Ni har börjat spara', text: 'I snitt ' + kr(R.hSpar.b) + ' per månad på senare tid.' });
      if (R.n >= 4 && Math.abs(R.lutning) >= 100) ut.push({ k: R.lutning > 0 ? 'warn' : 'good', titel: 'Utgiftstrend: ' + teckenKr(R.lutning) + ' per månad', text: 'Räknat som en rak linje genom alla ' + R.n + ' månader. Det motsvarar ' + teckenKr(R.lutning * 12) + ' på ett år om trenden håller i sig.' });
      function storst(t) { return R.kat.filter(function (c) { return c.f3 != null && c.f3 >= 300 && t * (c.l3 - c.f3) >= 300 && !UTANTIPS[c.c]; }).sort(function (a, b) { return t * ((b.l3 - b.f3) - (a.l3 - a.f3)); })[0]; }
      var o = storst(1), m = storst(-1);
      if (o) ut.push({ k: 'warn', titel: 'Mest ökning: ' + o.c, text: kr(o.f3) + ' → ' + kr(o.l3) + ' i snitt per månad (senaste 3 mån mot 3 mån innan).' });
      if (m) ut.push({ k: 'good', titel: 'Mest minskning: ' + m.c, text: kr(m.f3) + ' → ' + kr(m.l3) + ' i snitt per månad.' });
      return ut;
    }
    var VECKA = ['måndagar', 'tisdagar', 'onsdagar', 'torsdagar', 'fredagar', 'lördagar', 'söndagar'];
    function rad(R) {
      var t = [], buf = R.buffert != null ? nf(1).format(R.buffert) : '';
      if (R.netto < 0) t.push({ k: 'bad', titel: 'Ni går back i snitt', text: 'Utgifterna är i snitt ' + kr(-R.netto) + ' större än inkomsterna per månad. Börja med de största rörliga kategorierna, eller se över fasta kostnader.' });
      if (R.sInk > 0) t.push(R.kvot < 0.1 ? { k: 'warn', titel: 'Låg sparkvot (' + pct(R.kvot, 1) + ')', text: 'Ett vanligt mål är minst 10 % av inkomsten, för er ungefär ' + kr(R.sInk * 0.1) + ' i månaden. Lägg en automatisk överföring till sparkontot dagen efter lön, så sparas pengarna innan de hinner användas.' }
        : R.kvot >= 0.2 ? { k: 'good', titel: 'Stark sparkvot (' + pct(R.kvot, 1) + ')', text: 'Ni sparar över 20 % av inkomsten. Se till att sparandet ligger där det växer och inte på ett lönekonto.' }
          : { k: '', titel: 'Sparkvot ' + pct(R.kvot, 1), text: 'Bra nivå. Att nå 20 % skulle innebära ungefär ' + kr(R.sInk * 0.2 - R.sSpar) + ' mer i sparande per månad.' });
      if (R.netto > 0 && R.netto - R.sSpar > R.sInk * 0.1) t.push({ k: '', titel: 'Pengar över som inte sparas', text: 'Efter utgifterna blir det i snitt ' + kr(R.netto) + ' över per månad, men bara ' + kr(R.sSpar) + ' klassas som sparande. Ligger resten kvar på lönekontot kan en del flyttas till sparande direkt vid lön.' });
      if (R.buffert != null && R.buffert < 3) t.push({ k: 'warn', titel: 'Bygg upp en buffert', text: 'Sparkapitalet motsvarar ' + buf + ' månaders utgifter. En buffert på 3–6 månader (' + kr(R.sUtg * 3) + ' till ' + kr(R.sUtg * 6) + ') gör att oväntade utgifter inte behöver ta från sparandet.' });
      else if (R.buffert >= 6) t.push({ k: 'good', titel: 'Trygg buffert', text: 'Sparkapitalet räcker till ' + Math.floor(R.buffert) + ' månaders utgifter. Pengar utöver bufferten kan ligga i långsiktigt sparande.' });
      if (R.fastAndel > 0.5) t.push({ k: 'warn', titel: 'Höga fasta kostnader', text: 'Återkommande kostnader tar ' + pct(R.fastAndel) + ' av inkomsten (' + kr(R.fast) + ' per månad). Jämför avtal för el, försäkringar, lån och abonnemang, där finns ofta mest att hämta.' });
      if (R.hojda.length) t.push({ k: 'warn', titel: 'Prishöjningar på återkommande kostnader', text: R.hojda.slice(0, 4).map(function (x) { return x.co + ' ' + kr(x.forst) + ' → ' + kr(x.nu); }).join(' · ') + '. Kontrollera om det går att förhandla eller byta.' });
      if (R.nojeM >= 500) t.push({ k: '', titel: 'Nöje och att äta ute', text: R.noje.slice(0, 4).map(function (c) { return c.c; }).join(', ') + ' kostar i snitt ' + kr(R.nojeM) + ' i månaden, ' + kr(R.nojeM * 12) + ' per år. Drar ni ner det med 20 % blir det ' + kr(R.nojeM * 2.4) + ' mer över per år.' });
      var mx = Math.max.apply(null, R.vecka), av = snitt(R.vecka), dn = VECKA[R.vecka.indexOf(mx)];
      if (av > 0 && mx > av * 1.4) t.push({ k: '', titel: 'Mest köp på ' + dn, text: 'På ' + dn + ' handlar ni i snitt för ' + kr(mx) + ' mot ' + kr(av) + ' en vanlig dag. Planera inköpen inför den dagen, så blir det färre impulsköp.' });
      return t.concat(tips().filter(function (x) { return x.k || x.abonnemang; }));
    }

    /* ---------- varningar ---------- */
    /** Alla varningar: { nyckel, grupp, k, titel, text, ga, av }. ga = vad knappen öppnar, av = dold av någon av er. */
    var varningar = en('varningar', function () {
      var V = [], dolda = ext.dis || {}, k = mk(idag);
      function ny(nyckel, grupp, niva, titel, text, ga) { V.push({ nyckel: nyckel, grupp: grupp, k: niva, titel: titel, text: text, ga: ga || null, av: !!dolda[nyckel] }); }
      ['ica', 'rak'].forEach(function (r) { var f = kontoLage(r); if (f) ny('acc|' + r + '|' + f.k, 'Konton', f.k, f.titel, f.text, { flik: 'ek', l: 'Öppna Konton' }); });
      gamlaSaldon().forEach(function (g) { ny('stale|' + g.agare + '|' + g.k.n + '|' + g.k.per, 'Konton', 'warn', g.k.n + ': saldot är ' + g.dagar + ' dagar gammalt', g.namn + ' · saldo ' + kr(g.k.v) + ', inskrivet ' + g.k.per + '. Uppdatera saldot så stämmer översikten.', { saldo: g, l: 'Justera saldo' }); });
      if (!trans.personer.length) return V;
      kommande().forEach(function (i) { if (i.sen) ny('late|' + i.x.co + '|' + i.d, 'Betalningar', 'warn', 'Ej sett än: ' + i.x.co, 'Väntades ' + i.d + ' (' + ca(i.x, i.v) + ', ' + namn(i.x.p) + '). Importera senaste kontoutdraget om betalningen redan är gjord.', { ater: i.x, l: 'Se betalningar' }); });
      ater().lista.forEach(function (x) { if (x.n >= 3 && x.andr >= 0.05) ny('chg|' + x.co + '|' + Math.round(x.andr * 100), 'Betalningar', 'warn', x.co + ' har höjts ' + Math.round(x.andr * 100) + ' %', 'Nu ' + ca(x, x.manad) + ' per månad (' + kr(x.ar) + ' per år). Värt att jämföra pris eller säga upp?', { ater: x, l: 'Se betalningar' }); });
      var D = budget(k), ga = { flik: 'eb', l: 'Öppna Budget' }, i = lang(k);
      D.lista.forEach(function (x) {
        if (!(x.grans > 0)) return; var pc = x.utfall / x.grans * 100;
        if (pc > 100) ny('bud|' + x.c + '|' + k, 'Budget', pc > 110 ? 'bad' : 'warn', x.c + ' över budget', kr(x.utfall) + ' av ' + kr(x.grans) + ' i ' + i + ' (' + Math.round(pc) + ' %). Över med ' + kr(x.utfall - x.grans) + '.', ga);
        else if (pc >= 80) ny('budn|' + x.c + '|' + k, 'Budget', 'warn', x.c + ' nära gränsen', kr(x.utfall) + ' av ' + kr(x.grans) + ' i ' + i + ' (' + Math.round(pc) + ' %). ' + kr(x.grans - x.utfall) + ' kvar.', ga);
      });
      if (D.ink.snitt > 0 && (D.harBudget || D.spar > 0 || D.extraSumma)) {
        var dim = dagarI(k), dag = +idag.slice(8, 10), takt = D.ram * dag / dim, rest = D.ram - D.granser;
        if (D.forbrukat > D.ram) ny('budall|bad|' + k, 'Budget', 'bad', 'Månadens ram är förbrukad', 'Utgifterna (' + kr(D.forbrukat) + ') har passerat ramen (' + kr(D.ram) + ') med ' + kr(D.forbrukat - D.ram) + ' i ' + i + '.', ga);
        else if (D.forbrukat > takt * 1.1) ny('budall|warn|' + k, 'Budget', 'warn', 'Över takten i månadens budget', 'Efter ' + dag + ' av ' + dim + ' dagar har ni förbrukat ' + kr(D.forbrukat) + ' av ' + kr(D.ram) + '. Enligt jämn takt hade det varit ca ' + kr(takt) + '.', ga);
        if (D.harBudget && rest < 0) ny('budplan|' + k, 'Budget', 'warn', 'Budgeten är större än inkomsten', 'Gränserna (' + kr(D.granser) + ') plus sparmål (' + kr(D.spar) + ') och extra utgifter (' + kr(D.extraSumma) + ') är ' + kr(-rest) + ' mer än snittinkomsten ' + kr(D.ink.snitt) + '.', ga);
      }
      tips().forEach(function (t) { if (t.k === 'warn') ny('trend|' + t.titel + '|' + k, 'Budget', 'warn', t.titel, t.text, { flik: 'ea', l: 'Öppna Analys' }); });
      var E = X.elrakning, ev = elVantat(k);
      if (E && E.manad === k && ev && ev.v > 0 && (E.kr - ev.v) / ev.v >= 0.1) {
        var q = (E.kr - ev.v) / ev.v;
        ny('elpris|' + k + '|' + (q >= 0.25 ? 'hi' : 'mid'), 'Budget', q >= 0.25 ? 'bad' : 'warn', 'Dyr el den här månaden', 'Prognosen för elen (Tibber och Vattenfall) är cirka ' + kr(E.kr) + ', ungefär ' + kr(E.kr - ev.v) + ' (' + pct(q) + ') över ' + ev.grund + ' (' + kr(ev.v) + ').', { flik: 'ew', l: 'Se elkostnaden' });
      }
      var st = sticker(k).filter(function (o) { return !o.vantad; });
      st.forEach(function (o) { ny('stick|' + o.c + '|' + k, 'Budget', o.stor ? 'bad' : 'warn', o.c + ' sticker ut', kr(o.v) + ' hittills i ' + i + ', vanligt är ' + kr(o.snitt) + ' per månad.', { stick: o, manad: k, l: 'Granska' }); });
      var fran = plusM(k, -12), ov = ovanliga().filter(function (o) { return mk(o.x.d) >= fran; });
      ov.slice(0, 8).forEach(function (o) { ny('ink|' + o.x.d + '|' + o.x.a + '|' + o.x.co.slice(0, 40), 'Granskning', o.stor ? 'bad' : 'warn', 'Stämmer inkomsten? ' + (o.x.co !== '(okänd)' && o.x.co !== 'Övriga inköp' ? o.x.co : o.x.desc), dagNamn(o.x.d) + ', ' + o.x.pn + '. ' + o.text, { tx: o.x, l: 'Granska' }); });
      var fr = faren().filter(function (f) { return !f.med; }).length;
      if (fr) ny('faren|' + fr, 'Granskning', 'warn', fr + (fr === 1 ? ' transaktion' : ' transaktioner') + ' med Faren väntar', 'De hålls utanför ekonomin tills du granskat dem. Ta med de som faktiskt ska räknas, till exempel en julklapp.', { faren: true, l: 'Granska' });
      return V.sort(function (a, b) { return (a.av - b.av) || ((b.k === 'bad') - (a.k === 'bad')); });
    });

    return { idag: idag, personer: personer, vem: vem, namn: namn, inst: inst, ext: ext, alla: alla, utg: utg, ink: ink, sist: sist, analys: analys, manSumma: manSumma, andelar: andelar, tips: tips,
      ater: ater, aterBel: aterBel, ca: ca, kommande: kommande, kommandeTips: kommandeTips, paminn: paminn, elRader: elRader, elSumma: elSumma, elAlla: elAlla, elHel: elHel, elTips: elTips, elPlan: elPlan, elSpar: elSpar, elBudget: elBudget, elVantat: elVantat,
      arsJmf: arsJmf, budget: budget, sticker: sticker, ovanliga: ovanliga, faren: faren, gemKonto: gemKonto, kontoLage: kontoLage, kontoInsikt: kontoInsikt, flodeKonto: flodeKonto, sparTot: sparTot, kapital: kapital, sparMan: sparMan, sparat: sparat, spar12: spar12,
      budgetSpar: budgetSpar, sparMalInfo: sparMalInfo, gamlaSaldon: gamlaSaldon, sparTips: sparTips, rakningar: rakningar, perManad: perManad, rakningTips: rakningTips, mat: mat, matMan: matMan, besok: besok, matTips: matTips,
      helhet: helhet, trender: trender, rad: rad, varningar: varningar };
  }

  var ut = { skapa: skapa, kr: kr, nf: nf, mk: mk, plusM: plusM, kort: kort, lang: lang, manad: manad, dagNamn: dagNamn, dagarI: dagarI, plusDagar: plusDagar, plusManDatum: plusManDatum, dagar: dagar, median: median, summa: summa, snitt: snitt, pct: pct, pagar: pagar,
    bekraftad: bekraftad, utanBekr: utanBekr, medBekr: medBekr, MAT: MAT, arEl: arEl };
  if (typeof module !== 'undefined' && module.exports) module.exports = ut; else rot.HubEkoRakna = ut;
})(typeof window !== 'undefined' ? window : this);
