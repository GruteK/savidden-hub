/* Förhandsvisningen på sidan Savidden-appen i Mobilkontroll (Niklas 2026-12-27): appen i telefonstorlek, att titta och bläddra i.
 * Det är hubbens riktiga sida i en ram, i appens läge (appvy.js), så den visar alltid det appen visar.
 * Ramen laddas först när kortet syns och töms en minut efter att man lämnat fliken, så att den inte hämtar data i onödan. */
(function () {
  'use strict';
  var kort = document.querySelector('.kort[data-id="mk7"]');
  if (!kort) return;
  if (window.HubAppen) {   // inte appen i appen, och inte heller det som ställs in med hjälp av den. Körs före kort.js.
    ['mk7', 'sv1', 'sv2'].forEach(function (id) { document.querySelector('.kort[data-id="' + id + '"]').remove(); });
    return;
  }

  // Bredd och höjd på skärmen, utan Androids egna rader. Större text = samma skärm, men sidan läggs ut smalare och förstoras (appen.js).
  var STORLEKAR = [['Vanlig', 411, 1], ['Större', 384, 1.3], ['Störst', 360, 1.5]], HOJD = 800;
  var ram = document.getElementById('av-ram'), telefon = ram.parentNode, not = document.getElementById('av-not'), vald = 0, tom = null, NOT = not.textContent;

  /** Höjden som blir över till telefonen i ett kort med bestämd höjd. */
  function plats() {
    var inne = telefon.closest('.kort-inne'), i = inne.getBoundingClientRect(), t = telefon.getBoundingClientRect();
    return inne.clientHeight - (t.top - i.top + inne.scrollTop) - (not.getBoundingClientRect().bottom - t.bottom) - parseFloat(getComputedStyle(not).marginBottom) - parseFloat(getComputedStyle(inne).paddingBottom);
  }
  function passa() {
    var s = STORLEKAR[vald], bredd = telefon.parentNode.clientWidth - 2;   // 2 = telefonens kant
    if (bredd <= 0) return;
    // Hela telefonen ska rymmas i fönstret, men aldrig bli så liten att texten inte går att läsa. I en stapel har kortet en
    // bestämd höjd: räcker den inte blir skärmen kortare, så att raden längst ner ändå syns.
    var fast = !kort.classList.contains('folj'), rum = fast ? plats() : window.innerHeight - 150;
    var k = Math.min(1, bredd / s[1], Math.max(0.75, rum / HOJD)), hojd = fast ? Math.min(HOJD, Math.max(360, rum) / k) : HOJD;
    telefon.style.width = Math.round(s[1] * k) + 'px'; telefon.style.height = Math.round(hojd * k) + 'px';
    ram.style.width = Math.round(s[1] / s[2]) + 'px'; ram.style.height = Math.round(hojd / s[2]) + 'px';
    ram.style.transform = 'scale(' + k * s[2] + ')';
  }
  function ladda() { ram.dataset.text = STORLEKAR[vald][2]; not.textContent = NOT; ram.src = './'; }
  function tomRam() { clearTimeout(tom); tom = null; ram.removeAttribute('src'); }

  var val = document.getElementById('av-text');
  STORLEKAR.forEach(function (s, i) {
    var b = document.createElement('button');
    b.type = 'button'; b.textContent = s[0];
    b.addEventListener('click', function () { if (vald === i) return; vald = i; markera(); passa(); ladda(); });
    val.append(b);
  });
  function markera() { Array.prototype.forEach.call(val.children, function (b, i) { b.classList.toggle('active', i === vald); b.setAttribute('aria-pressed', String(i === vald)); }); }
  markera();

  document.getElementById('av-bak').addEventListener('click', function () {
    var a = ram.contentWindow.HubAppen;
    not.textContent = a && !a.bak() ? 'Här går appen till bakgrunden.' : NOT;
  });
  document.getElementById('av-om').addEventListener('click', ladda);
  document.getElementById('av-borja').addEventListener('click', function () { localStorage.removeItem('hub:appvy'); ladda(); });
  /** Sidan i ramen, när den är klar att läsa från (saviddensida.js). */
  window.HubAppvisning = {
    ram: ram,
    app: function () { var w = ram.hasAttribute('src') && ram.contentWindow; return w && w.HubAppen && w.HubLayout && w.HubKort && w.document.readyState === 'complete' ? w : null; },
    vanlig: function () { return vald === 0; }
  };
  ram.addEventListener('appvy', function (e) { not.textContent = e.detail; });

  // Appen i ramen laddas när fliken har ritats klart, annars känns bytet till fliken segt
  var vila = window.requestIdleCallback || function (f) { setTimeout(f, 300); };
  new IntersectionObserver(function (l) {
    if (!l[l.length - 1].isIntersecting || ram.hasAttribute('src')) return;
    passa();
    vila(function () { if (telefon.offsetParent && !ram.hasAttribute('src')) ladda(); }, { timeout: 1500 });
  }).observe(telefon);
  var vakt = new ResizeObserver(function () {
    var dold = !telefon.parentNode.clientWidth;
    clearTimeout(tom);
    if (!dold) passa();
    else if (ram.hasAttribute('src')) { if (localStorage.getItem('hub:token')) tom = setTimeout(tomRam, 60000); else tomRam(); }
  });
  vakt.observe(telefon.parentNode); vakt.observe(kort);
  window.addEventListener('resize', passa);
})();
