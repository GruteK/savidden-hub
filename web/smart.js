/* Smarta hem (Niklas 2026-12-18): kort på översikten och fliken Smarta hem, byggt på Nedis/Smart Life (backend Nedis.js).
 * Fliken: "Dagens förbrukning", "Månadens förbrukning" och ett nyckeltalskort per enhet (på/av, watt nu, kWh idag
 * och månad). Ett klick på enhetskortet slår på/av, och kortet animeras när läget byts.
 * Styrning: BARA enheter som ägaren kryssat i under "Styrning" (backend NEDIS_TILLATNA -> controllable).
 * Stickproppar och brytare får bara slås av/på, och AV kräver ett andra klick (backend kräver confirm), eftersom
 * de kan sitta på frysarna eller djurvärmen. Backend kontrollerar allt igen; knapparna här är bara bekvämlighet.
 * Svaret sparas lokalt (hub:smart). Backend cachar 60 s, så vi hämtar högst varje minut. */
(function () {
  'use strict';
  var NYCKEL = 'hub:smart';
  var LAMPOR = ['dj', 'dd', 'xdd', 'fwd', 'dc', 'tyndj', 'tgq', 'tgkg', 'gyd', 'sxd'];
  var UTTAG = ['cz', 'pc', 'kg', 'tdq', 'dlq', 'zndb'];
  var C, data = null, hamtar = false, senast = 0, tvinga = false, fel = null, vantar = {}, bekrafta = {}, forra = {};
  try { data = JSON.parse(localStorage.getItem(NYCKEL) || 'null'); } catch (e) { data = null; }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kort(vy, id) { return document.querySelector('[data-view="' + vy + '"] > .kort[data-id="' + id + '"] .smh'); }
  function storlek(h) { var k = h && h.closest('.kort'); return k ? k.dataset.storlek : ''; }
  function tal(v, dec) { return v.toLocaleString('sv-SE', { maximumFractionDigits: dec }); }
  function klock(ms) { return new Date(ms).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }
  function ikon(n) { var s = el('span', 'smh-ik'); s.innerHTML = window.HubKort ? HubKort.ikon(n) : ''; return s; }

  /* ---------- Tolka Tuya-status ---------- */
  function typ(d) {
    if (LAMPOR.indexOf(d.category) !== -1) return 'lampa';
    if (UTTAG.indexOf(d.category) !== -1) return 'uttag';
    var s = d.status || {};
    if ('va_temperature' in s || 'temp_current' in s || 'va_humidity' in s || 'humidity_value' in s ||
        'doorcontact_state' in s || 'pir' in s || 'smoke_sensor_status' in s || 'watersensor_state' in s) return 'sensor';
    if (paKod(d)) return 'uttag';
    return 'ovrigt';
  }
  var IKON = { lampa: 'lampa', uttag: 'uttag', sensor: 'sensor', ovrigt: 'blixt' };
  var ORDNING = { lampa: 0, uttag: 1, sensor: 2, ovrigt: 3 };
  function paKod(d) {
    var s = d.status || {}, k = ['switch_led', 'switch', 'switch_1'];
    for (var i = 0; i < k.length; i++) if (typeof s[k[i]] === 'boolean') return k[i];
    return null;
  }
  function pa(d) { var k = paKod(d); return k ? !!d.status[k] : null; }
  function ljus(d) {
    var s = d.status || {};
    if (typeof s.bright_value_v2 === 'number') return { kod: 'bright_value_v2', min: 10, max: 1000, v: s.bright_value_v2 };
    if (typeof s.bright_value === 'number') return { kod: 'bright_value', min: 25, max: 255, v: s.bright_value };
    return null;
  }
  function procent(l) { return Math.max(1, Math.round((l.v - l.min) / (l.max - l.min) * 100)); }
  function effekt(d) { if (typeof d.powerW === 'number') return d.powerW; var s = d.status || {}; return typeof s.cur_power === 'number' ? s.cur_power / 10 : null; }
  function wNu(d) { var e = effekt(d); return e == null ? null : d.online && pa(d) !== false ? e : 0; }
  function kwh(v) { return tal(v, v < 10 ? 2 : 1) + ' kWh'; }
  function sensorDelar(d) {
    var s = d.status || {}, ut = [];
    // Tuyas temperatursensorer (wsdcg) skickar tiondels grader i va_temperature
    var t = typeof s.va_temperature === 'number' ? s.va_temperature / 10 : s.temp_current;
    if (typeof t === 'number') ut.push(tal(t, 1) + ' °C');
    var h = s.va_humidity != null ? s.va_humidity : s.humidity_value;
    if (typeof h === 'number') ut.push(tal(h > 100 ? h / 10 : h, 0) + ' %');
    if (typeof s.doorcontact_state === 'boolean') ut.push(s.doorcontact_state ? 'Öppen' : 'Stängd');
    if (s.pir != null) ut.push(s.pir === 'pir' ? 'Rörelse' : 'Ingen rörelse');
    if (s.smoke_sensor_status != null) ut.push(s.smoke_sensor_status === 'alarm' ? 'RÖKLARM' : 'Ingen rök');
    if (s.watersensor_state != null) ut.push(s.watersensor_state === 'alarm' ? 'VATTEN' : 'Torrt');
    if (typeof s.battery_percentage === 'number') ut.push('batteri ' + s.battery_percentage + ' %');
    return ut;
  }
  function enheter() {
    return (data && data.enheter || []).slice().sort(function (a, b) {
      return (ORDNING[typ(a)] - ORDNING[typ(b)]) || a.name.localeCompare(b.name, 'sv');
    });
  }

  /* ---------- Hämta ---------- */
  function hamta(maxAlder) {
    if (hamtar || !C) return;
    var alder = data ? Date.now() - data.t : Infinity;
    if (!tvinga && (alder < maxAlder || Date.now() - senast < 30000)) return;
    hamtar = true; senast = Date.now(); tvinga = false;
    C.api('nedisDevices').then(function (lista) {
      data = { t: Date.now(), enheter: Array.isArray(lista) ? lista : [] }; fel = null;
      try { localStorage.setItem(NYCKEL, JSON.stringify(data)); } catch (e) { /* fullt */ }
    }, function (e) { fel = e && e.message || 'Smarta hem svarar inte'; })
      .then(function () { hamtar = false; rita(); });
  }
  function hamtaSnart() { setTimeout(function () { tvinga = true; hamta(0); }, 1500); }

  /* ---------- Styra ---------- */
  function styr(d, cmds, undo, extra) {
    vantar[d.id] = true; rita();
    var p = { id: d.id, commands: cmds };
    if (extra) Object.keys(extra).forEach(function (k) { p[k] = extra[k]; });
    return C.api('nedisSet', p).then(function () {
      delete vantar[d.id]; hamtaSnart(); rita();
    }, function (e) {
      delete vantar[d.id]; undo(); fel = 'Kunde inte styra ' + d.name + ': ' + (e && e.message || 'okänt fel');
      rita();
    });
  }
  /* Ett klick slår på/av. Stickproppar och brytare: AV kräver ett andra klick inom 5 s. */
  function klick(d) {
    var k = paKod(d);
    if (!k || !d.controllable || !d.online || vantar[d.id]) return;
    var fore = d.status[k], uttag = typ(d) !== 'lampa';
    if (uttag && fore && !bekrafta[d.id]) {
      bekrafta[d.id] = setTimeout(function () { delete bekrafta[d.id]; rita(); }, 5000);
      rita(); return;
    }
    if (bekrafta[d.id]) { clearTimeout(bekrafta[d.id]); delete bekrafta[d.id]; }
    fel = null;
    d.status[k] = !fore;
    styr(d, [{ code: k, value: !fore }], function () { d.status[k] = fore; }, uttag && fore ? { confirm: true } : null);
  }
  function dimma(d, pct) {
    var l = ljus(d); if (!l || !d.controllable) return;
    var fore = d.status[l.kod], v = Math.round(l.min + (l.max - l.min) * pct / 100), k = paKod(d);
    d.status[l.kod] = v;
    var cmds = [{ code: l.kod, value: v }];
    if (k && !d.status[k]) { d.status[k] = true; cmds.unshift({ code: k, value: true }); }
    styr(d, cmds, function () { d.status[l.kod] = fore; });
  }
  function klickbar(node, d) {
    if (!(d.controllable && d.online && paKod(d))) return;
    node.classList.add('styrbar');
    node.tabIndex = 0; node.setAttribute('role', 'button'); node.setAttribute('aria-pressed', String(!!pa(d)));
    node.title = (pa(d) ? 'Stäng av ' : 'Slå på ') + d.name;
    node.addEventListener('click', function (e) { if (e.target.closest('input')) return; klick(d); });
    node.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); klick(d); } });
  }

  /* ---------- Ett nyckeltalskort per enhet ---------- */
  function enhetsKort(d) {
    var id = 'e-' + d.id, k = document.querySelector('[data-view="smart"] > .kort[data-id="' + id + '"]');
    if (!k && window.HubKort) {
      k = el('article', 'kort');
      k.dataset.id = id; k.dataset.w = '1'; k.dataset.w6 = '2'; k.dataset.h = '1.5'; k.dataset.halv = '1'; /* halv bredd även på mobilen */ k.dataset.ikon = IKON[typ(d)];
      k.appendChild(el('h2', null, d.name));
      k.appendChild(el('div', 'smh'));
      k = HubKort.lagg('smart', k);
    }
    return k && k.querySelector('.smh');
  }
  function ritaEnhet(h, d) {
    var t = typ(d), p = pa(d), e = wNu(d), l = ljus(d), ber = !!bekrafta[d.id], st = storlek(h);
    var nu = !!(p && d.online), byte = d.id in forra && forra[d.id] !== nu;
    forra[d.id] = nu;
    var box = el('div', 'smh-enhet typ-' + t + (nu ? ' pa' : '') + (d.online ? '' : ' offline') + (vantar[d.id] ? ' vantar' : '') +
      (ber ? ' bekrafta' : '') + (byte ? (nu ? ' tands' : ' slacks') : ''));
    // Överst: läge och vad ett klick gör
    var topp = el('div', 'smh-topp');
    var lage = el('span', 'smh-status');
    lage.appendChild(el('span', 'smh-prick'));
    lage.appendChild(document.createTextNode(!d.online ? 'Offline' : p == null ? (t === 'sensor' ? 'Online' : '–') : p ? 'På' : 'Av'));
    topp.appendChild(lage);
    if (d.online && paKod(d)) {
      topp.appendChild(el('span', 'smh-hint' + (ber ? ' varning' : ''),
        !d.controllable ? 'Låst' : ber ? 'Klicka igen för att stänga av' : vantar[d.id] ? 'Skickar…' : 'Klicka för ' + (p ? 'av' : 'på')));
    }
    box.appendChild(topp);
    // Mitten: stor ikon och stort tal
    var mitt = el('div', 'smh-mitt');
    var stor = ikon(IKON[t]); stor.className = 'smh-storik';
    mitt.appendChild(stor);
    var v = el('div', 'smh-varden');
    var stortText, enhet = '', under = [];
    if (e != null) { stortText = tal(e, e < 10 ? 1 : 0); enhet = 'W nu'; }
    else if (t === 'lampa') { if (!d.online) stortText = '–'; else if (p && l) { stortText = String(procent(l)); enhet = '% ljus'; } else stortText = p ? 'Tänd' : 'Släckt'; }
    else if (t === 'sensor') { var s = sensorDelar(d); stortText = s.shift() || '–'; under = s; }
    else stortText = !d.online ? '–' : p ? 'På' : 'Av';
    var tv = el('div', 'smh-stort', stortText);
    if (enhet) tv.appendChild(el('small', null, ' ' + enhet));
    v.appendChild(tv);
    if (under.length) v.appendChild(el('div', 'smh-under', under.join(' · ')));
    mitt.appendChild(v);
    box.appendChild(mitt);
    var forraTal = h.dataset.tal ? Number(h.dataset.tal) : null, nyttTal = window.HubDiagram ? HubDiagram.tal(stortText) : null;
    // Nederst: förbrukning idag och i månaden
    if (typeof d.todayKwh === 'number' || typeof d.monthKwh === 'number') {
      var en = el('div', 'smh-kwh');
      [['Idag', d.todayKwh], ['Månad', d.monthKwh]].forEach(function (x) {
        if (typeof x[1] !== 'number') return;
        var c = el('div'); c.appendChild(el('span', 'smh-kwh-rub', x[0])); c.appendChild(el('b', null, kwh(x[1]))); en.appendChild(c);
      });
      box.appendChild(en);
    } else if (t === 'lampa' && d.controllable && d.online && l && st !== 'liten') {
      var sl = el('input', 'smh-slider'); sl.type = 'range'; sl.min = 1; sl.max = 100; sl.value = procent(l);
      sl.setAttribute('aria-label', 'Ljusstyrka ' + d.name);
      sl.addEventListener('change', function () { dimma(d, Number(sl.value)); });
      box.appendChild(sl);
    }
    klickbar(box, d);
    var kortEl = h.closest('.kort');
    if (kortEl) kortEl.classList.toggle('smh-pa', nu);
    h.replaceChildren(box);
    if (window.HubDiagram && nyttTal != null && nyttTal !== forraTal) { HubDiagram.rakna(tv, forraTal); h.dataset.tal = nyttTal; }
  }

  /* ---------- Dagens och månadens förbrukning ---------- */
  function ritaForbrukning(h, falt, rub) {
    if (!h) return;
    h.replaceChildren();
    var matta = enheter().filter(function (d) { return typeof d[falt] === 'number'; });
    if (!data) { h.appendChild(el('p', 'muted', fel || 'Hämtar…')); return; }
    if (!matta.length) { h.appendChild(el('p', 'muted', 'Ingen enhet mäter sin förbrukning ännu.')); return; }
    var summa = matta.reduce(function (s, d) { return s + d[falt]; }, 0);
    var k = el('div', 'kpi ovs-kpi');
    var kv = el('div', 'kpi-v', kwh(summa));
    k.appendChild(kv);
    var under = matta.length + (matta.length === 1 ? ' enhet med mätning' : ' enheter med mätning');
    if (falt === 'monthKwh') {
      var nu = new Date(), dagar = new Date(nu.getFullYear(), nu.getMonth() + 1, 0).getDate();
      var gatt = Math.max(1, nu.getDate() - 1 + (nu.getHours() * 60 + nu.getMinutes()) / 1440);
      under = 'snitt ' + kwh(summa / gatt) + ' per dag · takt ' + kwh(summa / gatt * dagar) + ' för månaden';
    } else {
      var w = matta.reduce(function (s, d) { return s + (wNu(d) || 0); }, 0);
      under = 'drar ' + tal(w, 0) + ' W just nu · ' + under;
    }
    k.appendChild(el('div', 'kpi-s', under));
    h.appendChild(k);
    var forraTal = h.dataset.tal ? Number(h.dataset.tal) : null;
    if (window.HubDiagram && Math.round(summa * 100) !== forraTal) { HubDiagram.rakna(kv, forraTal == null ? null : forraTal / 100); h.dataset.tal = Math.round(summa * 100); }
    if (storlek(h) === 'liten') return;
    // Staplar per enhet, största först; ritas in från vänster
    var max = Math.max.apply(null, matta.map(function (d) { return d[falt]; })) || 1;
    var l = el('ul', 'smh-staplar' + (h.dataset.ritad ? '' : ' rita-in'));
    h.dataset.ritad = '1';
    matta.sort(function (a, b) { return b[falt] - a[falt]; }).forEach(function (d, i) {
      var li = el('li');
      var topp = el('div', 'smh-stapel-topp');
      topp.appendChild(el('span', 'smh-namn', d.name));
      topp.appendChild(el('span', 'smh-varde', kwh(d[falt]) + (summa ? ' · ' + Math.round(d[falt] / summa * 100) + ' %' : '')));
      li.appendChild(topp);
      var bar = el('div', 'smh-stapel'), fyll = el('div', 'smh-stapel-fyll' + (wNu(d) ? ' aktiv' : ''));
      fyll.style.width = Math.max(1.5, d[falt] / max * 100) + '%';
      fyll.style.animationDelay = (i * 60) + 'ms';
      bar.appendChild(fyll); li.appendChild(bar); l.appendChild(li);
    });
    h.appendChild(l);
    h.appendChild(el('p', 'muted small', rub));
  }

  function ritaFlik() {
    var lista = enheter();
    var info = kort('smart', 'info');
    if (info) {
      info.replaceChildren();
      if (!data) info.appendChild(el('p', 'muted', fel || 'Hämtar enheterna…'));
      else {
        var styrs = lista.filter(function (d) { return d.controllable; }).length;
        var off = lista.filter(function (d) { return !d.online; }).length;
        var pa_ = lista.filter(function (d) { return d.online && pa(d); }).length;
        var rad = el('div', 'smh-info');
        [[String(lista.length), 'enheter'], [String(pa_), 'är på'], [String(off), 'offline'], [String(styrs), 'kan styras']].forEach(function (x) {
          var c = el('div', 'smh-info-del'); c.appendChild(el('b', null, x[0])); c.appendChild(el('span', null, x[1])); rad.appendChild(c);
        });
        info.appendChild(rad);
        info.appendChild(el('p', 'muted small', (styrs ? 'Klicka på ett enhetskort för att slå på eller av. ' : 'Välj under Styrning vilka enheter som får slås på och av härifrån. ') + 'Uppdaterat ' + klock(data.t) + '.'));
      }
      feltext(info);
    }
    ritaForbrukning(kort('smart', 'dag'), 'todayKwh', 'Räknas från effekten var femte minut sedan midnatt.');
    ritaForbrukning(kort('smart', 'manad'), 'monthKwh', 'Avslutade dagar ur arket nedis_dag plus idag.');
    lista.forEach(function (d) { var h = enhetsKort(d); if (h) ritaEnhet(h, d); });
  }
  function feltext(h) {
    if (!fel) return;
    var t = /inte inloggad|NEDIS_AUTH|logga in/i.test(fel) ? 'Smart Life är inte inloggat. Kör nedisLoggaIn() i skripteditorn.' : fel;
    h.appendChild(el('p', 'smh-fel', t));
  }

  /* ---------- Inställningar: vilka enheter som får styras ---------- */
  function installningar() {
    if (!data) return;
    var valda = {};
    data.enheter.forEach(function (d) { if (d.controllable) valda[d.id] = true; });
    var bg = el('div', 'kp-bg'), ruta = el('div', 'kp smh-kp');
    ruta.setAttribute('role', 'dialog'); ruta.setAttribute('aria-label', 'Styrning av smarta hem');
    var huv = el('div', 'kp-huv'); huv.appendChild(el('b', null, 'Vilka enheter får styras härifrån?'));
    var x = el('button', 'kp-stang', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Stäng'); huv.appendChild(x);
    ruta.appendChild(huv);
    ruta.appendChild(el('p', 'muted small', 'Kryssa i det du vill kunna slå på och av med ett klick, både på den här fliken och på översikten. Stickproppar och brytare kan sitta på frysarna eller djurvärmen: de kan bara slås av och på, och att stänga av kräver alltid två klick.'));
    var namn = { lampa: 'Lampor', uttag: 'Stickproppar & brytare' };
    ['lampa', 'uttag'].forEach(function (t) {
      var grupp = enheter().filter(function (d) { return typ(d) === t && d.canAllow !== false; });
      if (!grupp.length) return;
      ruta.appendChild(el('div', 'smh-kp-rub', namn[t]));
      var l = el('div', 'smh-kp-lista');
      grupp.forEach(function (d) {
        var lab = el('label', 'smh-kp-rad');
        var cb = el('input'); cb.type = 'checkbox'; cb.checked = !!valda[d.id];
        cb.addEventListener('change', function () { if (cb.checked) valda[d.id] = true; else delete valda[d.id]; });
        lab.appendChild(cb);
        lab.appendChild(el('span', 'smh-kp-namn', d.name));
        var info = [];
        if (!d.online) info.push('offline');
        if (typeof d.powerW === 'number') info.push(tal(d.powerW, 0) + ' W nu');
        lab.appendChild(el('span', 'muted small', info.join(' · ')));
        l.appendChild(lab);
      });
      ruta.appendChild(l);
    });
    var status = el('p', 'smh-fel');
    var fot = el('div', 'kp-fot');
    var spara = el('button', 'knapp prim', 'Spara'); spara.type = 'button';
    var avbryt = el('button', 'knapp', 'Avbryt'); avbryt.type = 'button';
    fot.append(spara, avbryt);
    ruta.append(status, fot);
    function stang() { bg.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') stang(); }
    x.addEventListener('click', stang); avbryt.addEventListener('click', stang);
    bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.addEventListener('keydown', esc);
    spara.addEventListener('click', function () {
      spara.disabled = true; status.textContent = '';
      C.api('nedisSattTillatna', { ids: Object.keys(valda) }).then(function (r) {
        var ok = (r && r.ids) || Object.keys(valda);
        data.enheter.forEach(function (d) { d.controllable = ok.indexOf(d.id) !== -1; });
        stang(); hamtaSnart(); rita();
      }, function (e) { spara.disabled = false; status.textContent = 'Kunde inte spara: ' + (e && e.message || 'okänt fel'); });
    });
    bg.appendChild(ruta);
    document.body.appendChild(bg);
    x.focus();
  }

  /* ---------- Översiktens kort (följer samma styrval) ---------- */
  function ritaOversikt() {
    var h = kort('now', 'smart'); if (!h) return;
    h.replaceChildren();
    if (!data) { h.appendChild(el('p', 'muted', fel || 'Hämtar enheterna…')); return; }
    var lista = enheter();
    var lampor = lista.filter(function (d) { return typ(d) === 'lampa'; });
    var tanda = lampor.filter(function (d) { return d.online && pa(d); });
    var off = lista.filter(function (d) { return !d.online; });
    var k = el('div', 'kpi ovs-kpi');
    k.appendChild(el('div', 'kpi-v', tanda.length + ' av ' + lampor.length));
    k.appendChild(el('div', 'kpi-s', 'lampor tända' + (off.length ? ' · ' + off.length + ' enheter offline' : ' · alla enheter online')));
    h.appendChild(k);
    if (storlek(h) === 'liten') return;
    var styrbara = lista.filter(function (d) { return d.controllable; });
    if (styrbara.length) {
      var rut = el('div', 'smh-lampor kompakt');
      styrbara.slice(0, 8).forEach(function (d) {
        var p = pa(d), e = wNu(d), ber = !!bekrafta[d.id];
        var r = el('div', 'smh-lampa' + (p ? ' pa' : '') + (d.online ? '' : ' offline') + (vantar[d.id] ? ' vantar' : '') + (ber ? ' bekrafta' : ''));
        r.appendChild(ikon(IKON[typ(d)]));
        var t = el('span', 'smh-text');
        t.appendChild(el('span', 'smh-namn', d.name));
        t.appendChild(el('span', 'smh-under', !d.online ? 'Offline' : ber ? 'Klicka igen för att stänga av' : (p ? 'På' : 'Av') + (e ? ' · ' + tal(e, 0) + ' W' : '')));
        r.appendChild(t);
        klickbar(r, d);
        rut.appendChild(r);
      });
      h.appendChild(rut);
    }
    var lst = el('ul', 'smh-lista');
    var matta = lista.filter(function (d) { return effekt(d) != null; });
    if (matta.length) {
      var w = matta.reduce(function (s, d) { return s + (wNu(d) || 0); }, 0);
      var idag = matta.reduce(function (s, d) { return s + (d.todayKwh || 0); }, 0);
      var li = el('li', 'smh-rad'); li.appendChild(el('div', 'smh-namn', 'Mätta enheter drar nu'));
      li.appendChild(el('span', 'smh-varde', tal(w, 0) + ' W' + (idag ? ' · ' + kwh(idag) + ' idag' : ''))); lst.appendChild(li);
    }
    lista.filter(function (d) { return typ(d) === 'sensor' && d.online; }).slice(0, 3).forEach(function (d) {
      var r = el('li', 'smh-rad'); r.appendChild(el('div', 'smh-namn', d.name)); r.appendChild(el('span', 'smh-varde', sensorDelar(d).join(' · '))); lst.appendChild(r);
    });
    off.slice(0, 3).forEach(function (d) {
      var r = el('li', 'smh-rad offline'); r.appendChild(el('div', 'smh-namn', d.name)); r.appendChild(el('span', 'smh-varde', 'Offline')); lst.appendChild(r);
    });
    if (lst.children.length) h.appendChild(lst);
    feltext(h);
  }

  var vy = null;
  function rita() {
    try { if (vy === 'now') ritaOversikt(); else if (vy === 'smart') ritaFlik(); } catch (e) { console.warn('Smarta hem:', e); }
    if (window.HubKort && vy) HubKort.layout(vy);
  }

  var timer = null, knapp = null;
  function styrKnapp(syns) {
    if (!knapp) {
      var lay = document.getElementById('layout-knapp');
      if (!lay) return;
      knapp = el('button', 'knapp', 'Styrning'); knapp.type = 'button'; knapp.id = 'smart-styrning';
      knapp.title = 'Välj vilka enheter som får slås på och av härifrån';
      knapp.addEventListener('click', installningar);
      lay.before(knapp);
    }
    knapp.hidden = !syns;
  }
  window.HubSmart = {
    render: function (core, v, agare) {
      C = core; vy = v;
      styrKnapp(v === 'smart' && agare);
      if (v !== 'now' && v !== 'smart') return;
      if (!agare) {
        var h = kort('now', 'smart');
        if (h) h.replaceChildren(el('p', 'muted', 'Smarta hem visas bara för ägaren.'));
        return;
      }
      rita();
      hamta(v === 'smart' ? 60000 : 5 * 60000);
      clearInterval(timer);
      if (v === 'smart') timer = setInterval(function () { if (!document.hidden && vy === 'smart') hamta(60000); }, 60000);
    }
  };
})();
