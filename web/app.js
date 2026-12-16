/* Savidden Hub – webbapp. Läser data, styr ingenting. */
(function () {
  'use strict';

  var CFG = window.HUB_CONFIG || {};
  var LS_PREFIX = 'hub:p:';
  var HOURLY_DAYS = 14, DAILY_MONTHS = 13;
  var state = { token: null, now: null, view: 'now', historyDays: 7 };
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- Visningsläge: dator, surfplatta, mobil ---------- */
  function pickMode() {
    var forced = new URLSearchParams(location.search).get('mode') || localStorage.getItem('hub:mode');
    if (forced === 'desktop' || forced === 'tablet' || forced === 'mobile') return forced;
    var w = window.innerWidth;
    return w < 700 ? 'mobile' : w < 1200 && matchMedia('(pointer: coarse)').matches ? 'tablet' : 'desktop';
  }
  function applyMode() { document.documentElement.dataset.mode = pickMode(); }
  $('mode-toggle').addEventListener('click', function () {
    var order = ['desktop', 'tablet', 'mobile'];
    var next = order[(order.indexOf(document.documentElement.dataset.mode) + 1) % 3];
    localStorage.setItem('hub:mode', next);
    applyMode(); renderAll();
  });
  var resizeTimer;
  window.addEventListener('resize', function () {
    applyMode();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderAll, 200);
  });
  applyMode();

  /* ---------- Inloggning: lösenord ger en enhetsnyckel som gäller i 90 dagar ---------- */
  var TOKEN_KEY = 'hub:token';
  state.token = localStorage.getItem(TOKEN_KEY);

  function showLogin(on, message) {
    $('login').hidden = !on;
    $('app').hidden = on;
    $('side').hidden = on;
    $('logout').hidden = on;
    $('login-error').hidden = !message;
    $('login-error').textContent = message || '';
    if (on) setTimeout(function () { ($('username').value ? $('password') : $('username')).focus(); }, 50);
  }

  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = e.target.querySelector('button');
    btn.disabled = true;
    var username = $('username').value.trim(), password = $('password').value;
    post({ action: 'login', username: username, password: password, device: deviceName() }).then(function (res) {
      btn.disabled = false;
      if (!res.ok) { showLogin(true, res.error || 'Kunde inte logga in'); return; }
      saveCredential(username, password);
      $('password').value = '';
      state.token = res.data.token;
      localStorage.setItem(TOKEN_KEY, state.token);
      start();
    }).catch(function () { btn.disabled = false; showLogin(true, 'Ingen kontakt med servern'); });
  });

  // Be webbläsarens lösenordshanterare (Chrome m.fl.) att spara inloggningen. Formuläret skickas med
  // fetch, så vi talar om uttryckligen att inloggningen lyckades.
  function saveCredential(id, password) {
    try {
      if (window.PasswordCredential && navigator.credentials && navigator.credentials.store) {
        navigator.credentials.store(new window.PasswordCredential({ id: id, password: password, name: id }))
          .catch(function () {});
      }
    } catch (e) { /* stöds inte */ }
  }

  function deviceName() {
    var ua = navigator.userAgent;
    var kind = /iPad|Tablet/i.test(ua) ? 'Surfplatta' : /Mobi|Android|iPhone/i.test(ua) ? 'Mobil' : 'Dator';
    return kind + ' (' + (/Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : 'okänt') + ')';
  }

  function signedOut(message) {
    state.token = null;
    localStorage.removeItem(TOKEN_KEY);
    Object.keys(localStorage).filter(function (k) { return k.indexOf(LS_PREFIX) === 0; })
      .forEach(function (k) { localStorage.removeItem(k); });
    mem = null;
    clearTimeout(nowTimer); nowTimer = null;
    showLogin(true, message);
  }

  $('logout').addEventListener('click', function () {
    api('logout').catch(function () {});
    signedOut();
  });

  /* ---------- API ---------- */
  function post(body) {
    return fetch(CFG.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      credentials: 'omit'
    }).then(function (r) { return r.json(); });
  }

  function api(action, params) {
    if (!state.token) return Promise.reject(new Error('Inte inloggad'));
    return post({ action: action, params: params || {}, token: state.token }).then(function (res) {
      if (res.ok) return res.data;
      if (res.status === 401) signedOut(res.error);
      throw new Error(res.error || 'Fel från servern');
    });
  }

  /* ---------- Lokal cache: en post per partition, bara ändrade skrivs ----------
   * localStorage läses och tolkas EN gång per sidladdning; därefter hålls partitionerna i minnet (mem)
   * och hålls i takt med localStorage när sync skriver eller tar bort något.
   */
  var mem = null;
  function localParts() {
    if (mem) return mem;
    mem = {};
    Object.keys(localStorage).forEach(function (k) {
      if (k.indexOf(LS_PREFIX) !== 0) return;
      try { mem[k.slice(LS_PREFIX.length)] = decodePart(JSON.parse(localStorage.getItem(k))); } catch (e) { /* trasig post */ }
    });
    return mem;
  }

  /**
   * Kolumnformat från servern: { "$c": [fält], "$r": [[värden]] } blir en lista av objekt igen.
   * localStorage sparar det kompakta formatet; minnet håller objekten.
   */
  function decodePart(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    var out = {};
    Object.keys(obj).forEach(function (k) {
      var v = obj[k];
      if (!v || !Array.isArray(v.$c) || !Array.isArray(v.$r)) { out[k] = v; return; }
      out[k] = v.$r.map(function (vals) {
        var r = {};
        v.$c.forEach(function (c, i) { if (vals[i] !== null && vals[i] !== undefined) r[c] = vals[i]; });
        return r;
      });
    });
    return out;
  }

  /** withNow: hämta även nu-läget i samma anrop (sparar ett anrop mot Apps Script vid start). */
  function sync(withNow) {
    var parts = localParts(), have = {};
    Object.keys(parts).forEach(function (k) { have[k] = parts[k].version; });
    setStatus('Synkar…');
    return api('sync', { have: have, hourlyDays: HOURLY_DAYS, dailyMonths: DAILY_MONTHS, withNow: !!withNow, fmt: 2 }).then(function (res) {
      var changed = Object.keys(res.changed);
      changed.forEach(function (k) {
        parts[k] = decodePart(res.changed[k]);
        try { localStorage.setItem(LS_PREFIX + k, JSON.stringify(res.changed[k])); } catch (e) { console.warn(e); }
      });
      // Släng partitioner som fallit ur fönstret
      Object.keys(parts).forEach(function (k) {
        if (res.keys.indexOf(k) === -1) { delete parts[k]; localStorage.removeItem(LS_PREFIX + k); }
      });
      setStatus(changed.length ? changed.length + ' uppdaterade' : 'Aktuell');
      if (res.now) gotNow(res.now);
      else if (withNow) refreshNow(); // äldre backend utan withNow
      if (changed.length) renderAll();
    }).catch(function (e) { setStatus('Offline: visar sparad data'); console.warn(e); });
  }

  /*
   * Nu-läget uppdateras på servern var 5:e minut. Appen frågar därför strax efter att nästa
   * uppdatering bör finnas (version + 5,5 min), i stället för varje minut.
   */
  var NOW_PERIOD = 330000, nowTimer = null;
  function gotNow(now) {
    state.now = now;
    if (state.view === 'now') renderNow();
    clearTimeout(nowTimer);
    var age = Date.now() - (Date.parse(now && now.version) || Date.now());
    nowTimer = setTimeout(pollNow, Math.max(60000, NOW_PERIOD - age));
  }
  function pollNow() {
    if (document.hidden) { nowTimer = null; return; } // tas upp igen när fliken syns
    refreshNow();
  }
  function refreshNow() {
    return api('now').then(gotNow).catch(function (e) {
      console.warn(e);
      clearTimeout(nowTimer);
      nowTimer = setTimeout(pollNow, 120000);
    });
  }

  function setStatus(text) {
    $('sync-status').textContent = text + ' · ' + new Date().toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  }

  var started = false;
  function start() {
    showLogin(false);
    if (started) { renderAll(); sync(true); return; }
    started = true;
    checkOwner();
    renderAll();
    sync(true);
    var lastSync = Date.now();
    setInterval(function () { if (!document.hidden) { lastSync = Date.now(); sync(); } }, 15 * 60000);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      var nowAge = Date.now() - (Date.parse(state.now && state.now.version) || 0);
      if (Date.now() - lastSync > 5 * 60000) { lastSync = Date.now(); sync(nowAge > NOW_PERIOD); }
      else if (nowAge > NOW_PERIOD) refreshNow();
      else if (!nowTimer) gotNow(state.now);
    });
  }

  /* ---------- Data-hjälp ---------- */
  function prices() {
    var p = localParts().prices;
    return p ? p.today.concat(p.tomorrow) : [];
  }
  function dailyRows() {
    var parts = localParts(), rows = [];
    Object.keys(parts).filter(function (k) { return k.indexOf('daily/') === 0; }).sort()
      .forEach(function (k) { rows = rows.concat(parts[k].rows); });
    return rows;
  }
  function hourlyRows() {
    var parts = localParts(), rows = [];
    Object.keys(parts).filter(function (k) { return k.indexOf('hourly/') === 0; }).sort()
      .forEach(function (k) { rows = rows.concat(parts[k].rows); });
    return rows;
  }
  function currentSlot(slots) {
    var t = Date.now(), cur = null;
    slots.forEach(function (s) { if (Date.parse(s.t) <= t) cur = s; });
    return cur;
  }
  function window_(slots, hours, cheapest) {
    var future = slots.filter(function (s) { return Date.parse(s.t) + 3600000 > Date.now(); });
    if (future.length < 2) return null;
    var step = (Date.parse(future[1].t) - Date.parse(future[0].t)) / 60000 || 60;
    var n = Math.max(1, Math.round(hours * 60 / step)), best = null;
    for (var i = 0; i + n <= future.length; i++) {
      var sum = 0;
      for (var j = i; j < i + n; j++) sum += future[j].p;
      if (!best || (cheapest ? sum < best.sum : sum > best.sum)) best = { sum: sum, i: i, start: future[i].t, end: Date.parse(future[i + n - 1].t) + step * 60000 };
    }
    if (!best) return null;
    best.avg = best.sum / n;
    return best;
  }

  /* ---------- Formatering ---------- */
  var nf = function (d) { return new Intl.NumberFormat('sv-SE', { minimumFractionDigits: d, maximumFractionDigits: d }); };
  function ore(sek) { return sek == null ? '–' : nf(0).format(sek * 100); }
  function kr(v) { return v == null ? '–' : nf(2).format(v) + ' kr'; }
  function kwh(v, d) { return v == null ? '–' : nf(d == null ? 1 : d).format(v) + ' kWh'; }
  function kw(w) { return w == null ? '–' : nf(1).format(w / 1000) + ' kW'; }
  function hhmm(t) { return new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }
  function dayName(t) { return new Date(t).toLocaleDateString('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' }); }
  var LEVEL = { VERY_CHEAP: 'Mycket billigt', CHEAP: 'Billigt', NORMAL: 'Normalt', EXPENSIVE: 'Dyrt', VERY_EXPENSIVE: 'Mycket dyrt' };

  /* ---------- DOM-hjälp ---------- */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function card(label, value, sub, valueClass) {
    var c = el('div', 'card');
    c.appendChild(el('div', 'label', label));
    c.appendChild(el('div', 'value' + (valueClass ? ' ' + valueClass : ''), value));
    if (sub) c.appendChild(el('div', 'sub', sub));
    return c;
  }
  function fill(id, nodes) {
    var host = $(id);
    host.replaceChildren.apply(host, nodes);
  }

  var SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs, text) {
    var e = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
  }

  /** Stapeldiagram. items: [{v, label, cls, title, sep}] */
  function barChart(hostId, items, opts) {
    var host = $(hostId);
    var W = Math.max(300, host.clientWidth || 1000), H = host.classList.contains('tall') ? 300 : 220;
    if (hostId === 'now-price-chart' && document.documentElement.dataset.mode === 'tablet') H = 400;
    var L = 44, R = 8, T = 10, B = 28;
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img', 'aria-label': opts.title || '' });
    if (!items.length) { host.replaceChildren(el('p', 'muted', 'Ingen data ännu.')); return; }
    var max = Math.max.apply(null, items.map(function (i) { return i.v || 0; })) || 1;
    var nice = niceMax(max), plotH = H - T - B, bw = (W - L - R) / items.length;
    for (var g = 0; g <= 4; g++) {
      var y = T + plotH - plotH * g / 4;
      svg.appendChild(svgEl('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'grid' }));
      svg.appendChild(svgEl('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', class: 'axis' }, opts.fmt(nice * g / 4)));
    }
    items.forEach(function (it, i) {
      var h = Math.max(0, (it.v || 0) / nice * plotH), x = L + i * bw;
      var r = svgEl('rect', { x: x + bw * 0.1, y: T + plotH - h, width: Math.max(1, bw * 0.8), height: h, class: 'bar ' + (it.cls || '') });
      r.appendChild(svgEl('title', {}, it.title || ''));
      svg.appendChild(r);
      if (it.sep) svg.appendChild(svgEl('line', { x1: x, x2: x, y1: T, y2: T + plotH, class: 'day-sep' }));
      if (it.label) svg.appendChild(svgEl('text', { x: x + bw / 2, y: H - 8, 'text-anchor': 'middle', class: 'axis' }, it.label));
    });
    host.replaceChildren(svg);
  }
  function niceMax(v) {
    var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    var steps = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10];
    for (var i = 0; i < steps.length; i++) if (n <= steps[i]) return steps[i] * p;
    return 10 * p;
  }

  function priceItems(slots, highlight) {
    var cur = currentSlot(slots), every = document.documentElement.dataset.mode === 'desktop' ? 3 : 6;
    return slots.map(function (s, i) {
      var d = new Date(s.t), inBest = highlight && Date.parse(s.t) >= Date.parse(highlight.start) && Date.parse(s.t) < highlight.end;
      return {
        v: s.p * 100,
        cls: levelClass(s.l) + (s === cur ? ' cur' : '') + (inBest ? ' best' : ''),
        sep: i > 0 && d.getHours() === 0 && d.getMinutes() === 0,
        label: d.getMinutes() === 0 && d.getHours() % every === 0 ? hhmm(s.t) : '',
        title: dayName(s.t) + ' ' + hhmm(s.t) + ': ' + ore(s.p) + ' öre/kWh'
      };
    });
  }

  function levelClass(l) {
    return l === 'VERY_CHEAP' || l === 'CHEAP' ? 'lv-cheap' : l === 'EXPENSIVE' || l === 'VERY_EXPENSIVE' ? 'lv-exp' : 'lv-normal';
  }

  /* ---------- Vyer ---------- */
  function sourceCard(cls, label, value, sub, extra) {
    var c = card(label, value, sub);
    cls.split(' ').filter(Boolean).forEach(function (x) { c.classList.add(x); });
    if (extra) c.insertBefore(extra, c.lastChild);
    return c;
  }
  function meter(pct) {
    var m = el('div', 'meter'), f = el('div');
    f.style.width = Math.max(0, Math.min(100, pct)) + '%';
    m.appendChild(f);
    return m;
  }
  function nextLevelChange(slots, cur) {
    if (!cur) return '';
    var lc = levelClass(cur.l), t = Date.parse(cur.t);
    for (var i = 0; i < slots.length; i++) {
      var s = slots[i];
      if (Date.parse(s.t) > t && levelClass(s.l) !== lc) {
        var dir = s.p < cur.p ? 'sjunker till ' : 'stiger till ';
        return dir + ore(s.p) + ' öre kl ' + hhmm(s.t);
      }
    }
    return '';
  }
  function chip(cls, text) { return el('span', 'chip ' + cls, text); }

  function renderNow() {
    var slots = prices(), cur = currentSlot(slots), v = state.now && state.now.vrm;
    var grid = v && v.gridPower;
    var load = v && v.consumptionPower, bat = v && v.batteryPower;
    var tabletMode = document.documentElement.dataset.mode === 'tablet';
    var change = nextLevelChange(slots, cur);
    var todayRow = todayDaily();
    fill('now-cards', [
      sourceCard('src-price ' + (cur ? levelClass(cur.l) : ''), 'Elpris nu', cur ? ore(cur.p) + ' öre' : '–',
        cur ? (LEVEL[cur.l] || '') + (change ? ' · ' + change : '') : 'Väntar på data'),
      sourceCard('src-cost', 'Kostnad idag', todayRow && todayRow.cost != null ? kr(todayRow.cost) : '–',
        todayRow && todayRow.kwh != null ? kwh(todayRow.kwh) + ' köpt' : 'Köpt el från Tibber')
    ]);
    var vrmCards = [
      sourceCard('src-solar', 'Sol', v ? kw(v.pvPower) : '–', todayRow && todayRow.solar != null ? 'Idag ' + kwh(todayRow.solar) : 'Solceller'),
      sourceCard('src-battery', 'Batteri', v && v.batterySoc != null ? Math.round(v.batterySoc) + ' %' : '–',
        bat == null ? '' : Math.abs(bat) < 50 ? 'Vilar' : (bat >= 0 ? 'Laddar ' : 'Laddar ur ') + kw(Math.abs(bat)),
        v && v.batterySoc != null ? meter(v.batterySoc) : null),
      sourceCard('src-load', 'Förbrukning', v ? kw(load) : '–', 'Just nu')
    ];
    // Bara om systemet faktiskt har nätanslutning (annars är värdet tomt)
    if (grid != null && Math.abs(grid) >= 1) {
      vrmCards.push(sourceCard('src-grid', 'AC-ingång', kw(Math.abs(grid)), grid >= 0 ? 'Tar in' : 'Matar ut'));
    }
    fill('vrm-cards', vrmCards);
    var best = window_(slots, 3, true), worst = window_(slots, 3, false);
    barChart('now-price-chart', priceItems(slots, null), { fmt: function (x) { return nf(0).format(x); }, title: 'Elpris öre per kWh' });
    var chips = [];
    if (best) chips.push(chip('chip-cheap', 'Billigaste 3 h: ' + dayName(best.start) + ' ' + hhmm(best.start) + '–' + hhmm(best.end) + ', snitt ' + ore(best.avg) + ' öre'));
    if (worst && !tabletMode) chips.push(chip('chip-exp', 'Dyrast: ' + dayName(worst.start) + ' ' + hhmm(worst.start) + '–' + hhmm(worst.end) + ', snitt ' + ore(worst.avg) + ' öre'));
    if (state.now && state.now.vrmError) chips.push(chip('chip-err', 'VRM: ' + state.now.vrmError));
    fill('now-cheapest', chips);
    renderToday(todayRow);
    renderLast30();
  }

  function todayDaily() {
    var today = new Date().toLocaleDateString('sv-SE');
    return dailyRows().filter(function (r) { return r.date === today; })[0] || null;
  }

  function renderToday(r) {
    var list = $('today-list');
    var rows = [];
    function row(k, v, cls) {
      var dt = el('dt', null, k), dd = el('dd', 'num' + (cls ? ' ' + cls : ''), v);
      rows.push(dt, dd);
    }
    var box = $('today-vrm');
    if (!r) {
      list.replaceChildren(el('dt', 'muted', 'Ingen data för idag ännu.'));
      box.replaceChildren();
      return;
    }
    var avgPrice = r.kwh ? r.cost / r.kwh : null;
    row('Kostnad el', kr(r.cost), 'big');
    row('Köpt', kwh(r.kwh));
    row('Snittpris köpt', avgPrice == null ? '–' : ore(avgPrice) + ' öre');
    list.replaceChildren.apply(list, rows);

    // Victron-systemet (frysar och djurstuga) redovisas för sig
    var g = r.gridToHouse || 0, so = r.solarToHouse || 0, b = r.batteryToHouse || 0, tot = g + so + b;
    if (r.solar == null && !tot) { box.replaceChildren(); return; }
    var kv = el('dl', 'kv'), vr = [];
    vr.push(el('dt', null, 'Sol producerat'), el('dd', 'num c-solar', kwh(r.solar)));
    vr.push(el('dt', null, 'Förbrukat'), el('dd', 'num', kwh(tot)));
    var own = so + Math.max(0, b - (r.gridToBattery || 0));
    if (avgPrice != null && own) vr.push(el('dt', null, 'Sparade'), el('dd', 'num c-battery', kr(own * avgPrice)));
    kv.replaceChildren.apply(kv, vr);
    var parts = [el('div', 'muted small', 'Frysar & djurstuga'), kv];
    if (tot) {
      var bar = el('div', 'mix'), legend = el('div', 'mix-legend');
      [['solar', 'Sol', so], ['battery', 'Batteri', b], ['grid', 'AC-ingång', g]].forEach(function (x) {
        if (!x[2]) return;
        var share = x[2] / tot * 100, seg = el('div', 'bg-' + x[0]);
        seg.style.width = share + '%';
        bar.appendChild(seg);
        legend.appendChild(el('span', 'c-' + x[0], x[1] + ' ' + nf(0).format(share) + ' %'));
      });
      parts.push(el('div', 'muted small', 'Elen kom från'), bar, legend);
    }
    box.replaceChildren.apply(box, parts);
  }

  function renderLast30() {
    var since = new Date(Date.now() - 30 * 86400000).toLocaleDateString('sv-SE');
    var rows = dailyRows().filter(function (r) { return r.date > since; });
    var sum = function (k) { return rows.reduce(function (a, r) { return a + (r[k] || 0); }, 0); };
    $('month-total').textContent = rows.length ? 'Totalt ' + kr(sum('cost')) + ' · ' + kwh(sum('kwh'), 0) + ' köpt · sol frysar ' + kwh(sum('solar'), 0) : '';
    barChart('now-30-chart', rows.map(function (r, i) {
      return { v: r.cost, cls: 'buy', label: i % 5 === 0 ? r.date.slice(8) + '/' + Number(r.date.slice(5, 7)) : '', title: r.date + ': ' + kr(r.cost) + ', ' + kwh(r.kwh) + ', sol ' + kwh(r.solar) };
    }), { fmt: function (x) { return nf(0).format(x); }, title: 'Kostnad per dag' });
  }

  function renderPrices() {
    var slots = prices(), best = window_(slots, 3, true);
    barChart('prices-chart', priceItems(slots, null), { fmt: function (x) { return nf(0).format(x); }, title: 'Elpris öre per kWh' });
    var w = function (label, x) {
      return card(label, x ? ore(x.avg) + ' öre' : '–', x ? dayName(x.start) + ' ' + hhmm(x.start) + '–' + hhmm(x.end) : 'Ingen kommande data');
    };
    var c1 = window_(slots, 1, true), c3 = best, e3 = window_(slots, 3, false);
    var all = slots.map(function (s) { return s.p; });
    fill('prices-windows', [
      w('Billigaste timmen', c1), w('Billigaste 3 timmarna', c3), w('Dyraste 3 timmarna', e3),
      card('Snitt idag + imorgon', all.length ? ore(all.reduce(function (a, b) { return a + b; }, 0) / all.length) + ' öre' : '–', slots.length + ' prisperioder')
    ]);
  }

  function renderHistory() {
    var days = state.historyDays;
    var since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    var rows = dailyRows().filter(function (r) { return r.date >= since; });
    var sum = function (k) { return rows.reduce(function (a, r) { return a + (r[k] || 0); }, 0); };
    var bought = sum('kwh'), cost = sum('cost'), solar = sum('solar'), sold = sum('soldKwh'), profit = sum('profit');
    var selfUse = sum('solarToHouse') + sum('batteryToHouse');
    var avgPrice = bought ? cost / bought : null;
    fill('history-cards', [
      card('Köpt el', kwh(bought, 0), kr(cost)),
      card('Snittpris köpt', avgPrice == null ? '–' : ore(avgPrice) + ' öre', 'per kWh inkl. skatt och moms'),
      card('Sol i ösystemet', kwh(solar, 0), 'Till frysar och djurstuga ' + kwh(selfUse, 0)),
      card('Ösystemet sparade', avgPrice == null ? '–' : kr(selfUse * avgPrice), 'dess last × gårdens snittpris'),
      card('Såld el', kwh(sold, 0), kr(profit))
    ]);

    if (days <= 7) {
      var hrs = hourlyRows().filter(function (r) { return r.from.slice(0, 10) >= since; });
      $('history-chart-title').textContent = 'Kostnad per timme';
      barChart('history-chart', hrs.map(function (r) {
        var d = new Date(r.from);
        return { v: r.cost, sep: d.getHours() === 0, label: d.getHours() === 12 ? dayName(r.from) : '', title: dayName(r.from) + ' ' + hhmm(r.from) + ': ' + kr(r.cost) + ', ' + kwh(r.kwh, 2) };
      }), { fmt: function (x) { return nf(1).format(x); }, title: 'Kostnad per timme' });
    } else if (days <= 31) {
      $('history-chart-title').textContent = 'Kostnad per dag';
      barChart('history-chart', rows.map(function (r, i) {
        return { v: r.cost, label: i % 3 === 0 ? r.date.slice(5) : '', title: r.date + ': ' + kr(r.cost) + ', ' + kwh(r.kwh) };
      }), { fmt: function (x) { return nf(0).format(x); }, title: 'Kostnad per dag' });
    } else {
      var months = {};
      rows.forEach(function (r) { var m = r.date.slice(0, 7); months[m] = (months[m] || 0) + (r.cost || 0); });
      $('history-chart-title').textContent = 'Kostnad per månad';
      barChart('history-chart', Object.keys(months).sort().map(function (m) {
        return { v: months[m], label: m, title: m + ': ' + kr(months[m]) };
      }), { fmt: function (x) { return nf(0).format(x); }, title: 'Kostnad per månad' });
    }

    var table = $('history-table');
    var head = el('tr');
    ['Datum', 'Köpt', 'Kostnad', 'Snittpris', 'Sol', 'Sol till frysar/stuga', 'Batteri till frysar/stuga', 'Såld'].forEach(function (h) { head.appendChild(el('th', null, h)); });
    var body = rows.slice().reverse().map(function (r) {
      var tr = el('tr');
      [r.date, kwh(r.kwh), kr(r.cost), r.kwh ? ore(r.cost / r.kwh) + ' öre' : '–', kwh(r.solar), kwh(r.solarToHouse),
        kwh(r.batteryToHouse), kwh(r.soldKwh)].forEach(function (v) { tr.appendChild(el('td', null, v)); });
      return tr;
    });
    table.replaceChildren.apply(table, [head].concat(body));
  }

  /** Ritar bara fliken som syns. Övriga ritas när man byter till dem. */
  function renderAll() {
    if ($('app').hidden) return;
    if (state.view === 'now') renderNow();
    else if (state.view === 'prices') renderPrices();
    else if (state.view === 'history') renderHistory();
    else if (state.view === 'analys' && window.HubAnalys) window.HubAnalys.render(core);
  }

  /* Delade hjälpfunktioner för analysfliken (analys.js). Bara läsning av lokal data. */
  var core = {
    localParts: localParts, prices: prices, dailyRows: dailyRows, hourlyRows: hourlyRows, currentSlot: currentSlot,
    el: el, card: card, fill: fill, barChart: barChart,
    nf: nf, ore: ore, kr: kr, kwh: kwh, hhmm: hhmm, dayName: dayName
  };

  /* ---------- Navigering ---------- */
  $('tabs').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-view]');
    if (!b) return;
    state.view = b.dataset.view;
    $('page-title').textContent = b.textContent.trim();
    document.querySelectorAll('#tabs button').forEach(function (x) { x.classList.toggle('active', x === b); });
    document.querySelectorAll('main .view').forEach(function (v) { v.hidden = v.dataset.view !== state.view; });
    renderAll();
    if (state.view === 'launcher') loadLauncher();
  });
  $('history-range').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-days]');
    if (!b) return;
    state.historyDays = Number(b.dataset.days);
    document.querySelectorAll('#history-range button').forEach(function (x) { x.classList.toggle('active', x === b); });
    renderHistory();
  });

  /* ---------- GK Launcher: Bygg APK (bara ägaren; servern kontrollerar också) ---------- */
  var launcherTimer = null;
  function checkOwner() {
    api('me').then(function (me) { $('tab-launcher').hidden = !(me && me.owner); }).catch(function () {});
  }
  function renderLauncher(b) {
    clearTimeout(launcherTimer); launcherTimer = null;
    var btn = $('launcher-build');
    if (!b || !b.configured) {
      btn.disabled = true;
      fill('launcher-cards', []);
      $('launcher-note').textContent = 'Inte inställt: lägg in LAUNCHER_ADMIN_URL och LAUNCHER_BUILD_KEY i hubbens Script Properties, och samma nyckel som BUILD_KEY i launcherns skript.';
      fill('launcher-pending', []);
      return;
    }
    var run = b.run, busy = run && run.status !== 'completed';
    var runText = !run ? 'Inget bygge än' : busy ? 'Bygger… (#' + run.number + ')'
      : run.conclusion === 'success' ? 'Klart (#' + run.number + ')' : 'Misslyckades (#' + run.number + ')';
    fill('launcher-cards', [
      card('Senaste bygget', runText, run && run.updated ? new Date(run.updated).toLocaleString('sv-SE') : null,
        run && run.conclusion && run.conclusion !== 'success' ? 'bad' : null),
      card('Väntar på bygge', b.ahead == null ? '–' : b.ahead + ' ändringar', b.devVersion ? 'version ' + b.devVersion : null),
      card('Senaste APK', b.latestRelease && b.latestRelease.apk ? b.latestRelease.apk : '–',
        b.synced ? (b.synced.already ? 'finns i Drive' : 'kopierad till Drive nu') : b.syncError ? 'Drive: ' + b.syncError : null)
    ]);
    btn.disabled = !!busy || !b.ahead;
    $('launcher-note').textContent = busy ? 'Bygget tar några minuter. APK:n läggs i Drive-mappen när det är klart, sedan hittar telefonen den själv.'
      : !b.ahead ? 'Inget nytt att bygga.' : '';
    fill('launcher-pending', (b.pending || []).map(function (c) { return el('li', null, c.msg); }));
    if (busy && state.view === 'launcher') launcherTimer = setTimeout(loadLauncher, 20000);
  }
  function loadLauncher() {
    $('launcher-note').textContent = 'Hämtar status…';
    api('launcherBuildStatus').then(renderLauncher).catch(function (e) { $('launcher-note').textContent = e.message; });
  }
  $('launcher-pair').addEventListener('click', function () {
    var btn = $('launcher-pair');
    btn.disabled = true;
    $('launcher-note').textContent = 'Kopplar…';
    api('launcherPair', { url: CFG.apiUrl }).then(function () {
      $('launcher-note').textContent = 'Klart. Telefonerna ställer in Savidden Hub själva vid nästa synk med admin-sidan (eller tryck Synka nu i launcherns inställningar).';
      btn.disabled = false;
    }).catch(function (e) { $('launcher-note').textContent = e.message; btn.disabled = false; });
  });
  $('launcher-build').addEventListener('click', function () {
    var btn = $('launcher-build');
    btn.disabled = true;
    $('launcher-note').textContent = 'Startar bygget…';
    api('launcherBuild').then(renderLauncher).catch(function (e) { $('launcher-note').textContent = e.message; btn.disabled = false; });
  });

  /* ---------- Klocka och datum (syns mest i surfplatteläget) ---------- */
  function tick() {
    var d = new Date();
    $('clock').textContent = d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
    var date = d.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
    $('page-date').textContent = date.charAt(0).toUpperCase() + date.slice(1);
  }
  tick();
  setInterval(tick, 15000);

  /* ---------- Start ---------- */
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  if (!CFG.apiUrl || CFG.apiUrl.indexOf('SÄTT') === 0) {
    showLogin(true, 'Hubben är inte konfigurerad ännu (config.js).');
  } else if (state.token) {
    start();
  } else {
    showLogin(true);
  }
})();
