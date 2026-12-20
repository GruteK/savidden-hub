/* Savidden Hub – kortmotorn. Samma kortsystem som Fordonshantering 2.0 (docs/design-riktlinjer.md §1–3):
 * rutnät med fasta platser, flytta i rubriken, ändra storlek i hörnen, fäll ihop, kugghjul per kort,
 * Lägg till kort per flik. Allt sparas i localStorage per flik och antal kolumner.
 *
 * Ett kort i HTML: <article class="kort" data-id="pris" data-w="1" data-h="1" data-ikon="blixt"
 *                    data-layouter="Diagram|Tabell"><h2>Rubrik <small>info</small></h2> … innehåll … </article>
 * data-h: 1–4 stora rutor (170 px) eller "a" (följ innehållet). Rutnätet har halva rader (1–8) och 6 kolumner på bred skärm;
 * data-w gäller 4 kolumner, data-w6 (valfri) 6 kolumner, annars 1→1 och övriga ×1,5. data-layouter: valfria layouter (första = standard).
 */
(function () {
  'use strict';

  var GAP = 16, HDR = 54;
  // Standard textstorlek (Niklas 2026-12-17: mindre som standard, går att ändra per kort och flik)
  var TS = 90;
  var IK = {
    blixt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    batteri: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M6 10v4M10 10v4"/>',
    plånbok: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/>',
    diagram: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
    kalender: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    tabell: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
    hus: '<path d="M3 11 12 4l9 7M5 10v10h14V10"/>',
    snö: '<path d="M12 2v20M4 6l16 12M20 6 4 18"/>',
    klocka: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    telefon: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
    lista: '<path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/>',
    kugg: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    lampa: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z"/>',
    uttag: '<path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4"/>',
    brand: '<path d="M12 22c4 0 7-3 7-7.5 0-3.5-2.5-5.5-4-8.5-.8 1.8-1.8 3-3.5 3.2.3-2.4-.6-4.7-2.5-7.2-.8 4.2-4 6.5-4 12.5C5 19 8 22 12 22z"/>',
    sensor: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"/>',
    kamera: '<path d="M15 10l5-3v10l-5-3z"/><rect x="2" y="6" width="13" height="12" rx="2"/>',
    varme: '<path d="M5 20V8a2 2 0 0 1 4 0v12M10 20V8a2 2 0 0 1 4 0v12M15 20V8a2 2 0 0 1 4 0v12M3 20h18M7 4c0-1 1-1 1-2M12 4c0-1 1-1 1-2M17 4c0-1 1-1 1-2"/>',
    spela: '<path d="M7 4v16l13-8z"/>',
    tidning: '<path d="M4 5h13v13a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2zM17 9h3v9a2 2 0 0 1-4 0M7 9h7M7 13h7M7 16h4"/>',
    pil: '<path d="m6 9 6 6 6-6"/>'
  };
  function svg(namn) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IK[namn] || IK.lista) + '</svg>';
  }

  var vyer = {};          // vy -> { rot, kort: {id: el}, def: {id: {w,h}}, ordning: [] }
  var onAndrad = function () {};
  var reducera = matchMedia('(prefers-reduced-motion: reduce)');

  function laeg() { return document.documentElement.dataset.mode || 'desktop'; }
  // Halva rader (Niklas 2026-12-16: finare rutnät): 2 rader + mellanrum = en gammal ruta (170 resp. 130 px)
  function rutH() { return laeg() === 'mobile' ? 57 : 77; }
  var MAXH = 8;
  function kolumner(rot) {
    var m = laeg(), w = rot.clientWidth || window.innerWidth;
    if (m === 'mobile') return 2;
    if (m === 'tablet') return window.innerWidth > window.innerHeight ? 4 : 2;
    if (w < 700) return 1;
    if (w < 1000) return 2;
    if (w < 1250) return 4;
    return 6;
  }

  /* ---------- Sparat läge ---------- */
  // data-lv på sektionen: höjs när en fliks standardlayout görs om, så att gamla sparade platser inte gäller längre
  function lv(vy) { var v = vyer[vy]; return v && v.rot.dataset.lv ? ':' + v.rot.dataset.lv : ''; }
  function nyckel(vy, kol) { return 'hub:kort2:' + vy + lv(vy) + ':' + kol; }
  function las(vy, kol) {
    try {
      var s = localStorage.getItem(nyckel(vy, kol));
      if (s) return JSON.parse(s) || {};
      if (lv(vy)) return {};
      // Flytta en sparad layout från det gamla rutnätet (hela rader) till halva rader
      var gammal = JSON.parse(localStorage.getItem('hub:kort:' + vy + ':' + kol) || 'null');
      if (!gammal) return {};
      Object.keys(gammal).forEach(function (id) {
        var c = gammal[id];
        if (c.y != null) c.y *= 2;
        if (typeof c.h === 'number') c.h *= 2;
      });
      return gammal;
    } catch (e) { return {}; }
  }
  function spara(vy, kol, s) { try { localStorage.setItem(nyckel(vy, kol), JSON.stringify(s)); } catch (e) { /* fullt */ } }
  function gemensamt(vy) { try { return JSON.parse(localStorage.getItem('hub:kortval:' + vy)) || {}; } catch (e) { return {}; } }
  function sparaGem(vy, g) { try { localStorage.setItem('hub:kortval:' + vy, JSON.stringify(g)); } catch (e) { /* fullt */ } }

  /* ---------- Bygg korten ---------- */
  function init(vy, rot) {
    var v = vyer[vy] = { vy: vy, rot: rot, kort: {}, def: {}, ordning: [] };
    rot.classList.add('rutnat');
    Array.prototype.forEach.call(rot.querySelectorAll(':scope > .kort'), function (k) {
      var id = k.dataset.id;
      v.ordning.push(id);
      var w4 = Number(k.dataset.w) || 1;
      v.def[id] = { w: w4, w6: Number(k.dataset.w6) || (w4 === 1 ? 1 : Math.round(w4 * 1.5)), h: k.dataset.h === 'a' ? 'a' : (Number(k.dataset.h) || 1) * 2 };
      bygg(v, k);
      v.kort[id] = k;
    });
    var fot = document.createElement('div');
    fot.className = 'rut-fot';
    fot.innerHTML = '<button type="button" class="knapp">+ Lägg till kort</button>';
    fot.firstChild.addEventListener('click', function () { laggTill(vy); });
    rot.after(fot);
    v.fot = fot;
    dra(v);
    new ResizeObserver(function () { if (!v.drar) layout(vy); }).observe(rot);
    // Innehåll som ritas om (tabeller, listor) ändrar höjden på kort som följer innehållet
    var vantar = false;
    new MutationObserver(function () {
      if (vantar || v.drar) return;
      vantar = true;
      requestAnimationFrame(function () { vantar = false; layout(vy); });
    }).observe(rot, { childList: true, subtree: true, characterData: true });
  }

  /* Lägg till ett kort efter start (t.ex. ett per enhet i Smarta hem). Finns id redan returneras det kortet. */
  function lagg(vy, k) {
    var v = vyer[vy];
    if (!v) return null;
    var id = k.dataset.id;
    if (v.kort[id]) return v.kort[id];
    v.rot.appendChild(k);
    v.ordning.push(id);
    var w4 = Number(k.dataset.w) || 1;
    v.def[id] = { w: w4, w6: Number(k.dataset.w6) || (w4 === 1 ? 1 : Math.round(w4 * 1.5)), h: k.dataset.h === 'a' ? 'a' : (Number(k.dataset.h) || 1) * 2 };
    bygg(v, k);
    v.kort[id] = k;
    return k;
  }

  function bygg(v, k) {
    var h2 = k.querySelector('h2');
    var hv = document.createElement('div');
    hv.className = 'kort-huv';
    hv.innerHTML = '<span class="kort-ik">' + svg(k.dataset.ikon) + '</span><span class="kort-rub"></span><span class="kort-info"></span>' +
      '<button type="button" class="kort-min" title="Fäll ihop">' + svg('pil') + '</button>' +
      '<button type="button" class="kort-kugg" title="Inställningar för kortet">' + svg('kugg') + '</button>';
    if (h2) {
      var info = h2.querySelector('small, .small');
      if (info) { hv.querySelector('.kort-info').appendChild(info); }
      hv.querySelector('.kort-rub').textContent = h2.textContent.trim();
      if (h2.id) { hv.querySelector('.kort-rub').id = h2.id; h2.removeAttribute('id'); }
      k.dataset.rubrik = h2.textContent.trim();
      var head = h2.parentElement.classList.contains('panel-head') ? h2.parentElement : null;
      h2.remove();
      if (head && !head.children.length) head.remove();
    }
    var inne = document.createElement('div');
    inne.className = 'kort-inne';
    while (k.firstChild) inne.appendChild(k.firstChild);
    k.append(hv, inne);
    ['nw', 'ne', 'sw', 'se'].forEach(function (h) {
      var d = document.createElement('i');
      d.className = 'kort-horn h-' + h;
      d.dataset.horn = h;
      k.appendChild(d);
    });
    hv.querySelector('.kort-min').addEventListener('click', function (e) {
      e.stopPropagation();
      var s = las(v.vy, v.kol), c = s[k.dataset.id] = s[k.dataset.id] || {};
      c.min = !c.min;
      spara(v.vy, v.kol, s);
      layout(v.vy);
      onAndrad(v.vy);
    });
    hv.querySelector('.kort-kugg').addEventListener('click', function (e) { e.stopPropagation(); panel(v.vy, k.dataset.id); });
  }

  /* ---------- Placering ---------- */
  function overlapp(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }
  /** Lägger kort utan sparad plats på första lediga ruta, i flikens ordning. */
  function platser(v) {
    var kol = v.kol, s = las(v.vy, kol), g = gemensamt(v.vy), pos = {}, lagda = [];
    v.ordning.forEach(function (id) {
      var c = s[id] || {}, d = v.def[id];
      if ((g[id] || {}).bort) return;
      var dw = kol >= 6 ? d.w6 : d.w, dh = d.h;
      if (kol <= 2 && !(d.w === 1 && (d.h === 2 || v.kort[id].dataset.halv))) {
        // Smal skärm: större kort tar hela bredden, kort utan diagram följer innehållet
        dw = kol;
        if (!v.kort[id].querySelector('.fyll')) dh = 'a';
        else if (dh > 4) dh = 4;
      }
      var w = Math.min(kol, c.w || dw), h = c.h || dh;
      var p = { id: id, w: w, h: h, x: c.x, y: c.y, min: !!c.min };
      if (p.x == null || p.y == null || p.x + w > kol) {
        p.x = null;
        for (var y = 0; p.x == null; y++) {
          for (var x = 0; x + w <= kol; x++) {
            var prov = { x: x, y: y, w: w, h: hojdRutor(v, p) };
            if (!lagda.some(function (q) { return overlapp(prov, rutor(v, q)); })) { p.x = x; p.y = y; break; }
          }
        }
      }
      pos[id] = p;
      lagda.push(p);
    });
    return pos;
  }
  function hojdRutor(v, p) {
    if (p.h !== 'a') return p.h;
    var px = (v.auto || {})[p.id] || 200;
    return Math.max(1, Math.ceil((px + GAP) / (rutH() + GAP)));
  }
  function rutor(v, p) { return { x: p.x, y: p.y, w: p.w, h: hojdRutor(v, p) }; }

  /** Flyttar kort som hamnar under ett annat rakt nedåt (bara de som krockar). */
  function knuffa(v, pos, fast) {
    var lista = Object.keys(pos).map(function (id) { return pos[id]; });
    for (var varv = 0; varv < 60; varv++) {
      var flytt = false;
      lista.sort(function (a, b) { return a.y - b.y || (a.id === fast ? -1 : b.id === fast ? 1 : 0); });
      for (var i = 0; i < lista.length; i++) {
        for (var j = 0; j < lista.length; j++) {
          var a = lista[i], b = lista[j];
          if (a === b || b.id === fast) continue;
          var ra = rutor(v, a), rb = rutor(v, b);
          if (overlapp(ra, rb) && (rb.y >= ra.y || a.id === fast)) { b.y = ra.y + ra.h; flytt = true; }
        }
      }
      if (!flytt) break;
    }
  }

  /* ---------- Rita ut ---------- */
  function layout(vy, tillfallig) {
    var v = vyer[vy];
    if (!v || !v.rot.offsetParent) return;
    var kol = kolumner(v.rot);
    if (kol !== v.kol) { v.kol = kol; }
    v.rot.style.setProperty('--kol', kol);
    var g = gemensamt(vy);
    // Mät korten som följer innehållet (i sin riktiga bredd)
    var colW = (v.rot.clientWidth - GAP * (kol - 1)) / kol;
    v.auto = v.auto || {};
    var pos = tillfallig || platser(v);
    Object.keys(v.kort).forEach(function (id) {
      var k = v.kort[id], p = pos[id];
      k.hidden = !p;
      if (!p) return;
      var gg = g[id] || {};
      var kr = k.querySelector('.kort-rub');
      if (gg.rub) { if (kr.textContent !== gg.rub) kr.textContent = gg.rub; k.dataset.egen = '1'; }
      else if (k.dataset.egen) { kr.textContent = k.dataset.rubrik || ''; delete k.dataset.egen; }
      k.style.setProperty('--ts', (gg.ts || TS) / 100);
      k.dataset.vald = gg.lay || '';
      k.classList.toggle('ihop', p.min);
      k.classList.toggle('folj', p.h === 'a');
      // Storleksklass som innehållet anpassar sig efter, i pixlar så att den gäller för 4 och 6 kolumner:
      // liten (smal och låg), bred (bred och låg), hog (smal och hög), stor. Följ innehållet räknas som hög.
      var bredPx = colW * p.w + GAP * (p.w - 1), smal = bredPx < 400 || (v.kol <= 2 && p.w === 1);
      var lag = p.h !== 'a' && p.h <= 2;
      k.dataset.storlek = smal ? (lag ? 'liten' : 'hog') : (lag ? 'bred' : 'stor');
      k.classList.toggle('liten', k.dataset.storlek === 'liten');
      if (p.h === 'a' && !p.min) {
        k.style.width = (colW * p.w + GAP * (p.w - 1)) + 'px';
        // Mät med höjd auto, annars växer kortet med sin egen gamla höjd
        var gammal = k.style.height;
        k.style.height = 'auto';
        v.auto[id] = Math.max(HDR + 40, k.offsetHeight);
        k.style.height = gammal;
      }
    });
    if (!tillfallig) { pos = platser(v); knuffa(v, pos); }
    // Effektiv rad: hopfällda kort tar bara rubrikens höjd, korten under i samma kolumner följer med
    var lista = Object.keys(pos).map(function (id) { return pos[id]; });
    lista.forEach(function (p) {
      var upp = 0;
      lista.forEach(function (q) {
        if (q === p || !q.min) return;
        var r = rutor(v, q);
        if (r.y + r.h <= p.y && q.x <= p.x && q.x + q.w >= p.x + p.w) upp += r.h - 1;
      });
      p.ey = p.y - upp;
      p.eh = p.min ? 1 : hojdRutor(v, p);
    });
    var maxRad = 0;
    lista.forEach(function (p) { maxRad = Math.max(maxRad, p.ey + p.eh); });
    var radH = [];
    for (var r = 0; r < maxRad; r++) {
      var tackt = lista.filter(function (p) { return p.ey <= r && p.ey + p.eh > r; });
      radH[r] = tackt.length && tackt.every(function (p) { return p.min; }) ? HDR : rutH();
    }
    function topp(rad) { var t = 0; for (var i = 0; i < rad; i++) t += radH[i] + GAP; return t; }
    var botten = 0;
    lista.forEach(function (p) {
      var k = v.kort[p.id];
      if (k.classList.contains('flyttas') || k.classList.contains('andras')) return;
      var t = topp(p.ey), h;
      if (p.min) h = HDR;
      else h = topp(p.ey + p.eh) - GAP - t; // följ innehållet: fyll ut till hela rader så att inga hål uppstår
      k.style.left = (p.x * (colW + GAP)) + 'px';
      k.style.top = t + 'px';
      k.style.width = (colW * p.w + GAP * (p.w - 1)) + 'px';
      k.style.height = h + 'px';
      botten = Math.max(botten, t + h);
    });
    v.rot.style.height = botten + 'px';
    v.colW = colW; v.radH = radH; v.topp = topp;
  }

  /* ---------- Flytta och ändra storlek ---------- */
  function dra(v) {
    var akt = null, hall = null;
    function cell(px, py) {
      var x = Math.round(px / (v.colW + GAP)), y = 0, t = 0;
      // närmaste rad utifrån radernas lägen när dragningen började
      var r = 0, bast = Infinity;
      for (r = 0; r < v.radH.length + 6; r++) {
        var tt = v.topp(Math.min(r, v.radH.length)) + Math.max(0, r - v.radH.length) * (rutH() + GAP);
        if (Math.abs(tt - py) < bast) { bast = Math.abs(tt - py); y = r; t = tt; }
      }
      return { x: x, y: y };
    }
    function start(e, k, horn) {
      var id = k.dataset.id, start = platser(v), p = start[id];
      var rect = k.getBoundingClientRect(), rot = v.rot.getBoundingClientRect();
      akt = { e0: e, k: k, id: id, horn: horn, start: start, p0: JSON.parse(JSON.stringify(p)),
        dx: e.clientX - rect.left, dy: e.clientY - rect.top, rot: rot, l0: rect.left - rot.left, t0: rect.top - rot.top,
        w0: rect.width, h0: rect.height, sist: null };
      v.drar = true;
      k.classList.add(horn ? 'andras' : 'flyttas');
      document.body.classList.add('kort-drar');
    }
    function flytta(e) {
      if (!akt) return;
      e.preventDefault();
      var rot = v.rot.getBoundingClientRect(), k = akt.k, pos = JSON.parse(JSON.stringify(akt.start)), p = pos[akt.id];
      if (!akt.horn) {
        var L = e.clientX - rot.left - akt.dx, T = e.clientY - rot.top - akt.dy;
        k.style.left = L + 'px'; k.style.top = T + 'px';
        var c = cell(L, T);
        p.x = Math.max(0, Math.min(v.kol - p.w, c.x)); p.y = Math.max(0, c.y);
      } else {
        var h = akt.horn, ex = e.clientX - rot.left, ey = e.clientY - rot.top;
        var l = akt.l0, t = akt.t0, r = akt.l0 + akt.w0, b = akt.t0 + akt.h0;
        if (h.indexOf('w') >= 0) l = Math.min(ex, r - 60); else r = Math.max(ex, l + 60);
        if (h.indexOf('n') >= 0) t = Math.min(ey, b - 40); else b = Math.max(ey, t + 40);
        k.style.left = l + 'px'; k.style.top = t + 'px'; k.style.width = (r - l) + 'px'; k.style.height = (b - t) + 'px';
        var cw = v.colW + GAP, ch = rutH() + GAP;
        var w = Math.max(1, Math.min(v.kol, Math.round((r - l + GAP) / cw)));
        var hh = Math.max(1, Math.min(MAXH, Math.round((b - t + GAP) / ch)));
        if (h.indexOf('w') >= 0) p.x = Math.max(0, akt.p0.x + akt.p0.w - w);
        if (h.indexOf('n') >= 0) p.y = Math.max(0, akt.p0.y + rutor(v, akt.p0).h - hh);
        p.w = w; p.h = hh; p.min = false;
      }
      var sig = p.x + ',' + p.y + ',' + p.w + ',' + p.h;
      if (sig === akt.sist) return;
      akt.sist = sig;
      knuffa(v, pos, akt.id);
      akt.pos = pos;
      layout(v.vy, pos);
    }
    function slut() {
      if (!akt) return;
      var k = akt.k, pos = akt.pos;
      k.classList.remove('flyttas', 'andras');
      document.body.classList.remove('kort-drar');
      if (pos) {
        var s = las(v.vy, v.kol);
        Object.keys(pos).forEach(function (id) {
          var c = s[id] = s[id] || {}, p = pos[id];
          c.x = p.x; c.y = p.y;
          if (id === akt.id) { c.w = p.w; c.h = p.h; c.min = p.min; }
        });
        spara(v.vy, v.kol, s);
      }
      akt = null; v.drar = false;
      layout(v.vy);
      onAndrad(v.vy);
    }
    v.rot.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      var horn = e.target.closest('.kort-horn'), huv = e.target.closest('.kort-huv');
      if (!horn && (!huv || e.target.closest('button'))) return;
      var k = e.target.closest('.kort');
      if (!k || v.kol < 1) return;
      if (e.pointerType === 'touch') {
        // Håll fingret still en halv sekund, sedan går kortet att dra (surfplatta och telefon)
        var x0 = e.clientX, y0 = e.clientY;
        clearTimeout(hall);
        hall = setTimeout(function () { start(e, k, horn && horn.dataset.horn); k.classList.add('lyft'); }, 450);
        var avbryt = function (ev) { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) > 10 && !akt) clearTimeout(hall); };
        document.addEventListener('pointermove', avbryt, { passive: true });
        document.addEventListener('pointerup', function upp() { clearTimeout(hall); document.removeEventListener('pointermove', avbryt); document.removeEventListener('pointerup', upp); }, { once: true });
        return;
      }
      e.preventDefault();
      start(e, k, horn && horn.dataset.horn);
    });
    v.rot.addEventListener('touchmove', function (e) { if (akt) e.preventDefault(); }, { passive: false });
    document.addEventListener('pointermove', flytta);
    document.addEventListener('pointerup', slut);
    document.addEventListener('pointercancel', slut);
  }

  /* ---------- Kugghjulet: panel mitt på skärmen ---------- */
  function panel(vy, id) {
    var v = vyer[vy], k = v.kort[id];
    var s = las(vy, v.kol), c = s[id] = s[id] || {}, g = gemensamt(vy), gg = g[id] = g[id] || {};
    var d = v.def[id], w = Math.min(v.kol, c.w || d.w), h = c.h || d.h;
    var lays = (k.dataset.layouter || '').split('|').filter(Boolean);
    var bg = document.createElement('div');
    bg.className = 'kp-bg';
    function val(lista, aktiv, fn) {
      var rad = document.createElement('div');
      rad.className = 'kp-val';
      lista.forEach(function (x) {
        var b = document.createElement('button');
        b.type = 'button';
        b.textContent = x[1];
        if (String(x[0]) === String(aktiv)) b.className = 'aktiv';
        b.addEventListener('click', function () { fn(x[0]); rita(); });
        rad.appendChild(b);
      });
      return rad;
    }
    function rad(etikett, inn) {
      var r = document.createElement('div');
      r.className = 'kp-rad';
      var e = document.createElement('span');
      e.className = 'kp-etikett';
      e.textContent = etikett;
      r.append(e, inn);
      return r;
    }
    function verkst() { spara(vy, v.kol, s); sparaGem(vy, g); layout(vy); onAndrad(vy); }
    function rita() {
      w = Math.min(v.kol, c.w || d.w); h = c.h || d.h;
      var ruta = document.createElement('div');
      ruta.className = 'kp';
      ruta.setAttribute('role', 'dialog');
      ruta.setAttribute('aria-label', 'Inställningar för kortet');
      var huv = document.createElement('div');
      huv.className = 'kp-huv';
      huv.innerHTML = '<b></b><button type="button" class="kp-stang" aria-label="Stäng">×</button>';
      huv.querySelector('b').textContent = gg.rub || k.dataset.rubrik;
      huv.querySelector('button').addEventListener('click', stang);
      var rub = document.createElement('input');
      rub.className = 'kp-rub';
      rub.value = gg.rub || '';
      rub.placeholder = k.dataset.rubrik;
      rub.addEventListener('change', function () { gg.rub = rub.value.trim() || undefined; verkst(); });
      var bredd = [];
      for (var i = 1; i <= v.kol; i++) bredd.push([i, String(i)]);
      var ts = document.createElement('div');
      ts.className = 'kp-val';
      ts.innerHTML = '<button type="button">A−</button><span></span><button type="button">A+</button>';
      ts.querySelector('span').textContent = (gg.ts || TS) + ' %';
      ts.children[0].addEventListener('click', function () { gg.ts = Math.max(70, (gg.ts || TS) - 10); verkst(); rita(); });
      ts.children[2].addEventListener('click', function () { gg.ts = Math.min(160, (gg.ts || TS) + 10); verkst(); rita(); });
      var bort = document.createElement('button');
      bort.type = 'button';
      bort.className = 'knapp fara';
      bort.textContent = 'Ta bort kortet';
      bort.addEventListener('click', function () { gg.bort = true; verkst(); stang(); });
      var kids = [huv, rad('Rubrik', rub)];
      if (lays.length > 1) kids.push(rad('Visning', val(lays.map(function (x) { return [x.toLowerCase(), x]; }), gg.lay || lays[0].toLowerCase(), function (x) { gg.lay = x; verkst(); })));
      kids.push(rad('Bredd', val(bredd, w, function (x) { c.w = x; verkst(); })));
      kids.push(rad('Höjd', val([['a', 'Följ innehållet']].concat([1, 2, 3, 4, 5, 6, 7, 8].map(function (n) { return [n, String(n)]; })), h, function (x) { c.h = x === 'a' ? 'a' : Number(x); c.min = false; verkst(); })));
      kids.push(rad('Textstorlek', ts));
      var fot = document.createElement('div');
      fot.className = 'kp-fot';
      fot.appendChild(bort);
      kids.push(fot);
      ruta.replaceChildren.apply(ruta, kids);
      bg.replaceChildren(ruta);
    }
    function stang() { bg.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') stang(); }
    bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.addEventListener('keydown', esc);
    rita();
    document.body.appendChild(bg);
    bg.querySelector('.kp-stang').focus();
  }

  /* ---------- Lägg till kort ---------- */
  function laggTill(vy) {
    var v = vyer[vy], g = gemensamt(vy);
    var bg = document.createElement('div');
    bg.className = 'kp-bg';
    var ruta = document.createElement('div');
    ruta.className = 'kp';
    ruta.innerHTML = '<div class="kp-huv"><b>Lägg till kort</b><button type="button" class="kp-stang" aria-label="Stäng">×</button></div>';
    var borta = v.ordning.filter(function (id) { return (g[id] || {}).bort; });
    var lista = document.createElement('div');
    lista.className = 'kp-lista';
    if (!borta.length) lista.innerHTML = '<p class="dov">Alla kort på fliken visas redan.</p>';
    borta.forEach(function (id) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'kp-post';
      b.innerHTML = svg(v.kort[id].dataset.ikon) + '<span></span>';
      b.querySelector('span').textContent = (g[id] || {}).rub || v.kort[id].dataset.rubrik;
      b.addEventListener('click', function () {
        delete g[id].bort; sparaGem(vy, g);
        var s = las(vy, v.kol); if (s[id]) { delete s[id].x; delete s[id].y; } spara(vy, v.kol, s);
        stang(); layout(vy); onAndrad(vy);
      });
      lista.appendChild(b);
    });
    var aterst = document.createElement('button');
    aterst.type = 'button';
    aterst.className = 'knapp';
    aterst.textContent = 'Återställ flikens layout';
    aterst.addEventListener('click', function () { aterstall(vy); stang(); });
    var fot = document.createElement('div');
    fot.className = 'kp-fot';
    fot.appendChild(aterst);
    ruta.append(lista, fot);
    bg.appendChild(ruta);
    function stang() { bg.remove(); }
    ruta.querySelector('.kp-stang').addEventListener('click', stang);
    bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.body.appendChild(bg);
  }

  function aterstall(vy) {
    Object.keys(localStorage).forEach(function (k) {
      if (k.indexOf('hub:kort:' + vy + ':') === 0 || k === 'hub:kortval:' + vy) localStorage.removeItem(k);
    });
    layout(vy);
    onAndrad(vy);
  }

  /** Textstorlek för hela fliken: sätter alla kort på fliken och nollar kortens egna. */
  function textSida(vy, steg) {
    var g = gemensamt(vy), v = vyer[vy], nu = (g._sida || TS) + steg * 10;
    nu = Math.max(70, Math.min(160, nu));
    g._sida = nu;
    v.ordning.forEach(function (id) { g[id] = g[id] || {}; g[id].ts = nu; });
    sparaGem(vy, g);
    layout(vy); onAndrad(vy);
    return nu;
  }
  function textSidaNu(vy) { return gemensamt(vy)._sida || TS; }
  function layoutVal(vy, id) { return (gemensamt(vy)[id] || {}).lay || ''; }

  window.HubKort = {
    init: init, lagg: lagg, layout: layout, aterstall: aterstall, laggTill: laggTill, textSida: textSida, textSidaNu: textSidaNu,
    layoutVal: layoutVal, ikon: svg,
    onAndrad: function (fn) { onAndrad = fn; },
    reduceraRorelse: function () { return reducera.matches; }
  };
})();
