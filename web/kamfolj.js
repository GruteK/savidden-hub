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
    var b = ctx.canvas.width, h = ctx.canvas.height;
    ctx.drawImage(kalla, 0, 0, b, h);
    var d = ctx.getImageData(0, 0, b, h).data, g = new Float32Array(b * h);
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
     Räknar på en större gråskalebild (320×180) i två lägen:
     LUGN: rutan ser likadan ut som nyss. Då ligger den kvar, hur länge som helst, och rörelse på andra ställen
     i bilden struntar den i.
     JAKT: något i rutan ändrades. Det som ändrades ÄR kaninens form (resten av rutan är halm och stolsben), så just den
     biten av den sparade bilden letas upp igen, bara där bilden har ändrats. Så fort den flyttat sig krymper rutan till
     kaninen, därför gör det inget om man markerar slarvigt. Känns den inte igen (vänder sig i farten) följs rörelsen som
     börjar vid rutan. Försvinner den ligger rutan kvar och letar i hela bilden. */
  var MW = 320, MH = 180, RUT = 20, CELL = 8, SKILL = 20;
  function spana(g0, ruta) {
    var nere = Math.floor(MH * (1 - GOM_NERE)), B = MW + 1;
    var w = klamp(ruta.w * MW, 10, MW * 0.6), h = klamp(ruta.h * MH, 10, MH * 0.7);
    function hall(x, y) { return { x: klamp(x, w / 2, MW - w / 2 - 1), y: klamp(y, h / 2, MH - h / 2 - 1) }; }
    var pos = hall((ruta.x + ruta.w / 2) * MW, (ruta.y + ruta.h / 2) * MH);
    var lugna = [g0], jakt = null, forsta = null, forra = g0, borta = 0, sum = new Uint32Array(B * (MH + 1)), prov = new Float32Array(RUT * RUT);

    /* En mall: punkter ur bilden g kring (x, y), med vikt per punkt. Normerad så att ljusare/mörkare bild inte spelar roll. */
    function mall(g, x, y, mw, mh, viktAv) {
      var nx = Math.min(RUT, Math.round(mw)), ny = Math.min(RUT, Math.round(mh)), N = nx * ny, k, m = 0, sv = 0, s2 = 0;
      var t = { N: N, w: mw, h: mh, ox: new Float32Array(N), oy: new Float32Array(N), v: new Float32Array(N), t: new Float32Array(N) };
      for (k = 0; k < N; k++) {
        t.ox[k] = ((k % nx + 0.5) / nx - 0.5) * mw; t.oy[k] = ((Math.floor(k / nx) + 0.5) / ny - 0.5) * mh;
        t.v[k] = viktAv(Math.round(x + t.ox[k]), Math.round(y + t.oy[k]));
        t.t[k] = punkt(g, x + t.ox[k], y + t.oy[k]);
        sv += t.v[k]; m += t.v[k] * t.t[k];
      }
      t.sv = sv || 1; m /= t.sv;
      for (k = 0; k < N; k++) { t.t[k] -= m; s2 += t.v[k] * t.t[k] * t.t[k]; }
      var l = Math.sqrt(s2) || 1;
      for (k = 0; k < N; k++) t.t[k] *= t.v[k] / l;
      return t;
    }
    function punkt(g, x, y) { return g[klamp(Math.round(y), 0, MH - 1) * MW + klamp(Math.round(x), 0, MW - 1)]; }
    function likhet(ma, g, x, y) {
      var a = 0, m = 0, s2 = 0, k;
      for (k = 0; k < ma.N; k++) prov[k] = punkt(g, x + ma.ox[k], y + ma.oy[k]);
      for (k = 0; k < ma.N; k++) { var p = prov[k], v = ma.v[k]; a += ma.t[k] * p; m += v * p; s2 += v * p * p; }
      return a / Math.sqrt(Math.max(s2 - m * m / ma.sv, ma.sv * 9));
    }
    // Ändrade punkter mot en tidigare bild, som summatabell så att varje läge går fort att fråga
    function andring(g, mot) {
      for (var y = 0; y < MH; y++) for (var x = 0, rad = 0; x < MW; x++) {
        var q = y * MW + x;
        if (y < nere && Math.abs(g[q] - mot[q]) > SKILL) rad++;
        sum[(y + 1) * B + x + 1] = sum[y * B + x + 1] + rad;
      }
      return sum[nere * B + MW] / (MW * nere);
    }
    function antal(x, y, bw, bh) {
      var x0 = klamp(Math.round(x - bw / 2), 0, MW), x1 = klamp(Math.round(x + bw / 2), 0, MW), y0 = klamp(Math.round(y - bh / 2), 0, MH), y1 = klamp(Math.round(y + bh / 2), 0, MH);
      return sum[y1 * B + x1] - sum[y0 * B + x1] - sum[y1 * B + x0] + sum[y0 * B + x0];
    }
    function snitt(g, x, y, bw, bh, utom) {                     // medelljus i en ruta, eller i ramen utanför den
      var a = 0, n = 0, yt = utom ? 1.6 : 1;
      for (var yy = Math.round(y - bh * yt / 2); yy < y + bh * yt / 2; yy++) for (var xx = Math.round(x - bw * yt / 2); xx < x + bw * yt / 2; xx++) {
        if (utom && Math.abs(xx - x) < bw / 2 && Math.abs(yy - y) < bh / 2) continue;
        a += punkt(g, xx, yy); n++;
      }
      return a / Math.max(1, n);
    }

    /* Formen på det som lämnade rutan: ändrade punkter i den gamla rutan -> tät ruta + mall ur bilden innan */
    function form(j, g) {
      var xs = [], ys = [], x0 = Math.round(j.x - j.w / 2), y0 = Math.round(j.y - j.h / 2);
      function andrad(x, y) { return x >= 0 && y >= 0 && x < MW && y < MH && Math.abs(g[y * MW + x] - j.bild[y * MW + x]) > SKILL; }
      for (var y = y0; y < y0 + j.h; y++) for (var x = x0; x < x0 + j.w; x++) if (andrad(x, y) && antal(x, y, 3, 3) >= 5) { xs.push(x); ys.push(y); }
      if (xs.length < 20 || xs.length <= j.storst * 1.05) return;
      j.storst = xs.length;
      function num(a, b) { return a - b; }
      xs.sort(num); ys.sort(num);
      var i0 = Math.floor(xs.length * 0.02), i1 = Math.ceil(xs.length * 0.98) - 1;
      var bw = Math.max(10, xs[i1] - xs[i0] + 5), bh = Math.max(10, ys[i1] - ys[i0] + 5), mx = (xs[i0] + xs[i1]) / 2, my = (ys[i0] + ys[i1]) / 2;
      if (!j.mall) { pos = { x: pos.x + mx - j.x, y: pos.y + my - j.y }; }
      else pos = { x: pos.x + mx - j.fx, y: pos.y + my - j.fy };
      j.fx = mx; j.fy = my;
      // Kanten runt formen tas med (5×5): siluetten mot halmen säger mer än den mörka pälsen
      j.mall = mall(j.bild, mx, my, bw, bh, function (a, b) { return antal(a, b, 5, 5) >= 4 ? 1 : 0.1; });
    }
    function sok(g, ma, racke, steg) {
      var bast = { s: -1, x: pos.x, y: pos.y }, yta = ma.w * ma.h;
      function testa(x, y) {
        if (x < 2 || y < 2 || x > MW - 3 || y > nere) return;
        if (antal(x, y, ma.w, ma.h) < yta * 0.15) return;
        var s = likhet(ma, g, x, y);
        if (forsta) s = Math.max(s, likhet(forsta, g, x, y));
        s -= 0.1 * Math.min(1, Math.hypot(x - pos.x, y - pos.y) / racke);
        if (s > bast.s) bast = { s: s, x: x, y: y };
      }
      for (var y = pos.y - racke; y <= pos.y + racke; y += steg) for (var x = pos.x - racke; x <= pos.x + racke; x += steg) testa(x, y);
      var bx = bast.x, by = bast.y;
      if (bast.s > 0) for (var dy = 1 - steg; dy < steg; dy++) for (var dx = 1 - steg; dx < steg; dx++) testa(bx + dx, by + dy);
      return bast;
    }
    // Tyngdpunkten för det som rört sig sedan förra bilden, inom räckhåll från rutan
    function ror(g, racke) {
      var sx = 0, sy = 0, n = 0;
      for (var y = Math.max(0, Math.floor(pos.y - racke)); y < Math.min(nere, pos.y + racke); y += CELL) for (var x = Math.max(0, Math.floor(pos.x - racke)); x < Math.min(MW, pos.x + racke); x += CELL) {
        var a = 0;
        for (var yy = y; yy < Math.min(nere, y + CELL); yy++) for (var xx = x; xx < Math.min(MW, x + CELL); xx++) if (Math.abs(g[yy * MW + xx] - forra[yy * MW + xx]) > SKILL) a++;
        if (a >= 10) { sx += a * (x + CELL / 2); sy += a * (y + CELL / 2); n += a; }
      }
      return n >= 20 ? { x: sx / n, y: sy / n } : null;
    }
    /* Sitter den kvar (kanske vänd åt ett annat håll), eller är det bara halmen under den? Jämför ljuset med det som var där. */
    function arKvar(g, j, x, y) {
      var mw = j.mall.w, mh = j.mall.h, nu = snitt(g, x, y, mw * 0.7, mh * 0.7), var_ = snitt(j.bild, j.fx, j.fy, mw * 0.7, mh * 0.7);
      return Math.abs(nu - var_) < 0.5 * Math.abs(snitt(j.bild, j.fx, j.fy, mw, mh, true) - var_);
    }
    function lugn(g) { lugna = [g]; jakt = null; borta = 0; }

    function steg(g) {
      var bild = jakt ? jakt.bild : lugna[0], del = andring(g, bild), m;
      if (del > 0.35) { lugn(g); forra = g; return svar(); }     // ljusbyte eller IR: ligg kvar och lär om
      if (!jakt) {
        if (antal(pos.x, pos.y, w, h) < Math.max(14, w * h * 0.05)) {
          lugna.push(g); if (lugna.length > 6) lugna.shift();   // jämför med bilden strax innan det började röra sig
          forra = g; return svar();
        }
        jakt = { bild: bild, x: pos.x, y: pos.y, w: w, h: h, storst: 0, mall: null, stilla: 0, lost: false };
      }
      var j = jakt;
      if (!j.lost) {
        if (antal(j.x, j.y, j.w, j.h) < Math.max(10, j.w * j.h * 0.03)) {   // allt är som förut igen
          pos = { x: j.x, y: j.y }; lugn(g); forra = g; return svar();
        }
        form(j, g);
      }
      var traff = null, leta = j.mall && (borta < 15 || borta % 6 === 0);
      if (leta) traff = sok(g, j.mall, borta > 30 ? MW : Math.min(MW, 36 + borta * 4), borta > 6 ? 3 : 2);
      var fx = pos.x, fy = pos.y;
      // En träff på samma ställe som nyss kan vara halmen den låg på
      if (traff && traff.s > 0 && Math.abs(traff.x - j.fx) < j.mall.w * 0.5 && Math.abs(traff.y - j.fy) < j.mall.h * 0.5 && !arKvar(g, j, traff.x, traff.y)) traff = null;
      if (traff && traff.s > (borta > 15 ? 0.65 : 0.55)) {
        pos = { x: traff.x, y: traff.y }; borta = 0;
        if (!j.lost && (Math.abs(pos.x - j.fx) > j.mall.w * 0.8 || Math.abs(pos.y - j.fy) > j.mall.h * 0.8)) {
          j.lost = true; w = j.mall.w; h = j.mall.h; forsta = forsta || j.mall;   // hela formen är känd: krymp rutan till den
        }
        j.stilla = Math.hypot(pos.x - fx, pos.y - fy) < 1.5 ? j.stilla + 1 : 0;
        if (j.stilla >= 8) lugn(g);
      } else if ((m = ror(g, borta > 30 ? MW : Math.max(28, w * 0.8)))) {
        pos = hall(m.x, m.y); j.stilla = 0; borta = Math.min(borta, 10);
      } else if (++j.stilla >= 8 && borta < 9 && j.mall) {
        if (arKvar(g, j, pos.x, pos.y)) lugn(g); else borta = 9;    // inget rör sig längre
      } else borta++;
      forra = g;
      return svar();
    }
    function svar() { return { lage: borta > 8 ? 'borta' : 'ser', fx: klamp(pos.x / MW, 0, 1), fy: klamp(pos.y / MH, 0, 1), w: w / MW, h: h / MH }; }
    return { steg: steg, lage: svar };
  }

  /* ---------- Livebilden ---------- */
  function koppla(opt) {
    var id = opt.id, video = opt.video, ram = opt.ram, rad = opt.rad, d = las(id);
    var lugn = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    var cx = d.fx, cy = d.fy, mx = d.fx, my = d.fy;      // nuvarande och mål
    var ctx = duk(), bak = null, senastAnalys = 0, senastSparad = 0, senastRorelse = 0, raf = 0, stopp = false, kanEj = false;
    var spanare = null, mctx = null, syns = 'ser', markerar = false, drar = null;   // det markerade

    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    var foljKnapp = el('button', 'smh-kam-chip folj'); foljKnapp.type = 'button';
    var zoomKnappar = ZOOMAR.map(function (z) {
      var b = el('button', 'smh-kam-chip', String(z).replace('.', ',') + '×'); b.type = 'button';
      b.addEventListener('click', function () { d.zoom = z; spara(id, d); visa(); });
      return b;
    });
    var markKnapp = el('button', 'smh-kam-chip'); markKnapp.type = 'button';
    var status = el('span', 'smh-kam-status');
    var markRam = el('div', 'smh-kam-mark'); markRam.hidden = true; ram.appendChild(markRam);
    var ljud = el('button', 'smh-kam-chip', 'Ljud av'); ljud.type = 'button';
    var helskarm = el('button', 'smh-kam-chip', 'Helskärm'); helskarm.type = 'button';
    rad.append(foljKnapp, markKnapp);
    zoomKnappar.forEach(function (b) { rad.appendChild(b); });
    rad.append(status, ljud, helskarm);

    /* Videon ligger med svarta kanter i helskärm: räkna om mellan plats i bilden och plats i ramen */
    function kant() {
      var b = ram.clientWidth, h = ram.clientHeight, vb = video.videoWidth, vh = video.videoHeight;
      if (!b || !h || !vb || !vh) return { x: 0, y: 0, w: 1, h: 1 };
      var s = Math.min(b / vb, h / vh), w = vb * s / b, hh = vh * s / h;
      return { x: (1 - w) / 2, y: (1 - hh) / 2, w: w, h: hh };
    }
    function zoomNu() { return markerar ? 1 : d.zoom; }       // hela bilden syns medan man markerar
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
      foljKnapp.classList.toggle('pa', d.folj);
      foljKnapp.disabled = kanEj;
      markKnapp.textContent = markerar ? 'Avbryt' : spanare ? 'Markera om' : 'Markera';
      markKnapp.title = 'Välj själv vad som ska följas';
      markKnapp.classList.toggle('pa', markerar);
      markKnapp.disabled = kanEj;
      zoomKnappar.forEach(function (b, i) { b.classList.toggle('pa', ZOOMAR[i] === d.zoom); });
      ram.classList.toggle('zoomad', d.zoom > 1);
      ram.classList.toggle('markerar', markerar);
      markRam.classList.toggle('borta', syns === 'borta');
      status.textContent = kanEj ? 'Följ fungerar inte i den här webbläsaren' : markerar ? 'Dra en ruta runt det som ska följas'
        : spanare && syns === 'borta' ? 'Syns inte just nu, letar' : !d.folj && d.zoom > 1 ? 'Klicka i bilden för att flytta' : '';
      if (kanEj || !d.folj) { cx = mx; cy = my; }
      flytta();
    }
    foljKnapp.addEventListener('click', function () { d.folj = !d.folj; spanare = null; markerar = false; drar = null; bak = null; spara(id, d); visa(); });

    /* Markera: tryck på knappen, dra en ruta runt kaninen. Ett enkelt tryck ger en lagom stor ruta. */
    function markera(x, y, w, h) {
      var g;
      markerar = false; drar = null;
      try { g = grabb(mctx || (mctx = duk(MW, MH)), video); } catch (e) { kanEj = true; visa(); return; }
      spanare = spana(g, { x: x, y: y, w: w, h: h });
      syns = 'ser'; d.folj = true;
      if (d.zoom <= 1) d.zoom = 2;                              // utan zoom syns det inte att något följs
      var m = spanare.lage(); mx = d.fx = m.fx; my = d.fy = m.fy; d.t = Date.now();
      spara(id, d); visa();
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
      else if (ram.requestFullscreen) ram.requestFullscreen().catch(function () { /* nekad */ });
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
    });
    // Klick i bilden: flytta utsnittet dit (och pausa följningen en stund)
    ram.addEventListener('click', function (e) {
      if (markerar || d.zoom <= 1 || e.target.closest('button')) return;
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
        try { g = grabb(mctx, video); } catch (e) { spanare = null; kanEj = true; visa(); return; }
        var s = spanare.steg(g);
        mx = d.fx = s.fx; my = d.fy = s.fy;
        if (s.lage !== syns) { syns = s.lage; visa(); }
        if (syns === 'ser') d.t = Date.now();
        if (nu - senastSparad > 5000) { spara(id, d); senastSparad = nu; }
        return;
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
      if (d.folj && !kanEj && !markerar && nu - senastAnalys > (spanare ? 100 : 160)) { senastAnalys = nu; analys(nu); }
      if (d.zoom > 1 && !markerar) {
        var f = lugn ? 1 : 0.06;
        var nx = cx + (mx - cx) * f, ny = cy + (my - cy) * f;
        if (Math.abs(nx - cx) > 0.0004 || Math.abs(ny - cy) > 0.0004 || lugn) { cx = nx; cy = ny; flytta(); return; }
      }
      if (spanare && !markerar) flytta();                       // ramen runt det markerade
    }
    visa();
    raf = requestAnimationFrame(steg);
    return function stang() { stopp = true; cancelAnimationFrame(raf); window.removeEventListener('keydown', esc, true); spara(id, d); };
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

  window.HubKamFolj = { koppla: koppla, forhandsbild: forhandsbild, _rorelse: rorelse, _spana: spana };
})();
