/* Animerad logga: "Savidden" i skyltens skrivstil och en släng under (formerna genereras av tools/logga.py).
 * Filen läggs in i sidan i stället för <img src="icons/logo.svg"> så att färgerna följer temat.
 *
 * Samma animation som widgeten Savidden i GK Launcher (Niklas 2026-12-28, ui/LoggaWidget.kt där): en ljuspunkt skriver
 * namnet, flyger tillbaka och sätter pricken över i, och slår ner i slängen som far ut åt båda hållen. Sedan står namnet
 * still och bara slängen rör sig lite. Spelas när loggan visas och vid tryck, och slängen när man pekar på den.
 * Ritas på en egen duk ovanpå loggan, så att inget annat på sidan ritas om. Vilar när loggan inte syns.
 * Vid reducerad rörelse, eller om något går fel, visas loggan stilla. */
(function () {
  'use strict';
  var imgs = document.querySelectorAll('img[src^="icons/logo.svg"]');
  if (!imgs.length || !window.fetch || !window.DOMParser) return;

  // Pennans väg: [bredd, punkter mitt i linjen]. Byts formerna i tools/skylttext.json måste de ritas om.
  var SKRIV = [
    [11.5, '58,26.2 62,26.2 67.5,22 68.5,16.5 64,11.8 56,10.3 47,12 40,18 39,24.5 42.5,30.5 48,36.5 53,42.5 54.5,49 51,55 42,60 31,62.3 20,61 11.5,56 9.5,49 12.5,42.5 20,37.8 28,36.6 35,39 38.5,43.5 36.5,47.7 32.2,48.6'],
    [7.6, '78,34.6 72.5,33.4 66.5,37.8 63.2,43.8 63.2,49 66.8,51 71.2,49 76.5,43.5 80.5,36.5 84.5,33.2 82,39 78.2,45 78,49 80.5,51 85,49.7 92,43 96,36 94,33.8'],
    [7, '93.2,33.5 98.5,33 96.5,38 92.8,44 91.6,48.5 94,51 99,48.8 105,42.5 107.8,36 106.8,32 107.6,37.5 111,37 114.5,33.4 119.5,33.2 115.5,39 111.5,45 110.5,49 113,50.6 117.5,49 123,44'],
    [7, '139,35 134,33.4 128,36.5 123.5,43 123,48.5 126.5,50.7 131,48.5 137,42.5 141,34.5 147,26 153,19 158.5,15.8 160.7,18.5 157,24.5 150,30 144.5,35.5 140,42.5 137,48 139.5,50.6 144,48.8 149,44'],
    [7, '164.5,35 159.5,33.4 153.5,36.5 149,43 148.5,48.5 152,50.7 156.5,48.5 162.5,42.5 166.7,34.5 172.7,26 178.5,19 184.2,16 186.2,18.7 182.5,24.7 175.5,30.2 170,36 165.5,43 162.5,48.5 165,51 169.5,49 175,44.5'],
    [7, '174,44.5 181,42.6 187.5,39.8 190.6,36 187.5,33.3 181,35.3 176,40.5 173.8,46.5 176,50.5 181,51 188,48 194.5,42 199.5,36 202.5,34'],
    [7, '203,33.8 200.5,38 196.5,45 192.5,51.8 196.5,45 203,38.3 209,34.7 215,34.3 216.3,37.5 212.5,43 209.2,49.5 210,55 215,57.8 220.5,56 224.6,51']
  ];
  // Slängen: vänster ögla, höger övre, höger nedre och den lilla kroken, som börjar när öglan är framme
  var DRAG = [
    [5, '107,61.2 95,64 80,68 66,70.2 57,69.3 53.8,66 58,62 68,59 82,58.2 95,59.3 107,62 116,64.3 123.3,66.4'],
    [5, '107,61.2 120,59.4 135,57.6 152,56.2 168,57.6 180.6,60.7'],
    [5, '107,61.2 118,60.2 132,60.8 148,63.2 165,66.4 180,67.6 190,66.2 195.5,63 194,60.2'],
    [5, '123.3,66.2 113,66 105,67.6 100,70.5 100.3,73.2 105,74 110.3,73']
  ];
  var X = 5, Y = 7, B = 222, H = 69, KORS = [107, 61.2], PRICKEN = [121.4, 26.6], VIT = [255, 255, 255];
  // Tider i sekunder: skriver, svalnar, pricken landar, slaget i slängen, ljussvepet, klart
  var FRAN = 0.2, TILL = 1.85, SVALNAR = 0.4, PRICK = 2.15, SLAG = 2.34, UT = 0.55, SVEP = 2.55, SLUT = 4.2, GLODER = 150;
  var sin = Math.sin, cos = Math.cos, exp = Math.exp, PI = Math.PI;

  function kl(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function mjuk(p) { p = kl(p); return p * p * (3 - 2 * p); }
  function bage(a, b, p, h) { return [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p - h * 4 * p * (1 - p)]; }
  function rgba(c, a) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a.toFixed(3) + ')'; }
  function bland(a, b, p) { return [a[0] + (b[0] - a[0]) * p, a[1] + (b[1] - a[1]) * p, a[2] + (b[2] - a[2]) * p]; }

  /** Mjuk kurva genom punkterna (Catmull-Rom) som en tät linje, med längden fram till varje punkt. */
  function linje(d) {
    var p = d[1].split(' ').map(function (s) { return s.split(',').map(Number); }), ut = [p[0]], l = [0];
    for (var i = 0; i < p.length - 1; i++) {
      var a = p[Math.max(i - 1, 0)], b = p[i], c = p[i + 1], e = p[Math.min(i + 2, p.length - 1)];
      for (var k = 1; k <= 10; k++) {
        var t = k / 10, q = [0, 0], f = ut[ut.length - 1];
        for (var j = 0; j < 2; j++) q[j] = 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - e[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + e[j]) * t * t * t);
        l.push(l[l.length - 1] + Math.hypot(q[0] - f[0], q[1] - f[1]));
        ut.push(q);
      }
    }
    return { bredd: d[0], p: ut, l: l, langd: l[l.length - 1] };
  }
  function plats(s, l) {
    var i = 1;
    while (i < s.l.length - 1 && s.l[i] < l) i++;
    return bage(s.p[i - 1], s.p[i], kl((l - s.l[i - 1]) / (s.l[i] - s.l[i - 1] || 1)), 0);
  }

  var skrivna, dragen, vagen, hela, gnistor;
  function forbered() {
    if (skrivna) return;
    skrivna = SKRIV.map(linje); dragen = DRAG.map(linje); vagen = []; gnistor = []; hela = 0;
    skrivna.forEach(function (s, i) {
      if (i) {
        // Ett hopp genom luften till nästa bokstav
        var f = skrivna[i - 1].p, a = f[f.length - 1], b = s.p[0], l = Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.7;
        if (l > 3) { vagen.push({ fran: hela, till: hela + l, a: a, b: b }); hela += l; }
      }
      vagen.push({ fran: hela, till: hela + s.langd, s: s }); hela += s.langd;
    });
    var r = Math.random, i, v, fart, t;
    for (i = 0; i < 110; i++) {
      t = FRAN + (TILL - FRAN) * (i + r()) / 110; v = r() * 2 * PI; fart = 14 + 75 * r() * r();
      gnistor.push({ t: t, p: punkt(t), v: [cos(v) * fart, sin(v) * fart - 8], liv: 0.35 + 0.55 * r(), r: 0.25 + 0.4 * r(), vit: r() < 0.4 });
    }
    // När pricken landar och när slängen slår ut
    for (i = 0; i < 16; i++) {
      v = PI * i / 8; fart = 45 + 30 * r();
      gnistor.push({ t: PRICK, p: PRICKEN, v: [cos(v) * fart, sin(v) * fart], liv: 0.5, r: 0.45, vit: i % 2 === 0 });
    }
    for (i = 0; i < 64; i++) gnistor.push({ t: SLAG + 0.05 * r(), p: KORS, v: [(i % 2 ? -1 : 1) * (40 + 330 * r()), -75 + 110 * r()], liv: 0.5 + 0.6 * r(), r: 0.3 + 0.5 * r(), vit: r() < 0.35 });
  }

  /** Hur långt på vägen ljuspunkten har kommit: mjuk start och mjukt slut. */
  function langs(t) { var p = kl((t - FRAN) / (TILL - FRAN)); return hela * (p - 0.7 * sin(2 * PI * p) / (2 * PI)); }

  /** Ljuspunktens plats: skriver, flyger till pricken, slår ner i slängen. */
  function punkt(t) {
    if (t < TILL) {
      var l = langs(t), i = 0;
      while (i < vagen.length - 1 && l >= vagen[i].till) i++;
      var b = vagen[i];
      return b.s ? plats(b.s, l - b.fran) : bage(b.a, b.b, (l - b.fran) / (b.till - b.fran), 9);
    }
    if (t < PRICK) { var s = skrivna[skrivna.length - 1].p; return bage(s[s.length - 1], PRICKEN, mjuk((t - TILL) / (PRICK - TILL)), 26); }
    var p = kl((t - PRICK) / (SLAG - PRICK));
    return bage(PRICKEN, KORS, p * p, 0);
  }

  /** Var en punkt i slängen är just nu. Vågen är störst längst ut, och slaget rullar ut från korsningen. */
  function bolja(x, y, t, v) {
    var ut = Math.min(Math.abs(x - KORS[0]) / 85, 1.1), vila = 1.7 * mjuk((v - SLAG) / 2.5) * (0.3 + 0.7 * ut); // större än i launchern, loggan är mindre här
    var dy = vila * (1.25 * sin(x * 0.045 - v * 1.25) + 0.55 * sin(x * 0.024 + v * 0.8));
    if (t < SLUT) { var d = Math.max(t - SLAG, 0); dy += 7 * ut * exp(-2.7 * d) * mjuk((SLUT - t) / 0.5) * sin(ut * 4.2 - d * 13); }
    return [x + vila * 0.7 * sin(v * 0.7 + y * 0.08), y + dy];
  }

  /** Linjen s från längden a till b. */
  function dra(c, s, a, b, flytta) {
    function till(o, forst) { if (flytta) o = flytta(o); if (forst) c.moveTo(o[0], o[1]); else c.lineTo(o[0], o[1]); }
    c.beginPath(); till(plats(s, a), true);
    for (var i = 0; i < s.l.length; i++) if (s.l[i] > a && s.l[i] < b) till(s.p[i]);
    till(plats(s, b)); c.stroke();
  }

  function ritaNamn(c, f, t) {
    // Slaget: hela namnet hoppar till och fjädrar tillbaka
    var h = t < SLAG ? 0 : exp(-5.5 * (t - SLAG)) * sin(15 * (t - SLAG)), k = 1 + 0.055 * h;
    c.save();
    c.translate(KORS[0], KORS[1] - 2.2 * h); c.scale(k, k); c.translate(-KORS[0], -KORS[1]);
    if (t >= TILL + SVALNAR) { c.fillStyle = rgba(f.namn, 1); c.fill(f.bokstaver); }
    else if (t > FRAN) {
      // Det skrivna så långt, inuti bokstäverna: nyss skrivet glöder i accentfärgen och svalnar
      c.save(); c.clip(f.bokstaver);
      var nu = langs(t), efter = kl((t - TILL) / SVALNAR) * GLODER;
      vagen.forEach(function (b) {
        if (!b.s || nu <= b.fran) return;
        var slut = Math.min(nu - b.fran, b.s.langd);
        c.lineWidth = b.s.bredd; c.strokeStyle = rgba(f.namn, 1); dra(c, b.s, 0, slut);
        for (var i = 0; i < 7; i++) {
          var fran = nu + efter - GLODER * (1 - i / 7) - b.fran;
          if (fran >= slut) continue;
          c.strokeStyle = rgba(bland(f.accent, f.ljus, i / 9), 0.34); dra(c, b.s, Math.max(fran, 0), slut);
        }
      });
      c.restore();
    }
    if (t >= PRICK) {
      // Pricken landar stor och fjädrar till rätt storlek
      var p = t - PRICK, s = 1 + 1.3 * exp(-9 * p) * cos(17 * p);
      c.save(); c.translate(PRICKEN[0], PRICKEN[1]); c.scale(s, s); c.translate(-PRICKEN[0], -PRICKEN[1]);
      c.fillStyle = rgba(bland(f.accent, f.namn, mjuk(p / 0.6)), 1); c.fill(f.prick); c.restore();
      if (p < 0.5) {
        c.lineWidth = 1.3 * (1 - p / 0.5); c.strokeStyle = rgba(f.accent, 0.7 * (1 - p / 0.5));
        c.beginPath(); c.arc(PRICKEN[0], PRICKEN[1], 4 + 26 * mjuk(p / 0.5), 0, 2 * PI); c.stroke();
      }
    }
    // Ett ljus som sveper över hela namnet när allt är på plats
    var sv = (t - SVEP) / 0.85;
    if (sv > 0 && sv < 1) {
      var x = X - 40 + (B + 80) * mjuk(sv), g = c.createLinearGradient(x - 26, 60, x + 26, 76);
      [[0, f.accent, 0], [0.25, f.accent, 0.95], [0.5, f.ljus, 1], [0.75, f.accent, 0.95], [1, f.accent, 0]].forEach(function (q) { g.addColorStop(q[0], rgba(q[1], q[2])); });
      c.fillStyle = g; c.fill(f.bokstaver); c.fill(f.prick);
    }
    c.restore();
  }

  function ritaGnistor(c, f, t) {
    gnistor.forEach(function (g) {
      var a = t - g.t;
      if (a < 0 || a >= g.liv) return;
      // Bromsas av luften och faller lite
      var kvar = 1 - a / g.liv, e = exp(-3.2 * a), b = (1 - e) / 3.2, x = g.p[0] + g.v[0] * b, y = g.p[1] + g.v[1] * b + 22 * a * a;
      c.strokeStyle = rgba(g.vit ? bland(f.accent, VIT, 0.75) : f.accent, kvar); c.lineWidth = g.r * (1 + kvar);
      c.beginPath(); c.moveTo(x, y); c.lineTo(x - g.v[0] * e * 0.05, y - (g.v[1] * e + 44 * a) * 0.05); c.stroke();
    });
  }

  function ritaPunkt(c, f, t) {
    var slag = kl((t - SLAG) / 0.45), p = punkt(t), a = mjuk((t - FRAN) / 0.12) * (1 - slag), r = 13 + 34 * mjuk(slag) + 1.5 * sin(t * 46);
    // Svansen, tydligast när punkten flyger
    if (!slag) for (var i = 1; i < 10; i++) {
      var o = punkt(Math.max(t - i * 0.011, FRAN)), e = punkt(Math.max(t - (i - 1) * 0.011, FRAN));
      c.strokeStyle = rgba(f.accent, 0.55 * (1 - i / 10)); c.lineWidth = 2.6 * (1 - i / 11);
      c.beginPath(); c.moveTo(o[0], o[1]); c.lineTo(e[0], e[1]); c.stroke();
    }
    var g = c.createRadialGradient(p[0], p[1], 0, p[0], p[1], r);
    [[0, VIT, 0.9], [0.12, f.accent, 0.7], [0.4, f.accent, 0.22], [1, f.accent, 0]].forEach(function (q) { g.addColorStop(q[0], rgba(q[1], q[2] * a)); });
    c.fillStyle = g; c.beginPath(); c.arc(p[0], p[1], r, 0, 2 * PI); c.fill();
    if (!slag) { c.fillStyle = rgba(VIT, a); c.beginPath(); c.arc(p[0], p[1], 1.9, 0, 2 * PI); c.fill(); }
  }

  /** t = inledningen, v = vågens klocka. */
  function ritaSlang(c, f, t, v) {
    if (t < SLAG) return;
    c.beginPath();
    f.slang.forEach(function (n) {
      if (!n.length) { c.closePath(); return; }
      var a = bolja(n[0], n[1], t, v);
      if (n.length === 2) { c.moveTo(a[0], a[1]); return; }
      var b = bolja(n[2], n[3], t, v), e = bolja(n[4], n[5], t, v);
      c.bezierCurveTo(a[0], a[1], b[0], b[1], e[0], e[1]);
    });
    var p = (t - SLAG) / UT;
    if (p >= 1.6) { c.fillStyle = rgba(f.accent, 1); c.fill(); return; }
    c.save(); c.clip();
    // Vitglödgad när den slår ut, svalnar till accentfärgen
    c.strokeStyle = rgba(bland(f.ljus, f.accent, mjuk(p / 1.6)), 1);
    dragen.forEach(function (s, i) {
      // Kroken fortsätter där öglan slutar
      var q = kl(i === 3 ? (p - 0.92) / 0.6 : p);
      if (!q) return;
      c.lineWidth = s.bredd + 1;
      dra(c, s, 0, s.langd * (1 - (1 - q) * (1 - q)), function (o) { return bolja(o[0], o[1], t, v); });
    });
    c.restore();
  }

  /** "M1 2C3 4 5 6 7 8Z" som listor med tal: två = flytta, sex = kurva, inga = stäng. */
  function noder(d) {
    var ut = [];
    (d.match(/[MCZ][^MCZ]*/g) || []).forEach(function (s) {
      var n = (s.match(/-?[\d.]+/g) || []).map(Number);
      if (n.length <= 6) ut.push(n); else for (var i = 0; i < n.length; i += 6) ut.push(n.slice(i, i + 6));
    });
    return ut;
  }

  /** Lägger duken ovanpå loggan och spelar när den syns. */
  function levande(svg) {
    var namn = svg.querySelectorAll('.lnamn path'), sl = svg.querySelector('.lslang');
    var duk = document.createElement('canvas'), c = duk.getContext('2d');
    if (namn.length !== 3 || !sl || !c) return;
    forbered();
    var f = { bokstaver: new Path2D(namn[0].getAttribute('d') + namn[1].getAttribute('d')), prick: new Path2D(namn[2].getAttribute('d')), slang: noder(sl.getAttribute('d')) };
    var holje = document.createElement('span'), syns = false, spelat = false, start = 0, id = 0, vanta = 0;
    holje.className = 'logga-liv' + (svg.classList.contains('mobil-logga') ? ' mobil-logga' : '');
    holje.dataset.lage = 'vantar';
    svg.classList.remove('mobil-logga'); duk.setAttribute('aria-hidden', 'true');
    svg.replaceWith(holje); holje.appendChild(svg); holje.appendChild(duk);

    function farger() {
      function las(e) { return (getComputedStyle(e).fill.match(/[\d.]+/g) || VIT).slice(0, 3).map(Number); }
      f.namn = las(namn[0]); f.accent = las(sl);
      // Det som glöder vitt på mörkt skulle försvinna på en ljus bakgrund
      f.ljus = f.namn[0] + f.namn[1] + f.namn[2] > 384 ? VIT : bland(f.accent, VIT, 0.4);
    }
    function matt() {
      var d = Math.min(window.devicePixelRatio || 1, 3), s = svg.clientHeight / H * d;
      duk.width = Math.round(duk.clientWidth * d); duk.height = Math.round(duk.clientHeight * d);
      c.setTransform(s, 0, 0, s, duk.width / 2 - (X + B / 2) * s, duk.height / 2 - (Y + H / 2) * s);
      c.lineCap = c.lineJoin = 'round';
    }
    function rita(nu) {
      var v = (nu - start) / 1000, t = Math.min(v, SLUT);
      c.clearRect(X - B, Y - H, 3 * B, 3 * H);
      ritaSlang(c, f, t, v);
      if (t >= SLUT) return false;
      ritaNamn(c, f, t); ritaGnistor(c, f, t);
      if (t > FRAN && t < SLAG + 0.45) ritaPunkt(c, f, t);
      return true;
    }
    function bild(nu) {
      if (rita(nu)) { id = requestAnimationFrame(bild); return; }
      // Klart: namnet är den vanliga bilden igen, och bara slängen ritas, i lugnare takt
      if (holje.dataset.lage !== 'vila') holje.dataset.lage = 'vila';
      vanta = setTimeout(function () { id = requestAnimationFrame(bild); }, 55);
    }
    function stopp() { cancelAnimationFrame(id); clearTimeout(vanta); }
    function spela(fran) {
      stopp(); farger(); matt(); spelat = true; holje.dataset.lage = 'spelar';
      start = performance.now() - fran * 1000; id = requestAnimationFrame(bild);
    }
    function iGang() { return performance.now() - start < SLUT * 1000; }

    new IntersectionObserver(function (l) {
      var s = l[l.length - 1].isIntersecting;
      if (s === syns) return;
      syns = s;
      if (!s) stopp(); else if (!spelat) spela(0); else { matt(); id = requestAnimationFrame(bild); }
    }).observe(holje);
    new ResizeObserver(function () { if (syns && spelat) { matt(); rita(performance.now()); } }).observe(svg);
    // Nytt tema: läs färgerna igen
    new MutationObserver(function () { if (spelat) farger(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema', 'class', 'style'] });
    holje.addEventListener('click', function () { if (syns && !iGang()) spela(0); });
    holje.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse' && syns && spelat && !iGang()) spela(SLAG); });
  }

  fetch('icons/logo-anim.svg?v=7').then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }).then(function (txt) {
    var doc = new DOMParser().parseFromString(txt, 'image/svg+xml'), svg = doc.documentElement;
    if (!svg || svg.nodeName !== 'svg' || svg.querySelector('script, foreignObject')) return;
    var ror = window.Path2D && window.IntersectionObserver && window.ResizeObserver && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    Array.prototype.forEach.call(imgs, function (img) {
      var ny = document.importNode(svg, true);
      ny.setAttribute('class', 'logga-svg ' + (img.className || ''));
      ny.setAttribute('aria-label', img.alt || 'Savidden Hub');
      img.replaceWith(ny);
      if (ror) levande(ny);
    });
  }).catch(function () { /* den vanliga bilden får stå kvar */ });
})();
