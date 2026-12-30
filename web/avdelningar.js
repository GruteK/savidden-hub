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
  /** Kugghjulet längst till höger, efter prickarna (Niklas 2026-12-30), lika på alla sidor. Hubben och Ekonomi har sitt eget i sidan, andra sidor går till hubbens inställningar. */
  function kugghjul() {
    var mer = document.getElementById('mer');
    if (!mer || mer.nextElementSibling) return;
    var a = document.createElement('a');
    a.id = 'tab-installningar'; a.className = 'mv owner-only'; a.href = './#installningar'; a.title = 'Inställningar'; a.hidden = true;
    a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/></svg><span>Inställningar</span>';
    mer.after(a);
  }
  kugghjul();
  rita();
  window.HubAvdelningar = { visaAgare: function (ja) { document.querySelectorAll('.avdgrupp .owner-only, #tab-installningar').forEach(function (e) { e.hidden = !ja; }); } };
})();
