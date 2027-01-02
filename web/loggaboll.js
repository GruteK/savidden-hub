/* S:et i Savidden-loggan böjer ihop sig till en glödande boll som snurrar medan sidan jobbar, och vecklar ut sig till samma S när allt har kommit
 * (Niklas 2027-01-02). Ingen bild byts ut: det är loggans egen kontur som följer en mittlinje, och mittlinjen böjs från S till en dubbel spiral.
 * Böjningen ritas på en duk. Själva snurren är en vanlig css-rotation av den färdiga bollen, så den går jämnt även när sidan arbetar hårt.
 *   var b = SaviddenBoll(holje, svg);  b.start();  b.klar().then(...);
 * Används av logga.js i temat Dynamisk 2.0+, utseendet står sist i dyn2.css. holje ska vara position: relative och lika stort som svg (logo-anim.svg). Färger: --b1 (svansen), --b2, --b3 (spetsen), --bs (skenet) på holje. */
(function () {
  'use strict';
  // Samma mittlinje som pennans första bokstav i logga.js. Byts formen i tools/skylttext.json måste den ritas om.
  var S = '58,26.2 62,26.2 67.5,22 68.5,16.5 64,11.8 56,10.3 47,12 40,18 39,24.5 42.5,30.5 48,36.5 53,42.5 54.5,49 51,55 42,60 31,62.3 20,61 11.5,56 9.5,49 12.5,42.5 20,37.8 28,36.6 35,39 38.5,43.5 36.5,47.7 32.2,48.6';
  var N = 180, M = 520, MITT = [33.5, 36.3], SIDA = 104, BAND = 5.6, GLIPA = 3.1, RADIE = 21;
  var IN = 800, VARV = 800, W = 360 / VARV;   // ms in i bollen, ms per varv, grader per ms
  var form;

  function mjuk(p) { p = p < 0 ? 0 : p > 1 ? 1 : p; return p * p * (3 - 2 * p); }
  function bl(a, b, p) { return a + (b - a) * p; }

  /** Loggans kontur beskriven längs mittlinjen, och bollens spiral med samma punkter. */
  function forbered(d) {
    if (form) return form;
    var p = S.split(' ').map(function (s) { return s.split(',').map(Number); }), tat = [p[0]], l = [0], i, j, k;
    for (i = 0; i < p.length - 1; i++) {
      var a = p[Math.max(i - 1, 0)], b = p[i], c = p[i + 1], e = p[Math.min(i + 2, p.length - 1)];
      for (k = 1; k <= 20; k++) {
        var t = k / 20, q = [0, 1].map(function (z) { return 0.5 * (2 * b[z] + (c[z] - a[z]) * t + (2 * a[z] - 5 * b[z] + 4 * c[z] - e[z]) * t * t + (3 * b[z] - a[z] - 3 * c[z] + e[z]) * t * t * t); });
        l.push(l[l.length - 1] + Math.hypot(q[0] - tat[tat.length - 1][0], q[1] - tat[tat.length - 1][1])); tat.push(q);
      }
    }
    // Jämnt fördelade punkter, riktningen i varje steg
    var langd = l[l.length - 1], mitt = [], v = [], steg = langd / (N - 1);
    for (i = 0, j = 1; i < N; i++) {
      while (j < l.length - 1 && l[j] < i * steg) j++;
      t = (i * steg - l[j - 1]) / (l[j] - l[j - 1]); mitt.push([bl(tat[j - 1][0], tat[j][0], t), bl(tat[j - 1][1], tat[j][1], t)]);
    }
    for (i = 0; i < N - 1; i++) {
      var r = Math.atan2(mitt[i + 1][1] - mitt[i][1], mitt[i + 1][0] - mitt[i][0]);
      if (i) while (r - v[i - 1] > Math.PI) r -= 2 * Math.PI; if (i) while (r - v[i - 1] < -Math.PI) r += 2 * Math.PI;
      v.push(r);
    }
    // Där S:et vänder från att svänga vänster till höger blir bollens mitt
    var nav = 0; for (i = 1; i < N - 1; i++) if (v[i] < v[nav]) nav = i;
    // Spiralen: två armar ut från mitten, riktningen som funktion av längden
    var h = (BAND + GLIPA) / Math.PI, fi = (RADIE - BAND / 2) / h, arm = [], sum = 0;
    for (i = 0; i <= 600; i++) { var f = fi * i / 600; if (i) sum += h * Math.hypot(1, f) * fi / 600; arm.push([sum, f + Math.atan(f)]); }
    function rikt(u) { var x = u * sum, n = 1; while (n < 600 && arm[n][0] < x) n++; return bl(arm[n - 1][1], arm[n][1], (x - arm[n - 1][0]) / (arm[n][0] - arm[n - 1][0])); }
    var mal = [], ds = [], kant = [];
    for (i = 0; i < N - 1; i++) {
      var ena = i < nav, n = ena ? nav : N - 1 - nav, u = Math.min(1, Math.abs(i + 0.5 - nav) / n);
      mal.push(v[nav] + rikt(u)); ds.push(sum / n); kant.push(1 - u);
    }
    // Konturen: varje punkt hör till en plats på mittlinjen. Den väg som hoppar minst gäller, så att kanterna aldrig byter sida.
    var el = document.createElementNS('http://www.w3.org/2000/svg', 'path'); el.setAttribute('d', d);
    var ol = el.getTotalLength(), ut = [], kost = [], fran = [], F = 7;
    for (i = 0; i < M; i++) { var o = el.getPointAtLength(ol * i / M); ut.push([o.x, o.y]); }
    for (i = 0; i < M; i++) {
      var rad = new Float64Array(N), bak = new Int16Array(N);
      for (j = 0; j < N; j++) {
        var bast = i ? Infinity : 0, vem = j;
        if (i) for (k = Math.max(0, j - F); k <= Math.min(N - 1, j + F); k++) { var kk = kost[i - 1][k] + Math.abs(k - j) * 0.15; if (kk < bast) { bast = kk; vem = k; } }
        rad[j] = bast + Math.pow(ut[i][0] - mitt[j][0], 2) + Math.pow(ut[i][1] - mitt[j][1], 2); bak[j] = vem;
      }
      kost.push(rad); fran.push(bak);
    }
    for (j = 0, k = 1; k < N; k++) if (kost[M - 1][k] < kost[M - 1][j]) j = k;
    var punkter = [];
    for (i = M - 1; i >= 0; i--) {
      var rr = v[Math.min(j, N - 2)], x = ut[i][0] - mitt[j][0], y = ut[i][1] - mitt[j][1];
      var la = x * Math.cos(rr) + y * Math.sin(rr), tv = y * Math.cos(rr) - x * Math.sin(rr), sid = (tv < 0 ? -1 : 1) * BAND / 2;
      punkter.push([j, la, tv, 0, sid]); j = fran[i][j];
    }
    // Ändarna blir runda: punkterna där fördelas jämnt över en halvcirkel
    for (i = 0; i < M; i = k) {
      for (k = i; k < M && punkter[k][0] === punkter[i][0]; k++);
      var slut = punkter[i][0]; if (slut !== 0 && slut !== N - 1) { k = i + 1; continue; }
      var fore = punkter[(i + M - 1) % M][2] < 0 ? -1 : 1, ut1 = slut ? 1 : -1;
      for (j = i; j < k; j++) { var w = Math.PI * (j - i + 1) / (k - i + 1); punkter[j][3] = ut1 * Math.sin(w) * BAND / 2; punkter[j][4] = fore * Math.cos(w) * BAND / 2; }
    }
    return (form = { steg: steg, v: v, mal: mal, ds: ds, kant: kant, nav: nav, mitt: mitt[nav], punkter: punkter });
  }

  /** Mittlinjen när bollen är rullad till p (0 = S, 1 = boll). Mitten vrider sig först och ändarna lindas runt den. */
  function bojd(f, p) {
    var q = [], x = bl(f.mitt[0], MITT[0], mjuk(p)), y = bl(f.mitt[1], MITT[1], mjuk(p)), r = [], i, X, Y;
    function lokal(i) { return mjuk(p * 1.5 - (1 - f.kant[i]) * 0.5); }
    for (i = 0; i < N - 1; i++) { var a = lokal(i); r.push([bl(f.v[i], f.mal[i], a), bl(f.steg, f.ds[i], mjuk(p * 1.9)), a]); }
    q[f.nav] = [x, y];
    for (X = x, Y = y, i = f.nav; i < N - 1; i++) { X += Math.cos(r[i][0]) * r[i][1]; Y += Math.sin(r[i][0]) * r[i][1]; q[i + 1] = [X, Y]; }
    for (X = x, Y = y, i = f.nav - 1; i >= 0; i--) { X -= Math.cos(r[i][0]) * r[i][1]; Y -= Math.sin(r[i][0]) * r[i][1]; q[i] = [X, Y]; }
    return { q: q, r: r };
  }

  window.SaviddenBoll = function (holje, svg) {
    var namn = svg.querySelectorAll('.lnamn path'), stilla = { start: function () {}, klar: function () { return Promise.resolve(); }, igang: function () { return false; } };
    if (!namn.length || !holje.animate) return stilla;
    var yta = document.createElement('span'), glod = document.createElement('i'), snurr = document.createElement('b'), duk = document.createElement('canvas'), hdr = document.createElement('u'), c = duk.getContext('2d');
    var lage = 'vila', t0 = 0, raf = 0, anim = [], vantar = null, lofte = null, farg;
    yta.className = 'sboll'; yta.hidden = true; yta.setAttribute('aria-hidden', 'true');
    snurr.append(duk, hdr); yta.append(glod, snurr); holje.appendChild(yta);
    var vb = svg.viewBox.baseVal;
    yta.style.cssText = 'left:' + (MITT[0] - SIDA / 2 - vb.x) / vb.width * 100 + '%;top:' + (MITT[1] - SIDA / 2 - vb.y) / vb.height * 100 + '%;width:' + SIDA / vb.width * 100 + '%';

    function farger() {
      var s = getComputedStyle(holje), prov = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      function las(v) { prov.clearRect(0, 0, 1, 1); prov.fillStyle = '#fff'; prov.fillStyle = v.trim(); prov.fillRect(0, 0, 1, 1); return Array.from(prov.getImageData(0, 0, 1, 1).data).slice(0, 3); }
      farg = { namn: las(getComputedStyle(namn[0]).fill), b: ['--b1', '--b2', '--b3', '--bs'].map(function (n) { return las(s.getPropertyValue(n) || s.color); }) };
    }
    function rgb(a, b, p, al) { return 'rgba(' + [0, 1, 2].map(function (i) { return Math.round(bl(a[i], b[i], p)); }) + ',' + (al === undefined ? 1 : al) + ')'; }
    /** Bandets färg vid platsen s (0 = spetsen, 1 = andra änden) */
    function ton(s) { var b = farg.b; return s < 0.3 ? [b[2], b[1], s / 0.3] : [b[1], b[0], Math.min(1, (s - 0.3) / 0.55)]; }

    function rita(p) {
      var f = forbered(namn[0].getAttribute('d')), m = bojd(f, p), d = duk.width / SIDA, g = mjuk(p * 1.3), i, a;
      c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, duk.width, duk.height);
      c.setTransform(d, 0, 0, d, (SIDA / 2 - MITT[0]) * d, (SIDA / 2 - MITT[1]) * d); c.lineCap = 'butt'; c.lineJoin = 'round';
      var vag = new Path2D();
      f.punkter.forEach(function (k, n) {
        var j = Math.min(k[0], N - 2), r = m.r[j], la = bl(k[1], k[3], r[2]), tv = bl(k[2], k[4], r[2]), co = Math.cos(r[0]), si = Math.sin(r[0]), o = m.q[k[0]];
        vag[n ? 'lineTo' : 'moveTo'](o[0] + la * co - tv * si, o[1] + la * si + tv * co);
      });
      vag.closePath();
      // Skenet runt bandet
      if (g > 0) { c.save(); c.shadowColor = rgb(farg.b[3], farg.b[3], 0, 0.95 * g); c.shadowBlur = 11 * d * g; c.fillStyle = rgb(farg.namn, farg.b[1], g); c.fill(vag); c.restore(); }
      else { c.fillStyle = rgb(farg.namn, farg.namn, 0); c.fill(vag); }
      // Ljuset längs bandet: vitglödande i spetsen, svalnar mot andra änden
      if (g > 0) {
        c.save(); c.clip(vag); c.lineWidth = bl(13, BAND + 1.5, g);
        c.lineCap = 'round';
        for (i = N - 2; i >= 0; i -= 2) {
          var t = ton(i / (N - 1)), fa = t[0].map(function (v, z) { return bl(v, t[1][z], t[2]); });
          c.strokeStyle = rgb(farg.namn, fa, g); c.beginPath(); c.moveTo(m.q[Math.max(0, i - 2)][0], m.q[Math.max(0, i - 2)][1]); c.lineTo(m.q[i][0], m.q[i][1]); c.lineTo(m.q[i + 1][0], m.q[i + 1][1]); c.stroke();
        }
        c.restore();
      }
      // Spetsen och kometsvansen utanför bollen, det är den som gör att man ser snurren
      var s = mjuk(p * 3 - 2);
      if (s > 0) {
        var sp = m.q[0], v0 = Math.atan2(sp[1] - MITT[1], sp[0] - MITT[0]);
        c.lineCap = 'butt';
        for (i = 0; i < 90; i++) {
          a = v0 - 0.14 - i * 0.033; var st = 1 - i / 90;
          c.strokeStyle = rgb(farg.b[3], farg.b[2], st * st, s * st * st * 0.85); c.lineWidth = 0.5 + 1.9 * st; c.beginPath(); c.arc(MITT[0], MITT[1], RADIE + 3.6, a - 0.036, a); c.stroke();
        }
        var gr = c.createRadialGradient(sp[0], sp[1], 0, sp[0], sp[1], 12);
        gr.addColorStop(0, rgb(farg.b[2], farg.b[2], 0, s)); gr.addColorStop(0.25, rgb(farg.b[3], farg.b[2], 0.5, 0.6 * s)); gr.addColorStop(1, rgb(farg.b[3], farg.b[3], 0, 0));
        c.fillStyle = gr; c.beginPath(); c.arc(sp[0], sp[1], 12, 0, 7); c.fill();
        hdr.style.left = (sp[0] - MITT[0] + SIDA / 2) / SIDA * 100 + '%'; hdr.style.top = (sp[1] - MITT[1] + SIDA / 2) / SIDA * 100 + '%';
      }
      glod.style.opacity = hdr.style.opacity = s;
    }
    function vinkel(nu) { var t = nu - t0; return t < IN ? W * t * t / (2 * IN) : W * (t - IN / 2); }
    function avbryt() { anim.forEach(function (a) { a.cancel(); }); anim = []; cancelAnimationFrame(raf); clearTimeout(vantar); }

    function start() {
      if (lage === 'rullar' || lage === 'snurrar') return;
      avbryt(); farger();
      yta.hidden = false; duk.width = duk.height = Math.round(yta.clientWidth * Math.min(window.devicePixelRatio || 1, 3) * 1.25);
      lage = 'rullar'; lofte = null; rita(0); namn[0].style.opacity = 0; t0 = document.timeline.currentTime;
      var upp = []; for (var i = 0; i <= 12; i++) upp.push({ transform: 'rotate(' + W * IN / 2 * i * i / 144 + 'deg)' });
      anim = [snurr.animate(upp, { duration: IN }), snurr.animate([{ transform: 'rotate(' + W * IN / 2 + 'deg)' }, { transform: 'rotate(' + (W * IN / 2 + 360) + 'deg)' }], { duration: VARV, delay: IN, iterations: Infinity })];
      (function bild() {
        var p = (document.timeline.currentTime - t0) / IN; rita(Math.min(p, 1));
        if (p < 1) raf = requestAnimationFrame(bild); else lage = 'snurrar';
      })();
    }
    /** Vecklar ut sig. Löftet är klart när S:et står stilla igen. */
    function klar() {
      if (lage === 'vila') return Promise.resolve();
      if (lofte) return lofte;
      return (lofte = new Promise(function (fardig) {
        vantar = setTimeout(function ut() {
          if (lage !== 'snurrar') { vantar = setTimeout(ut, 30); return; }
          var nu = document.timeline.currentTime, v = vinkel(nu) % 360, kvar = 360 - v; if (kvar < 190) kvar += 360;
          // Bromsar in från samma fart och stannar rätt upp
          var T = Math.min(1250, 2 * kvar / W), steg = [], borjan = nu;
          for (var i = 0; i <= 30; i++) { var t = i / 30; steg.push({ transform: 'rotate(' + (v + (t * t * t - 2 * t * t + t) * W * T + (3 * t * t - 2 * t * t * t) * kvar) + 'deg)' }); }
          var gamla = anim; anim = [snurr.animate(steg, { duration: T, fill: 'forwards' })]; gamla.forEach(function (a) { a.cancel(); });
          lage = 'vecklar';
          (function bild() {
            var p = (document.timeline.currentTime - borjan) / T; rita(1 - Math.min(1, Math.max(0, (p - 0.12) / 0.88)));
            if (p < 1) { raf = requestAnimationFrame(bild); return; }
            avbryt(); lage = 'vila'; namn[0].style.opacity = ''; yta.hidden = true; fardig();
          })();
        }, 0);
      }));
    }
    return { start: start, klar: klar,
      /** Temat bytte färg medan bollen är framme. */
      farger: function () { if (lage !== 'vila') { farger(); if (lage === 'snurrar') rita(1); } },
       igang: function () { return lage !== 'vila'; }, _rita: function (p) { farger(); yta.hidden = false; if (!duk.dataset.m) { duk.dataset.m = 1; duk.width = duk.height = Math.round(yta.clientWidth * 2); } namn[0].style.opacity = 0; rita(p); } };
  };
})();
