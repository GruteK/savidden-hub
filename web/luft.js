/* Luftkvalitet (Niklas 2026-12-20): kortet "luft" på fliken Smarta hem med Airthings-mätarnas senaste värden
 * (backend Airthings.js, action "airthings"). Bara läsning. Backend cachar 5 min (Airthings kvot ca 120 anrop/h),
 * så vi hämtar högst var femte minut. Svaret sparas lokalt (hub:luft) och visas direkt vid nästa besök.
 * Färgerna följer Airthings egna gränser: bra (turkos), godtagbart (orange), dåligt (rött). */
(function () {
  'use strict';
  var NYCKEL = 'hub:luft';
  var C, data = null, hamtar = false, senast = 0, fel = null, vy = null, timer = null;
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
  function kort() { return document.querySelector('[data-view="smart"] > .kort[data-id="luft"] .smh'); }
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
      var tr = el('tr'); tr.appendChild(el('td', null, d.namn));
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
        id: 'airthings:' + d.sn, name: d.namn, category: 'airthings', status: {}, airthings: true,
        online: !t || Date.now() - t < 6 * 3600000, betyg: samlat(mv),
        delar: mv.map(function (x, i) { var n = KORT[x.m.k]; return (i && n ? n + ' ' : '') + x.text; }),
        under: [mv[0] ? mv[0].m.namn : '', BETYG[samlat(mv)], alder(t), typeof d.batteri === 'number' ? 'batteri ' + d.batteri + ' %' : ''].filter(Boolean).join(' · ')
      };
    });
  }

  window.HubLuft = {
    enheter: somEnheter,
    render: function (core, v) {
      C = core; vy = v;
      if (v !== 'smart') { clearInterval(timer); timer = null; return; }
      rita();
      hamta(5 * 60000);
      clearInterval(timer);
      timer = setInterval(function () { if (!document.hidden && vy === 'smart') hamta(5 * 60000); }, 60000);
    }
  };
})();
