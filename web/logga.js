/* Animerad logga "Kretskort" (Niklas 2026-12-19 valde förslag 6; genereras av tools/logga.py).
 * icons/logo-anim.svg har ledningsbanor och noder som bildar S och H, en path per tecken i "savidden.hub"
 * (JetBrains Mono, OFL) och en markör. Filen läggs in i sidan i stället för <img src="icons/logo.svg"> så att CSS
 * kan animera den: banorna ritas fram, texten skrivs som i en terminal, markören blinkar och signaler löper längs
 * banorna. Färgerna följer temat. Vid reducerad rörelse står allt still.
 * Går hämtningen fel ligger den vanliga bilden kvar. */
(function () {
  'use strict';
  var imgs = document.querySelectorAll('img[src^="icons/logo.svg"]');
  if (!imgs.length || !window.fetch || !window.DOMParser) return;
  fetch('icons/logo-anim.svg?v=2').then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }).then(function (txt) {
    var doc = new DOMParser().parseFromString(txt, 'image/svg+xml'), svg = doc.documentElement;
    if (!svg || svg.nodeName !== 'svg' || svg.querySelector('script, foreignObject')) return;
    Array.prototype.forEach.call(imgs, function (img, i) {
      var ny = document.importNode(svg, true);
      // Unika id per kopia (ledningsbanorna som signalpulserna följer)
      Array.prototype.forEach.call(ny.querySelectorAll('[id]'), function (el) {
        var gammalt = el.id, nytt = gammalt + '-' + i;
        el.id = nytt;
        Array.prototype.forEach.call(ny.querySelectorAll('[href="#' + gammalt + '"]'), function (r) { r.setAttribute('href', '#' + nytt); });
      });
      ny.setAttribute('class', 'logga-svg ' + (img.className || ''));
      ny.setAttribute('aria-label', img.alt || 'Savidden Hub');
      img.replaceWith(ny);
    });
  }).catch(function () { /* den vanliga bilden får stå kvar */ });
})();
