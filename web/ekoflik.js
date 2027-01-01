/* Savidden Hub – fliken Ekonomi med underfliken Analys (Niklas 2026-12-25). Samma siffror som avdelningen Ekonomi, där
 * import, transaktioner och budget sköts. Korten ritas av ekokort.js. Ekonomidata sparas aldrig i webbläsaren, bara i
 * minnet medan sidan är öppen, och hämtas först när fliken öppnas eller något av korten är valt på Översikt. */
(function () {
  'use strict';
  var MAX_ALDER = 10 * 60000, FLIKAR = { ekonomi: true, ekoanalys: true };
  var $ = function (id) { return document.getElementById(id); };
  var C, vy = null, start = null, trans = null, budget = null, hamtad = 0, hamtar = null, bundet = false, fel = '';
  var ar = String(new Date().getFullYear()), vem = 'alla';

  function meddela(t) { $('eko-meddelande').hidden = !t; $('eko-meddelande').textContent = t || ''; }
  function visas() { return HubKort.syns('ekonomi') || HubKort.syns('ekoanalys'); }
  /** År och Vem gäller de här korten. Budgeten är alltid hela hushållet denna månad. */
  function valjs() {
    return FLIKAR[vy] || ['eo-ink', 'eo-utg', 'eo-spar', 'eo-netto'].some(function (id) { return HubKort.visad('ekonomi', id); }) ||
      ['eo-man', 'eo-kat', 'eo-stalle'].some(function (id) { return HubKort.visad('ekoanalys', id); });
  }
  function rita() {
    if (!visas()) return;
    var E = window.HubEkoKort;
    if (trans) {
      E.arsKnappar('eko-ar', trans, vem, ar);
      E.vemKnappar('eko-vem', start && start.personer, vem);
      E.oversikt(trans, vem, ar);
    }
    E.budget(budget);
    $('eko-ar').hidden = $('eko-vem').hidden = !trans || !valjs();
    if (window.HubKort) HubKort.layout(vy);
  }
  function hamta() {
    if (hamtar || Date.now() - hamtad < MAX_ALDER) return;
    var denna = hamtar = {};
    if (!trans && FLIKAR[vy]) meddela('Hämtar ekonomin…');
    C.api('ekoStart').then(function (s) {
      if (!s || !s.flyttad) throw new Error('Ekonomin är inte flyttad till hubben än.');
      return Promise.all([C.api('ekoTransaktioner'), C.api('ekoBudget')]).then(function (x) {
        if (hamtar !== denna) return; // utloggad under tiden
        start = s; trans = x[0]; budget = x[1]; hamtad = Date.now(); hamtar = null; fel = '';
        meddela(''); rita();
      });
    }).catch(function (e) {
      if (hamtar !== denna) return;
      fel = e && e.message || 'Ekonomin svarar inte'; hamtar = null; meddela(e && e.message || 'Ekonomin svarar inte');
    });
  }
  function bind() {
    if (bundet) return;
    bundet = true;
    function val(id, fn) { $(id).addEventListener('click', function (e) { var b = e.target.closest('button[data-v]'); if (b) { fn(b.dataset.v); rita(); } }); }
    val('eko-ar', function (v) { ar = v; });
    val('eko-vem', function (v) { vem = v; });
  }

  /* Samlad info bakom kortens ikon (kortinfo.js) */
  function infoKalla() { return HubKortInfo.kalla('Ekonomi', hamtad, fel); }
  HubKortInfo.reg(['ekonomi.eo-budget', 'ekonomi.eo-budget-stapel', 'ekoanalys.eo-budget-kat'], function () {
    var E = window.HubEkoKort, b = budget, r = b && b.rorlig;
    if (!r) return { kallor: [infoKalla()] };
    var over = b.kategorier.filter(function (k) { return k.budget && k.utfall > k.budget; });
    return {
      tal: [[E.kr(r.kvar), 'kvar', r.kvar < 0 ? 'fel' : ''], [E.kr(r.utfall), 'använt av ' + E.kr(r.budget)], [String(b.dagar - b.dagarGatt), 'dagar kvar']],
      rader: [r.kvarPerDag != null ? ['Kvar per dag', E.kr(r.kvarPerDag)] : null, ['Borde vara använt i dag', E.kr(r.takt), r.utfall > r.takt ? 'obs' : 'bra'], ['Fasta räkningar', E.kr(b.fasta.utfall) + ' av ' + E.kr(b.fasta.budget)],
        ['Kategorier över budget', over.length ? over.slice(0, 4).map(function (k) { return k.k; }).join(', ') + (over.length > 4 ? ' och ' + (over.length - 4) + ' till' : '') : 'Ingen', over.length ? 'obs' : 'bra'],
        b.senastData ? ['Kontoutdrag till och med', E.datum(b.senastData)] : null],
      kallor: [infoKalla()]
    };
  });
  HubKortInfo.reg(['ekonomi.eo-ink', 'ekonomi.eo-utg', 'ekonomi.eo-spar', 'ekonomi.eo-netto', 'ekoanalys.eo-man', 'ekoanalys.eo-kat', 'ekoanalys.eo-stalle'], function () {
    var E = window.HubEkoKort;
    if (!trans) return { kallor: [infoKalla()] };
    var l = E.rader(trans, vem).filter(function (x) { return x.r[0].slice(0, 4) === ar; }), s = E.summa(l), per = {}, storst = null, man = {}, sista = '';
    l.forEach(function (x) {
      var r = x.r; if (r[0] > sista) sista = r[0];
      if (r[10] || r[4] !== 'Utgift') return;
      per[r[3]] = (per[r[3]] || 0) - r[5]; man[r[0].slice(0, 7)] = 1;
      if (!storst || r[5] < storst[5]) storst = r;
    });
    var topp = Object.keys(per).sort(function (a, b) { return per[b] - per[a]; })[0], n = Object.keys(man).length, p = start && (start.personer || []).filter(function (x) { return x.id === vem; })[0];
    return {
      tal: (vem === 'gem' && trans.insatt ? [] : [[E.kr(s.ink), 'inkomster']]).concat([[E.kr(s.utg), 'utgifter'], [E.kr(s.spar), 'sparat']]),   // gemensamt: kortet Insatt räknas på ett annat sätt (ekokort.js)
      rader: [['Gäller', ar + ', ' + (vem === 'alla' ? 'alla' : vem === 'gem' ? 'gemensamt' : p ? p.namn : vem)], ['Transaktioner', E.nf(0).format(s.n)], n ? ['Utgifter per månad i snitt', E.kr(s.utg / n)] : null,
        topp ? ['Största kategorin', topp + ', ' + E.kr(per[topp])] : null, storst ? ['Största utgiften', (storst[9] || storst[2] || storst[1]) + ', ' + E.kr(-storst[5])] : null, sista ? ['Senaste transaktionen', E.datum(sista)] : null],
      kallor: [infoKalla()]
    };
  });

  window.HubEkoflik = {
    render: function (core, v) {
      C = core; vy = v;
      if (!visas()) { $('eko-ar').hidden = $('eko-vem').hidden = true; $('eko-meddelande').hidden = true; return; }
      bind(); rita(); hamta();
    },
    /** Vid utloggning: släng det som ligger i minnet. */
    glom: function () {
      start = trans = budget = hamtar = null; hamtad = 0; fel = ''; vem = 'alla';
      document.querySelectorAll('.kort[data-hem="ekonomi"] [id^="eo-"], .kort[data-hem="ekoanalys"] [id^="eo-"]').forEach(function (e) { e.replaceChildren(); delete e.dataset.tal; });
      meddela('');
    }
  };
})();
