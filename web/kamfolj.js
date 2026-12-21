/* Kamera som följer rörelse (Niklas 2026-12-21: "zooma in litegrann och följa rörelse", för att hålla koll på
 * kaninen i Gurkcam och Cookiecam). Kamerorna kan inte vrida sig själva via Smart Life, så det här är digital
 * zoom i webbläsaren: livebilden förstoras (förval 1,5×) och bildutsnittet glider mjukt mot det som rör sig.
 *
 *  - Rörelse hittas på en liten gråskalebild (96×54) som jämförs mot en långsamt uppdaterad bakgrund. Det största
 *    rörliga området vinner (inte snittet av allt), så att brus och strå inte drar iväg bilden.
 *  - Klockan som kameran skriver i nedre kanten räknas inte (den ändras varje sekund).
 *  - Byte till/från IR-läge (hela bilden ändras) ignoreras. Står kaninen still ligger utsnittet kvar.
 *  - Senaste läget sparas per kamera (hub:kam:<id>, bara zoom/läge/punkt, aldrig bild eller adress) och används
 *    också för förhandsbilden på kamerarutan, som dessutom jämför de två senaste stillbilderna.
 * Allt räknas lokalt; inga bilder skickas någonstans. */
(function () {
  'use strict';
  var W = 96, H = 54, BLOCK = 6;              // analysbild och blockstorlek
  var GOM_NERE = 0.09;                        // nedre kantens tidsstämpel räknas inte
  var ZOOMAR = [1, 1.5, 2, 3];
  var FORVAL = { folj: true, zoom: 1.5, fx: 0.5, fy: 0.5 };

  function nyckel(id) { return 'hub:kam:' + id; }
  function las(id) {
    var v = null;
    try { v = JSON.parse(localStorage.getItem(nyckel(id)) || 'null'); } catch (e) { v = null; }
    var o = {}; for (var k in FORVAL) o[k] = FORVAL[k];
    if (v && typeof v === 'object') {
      if (typeof v.folj === 'boolean') o.folj = v.folj;
      if (ZOOMAR.indexOf(v.zoom) !== -1) o.zoom = v.zoom;
      if (v.fx >= 0 && v.fx <= 1) o.fx = v.fx;
      if (v.fy >= 0 && v.fy <= 1) o.fy = v.fy;
      if (typeof v.t === 'number') o.t = v.t;
    }
    return o;
  }
  function spara(id, o) {
    try { localStorage.setItem(nyckel(id), JSON.stringify({ folj: o.folj, zoom: o.zoom, fx: +o.fx.toFixed(3), fy: +o.fy.toFixed(3), t: o.t || 0 })); } catch (e) { /* fullt */ }
  }
  function klamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* Utsnittets vänster/övre kant så att punkten hamnar i mitten men bilden aldrig tar slut */
  function utsnitt(fx, fy, z) {
    var b = 1 / z;
    return { x: klamp(fx - b / 2, 0, 1 - b), y: klamp(fy - b / 2, 0, 1 - b) };
  }
  function transform(elm, fx, fy, z) {
    if (z <= 1.001) { elm.style.transform = ''; return; }
    var u = utsnitt(fx, fy, z);
    elm.style.transformOrigin = '0 0';
    elm.style.transform = 'scale(' + z + ') translate(' + (-u.x * 100).toFixed(2) + '%, ' + (-u.y * 100).toFixed(2) + '%)';
  }

  /* Gråskala ur en bild/video. Kastar SecurityError om källan är "smutsig" (annan domän utan CORS). */
  function grabb(ctx, kalla) {
    ctx.drawImage(kalla, 0, 0, W, H);
    var d = ctx.getImageData(0, 0, W, H).data, g = new Float32Array(W * H);
    for (var i = 0, j = 0; j < g.length; i += 4, j++) g[j] = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    return g;
  }
  /* Största rörliga området mellan två gråskalebilder -> { fx, fy, andel } eller null */
  function rorelse(a, b, troskel) {
    var nere = Math.floor(H * (1 - GOM_NERE));
    var bx = Math.ceil(W / BLOCK), by = Math.ceil(H / BLOCK), antal = new Uint16Array(bx * by), mask = new Uint8Array(W * H);
    var tot = 0;
    for (var y = 0; y < nere; y++) for (var x = 0; x < W; x++) {
      var i = y * W + x;
      if (Math.abs(a[i] - b[i]) > troskel) { mask[i] = 1; tot++; antal[Math.floor(y / BLOCK) * bx + Math.floor(x / BLOCK)]++; }
    }
    var andel = tot / (W * nere);
    if (tot < 6 || andel > 0.3) return { andel: andel, fx: null }; // inget, eller ljusbyte/IR-växling
    // Bästa 3×3-blockfönstret
    var bast = -1, bi = 0, bj = 0;
    for (var j2 = 0; j2 < by; j2++) for (var i2 = 0; i2 < bx; i2++) {
      var s = 0;
      for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) {
        var ii = i2 + di, jj = j2 + dj;
        if (ii >= 0 && jj >= 0 && ii < bx && jj < by) s += antal[jj * bx + ii];
      }
      if (s > bast) { bast = s; bi = i2; bj = j2; }
    }
    if (bast < 5) return { andel: andel, fx: null };
    var sx = 0, sy = 0, n = 0;
    var x0 = Math.max(0, (bi - 1) * BLOCK), x1 = Math.min(W, (bi + 2) * BLOCK), y0 = Math.max(0, (bj - 1) * BLOCK), y1 = Math.min(nere, (bj + 2) * BLOCK);
    for (var y2 = y0; y2 < y1; y2++) for (var x2 = x0; x2 < x1; x2++) if (mask[y2 * W + x2]) { sx += x2; sy += y2; n++; }
    return { andel: andel, fx: (sx / n + 0.5) / W, fy: (sy / n + 0.5) / H, n: n };
  }
  function duk() {
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    return c.getContext('2d', { willReadFrequently: true });
  }

  /* ---------- Livebilden ---------- */
  function koppla(opt) {
    var id = opt.id, video = opt.video, ram = opt.ram, rad = opt.rad, d = las(id);
    var lugn = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var cx = d.fx, cy = d.fy, mx = d.fx, my = d.fy;      // nuvarande och mål
    var ctx = duk(), bak = null, senastAnalys = 0, senastSparad = 0, senastRorelse = 0, raf = 0, stopp = false, kanEj = false;

    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    var foljKnapp = el('button', 'smh-kam-chip folj'); foljKnapp.type = 'button';
    var zoomKnappar = ZOOMAR.map(function (z) {
      var b = el('button', 'smh-kam-chip', String(z).replace('.', ',') + '×'); b.type = 'button';
      b.addEventListener('click', function () { d.zoom = z; spara(id, d); visa(); });
      return b;
    });
    var status = el('span', 'smh-kam-status');
    var ljud = el('button', 'smh-kam-chip', 'Ljud av'); ljud.type = 'button';
    var helskarm = el('button', 'smh-kam-chip', 'Helskärm'); helskarm.type = 'button';
    rad.append(foljKnapp);
    zoomKnappar.forEach(function (b) { rad.appendChild(b); });
    rad.append(status, ljud, helskarm);

    function visa() {
      foljKnapp.textContent = d.folj ? 'Följer rörelse' : 'Följ rörelse';
      foljKnapp.classList.toggle('pa', d.folj);
      foljKnapp.disabled = kanEj;
      zoomKnappar.forEach(function (b, i) { b.classList.toggle('pa', ZOOMAR[i] === d.zoom); });
      ram.classList.toggle('zoomad', d.zoom > 1);
      status.textContent = kanEj ? 'Följ fungerar inte i den här webbläsaren' : !d.folj ? (d.zoom > 1 ? 'Klicka i bilden för att flytta' : '') : '';
      if (kanEj || !d.folj) { cx = mx; cy = my; }
      transform(video, cx, cy, d.zoom);
    }
    foljKnapp.addEventListener('click', function () { d.folj = !d.folj; bak = null; spara(id, d); visa(); });
    ljud.addEventListener('click', function () { video.muted = !video.muted; ljud.textContent = video.muted ? 'Ljud av' : 'Ljud på'; ljud.classList.toggle('pa', !video.muted); });
    helskarm.addEventListener('click', function () {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (ram.requestFullscreen) ram.requestFullscreen().catch(function () { /* nekad */ });
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    });
    // Klick i bilden: flytta utsnittet dit (och pausa följningen en stund)
    ram.addEventListener('click', function (e) {
      if (d.zoom <= 1 || e.target.closest('button')) return;
      var r = ram.getBoundingClientRect(), u = utsnitt(cx, cy, d.zoom);
      mx = klamp(u.x + (e.clientX - r.left) / r.width / d.zoom, 0, 1);
      my = klamp(u.y + (e.clientY - r.top) / r.height / d.zoom, 0, 1);
      senastRorelse = Date.now() + 8000;
      d.fx = mx; d.fy = my; spara(id, d);
      if (!d.folj) { cx = mx; cy = my; transform(video, cx, cy, d.zoom); }
    });

    function analys(nu) {
      if (video.readyState < 2 || video.paused || !video.videoWidth) return;
      var g;
      try { g = grabb(ctx, video); } catch (e) { kanEj = true; visa(); return; }
      if (!bak) { bak = g; return; }
      var r = rorelse(g, bak, 22);
      // Bakgrunden följer långsamt med (snabbt om hela bilden bytts, t.ex. IR)
      var k = r.andel > 0.3 ? 0.5 : 0.08;
      for (var i = 0; i < g.length; i++) bak[i] += (g[i] - bak[i]) * k;
      if (r.fx != null && nu > senastRorelse) {
        mx = r.fx; my = r.fy; senastRorelse = nu;
        d.fx = mx; d.fy = my; d.t = Date.now();
        if (nu - senastSparad > 5000) { spara(id, d); senastSparad = nu; }
      }
    }
    function steg() {
      if (stopp) return;
      raf = requestAnimationFrame(steg);
      var nu = Date.now();
      if (d.folj && !kanEj && nu - senastAnalys > 160) { senastAnalys = nu; analys(nu); }
      if (d.zoom > 1) {
        var f = lugn ? 1 : 0.06;
        var nx = cx + (mx - cx) * f, ny = cy + (my - cy) * f;
        if (Math.abs(nx - cx) > 0.0004 || Math.abs(ny - cy) > 0.0004 || lugn) { cx = nx; cy = ny; transform(video, cx, cy, d.zoom); }
      }
    }
    visa();
    raf = requestAnimationFrame(steg);
    return function stang() { stopp = true; cancelAnimationFrame(raf); spara(id, d); };
  }

  /* ---------- Förhandsbilden på rutan ----------
     Zoomar lite (högst 1,5×) mot senaste kända läget. När en ny stillbild kommer jämförs den med förra. */
  var forraBild = {};
  function forhandsbild(id, img, url) {
    var d = las(id), z = Math.min(d.zoom, 1.5);
    function lagg() { transform(img, d.fx, d.fy, z); }
    lagg();
    if (!d.folj || !url) return;
    var forr = forraBild[id];
    if (forr && forr.url === url) return;
    var ny = new Image();
    ny.onload = function () {
      var g;
      try { g = grabb(duk(), ny); } catch (e) { return; }
      var gammal = forraBild[id];
      forraBild[id] = { url: url, g: g };
      if (!gammal || !gammal.g) return;
      var r = rorelse(g, gammal.g, 30);
      if (r.fx == null || r.n < 10) return;
      d = las(id); d.fx = r.fx; d.fy = r.fy; d.t = Date.now(); spara(id, d);
      img.style.transition = 'transform 1.2s ease';
      lagg();
    };
    ny.src = url;
  }

  window.HubKamFolj = { koppla: koppla, forhandsbild: forhandsbild, _rorelse: rorelse };
})();
