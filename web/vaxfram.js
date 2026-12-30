/* Rutor som växer fram ur ett kort (Niklas 2026-12-30: "Animera öppningen av kameran när man öppnar från ett kort").
 * Rutan börjar så liten att dess bild ligger precis över bilden på kortet, och växer till sin plats. När den stängs krymper
 * den tillbaka. Bara transform och opacity rörs, så att det går mjukt även med video i rutan.
 *
 * Bilden på kortet märks med data-vaxer="<namn>". Den letas upp på nytt vid stängning, för korten ritas om under tiden.
 * Finns den inte, eller vill man ha lite rörelse, visas rutan som förut. */
(function () {
  'use strict';
  var lugn = matchMedia('(prefers-reduced-motion: reduce)'), px = 0, py = 0;
  window.addEventListener('pointerdown', function (e) { px = e.clientX; py = e.clientY; }, { capture: true, passive: true });

  /* Den synliga bilden med namnet, närmast det senaste trycket */
  function hitta(namn) {
    var bast = null, bd = Infinity;
    Array.prototype.forEach.call(document.querySelectorAll('[data-vaxer]'), function (e) {
      if (e.dataset.vaxer !== namn || !e.offsetParent || getComputedStyle(e).visibility === 'hidden') return;
      var r = e.getBoundingClientRect();
      if (r.width < 20 || r.height < 12 || r.bottom < 10 || r.right < 10 || r.top > innerHeight - 10 || r.left > innerWidth - 10) return;
      var d = Math.hypot(Math.max(r.left - px, 0, px - r.right), Math.max(r.top - py, 0, py - r.bottom));
      if (d < bd) { bd = d; bast = r; }
    });
    return bast;
  }
  /* Så ska rutan ligga för att bilden i den ska täcka bilden på kortet */
  function lage(bg, ruta, bild, r) {
    var a = ruta.getBoundingClientRect(), b = bild.getBoundingClientRect(), s = r.width / b.width;
    var x = r.left - ruta.offsetLeft + bg.scrollLeft - (b.left - a.left) * s;
    var y = r.top + r.height / 2 - ruta.offsetTop + bg.scrollTop - (b.top - a.top + b.height / 2) * s;
    return 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + s.toFixed(4) + ')';
  }
  function kan(ruta) { return !lugn.matches && !!ruta.animate && !document.fullscreenElement; }

  window.HubVax = {
    /** bg = det mörka bakom, ruta = det som växer, bild = bilden i rutan. Ropas när rutan ligger i sidan och är ifylld. */
    oppna: function (bg, ruta, bild, namn) {
      var r = kan(ruta) && hitta(namn); if (!r) return;
      ruta.style.transformOrigin = '0 0';
      ruta.animate([{ transform: lage(bg, ruta, bild, r), opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'none', opacity: 1 }],
        { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
    },
    /** klart() ropas när rutan krympt färdigt, direkt om det inte går att animera. */
    stang: function (bg, ruta, bild, namn, klart) {
      var r = kan(ruta) && bild && hitta(namn), gjort = false;
      function slut() { if (!gjort) { gjort = true; klart(); } }
      if (!r) { slut(); return; }
      bg.style.pointerEvents = 'none'; ruta.style.transformOrigin = '0 0';
      ruta.animate([{ transform: 'none' }, { transform: lage(bg, ruta, bild, r) }], { duration: 280, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' });
      bg.animate([{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], { duration: 280, fill: 'forwards' });
      setTimeout(slut, 285);                                   // en timer, för att animationer pausas när sidan inte syns
    }
  };
})();
