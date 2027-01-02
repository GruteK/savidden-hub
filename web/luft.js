/* Luftkvalitet (Niklas 2026-12-20): kortet "luft" på fliken Smarta hem med Airthings-mätarnas senaste värden
 * (backend Airthings.js, action "airthings"). Bara läsning. Backend cachar 5 min (Airthings kvot ca 120 anrop/h),
 * så vi hämtar högst var femte minut. Svaret sparas lokalt (hub:luft) och visas direkt vid nästa besök.
 * Färgerna följer Airthings egna gränser: bra (turkos), godtagbart (orange), dåligt (rött). */
(function () {
  'use strict';
  var NYCKEL = 'hub:luft';
  var C, data = null, hamtar = false, senast = 0, fel = null, timer = null;
  try { data = JSON.parse(localStorage.getItem(NYCKEL) || 'null'); } catch (e) { data = null; }

  /* Ordning, namn, decimaler och gränser [godtagbart från, dåligt från] (eller fn för intervall). */
  var MATT = [
    { k: 'radonShortTermAvg', namn: 'Radon', enh: 'Bq/m³', dec: 0, g: [100, 150] },
    { k: 'co2', namn: 'CO₂', enh: 'ppm', dec: 0, g: [800, 1000] },
    { k: 'voc', namn: 'VOC', enh: 'ppb', dec: 0, g: [250, 2000] },
    { k: 'pm25', namn: 'PM2,5', enh: 'µg/m³', dec: 0, g: [10, 25] },
    { k: 'pm1', namn: 'PM1', enh: 'µg/m³', dec: 0, g: [10, 25] },
    { k: 'temp', namn: 'Temperatur', enh: '°C', dec: 1, f: function (v) { return v < 16 || v > 27 ? 'fair' : 'good'; } },
    { k: 'humidity', namn: 'Luftfukt', enh: '%', dec: 0, f: function (v) { return v < 25 || v >= 70 ? 'poor' : v < 30 || v >= 60 ? 'fair' : 'good'; } },
    { k: 'pressure', namn: 'Lufttryck', enh: 'hPa', dec: 0 },
    { k: 'light', namn: 'Ljus', enh: '%', dec: 0 }
  ];
  var BETYG = { good: 'Bra', fair: 'Godtagbart', poor: 'Dåligt' };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kort() { var k = HubKort.visad('smart', 'luft'); return k && k.querySelector('.smh'); }
  /** Mätarna visas i sitt eget kort och bland enheterna. */
  function behovs() { return !!(HubKort.visad('smart', 'luft') || HubKort.visad('smart', 'enheter') || HubKort.visad('smart', 'sensorer') || HubKort.visad('smart', 'favoriter')); }
  function vald(h) { var k = h && h.closest('.kort'); return (k && k.dataset.vald || '').toLowerCase(); }
  function tal(v, dec) { return v.toLocaleString('sv-SE', { maximumFractionDigits: dec, minimumFractionDigits: dec }); }
  function betyg(m, v) {
    if (m.f) return m.f(v);
    if (!m.g) return '';
    return v >= m.g[1] ? 'poor' : v >= m.g[0] ? 'fair' : 'good';
  }
  function matvarden(d) {
    return MATT.filter(function (m) { return d.v && d.v[m.k] && typeof d.v[m.k].v === 'number'; }).map(function (m) {
      var v = d.v[m.k].v;
      return { m: m, v: v, b: betyg(m, v), text: tal(v, m.dec) + ' ' + m.enh };
    });
  }
  function samlat(lista) {
    var rang = { good: 0, fair: 1, poor: 2 }, b = '';
    lista.forEach(function (x) { if (x.b && (!b || rang[x.b] > rang[b])) b = x.b; });
    return b;
  }
  function tid(s) {
    if (!s) return null;
    var t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z');
    return isNaN(t) ? null : t;
  }
  function alder(t) {
    if (!t) return '';
    var min = Math.round((Date.now() - t) / 60000);
    if (min < 2) return 'nyss';
    if (min < 90) return min + ' min sedan';
    var h = Math.round(min / 60);
    return h < 48 ? h + ' h sedan' : new Date(t).toLocaleDateString('sv-SE');
  }

  function hamta(maxAlder) {
    if (hamtar || !C) return;
    var a = data ? Date.now() - data.t : Infinity;
    if (a < maxAlder || Date.now() - senast < 60000) return;
    hamtar = true; senast = Date.now();
    C.api('airthings').then(function (d) {
      data = Object.assign({}, d, { t: Date.now() }); fel = d && d.fel ? d.fel : null;
      try { localStorage.setItem(NYCKEL, JSON.stringify(data)); } catch (e) { /* fullt */ }
    }, function (e) { fel = e && e.message || 'Airthings svarar inte'; })
      .then(function () { hamtar = false; rita(); if (window.HubSmart && HubSmart.ritaOm) HubSmart.ritaOm(); });
  }

  function rita() {
    var h = kort();
    if (!h) return;
    h.replaceChildren();
    if (!data) { h.appendChild(el('p', 'muted', fel || 'Hämtar…')); return; }
    if (data.konfigurerad === false) {
      h.appendChild(el('p', 'muted', 'Airthings är inte kopplat än. Ägaren lägger in client id och client secret under Inställningar → Nycklar.'));
      return;
    }
    var enheter = (data.enheter || []).slice().sort(function (a, b) { return a.namn.localeCompare(b.namn, 'sv'); });
    if (!enheter.length) { h.appendChild(el('p', 'muted', fel ? 'Airthings: ' + fel : 'Inga Airthings-mätare hittades.')); return; }
    var alt = vald(h);
    if (alt === 'lista') ritaLista(h, enheter);
    else if (alt === 'nyckeltal') ritaNyckeltal(h, enheter);
    else ritaRutor(h, enheter);
    if (data.gammal || fel) h.appendChild(el('p', 'smh-fel', 'Visar senast hämtade värden' + (fel ? ' (' + fel + ')' : '') + '.'));
    if (window.HubKort) HubKort.layout('smart');
  }

  function ritaRutor(h, enheter) {
    var g = el('div', 'luft-rutor');
    enheter.forEach(function (d) {
      var mv = matvarden(d), b = samlat(mv);
      var r = el('div', 'luft-ruta' + (b ? ' ' + b : ''));
      r.tabIndex = 0; r.setAttribute('role', 'button'); r.title = 'Visa historik';
      r.addEventListener('click', function () { historik(d.sn); });
      r.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); historik(d.sn); } });
      var top = el('div', 'luft-topp');
      top.appendChild(el('span', 'luft-namn', d.namn));
      if (b) top.appendChild(el('span', 'luft-betyg ' + b, BETYG[b]));
      r.appendChild(top);
      var lst = el('div', 'luft-varden');
      mv.forEach(function (x) {
        var rad = el('div', 'luft-v');
        rad.appendChild(el('span', 'luft-prick' + (x.b ? ' ' + x.b : '')));
        rad.appendChild(el('span', 'luft-vnamn', x.m.namn));
        rad.appendChild(el('b', null, x.text));
        if (x.b) rad.title = x.m.namn + ': ' + BETYG[x.b];
        lst.appendChild(rad);
      });
      if (!mv.length) lst.appendChild(el('span', 'muted small', 'Inga värden än'));
      r.appendChild(lst);
      var under = [alder(tid(d.matt))];
      if (typeof d.batteri === 'number') under.push('batteri ' + d.batteri + ' %');
      r.appendChild(el('div', 'luft-under' + (typeof d.batteri === 'number' && d.batteri <= 15 ? ' varning' : ''), under.filter(Boolean).join(' · ')));
      g.appendChild(r);
    });
    h.appendChild(g);
  }

  function ritaLista(h, enheter) {
    var t = el('table', 'luft-tabell');
    var cols = MATT.filter(function (m) { return enheter.some(function (d) { return d.v && d.v[m.k]; }); });
    var hr = el('tr'); hr.appendChild(el('th', null, 'Mätare'));
    cols.forEach(function (m) { hr.appendChild(el('th', null, m.namn)); });
    t.appendChild(hr);
    enheter.forEach(function (d) {
      var tr = el('tr', 'luft-klick'); tr.appendChild(el('td', null, d.namn));
      tr.title = 'Visa historik'; tr.addEventListener('click', function () { historik(d.sn); });
      cols.forEach(function (m) {
        var x = d.v && d.v[m.k];
        var b = x ? betyg(m, x.v) : '';
        tr.appendChild(el('td', b ? 'luft-c ' + b : null, x ? tal(x.v, m.dec) + ' ' + m.enh : '–'));
      });
      t.appendChild(tr);
    });
    var w = el('div', 'luft-tabell-wrap'); w.appendChild(t); h.appendChild(w);
  }

  function ritaNyckeltal(h, enheter) {
    // Högsta radon och CO2 just nu, plus antal mätare utanför bra-läget
    var max = function (k) {
      var best = null;
      enheter.forEach(function (d) { var x = d.v && d.v[k]; if (x && (!best || x.v > best.v)) best = { v: x.v, d: d }; });
      return best;
    };
    var g = el('div', 'luft-kpi');
    [['radonShortTermAvg', 'Radon, högst'], ['co2', 'CO₂, högst']].forEach(function (p) {
      var m = MATT.filter(function (x) { return x.k === p[0]; })[0], b = max(p[0]);
      if (!b) return;
      var k = el('div', 'kpi');
      k.appendChild(el('div', 'kpi-v luft-c ' + betyg(m, b.v), tal(b.v, m.dec) + ' ' + m.enh));
      k.appendChild(el('div', 'kpi-s', p[1] + ' · ' + b.d.namn));
      g.appendChild(k);
    });
    var daliga = enheter.filter(function (d) { var b = samlat(matvarden(d)); return b === 'fair' || b === 'poor'; });
    var k = el('div', 'kpi');
    k.appendChild(el('div', 'kpi-v', String(daliga.length)));
    k.appendChild(el('div', 'kpi-s', daliga.length ? 'att hålla koll på: ' + daliga.map(function (d) { return d.namn; }).join(', ') : 'av ' + enheter.length + ' mätare har något att anmärka på'));
    g.appendChild(k);
    h.appendChild(g);
  }

  /* Mätarna som rutor i kortet Enheter (Niklas 2026-12-20: "en plats där allt är samlat"). Bara visning. */
  var KORT = { radonShortTermAvg: 'Radon', co2: 'CO₂', voc: 'VOC', pm25: 'PM2,5', pm1: 'PM1', temp: '', humidity: 'fukt', pressure: '', light: 'ljus' };
  function somEnheter() {
    if (!data || !data.enheter) return [];
    return data.enheter.map(function (d) {
      var mv = matvarden(d), t = tid(d.matt);
      return {
        id: 'airthings:' + d.sn, sn: d.sn, name: d.namn, category: 'airthings', status: {}, airthings: true,
        online: !t || Date.now() - t < 6 * 3600000, betyg: samlat(mv),
        delar: mv.map(function (x, i) { var n = KORT[x.m.k]; return (i && n ? n + ' ' : '') + x.text; }),
        under: [mv[0] ? mv[0].m.namn : '', BETYG[samlat(mv)], alder(t), typeof d.batteri === 'number' ? 'batteri ' + d.batteri + ' %' : ''].filter(Boolean).join(' · ')
      };
    });
  }

  /* ---------- Historik (Niklas 2026-12-20): klick på en mätare öppnar temperatur, radon och fukt över tid ----------
   * Data från Airthings Sample History via backend (airthingsHistorik, cachad). Ett diagram per mått med
   * gränslinjer för godtagbart/dåligt och ett värde under pekaren. */
  var PERIODER = [['dygn', 'Dygn'], ['vecka', 'Vecka'], ['manad', 'Månad'], ['ar', 'År']];
  var HIST = ['radonShortTermAvg', 'temp', 'humidity', 'co2'];
  var NS = 'http://www.w3.org/2000/svg';
  function sv(tag, a) { var e = document.createElementNS(NS, tag); Object.keys(a || {}).forEach(function (k) { e.setAttribute(k, a[k]); }); return e; }
  function matt(k) { return MATT.filter(function (m) { return m.k === k; })[0]; }
  function tidText(ms, period) {
    var d = new Date(ms);
    if (period === 'dygn') return d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
    if (period === 'ar') return d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: '2-digit' });
    return d.toLocaleDateString('sv-SE', { weekday: period === 'vecka' ? 'short' : undefined, day: 'numeric', month: 'short' }) + (period === 'vecka' ? ' ' + d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }) : '');
  }

  function graf(host, t, vals, m, period) {
    var W = Math.max(280, host.clientWidth || 500), H = 150, L = 44, R = 8, T = 10, B = 22;
    var pts = [];
    vals.forEach(function (v, i) { if (typeof v === 'number' && t[i]) pts.push({ t: t[i], v: v }); });
    if (!pts.length) { host.appendChild(el('p', 'muted small', 'Inga värden för perioden.')); return; }
    var t0 = pts[0].t, t1 = pts[pts.length - 1].t, ts = (t1 - t0) || 1;
    var lo = Math.min.apply(null, pts.map(function (p) { return p.v; })), hi = Math.max.apply(null, pts.map(function (p) { return p.v; }));
    if (m.g) hi = Math.max(hi, Math.min(m.g[0] * 1.05, hi * 1.6));
    if (m.k === 'radonShortTermAvg' || m.k === 'co2') lo = Math.min(lo, 0);
    var pad = (hi - lo) * 0.08 || 1; lo -= m.k === 'radonShortTermAvg' || m.k === 'co2' ? 0 : pad; hi += pad;
    var x = function (tt) { return L + (tt - t0) / ts * (W - L - R); };
    var y = function (v) { return T + (hi - v) / (hi - lo) * (H - T - B); };
    var svg = sv('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'luft-graf' });
    [hi - pad, (hi + lo) / 2, lo + (m.k === 'radonShortTermAvg' || m.k === 'co2' ? 0 : pad)].forEach(function (v) {
      svg.appendChild(sv('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'luft-rut' }));
      var tx = sv('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end', class: 'luft-ax' }); tx.textContent = tal(v, m.dec); svg.appendChild(tx);
    });
    (m.g || []).forEach(function (g, i) {
      if (g > hi || g < lo) return;
      svg.appendChild(sv('line', { x1: L, x2: W - R, y1: y(g), y2: y(g), class: 'luft-grans ' + (i ? 'poor' : 'fair') }));
    });
    // Linje, bruten där värden saknas (glapp > 3 × normalt steg)
    var steg = pts.length > 1 ? (t1 - t0) / (pts.length - 1) : 0, d = '';
    pts.forEach(function (p, i) { d += (i && p.t - pts[i - 1].t <= steg * 3 ? 'L' : 'M') + x(p.t).toFixed(1) + ' ' + y(p.v).toFixed(1) + ' '; });
    svg.appendChild(sv('path', { d: d, class: 'luft-linje k-' + m.k }));
    [t0, t1].forEach(function (tt, i) {
      var tx = sv('text', { x: i ? W - R : L, y: H - 6, 'text-anchor': i ? 'end' : 'start', class: 'luft-ax' }); tx.textContent = tidText(tt, period); svg.appendChild(tx);
    });
    var mark = sv('circle', { r: 3.5, class: 'luft-mark', visibility: 'hidden' });
    var vlin = sv('line', { y1: T, y2: H - B, class: 'luft-vlin', visibility: 'hidden' });
    svg.appendChild(vlin); svg.appendChild(mark);
    var info = el('div', 'luft-hist-info');
    function visa(e) {
      var r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
      var tt = t0 + (px - L) / (W - L - R) * ts, best = pts[0];
      pts.forEach(function (p) { if (Math.abs(p.t - tt) < Math.abs(best.t - tt)) best = p; });
      mark.setAttribute('cx', x(best.t)); mark.setAttribute('cy', y(best.v)); mark.setAttribute('visibility', 'visible');
      vlin.setAttribute('x1', x(best.t)); vlin.setAttribute('x2', x(best.t)); vlin.setAttribute('visibility', 'visible');
      info.textContent = tidText(best.t, period === 'ar' ? 'ar' : 'vecka') + ': ' + tal(best.v, m.dec) + ' ' + m.enh;
    }
    svg.addEventListener('pointermove', visa);
    svg.addEventListener('pointerdown', visa);
    var sum = pts.reduce(function (a, p) { return a + p.v; }, 0) / pts.length;
    var mn = pts.reduce(function (a, p) { return p.v < a.v ? p : a; }), mx = pts.reduce(function (a, p) { return p.v > a.v ? p : a; });
    svg.addEventListener('pointerleave', function () { mark.setAttribute('visibility', 'hidden'); vlin.setAttribute('visibility', 'hidden'); info.textContent = standard; });
    var standard = 'Snitt ' + tal(sum, m.dec) + ' · lägst ' + tal(mn.v, m.dec) + ' · högst ' + tal(mx.v, m.dec) + ' ' + m.enh;
    info.textContent = standard;
    host.appendChild(svg); host.appendChild(info);
  }

  function historik(sn) {
    var d = (data && data.enheter || []).filter(function (x) { return x.sn === sn; })[0];
    if (!d || !C) return;
    var period = localStorage.getItem('hub:luft:period') || 'vecka', minne = {};
    var bg = el('div', 'kp-bg'), ruta = el('div', 'kp luft-hist');
    ruta.setAttribute('role', 'dialog'); ruta.setAttribute('aria-label', 'Historik för ' + d.namn);
    var huv = el('div', 'kp-huv'); huv.appendChild(el('b', null, d.namn));
    var x = el('button', 'kp-stang', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Stäng'); huv.appendChild(x);
    ruta.appendChild(huv);
    var seg = el('div', 'seg luft-hist-seg'), kropp = el('div', 'luft-hist-kropp');
    PERIODER.forEach(function (p) {
      var b = el('button', null, p[1]); b.type = 'button'; b.dataset.p = p[0];
      b.addEventListener('click', function () { period = p[0]; try { localStorage.setItem('hub:luft:period', period); } catch (e) { /* fullt */ } ladda(); });
      seg.appendChild(b);
    });
    ruta.appendChild(seg); ruta.appendChild(kropp);
    ruta.appendChild(el('p', 'muted small', 'Från Airthings. Streckade linjer = gränsen för godtagbart (orange) och dåligt (rött). Dygn visar varje mätning, vecka och månad timsnitt, år dygnssnitt.'));
    bg.appendChild(ruta); document.body.appendChild(bg);
    function stang() { bg.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') stang(); }
    x.addEventListener('click', stang);
    bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.addEventListener('keydown', esc);
    function rita2(h) {
      kropp.replaceChildren();
      var visade = 0;
      HIST.forEach(function (k) {
        var m = matt(k), col = h.serier && h.serier[k];
        if (!m || !col) return;
        visade++;
        var blk = el('div', 'luft-hist-blk');
        var rub = el('div', 'luft-hist-rub'); rub.appendChild(el('b', null, m.namn)); rub.appendChild(el('span', 'muted small', m.enh));
        blk.appendChild(rub); kropp.appendChild(blk);
        graf(blk, h.t, col, m, period);
      });
      if (!visade) kropp.appendChild(el('p', 'muted', 'Airthings har ingen historik för den här perioden.'));
    }
    function ladda() {
      [].forEach.call(seg.children, function (b) { b.classList.toggle('active', b.dataset.p === period); });
      if (minne[period]) { rita2(minne[period]); return; }
      kropp.replaceChildren(el('p', 'muted', 'Hämtar historik…'));
      var p = period;
      C.api('airthingsHistorik', { sn: sn, period: p }).then(function (h) {
        minne[p] = h; if (p === period && bg.isConnected) rita2(h);
      }, function (e) { if (p === period) kropp.replaceChildren(el('p', 'smh-fel', 'Kunde inte hämta historiken: ' + (e && e.message || 'okänt fel'))); });
    }
    ladda();
  }

  function kalla() { return !data && !fel || data && data.konfigurerad === false ? null : HubKortInfo.kalla('Airthings', data && data.t, fel || data && data.gammal && 'Svarar inte just nu'); }
  /* Samlad info bakom kortets ikon (kortinfo.js) */
  HubKortInfo.reg(['smart.luft'], function () {
    var l = data && data.enheter || [], svaga = l.filter(function (d) { return typeof d.batteri === 'number' && d.batteri <= 15; }), rader = [];
    var bra = l.filter(function (d) { var b = samlat(matvarden(d)); return b === 'good'; }).length;
    MATT.slice(0, 7).forEach(function (m) {
      var x = l.filter(function (d) { return d.v && d.v[m.k] && typeof d.v[m.k].v === 'number'; }).sort(function (a, b) { return b.v[m.k].v - a.v[m.k].v; });
      if (!x.length) return;
      var hog = x[0].v[m.k].v, lag = x[x.length - 1].v[m.k].v, b = betyg(m, hog);
      rader.push(m.g ? [m.namn + ', högst', tal(hog, m.dec) + ' ' + m.enh + ' i ' + x[0].namn, b === 'poor' ? 'fel' : b === 'fair' ? 'obs' : ''] : [m.namn, (lag === hog ? '' : tal(lag, m.dec) + ' till ') + tal(hog, m.dec) + ' ' + m.enh]);
    });
    if (l.length) rader.push(['Batterier', svaga.length ? 'Lågt i ' + svaga.map(function (d) { return d.namn; }).join(', ') : 'Alla räcker', svaga.length ? 'obs' : 'bra']);
    return { tal: l.length ? [[String(l.length), 'mätare'], [bra + ' av ' + l.length, 'har bra luft', bra < l.length ? 'obs' : 'bra']] : [], rader: rader, kallor: [kalla()] };
  });

  window.HubLuft = {
    kalla: kalla,
    historik: historik,
    enheter: somEnheter,
    render: function (core) {
      C = core;
      if (!behovs()) { clearInterval(timer); timer = null; return; }
      rita();
      hamta(5 * 60000);
      clearInterval(timer);
      timer = setInterval(function () { if (!document.hidden && behovs()) hamta(5 * 60000); }, 60000);
    }
  };
})();
