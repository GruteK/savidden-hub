/* Svepmenyn på mobilen (Niklas 2026-12-17: "svepa upp en panel från botten med länkar, typ som launchern").
 * Gäller html[data-mode="mobile"], och Androidappen oavsett läge (plattan, se appen.css). Toppmenyn göms; längst ner finns ett handtag med sidans namn.
 * Svep upp (eller tryck) så kommer en panel med flikarna, avdelningarna och inställningarna. Svep ner,
 * tryck utanför eller Esc stänger. Panelen läser menyns egna knappar och länkar varje gång den öppnas,
 * så det som är dolt (t.ex. bara för ägaren) är dolt även här, och ett tryck gör samma sak som i menyn.
 * Fungerar på alla sidor med samma toppmeny (hubben, Ekonomi). */
(function () {
  'use strict';
  var side = document.getElementById('side');
  if (!side) return;
  var lugn = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function mobil() { return document.documentElement.dataset.mode === 'mobile'; }
  function synlig(e) { return e && !e.hidden && !e.closest('[hidden]:not(#side)'); }

  /* ---------- Handtaget längst ner ---------- */
  var handtag = el('button', 'svep-handtag');
  handtag.type = 'button';
  handtag.setAttribute('aria-label', 'Öppna menyn');
  handtag.setAttribute('aria-expanded', 'false');
  var greppH = el('span', 'svep-grepp');
  var namn = el('span', 'svep-namn', '');
  handtag.append(greppH, namn);

  /* ---------- Panelen ---------- */
  var bak = el('div', 'svep-bak');
  var panel = el('div', 'svep-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'Meny');
  var topp = el('div', 'svep-topp');
  topp.appendChild(el('span', 'svep-grepp'));
  var inne = el('div', 'svep-inne');
  panel.append(topp, inne);
  document.body.append(bak, panel, handtag);

  function aktivNamn() {
    var a = side.querySelector('.mv[data-view].aktiv, .mv[data-view].active'), b = side.querySelector('[data-svep].active');
    var t = a ? (a.querySelector('span') || a).textContent.trim() : b ? b.dataset.svep : document.title;
    namn.textContent = t;
  }

  function bygg() {
    var delar = [];
    // Flikarna som stora rutor med ikon, som launcherns lådor
    var flikar = Array.prototype.filter.call(side.querySelectorAll('#tabs .mv, .hoger .mv[data-view]'), synlig);
    if (flikar.length) {
      var rut = el('div', 'svep-rutor');
      flikar.forEach(function (b) {
        var r = el('button', 'svep-ruta' + (b.classList.contains('aktiv') || b.classList.contains('active') ? ' aktiv' : ''));
        r.type = 'button';
        var ik = b.querySelector('svg');
        if (ik) r.appendChild(ik.cloneNode(true));
        r.appendChild(el('span', null, (b.querySelector('span') || b).textContent.trim()));
        r.addEventListener('click', function () { stang(); b.click(); });
        rut.appendChild(r);
      });
      delar.push(rut);
    }
    // Avdelningar som rader
    var lankar = Array.prototype.filter.call(side.querySelectorAll('.rull a'), synlig);
    if (lankar.length) {
      delar.push(el('div', 'svep-rub', 'Avdelningar'));
      var lista = el('div', 'svep-lista');
      lankar.forEach(function (a) {
        var l = el('a', 'svep-rad' + (a.classList.contains('aktiv') ? ' aktiv' : ''));
        l.href = a.href;
        if (a.target) { l.target = a.target; l.rel = 'noopener'; }
        l.appendChild(el('span', null, a.textContent.trim()));
        var pil = a.querySelector('svg');
        l.appendChild(pil ? pil.cloneNode(true) : el('span', 'svep-pil', '›'));
        lista.appendChild(l);
      });
      delar.push(lista);
    }
    // Inställningar: synkstatus, visningsläge, logga ut
    var fot = el('div', 'svep-fot');
    var synk = side.querySelector('#sync-status');
    if (synk && synk.textContent.trim()) fot.appendChild(el('span', 'svep-synk', synk.textContent.trim()));
    if (window.HubAppen) { var inst = el('a', 'knapp', 'Appens inställningar'); inst.href = 'savidden://installningar'; fot.appendChild(inst); }
    else if (/Android/.test(navigator.userAgent)) {   // appen (app/) läggs in härifrån på en telefon som inte får den av Fjärrhjälp
      var ny = el('a', 'knapp', 'Hämta appen'); ny.href = 'app/version.json';
      ny.addEventListener('click', function (e) {
        e.preventDefault();
        fetch('app/version.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (v) { location.href = 'app/Savidden-' + Number(v.kod) + '.apk'; })
          .catch(function () { ny.textContent = 'Gick inte, försök igen'; });
      });
      fot.appendChild(ny);
    }
    // Knappar bakom ⋯ som också ska finnas här: data-svep är texten
    Array.prototype.map.call(side.querySelectorAll('[data-svep]'), function (b) { return [b, b.dataset.svep]; }).concat([window.HubAppen ? null : ['#mode-toggle', 'Visningsläge'], ['#logout', 'Logga ut']]).filter(Boolean).forEach(function (x) {
      var b = typeof x[0] === 'string' ? side.querySelector(x[0]) : x[0];
      if (!synlig(b)) return;
      var k = el('button', 'knapp');
      k.type = 'button';
      var ik = b.querySelector('svg');
      if (ik) k.appendChild(ik.cloneNode(true));
      k.appendChild(el('span', null, x[1]));
      k.addEventListener('click', function () { stang(); b.click(); });
      fot.appendChild(k);
    });
    if (window.HubTema) delar.push(window.HubTema.svepDel());
    if (fot.children.length) delar.push(fot);
    inne.replaceChildren.apply(inne, delar);
  }

  /* ---------- Öppna, stänga och svepa ---------- */
  var oppen = false;
  function satt(y, anim) {
    panel.style.transition = anim && !lugn.matches ? '' : 'none';
    panel.style.transform = y == null ? '' : 'translateY(' + Math.max(0, y) + 'px)';
  }
  function oppna() {
    if (oppen) return;
    bygg();
    oppen = true;
    document.documentElement.classList.add('svep-oppen');
    handtag.setAttribute('aria-expanded', 'true');
    satt(null, true);
    var forsta = inne.querySelector('button, a');
    if (forsta) setTimeout(function () { forsta.focus({ preventScroll: true }); }, 50);
  }
  function stang() {
    if (!oppen) return;
    oppen = false;
    document.documentElement.classList.remove('svep-oppen');
    handtag.setAttribute('aria-expanded', 'false');
    satt(null, true);
  }

  /* Dra uppåt i e för att öppna: panelen följer fingret. Fingret fångas först när det är ett drag, så att knappar i e går att trycka på.
     Används av handtaget och av raden i Androidappen (appen.js). */
  var drag = null;
  function dragbar(e) {
    function slut() { drag = null; document.documentElement.classList.remove('svep-drar'); }
    e.addEventListener('pointerdown', function (h) { if (h.isPrimary && !oppen) drag = { y0: h.clientY, dy: 0, fran: e, id: h.pointerId }; });
    window.addEventListener('pointermove', function (h) {
      if (!drag || drag.fran !== e) return;
      drag.dy = h.clientY - drag.y0;
      if (!drag.fangad && drag.dy < -8) {
        drag.fangad = true; e.setPointerCapture(drag.id);
        bygg(); drag.h = panel.offsetHeight;
        document.documentElement.classList.add('svep-drar');
      }
      if (drag.fangad) satt(drag.h + drag.dy, false);
    });
    window.addEventListener('pointerup', function () {
      if (!drag || drag.fran !== e) return;
      var dy = drag.dy, fangad = drag.fangad;
      slut();
      if (!fangad) return;
      if (dy < -40) oppna(); else satt(null, true);
    });
    window.addEventListener('pointercancel', function () { if (drag && drag.fran === e) { slut(); satt(null, true); } });
  }
  dragbar(handtag);
  handtag.addEventListener('click', oppna);

  // Dra panelen nedåt för att stänga (från greppet, eller var som helst när innehållet är överst)
  panel.addEventListener('pointerdown', function (e) {
    if (!oppen) return;
    if (e.target.closest('.svep-topp') || inne.scrollTop <= 0) drag = { y0: e.clientY, dy: 0, fran: 'panel', id: e.pointerId, fangad: false };
  });
  panel.addEventListener('pointermove', function (e) {
    if (!drag || drag.fran !== 'panel') return;
    drag.dy = e.clientY - drag.y0;
    if (drag.dy > 6) {
      if (!drag.fangad) { panel.setPointerCapture(drag.id); drag.fangad = true; }
      satt(drag.dy, false);
    }
  });
  function slappPanel() {
    if (!drag || drag.fran !== 'panel') return;
    var dy = drag.dy, fangad = drag.fangad;
    drag = null;
    if (dy > 80) stang();
    else if (fangad) satt(0, true);
    if (fangad) {
      // Ett drag ska inte räknas som tryck på en länk
      panel.addEventListener('click', function stopp(ev) { ev.preventDefault(); ev.stopPropagation(); }, { capture: true, once: true });
    }
  }
  panel.addEventListener('pointerup', slappPanel);
  panel.addEventListener('pointercancel', function () { drag = null; satt(0, true); });
  panel.addEventListener('touchmove', function (e) { if (drag && drag.fangad) e.preventDefault(); }, { passive: false });

  bak.addEventListener('click', stang);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && oppen) { stang(); handtag.focus(); } });

  // Sidans namn i handtaget följer fliken; panelen stängs om läget byts bort från mobil
  new MutationObserver(aktivNamn).observe(side, { subtree: true, attributes: true, attributeFilter: ['class'] });
  new MutationObserver(function () { if (!mobil() && !window.HubAppen) stang(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] });
  aktivNamn();

  window.HubSvepmeny = { oppna: oppna, stang: stang, drag: dragbar };
})();
