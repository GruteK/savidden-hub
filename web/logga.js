/* Animerad logga (Niklas 2026-12-17: "roligare logga, gärna animerad", samma plats som förut).
 * icons/logo-anim.svg har en path per bokstav i "Savidden Hub" (Damion, OFL) och en blixt. Filen läggs in i sidan
 * i stället för <img src="icons/logo.svg"> så att CSS kan animera den: bokstäverna skrivs fram när sidan laddas,
 * "Hub" skimrar i sol-, batteri- och nätfärgerna och blixten blinkar ibland. Vid reducerad rörelse står allt still.
 * Går hämtningen fel ligger den vanliga bilden kvar. */
(function () {
  'use strict';
  var imgs = document.querySelectorAll('img[src^="icons/logo.svg"]');
  if (!imgs.length || !window.fetch || !window.DOMParser) return;
  fetch('icons/logo-anim.svg?v=1').then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }).then(function (txt) {
    var doc = new DOMParser().parseFromString(txt, 'image/svg+xml'), svg = doc.documentElement;
    if (!svg || svg.nodeName !== 'svg' || svg.querySelector('script, foreignObject')) return;
    Array.prototype.forEach.call(imgs, function (img, i) {
      var ny = document.importNode(svg, true);
      // Unika id per kopia så att varje logga hittar sin egen färgövergång
      var grad = ny.querySelector('linearGradient');
      if (grad) {
        grad.id = 'lg-hub-' + i;
        Array.prototype.forEach.call(ny.querySelectorAll('.hub'), function (p) { p.setAttribute('fill', 'url(#lg-hub-' + i + ')'); });
      }
      ny.setAttribute('class', 'logga-svg ' + (img.className || ''));
      ny.setAttribute('aria-label', img.alt || 'Savidden Hub');
      img.replaceWith(ny);
    });
  }).catch(function () { /* den vanliga bilden får stå kvar */ });
})();
