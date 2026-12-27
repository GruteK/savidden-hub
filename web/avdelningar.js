/* Avdelningarna i toppmenyn, samma lista på alla sidor (hubben, Ekonomi, Experiment). Ändras listan här, säg till
 * launcher-tråden: gk-admin har samma lista. Ronnys hub är BARA en länk till gk-admins ronny.html,
 * som visar Ronnyhubs familjesida i en ram (Ronnyhub får aldrig ändras härifrån). */
(function () {
  'use strict';
  var AVD = [
    { namn: 'Savidden Hub', href: './', sida: /\/(index\.html)?$/ },
    { namn: 'Ekonomi', href: 'ekonomi.html', sida: /\/ekonomi\.html$/ },
    { namn: 'GK Launcher', href: 'https://grutek.github.io/gk-admin/', agare: true },
    { namn: 'Experiment', href: 'experiment.html', sida: /\/experiment\.html$/, agare: true },
    { namn: 'Ronnys hub', href: 'https://grutek.github.io/gk-admin/ronny.html' }
  ];
  var PIL = 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6';
  function rita() {
    var host = document.querySelector('.avdgrupp .rull'); if (!host) return;
    var stig = location.pathname, ns = 'http://www.w3.org/2000/svg';
    host.replaceChildren.apply(host, AVD.map(function (a) {
      var l = document.createElement('a');
      l.setAttribute('role', 'menuitem'); l.className = 'rv'; l.href = a.href; l.textContent = a.namn;
      if (a.sida && a.sida.test(stig)) { l.classList.add('aktiv'); l.setAttribute('aria-current', 'page'); }
      if (a.agare) { l.classList.add('owner-only'); l.hidden = true; }
      if (a.ny) {
        l.target = '_blank'; l.rel = 'noopener';
        var s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
        s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', PIL);
        s.appendChild(p); l.appendChild(document.createTextNode(' ')); l.appendChild(s);
      }
      return l;
    }));
  }
  rita();
  window.HubAvdelningar = { visaAgare: function (ja) { document.querySelectorAll('.avdgrupp .owner-only').forEach(function (e) { e.hidden = !ja; }); } };
})();
