/* Animerad logga (genereras av tools/logga.py): "Savidden" i skyltens skrivstil och en släng under.
 * Filen läggs in i sidan i stället för <img src="icons/logo.svg"> så att CSS kan animera den: namnet skrivs fram och
 * slängen dras under. Färgerna följer temat. Vid reducerad rörelse står allt still.
 * Går hämtningen fel ligger den vanliga bilden kvar. */
(function () {
  'use strict';
  var imgs = document.querySelectorAll('img[src^="icons/logo.svg"]');
  if (!imgs.length || !window.fetch || !window.DOMParser) return;
  fetch('icons/logo-anim.svg?v=7').then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }).then(function (txt) {
    var doc = new DOMParser().parseFromString(txt, 'image/svg+xml'), svg = doc.documentElement;
    if (!svg || svg.nodeName !== 'svg' || svg.querySelector('script, foreignObject')) return;
    Array.prototype.forEach.call(imgs, function (img) {
      var ny = document.importNode(svg, true);
      ny.setAttribute('class', 'logga-svg ' + (img.className || ''));
      ny.setAttribute('aria-label', img.alt || 'Savidden Hub');
      img.replaceWith(ny);
    });
  }).catch(function () { /* den vanliga bilden får stå kvar */ });
})();
