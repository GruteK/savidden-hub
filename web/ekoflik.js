/* Savidden Hub – fliken Ekonomi med underfliken Analys (Niklas 2026-12-25). Samma siffror som avdelningen Ekonomi, där
 * import, transaktioner och budget sköts. Korten ritas av ekokort.js. Ekonomidata sparas aldrig i webbläsaren, bara i
 * minnet medan sidan är öppen, och hämtas först när fliken öppnas. */
(function () {
  'use strict';
  var MAX_ALDER = 10 * 60000, FLIKAR = { ekonomi: true, ekoanalys: true };
  var $ = function (id) { return document.getElementById(id); };
  var C, vy = null, start = null, trans = null, budget = null, hamtad = 0, hamtar = null, bundet = false;
  var ar = String(new Date().getFullYear()), vem = 'alla';

  function meddela(t) { $('eko-meddelande').hidden = !t; $('eko-meddelande').textContent = t || ''; }
  function rita() {
    if (!FLIKAR[vy]) return;
    var E = window.HubEkoKort;
    if (trans) {
      E.arsKnappar('eko-ar', trans, vem, ar);
      E.vemKnappar('eko-vem', start && start.personer, vem);
      E.oversikt(trans, vem, ar);
    }
    E.budget(budget);
    $('eko-ar').hidden = $('eko-vem').hidden = !trans;
    if (window.HubKort) HubKort.layout(vy);
  }
  function hamta() {
    if (hamtar || Date.now() - hamtad < MAX_ALDER) return;
    var denna = hamtar = {};
    if (!trans) meddela('Hämtar ekonomin…');
    C.api('ekoStart').then(function (s) {
      if (!s || !s.flyttad) throw new Error('Ekonomin är inte flyttad till hubben än.');
      return Promise.all([C.api('ekoTransaktioner'), C.api('ekoBudget')]).then(function (x) {
        if (hamtar !== denna) return; // utloggad under tiden
        start = s; trans = x[0]; budget = x[1]; hamtad = Date.now(); hamtar = null;
        meddela(''); rita();
      });
    }).catch(function (e) {
      if (hamtar !== denna) return;
      hamtar = null; meddela(e && e.message || 'Ekonomin svarar inte');
    });
  }
  function bind() {
    if (bundet) return;
    bundet = true;
    function val(id, fn) { $(id).addEventListener('click', function (e) { var b = e.target.closest('button[data-v]'); if (b) { fn(b.dataset.v); rita(); } }); }
    val('eko-ar', function (v) { ar = v; });
    val('eko-vem', function (v) { vem = v; });
  }

  window.HubEkoflik = {
    render: function (core, v) {
      C = core; vy = v;
      if (!FLIKAR[v]) { $('eko-ar').hidden = $('eko-vem').hidden = true; $('eko-meddelande').hidden = true; return; }
      bind(); rita(); hamta();
    },
    /** Vid utloggning: släng det som ligger i minnet. */
    glom: function () {
      start = trans = budget = hamtar = null; hamtad = 0; vem = 'alla';
      document.querySelectorAll('[data-view="ekonomi"] [id^="eo-"], [data-view="ekoanalys"] [id^="eo-"]').forEach(function (e) { e.replaceChildren(); delete e.dataset.tal; });
      meddela('');
    }
  };
})();
