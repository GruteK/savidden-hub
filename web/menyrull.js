/* Savidden Hub – flikarna i toppmenyn går att skrolla i sidled när de inte får plats (Niklas 2026-12-30).
 * Hjulet, styrplattan, fingret och pilarna i kanterna skrollar. Fliken man står på hålls alltid synlig. Används på alla sidor med #tabs. */
(function () {
  'use strict';
  var tabs = document.getElementById('tabs');
  if (!tabs) return;
  var ram = document.createElement('div'), lugn = window.matchMedia('(prefers-reduced-motion: reduce)');
  ram.className = 'meny-ram';
  tabs.replaceWith(ram);
  ram.appendChild(tabs);
  function max() { return tabs.scrollWidth - tabs.clientWidth; }
  function till(x, mjukt) { tabs.scrollTo({ left: x, behavior: mjukt && !lugn.matches ? 'smooth' : 'auto' }); }
  [['v', -1], ['h', 1]].forEach(function (x) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'meny-pil ' + x[0]; b.tabIndex = -1;   // med tangentbordet går man direkt mellan flikarna
    b.setAttribute('aria-hidden', 'true');
    b.innerHTML = '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>';
    b.addEventListener('click', function () { till(tabs.scrollLeft + x[1] * tabs.clientWidth * 0.6, true); });
    ram.appendChild(b);
  });
  function kanter() {
    ram.classList.toggle('mer-v', tabs.scrollLeft > 2);
    ram.classList.toggle('mer-h', tabs.scrollLeft < max() - 2);
  }
  function visaAktiv(mjukt) {
    var a = tabs.querySelector('.aktiv');
    if (a && max() > 2) {
      var r = a.getBoundingClientRect(), t = tabs.getBoundingClientRect(), luft = 52;
      if (r.left < t.left + luft) till(tabs.scrollLeft + r.left - t.left - luft, mjukt);
      else if (r.right > t.right - luft) till(tabs.scrollLeft + r.right - t.right + luft, mjukt);
    }
    kanter();
  }
  tabs.addEventListener('scroll', kanter, { passive: true });
  tabs.addEventListener('wheel', function (e) {
    if (e.ctrlKey || max() <= 2 || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    e.preventDefault();
    tabs.scrollLeft += e.deltaMode ? e.deltaY * 30 : e.deltaY;
  }, { passive: false });
  // Ny aktiv flik, en flik som visas eller döljs, ett nytt namn
  new MutationObserver(function () { visaAktiv(true); }).observe(tabs, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden'] });
  new ResizeObserver(function () { visaAktiv(false); }).observe(tabs);
})();
