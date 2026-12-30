/* Teman för alla avdelningar (Niklas 2026-12-17): Mörk (som förut), Ljus och Dynamisk, där bakgrunden
 * pendlar mjukt mellan färger man väljer själv. Jessis tema (2026-12-25) är Dynamisk i fasta lila toner. Grafit (2026-12-25) är en ljusare mörk, efter Bonway Fordonshanterings Grafit. Skiffer (2026-12-30) är Grafit i mörkt gråblått, som i launchern. Väljs i toppmenyn bakom prickarna (och i svepmenyn på mobilen).
 * Laddas i <head> utan defer så att rätt tema sitter innan sidan ritas (ingen blinkning).
 * Sparas i localStorage: hub:tema = mork|grafit|skiffer|ljus|dyn|jessi, hub:tema:farger = ["#rrggbb", ...]. */
(function () {
  'use strict';
  var NYCKEL = 'hub:tema', FNYCKEL = 'hub:tema:farger';
  var TEMAN = [
    { id: 'mork', namn: 'Mörk' },
    { id: 'grafit', namn: 'Grafit' },
    { id: 'skiffer', namn: 'Skiffer' },
    { id: 'ljus', namn: 'Ljus' },
    { id: 'dyn', namn: 'Dynamisk' },
    { id: 'jessi', namn: 'Jessis tema' }
  ];
  var STD = ['#3CC8B4', '#6AA6FF', '#B06AFF', '#F5B83D'];
  var JESSI = ['#8B5CF6', '#C77DFF', '#E08AC8', '#6D5AE6']; // violett, orkidé, rosa, indigo
  var BYTE_MS = 9000;
  var rot = document.documentElement;
  // Färgerna står still i Androidappen: övergången räknade om hela sidans utseende i varje bildruta
  var lugn = window.HubAppen ? { matches: true } : window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  function las(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function spara(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* privat läge */ } }
  function hex(v) { return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v); }

  function tema() { var t = las(NYCKEL); return TEMAN.some(function (x) { return x.id === t; }) ? t : 'mork'; }
  function farger() {
    var f; try { f = JSON.parse(las(FNYCKEL) || 'null'); } catch (e) { f = null; }
    f = Array.isArray(f) ? f.filter(hex).slice(0, 4) : [];
    return f.length >= 2 ? f : STD.slice();
  }

  /* ---------- Stilmall som inte kom fram hämtas igen ---------- */
  // Utan den står sidan helt utan utseende tills man laddar om (hände 2026-12-26). Den trasiga tas bort först när en ny är på plats.
  var VANTA = [300, 1500, 4000, 10000];
  function tomMall(l) { try { return !l.sheet || !l.sheet.cssRules.length; } catch (e) { return true; } }
  function hamtaMall(l, varv) {
    setTimeout(function () {
      var ny = l.cloneNode(), u = new URL(l.href);
      u.searchParams.set('om', varv + 1);
      ny.href = u.href;
      ny.onload = ny.onerror = function () {
        if (!tomMall(ny)) { l.remove(); return; }
        ny.remove();
        if (varv + 1 < VANTA.length) hamtaMall(l, varv + 1);
        else window.addEventListener('online', function () { hamtaMall(l, 0); }, { once: true });
      };
      l.after(ny);
    }, VANTA[varv]);
  }
  // Skript väntar på stilmallarna före dem i <head>, så här är de redan hämtade eller misslyckade.
  document.querySelectorAll('link[rel="stylesheet"]').forEach(function (l) {
    if (new URL(l.href).origin === location.origin && tomMall(l)) hamtaMall(l, 0);
  });

  function rorlig(t) { return t === 'dyn' || t === 'jessi'; }
  function glimrar(t) { return t === 'jessi' || t === 'grafit' || t === 'skiffer'; }

  /* ---------- Dynamisk och Jessis tema: byt färgpar med jämna mellanrum, CSS gör övergången (@property --dA/--dB/--dC) ---------- */
  var tick = null, steg = 0;
  /** Färgerna ärvs inte (se styles.css), så pricken i temaknappen får dem för sig. */
  function satsFarger() {
    var f = tema() === 'jessi' ? JESSI : farger(), n = f.length;
    [rot, document.querySelector('.tema-knapp-prov')].forEach(function (e) {
      if (e) ['--dA', '--dB', '--dC'].forEach(function (p, i) { e.style.setProperty(p, f[(steg + i) % n]); });
    });
  }
  function startaDyn() {
    stoppaDyn();
    steg = 0; satsFarger();
    if (lugn.matches) return; // reducerad rörelse: färgerna står still
    tick = setInterval(function () { if (document.hidden) return; steg++; satsFarger(); }, BYTE_MS);
  }
  /* Jessis tema: färglinje och blänk på ett kort i taget (Niklas 2026-12-25), slumpat bland dem som syns, helst ett som inte
   * har lyst på länge. Grafit har samma linje, tunn och silvergrå utan blänk (2026-12-28), och Skiffer har den i isblått. Klassen sitter bara på det kortet och bara medan ljuset går, så att inget ritas om i pausen. */
  var glimT = null, glimTick = null, GLIM_FORST = 9000, GLIM_VAR = 63000; // ungefär en gång i minuten
  var GLIM_MS = 6200; // lite längre än den längsta rörelsen i styles.css
  var glimKort = null, glimSenast = new WeakMap(), glimVarv = 0;
  function slack() { clearTimeout(glimT); if (glimKort) glimKort.classList.remove('glimmer'); glimKort = null; }
  /** Minst 60 % av kortet syns, det ligger framme i sin stapel och inget annat (meny, ruta) ligger över mitten. */
  function kortSyns(k) {
    var r = k.getBoundingClientRect(), yta = r.width * r.height;
    if (!yta || k.closest('[inert]') || getComputedStyle(k).visibility === 'hidden') return false;
    var v = Math.max(0, r.left), h = Math.min(innerWidth, r.right), u = Math.max(0, r.top), n = Math.min(innerHeight, r.bottom);
    if (h <= v || n <= u || (h - v) * (n - u) < yta * .6) return false;
    return k.contains(document.elementFromPoint((v + h) / 2, (u + n) / 2));
  }
  function valjKort() {
    var syns = [].filter.call(document.querySelectorAll('.kort'), kortSyns);
    syns.sort(function (a, b) { return (glimSenast.get(a) || 0) - (glimSenast.get(b) || 0); });
    return syns[Math.floor(Math.random() * Math.ceil(syns.length / 2))] || null;
  }
  function glimma(om) {
    slack();
    glimT = setTimeout(function () {
      glimKort = valjKort();
      if (!glimKort) return;
      glimSenast.set(glimKort, ++glimVarv);
      glimKort.classList.add('glimmer');
      glimT = setTimeout(slack, GLIM_MS);
    }, om);
  }
  function stoppaGlim() { clearInterval(glimTick); glimTick = null; slack(); }
  function startaGlim() {
    stoppaGlim();
    if (lugn.matches) return;
    glimma(GLIM_FORST);
    glimTick = setInterval(function () { if (!document.hidden) glimma(0); }, GLIM_VAR);
  }
  function stoppaDyn() {
    if (tick) clearInterval(tick); tick = null;
    ['--dA', '--dB', '--dC'].forEach(function (p) { rot.style.removeProperty(p); });
  }

  function anvand(t) {
    rot.setAttribute('data-tema', t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', t === 'ljus' ? '#f2f3f5' : t === 'jessi' ? '#1a1029' : t === 'grafit' ? '#2f3032' : t === 'skiffer' ? '#18212a' : '#0f0f0f');
    if (rorlig(t)) startaDyn(); else stoppaDyn();
    if (glimrar(t)) startaGlim(); else stoppaGlim();
    markera(t);
  }
  function markera(t) {
    document.querySelectorAll('[data-tema-val]').forEach(function (b) {
      var p = b.getAttribute('data-tema-val') === t;
      b.classList.toggle('aktiv', p); b.setAttribute('aria-checked', String(p));
    });
    document.querySelectorAll('.tema-farger').forEach(function (e) { e.hidden = t !== 'dyn'; });
    document.querySelectorAll('.tema-knapp-namn').forEach(function (e) {
      e.textContent = TEMAN.filter(function (x) { return x.id === t; })[0].namn;
    });
  }
  function valj(t) { spara(NYCKEL, t); anvand(t); }

  anvand(tema());

  /* ---------- Väljaren (samma byggsten i toppmenyn och i svepmenyn) ---------- */
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function valjare(radKlass) {
    var box = el('div', 'tema-val');
    box.setAttribute('role', 'radiogroup'); box.setAttribute('aria-label', 'Tema');
    TEMAN.forEach(function (x) {
      var b = el('button', radKlass + ' tema-' + x.id);
      b.type = 'button'; b.setAttribute('role', 'radio'); b.setAttribute('data-tema-val', x.id);
      b.appendChild(el('span', 'tema-prov'));
      b.appendChild(el('span', 'tema-namn', x.namn));
      b.addEventListener('click', function (e) { e.stopPropagation(); valj(x.id); });
      box.appendChild(b);
    });
    // Färgerna för Dynamisk: fyra rutor man klickar på för att välja färg
    var fb = el('div', 'tema-farger');
    fb.appendChild(el('span', 'tema-farger-rub', 'Färger'));
    var rad = el('div', 'tema-farger-rad');
    farger().concat(STD).slice(0, 4).forEach(function (f, i) {
      var lab = el('label', 'tema-farg');
      var inp = el('input'); inp.type = 'color'; inp.value = f.toLowerCase();
      inp.setAttribute('aria-label', 'Färg ' + (i + 1));
      inp.addEventListener('click', function (e) { e.stopPropagation(); });
      inp.addEventListener('input', function () {
        var alla = Array.prototype.map.call(rad.querySelectorAll('input'), function (x) { return x.value; });
        spara(FNYCKEL, JSON.stringify(alla));
        document.querySelectorAll('.tema-farger-rad').forEach(function (r) {
          if (r !== rad) r.querySelectorAll('input').forEach(function (x, j) { x.value = alla[j]; });
        });
        if (tema() === 'dyn') satsFarger();
      });
      lab.appendChild(inp);
      rad.appendChild(lab);
    });
    var aterst = el('button', 'tema-aterst', 'Standard');
    aterst.type = 'button';
    aterst.addEventListener('click', function (e) {
      e.stopPropagation();
      spara(FNYCKEL, JSON.stringify(STD));
      document.querySelectorAll('.tema-farger-rad').forEach(function (r) { r.querySelectorAll('input').forEach(function (x, j) { x.value = STD[j].toLowerCase(); }); });
      if (tema() === 'dyn') satsFarger();
    });
    rad.appendChild(aterst);
    fb.appendChild(rad);
    box.appendChild(fb);
    return box;
  }

  function toppmeny() {
    var avd = document.querySelector('.menyrad .avdgrupp');
    if (!avd || document.querySelector('.temagrupp')) return;
    var g = el('div', 'avdgrupp temagrupp');
    var knapp = el('button', 'mv avd tema-knapp');
    knapp.type = 'button'; knapp.setAttribute('aria-haspopup', 'true'); knapp.setAttribute('aria-expanded', 'false');
    knapp.title = 'Byt tema';
    knapp.appendChild(el('span', 'tema-prov tema-knapp-prov'));
    knapp.appendChild(el('span', 'tema-knapp-namn'));
    var ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
    s.setAttribute('class', 'pil'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', 'm6 9 6 6 6-6');
    s.appendChild(p); knapp.appendChild(s);
    var rull = el('div', 'rull tema-rull');
    rull.appendChild(valjare('rv'));
    rull.addEventListener('click', function (e) { e.stopPropagation(); });
    g.append(knapp, rull);
    // Bakom prickarna (Niklas 2026-12-25). Sidor utan #dolda har väljaren bredvid Avdelning.
    var dolda = document.getElementById('dolda');
    if (dolda) dolda.prepend(g); else avd.after(g);
    if (rorlig(tema())) satsFarger();
    function satt(ut) { g.classList.toggle('oppen', ut); knapp.setAttribute('aria-expanded', String(ut)); }
    knapp.addEventListener('click', function (e) { e.stopPropagation(); avd.classList.remove('oppen'); satt(!g.classList.contains('oppen')); });
    document.addEventListener('click', function (e) { if (!g.contains(e.target)) satt(false); }, true);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') satt(false); });
    markera(tema());
  }

  if (lugn.addEventListener) lugn.addEventListener('change', function () { if (rorlig(tema())) startaDyn(); if (glimrar(tema())) startaGlim(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', toppmeny); else toppmeny();
  // Andra flikar/fönster byter med
  window.addEventListener('storage', function (e) { if (e.key === NYCKEL || e.key === FNYCKEL) anvand(tema()); });

  window.HubTema = {
    tema: tema,
    valj: valj,
    /* Svepmenyn: rubrik + väljare */
    svepDel: function () {
      var d = el('div', 'svep-tema');
      d.appendChild(el('div', 'svep-rub', 'Tema'));
      d.appendChild(valjare('svep-tema-knapp'));
      setTimeout(function () { markera(tema()); }, 0);
      return d;
    }
  };
})();
