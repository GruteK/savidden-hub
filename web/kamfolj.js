/* Kamera som följer rörelse (Niklas 2026-12-21: "zooma in litegrann och följa rörelse", för att hålla koll på
 * kaninen i Gurkcam och Cookiecam). Kamerorna kan inte vrida sig själva via Smart Life, så det här är digital
 * zoom i webbläsaren: livebilden förstoras (förval 1,5×) och bildutsnittet glider mjukt mot det som rör sig.
 *
 *  - Rörelse hittas på en liten gråskalebild (96×54) som jämförs mot en långsamt uppdaterad bakgrund. Det största
 *    rörliga området vinner (inte snittet av allt), så att brus och strå inte drar iväg bilden.
 *  - Klockan som kameran skriver i nedre kanten räknas inte (den ändras varje sekund).
 *  - Byte till/från IR-läge (hela bilden ändras) ignoreras. Står kaninen still ligger utsnittet kvar.
 *  - Markera (Niklas 2026-12-29: "när kaninen är still hittar inte kameran"): dra en ruta runt det som ska följas.
 *    Då räknas utseendet i rutan, inte bara rörelsen, se spana() nedan. Markeringen gäller tills rutan stängs.
 *  - Buren utan kanin lärs in medan den följs, eller med knappen Buren är tom, och sparas i webbläsaren till nästa gång.
 *  - Senaste läget sparas per kamera (hub:kam:<id>, bara zoom/läge/punkt, aldrig adressen) och används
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
  function grabb(ctx, kalla, ut) {                              // ut: minne att skriva i, annars ett nytt
    var b = ctx.canvas.width, h = ctx.canvas.height;
    ctx.drawImage(kalla, 0, 0, b, h);
    var d = ctx.getImageData(0, 0, b, h).data, g = ut || new Float32Array(b * h);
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
  function duk(b, h) {
    var c = document.createElement('canvas'); c.width = b || W; c.height = h || H;
    return c.getContext('2d', { willReadFrequently: true });
  }

  /* ---------- Följ det markerade ----------
     Launchern räknar likadant i Spanare.kt: ändras den ena ska den andra ändras lika, talen här är provade ihop.

     Buren utan kanin lärs in (Niklas 2026-12-30: "lära sökfunktionen hur bakgrunden är utan en kanin"). Allt utanför den
     markerade rutan är känd bakgrund från början. Det som sedan skiljer sig från bakgrunden är kaninen, hur den än vrider sig.
     PÅ PLATS: under kaninen har bakgrunden aldrig synts. Rutan ligger kvar tills något lika stort dyker upp utanför den
     samtidigt som något i rutan ändrats. När kaninen gått lärs även den platsen in.
     FÖLJER: rutan läggs på fläcken som skiljer sig från bakgrunden. Syns ingen letas en lagom stor i hela bilden.
     Ändrat ljus räknas bort. Flyttade saker blir bakgrund efter en stund. Byter kameran till nattläge lärs bakgrunden om.
     VÄNTAR (ruta = null, eller efter vanta()): inget följs, men svaret säger om något nytt kommit in i bilden (ny).
     AUTO (sattAuto, knappen Auto hitta i Bunny tracker): det som rör sig och är lagom stort är kaninen. Tomrummet efter något som
     flyttat sig ser också ut som en fläck, men där finns kanten i bakgrunden och inte i bilden (akta): det lärs in direkt.
     Har det som följs legat helt stilla i tre sekunder och något annat rör sig går rutan dit.
     [minne] är bakgrunder från förra gången: [{ b: Uint8Array, k: Uint8Array }], högst två, dag och natt. */
  var MW = 320, MH = 180, CELL = 4, CB = MW / CELL, CH = MH / CELL, GAMMAL = 600, VANTAR_GAMMAL = 150;
  function likhet(a, b) {                                       // samma bild? 1 = precis lika, ljusstyrkan spelar ingen roll
    var n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (var i = 0; i < a.length * (1 - GOM_NERE); i += 5) { n++; sa += a[i]; sb += b[i]; saa += a[i] * a[i]; sbb += b[i] * b[i]; sab += a[i] * b[i]; }
    var va = saa - sa * sa / n, vb = sbb - sb * sb / n;
    return va > n && vb > n ? (sab - sa * sb / n) / Math.sqrt(va * vb) : 0;
  }
  /* Lägg en bakgrund i minnet: den som liknar byts, annars den äldsta. Senast använd ligger först. */
  function laggMinne(minne, ny) {
    var kvar = minne.filter(function (m) { return likhet(m.b, ny.b) < 0.8; });
    kvar.unshift(ny); minne.length = 0; kvar.slice(0, 2).forEach(function (m) { minne.push(m); });
  }
  function medel(g) { var s = 0; for (var i = 0; i < g.length; i += 97) s += g[i]; return s / Math.ceil(g.length / 97); }
  var suddT = new Float32Array(MW * MH);                        // mellanbilden återanvänds, det här körs tio gånger i sekunden per kamera
  function sudda(g) {                                           // medel av 3×3 tar bort bruset i nattläget
    var t = suddT, u = new Float32Array(g.length), x, y, i;
    for (y = 0; y < MH; y++) for (x = 0; x < MW; x++) { i = y * MW + x; t[i] = (g[x ? i - 1 : i] + g[i] + g[x < MW - 1 ? i + 1 : i]) / 3; }
    for (y = 0; y < MH; y++) for (x = 0; x < MW; x++) { i = y * MW + x; u[i] = (t[y ? i - MW : i] + t[i] + t[y < MH - 1 ? i + MW : i]) / 3; }
    return u;
  }
  function spana(g0, ruta, minne) {
    var vantar = !ruta, kand1 = false; minne = minne || []; ruta = ruta || { x: 0.45, y: 0.4, w: 0.1, h: 0.2 };
    var nere = Math.floor(MH * (1 - GOM_NERE)), NP = MW * MH, i;
    var w = klamp(ruta.w * MW, 10, MW * 0.6), h = klamp(ruta.h * MH, 10, MH * 0.7);
    var px = klamp((ruta.x + ruta.w / 2) * MW, w / 2, MW - w / 2), py = klamp((ruta.y + ruta.h / 2) * MH, h / 2, MH - h / 2);
    var bak = sudda(g0), kand = new Uint8Array(NP), brus = new Float32Array(NP).fill(3), F = new Uint8Array(NP);
    var cell = new Uint8Array(CB * CH), alder = new Uint16Array(CB * CH), marke = new Int16Array(CB * CH);
    var hem = null, snap = bak, yta = 0, borta = 0, kandidat = 0, lamnat = 0, fynd = null, ensam = false, auto = false, rorNu = 0, start = null, forr = [], stilla = 0, kvar = null, A = 1, M = 0, T = 10, ljus = 0;

    /* Rutan där kaninen satt när man markerade: bakgrunden bakom den är okänd */
    function nyttHem(g) {
      hem = { x0: Math.max(0, Math.floor(px - w / 2 - 3)), x1: Math.min(MW, Math.ceil(px + w / 2 + 3)), y0: Math.max(0, Math.floor(py - h / 2 - 3)), y1: Math.min(MH, Math.ceil(py + h / 2 + 3)), w: w, h: h, x: px, y: py };
      for (var y = hem.y0; y < hem.y1; y++) for (var x = hem.x0; x < hem.x1; x++) { kand[y * MW + x] = 0; bak[y * MW + x] = g[y * MW + x]; }
      snap = g; lamnat = 0; yta = 0; borta = 0;
    }
    function bas(g) { var u = new Float32Array(NP); for (var q = 0; q < NP; q++) u[q] = (g[q] - M) / A; return u; }   // i bakgrundens ljus
    function borjaOm(g) { bak = g.slice(); kand.fill(1); brus.fill(3); alder.fill(0); if (vantar || (borta > 8 && !hem)) hem = null; else nyttHem(g); }

    /* Ljuset nu mot bakgrunden: g ≈ A·bak + M. Två varv, så att kaninen själv inte räknas in. */
    function passaLjus(g) {
      for (var varv = 0; varv < 2; varv++) {
        var n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0, k, r;
        for (k = varv; k < nere * MW; k += 3) {
          if (!kand[k] || (varv && Math.abs(g[k] - A * bak[k] - M) > 3 * T)) continue;
          n++; sx += bak[k]; sy += g[k]; sxx += bak[k] * bak[k]; sxy += bak[k] * g[k];
        }
        if (n < 500) return;
        var v = sxx - sx * sx / n;
        A = v > n ? klamp((sxy - sx * sy / n) / v, 0.4, 2.5) : 1; M = (sy - A * sx) / n;
        // Bruset: mittersta avvikelsen
        var hist = new Uint32Array(256), m = 0, sedda = 0;
        for (k = varv; k < nere * MW; k += 3) if (kand[k]) { r = Math.abs(g[k] - A * bak[k] - M); hist[Math.min(255, Math.floor(r * 2))]++; m++; }
        for (k = 0; k < 256 && sedda < m / 2; k++) sedda += hist[k];
        T = klamp(k / 2 * 1.48 * 4, 10, 40);
      }
    }

    /* Fläckar som skiljer sig från bakgrunden. Bitar som ligger nära varandra hör ihop. */
    function flackar(g) {
      var x, y, k;
      cell.fill(0); marke.fill(0);
      for (y = 0; y < nere; y++) for (x = 0; x < MW; x++) {
        k = y * MW + x;
        F[k] = kand[k] && Math.abs(g[k] - A * bak[k] - M) > Math.max(T, 4 * brus[k]) ? 1 : 0;
        if (F[k]) cell[(y >> 2) * CB + (x >> 2)]++;
      }
      var ut = [], ko = [], nr = 0;
      for (var c = 0; c < CB * CH; c++) {
        if (cell[c] < 8 || marke[c]) continue;
        nr++; ko.length = 0; ko.push(c); marke[c] = nr;
        var f = { nr: nr, n: 0, sx: 0, sy: 0, x0: MW, x1: 0, y0: MH, y1: 0, gammal: 0 };
        for (var q = 0; q < ko.length; q++) {
          var cc = ko[q], cx = cc % CB, cy = (cc - cx) / CB, a = cell[cc];
          f.n += a; f.sx += a * (cx + 0.5) * CELL; f.sy += a * (cy + 0.5) * CELL; f.gammal += alder[cc] > (vantar ? 40 : 5) ? a : 0;
          f.x0 = Math.min(f.x0, cx * CELL); f.x1 = Math.max(f.x1, (cx + 1) * CELL); f.y0 = Math.min(f.y0, cy * CELL); f.y1 = Math.max(f.y1, (cy + 1) * CELL);
          for (var dy = -2; dy <= 2; dy++) for (var dx = -2; dx <= 2; dx++) {
            var nx = cx + dx, ny = cy + dy, e = ny * CB + nx;
            if (nx >= 0 && ny >= 0 && nx < CB && ny < CH && !marke[e] && cell[e] >= 8) { marke[e] = nr; ko.push(e); }
          }
        }
        f.x = f.sx / f.n; f.y = f.sy / f.n;
        if (f.n >= 24) ut.push(f);
      }
      return ut;
    }
    /* Är fläcken en sak (över 1), eller tomrummet efter en (under)? Kanten runt en sak syns i bilden, kanten runt ett tomrum bara i bakgrunden. */
    function akta(f, g) {
      var nu = 0, da = 0, x, y, k;
      for (y = Math.max(1, f.y0); y < Math.min(nere - 1, f.y1); y++) for (x = Math.max(1, f.x0); x < Math.min(MW - 1, f.x1); x++) {
        k = y * MW + x;
        if (!F[k] || (F[k - 1] && F[k + 1] && F[k - MW] && F[k + MW])) continue;
        nu += Math.abs(g[k + 1] - g[k - 1]) + Math.abs(g[k + MW] - g[k - MW]);
        da += A * (Math.abs(bak[k + 1] - bak[k - 1]) + Math.abs(bak[k + MW] - bak[k - MW]));
      }
      return nu / Math.max(1, da);
    }
    /* Hur stor del av fläcken som ändrats de senaste tre bilderna */
    function rorelsen(f, g) {
      if (forr.length < 3) return 0;
      var n = 0, o = forr[0];
      for (var y = f.y0; y < Math.min(nere, f.y1); y++) for (var x = f.x0; x < f.x1; x++) if (Math.abs(g[y * MW + x] - o[y * MW + x]) > T) n++;
      return n / f.n;
    }
    function larTomrum(f, g) {
      if (f) for (var c = 0; c < CB * CH; c++) if (marke[c] === f.nr) {
        for (var yy = 0; yy < CELL; yy++) for (var xx = 0; xx < CELL; xx++) { var k = ((Math.floor(c / CB) * CELL) + yy) * MW + (c % CB) * CELL + xx; if (kand[k]) { bak[k] = (g[k] - M) / A; brus[k] = 3; } }
        cell[c] = 0; alder[c] = 0;
      }
    }
    /* Auto: tomrum blir bakgrund direkt, resten får veta om de rör sig */
    function sortera(alla, g) {
      return alla.filter(function (f) {
        f.ror = rorelsen(f, g);
        // Den som följs får bara räknas bort när det är tydligt
        if (f.n >= 40 && f.ror < 0.05 && akta(f, g) < (!vantar && avstand(f, px, py, 12, 12) === 0 ? 0.6 : 0.9)) {
          larTomrum(f, g);
          return false;
        }
        return true;
      });
    }
    function lagom(q) { return q.n >= 60 && q.n < NP * 0.1; }
    function avstand(f, x, y, bw, bh) {                         // mellan fläcken och en ruta, 0 om de rör varandra
      return Math.hypot(Math.max(0, f.x0 - (x + bw / 2), x - bw / 2 - f.x1), Math.max(0, f.y0 - (y + bh / 2), y - bh / 2 - f.y1));
    }
    function likaStor(f) { return yta ? Math.min(f.n / yta, yta / f.n) : 1; }

    function lagg(f) {                                          // rutan på fläcken, storleken mjukt
      var bw = klamp(f.x1 - f.x0 + 4, 12, MW * 0.6), bh = klamp(f.y1 - f.y0 + 4, 12, MH * 0.7), k = yta ? 0.15 : 0.5;
      w += (bw - w) * k; h += (bh - h) * k;
      px = (f.x + (f.x0 + f.x1) / 2) / 2; py = (f.y + (f.y0 + f.y1) / 2) / 2;
      yta = yta ? yta + (f.n - yta) * 0.05 : f.n; borta = 0; kandidat = 0;
    }

    /* Bakgrunden följer med: ljus som ändras i en del av bilden, saker som flyttats */
    function larIn(g, min) {
      for (var cy = 0; cy < CH; cy++) for (var cx = 0; cx < CB; cx++) {
        var c = cy * CB + cx, x = (cx + 0.5) * CELL, y = (cy + 0.5) * CELL, mitt = min && marke[c] === min.nr;
        if (mitt || (!vantar && Math.abs(x - px) < w / 2 + 6 && Math.abs(y - py) < h / 2 + 6)) { alder[c] = 0; continue; }
        alder[c] = cell[c] >= 4 ? alder[c] + 1 : 0;
        var byt = alder[c] > (vantar ? VANTAR_GAMMAL : auto ? 10 : GAMMAL);   // auto: det som ligger still bredvid den som följs är bakgrund
        if (byt) alder[c] = 0;
        for (var yy = cy * CELL; yy < (cy + 1) * CELL; yy++) for (var xx = cx * CELL; xx < (cx + 1) * CELL; xx++) {
          var k = yy * MW + xx; if (!kand[k]) continue;
          var r = (g[k] - M) / A - bak[k];
          if (byt) { bak[k] += r; brus[k] = 3; } else if (!F[k]) { bak[k] += r * 0.03; brus[k] += (Math.abs(r) - brus[k]) * 0.03; }
        }
      }
    }

    function steg(ra) {
      var g = sudda(ra), lik = likhet(bak, g), alla, i2, f, bast = null, bs = 0;
      if (lik < 0.7) {                                      // nattläge på eller av, eller en helt annan bild: lär om, ligg kvar
        if (++ljus >= 10) { spara(); if (!valjMinne(g)) borjaOm(g); ljus = 0; }
        return svar();
      }
      ljus = 0; passaLjus(g); alla = flackar(g);
      if (auto) { if (!hem) alla = sortera(alla, g); forr.push(g); if (forr.length > 3) forr.shift(); }
      if (vantar) {                                             // bara titta: har något i lagom storlek kommit in?
        if (kvar) kvar = alla.filter(function (q) { return lagom(q) && avstand(q, kvar.x, kvar.y, 12, 12) === 0; })[0] || null;   // den som följdes nyss sitter kvar
        if (auto) alla.forEach(function (q) { if (lagom(q) && q.ror > 0.12 && (!bast || q.ror * q.n > bast.ror * bast.n)) bast = q; });
        rorNu = bast ? rorNu + 1 : 0;
        if (!bast) alla.forEach(function (q) { if (q !== kvar && lagom(q) && (!q.gammal || q.gammal < q.n * 0.5 || kand1) && (!bast || q.n > bast.n)) bast = q; });
        kandidat = bast ? kandidat + 1 : 0; fynd = bast; ensam = !!bast && alla.every(function (q) { return q === bast || q.n < bast.n / 2; }); larIn(g, kvar);
        return svar();
      }
      if (hem && !yta) {
        // PÅ PLATS. Har något lämnat rutan? Då syns en fläck utanför, och något i rutan har ändrats.
        var andrat = 0, storl = hem.w * hem.h;
        for (var y = hem.y0; y < hem.y1; y++) for (var x = hem.x0; x < hem.x1; x++) if (Math.abs(g[y * MW + x] - snap[y * MW + x] * A - M) > T) andrat++;
        alla.forEach(function (q) {
          if (q.n < klamp(storl * 0.1, 40, 120) || q.n > storl * 2.5 || avstand(q, hem.x, hem.y, hem.w, hem.h) > 40 || q.gammal > q.n / 2 || andrat < q.n * 0.4) return;
          if (!bast || q.n > bast.n) bast = q;
        });
        stilla = bast ? 0 : stilla + 1;
        kandidat = bast ? kandidat + 1 : 0;
        if (kandidat >= 2) { start = null; var ut = bast; lagg(ut); }
        else if (kandidat === 0) { px = hem.x; py = hem.y; }
        larIn(g, bast);
        return svar();
      }
      // FÖLJER. Fläcken närmast rutan, helst lika stor som förut. Är den borta letas det längre och längre bort.
      var racke = 14 + Math.max(w, h) * 0.5 + borta * 6;
      for (i2 = 0; i2 < alla.length; i2++) {
        f = alla[i2]; var av = avstand(f, px, py, w, h), lika = likaStor(f);
        if (av > racke || lika < (borta > 5 ? 0.35 : 0.15)) continue;
        var p = lika + 1 - av / racke; if (p > bs) { bs = p; bast = f; }
      }
      if (auto) {
        stilla = bast && bast.ror < 0.03 ? stilla + 1 : bast ? 0 : stilla;
        // Lossnar något nytt från en fläck som stannat är det kaninen, och det som ligger kvar är tomrummet efter den.
        var annan = null, nara = false;
        if (stilla > 2 || borta > 2) alla.forEach(function (q) {
          var n = avstand(q, px, py, w, h) < 80 && likaStor(q) > 0.35;
          if (q !== bast && lagom(q) && q.ror > 0.3 && (n || stilla > 10 || borta > 2) && (!annan || q.n > annan.n)) { annan = q; nara = n; }
        });
        rorNu = annan ? rorNu + 1 : 0;
        if (annan && rorNu >= (nara ? 3 : 5)) {
          if (nara) larTomrum(bast, g); else if (!borta) kvar = { x: px, y: py };
          bast = annan; yta = 0; borta = 0; stilla = 0; rorNu = 0;
        }
        // Det som rörde sig försvann: tillbaka till den som satt stilla
        if (kvar && borta > 5) { var hemma = alla.filter(function (q) { return lagom(q) && avstand(q, kvar.x, kvar.y, 12, 12) === 0; })[0]; if (hemma) { bast = hemma; yta = 0; borta = 0; } kvar = null; }
      }
      if (bast && (borta <= 5 || ++kandidat >= 3)) lagg(bast);
      else if (!bast) {
        kandidat = 0; borta++;
        // Auto: bara huvudet rörde sig och är stilla igen. Kaninen sitter kvar, fast den räknats in i bakgrunden: vakta platsen.
        if (auto && !hem && borta === 4 && start && Math.hypot(px - start.x, py - start.y) < 10) {
          px = start.x; py = start.y; w = Math.max(w, 28); h = Math.max(h, 30); nyttHem(bas(g));
        }
        // Gick den tillbaka till platsen där den satt från början? Bakgrunden där är inte känd än.
        if (hem && borta === 6 && Math.abs(px - hem.x) < hem.w && Math.abs(py - hem.y) < hem.h) { px = hem.x; py = hem.y; w = hem.w; h = hem.h; yta = 0; borta = 0; snap = bas(g); }
      }
      // Platsen den lämnade: tom en stund = bakgrund
      if (hem) {
        var fri = !borta && (Math.abs(px - hem.x) > (w + hem.w) / 2 + 4 || Math.abs(py - hem.y) > (h + hem.h) / 2 + 4);
        lamnat = fri ? lamnat + 1 : 0;
        if (lamnat >= 10) {
          for (var y3 = hem.y0; y3 < hem.y1; y3++) for (var x3 = hem.x0; x3 < hem.x1; x3++) { var k3 = y3 * MW + x3; if (!kand[k3]) { bak[k3] = (g[k3] - M) / A; kand[k3] = 1; brus[k3] = 3; } }
          hem = null;
        }
      }
      larIn(g, bast);
      return svar();
    }

    /* En sparad bakgrund som stämmer med bilden nu (dag och natt sparas var för sig) */
    function valjMinne(g) {
      var ut = null, mest = 0.8;
      minne.forEach(function (m) {
        var s = likhet(m.b, g); if (s > mest) { mest = s; ut = m; }
      });
      if (!ut) return false;
      bak = Float32Array.from(ut.b); kand = Uint8Array.from(ut.k); brus.fill(3); alder.fill(0); T = 10; passaLjus(g);
      if (vantar || (borta > 8 && !hem)) { hem = null; kandKvar(g); return true; }
      // Syns kaninen mot den sparade bakgrunden behövs ingen okänd ruta
      var traff = null, bast = 0;
      flackar(g).forEach(function (f) { var inne = f.x > px - w / 2 && f.x < px + w / 2 && f.y > py - h / 2 && f.y < py + h / 2; if (inne && f.n > Math.max(bast, w * h * 0.12)) { bast = f.n; traff = f; } });
      kandKvar(g);
      if (traff) { hem = null; yta = 0; lagg(traff); } else nyttHem(bas(g));
      return true;
    }
    function kandKvar(g) { for (var q = 0; q < NP; q++) if (!kand[q]) { bak[q] = (g[q] - M) / A; kand[q] = 1; } }   // aldrig sett förut: gäller som bakgrund nu
    function spara() { var b = new Uint8Array(NP); for (var q = 0; q < NP; q++) b[q] = klamp(Math.round(bak[q]), 0, 255); laggMinne(minne, { b: b, k: kand.slice() }); }
    function svar() { return { lage: !vantar && borta <= 8 ? 'ser' : 'borta', ny: vantar ? kandidat : 0, kand: vantar && kand1 && ensam ? kandidat : 0, ror: vantar ? rorNu : 0, stilla: vantar ? 0 : stilla, kvar: vantar && !!kvar, fx: klamp(px / MW, 0, 1), fy: klamp(py / MH, 0, 1), w: w / MW, h: h / MH }; }
    kand1 = valjMinne(bak.slice());
    if (!kand1) borjaOm(sudda(g0));
    return {
      steg: steg, lage: svar,
      /* Följ det som kommit in medan den väntade */
      ta: function () { if (!vantar || !fynd) return false; vantar = false; kand1 = false; stilla = 0; rorNu = 0; kvar = null; yta = 0; w = fynd.x1 - fynd.x0 + 4; h = fynd.y1 - fynd.y0 + 4; lagg(fynd); start = { x: px, y: py }; return true; },
      /* Tillbaka till den som satt kvar här när något annat rörde sig */
      tillbaka: function () { if (!vantar || !kvar) return false; fynd = kvar; return this.ta(); },
      sattAuto: function (v) { auto = v; forr = []; },
      /* Sluta följa men håll utkik. Platsen den lämnade är tom nu, om den inte sitter kvar (auto). */
      vanta: function (g, borta2) { if (vantar) return; kvar = !borta2 && auto && borta === 0 && !hem ? { x: px, y: py } : null; rorNu = 0; vantar = true; kandidat = 0; fynd = null; kand1 = false; if (hem) { kandKvar(sudda(g)); hem = null; } alder.fill(0); },
      /* Allt som lärts in, att spara till nästa gång. Där kaninen suttit hela tiden är k = 0. */
      minne: function () { spara(); return minne; }
    };
  }
  /* Knappen "Buren är tom": hela bilden är bakgrund */
  function tomBur(g, minne) { laggMinne(minne, { b: Uint8Array.from(sudda(g), function (v) { return Math.round(v); }), k: new Uint8Array(MW * MH).fill(1) }); }

  /* Bakgrunderna sparas bara i den här webbläsaren, som små gråskalebilder (hub-kambak:<id>) */
  function till64(u) { var s = ''; for (var i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(s); }
  function fran64(t) { var s = atob(t), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  function lasMinne(id) {
    try {
      return JSON.parse(localStorage.getItem('hub-kambak:' + id) || '[]').map(function (m) {
        var p = fran64(m.k), k = new Uint8Array(MW * MH);
        for (var i = 0; i < k.length; i++) k[i] = p[i >> 3] >> (i & 7) & 1;
        return { b: fran64(m.b), k: k };
      }).filter(function (m) { return m.b.length === MW * MH; }).slice(0, 2);
    } catch (e) { return []; }
  }
  function sparaMinne(id, minne) {
    try {
      localStorage.setItem('hub-kambak:' + id, JSON.stringify(minne.map(function (m) {
        var p = new Uint8Array(m.k.length >> 3);
        for (var i = 0; i < m.k.length; i++) if (m.k[i]) p[i >> 3] |= 1 << (i & 7);
        return { b: till64(m.b), k: till64(p) };
      })));
    } catch (e) { /* fullt eller avstängt: då lärs det in på nytt */ }
  }

  /* ---------- Livebilden ---------- */
  function koppla(opt) {
    var id = opt.id, video = opt.video, ram = opt.ram, rad = opt.rad, d = las(id);
    var lugn = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var cx = d.fx, cy = d.fy, mx = d.fx, my = d.fy;      // nuvarande och mål
    var ctx = duk(), bak = null, senastAnalys = 0, senastSparad = 0, senastRorelse = 0, raf = 0, stopp = false, kanEj = false;
    var spanare = null, mctx = null, syns = 'ser', markerar = false, drar = null;   // det markerade
    var minne = lasMinne(id), senastMinne = Date.now(), besked = '', beskedTimer = 0;
    var mbild = new Float32Array(MW * MH);               // samma minne för varje bild, spana() sparar den aldrig
    var utkik = null, liten = false, rent = false, auto = false;               // Bunny tracker: håller utkik medan kaninen är i den andra hagen
    if (opt.par) mctx = duk(MW, MH);

    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    var foljKnapp = el('button', 'smh-kam-chip folj'); foljKnapp.type = 'button';
    var zoomKnappar = ZOOMAR.map(function (z) {
      var b = el('button', 'smh-kam-chip', String(z).replace('.', ',') + '×'); b.type = 'button';
      b.addEventListener('click', function () { d.zoom = z; spara(id, d); visa(); });
      return b;
    });
    var markKnapp = el('button', 'smh-kam-chip'); markKnapp.type = 'button';
    var tomKnapp = el('button', 'smh-kam-chip', 'Buren är tom'); tomKnapp.type = 'button';
    tomKnapp.title = 'Tryck när kaninen inte syns i bilden, så lär sig kameran hur buren ser ut utan den';
    var autoKnapp = el('button', 'smh-kam-chip folj', 'Auto hitta'); autoKnapp.type = 'button'; autoKnapp.title = 'Letar upp kaninen i båda hagarna och byter kamera själv';
    var status = el('span', 'smh-kam-status');
    var markRam = el('div', 'smh-kam-mark'); markRam.hidden = true; ram.appendChild(markRam);
    var ljud = el('button', 'smh-kam-chip', 'Ljud av'); ljud.type = 'button';
    var helskarm = el('button', 'smh-kam-chip', 'Helskärm'); helskarm.type = 'button';
    if (opt.par) rad.append(autoKnapp);
    rad.append(foljKnapp, markKnapp, tomKnapp);
    autoKnapp.addEventListener('click', function () { if (api.autoKlick) api.autoKlick(!auto); });
    zoomKnappar.forEach(function (b) { rad.appendChild(b); });
    rad.append(status, ljud, helskarm);

    /* Videon ligger med svarta kanter i helskärm: räkna om mellan plats i bilden och plats i ramen */
    function kant() {
      var b = ram.clientWidth, h = ram.clientHeight, vb = video.videoWidth, vh = video.videoHeight;
      if (!b || !h || !vb || !vh) return { x: 0, y: 0, w: 1, h: 1 };
      var s = Math.min(b / vb, h / vh), w = vb * s / b, hh = vh * s / h;
      return { x: (1 - w) / 2, y: (1 - hh) / 2, w: w, h: hh };
    }
    function zoomNu() { return markerar || liten ? 1 : d.zoom; }       // hela bilden syns medan man markerar
    function flytta() {
      var k = kant(), z = zoomNu(), x = k.x + cx * k.w, y = k.y + cy * k.h;
      transform(video, x, y, z);
      markRam.hidden = !(drar || (spanare && !markerar));
      if (drar) lagg(Math.min(drar.x0, drar.x1), Math.min(drar.y0, drar.y1), Math.abs(drar.x1 - drar.x0), Math.abs(drar.y1 - drar.y0));
      else if (spanare) {
        var u = z > 1.001 ? utsnitt(x, y, z) : { x: 0, y: 0 }, m = spanare.lage();
        lagg((k.x + (m.fx - m.w / 2) * k.w - u.x) * z, (k.y + (m.fy - m.h / 2) * k.h - u.y) * z, m.w * k.w * z, m.h * k.h * z);
      }
    }
    function lagg(x, y, w, h) { var s = markRam.style; s.left = x * 100 + '%'; s.top = y * 100 + '%'; s.width = w * 100 + '%'; s.height = h * 100 + '%'; }
    /* Pekarens plats i videobilden, 0–1 */
    function plats(e, z) {
      var r = ram.getBoundingClientRect(), k = kant(), u = z > 1.001 ? utsnitt(k.x + cx * k.w, k.y + cy * k.h, z) : { x: 0, y: 0 };
      return { x: klamp((u.x + (e.clientX - r.left) / r.width / z - k.x) / k.w, 0, 1), y: klamp((u.y + (e.clientY - r.top) / r.height / z - k.y) / k.h, 0, 1) };
    }

    function visa() {
      foljKnapp.textContent = !d.folj ? 'Följ rörelse' : spanare ? 'Följer det markerade' : 'Följer rörelse';
      foljKnapp.hidden = auto; autoKnapp.classList.toggle('pa', auto); autoKnapp.setAttribute('aria-pressed', auto); autoKnapp.disabled = kanEj;
      foljKnapp.classList.toggle('pa', d.folj);
      foljKnapp.disabled = kanEj;
      markKnapp.textContent = markerar ? 'Avbryt' : spanare ? 'Markera om' : 'Markera';
      markKnapp.title = 'Välj själv vad som ska följas';
      markKnapp.classList.toggle('pa', markerar);
      markKnapp.disabled = kanEj;
      tomKnapp.hidden = kanEj || markerar || !!spanare;
      zoomKnappar.forEach(function (b, i) { b.classList.toggle('pa', ZOOMAR[i] === d.zoom); });
      ram.classList.toggle('zoomad', d.zoom > 1);
      ram.classList.toggle('markerar', markerar);
      markRam.classList.toggle('borta', syns === 'borta');
      status.textContent = kanEj ? 'Följ fungerar inte i den här webbläsaren' : markerar ? 'Dra en ruta runt det som ska följas'
        : spanare && syns === 'borta' ? 'Syns inte just nu, letar' : besked ? besked : auto && !spanare ? 'Letar efter kaninen i båda hagarna' : !d.folj && d.zoom > 1 ? 'Klicka i bilden för att flytta' : '';
      if (kanEj || !d.folj) { cx = mx; cy = my; }
      flytta();
    }
    foljKnapp.addEventListener('click', function () { d.folj = !d.folj; minnas(); spanare = null; utkik = null; markerar = false; drar = null; bak = null; spara(id, d); visa(); if (api.andrat) api.andrat(); });

    function minnas() { if (spanare) { sparaMinne(id, spanare.minne()); senastMinne = Date.now(); } }
    tomKnapp.addEventListener('click', function () {
      if (video.readyState < 2 || !video.videoWidth) besked = 'Vänta tills bilden är igång';
      else {
        try { tomBur(grabb(mctx || (mctx = duk(MW, MH)), video), minne); sparaMinne(id, minne); besked = 'Sparat. Nu känner kameran igen den tomma buren.'; } catch (e) { kanEj = true; }
      }
      clearTimeout(beskedTimer); beskedTimer = setTimeout(function () { besked = ''; if (!stopp) visa(); }, 6000);
      visa();
    });

    /* Markera: tryck på knappen, dra en ruta runt kaninen. Ett enkelt tryck ger en lagom stor ruta. */
    function markera(x, y, w, h) {
      var g;
      markerar = false; drar = null;
      try { g = grabb(mctx || (mctx = duk(MW, MH)), video); } catch (e) { kanEj = true; visa(); return; }
      spanare = spana(g, { x: x, y: y, w: w, h: h }, minne); senastMinne = Date.now();
      syns = 'ser'; d.folj = true;
      if (d.zoom <= 1) d.zoom = 2;                              // utan zoom syns det inte att något följs
      var m = spanare.lage(); mx = d.fx = m.fx; my = d.fy = m.fy; d.t = Date.now(); utkik = null; rent = false;
      spara(id, d); visa(); if (api.andrat) api.andrat();
    }
    function markeraPunkt(p) { markera(p.x - 0.05, p.y - 0.08, 0.1, 0.16); }
    markKnapp.addEventListener('click', function () {
      if (!markerar && (video.readyState < 2 || !video.videoWidth)) { status.textContent = 'Vänta tills bilden är igång'; return; }
      markerar = !markerar; drar = null; visa();
    });
    function iRam(e) { var r = ram.getBoundingClientRect(); return { x: klamp((e.clientX - r.left) / r.width, 0, 1), y: klamp((e.clientY - r.top) / r.height, 0, 1) }; }
    ram.addEventListener('pointerdown', function (e) {
      if (!markerar || drar || e.button > 0) return;
      e.preventDefault();
      var p = iRam(e); drar = { id: e.pointerId, x0: p.x, y0: p.y, x1: p.x, y1: p.y, fran: plats(e, 1) };
      try { ram.setPointerCapture(e.pointerId); } catch (x) { /* pekaren redan släppt */ }
      flytta();
    });
    ram.addEventListener('pointermove', function (e) {
      if (!drar || e.pointerId !== drar.id) return;
      var p = iRam(e); drar.x1 = p.x; drar.y1 = p.y; flytta();
    });
    ram.addEventListener('pointerup', function (e) {
      if (!drar || e.pointerId !== drar.id) return;
      var a = drar.fran, b = plats(e, 1), w = Math.abs(a.x - b.x), h = Math.abs(a.y - b.y);
      // Klicket som följer på släppet får varken flytta bilden eller stänga rutan (släpp utanför bilden)
      function slack(ev) { ev.stopPropagation(); ev.preventDefault(); }
      window.addEventListener('click', slack, true);
      setTimeout(function () { window.removeEventListener('click', slack, true); }, 60);
      if (w < 0.02 && h < 0.03) markeraPunkt(b);
      else markera(Math.min(a.x, b.x), Math.min(a.y, b.y), w, h);
    });
    ram.addEventListener('pointercancel', function () { drar = null; flytta(); });
    function esc(e) { if (e.key === 'Escape' && markerar) { e.stopPropagation(); markerar = false; drar = null; visa(); } }
    window.addEventListener('keydown', esc, true);
    ljud.addEventListener('click', function () { video.muted = !video.muted; ljud.textContent = video.muted ? 'Ljud av' : 'Ljud på'; ljud.classList.toggle('pa', !video.muted); });
    helskarm.addEventListener('click', function () {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (ram.requestFullscreen) (ram.closest('.smh-kanin') || ram).requestFullscreen().catch(function () { /* nekad */ });
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    });
    // Klick i bilden: flytta utsnittet dit (och pausa följningen en stund)
    ram.addEventListener('click', function (e) {
      if (markerar || d.zoom <= 1 || video.readyState < 2 || e.target.closest('button')) return;
      var p = plats(e, d.zoom);
      if (spanare) { markeraPunkt(p); return; }                 // redan markerat: följ det man trycker på i stället
      mx = p.x; my = p.y;
      senastRorelse = Date.now() + 8000;
      d.fx = mx; d.fy = my; spara(id, d);
      if (!d.folj) { cx = mx; cy = my; flytta(); }
    });

    function analys(nu) {
      if (video.readyState < 2 || video.paused || !video.videoWidth) return;
      var g;
      if (spanare) {
        try { g = grabb(mctx, video, mbild); } catch (e) { spanare = null; kanEj = true; visa(); return; }
        if (medel(g) < 5) return;                               // svart bild vid återanslutning
        var s = spanare.steg(g);
        if (nu - senastMinne > 60000 && s.lage === 'ser') minnas();
        mx = d.fx = s.fx; my = d.fy = s.fy;
        if (s.lage !== syns) { syns = s.lage; visa(); }
        if (syns === 'ser') d.t = Date.now();
        if (nu - senastSparad > 5000) { spara(id, d); senastSparad = nu; }
        return;
      }
      if (opt.par) {
        try { g = grabb(mctx, video, mbild); } catch (e) { kanEj = true; visa(); return; }
        if (medel(g) < 5) return;
        if (!utkik) { utkik = spana(g, null, minne); utkik.sattAuto(auto); } else utkik.steg(g);
        if (liten) return;
      }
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
      if (d.folj && !kanEj && !markerar && nu - senastAnalys > (spanare || opt.par ? 100 : 160)) { senastAnalys = nu; analys(nu); }
      if (d.zoom > 1 && !markerar && !liten) {
        var f = lugn ? 1 : 0.06;
        var nx = cx + (mx - cx) * f, ny = cy + (my - cy) * f;
        if (Math.abs(nx - cx) > 0.0004 || Math.abs(ny - cy) > 0.0004 || lugn) { cx = nx; cy = ny; flytta(); return; }
      }
      if (spanare && !markerar) flytta();                       // ramen runt det markerade
    }
    visa();
    raf = requestAnimationFrame(steg);
    var api = {
      stang: function () { stopp = true; minnas(); if (utkik && rent) sparaMinne(id, utkik.minne()); clearTimeout(beskedTimer); cancelAnimationFrame(raf); window.removeEventListener('keydown', esc, true); spara(id, d); },
      /* Resten är för Bunny tracker, se par() */
      foljer: function () { return !!spanare; }, pa: function () { return d.folj; }, lage: function () { return spanare ? spanare.lage() : utkik ? utkik.lage() : null; },
      liten: function (v) { liten = v; markerar = false; drar = null; cx = mx; cy = my; visa(); },
      ta: function () {
        return !!utkik && utkik.ta() && api.borja();
      },
      borja: function () {
        spanare = utkik; utkik = null; rent = false; syns = 'ser'; d.folj = true; if (d.zoom <= 1) d.zoom = 2;
        var m = spanare.lage(); cx = mx = d.fx = m.fx; cy = my = d.fy = m.fy; visa(); return true;
      },
      /* Kaninen är i den andra hagen: den här är tom */
      vanta: function (gick) {
        rent = true; if (!spanare) return;
        minnas(); try { spanare.vanta(grabb(mctx, video), gick); utkik = spanare; } catch (e) { utkik = null; }
        spanare = null; syns = 'ser'; visa();
      },
      tillbaka: function () { return !!utkik && utkik.tillbaka() && api.borja(); },
      auto: function (v) {
        auto = v; if (v) { d.folj = true; markerar = false; drar = null; }
        if (spanare) spanare.sattAuto(v); if (utkik) utkik.sattAuto(v);
        visa();
      },
      andrat: null, autoKlick: null
    };
    return api;
  }

  /* ---------- Bunny tracker: två kameror, [vänster, höger] ----------
     Tappas kaninen i den ena och något nytt av lagom storlek syns i den andra byter vyn dit. Försvann den ut åt grannhagens
     håll räcker det att det nya synts i 0,3 sekunder, annars krävs 1,5. Syns inget nytt letar den vidare i båda.
     Auto hitta: det som rör sig i någon av hagarna följs, utan att man markerar. Sitter den följda stilla och något rör sig i
     den andra hagen byter vyn, och går tillbaka om det försvinner. Markerar man själv stängs Auto hitta av.
     visa(i) ropas när bild i ska vara den stora. */
  function par(k, visa) {
    var stor = -1, borta = 0, auto = false, NYCKEL = 'hub:kanin:auto';
    function sattAuto(v) { auto = v; try { localStorage.setItem(NYCKEL, v ? '1' : ''); } catch (e) { /* avstängt */ } k.forEach(function (x) { x.auto(v); }); }
    function byt(fran, till, hur, gick) { if (!k[till][hur]()) return false; k[fran].vanta(gick); borta = 0; valj(till); return true; }
    function valj(i) { if (i === stor) return; stor = i; k.forEach(function (x, n) { x.liten(n !== i); }); visa(i); }
    function foljare() { return k[0].foljer() ? 0 : k[1].foljer() ? 1 : -1; }
    k.forEach(function (x, n) { x.andrat = function () { if (auto) sattAuto(false); if (x.foljer()) k[1 - n].vanta(); }; x.autoKlick = sattAuto; });   // markerad här: släpp den andra
    var t = setInterval(function () {
      var f = foljare(), a, b, l;
      if (f < 0) {
        if (auto) {
          var n0 = k[0].lage(), n1 = k[1].lage(), m = !n0 || n1 && n1.ror > n0.ror ? 1 : 0, lm = m ? n1 : n0;
          if (lm && lm.ror >= 3 && byt(1 - m, m, 'ta')) return;
        }
        // Inget markerat: känns hagarna igen från förut och något nytt syns i bara en av dem är det kaninen. Annars får man markera.
        [0, 1].some(function (n) { l = k[n].lage(); b = k[1 - n].lage(); if (k[n].pa() && l && b && l.kand >= 10 && !b.ny && k[n].ta()) { k[1 - n].vanta(); valj(n); return true; } return false; });
        return;
      }
      a = k[f].lage(); b = k[1 - f].lage();
      var mot = f === 0 ? a.fx + a.w / 2 > 0.8 : a.fx - a.w / 2 < 0.2;
      if (a.lage === 'ser') { borta = 0; if (auto && b && a.stilla > 10 && b.ror >= 5) byt(f, 1 - f, 'ta', mot); return; }
      borta++;
      if (b && b.ny >= (mot ? 3 : 15) && byt(f, 1 - f, 'ta')) return;
      if (auto && b && b.kvar && borta > 5) byt(f, 1 - f, 'tillbaka');
    }, 100);
    valj(1);
    try { if (localStorage.getItem(NYCKEL)) sattAuto(true); } catch (e) { /* avstängt */ }
    return { valj: valj, stang: function () { clearInterval(t); } };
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

  window.HubKamFolj = { koppla: koppla, par: par, forhandsbild: forhandsbild, _rorelse: rorelse, _spana: spana, _tomBur: tomBur };
})();
