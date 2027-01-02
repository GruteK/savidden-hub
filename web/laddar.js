/* Savidden Hub – ringen till vänster om loggan medan sidan hämtar innehåll (Niklas 2026-12-30). I appen och på smala skärmar, där loggan inte
 * har plats bredvid sig, är den en liten rund bricka överst i mitten. Utseendet står i styles.css under .laddar.
 * Bara det man väntar på räknas: hämtningar som startar när sidan öppnas, vid ett flikbyte eller när man trycker på Uppdatera, och de som följer
 * direkt på dem. Det som hämtas i bakgrunden medan man läser syns inte. Snabba hämtningar syns inte heller, så att inget blinkar till.
 * Rörelsen är bara transform och opacity, så den går mjukt även medan sidan arbetar, och den finns inte kvar när den är gömd. */
(function () {
  'use strict';
  var TYSTA = /^(launcherBygge|launcherBuildStatus|hubbTema|logout|kameraBild|nedisKameraStream|webbkameror|datorAv)$/;
  var FONSTER = 1500, FOLJER = 300, DROJ = 350, MINST = 600, LANGST = 45000;
  var oppet = Date.now() + 5000, borjan = Date.now(), totalt = 0, klara = 0, varv = 0;
  var ruta = null, syns = 0, visaT = null, slutT = null, stoppT = null, boll = false;

  function skapa() {
    ruta = document.createElement('div'); ruta.className = 'laddar'; ruta.hidden = true;
    ruta.setAttribute('role', 'progressbar'); ruta.setAttribute('aria-label', 'Hämtar innehåll');
    ['glod', 'spar', 'krans', 'inre', 'spets', 'blink'].forEach(function (d) {
      var e = document.createElement('span'); e.className = 'laddar-' + d;
      if (d === 'krans') e.append(document.createElement('i'), document.createElement('u'));
      ruta.appendChild(e);
    });
  }
  function visa() {
    visaT = null;
    if (klara >= totalt) return;   // allt har redan kommit, folj() försöker igen om det hämtas mer
    if (window.HubLogga && HubLogga.jobbar()) { boll = true; syns = Date.now(); return; }   // S:et i loggan rullar ihop sig i stället
    if (!ruta) skapa();
    var meny = document.querySelector('.menyrad'), plats = meny && meny.offsetWidth ? meny : document.body;
    if (ruta.parentNode !== plats) plats.appendChild(ruta);
    ruta.className = 'laddar'; ruta.hidden = false;
    void ruta.offsetWidth;   // tonar in även när den nyss har varit framme
    ruta.classList.add('syns');
    syns = Date.now();
  }
  function slut() {
    slutT = null;
    clearTimeout(visaT); visaT = null; clearTimeout(stoppT); stoppT = null;
    totalt = klara = 0; varv++;
    if (!syns) return;
    syns = 0;
    if (boll) { boll = false; HubLogga.klar(); return; }
    ruta.classList.add('klar');
    var nu = varv;
    setTimeout(function () { if (varv === nu && !syns) ruta.hidden = true; }, 1000);
  }
  function kanskeSlut() {
    clearTimeout(slutT);
    slutT = setTimeout(slut, Math.max(FOLJER, syns ? syns + MINST - Date.now() : 0));
  }
  /** Följer en hämtning. Ger tillbaka samma löfte. */
  function folj(lofte, vad) {
    var nu = Date.now();
    if (nu > oppet || TYSTA.test(vad || '')) return lofte;
    if (!totalt) stoppT = setTimeout(slut, LANGST);
    if (!syns && !visaT) visaT = setTimeout(visa, DROJ);
    clearTimeout(slutT); slutT = null;
    totalt++;
    var mitt = varv;
    function klar() {
      if (mitt !== varv) return;
      klara++;
      if (Date.now() - borjan < 40000) oppet = Math.max(oppet, Date.now() + FOLJER);
      if (klara >= totalt) kanskeSlut();
    }
    lofte.then(klar, klar);
    return lofte;
  }
  window.HubLaddar = {
    folj: folj,
    /** Nu väntar man på nytt innehåll: ett flikbyte eller Uppdatera. */
    ny: function () { borjan = Date.now(); oppet = Math.max(oppet, borjan + FONSTER); }
  };
})();
