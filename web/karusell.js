/* Karusell för kamerorna (Niklas 2026-12-25): kameran i mitten ligger överst, kanterna av de andra syns på sidorna och
 * de roterar runt utan slut. Samma rörelse som Karusell i stapel.js, men bilderna i sidorna sticker fram mer.
 * Svep eller dra med musen, pilar, namn, piltangenter och mushjul. Tryck på en i sidan för att ta fram den, på den i
 * mitten för att öppna den (det sköter bilden själv).
 *
 * Mushjulet bläddrar bara när pekaren har rört sig över karusellen, så att man inte fastnar när man skrollar förbi. */
(function () {
  'use strict';
  var UT = 0.44;                       // så långt (i bildbredder) bilderna svänger ut när de byter plats
  var STEG = Math.PI * UT;             // drag i bildbredder för ett helt steg, så att bilden följer fingret
  var lugn = matchMedia('(prefers-reduced-motion: reduce)');
  var sidrull = 0;                     // när sidan senast skrollades med hjulet
  window.addEventListener('wheel', function (e) { if (!e.defaultPrevented) sidrull = Date.now(); }, { passive: true });

  function mod(a, n) { return ((a % n) + n) % n; }
  function mellan(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function avstand(i, pos, n) { return mod(i - pos + n / 2, n) - n / 2; }
  function el(tag, cls) { var e = document.createElement(tag); if (cls) e.className = cls; return e; }

  /** bytt(id) anropas när en annan bild kommit fram. */
  function skapa(namnet, bytt) {
    var rot = el('div', 'karusell'), rad = el('div', 'stapel-rad'), namn = el('div', 'stapel-namnlista'), scen = el('div', 'kar-scen');
    rot.tabIndex = 0; rot.setAttribute('role', 'group'); rot.setAttribute('aria-roledescription', 'karusell'); rot.setAttribute('aria-label', namnet);
    rad.append(pil(-1, 'Föregående kamera', 'm15 6-6 6 6 6'), namn, pil(1, 'Nästa kamera', 'm9 6 6 6-6 6'));
    rot.append(rad, scen);
    // kort.js flyttar kort när man drar i en .stapel-rad; den här raden hör till karusellen
    rad.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    var poster = [], n = 0, pos = 0, mal = 0, raf = 0, drag = null, svepte = 0, vantar = null, sig = '', rord = false;

    function pil(d, text, p) {
      var b = el('button', 'stapel-pil'); b.type = 'button'; b.title = text; b.setAttribute('aria-label', text);
      b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + p + '"/></svg>';
      b.addEventListener('click', function () { steg(d); });
      return b;
    }
    function nu() { return n ? mod(Math.round(mal), n) : 0; }

    function rita() {
      var bredd = poster.length ? poster[0].ram.offsetWidth : 0, syns = n >= 5 ? 2 : 1;
      // I låga kort är bilderna små: då ligger de ändå kvar intill varandra
      var kant = mellan((scen.clientWidth - bredd) / 2, 0, bredd * 0.6 * syns);
      poster.forEach(function (p, i) {
        var av = avstand(i, pos, n), a = Math.abs(av), s = p.ram.style;
        if (a >= syns + 1) { s.visibility = 'hidden'; return; }
        // Baksidan av ringen går bakom mitten, så att bilden kan byta sida utan att det syns
        var djup = Math.min(a, 2), vila = 1 - 0.13 * djup;
        var ut = a <= syns ? a : syns * mellan((n / 2 - a) / (n / 2 - syns), 0, 1);
        var x = (kant * ut / syns + (1 - vila) * bredd / 2 * Math.min(ut, 1)), sida = av < 0 ? -1 : 1;
        var svang = a < 1 ? Math.sin(Math.PI * a) : 0;
        s.visibility = '';
        s.transform = a < 0.0005 ? '' : 'translateX(' + ((n === 2 ? x : sida * x) + sida * svang * UT * bredd).toFixed(1) + 'px) scale(' + (vila - 0.09 * svang).toFixed(4) + ')';
        s.filter = a < 0.0005 ? '' : 'brightness(' + (1 - 0.3 * djup).toFixed(3) + ')';
        s.zIndex = Math.round((10 - a) * 10);
      });
    }
    function markera() {
      var j = nu();
      Array.prototype.forEach.call(namn.children, function (b, i) {
        b.classList.toggle('aktiv', i === j);
        if (i === j) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      });
      var b = namn.children[j];
      if (b && namn.scrollWidth > namn.clientWidth) namn.scrollTo({ left: b.offsetLeft - (namn.clientWidth - b.offsetWidth) / 2, behavior: lugn.matches ? 'auto' : 'smooth' });
    }
    function vilar() {
      pos = mal = nu(); rot.classList.remove('ror');
      poster.forEach(function (p, i) {
        p.ram.classList.toggle('fram', i === pos);
        // Knapparna i sidorna nås inte med tangentbordet; ett tryck där tar fram bilden (se klicket nedan)
        Array.prototype.forEach.call(p.ram.querySelectorAll('button'), function (b) { b.tabIndex = i === pos ? 0 : -1; });
      });
      rita();
      if (vantar) { var v = vantar; vantar = null; uppdatera(v); }
    }
    function glid(till) {
      var fore = nu(); rord = true;
      cancelAnimationFrame(raf); raf = 0; mal = till; markera();
      if (nu() !== fore || drag) bytt(poster[nu()].id);
      var fran = pos, langd = Math.abs(till - fran);
      if (lugn.matches || langd < 0.001 || !rot.offsetParent) { vilar(); return; }
      rot.classList.add('ror');
      var tid = 480 * mellan(Math.sqrt(langd), 0.55, 1.6), t0 = 0, stilla = Math.abs(fran - Math.round(fran)) < 0.001;
      raf = requestAnimationFrame(function ram(t) {
        if (!t0) t0 = t;
        var x = Math.min(1, (t - t0) / tid);
        pos = fran + (till - fran) * (stilla ? (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2) : 1 - Math.pow(1 - x, 3));
        if (x < 1) { rita(); raf = requestAnimationFrame(ram); } else { raf = 0; vilar(); }
      });
    }
    function steg(d) { if (n > 1) glid(Math.round(mal) + d); }
    function till(i) { var bas = Math.round(mal), d = avstand(i, bas, n); if (d) glid(bas + d); }

    /* ---------- Svep och drag ---------- */
    scen.addEventListener('pointerdown', function (e) {
      if (n < 2 || e.button > 0 || drag) return;
      e.stopPropagation(); // ligger kortet i en stapel ska svepet inte byta kort också
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, tag: false, fart: 0, t: 0 };
      document.addEventListener('pointermove', flytta); document.addEventListener('pointerup', slapp); document.addEventListener('pointercancel', slapp);
    });
    function flytta(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.tag) {
        if (e.pointerType !== 'mouse' && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { sluta(); return; }
        if (Math.abs(dx) < 8) return;
        drag.tag = true; drag.x = e.clientX; dx = 0;
        cancelAnimationFrame(raf); raf = 0; drag.p0 = pos; rot.classList.add('ror');
      }
      var ny = drag.p0 - dx / (Math.max(1, poster[0].ram.offsetWidth) * STEG);
      if (drag.t) drag.fart = 0.6 * (ny - pos) / Math.max(1, e.timeStamp - drag.t) + 0.4 * drag.fart;
      drag.t = e.timeStamp; pos = ny; rita();
    }
    function sluta() {
      drag = null;
      document.removeEventListener('pointermove', flytta); document.removeEventListener('pointerup', slapp); document.removeEventListener('pointercancel', slapp);
    }
    function slapp(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag; sluta();
      if (!d.tag) return;
      svepte = Date.now();
      var bas = Math.round(d.p0), gatt = pos - bas, at = Math.round(gatt);
      if (e.type !== 'pointercancel' && !at) {
        if (Math.abs(gatt) > 0.1) at = gatt > 0 ? 1 : -1;
        else if (e.timeStamp - d.t < 120 && Math.abs(d.fart) > 0.0006) at = d.fart > 0 ? 1 : -1;
      }
      glid(bas + at);
    }
    scen.addEventListener('dragstart', function (e) { e.preventDefault(); });
    scen.addEventListener('click', function (e) {
      if (Date.now() - svepte < 350) { e.stopPropagation(); e.preventDefault(); return; }
      var r = e.target.closest('.kar-ram'), i = poster.findIndex(function (p) { return p.ram === r; });
      if (i === -1 || i === nu()) return;
      e.stopPropagation(); e.preventDefault(); till(i);
    }, true);
    rot.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault(); steg(e.key === 'ArrowRight' ? 1 : -1);
    });

    /* ---------- Mushjul ---------- */
    var pekat = false, senastHjul = 0, senastSteg = 0, forra = 0;
    // Webbläsaren skickar rörelser även när sidan skrollar under en stillastående pekare; då är movementX/Y noll
    rot.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse' && (e.movementX || e.movementY) && Date.now() - sidrull > 250) pekat = true; });
    rot.addEventListener('pointerleave', function () { pekat = false; });
    rot.addEventListener('wheel', function (e) {
      if (!pekat || n < 2 || e.ctrlKey) return;
      var v = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      e.preventDefault(); e.stopPropagation();
      if (!v || (drag && drag.tag)) return;
      var nuT = Date.now(), lucka = nuT - senastHjul, stor = Math.abs(v), hjul = e.deltaMode !== 0 || stor >= 100;
      // Ett hack på hjulet = ett steg. En styrplatta skickar många små: ett steg per svep, efterrullet räknas inte
      var ny = hjul ? nuT - senastSteg > 110 : lucka > 160 || (stor > forra * 1.6 && stor > 12 && nuT - senastSteg > 350);
      senastHjul = nuT; forra = stor;
      if (ny) { senastSteg = nuT; steg(v > 0 ? 1 : -1); }
    }, { passive: false });
    new ResizeObserver(function () { if (!raf && !(drag && drag.tag)) rita(); }).observe(scen);

    /** lista: [{ id, namn, el }]. Den första är framme från början. Har man bläddrat ligger samma bild kvar när innehållet byts. */
    function uppdatera(lista) {
      if (raf || (drag && drag.tag)) { vantar = lista; return; }
      var kvar = rord && poster.length ? poster[nu()].id : null, nySig = lista.map(function (p) { return p.id + '|' + p.namn; }).join('\n');
      n = lista.length;
      poster = lista.map(function (p, i) {
        var ram = poster[i] ? poster[i].ram : el('div', 'kar-ram');
        ram.replaceChildren(p.el);
        return { id: p.id, ram: ram };
      });
      scen.replaceChildren.apply(scen, poster.map(function (p) { return p.ram; }));
      pos = mal = Math.max(0, lista.findIndex(function (p) { return p.id === kvar; }));
      rad.hidden = n < 2;
      if (nySig !== sig) {
        sig = nySig;
        namn.replaceChildren.apply(namn, lista.map(function (p, i) {
          var b = el('button', 'stapel-namn'); b.type = 'button'; b.textContent = p.namn;
          b.addEventListener('click', function () { till(i); });
          return b;
        }));
      }
      markera(); vilar();
    }
    return { el: rot, uppdatera: uppdatera, nu: function () { return poster.length ? poster[nu()].id : null; } };
  }
  window.HubKarusell = { skapa: skapa };
})();
