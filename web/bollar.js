/* Bollarna: lampor och stickproppar som runda knappar med en krans av ljus, samma form som layouten Ringar i launcherns widget
 * Styrning (Niklas 2026-12-31: "speciellt boll varianten"). Ett val i kugghjulet, Visning: Bollar. Används av appens kort Lampor
 * och Stickproppar (appen.js) och av hubbens kort Enheter och Smarta hem (smart.js).
 *
 * Tryck tänder och släcker. Ringen dras runt för ljusstyrkan, och en släckt lampa tänds då direkt på det valda värdet.
 * Ett svep uppåt eller neråt rullar sidan även när det börjar på ringen, utom precis vid pricken. Annars skulle lamporna ändras
 * av misstag när man rullar.
 *
 * Google Home-högtalarna (hogtalare.js, Niklas 2027-01-01) är samma boll: ringen är volymen och mitten lyser när något spelas.
 *
 * Bollarna ligger kvar mellan uppdateringarna (rita() ändrar dem på plats), så att kransen kan fjädra till sitt nya läge.
 * Rörelsen går bara medan något ändras, aldrig i vila. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg', N = 45, START = 135, VARV = 270, STRECK = [];
  function pa(v, r) { v = v * Math.PI / 180; return (50 + r * Math.cos(v)).toFixed(2) + ' ' + (50 + r * Math.sin(v)).toFixed(2); }
  for (var i = 0; i < N; i++) { var g = START + VARV * i / (N - 1); STRECK.push('M' + pa(g, 40) + 'L' + pa(g, 47)); }
  var ALLA = STRECK.join('');
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function sv(tag, cls, attr) { var e = document.createElementNS(NS, tag); e.setAttribute('class', cls); Object.keys(attr || {}).forEach(function (k) { e.setAttribute(k, attr[k]); }); return e; }
  function satt(e, text) { if (e.textContent !== text) e.textContent = text; }
  var NF = [0, 1].map(function (d) { return new Intl.NumberFormat('sv-SE', { maximumFractionDigits: d }); });
  function watt(w) { return NF[w < 10 ? 1 : 0].format(w) + ' W'; }

  /* ---------- Kransen: ljuset fjädrar till sitt läge ---------- */
  var lugn = window.matchMedia('(prefers-reduced-motion: reduce)'), ror = [], ram = 0, sist = 0;
  function mala(b) {
    var f = Math.max(0, Math.min(1, b.f)), n = Math.round(f * N);
    if (n !== b.n) { b.n = n; b.tanda.setAttribute('d', STRECK.slice(0, n).join('')); }
    b.sken.style.opacity = f ? (0.35 + 0.65 * f).toFixed(3) : 0;
    if (b.prick) b.prick.setAttribute('transform', 'rotate(' + (START + VARV * f).toFixed(1) + ' 50 50)');
  }
  function steg(t) {
    var dt = Math.min(0.032, (t - sist) / 1000 || 0.016); sist = t;
    ror = ror.filter(function (b) {
      if (b.tag && b.tag.drar) return false;
      b.fart += (140 * (b.mal - b.f) - 14 * b.fart) * dt; b.f += b.fart * dt;
      var klar = Math.abs(b.mal - b.f) < 0.002 && Math.abs(b.fart) < 0.02;
      if (klar) { b.f = b.mal; b.fart = 0; }
      mala(b);
      return !klar;
    });
    ram = ror.length ? requestAnimationFrame(steg) : 0;
  }
  function till(b, mal) {
    b.mal = mal;
    if (lugn.matches) { b.f = mal; b.fart = 0; mala(b); return; }
    if (b.f === mal && !b.fart) { mala(b); return; }
    if (ror.indexOf(b) < 0) ror.push(b);
    if (!ram) { sist = performance.now(); ram = requestAnimationFrame(steg); }
  }

  /* ---------- Greppet om ringen ---------- */
  function grepp(b) {
    var e = b.knapp;
    function lage(ev) { var r = e.getBoundingClientRect(); return { x: ev.clientX - r.left - r.width / 2, y: ev.clientY - r.top - r.height / 2, r: r.width / 2 }; }
    e.addEventListener('pointerdown', function (ev) {
      b.dragen = false; b.tag = null;
      if (ev.button || !ev.isPrimary || !b.dimbar) return;
      var p = lage(ev), avst = Math.hypot(p.x, p.y) / p.r;
      if (avst < 0.62 || avst > 1.2) return;
      var v = (START + VARV * b.niva) * Math.PI / 180;
      b.tag = { id: ev.pointerId, p0: p, p: p, x: b.niva, nara: Math.hypot(p.x - Math.cos(v) * p.r * 0.87, p.y - Math.sin(v) * p.r * 0.87) < 30, drar: false };
    });
    e.addEventListener('pointermove', function (ev) {
      var t = b.tag; if (!t || ev.pointerId !== t.id) return;
      var p = lage(ev);
      if (!t.drar) {
        var dx = p.x - t.p0.x, dy = p.y - t.p0.y, l = Math.hypot(t.p0.x, t.p0.y);
        if (Math.hypot(dx, dy) < 6) return;
        var langs = Math.abs(dy * t.p0.x - dx * t.p0.y) / l, utat = Math.abs(dx * t.p0.x + dy * t.p0.y) / l;
        if (ev.pointerType !== 'mouse' && !t.nara && (Math.abs(dy) > Math.abs(dx) || utat > langs)) { b.tag = null; return; }
        t.drar = b.dragen = true; b.fart = 0;
        try { e.setPointerCapture(t.id); } catch (x) { /* pekaren är redan borta */ }
        b.rot.classList.add('drar');
      }
      ev.stopPropagation();                                        // en stapel av kort ska inte svepa samtidigt
      var g = (Math.atan2(p.y, p.x) - Math.atan2(t.p.y, t.p.x)) * 180 / Math.PI;
      if (g > 180) g -= 360; else if (g < -180) g += 360;
      t.x = Math.max(0, Math.min(1, t.x + g / VARV)); t.p = p;
      b.f = synligt(t.x); mala(b);
      b.rot.classList.add('pa'); satt(b.varde, procent(t.x) + ' %');
    });
    function slut(ev) {
      var t = b.tag; if (!t || ev.pointerId !== t.id) return;
      b.tag = null;
      if (!t.drar) return;
      b.rot.classList.remove('drar');
      b.mal = b.f;
      if (ev.type === 'pointerup' && procent(t.x) !== b.pct) b.api.dimma(b.d, procent(t.x)); else uppdatera(b, b.d, b.api, b.flera);
    }
    e.addEventListener('pointerup', slut); e.addEventListener('pointercancel', slut);
    e.addEventListener('touchmove', function (ev) { if (b.tag && b.tag.drar) { if (ev.cancelable) ev.preventDefault(); ev.stopPropagation(); } }, { passive: false });
  }
  function procent(x) { return Math.max(1, Math.round(x * 100)); }
  function synligt(x) { return 0.04 + 0.96 * x; }                  // 1 % ska synas

  /* ---------- En boll ---------- */
  function ny(d, typ) {
    var lampa = typ === 'lampa', hog = typ === 'hogtalare';
    var b = { f: 0, fart: 0, mal: 0, n: -1, niva: 0, rot: el('div', 'bo-en ' + (lampa || hog ? typ : 'uttag')) };
    var k = b.knapp = el('button', 'bo-boll'), s = sv('svg', 'bo-krans', { viewBox: '0 0 100 100', 'aria-hidden': 'true' });
    k.type = 'button'; k.setAttribute('role', 'switch');
    b.tanda = sv('path', 'bo-tanda'); b.tanda._utanHojd = true;
    s.append(sv('path', 'bo-streck', { d: ALLA }), b.tanda);
    b.sken = el('span', 'bo-sken');
    var mitt = el('span', 'bo-mitt'), ik = el('span', 'bo-ik');
    ik.innerHTML = window.HubKort.ikon(lampa || hog ? typ : 'uttag');
    b.varde = el('span', 'bo-varde'); b.varde._utanHojd = true;
    mitt.append(b.sken, ik, b.varde);
    k.append(mitt, s);
    b.svg = s; b.namn = el('b', 'bo-namn'); b.under = el('small', 'bo-under');
    b.rot.append(k, b.namn, b.under);
    k.addEventListener('click', function () { if (b.dragen) { b.dragen = false; return; } if (b.styr) b.api.klick(b.d); });
    grepp(b);
    return b;
  }
  /* Pricken på ringen, och ett osynligt reglage för tangentbord och skärmläsare */
  function dimdelar(b, pa) {
    if (pa === !!b.prick) return;
    if (!pa) { b.prick.remove(); b.reglage.remove(); b.prick = b.reglage = null; return; }
    b.prick = sv('g', 'bo-prick');
    b.prick.append(sv('circle', 'bo-glod', { cx: 93.5, cy: 50, r: 9 }), sv('circle', 'bo-punkt', { cx: 93.5, cy: 50, r: 5 }));
    b.svg.append(b.prick);
    var r = b.reglage = el('input', 'bo-reglage'), vanta = 0;
    r.type = 'range'; r.min = 1; r.max = 100;
    r.addEventListener('input', function () { clearTimeout(vanta); vanta = setTimeout(function () { b.api.dimma(b.d, Number(r.value)); }, 350); });
    b.rot.append(r);
  }
  function uppdatera(b, d, api, flera) {
    b.d = d; b.api = api; b.flera = flera;
    if (b.tag && b.tag.drar) return;                               // fingret bestämmer
    var typ = api.typ(d), hog = typ === 'hogtalare', lampa = typ === 'lampa', p = api.pa(d), pa = !!(p && d.online), l = lampa || hog ? api.ljus(d) : null, w = api.watt(d), ber = api.bekraftas(d);
    b.styr = !!(api.styrbar(d) && d.online && p != null); b.dimbar = b.styr && !!l;
    b.pct = pa && l ? api.procent(l) : 0; b.niva = b.pct / 100;
    var c = b.rot.classList;
    c.toggle('pa', pa); c.toggle('borta', !d.online); c.toggle('vantar', api.vantar(d)); c.toggle('fraga', ber); c.toggle('last', !b.styr);
    satt(b.namn, d.name);
    var v = !d.online ? 'Offline' : ber ? 'Stäng av?' : pa ? l ? b.pct + ' %' : w != null ? watt(w) : lampa ? 'Tänd' : 'På' : p == null ? w != null ? watt(w) : '–' : hog ? 'Tyst' : lampa ? 'Släckt' : 'Av';
    satt(b.varde, v);
    if (hog) { c.toggle('spelar', api.spelar(d)); b.knapp.title = b.styr ? api.gor(d) : ''; }
    satt(b.under, hog ? api.under(d) : d.automation && d.automation.length ? d.automation[0].text : d.online && !b.styr && flera ? 'låst' : lampa && l && pa && w ? watt(w) : '');
    b.knapp.setAttribute('aria-checked', String(pa)); b.knapp.disabled = !b.styr;
    b.knapp.setAttribute('aria-label', ber ? 'Tryck igen för att stänga av ' + d.name : d.name + ', ' + v);
    dimdelar(b, b.dimbar);
    if (b.reglage) { b.reglage.setAttribute('aria-label', (hog ? 'Volym för ' : 'Ljusstyrka för ') + d.name); if (document.activeElement !== b.reglage) b.reglage.value = b.pct || 1; }
    till(b, pa ? l ? synligt(b.niva) : 1 : 0);
  }

  /** Byter innehållet i en ruta utan att lyfta ut det som ska vara kvar, annars avbryts rörelser och drag. */
  function byt(host, barn) {
    barn = barn.map(function (x) { return x instanceof Node ? x : document.createTextNode(x); });
    [].slice.call(host.childNodes).forEach(function (x) { if (barn.indexOf(x) < 0) x.remove(); });
    var har = host.firstChild;
    barn.forEach(function (x) { if (x === har) har = har.nextSibling; else host.insertBefore(x, har); });
  }
  /** Ritar lista (enheter från smart.js) som bollar. nu = rutan från förra gången, eller null. Ger tillbaka samma ruta. */
  function rita(nu, lista, api) {
    var rot = nu || el('div', 'bo'), har = rot._bollar || {}, nya = {}, flera = lista.some(api.styrbar);
    byt(rot, lista.map(function (d) {
      var b = nya[d.id] = har[d.id] || ny(d, api.typ(d));
      uppdatera(b, d, api, flera);
      return b.rot;
    }));
    rot._bollar = nya;
    return rot;
  }
  window.HubBollar = { rita: rita, byt: byt };
})();
