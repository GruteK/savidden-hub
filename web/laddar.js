/* Savidden Hub – stapeln till vänster om loggan medan sidan hämtar innehåll (Niklas 2026-12-30). I appen och på smala skärmar, där loggan inte
 * har plats bredvid sig, är den en tunn linje överst. Utseendet står i styles.css under .laddar.
 * Bara det man väntar på räknas: hämtningar som startar när sidan öppnas, vid ett flikbyte eller när man trycker på Uppdatera, och de som följer
 * direkt på dem. Det som hämtas i bakgrunden medan man läser syns inte. Snabba hämtningar syns inte heller, så att inget blinkar till.
 * Rörelsen är en enda övergång med transform, så den kostar inget medan sidan arbetar. */
(function () {
  'use strict';
  var TYSTA = /^(launcherBygge|launcherBuildStatus|hubbTema|logout|kameraBild|nedisKameraStream|webbkameror|datorAv)$/;
  var FONSTER = 1500, FOLJER = 300, DROJ = 350, MINST = 600, LANGST = 45000;
  var oppet = Date.now() + 5000, borjan = Date.now(), totalt = 0, klara = 0, varv = 0;
  var ruta = null, fyll = null, syns = 0, visaT = null, slutT = null, stoppT = null;

  function skapa() {
    var spar = document.createElement('span');
    ruta = document.createElement('div'); ruta.className = 'laddar'; ruta.hidden = true;
    ruta.setAttribute('role', 'progressbar'); ruta.setAttribute('aria-label', 'Hämtar innehåll');
    fyll = document.createElement('i'); spar.appendChild(fyll); ruta.appendChild(spar);
  }
  /** Hur långt den går av sig själv: aldrig ända fram förrän allt är hämtat. */
  function mal() { return .6 + .34 * klara / Math.max(1, totalt); }
  function flytta(del) { fyll.style.transform = 'translateX(' + (del * 100 - 100) + '%)'; }
  function visa() {
    visaT = null;
    if (klara >= totalt) return;   // allt har redan kommit, folj() försöker igen om det hämtas mer
    if (!ruta) skapa();
    var meny = document.querySelector('.menyrad'), plats = meny && meny.offsetWidth ? meny : document.body;
    if (ruta.parentNode !== plats) plats.appendChild(ruta);
    ruta.className = 'laddar'; ruta.hidden = false; fyll.style.transition = 'none'; flytta(0);
    void ruta.offsetWidth;   // börjar från noll även när den nyss har varit framme
    fyll.style.transition = ''; ruta.classList.add('syns'); flytta(mal());
    syns = Date.now();
  }
  function slut() {
    slutT = null;
    clearTimeout(visaT); visaT = null; clearTimeout(stoppT); stoppT = null;
    totalt = klara = 0; varv++;
    if (!syns) return;
    syns = 0; ruta.classList.add('klar'); flytta(1);
    var nu = varv;
    setTimeout(function () { if (varv === nu && !syns) ruta.hidden = true; }, 900);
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
      if (syns) flytta(mal());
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
