/* Hämtningen av öppna data (Niklas 2026-12-27): Trafikverket, Krisinformation, Open-Meteo, Pollenrapporten, Polisen och SMHI. Bara data, inget utseende, så att
 * vilken del av hubben som helst kan använda dem: HubOppnaData.las('kris') ger { data, fel } direkt ur minnet, och
 * HubOppnaData.hamta(core, 'kris', klar) hämtar när det är dags och ropar på klar. Källorna är åtgärder i backend med samma namn
 * (Trafik.js, Kris.js, Solprognos.js, Pollen.js, Polisen.js, Vader.js). Svaren sparas lokalt (hub:oppna:<källa>) och visas direkt vid nästa besök. */
(function () {
  'use strict';
  var FORE = 'hub:oppna:', MIN = 60000;
  var ALDER = { trafik: 5 * MIN, kris: 5 * MIN, solprognos: 60 * MIN, pollen: 60 * MIN, polisen: 15 * MIN, vader: 30 * MIN, varningar: 10 * MIN };   // så länge backend ändå svarar ur sitt lager
  var ALLAS = ['vader', 'varningar'];   // övriga källor är bara ägarens
  var minne = {};

  function post(kalla) {
    if (!minne[kalla]) {
      var d = null;
      try { d = JSON.parse(localStorage.getItem(FORE + kalla) || 'null'); } catch (e) { d = null; }
      minne[kalla] = { data: d, fel: null, hamtar: false, forsok: 0, vantar: [] };
    }
    return minne[kalla];
  }

  function hamta(core, kalla, klar) {
    var p = post(kalla);
    if (p.hamtar) { if (p.vantar.indexOf(klar) < 0) p.vantar.push(klar); return; }
    if (Date.now() - p.forsok < MIN || (p.data && !p.fel && Date.now() - p.data.hamtad < ALDER[kalla])) return;
    p.hamtar = true; p.forsok = Date.now(); p.vantar = [klar];
    core.api(kalla).then(function (d) {
      p.data = Object.assign({}, d, { hamtad: Date.now() }); p.fel = d.fel || null;
      try { localStorage.setItem(FORE + kalla, JSON.stringify(p.data)); } catch (e) { /* fullt */ }
    }, function (e) { p.fel = e && e.message || 'svarar inte'; }).then(function () {
      p.hamtar = false;
      p.vantar.splice(0).forEach(function (f) { f(); });
    });
  }

  window.HubOppnaData = {
    las: function (kalla) { var p = post(kalla); return { data: p.data, fel: p.fel }; },
    hamta: hamta,
    /** Vid utloggning, och när ägaren ändrat en nyckel: nästa visning hämtar på nytt. */
    glom: function (baraAgarens) {
      Object.keys(ALDER).forEach(function (k) {
        if (baraAgarens && ALLAS.indexOf(k) >= 0) return;
        localStorage.removeItem(FORE + k); delete minne[k];
      });
    }
  };
})();
