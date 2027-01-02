/* Flikbytet med ljus i Skiffer och Jessis tema+ (Niklas 2026-12-31: GK Launchers nya skärmbyte även här).
 *
 * Savidden-appen: sidorna glider åt sidan med en ljuslinje i skarven, vid tryck på en flik och när man sveper. Den nya sidan är den riktiga.
 * Den gamla är en kopia av det som syntes på skärmen, för korten flyttar mellan flikarna när den nya ritas.
 * Rörelsen börjar innan den nya fliken ritas: grafikkretsen sköter den, så den går vidare medan sidan räknar.
 *
 * Datorn: linjen går från menyn och nedåt, eftersom det är där man klickar (Niklas 2026-12-31), och den nya fliken kommer fram bakom den (View Transitions, saknas det byts fliken direkt som förut).
 *
 * Dynamisk 2.0+ (dyn2.js, dyn2.css) har egna byten: i appen backar båda sidorna undan mitt i bytet, på datorn öppnas den nya fliken som en portal ur klicket.
 *
 * Bara transform, scale och opacity rör sig i appen, och inget ligger kvar när bytet är klart. Valet finns bland temana (HubTema.flikbyte). */
(function () {
  'use strict';
  var app = !!window.HubAppen, rot = document.documentElement, main = document.getElementById('app');
  var GLAPP = 28, TID = 440, MJUK = 'cubic-bezier(.25,.75,.25,1)', LJUSBREDD = 300;
  var nu = null, svep = null, vantar = null;

  function pa() { return window.HubTema.flikbyte() && !main.hidden && !document.hidden && !!main.animate; }
  function el(cls, barn) { var e = document.createElement('div'); e.className = cls; [].concat(barn || []).forEach(function (b) { e.append(b); }); return e; }
  function flytta(x) { return 'translateX(' + x + 'px)'; }

  /** Dynamisk 2.0+, annars null */
  function d2() { return rot.hasAttribute('data-dyn2') ? window.HubDyn2 : null; }
  function djup(del) { var d = d2(); return d ? 1 - d.DJUP * styrka(del) : 1; }

  /* ---------- Ordningen: framåt = åt höger i raden eller menyn. Underflikar kommer efter sin flik. ---------- */
  function flikAv(vy) { var s = document.querySelector('main .view[data-view="' + vy + '"]'); return s && s.dataset.under || vy; }
  function plats(vy) {
    var flik = flikAv(vy), i = -1;
    var l = Array.prototype.map.call(app ? document.querySelectorAll('.ap-flik') : document.querySelectorAll('#side button[data-view]'), function (b) { return b.dataset.flik || b.dataset.view; });
    i = l.indexOf(flik); if (i < 0) i = l.length;
    if (vy === flik) return i;
    return i + (1 + Array.prototype.map.call(document.querySelectorAll('main .view[data-under="' + flik + '"]'), function (s) { return s.dataset.view; }).indexOf(vy)) / 100;
  }

  /* ---------- Ljuset ---------- */
  function ljus() {
    var punkt = el('fb-punkt'), l = el('fb-ljus', [el('fb-sken'), el('fb-linje'), punkt]);
    l.setAttribute('aria-hidden', 'true');
    return { rot: l, punkt: punkt };
  }
  /** del = hur långt skarven kommit från höger kant till vänster, 0–1. Samma kurvor som i launchern (ui/SkarmLjus.kt). */
  function styrka(del) { return Math.sin(Math.max(0, Math.min(1, del)) * Math.PI); }
  function punktY(del, h) { return 'translateY(' + h * (.2 + .6 * del) + 'px)'; }

  /* ---------- Appen ---------- */
  /** Kopia av det som syns av sidan just nu, var och en på sin plats på skärmen. */
  function kopia() {
    var ut = el('fb-kopia'), H = innerHeight, rullar = [];
    ut.setAttribute('aria-hidden', 'true'); ut.inert = true;
    ut.style.left = -main.offsetLeft + 'px'; ut.style.top = -main.offsetTop + 'px';
    function klona(e, vad) {
      var k = e.cloneNode(true), a = [e].concat(Array.prototype.slice.call(e.querySelectorAll('*'))), b = [k].concat(Array.prototype.slice.call(k.querySelectorAll('*')));
      a.forEach(function (x, i) {
        var y = b[i];
        if (x.scrollLeft || x.scrollTop) rullar.push([y, x.scrollLeft, x.scrollTop]);
        if (x.nodeName === 'CANVAS') { try { y.getContext('2d').drawImage(x, 0, 0); } catch (f) { /* tom bild */ } }
        else if (/^(INPUT|SELECT|TEXTAREA)$/.test(x.nodeName)) { y.removeAttribute('name'); if (x.type !== 'file') y.value = x.value; if (x.checked != null) y.checked = x.checked; }   // samma namn hade släckt de riktiga valen
        else if (/^(VIDEO|AUDIO|IFRAME)$/.test(x.nodeName)) { y.removeAttribute('src'); y.removeAttribute('autoplay'); }
        else if (vad && getComputedStyle(x).display === 'none') y.dataset.fbBort = '';   // sidhuvudet: det som är dolt beror på vilken flik som visas
      });
      Array.prototype.forEach.call(k.querySelectorAll('[data-fb-bort]'), function (y) { y.remove(); });
      return k;
    }
    function lagg(k, r) {
      k.style.position = 'absolute'; k.style.margin = '0'; k.style.left = r.left + 'px'; k.style.top = r.top + 'px'; k.style.width = r.width + 'px'; k.style.height = r.height + 'px';
      ut.append(k);
    }
    function syns(r) { return r.width && r.bottom > 0 && r.top < H; }
    Array.prototype.forEach.call(main.children, function (e) {
      if (e.hidden || e.classList.contains('fb-kopia')) return;
      var r = e.getBoundingClientRect();
      if (!syns(r)) return;
      if (!e.classList.contains('view')) {
        var h = klona(e, e.classList.contains('sidhuvud')), lo = h.querySelector('.mobil-logga'), t = h.querySelector('#page-title');
        if (lo) lo.style.setProperty('display', getComputedStyle(e.querySelector('.mobil-logga')).display, 'important');
        if (t && document.body.classList.contains('ap-forst')) t.remove();
        if (h.classList.contains('sidhuvud') && document.body.classList.contains('ap-forst')) h.classList.add('ap-forst');
        lagg(h, r); return;
      }
      if (!e.classList.contains('rut')) { lagg(klona(e), r); return; }
      // Korten ligger fritt i sin flik: bara de som syns behövs
      var s = e.cloneNode(false);
      Array.prototype.forEach.call(e.children, function (k) { if (!k.hidden && syns(k.getBoundingClientRect())) s.append(klona(k)); });
      lagg(s, r);
    });
    ut.rulla = function () { rullar.forEach(function (x) { x[0].scrollLeft = x[1]; x[0].scrollTop = x[2]; }); };
    return ut;
  }

  /** Börjar ett byte: r = 1 framåt, -1 bakåt. Skarven står utanför kanten tills något flyttas. */
  function borja(r) {
    var l = ljus();
    nu = { r: r, W: innerWidth, H: innerHeight, l: l, x: 0, ror: [] };
    main.classList.add('fb-ror'); rot.classList.add('fb-byter');
    document.body.append(l.rot);
    if (d2()) { mitten(); l.rot.style.transformOrigin = nu.W / 2 + 'px ' + nu.H / 2 + 'px'; }
    return nu;
  }
  /** Sidan backar mot skärmens mitt, hur långt ner man än har rullat. */
  function mitten() { var r = main.getBoundingClientRect(); main.style.transformOrigin = innerWidth / 2 - r.left + 'px ' + (innerHeight / 2 - r.top) + 'px'; }
  function skarv(b, x) { return b.r > 0 ? b.W + GLAPP / 2 + x : x - GLAPP / 2; }
  function andel(b, x) { return 1 - (skarv(b, x) + GLAPP / 2) / (b.W + GLAPP); }
  function lage(b, x) {
    b.x = x;
    var d = andel(b, x);
    main.style.transform = flytta(x);
    b.l.rot.style.transform = flytta(skarv(b, x) - LJUSBREDD / 2); b.l.rot.style.opacity = styrka(d);
    if (d2()) main.style.scale = b.l.rot.style.scale = djup(d);
    b.l.punkt.style.transform = punktY(d, b.l.rot.offsetHeight || b.H);
    if (b.namn) { b.namn.style.transform = flytta(x + b.r * (b.W + GLAPP)); b.namn.style.opacity = Math.min(1, Math.abs(x) / b.W * 2.4); }
  }
  /** Rörelsen från där sidan står till x. Allt får samma tid, så att skarven, ljuset och sidorna följs åt. */
  function glid(b, till, tid, hopp) {   // hopp: sidan är redan den nya och ligger ett steg längre fram
    var fran = b.x, val = { duration: tid, easing: MJUK, fill: 'both' }, h = b.l.rot.offsetHeight || b.H, o = [], z = [], i;
    for (i = 0; i <= 10; i++) { o.push(styrka(andel(b, fran + (till - fran) * i / 10))); z.push(djup(andel(b, fran + (till - fran) * i / 10))); }
    b.sida = main.animate({ transform: [flytta(fran + (hopp || 0)), flytta(till + (hopp || 0))] }, val);
    b.ror = [b.sida, b.l.rot.animate({ transform: [flytta(skarv(b, fran) - LJUSBREDD / 2), flytta(skarv(b, till) - LJUSBREDD / 2)], opacity: o }, val),
      b.l.punkt.animate({ transform: [punktY(andel(b, fran), h), punktY(andel(b, till), h)] }, val)];
    if (d2()) b.ror.push(b.dipp = main.animate({ scale: z }, val), b.l.rot.animate({ scale: z }, val));
    if (b.namn) b.ror.push(b.namn.animate({ transform: [flytta(fran + b.r * (b.W + GLAPP)), flytta(till + b.r * (b.W + GLAPP))] }, val));
  }
  /** Var skarven är just nu på skärmen: rörelsen har gått vidare medan sidan räknade, men tiden i sidan är bildrutans. */
  function nuX(b) {
    var a = b.ror[1];
    if (a.startTime != null) a.currentTime = Math.max(0, performance.now() - a.startTime);
    var s = new DOMMatrixReadOnly(getComputedStyle(b.l.rot).transform).m41 + LJUSBREDD / 2;
    return b.r > 0 ? s - b.W - GLAPP / 2 : s + GLAPP / 2;
  }
  function stada(b) {
    clearTimeout(b.klocka);
    b.ror.forEach(function (a) { a.cancel(); });
    [b.l.rot, b.namn, b.kopia].forEach(function (e) { if (e) e.remove(); });
    main.style.transform = main.style.scale = main.style.transformOrigin = '';
    main.classList.remove('fb-ror'); rot.classList.remove('fb-byter');
    if (nu === b) nu = null;
  }
  /** Avsluta det som pågår direkt, till exempel när man trycker på nästa flik mitt i. */
  function klar() {
    var b = nu;
    if (!b) return;
    var g = b.gor; b.gor = null;
    stada(b);
    if (g) { g(); if (b.topp) scrollTo(0, 0); }
  }
  function iAppen(fran, till, gor) {
    var b = nu && nu.vantar === till ? nu : null, tid = TID;
    if (b) { b.vantar = null; clearTimeout(b.klocka); tid = Math.max(220, TID * (1 - Math.abs(b.x) / b.W)); }
    else { klar(); b = borja(plats(till) >= plats(fran) ? 1 : -1); }
    b.gor = gor; b.topp = true;
    var steg = b.r * (b.W + GLAPP);
    // Först en liten bit, som grafikkretsen sköter medan den nya fliken ritas. Resten börjar när den finns, så att den alltid syns glida in.
    glid(b, b.r * Math.max(-(b.W + GLAPP), b.r * b.x - b.W * .14), 320);
    b.klocka = setTimeout(byt, 120);   // bildrutorna uteblir om skärmen släcks
    // Rörelsen måste ha kommit igång hos grafikkretsen innan sidan börjar räkna
    b.ror[1].ready.then(function () { requestAnimationFrame(byt); }, function () { /* avbruten */ });
    function byt() {
      if (nu !== b || !b.gor) return;
      clearTimeout(b.klocka);
      var g = b.gor, k; b.gor = null;
      // Kopian mäts utan rörelsen
      b.sida.cancel(); main.style.transform = 'none';
      if (b.dipp) { b.dipp.cancel(); main.style.scale = ''; }
      k = b.kopia = kopia();
      try { g(); } finally {
        scrollTo(0, 0);
        if (d2()) { mitten(); d2().byte(b.r, innerWidth / 2, innerHeight * .5); }
        k.style.transform = flytta(-steg);
        main.append(k); k.rulla();
        b.x = nuX(b);
        var forra = b.ror, op = b.namn && getComputedStyle(b.namn).opacity;
        glid(b, -steg, tid, steg);
        forra.forEach(function (a) { a.cancel(); });
        b.ror.push(k.animate({ opacity: [1, .4] }, { duration: tid, fill: 'both' }));
        if (b.namn) b.ror.push(b.namn.animate({ opacity: [op, 0] }, { duration: 140, fill: 'both' }));
        var ny = b.sida, slut = function () { if (nu === b) stada(b); };
        ny.onfinish = slut; b.klocka = setTimeout(slut, tid + 400);
      }
    }
  }

  /* Svep åt sidan på sidan byter till fliken bredvid i raden. Ytor som själva följer fingret i sidled (reglage, staplar, boken, listor som
     rullar i sidled) behåller sina svep: de har touch-action, och listorna har något att rulla. */
  function egetSvep(e) {
    for (; e && e !== main; e = e.parentElement) {
      if (/^(INPUT|SELECT|TEXTAREA|DIALOG|IFRAME)$/.test(e.nodeName) || e.isContentEditable || e.classList.contains('ka-pa')) return true;
      var s = getComputedStyle(e);
      if (s.touchAction !== 'auto' && !e.classList.contains('kort-huv')) return true;
      if (e.scrollWidth > e.clientWidth + 1 && /auto|scroll/.test(s.overflowX)) return true;
    }
    return false;
  }
  function granne(r) {
    var l = Array.prototype.slice.call(document.querySelectorAll('.ap-flik')), i = l.findIndex(function (b) { return b.hasAttribute('aria-current'); });
    return i < 0 ? null : l[i + r] || null;
  }
  function satSvep() {
    main.addEventListener('pointerdown', function (h) {
      if (svep && svep.b || nu || !h.isPrimary || h.pointerType !== 'touch' || !pa() || document.querySelector('.ka-lage') || egetSvep(h.target)) return;
      svep = { id: h.pointerId, x: h.clientX, y: h.clientY, spar: [] };
    });
    window.addEventListener('pointermove', function (h) {
      var s = svep;
      if (!s || h.pointerId !== s.id) return;
      var dx = h.clientX - s.x, dy = h.clientY - s.y;
      if (!s.b) {
        if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) { svep = null; return; }
        if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
        if (nu || document.querySelector('.ka-lage')) { svep = null; return; }
        vand(s, dx < 0 ? 1 : -1); s.x += dx < 0 ? -14 : 14; dx = h.clientX - s.x;
      } else if (dx * s.b.r > 0) vand(s, -s.b.r);
      s.spar.push([h.timeStamp, h.clientX]); if (s.spar.length > 5) s.spar.shift();
      s.dx = dx; if (s.vantar) return;
      s.vantar = true;
      requestAnimationFrame(function () { s.vantar = false; if (svep === s) lage(s.b, s.mal ? s.dx : s.dx * .22); });   // sista fliken: den ger efter lite men byter inte
    });
    function vand(s, r) {
      if (s.b) stada(s.b);
      s.b = borja(r); s.mal = granne(r);
      if (!s.mal) { s.b.l.rot.style.visibility = 'hidden'; return; }
      s.b.namn = el('fb-namn' + (r < 0 ? ' bak' : ''), [s.mal.querySelector('.ap-ik').cloneNode(true), el('fb-text', s.mal.lastChild.textContent)]); s.b.namn.setAttribute('aria-hidden', 'true');
      s.b.namn.style.transform = flytta(r * (s.b.W + GLAPP));
      document.body.append(s.b.namn);
    }
    function slut(h, avbrutet) {
      var s = svep;
      if (!s || h.pointerId !== s.id) return;
      svep = null;
      if (!s.b || nu !== s.b) return;
      var b = s.b, f = s.spar[0], fart = f && h.timeStamp > f[0] ? (h.clientX - f[1]) / (h.timeStamp - f[0]) : 0, dit = -b.r;
      lage(b, s.mal ? s.dx || 0 : (s.dx || 0) * .22);
      if (!avbrutet && s.mal && (fart * dit > .35 || Math.abs(b.x) > b.W * .33 && fart * dit > -.2)) {
        b.vantar = s.mal.dataset.flik;
        b.klocka = setTimeout(function () { if (nu === b && b.vantar) tillbaka(b); }, 400);
        s.mal.click();
      } else tillbaka(b);
    }
    function tillbaka(b) {
      b.vantar = null; glid(b, 0, 240);
      b.sida.onfinish = function () { if (nu === b) stada(b); };
      b.klocka = setTimeout(b.sida.onfinish, 600);
    }
    window.addEventListener('pointerup', function (h) { slut(h, false); });
    window.addEventListener('pointercancel', function (h) { slut(h, true); });
  }

  /* ---------- Datorn ---------- */
  function paDatorn(fran, till, gor) {
    if (nu) nu.skipTransition();
    // Ligger menyn längst ner (surfplatteläget) går linjen uppåt därifrån. Ljuspunkten sitter under knappen man bytte till.
    var l = null, m = document.getElementById('side').getBoundingClientRect(), upp = m.top > innerHeight / 2;
    var b = document.querySelector('#side button[data-view="' + flikAv(till) + '"]'), k = b && b.getBoundingClientRect();
    rot.classList.add('fb-dator'); rot.classList.toggle('fb-upp', upp);
    rot.style.setProperty('--fb-meny', Math.round(Math.max(0, upp ? innerHeight - m.top : m.bottom)) + 'px');
    rot.style.setProperty('--fb-x', Math.round(k && k.width ? Math.max(20, Math.min(innerWidth - 20, k.left + k.width / 2)) : innerWidth / 2) + 'px');
    if (d2()) {
      var py = k && k.width ? k.top + k.height / 2 : innerHeight / 2, px = parseFloat(rot.style.getPropertyValue('--fb-x')), radie = Math.hypot(Math.max(px, innerWidth - px), Math.max(py, innerHeight - py)) * 1.04;
      rot.style.setProperty('--fb-klick', py + 'px'); rot.style.setProperty('--fb-radie', radie + 'px'); rot.style.setProperty('--fb-skala', radie / 294);
    }
    vantar = { till: till, gor: gor };
    var t = nu = document.startViewTransition(function () {
      // Kortens egen intoning hade gjort sidan tom bakom linjen. Klassen ligger kvar tills fliken göms, annars börjar intoningen då.
      document.querySelectorAll('main > .view').forEach(function (v) { v.classList.toggle('fb-stilla', v.dataset.view === till && !d2()); });
      if (vantar && vantar.gor === gor) { vantar = null; gor(); }
      l = ljus().rot; document.body.append(l);
      if (d2()) d2().byte(plats(till) >= plats(fran) ? 1 : -1, px, py); });
    function hoppa() { t.skipTransition(); }
    window.addEventListener('pointerdown', hoppa, true); window.addEventListener('wheel', hoppa, { passive: true });
    t.ready.catch(function () { /* hoppades över */ });
    function slut() {
      if (l) l.remove();
      window.removeEventListener('pointerdown', hoppa, true); window.removeEventListener('wheel', hoppa);
      if (nu === t) { nu = null; rot.classList.remove('fb-dator', 'fb-upp'); rot.style.removeProperty('--fb-meny'); ['--fb-x', '--fb-klick', '--fb-radie', '--fb-skala'].forEach(function (p) { rot.style.removeProperty(p); }); }
    }
    t.finished.then(slut, slut);
  }

  if (app) satSvep();
  window.HubFlikbyte = {
    pa: pa,
    /** Byter flik med rörelsen. gor = det vanliga bytet. */
    byt: function (fran, till, gor) {
      // Datorn byter en bildruta efter klicket. Hinner man klicka igen innan dess görs det första bytet nu, annars hade det kommit sist.
      if (vantar) { var v = vantar; vantar = null; fran = v.till; v.gor(); }
      if (fran === till || !pa() || !app && !document.startViewTransition) { if (app) klar(); gor(); return; }
      (app ? iAppen : paDatorn)(fran, till, gor);
    }
  };
})();
