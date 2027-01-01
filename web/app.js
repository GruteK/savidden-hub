/* Savidden Hub – webbapp. Läser data, styr ingenting. */
(function () {
  'use strict';

  var CFG = window.HUB_CONFIG || {};
  var LS_PREFIX = 'hub:p:';
  var HOURLY_DAYS = 14, DAILY_MONTHS = 13, QPRICE_DAYS = 3;
  /** Timdata som hämtas: minst 14 dagar, och alltid hela månaden hittills (månadens elpris). */
  function synkDagar() { return Math.max(HOURLY_DAYS, new Date().getDate()); }
  var state = { token: null, now: null, view: 'now', historyDays: 7 };
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- Visningsläge: dator, surfplatta, mobil ---------- */
  function pickMode() {
    var forced = new URLSearchParams(location.search).get('mode') || localStorage.getItem('hub:mode');
    var w = window.innerWidth;
    // Datorläget får inte låsa en telefon (sidan blev bredare än skärmen), då gäller mobil
    if (forced === 'desktop' && w < 700) forced = 'mobile';
    if (forced === 'desktop' || forced === 'tablet' || forced === 'mobile') return forced;
    return w < 700 ? 'mobile' : w < 1200 && matchMedia('(pointer: coarse)').matches ? 'tablet' : 'desktop';
  }
  function applyMode() { document.documentElement.dataset.mode = pickMode(); }
  $('mode-toggle').addEventListener('click', function () {
    var order = ['desktop', 'tablet', 'mobile'];
    var next = order[(order.indexOf(document.documentElement.dataset.mode) + 1) % 3];
    if (next === 'desktop' && window.innerWidth < 700) next = 'tablet';
    localStorage.setItem('hub:mode', next);
    applyMode(); renderAll();
  });
  var resizeTimer, ritadBredd = window.innerWidth;
  window.addEventListener('resize', function () {
    applyMode();
    // Tangentbordet i appen ändrar bara höjden. Ritas sidan om då tappar fältet man skriver i markören, och tangentbordet stängs.
    var f = document.activeElement;
    if (window.innerWidth === ritadBredd && f && f.matches('input, textarea, [contenteditable]')) return;
    ritadBredd = window.innerWidth;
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
    document.body.classList.toggle('inlogg', on);   // lägena som stilmallen följer
    document.body.classList.toggle('inne', !on);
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
    if (window.HubAppen) return window.HubAppen.enhet();
    var ua = navigator.userAgent;
    var kind = /iPad|Tablet/i.test(ua) ? 'Surfplatta' : /Mobi|Android|iPhone/i.test(ua) ? 'Mobil' : 'Dator';
    return kind + ' (' + (/Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : 'okänt') + ')';
  }

  function signedOut(message) {
    state.token = null;
    localStorage.removeItem(TOKEN_KEY); localStorage.removeItem('hub:agare'); localStorage.removeItem('hub:jessi'); localStorage.removeItem(BYGG_SPAR);
    Object.keys(localStorage).filter(function (k) { return k.indexOf(LS_PREFIX) === 0; })
      .forEach(function (k) { localStorage.removeItem(k); });
    mem = null;
    if (window.HubEkoflik) window.HubEkoflik.glom();
    if (window.HubOppnaData) window.HubOppnaData.glom();
    if (window.HubHjalp) window.HubHjalp.las();
    if (window.HubKontakter) window.HubKontakter.glom();
    if (window.HubSamtal) window.HubSamtal.glom();
    if (window.HubLappar) window.HubLappar.glom();
    if (window.HubJessi) window.HubJessi.glom();
    if (window.HubBujobok) window.HubBujobok.glom();
    if (window.HubDagen) window.HubDagen.glom();
    if (window.HubDinDag) window.HubDinDag.glom();
    if (window.HubReflektion) window.HubReflektion.glom();
    if (window.HubByggdator) window.HubByggdator.glom();
    if (window.HubMobil) { window.HubMobil.glom(); window.HubMobil.stang(); }   // en öppen popup får inte ligga över inloggningen
    clearTimeout(nowTimer); nowTimer = null;
    HubKortInfo.stang(); synkad = 0;
    // Nästa som loggar in är kanske inte ägaren: visa inget av ägarens förrän servern har svarat
    agareNu = kameror = false; visaAgareFlikar(false); laddade = {};
    showLogin(true, message);
  }

  $('logout').addEventListener('click', function () {
    api('logout').catch(function () {});
    signedOut();
  });

  /* ---------- API ---------- */
  function post(body) {
    return HubLaddar.folj(fetch(CFG.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
      credentials: 'omit'
    }).then(function (r) { return r.json(); }), body.action);
  }

  function api(action, params) {
    if (!state.token) return Promise.reject(new Error('Inte inloggad'));
    return post({ action: action, params: params || {}, token: state.token }).then(function (res) {
      if (res.ok) return res.data;
      // "Fel nyckel" kommer från launcherns väg: hubbens kod är äldre än sidan. Det säger inget om inloggningen, så ingen loggas ut (2026-12-29).
      if (res.status === 401 && res.error === 'Fel nyckel') throw new Error('Hubben håller på att uppdateras. Försök igen om några minuter.');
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
    return api('sync', { have: have, hourlyDays: synkDagar(), qpriceDays: QPRICE_DAYS, dailyMonths: DAILY_MONTHS, withNow: !!withNow, fmt: 2 }).then(function (res) {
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
      synkad = Date.now(); synkFel = '';
      if (res.now) gotNow(res.now);
      else if (withNow) refreshNow(); // äldre backend utan withNow
      if (changed.length) renderAll();
      HubTema.kolla(res.tema);
      if (!withNow) HubLayout.kolla(res.layout, res.appLayout); // vid start sköts det när vi vet vem som är inloggad (checkOwner)
    }).catch(function (e) { synkFel = e && e.message || 'Hubben svarar inte'; setStatus('Offline: visar sparad data'); console.warn(e); });
  }

  /*
   * Nu-läget uppdateras på servern var 5:e minut. Appen frågar därför strax efter att nästa
   * uppdatering bör finnas (version + 5,5 min), i stället för varje minut.
   */
  var NOW_PERIOD = 330000, nowTimer = null;
  function gotNow(now) {
    state.now = now;
    if (HubKort.syns('el')) renderNow();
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

  var synkad = 0, synkFel = '';   // när hubbens sparade data senast jämfördes med servern
  function setStatus(text) {
    $('sync-status').textContent = text + ' · ' + new Date().toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  }

  var started = false;
  function start() {
    // Kom man från en annan avdelning (t.ex. Ekonomi) utan inloggning: tillbaka dit efter inloggningen
    if (new URLSearchParams(location.search).get('till') === 'ekonomi') { location.replace('ekonomi.html'); return; }
    if (new URLSearchParams(location.search).get('till') === 'experiment' || location.hash === '#experiment') { location.replace('experiment.html'); return; }
    showLogin(false);
    if (started) { checkOwner(); renderAll(); sync(true); return; } // ny inloggning i samma flik, kanske någon annan
    started = true;
    checkOwner();
    renderAll();
    sync(true);
    var lastSync = Date.now();
    var syncTimer = setInterval(function () { if (!document.hidden) { lastSync = Date.now(); sync(); } }, 15 * 60000);
    // Intervallen kan ändras under Inställningar
    api('me').then(function (me) {
      var st = me && me.settings;
      if (!st) return;
      if (st.nuMin) NOW_PERIOD = (st.nuMin * 60 + 30) * 1000;
      if (st.webbSynkMin) {
        clearInterval(syncTimer);
        syncTimer = setInterval(function () { if (!document.hidden) { lastSync = Date.now(); sync(); } }, st.webbSynkMin * 60000);
      }
    }).catch(function () {});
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
  /** Timdata för de senaste 14 dagarna (insikterna och analysen räknar på två veckor). alla = allt som är synkat. */
  function hourlyRows(alla) {
    var parts = localParts(), rows = [];
    var fran = 'hourly/' + new Date(Date.now() - (HOURLY_DAYS - 1) * 86400000).toLocaleDateString('sv-SE');
    Object.keys(parts).filter(function (k) { return k.indexOf('hourly/') === 0 && (alla === true || k >= fran); }).sort()
      .forEach(function (k) { rows = rows.concat(parts[k].rows); });
    return rows;
  }
  /**
   * Månadens elpris per timme, från den 1:a till sista dagen: [{ t, p }], p = null där priset saknas.
   * Tibbers timpris från timdatan, dagarna närmast bakåt samt idag och imorgon från kvartspriserna (timmens snitt).
   */
  function manadsPriser() {
    var nu = new Date(), start = new Date(nu.getFullYear(), nu.getMonth(), 1).getTime(), slut = new Date(nu.getFullYear(), nu.getMonth() + 1, 1).getTime();
    var pris = {}, kvart = {}, parts = localParts(), H = 3600000;
    hourlyRows(true).forEach(function (r) { if (r.unitPrice != null) pris[Math.floor(Date.parse(r.from) / H)] = r.unitPrice; });
    var slots = prices();
    Object.keys(parts).forEach(function (k) { if (k.indexOf('qprices/') === 0) slots = parts[k].rows.concat(slots); });
    var sedda = {};
    slots.forEach(function (s) {
      var t = Date.parse(s.t), h = Math.floor(t / H);
      if (s.p == null || sedda[t]) return; // samma kvart kan finnas i både prices och qprices
      sedda[t] = true;
      (kvart[h] = kvart[h] || []).push(s.p);
    });
    Object.keys(kvart).forEach(function (h) { pris[h] = kvart[h].reduce(function (a, b) { return a + b; }, 0) / kvart[h].length; });
    var ut = [];
    for (var t = start; t < slut; t += H) { var p = pris[Math.floor(t / H)]; ut.push({ t: t, p: p == null ? null : p }); }
    return ut;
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
  // Formaterarna är dyra att skapa och används för varje stapel i diagrammen, så de sparas (Niklas 2026-12-27: appen var laggig)
  var NF = {};
  function nf(d) { return NF[d] || (NF[d] = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: d, maximumFractionDigits: d })); }
  function datumFormat(val) { var f = new Intl.DateTimeFormat('sv-SE', val); return function (t) { var d = new Date(t); return isNaN(d) ? String(d) : f.format(d); }; }
  function ore(sek) { return sek == null ? '–' : nf(0).format(sek * 100); }
  function kr(v) { return v == null ? '–' : nf(2).format(v) + ' kr'; }
  function kwh(v, d) { return v == null ? '–' : nf(d == null ? 1 : d).format(v) + ' kWh'; }
  /** Solcellsanläggningens energi: Wh när det inte finns en hel kWh att visa (Niklas 2027-01-01). */
  function solKwh(v) { return v != null && v < .995 ? nf(0).format(Math.round(v * 100) * 10) + ' Wh' : kwh(v); }
  function kw(w) { return w == null ? '–' : nf(1).format(w / 1000) + ' kW'; }
  var hhmm = datumFormat({ hour: '2-digit', minute: '2-digit' });
  /** Datum enligt riktlinjerna (§3c): "torsdag 17 december", aldrig 12-17 eller 17/12. */
  var dayName = datumFormat({ weekday: 'long', day: 'numeric', month: 'long' });
  var dagMan = datumFormat({ day: 'numeric', month: 'long' });
  /** Kortet ligger på en flik som inte visas (bara något av flikens kort är valt på Översikt). Det ritas när fliken öppnas. */
  function dold(host) { var v = host.closest('.view'); return !!v && v.hidden; }
  /** Nyckeltal. serie = { items, form: 'linje'|'staplar' } ger en liten kurva när kortet är större än 1×1
   *  eller när kugghjulets layout säger Linje/Staplar. Layout Nyckeltal visar bara talet. */
  function kpi(id, value, sub, cls, extra, serie) {
    var host = $(id);
    if (!host || dold(host)) return;
    var v = el('div', 'kpi-v' + (cls ? ' ' + cls : ''), value);
    var nodes = [v];
    if (extra) nodes.push(extra);
    if (sub) nodes.push(el('div', 'kpi-s', sub));
    var kort = host.closest('.kort'), vald = kort ? kort.dataset.vald : '', st = kort ? kort.dataset.storlek : '';
    // Nya visningar (insikt, mätare, topplista, växlande) ritas av diagram.js utifrån serien
    if (serie && serie.items && serie.items.length && /^(insikt|mätare|topplista|växlande)$/.test(vald || '')) {
      host.classList.remove('med-graf');
      var harNu = serie.items.some(function (i) { return /\bcur\b/.test(i.cls || ''); });
      window.HubDiagram.rita(host, serie.items, { fmt: serie.fmt || function (x) { return nf(x < 10 ? 1 : 0).format(x); }, nyckel: serie.nyckel || (harNu ? 'nu' : 'snitt'), stor: harNu ? function () { return value; } : null, title: sub || '', typ: serie.form });
      return;
    }
    if (window.HubDiagram.stoppaVaxla) window.HubDiagram.stoppaVaxla(host);
    var medGraf = serie && serie.items && serie.items.length && vald !== 'nyckeltal' && !(st === 'liten' && (!vald || vald === 'auto'));
    var g = medGraf ? el('div', 'kpi-graf') : null;
    if (g) nodes.push(g);
    host.classList.toggle('med-graf', !!medGraf);
    var forra = host.dataset.tal ? Number(host.dataset.tal) : null;
    host.replaceChildren.apply(host, nodes);
    // Talet räknas upp när det ändras (inte vid varje omritning)
    var nytt = window.HubDiagram.tal(value);
    if (nytt != null && nytt !== forra) { window.HubDiagram.rakna(v, forra); host.dataset.tal = nytt; }
    if (g) window.HubDiagram.spark(g, serie.items, vald === 'staplar' || vald === 'linje' ? vald : serie.form || 'linje');
  }
  /** Dagsrader som serie för små kurvor. */
  function dagSerie(rows, f, cls) {
    var idag = new Date().toLocaleDateString('sv-SE');
    return rows.map(function (r) {
      var v = f(r);
      return { v: v, cls: (cls || 'buy') + (r.date === idag ? ' cur' : ''), title: dagMan(r.date + 'T12:00') + ': ' + (v == null ? '–' : nf(1).format(v)) };
    });
  }
  var LEVEL = { VERY_CHEAP: 'Mycket billigt', CHEAP: 'Billigt', NORMAL: 'Normalt', EXPENSIVE: 'Dyrt', VERY_EXPENSIVE: 'Mycket dyrt' };

  /* ---------- DOM-hjälp ---------- */
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  // Senast visade tal per ruta, så att talet räknas upp bara när det ändras
  var forraTal = {};
  function card(label, value, sub, valueClass) {
    var c = el('div', 'card');
    c.appendChild(el('div', 'label', label));
    var ve = el('div', 'value' + (valueClass ? ' ' + valueClass : ''), value);
    c.appendChild(ve);
    if (window.HubDiagram) {
      var nytt = HubDiagram.tal(value);
      if (nytt != null && nytt !== forraTal[label]) { HubDiagram.rakna(ve, forraTal[label]); forraTal[label] = nytt; }
    }
    if (sub) c.appendChild(el('div', 'sub', sub));
    return c;
  }
  function fill(id, nodes) {
    var host = $(id);
    host.replaceChildren.apply(host, nodes);
  }

  /** Diagram i ett kort: staplar, linje, yta, tabell eller nyckeltal efter kortets val och storlek (diagram.js). */
  function barChart(hostId, items, opts) {
    var host = typeof hostId === 'string' ? $(hostId) : hostId;
    if (dold(host)) return;
    window.HubDiagram.rita(host, items, opts);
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

  /** Under en krona per kWh (elpris med skatt och moms, utan nätavgift) är elen billig, även dygnets dyraste timme (Niklas 2026-12-27). */
  var BILLIGT = 1;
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
    var load = v && v.consumptionPower, bat = v && v.batteryPower, dc = v && typeof v.dcLoadPower === 'number' ? v.dcLoadPower : null;
    var tabletMode = document.documentElement.dataset.mode === 'tablet';
    var change = nextLevelChange(slots, cur);
    var todayRow = todayDaily();
    kpi('kpi-pris', cur ? ore(cur.p) + ' öre' : '–', cur ? (LEVEL[cur.l] || '') + (change ? ' · ' + change : '') : 'Väntar på data',
      cur ? levelClass(cur.l) : '', null, { items: priceItems(slots, null), form: 'staplar' });
    kpi('kpi-kostnad', todayRow && todayRow.cost != null ? kr(todayRow.cost) : '–',
      todayRow && todayRow.kwh != null ? kwh(todayRow.kwh) + ' köpt' : 'Köpt el från Tibber', '', null,
      { items: dagSerie(dailyRows().slice(-14), function (r) { return r.cost; }), form: 'staplar' });
    var vrmCards = [
      sourceCard('src-solar', 'Sol', v ? solW(v.pvPower) : '–', todayRow && todayRow.solar != null ? 'Idag ' + solKwh(todayRow.solar) : 'Solceller'),
      sourceCard('src-battery', 'Batteri', v && v.batterySoc != null ? Math.round(v.batterySoc) + ' %' : '–',
        bat == null ? '' : Math.abs(bat) < 50 ? 'Vilar' : (bat >= 0 ? 'Laddar ' : 'Laddar ur ') + solW(Math.abs(bat)),
        v && v.batterySoc != null ? meter(v.batterySoc) : null),
      sourceCard('src-load', dc != null ? 'AC-last' : 'Förbrukning', v ? solW(load) : '–', 'Just nu')
    ];
    // DC-last (direkt på batteriet), bara om anläggningen rapporterar den (integrationstråden PR #78)
    if (dc != null) vrmCards.push(sourceCard('src-load', 'DC-last', dc < 1000 ? nf(0).format(dc) + ' W' : solW(dc), v.dcTodayKwh != null ? 'Idag ' + solKwh(v.dcTodayKwh) : 'Just nu'));
    // Bara om systemet faktiskt har nätanslutning (annars är värdet tomt)
    if (grid >= 1) {
      vrmCards.push(sourceCard('src-grid', 'AC-ingång', solW(grid), 'Tar in'));
    }
    // Litet kort (1×1): bara batteriet stort, sol och last som text
    var solKort = $('vrm-cards').closest('.kort');
    if (solKort && solKort.dataset.storlek === 'liten') {
      vrmCards = [sourceCard('src-battery', 'Batteri', v && v.batterySoc != null ? Math.round(v.batterySoc) + ' %' : '–',
        v ? 'Sol ' + solW(v.pvPower) + ' · last ' + solW(load) + (dc != null ? ' · DC ' + nf(0).format(dc) + ' W' : '') : '', v && v.batterySoc != null ? meter(v.batterySoc) : null)];
    }
    if (v && v.batterySoc != null) HubTema.krans(solKort, v.batterySoc / 100);
    if (!solVisning(v, todayRow, load, bat, dc, grid)) { $('vrm-cards').classList.add('nt-rad'); fill('vrm-cards', vrmCards); }
    var best = window_(slots, 3, true), worst = window_(slots, 3, false);
    barChart('now-price-chart', priceItems(slots, null), { fmt: function (x) { return nf(0).format(x); }, stor: function (x) { return nf(0).format(x) + ' öre'; }, nyckel: 'nu', title: 'Elpris öre per kWh' });
    var chips = [];
    if (best) chips.push(chip('chip-cheap', 'Billigaste 3 h: ' + dayName(best.start) + ' ' + hhmm(best.start) + '–' + hhmm(best.end) + ', snitt ' + ore(best.avg) + ' öre'));
    if (worst) chips.push(chip(worst.avg < BILLIGT ? 'chip-lugn' : 'chip-exp', 'Dyrast: ' + dayName(worst.start) + ' ' + hhmm(worst.start) + '–' + hhmm(worst.end) + ', snitt ' + ore(worst.avg) + ' öre'));
    if (state.now && state.now.vrmError) chips.push(chip('chip-err', 'VRM: ' + state.now.vrmError));
    fill('now-cheapest', chips);
    renderToday(todayRow);
  }

  /* Solcellskortets visningar (kugghjulet): Auto | Systemet (solceller.js) | Flöde | Nyckeltal | Staplar | Växlande */
  /** Solcellsinstallationens effekt: i watt under en kilowatt, annars står det 0,0 kW hela vintern. */
  function solW(v) { return v != null && Math.abs(v) < 999.5 ? nf(0).format(v) + ' W' : kw(v); }
  function solVisning(v, todayRow, load, bat, dc, grid) {
    var host = $('vrm-cards'), k = host.closest('.kort'), val = k && k.dataset.vald;
    if (!val || val === 'auto' || !window.HubVisning) { if (window.HubDiagram) HubDiagram.stoppaVaxla(host); return false; }
    host.classList.remove('nt-rad');
    if (val === 'systemet' && window.HubSolceller) { if (window.HubDiagram) HubDiagram.stoppaVaxla(host); HubSolceller.system(host, core); return true; }
    if (val === 'flöde') { if (window.HubDiagram) HubDiagram.stoppaVaxla(host); solFlode(host, v, load, bat, dc, grid); return true; }
    var soc = v && v.batterySoc != null ? Math.round(v.batterySoc) : null, pv = v ? v.pvPower || 0 : 0;
    var rader = [];
    if (v) {
      rader.push({ cls: pv >= 3 ? 'ins-bra' : '', tagg: 'Sol', text: pv >= 3 ? 'Solcellerna ger ' + solW(pv) + ' just nu' : 'Ingen sol just nu', detalj: todayRow && todayRow.solar != null ? 'Idag ' + solKwh(todayRow.solar) : '' });
      if (bat != null) rader.push({ cls: bat < -50 && soc != null && soc < 30 ? 'ins-varning' : '', tagg: 'Batteri', text: Math.abs(bat) < 50 ? 'Batteriet vilar på ' + soc + ' %' : (bat >= 0 ? 'Laddar med ' : 'Laddar ur med ') + solW(Math.abs(bat)), detalj: soc != null ? soc + ' % laddat' : '' });
      rader.push({ cls: '', tagg: 'Last', text: 'Egenförbrukning ' + solW(load) + (dc != null ? ' + DC ' + nf(0).format(dc) + ' W' : ''), detalj: dc != null && v.dcTodayKwh != null ? 'DC idag ' + solKwh(v.dcTodayKwh) : '' });
      if (grid >= 1) rader.push({ cls: '', tagg: 'AC', text: 'Tar in ' + solW(grid) + ' på AC-ingången' });
    }
    var delar = [{ namn: 'Sol', v: pv, text: solW(pv), cls: 'solar' }, { namn: 'Last', v: load || 0, text: solW(load), cls: 'house' }];
    if (dc != null) delar.push({ namn: 'DC-last', v: dc, text: nf(0).format(dc) + ' W', cls: 'house' });
    if (bat != null) delar.push({ namn: bat >= 0 ? 'Batteri laddar' : 'Batteri laddar ur', v: Math.abs(bat), text: solW(Math.abs(bat)), cls: 'battery' });
    if (grid >= 1) delar.push({ namn: 'AC-ingång', v: Math.abs(grid), text: solW(grid), cls: 'grid' });
    return window.HubVisning.rita(host, { varde: soc == null ? '–' : soc + ' %', under: 'batteri · sol ' + solW(pv) + ' · last ' + solW(load), cls: 'c-battery',
      matare: soc == null ? null : { andel: soc / 100 }, rader: rader, delar: delar }, val);
  }
  /** Flöde: sol, batteri och last som noder med animerade linjer åt det håll elen går. */
  function solFlode(host, v, load, bat, dc, grid) {
    var NS = 'http://www.w3.org/2000/svg';
    function s(tag, a, text) { var e = document.createElementNS(NS, tag); Object.keys(a).forEach(function (x) { e.setAttribute(x, a[x]); }); if (text != null) e.textContent = text; return e; }
    var pv = v ? v.pvPower || 0 : 0, soc = v && v.batterySoc != null ? Math.round(v.batterySoc) : null;
    var svg = s('svg', { viewBox: '0 0 320 210', class: 'flode', role: 'img', 'aria-label': 'Elflöde' });
    var N = { sol: [60, 40], bat: [60, 168], last: [262, 70], ac: [262, 172] };
    function linje(a, b, w, cls) {
      var aktiv = w >= 3, d = 'M' + N[a][0] + ' ' + N[a][1] + ' L' + N[b][0] + ' ' + N[b][1];
      svg.appendChild(s('path', { d: d, class: 'flode-bana' }));
      if (aktiv) {
        var p = s('path', { d: d, class: 'flode-strom ' + cls });
        p.style.setProperty('--fart', Math.max(0.6, 3.2 - Math.log10(w)) + 's');
        svg.appendChild(p);
      }
    }
    var tillLast = Math.min(pv, load || 0);
    if (pv >= 3) linje('sol', 'last', tillLast, 'solar');
    if (bat != null && bat > 30) linje('sol', 'bat', bat, 'battery');
    if (bat != null && bat < -30) linje('bat', 'last', -bat, 'battery');
    if (grid >= 1) linje('ac', 'last', grid, 'grid');
    function nod(n, cls, rub, varde) {
      var g = s('g', { class: 'flode-nod ' + cls });
      g.appendChild(s('circle', { cx: N[n][0], cy: N[n][1], r: 30 }));
      g.appendChild(s('text', { x: N[n][0], y: N[n][1] - 4, 'text-anchor': 'middle', class: 'flode-v' }, varde));
      g.appendChild(s('text', { x: N[n][0], y: N[n][1] + 12, 'text-anchor': 'middle', class: 'flode-r' }, rub));
      svg.appendChild(g);
    }
    nod('sol', 'solar', 'Sol', solW(pv));
    nod('bat', 'battery', soc == null ? 'Batteri' : 'Batteri ' + soc + ' %', bat == null ? '–' : solW(Math.abs(bat)));
    nod('last', 'house', dc != null ? 'Last + DC' : 'Last', solW((load || 0) + (dc || 0)));
    if (grid >= 1) nod('ac', 'grid', 'AC-ingång', solW(grid));
    host.replaceChildren(svg);
  }

  /* Idag-kortets visningar: Auto | Nyckeltal | Ring | Lista | Växlande */
  function idagVisning(r) {
    var vx = $('today-vx'), k = vx && vx.closest('.kort'), val = k && k.dataset.vald;
    var auto = !val || val === 'auto' || !window.HubVisning || !r;
    $('today-list').hidden = !auto; $('today-vrm').hidden = !auto; vx.hidden = auto;
    if (auto) { if (window.HubDiagram) HubDiagram.stoppaVaxla(vx); return false; }
    var avgPrice = r.kwh ? r.cost / r.kwh : null;
    var g = r.gridToHouse || 0, so = r.solarToHouse || 0, b = r.batteryToHouse || 0;
    var own = so + Math.max(0, b - (r.gridToBattery || 0));
    var rader = [
      { cls: '', tagg: 'Köpt', text: kwh(r.kwh) + ' köpt från Tibber', detalj: avgPrice == null ? '' : 'Snittpris ' + ore(avgPrice) + ' öre/kWh' },
      { cls: 'ins-bra', tagg: 'Sol', text: 'Solcellerna har gett ' + solKwh(r.solar), detalj: '' }
    ];
    if (avgPrice != null && own) rader.push({ cls: 'ins-bra', tagg: 'Sparat', text: kr(own * avgPrice) + ' sparat med sol och batteri' });
    var delar = [{ namn: 'Köpt el', v: r.kwh || 0, text: kwh(r.kwh), cls: 'buy' }, { namn: 'Sol', v: r.solar || 0, text: solKwh(r.solar), cls: 'solar' }];
    if (b) delar.push({ namn: 'Från batteri', v: b, text: kwh(b), cls: 'battery' });
    return window.HubVisning.rita(vx, { varde: kr(r.cost), under: 'kostnad el idag · ' + kwh(r.kwh) + ' köpt', rader: rader, delar: delar }, val);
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
    if (idagVisning(r)) return;
    var avgPrice = r.kwh ? r.cost / r.kwh : null;
    row('Kostnad el', kr(r.cost), 'big');
    row('Köpt', kwh(r.kwh));
    row('Snittpris köpt', avgPrice == null ? '–' : ore(avgPrice) + ' öre');
    list.replaceChildren.apply(list, rows);

    // Solcellsinstallationen (Victron) redovisas för sig
    var g = r.gridToHouse || 0, so = r.solarToHouse || 0, b = r.batteryToHouse || 0, tot = g + so + b;
    if (r.solar == null && !tot) { box.replaceChildren(); return; }
    var kv = el('dl', 'kv'), vr = [];
    vr.push(el('dt', null, 'Sol producerat'), el('dd', 'num c-solar', solKwh(r.solar)));
    vr.push(el('dt', null, 'Förbrukat'), el('dd', 'num', kwh(tot)));
    var own = so + Math.max(0, b - (r.gridToBattery || 0));
    if (avgPrice != null && own) vr.push(el('dt', null, 'Sparade'), el('dd', 'num c-battery', kr(own * avgPrice)));
    kv.replaceChildren.apply(kv, vr);
    var parts = [el('div', 'muted small', 'Solcellsinstallationen'), kv];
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
    $('month-total').textContent = rows.length ? 'Totalt ' + kr(sum('cost')) + ' · ' + kwh(sum('kwh'), 0) + ' köpt · sol ' + kwh(sum('solar'), 0) : '';
    barChart('now-30-chart', rows.map(function (r, i) {
      return { v: r.cost, cls: 'buy', label: i % (innerWidth < 600 ? 10 : 6) === 0 ? dagMan(r.date + 'T12:00') : '', title: r.date + ': ' + kr(r.cost) + ', ' + kwh(r.kwh) + ', sol ' + solKwh(r.solar) };
    }), { fmt: function (x) { return nf(0).format(x); }, stor: kr, nyckel: 'summa', title: 'Kostnad per dag' });
  }

  function renderPrices() {
    var slots = prices(), best = window_(slots, 3, true);
    barChart('prices-chart', priceItems(slots, null), { fmt: function (x) { return nf(0).format(x); }, stor: function (x) { return nf(0).format(x) + ' öre'; }, nyckel: 'nu', title: 'Elpris öre per kWh' });
    // Små kurvor: perioden markerad, resten nedtonat
    var w = function (id, x, dyr) {
      var items = slots.map(function (sl) {
        var t = Date.parse(sl.t), inne = x && t >= Date.parse(x.start) && t < x.end;
        return { v: sl.p * 100, cls: inne ? (dyr ? x.avg < BILLIGT ? 'lv-normal' : 'lv-exp' : 'lv-cheap') : 'dim', title: hhmm(sl.t) + ': ' + ore(sl.p) + ' öre' };
      });
      kpi(id, x ? ore(x.avg) + ' öre' : '–', x ? dayName(x.start) + ' ' + hhmm(x.start) + '–' + hhmm(x.end) : 'Ingen kommande data', '', null, { items: items, form: 'staplar' });
    };
    var c1 = window_(slots, 1, true), c3 = best, e3 = window_(slots, 3, false);
    var all = slots.map(function (s) { return s.p; });
    w('p-c1', c1); w('p-c3', c3); w('p-e3', e3, true);
    kpi('p-snitt', all.length ? ore(all.reduce(function (a, b) { return a + b; }, 0) / all.length) + ' öre' : '–', slots.length + ' prisperioder', '', null,
      { items: priceItems(slots, null), form: 'linje' });
  }

  /** Kortet Elpris hela månaden: yta per timme. Staplar och tabell visar dagssnitt, 744 timmar blir oläsligt där. */
  function renderManadspris() {
    var host = $('p-manad-chart'), tim = manadsPriser(), kanda = tim.filter(function (x) { return x.p != null; });
    var form = window.HubDiagram.typ(host.closest('.kort'), { typ: 'yta', hog: true }), nuH = Math.floor(Date.now() / 3600000), idag = new Date().getDate();
    // Kurvan fyller kortet: från första till sista kända priset, inga tomma dagar i kanterna (Niklas 2026-12-24)
    if (kanda.length) tim = tim.slice(tim.indexOf(kanda[0]), tim.indexOf(kanda[kanda.length - 1]) + 1);
    var dag1 = new Date(tim[0].t).getDate(), antalDagar = new Date(tim[tim.length - 1].t).getDate() - dag1 + 1;
    var steg = Math.ceil(antalDagar / (host.clientWidth < 600 ? 7 : 16));
    var dagText = function (d) { return (d - dag1) % steg === 0 ? String(d) : ''; };
    var info = '';
    if (kanda.length) {
      var lag = kanda.reduce(function (a, b) { return b.p < a.p ? b : a; }), hog = kanda.reduce(function (a, b) { return b.p > a.p ? b : a; });
      var nar = function (x) { return ' (' + dagMan(x.t) + ' kl. ' + hhmm(x.t) + ')'; };
      var manad = new Date().toLocaleDateString('sv-SE', { month: 'long' });
      info = manad.charAt(0).toUpperCase() + manad.slice(1) + ': snitt ' + ore(kanda.reduce(function (a, x) { return a + x.p; }, 0) / kanda.length) + ' öre · lägst ' + ore(lag.p) + nar(lag) + ' · högst ' + ore(hog.p) + nar(hog);
    }
    $('p-manad-info').textContent = info;
    var items, perDag = form === 'staplar' || form === 'tabell';
    if (perDag) {
      var dagar = {};
      tim.forEach(function (x) { var d = new Date(x.t).getDate(); (dagar[d] = dagar[d] || { t: x.t, p: [] }); if (x.p != null) dagar[d].p.push(x.p); });
      items = Object.keys(dagar).map(function (d) {
        var g = dagar[d], v = g.p.length ? g.p.reduce(function (a, b) { return a + b; }, 0) / g.p.length : null;
        return { v: v == null ? null : v * 100, cls: 'buy' + (Number(d) === idag ? ' cur' : ''), label: dagText(Number(d)), title: dayName(g.t) + ': ' + (v == null ? '–' : ore(v) + ' öre/kWh') };
      });
    } else {
      items = tim.map(function (x) {
        var d = new Date(x.t);
        return {
          v: x.p == null ? null : x.p * 100, cls: Math.floor(x.t / 3600000) === nuH ? 'cur' : '',
          sep: d.getHours() === 0 && d.getDay() === 1 && d.getDate() > 1,
          label: d.getHours() === 12 ? dagText(d.getDate()) : '',
          title: dayName(x.t) + ' ' + hhmm(x.t) + ': ' + (x.p == null ? 'inget pris ännu' : ore(x.p) + ' öre/kWh')
        };
      });
    }
    // Bara yta, linje och staplar visar luckor där priser saknas, övriga visningar räknar på kända priser
    if (!kanda.length || !/^(yta|linje|staplar)$/.test(form)) items = items.filter(function (i) { return i.v != null; });
    barChart(host, items, { fmt: function (x) { return nf(0).format(x); }, stor: function (x) { return nf(0).format(x) + ' öre'; }, nyckel: perDag ? 'snitt' : 'nu', typ: 'yta', hog: true, title: perDag ? 'Dagssnitt' : 'Elpris öre per kWh', sikte: true });
  }

  function renderHistory() {
    var days = state.historyDays;
    var since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    var rows = dailyRows().filter(function (r) { return r.date >= since; });
    var sum = function (k) { return rows.reduce(function (a, r) { return a + (r[k] || 0); }, 0); };
    var bought = sum('kwh'), cost = sum('cost'), solar = sum('solar'), sold = sum('soldKwh'), profit = sum('profit');
    var selfUse = sum('solarToHouse') + sum('batteryToHouse');
    var avgPrice = bought ? cost / bought : null;
    kpi('h-kopt', kwh(bought, 0), kr(cost), '', null, { items: dagSerie(rows, function (r) { return r.kwh; }), form: 'staplar' });
    kpi('h-snitt', avgPrice == null ? '–' : ore(avgPrice) + ' öre', 'per kWh inkl. skatt och moms', '', null,
      { items: dagSerie(rows, function (r) { return r.kwh ? r.cost / r.kwh * 100 : null; }), form: 'linje' });
    kpi('h-sol', kwh(solar, 0), 'Egenförbrukning ' + kwh(selfUse, 0), 'c-solar', null,
      { items: dagSerie(rows, function (r) { return r.solar; }, 'solar'), form: 'staplar' });
    kpi('h-spar', avgPrice == null ? '–' : kr(selfUse * avgPrice), 'dess last × gårdens snittpris', 'c-battery', null,
      { items: dagSerie(rows, function (r) { return ((r.solarToHouse || 0) + (r.batteryToHouse || 0)) * (r.kwh ? r.cost / r.kwh : avgPrice || 0); }, 'battery'), form: 'staplar' });
    kpi('h-sald', kwh(sold, 0), kr(profit), '', null, { items: dagSerie(rows, function (r) { return r.soldKwh; }), form: 'staplar' });

    if (days <= 7) {
      var hrs = hourlyRows().filter(function (r) { return r.from.slice(0, 10) >= since; });
      $('history-chart-title').textContent = 'Kostnad per timme';
      barChart('history-chart', hrs.map(function (r) {
        var d = new Date(r.from);
        return { v: r.cost, sep: d.getHours() === 0, label: d.getHours() === 12 ? dagMan(r.from) : '', title: dayName(r.from) + ' ' + hhmm(r.from) + ': ' + kr(r.cost) + ', ' + kwh(r.kwh, 2) };
      }), { fmt: function (x) { return nf(1).format(x); }, stor: kr, title: 'Kostnad per timme' });
    } else if (days <= 31) {
      $('history-chart-title').textContent = 'Kostnad per dag';
      barChart('history-chart', rows.map(function (r, i) {
        return { v: r.cost, label: i % (innerWidth < 600 ? 10 : 6) === 0 ? dagMan(r.date + 'T12:00') : '', title: dayName(r.date + 'T12:00') + ': ' + kr(r.cost) + ', ' + kwh(r.kwh) };
      }), { fmt: function (x) { return nf(0).format(x); }, stor: kr, title: 'Kostnad per dag' });
    } else {
      var months = {};
      rows.forEach(function (r) { var m = r.date.slice(0, 7); months[m] = (months[m] || 0) + (r.cost || 0); });
      $('history-chart-title').textContent = 'Kostnad per månad';
      barChart('history-chart', Object.keys(months).sort().map(function (m) {
        var namn = new Date(m + '-15T12:00').toLocaleDateString('sv-SE', { month: 'long', year: 'numeric' });
        return { v: months[m], label: namn.split(' ')[0], title: namn + ': ' + kr(months[m]) };
      }), { fmt: function (x) { return nf(0).format(x); }, stor: kr, title: 'Kostnad per månad' });
    }

    // Detaljkortet: tabell som standard, eller kostnad per dag som diagram (kugghjulet)
    var detKort = $('history-table').closest('.kort'), detVal = detKort ? detKort.dataset.vald : '';
    var somDiagram = detVal === 'staplar' || detVal === 'linje' || detVal === 'yta';
    $('history-table-wrap').hidden = somDiagram;
    $('history-table-chart').hidden = !somDiagram;
    if (somDiagram) {
      barChart('history-table-chart', rows.map(function (r, i) {
        return { v: r.cost, cls: 'buy', label: i % (innerWidth < 600 ? 10 : 6) === 0 ? dagMan(r.date + 'T12:00') : '', title: dayName(r.date + 'T12:00') + ': ' + kr(r.cost) + ', ' + kwh(r.kwh) };
      }), { fmt: function (x) { return nf(0).format(x); }, stor: kr, title: 'Kostnad per dag' });
    }
    var table = $('history-table');
    var head = el('tr');
    ['Datum', 'Köpt', 'Kostnad', 'Snittpris', 'Sol', 'Sol till egenförbrukning', 'Batteri till egenförbrukning', 'Såld'].forEach(function (h) { head.appendChild(el('th', null, h)); });
    var body = rows.slice().reverse().map(function (r) {
      var tr = el('tr');
      [r.date, kwh(r.kwh), kr(r.cost), r.kwh ? ore(r.cost / r.kwh) + ' öre' : '–', solKwh(r.solar), solKwh(r.solarToHouse),
        solKwh(r.batteryToHouse), kwh(r.soldKwh)].forEach(function (v) { tr.appendChild(el('td', null, v)); });
      return tr;
    });
    table.replaceChildren.apply(table, [head].concat(body));
  }

  /** Ritar bara fliken som syns. Övriga ritas när man byter till dem. */
  var ritar = false;
  function renderAll() {
    if ($('app').hidden || ritar) return;
    ritar = true;
    try {
      // Korten läggs ut först så att diagrammen vet sin storlek, sedan igen när innehållet finns (kort som följer innehållet)
      if (window.HubKort) HubKort.layout(state.view);
      HubKort.vila(true);
      HubDiagram.samla(true);
      // Översikten kan ha kort från alla flikar: varje del ritas och hämtas när något av dess kort visas
      if (HubKort.syns('el')) {
        renderNow(); renderPrices();
        if (window.HubAnalys) window.HubAnalys.render(core, 'nu');
      }
      if (HubKort.syns('elanalys')) {
        renderManadspris(); renderLast30(); renderHistory();
        if (window.HubAnalys) window.HubAnalys.render(core, 'analys');
      }
      if (window.HubEkoflik) window.HubEkoflik.render(core, state.view);
      // Sidor där kort från andra flikar kan ligga (data-gaster, som Jessis grejer) räknas som Översikten för modulerna som hör till den
      var pa = 'gaster' in document.querySelector('main .view[data-view="' + state.view + '"]').dataset ? 'now' : state.view;
      if (pa === 'now' && window.HubOversikt) window.HubOversikt.render(core);
      if (window.HubAppen) window.HubAppen.render(core, state.view, agareNu);
      if (window.HubMobil) window.HubMobil.kort(core, HubKort.visad('now', 'enheter') ? 'now' : state.view, agareNu);
      if (window.HubReflektion) window.HubReflektion.render(core, pa, agareNu);
      if (window.HubSmart) window.HubSmart.render(core, pa, agareNu, kameror);
      if (window.HubLuft) window.HubLuft.render(core);
      if (window.HubHogtalare) window.HubHogtalare.render(core, agareNu);
      if (window.HubSolceller && HubKort.syns('solceller')) window.HubSolceller.render(core);
      if (window.HubWebbkam) window.HubWebbkam.render(core, agareNu);
      if (window.HubNyheter) window.HubNyheter.render(core, pa);
      if (window.HubRegler) window.HubRegler.render(core, agareNu);
      if (window.HubRecept) window.HubRecept.render(core);
      if (window.HubInkop) window.HubInkop.render(core);
      if (window.HubLappar) window.HubLappar.render(core);
      if (window.HubJessi) window.HubJessi.render(core);
      if (window.HubBujobok) window.HubBujobok.render(core);
      if (window.HubDagen) window.HubDagen.render(core);
      if (window.HubDinDag) window.HubDinDag.render(core);
      if (window.HubInsikt) window.HubInsikt.render(core);
      $('history-range').hidden = state.view !== 'elanalys' && !HISTORIKKORT.some(function (id) { return HubKort.visad('elanalys', id); });
      HubDiagram.samla(false);
      HubKort.vila(false);
      if (window.HubKort) HubKort.layout(state.view);
      $('ts-nu').textContent = (window.HubKort ? HubKort.textSidaNu(state.view) : 100) + ' %';
    } finally { ritar = false; HubDiagram.samla(false); HubKort.vila(false); }
    laddaAgarflikar();
  }
  // Korten som följer valet 7 dagar, 30 dagar eller 12 månader i sidhuvudet
  var HISTORIKKORT = ['hkopt', 'hsnitt', 'hsald', 'hsol', 'hspar', 'hdiagram', 'htabell', 'insikt-hist'];

  /* Mobilkontroll, Fjärrhjälp och Inställningar hämtar när fliken öppnas, eller när något av deras kort visas på Översikt. */
  var laddade = {};
  function laddaAgarflikar() {
    [['launcher', function () { loadLauncher(); window.HubMobil.load(core); }, function () { clearTimeout(launcherTimer); launcherTimer = null; window.HubMobil.stang(); }],
      ['fjarrhjalp', function () { window.HubHjalp.load(core); }, function () { window.HubHjalp.stang(); }],
      ['kontakter', function () { window.HubKontakter.load(core); }, function () {}],
      ['samtalsappen', function () { window.HubSamtal.load(core); }, function () { window.HubSamtal.stang(!!(laddade.launcher || laddade.savidden)); }],
      ['savidden', function () { window.HubSavidden.load(core); }, function () { window.HubSavidden.stang(!!(laddade.launcher || laddade.samtalsappen)); }],
      ['installningar', function () { if (window.HubAdmin) window.HubAdmin.load(core); }, function () { $('adm-fel').hidden = true; }]].forEach(function (x) {
      var pa = HubKort.syns(x[0]);
      if (pa === !!laddade[x[0]]) return;
      laddade[x[0]] = pa;
      (pa ? x[1] : x[2])();
    });
  }

  /* Delade hjälpfunktioner för analysfliken (analys.js). Bara läsning av lokal data. */
  var core = {
    BILLIGT: BILLIGT, localParts: localParts, prices: prices, dailyRows: dailyRows, hourlyRows: hourlyRows, currentSlot: currentSlot,
    el: el, card: card, fill: fill, barChart: barChart, api: function (a, p) { return api(a, p); },
    nf: nf, ore: ore, kr: kr, kwh: kwh, hhmm: hhmm, dayName: dayName,
    now: function () { return state.now; }
  };

  window.HubByggdator.start(core.api);

  /* ---------- Samlad info bakom elkortens ikon (kortinfo.js) ---------- */
  function hubbKalla() { return HubKortInfo.kalla('Hubben', synkad, synkFel); }
  /** Tibbers priser täcker stunden just nu, annars har de slutat komma. */
  function tibberKalla() {
    var s = prices(), sist = s[s.length - 1];
    if (!sist) return { namn: 'Tibber', ton: '', text: 'Inga priser hämtade än' };
    var slut = Date.parse(sist.t) + 36e5, ok = slut > Date.now();
    return { namn: 'Tibber', ton: ok ? 'bra' : 'fel', text: (ok ? 'Priser till och med ' : 'Nya priser saknas, de sista gäller ') + dayName(sist.t) };
  }
  function spann(x) { return x ? ore(x.avg) + ' öre, ' + (new Date(x.start).toDateString() === new Date().toDateString() ? 'i dag ' : 'i morgon ') + hhmm(x.start) + '–' + hhmm(x.end) : 'Inga kommande priser'; }
  function infoPris() {
    var p = localParts().prices || { today: [], tomorrow: [] }, cur = currentSlot(prices()), s = prices();
    function snitt(l) { return l.length ? l.reduce(function (a, x) { return a + x.p; }, 0) / l.length : null; }
    function ytter(hog) { var x = p.today.reduce(function (a, b) { return !a || (hog ? b.p > a.p : b.p < a.p) ? b : a; }, null); return x ? ore(x.p) + ' öre kl ' + hhmm(x.t) : '–'; }
    return {
      tal: cur ? [[ore(cur.p) + ' öre', 'just nu'], [ore(snitt(p.today)) + ' öre', 'snitt i dag'], [p.tomorrow.length ? ore(snitt(p.tomorrow)) + ' öre' : '–', 'snitt i morgon']] : [],
      rader: cur ? [['Nivå', LEVEL[cur.l] || '–'], ['Lägst i dag', ytter(false)], ['Högst i dag', ytter(true)], ['Billigaste timmen', spann(window_(s, 1, true))], ['Billigaste 3 timmarna', spann(window_(s, 3, true))], ['Dyraste 3 timmarna', spann(window_(s, 3, false))],
        ['Morgondagens priser', p.tomorrow.length ? 'Har kommit' : 'Brukar komma strax efter 13']] : [],
      kallor: [tibberKalla(), hubbKalla()]
    };
  }
  function infoIdag() {
    var r = todayDaily(), nu = new Date().toLocaleDateString('sv-SE'), man = dailyRows().filter(function (x) { return x.date.slice(0, 7) === nu.slice(0, 7); });
    var igar = dailyRows().filter(function (x) { return x.date < nu; }).pop();
    function summa(k) { return man.reduce(function (a, x) { return a + (x[k] || 0); }, 0); }
    return {
      tal: r ? [[kr(r.cost), 'köpt el i dag'], [kwh(r.kwh), 'köpt'], [r.kwh ? ore(r.cost / r.kwh) + ' öre' : '–', 'snittpris']] : [],
      rader: [igar ? ['I går', kr(igar.cost) + ', ' + kwh(igar.kwh)] : null, man.length ? ['Denna månad', kr(summa('cost')) + ', ' + kwh(summa('kwh'), 0)] : null, r && r.solar != null ? ['Sol i dag', solKwh(r.solar)] : null],
      kallor: [tibberKalla(), hubbKalla()]
    };
  }
  function infoSol() {
    var v = state.now && state.now.vrm, r = todayDaily(), bat = v && v.batteryPower, t = v && Date.parse(v.dataAt || state.now.version), k = HubKortInfo.kalla('Victron VRM', t, state.now && state.now.vrmError);
    if (k.ton === 'bra') k.text = 'Svarar, anläggningen rapporterade ' + HubKortInfo.nar(t); else if (k.ton === 'obs') k.text = 'Anläggningen rapporterade senast ' + HubKortInfo.nar(t);
    return {
      tal: v ? [[v.batterySoc == null ? '–' : Math.round(v.batterySoc) + ' %', 'batteri', v.batterySoc != null && v.batterySoc <= 30 ? 'obs' : ''], [kw(v.pvPower), 'sol just nu'], [kw(v.consumptionPower), 'last just nu']] : [],
      rader: v ? [bat == null ? null : ['Batteriet', Math.abs(bat) < 50 ? 'Vilar' : (bat > 0 ? 'Laddar med ' : 'Laddar ur med ') + kw(Math.abs(bat))], typeof v.dcLoadPower === 'number' ? ['DC-last', nf(0).format(v.dcLoadPower) + ' W'] : null,
        r && r.solar != null ? ['Sol i dag', solKwh(r.solar)] : null, r ? ['Förbrukat i dag', kwh((r.gridToHouse || 0) + (r.solarToHouse || 0) + (r.batteryToHouse || 0))] : null] : [],
      kallor: [k, hubbKalla()]
    };
  }
  /** Historiken följer valet 7 dagar, 30 dagar eller 12 månader i sidhuvudet. dagar: fast antal för kort som inte gör det. */
  function infoHistorik(dagar) {
    var n = dagar || state.historyDays, fran = new Date(Date.now() - n * 864e5).toLocaleDateString('sv-SE'), l = dailyRows().filter(function (r) { return r.date >= fran; });
    var idag = new Date().toLocaleDateString('sv-SE'), hela = l.filter(function (r) { return r.date < idag && r.cost != null; });
    function summa(k) { return l.reduce(function (a, r) { return a + (r[k] || 0); }, 0); }
    function dag(hog) { var x = hela.reduce(function (a, b) { return !a || (hog ? b.cost > a.cost : b.cost < a.cost) ? b : a; }, null); return x ? kr(x.cost) + ', ' + dagMan(x.date + 'T12:00') : '–'; }
    var kop = summa('kwh'), cost = summa('cost');
    return {
      tal: l.length ? [[nf(0).format(cost) + ' kr', n >= 300 ? 'senaste 12 månaderna' : 'senaste ' + n + ' dagarna'], [kwh(kop, 0), 'köpt'], [kop ? ore(cost / kop) + ' öre' : '–', 'snittpris']] : [],
      rader: l.length ? [hela.length ? ['Snitt per dag', kr(hela.reduce(function (a, r) { return a + r.cost; }, 0) / hela.length)] : null, ['Dyraste dagen', dag(true)], ['Billigaste dagen', dag(false)], ['Sol i ösystemet', kwh(summa('solar'), 0)],
        ['Såld el', kwh(summa('soldKwh'), 0)], ['Dagar med uppgifter', String(l.length)]] : [],
      kallor: [tibberKalla(), hubbKalla()]
    };
  }
  function infoManadspris() {
    var l = manadsPriser(), k = l.filter(function (x) { return x.p != null; });
    function ytter(hog) { var x = k.reduce(function (a, b) { return (hog ? b.p > a.p : b.p < a.p) ? b : a; }); return ore(x.p) + ' öre, ' + dagMan(x.t) + ' kl ' + hhmm(x.t); }
    return {
      tal: k.length ? [[ore(k.reduce(function (a, x) { return a + x.p; }, 0) / k.length) + ' öre', 'snitt denna månad']] : [],
      rader: k.length ? [['Lägst', ytter(false)], ['Högst', ytter(true)], ['Timmar under 1 kr', nf(0).format(k.filter(function (x) { return x.p < BILLIGT; }).length / k.length * 100) + ' %'], ['Timmar med pris', k.length + ' av ' + l.length]] : [],
      kallor: [tibberKalla(), hubbKalla()]
    };
  }
  HubKortInfo.reg(['pris', 'psnitt', 'pc1', 'pc3', 'pe3', 'prisdiagram', 'pdiagram', 'insikt', 'an6', 'an0', 'ap-pris', 'ap-tid', 'ap-dygn'].map(function (x) { return 'el.' + x; }), infoPris);
  HubKortInfo.reg(['el.kostnad', 'el.idag'], infoIdag);
  HubKortInfo.reg(['el.frys', 'elanalys.an3', 'elanalys.an4'], infoSol);
  HubKortInfo.reg(['elanalys.pmanad', 'elanalys.insikt-pris'], infoManadspris);
  HubKortInfo.reg(['hkopt', 'hsnitt', 'hsald', 'hsol', 'hspar', 'hdiagram', 'htabell', 'insikt-hist', 'insikt-analys'].map(function (x) { return 'elanalys.' + x; }), function () { return infoHistorik(); });
  HubKortInfo.reg(['elanalys.dag30', 'elanalys.an5'], function () { return infoHistorik(30); });
  HubKortInfo.reg(['elanalys.an1', 'elanalys.an2'], function () { return infoHistorik(365); });

  /* ---------- Navigering ---------- */
  // Flikarna som gick upp i El (gamla bokmärken och sparade adresser)
  var GAMLA_FLIKAR = { prices: 'el', history: 'elanalys', analys: 'elanalys' };
  /** Fliken i menyn som en vy hör till: underflikar (data-under) hör till sin flik. */
  function flikFor(vy) { var s = document.querySelector('main .view[data-view="' + vy + '"]'); return s && s.dataset.under || vy; }
  /** Knapparna Översikt och en per underflik. Underflikar med data-agare visas bara för ägaren. */
  function ritaUnderflikar() {
    var flik = flikFor(state.view), under = Array.prototype.filter.call(document.querySelectorAll('main .view[data-under="' + flik + '"]'), function (s) { return agareNu || !('agare' in s.dataset); });
    $('underflikar').hidden = !under.length;
    $('underflikar').replaceChildren.apply($('underflikar'), [[flik, (document.querySelector('main .view[data-view="' + flik + '"]') || { dataset: {} }).dataset.namn || 'Översikt']].concat(under.map(function (s) { return [s.dataset.view, s.dataset.namn || 'Analys']; })).map(function (x) {
      var b = el('button', x[0] === state.view ? 'active aktiv' : null, x[1]);
      b.type = 'button'; b.dataset.vy = x[0]; b.setAttribute('aria-pressed', String(x[0] === state.view));
      return b;
    }));
  }
  /** Bytet med ljus i Skiffer och Jessis tema+ (flikbyte.js). Övriga teman byter direkt. */
  function visaFlik(vy) {
    vy = GAMLA_FLIKAR[vy] || vy;
    if (!document.querySelector('#side button[data-view="' + flikFor(vy) + '"]')) return;
    window.HubFlikbyte.byt(state.view, vy, function () { visaDirekt(vy); });
  }
  function visaDirekt(vy) {
    vy = GAMLA_FLIKAR[vy] || vy;
    var flik = flikFor(vy), b = document.querySelector('#side button[data-view="' + flik + '"]');
    if (!b) return;
    state.view = vy;
    $('page-title').textContent = b.textContent.trim();
    ritaUnderflikar();
    document.querySelectorAll('#side button[data-view]').forEach(function (x) {
      x.classList.toggle('active', x === b); x.classList.toggle('aktiv', x === b);
    });
    document.querySelectorAll('main .view').forEach(function (v) { v.hidden = v.dataset.view !== state.view; });
    // Fliken sparas i adressen (#smart osv.) så att F5 stannar kvar på samma sida (Niklas 2026-12-18)
    try { history.replaceState(null, '', vy === 'now' ? location.pathname + location.search : '#' + vy); } catch (e) { /* file:// m.m. */ }
    // Ett flikbyte hämtar alltid på nytt
    if (laddade.launcher) window.HubMobil.stang();
    if (laddade.fjarrhjalp) window.HubHjalp.stang();
    if (laddade.savidden) window.HubSavidden.stang();
    laddade = {};
    HubLaddar.ny();
    renderAll();
  }
  $('side').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-view]');
    if (b) visaFlik(b.dataset.view);
  });
  $('underflikar').addEventListener('click', function (e) { var b = e.target.closest('button[data-vy]'); if (b) visaFlik(b.dataset.vy); });
  $('logga').addEventListener('click', function () { visaFlik('now'); });
  (function () {
    var start = decodeURIComponent(location.hash.slice(1));
    if (start && start !== 'now' && /^[a-z]+$/.test(start)) visaDirekt(start);
  })();
  window.addEventListener('hashchange', function () {
    var vy = location.hash.slice(1) || 'now';
    if (vy !== state.view && /^[a-z]+$/.test(vy)) visaFlik(vy);
  });

  /* ---------- Menyn: ⋯ fäller ut de dolda ikonerna, Avdelning byter sida (riktlinjerna §4e) ---------- */
  $('mer').addEventListener('click', function () {
    var ut = !$('side').classList.contains('ikon-ut');
    $('side').classList.toggle('ikon-ut', ut);
    $('mer').setAttribute('aria-expanded', String(ut));
  });
  $('avd-knapp').addEventListener('click', function (e) {
    e.stopPropagation();
    var g = $('avd-knapp').parentElement, ut = !g.classList.contains('oppen');
    g.classList.toggle('oppen', ut);
    $('avd-knapp').setAttribute('aria-expanded', String(ut));
  });
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.avdgrupp')) { $('avd-knapp').parentElement.classList.remove('oppen'); $('avd-knapp').setAttribute('aria-expanded', 'false'); }
  });

  /* ---------- Kortsystemet (samma som Fordonshantering) ---------- */
  // Elkorten från Översikt, Elpris, Historik och Analys ligger i El. Enhetens egna val för dem följer med, en gång.
  HubKort.flyttaVal('elflik', ['el', 'elanalys'], [
    { vy: 'now', lv: ':2', kvar: true }, { vy: 'prices', id: { insikt: 'insikt-pris' } },
    { vy: 'history', id: { insikt: 'insikt-hist' } }, { vy: 'analys', id: { insikt: 'insikt-analys' } }
  ]);
  // Förhandsvisningen av Savidden-appen har flyttat från Mobilkontroll till en egen underflik (2026-12-29)
  if (!window.HubAppen) HubKort.flyttaVal('saviddensida', ['savidden'], [{ vy: 'launcher', kvar: true }]);
  // Bujosidorna har flyttat från Jessis grejer till en egen underflik (2026-12-29), även där kortet är valt till en annan sida
  HubKort.flyttaVal('bujoflik', ['bujo'], [{ vy: 'jessi' }]);
  Object.keys(localStorage).filter(function (k) { return /^hub:kort(val|2):/.test(k); }).forEach(function (k) {
    var s = localStorage.getItem(k);
    if (s.indexOf('"jessi.utskrifter"') >= 0) localStorage.setItem(k, s.split('"jessi.utskrifter"').join('"bujo.utskrifter"'));
  });
  HubKort.flikar({
    namn: function (vy) {
      var s = document.querySelector('main .view[data-view="' + vy + '"]'), b = document.querySelector('#side button[data-view="' + flikFor(vy) + '"]');
      return b.textContent.trim() + (s.dataset.under ? ', ' + (s.dataset.namn || 'Analys') : '');
    },
    far: function (vy) {
      var s = document.querySelector('main .view[data-view="' + vy + '"]'), b = document.querySelector('#side button[data-view="' + flikFor(vy) + '"]');
      return !!b && !b.hidden && (agareNu || !('agare' in s.dataset));
    }
  });
  document.querySelectorAll('main .view.rut').forEach(function (sek) { HubKort.init(sek.dataset.view, sek); });
  HubKort.onAndrad(function () { renderAll(); });
  $('ts-minus').addEventListener('click', function () { HubKort.textSida(state.view, -1); });
  $('ts-plus').addEventListener('click', function () { HubKort.textSida(state.view, 1); });
  HubLayout.start(api);
  if (state.token) HubTema.start(api);
  $('layout-knapp').addEventListener('click', function () { HubLayout.oppna(state.view); });
  $('history-range').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-days]');
    if (!b) return;
    state.historyDays = Number(b.dataset.days);
    document.querySelectorAll('#history-range button').forEach(function (x) { x.classList.toggle('active', x === b); x.classList.toggle('aktiv', x === b); });
    renderAll();
  });

  /* ---------- GK Launcher: Bygg APK (bara ägaren; servern kontrollerar också) ---------- */
  var BYGG_SPAR = 'hub:launcherbygge';   // senaste svaret, så att kortet syns direkt nästa gång (Niklas 2026-12-30)
  var launcherTimer = null, launcherBygger = false, launcherSvar = null, launcherLast = 0, agareNu = false, kameror = false;   // kameror: får se bilderna från kamerorna hemma
  /* Ägarflikarna visas direkt vid start från förra svaret (hub:agare), så Smarta hem inte dyker upp sist.
     Det är bara utseende: servern kontrollerar ägaren vid varje anrop. */
  /** Den egna sidan heter efter den som är inloggad, så att var och en bara ser sin (Niklas 2026-12-29). Vyerna är desamma: jessi, bujobok och bujo. */
  function egenSida() {
    var namn = !state.token ? 'Mina grejer' : localStorage.getItem('hub:agare') === '1' ? 'Niklas grejer' : localStorage.getItem('hub:jessi') === '1' ? 'Jessis grejer' : 'Mina grejer';
    $('tab-jessi').querySelector('span').textContent = namn;
    if (flikFor(state.view) === 'jessi') $('page-title').textContent = namn;
  }
  function visaAgareFlikar(agare) {
    if (window.HubAppen) window.HubAppen.agare(agare, localStorage.getItem('hub:jessi') === '1');
    egenSida();
    $('tab-launcher').hidden = !agare;
    document.body.classList.toggle('agare', agare);
    $('tab-installningar').hidden = !agare;
    // Underflikar bara för ägaren (Automation på Smarta hem)
    ritaUnderflikar();
    document.querySelectorAll('.owner-only').forEach(function (x) { x.hidden = !agare; });
  }
  if (state.token && localStorage.getItem('hub:agare') === '1') { agareNu = true; visaAgareFlikar(true); } else egenSida();
  function checkOwner() {
    api('me').then(function (me) {
      var agare = !!(me && me.owner), byte = agare !== agareNu || !!me.kameror !== kameror;
      agareNu = agare; kameror = !!me.kameror;
      try { localStorage.setItem('hub:agare', agare ? '1' : '0'); localStorage.setItem('hub:jessi', !agare && /^jess/i.test(me.user) ? '1' : '0'); } catch (e) { /* fullt */ }
      visaAgareFlikar(agare);
      if (HubLayout.person(String(me.user || '').toLowerCase())) { window.HubJessi.glom(); byte = true; }
      if (!agare && window.HubOppnaData) window.HubOppnaData.glom(true);   // avdelningen Experiment är bara ägarens
      var flik = document.querySelector('#side button[data-view="' + flikFor(state.view) + '"]');
      if (!agare && flik && flik.hidden) visaDirekt('now');
      else if (!agare && document.querySelector('main .view[data-view="' + state.view + '"][data-agare]')) visaDirekt(flikFor(state.view));
      if (byte) renderAll();
      HubTema.start(api);   // även efter en ny inloggning
      HubTema.kolla(me.tema);
      HubLayout.kolla(me.layout, me.appLayout);
      byggeHamta();
    }).catch(function () {});
  }
  function renderLauncher(b) {
    clearTimeout(launcherTimer); launcherTimer = null;
    launcherSvar = b && b.configured ? b : null;
    var btn = $('launcher-build');
    if (!b || !b.configured) {
      btn.disabled = true;
      fill('launcher-bygg', []);
      $('launcher-note').textContent = 'Inte inställt: lägg in LAUNCHER_ADMIN_URL och LAUNCHER_BUILD_KEY i hubbens Script Properties, och samma nyckel som BUILD_KEY i launcherns skript.';
      return;
    }
    var run = b.run, busy = run && run.status !== 'completed';
    byggeRader(b);
    try { if (busy || !state.token) localStorage.removeItem(BYGG_SPAR); else localStorage.setItem(BYGG_SPAR, JSON.stringify(b)); } catch (e) { /* fullt */ }
    // Nytt bygge klart: raderna för Stabil och Beta (mobil.js) läses om
    if (launcherBygger && !busy) window.HubMobil.lasOm();
    launcherBygger = !!busy;
    btn.disabled = !!busy || !b.ahead;
    $('launcher-note').textContent = busy ? 'Bygget tar några minuter. APK:n läggs i Drive-mappen när det är klart, sedan hittar telefonen den själv.'
      : !b.ahead ? 'Inget nytt att bygga.' : '';
    // Förloppet följs av byggeHamta och räknas fram här i webbläsaren. Det här är bara reserv om det svaret uteblir.
    if (busy && HubKort.syns('launcher')) launcherTimer = setTimeout(loadLauncher, 60000);
    byggeKort();
  }
  function byggeRader(b) {
    fill('launcher-bygg', [
      byggeKlart(b.run, b),
      card('Väntar på bygge', andringar(b), b.devVersion ? 'version ' + b.devVersion : null)
    ]);
    [].forEach.call($('launcher-bygg').children, byggeOppnas);
  }
  /* Det som byggs just nu räknas inte som väntande */
  function andringar(b) {
    var n = window.HubByggAndringar.dela(b).antal;
    return n == null ? '–' : n + (n === 1 ? ' ändring' : ' ändringar');
  }
  /* Raderna om bygget öppnar en popup med vilka ändringar det gäller (Niklas 2026-12-30), se byggandringar.js */
  var andringLas = { hamtar: false, fel: '' };
  function byggeOppnas(kort) {
    var l = kort.firstChild, k = el('button', 'rad-oppna', l.textContent);
    k.type = 'button'; k.setAttribute('aria-haspopup', 'dialog'); k.title = 'Visa ändringarna';
    k.addEventListener('click', function () {
      window.HubByggAndringar.oppna();
      andringLas = { hamtar: true, fel: '' }; andringRita();
      api('launcherBuildStatus').then(function (b) { andringLas.hamtar = false; renderLauncher(b); })
        .catch(function (e) { andringLas = { hamtar: false, fel: e.message }; }).then(andringRita);
    });
    l.replaceChildren(k); kort.classList.add('oppnas');
  }
  function andringRita() {
    if (!window.HubByggAndringar.oppen()) return;
    var b = launcherSvar, d = bygge.data, r = d && d.run, br = b && b.run, l = null;
    if (!r || br && (br.number > r.number || br.number === r.number && br.status === 'completed')) r = br;
    else l = byggeLage(d);
    window.HubByggAndringar.rita({ b: b, run: r, lage: l ? byggeText(l, d) : 'Bygger', hamtar: andringLas.hamtar, fel: andringLas.fel });
  }
  function byggeText(l, d) {
    return l.ko ? 'i kö, startar när datorn är ledig och på' : [Math.floor(l.pct) + ' %', minSek(l.gatt) + ' gått', l.gatt < l.est ? 'cirka ' + minSek(l.est - l.gatt) + ' kvar' : 'snart klart'].join(' · ');
  }
  /* Raderna som de såg ut sist. Knappen Bygg APK väntar på det färska svaret. Siffrorna räknas bara om när de ändras. */
  function byggeSparat() {
    if ($('launcher-bygg').firstChild) return;
    try {
      var b = JSON.parse(localStorage.getItem(BYGG_SPAR) || 'null');
      if (!b) return;
      if (window.HubDiagram) { forraTal['Väntar på bygge'] = HubDiagram.tal(andringar(b)); if (b.run) forraTal['Senaste bygget'] = HubDiagram.tal('#' + b.run.number); }
      byggeRader(b);
    } catch (e) { /* trasig */ }
  }
  /* Raden Senaste bygget när inget byggs */
  function byggeKlart(run, b) {
    var text = !run ? 'Inget bygge än' : run.status !== 'completed' ? 'Bygger… (#' + run.number + ')'
      : run.conclusion === 'success' ? 'Klart (#' + run.number + ')' : 'Misslyckades (#' + run.number + ')';
    var drive = b.syncError ? 'Drive: ' + b.syncError : b.synced ? 'finns i Drive' : '';
    return card('Senaste bygget', text, [run && run.updated ? new Date(run.updated).toLocaleString('sv-SE') : '', drive].filter(Boolean).join(' · ') || null,
      run && run.conclusion && run.conclusion !== 'success' ? 'bad' : null);
  }
  /* Stapeln går alltid från 0 till 100 %, den pendlar aldrig (Niklas 2026-12-31) */
  function nyStapel(namn) {
    var s = el('div', 'bygg-stapel');
    s.setAttribute('role', 'progressbar'); s.setAttribute('aria-label', namn); s.setAttribute('aria-valuemin', '0'); s.setAttribute('aria-valuemax', '100');
    s.appendChild(el('i'));
    return s;
  }
  function byggeStapel(s, pct) { s.firstChild.style.width = pct + '%'; s.setAttribute('aria-valuenow', String(Math.floor(pct))); }
  /* Raden Senaste bygget medan ett bygge pågår (Niklas 2026-12-27): samma uppgifter som byggnotisen i Windows. Ritas varje sekund av byggeRita. */
  function byggeKort() {
    var b = launcherSvar, d = bygge.data, r = d && d.run, kort = $('launcher-bygg').firstElementChild;
    if (!b || !kort || !r || b.run && r.number < b.run.number) return;
    if (r.status === 'completed') {
      // Svaret från Google är från före bygget blev klart: läs om det en gång
      if ((!b.run || b.run.number < r.number || b.run.status !== 'completed') && launcherLast !== r.number && HubKort.syns('launcher')) { launcherLast = r.number; loadLauncher(); }
      return;
    }
    launcherBygger = true; $('launcher-build').disabled = true;
    if (!kort.classList.contains('bygger')) {
      var ny = el('div', 'card bygger'), stapel = nyStapel('Bygget');
      ny.append(el('div', 'label', 'Senaste bygget'), el('div', 'value'), el('div', 'sub'), stapel, el('div', 'sub'));
      byggeOppnas(ny); kort.replaceWith(ny); kort = ny;
    }
    var l = byggeLage(d), dator = d.var === 'dator' ? 'på din dator' : d.var === 'moln' ? 'i GitHubs moln' : '', ko = byggeKo(d);
    kort.children[1].textContent = (l.ko ? 'I kö #' : 'Bygger #') + r.number + ' · ' + Math.floor(l.pct) + ' %';
    kort.children[2].textContent = l.ko ? 'startar när datorn är ledig och på' : [minSek(l.gatt) + ' gått, ' + (l.gatt < l.est ? 'cirka ' + minSek(l.est - l.gatt) + ' kvar' : 'snart klart'), dator].filter(Boolean).join(' · ');
    byggeStapel(kort.children[3], l.pct);
    kort.children[4].textContent = ko; kort.children[4].hidden = !ko;
  }
  /* Byggena som väntar efter det som visas (Niklas 2027-01-01). Kön följer redan med i svaret, se byggdator.js. */
  function byggeKo(d) {
    var ko = (d.dator && d.dator.ko || []).filter(function (k) { return k.sort === 'bygg' && k.status !== 'in_progress' && k.nr > d.run.number; });
    return ko.length ? 'I kö: ' + ko.map(function (k) { return '#' + k.nr; }).join(', ') : '';
  }
  /* Savidden-appen byggs för sig (Niklas 2026-12-30): egen rad bara medan något händer, se appbygge.js */
  function appKort(l) {
    var host = $('app-bygg'), kort = host.firstElementChild;
    if (!l) { if (kort) host.replaceChildren(); return; }
    if (!kort) {
      kort = el('div', 'card bygger');
      kort.append(el('div', 'label', 'Savidden-appen'), el('div', 'value'), el('div', 'sub'), nyStapel('Savidden-appen'));
      host.appendChild(kort);
    }
    var gar = /^(bygger|ut)$/.test(l.steg);
    kort.children[1].textContent = l.varde + (gar ? ' · ' + Math.floor(l.pct) + ' %' : ''); kort.children[1].className = 'value' + (l.steg === 'fel' ? ' bad' : l.steg === 'klar' ? ' mk-klar' : '');
    kort.children[2].textContent = l.text;
    kort.lastChild.hidden = !gar;
    if (gar) byggeStapel(kort.lastChild, l.pct);
  }
  function minSek(s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
  function loadLauncher() {
    byggeSparat();
    $('launcher-note').textContent = 'Hämtar status…';
    api('launcherBuildStatus').then(renderLauncher).catch(function (e) { $('launcher-note').textContent = e.message; });
  }
  /* Uppdateringsknappen i kortets rubrik (Niklas 2026-12-27): bygget, versionerna och launcherns backend kontrolleras på en gång. */
  HubKort.uppdatera($('launcher-cards').closest('.kort'), function () {
    byggeHamta();
    return Promise.all([
      window.HubAppBygge.hamta(true),
      api('launcherBuildStatus').then(function (b) { renderLauncher(b); return true; }).catch(function () { return false; }),
      window.HubMobil.kolla()
    ]).then(function (svar) { return svar.every(Boolean); });
  });
  HubKort.uppdatera($('mk-enheter').closest('.kort'), function () { byggeHamta(); return window.HubMobil.stamAv(); });
  $('launcher-pair').addEventListener('click', function () {
    var btn = $('launcher-pair');
    btn.disabled = true;
    $('launcher-note').textContent = 'Skickar…';
    api('launcherPair', { url: CFG.apiUrl }).then(function () {
      $('launcher-note').textContent = 'Skickat. Telefonerna hämtar adressen och nyckeln vid nästa synk med admin-sidan (eller tryck Synka nu i launcherns inställningar).';
      btn.disabled = false;
    }).catch(function (e) { $('launcher-note').textContent = e.message; btn.disabled = false; });
  });
  $('launcher-build').addEventListener('click', function () {
    var btn = $('launcher-build');
    btn.disabled = true;
    $('launcher-note').textContent = 'Startar bygget…';
    api('launcherBuild').then(function (b) { renderLauncher(b); setTimeout(byggeHamta, 3000); }).catch(function (e) { $('launcher-note').textContent = e.message; btn.disabled = false; });
  });

  /* ---------- Pågående APK-bygge, visas i kortet Bygge och backend ----------
   * Bara ägaren. Frågar hubben (som frågar launcherns backend) var 60:e sekund när sidan syns, var 15:e under bygget.
   * Förloppet uppskattas från hur lång tid de senaste lyckade byggena tog (est, sekunder) och rör sig varje sekund.
   * Stapeln vid menyn och linjen överst i appen är borttagna (Niklas 2026-12-31), kortet räcker.
   */
  var bygge = { data: null, hamtad: 0, timer: null, tick: null };
  /* Hur långt bygget har kommit, uppskattat från de senaste byggena. Som i byggnotisen stannar det på 97 % tills det är klart. */
  function byggeLage(d) {
    var r = d.run, start = Date.parse(r.started || '') || 0, est = d.est || 360, gatt = Math.max(0, (Date.now() - start) / 1000);
    if (/^(queued|waiting|pending)$/.test(r.status) || !start) return { ko: true, pct: 0, gatt: 0, est: est };
    return { ko: false, pct: Math.min(97, gatt / est * 100), gatt: gatt, est: est };
  }
  function byggeRita() { byggeKort(); andringRita(); appKort(window.HubAppBygge.lage()); }
  /* Räknar upp tiden varje sekund så länge något byggs */
  function byggeTakt() {
    var r = bygge.data && bygge.data.run;
    byggeRita();
    clearInterval(bygge.tick); bygge.tick = r && r.status !== 'completed' || $('app-bygg').firstChild ? setInterval(byggeRita, 1000) : null;
  }
  function byggeHamta() {
    clearTimeout(bygge.timer); bygge.timer = null;
    window.HubAppBygge.satt(agareNu && !!state.token, function () {
      byggeTakt();
      // Den nya versionen ligger ute: raden Senaste Savidden (mobil.js) läses om
      var l = window.HubAppBygge.lage();
      if (l && l.steg === 'klar' && bygge.appKlar !== l.kod) { bygge.appKlar = l.kod; if (HubKort.syns('launcher')) window.HubMobil.kolla(); }
    });
    if (!agareNu || !state.token) { bygge.data = null; byggeRita(); return; }
    if (document.hidden) return;
    bygge.hamtad = Date.now();
    api('launcherBygge').then(function (d) { bygge.data = d && d.configured ? d : null; window.HubByggdator.rita(bygge.data); })
      .catch(function () { window.HubByggdator.rita(null); /* nästa försök sköter sig */ })
      .then(function () {
        byggeTakt();
        var r = bygge.data && bygge.data.run, igang = r && r.status !== 'completed';
        bygge.timer = setTimeout(byggeHamta, igang ? 15000 : 60000);
      });
  }
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && Date.now() - bygge.hamtad > 15000) byggeHamta();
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
  if ('serviceWorker' in navigator && !window.HubAppen) {   // Androidappen har filerna själv (Skal.java)
    // När en ny version tar över laddas sidan om en gång, så att gammal och ny kod aldrig blandas
    var hadeKontroll = !!navigator.serviceWorker.controller, omladdad = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadeKontroll || omladdad) return;
      omladdad = true; location.reload();
    });
    // Samma sak när sw.js har hämtat en nyare version ur repot, medan GitHub Pages står still
    navigator.serviceWorker.addEventListener('message', function (e) {
      if (!e.data || !e.data.reserv || omladdad) return;
      omladdad = true; location.reload();
    });
    navigator.serviceWorker.register('sw.js').then(function (r) { r.update(); }).catch(function () {});
  }
  if (!CFG.apiUrl || CFG.apiUrl.indexOf('SÄTT') === 0) {
    showLogin(true, 'Hubben är inte konfigurerad ännu (config.js).');
  } else if (state.token) {
    start();
  } else {
    showLogin(true);
  }
})();
