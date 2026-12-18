/* Smarta hem (Niklas 2026-12-18): kort på översikten och fliken Smarta hem, byggt på Nedis/Smart Life (backend Nedis.js).
 * Fliken: kortet "Enheter" med en liten ruta per enhet (på/av-reglage, dimmer, watt nu med mätare, kWh idag och
 * månad, filter per typ), plus "Dagens förbrukning" och "Månadens förbrukning". Rutan animeras när läget byts.
 * Styrning: BARA enheter som ägaren kryssat i under "Inställningar" (backend NEDIS_TILLATNA -> controllable).
 * Inställningar har också Visa: dolda enheter (backend NEDIS_DOLDA -> hidden) syns inte någonstans på sidan.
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
    if (brand(d)) return 'brand';
    if (LAMPOR.indexOf(d.category) !== -1) return 'lampa';
    if (UTTAG.indexOf(d.category) !== -1) return 'uttag';
    var s = d.status || {};
    if ('va_temperature' in s || 'temp_current' in s || 'va_humidity' in s || 'humidity_value' in s ||
        'doorcontact_state' in s || 'pir' in s || 'smoke_sensor_status' in s || 'watersensor_state' in s) return 'sensor';
    if (paKod(d)) return 'uttag';
    return 'ovrigt';
  }
  var IKON = { lampa: 'lampa', uttag: 'uttag', sensor: 'sensor', ovrigt: 'blixt', brand: 'brand' };
  var ORDNING = { lampa: 0, uttag: 1, sensor: 2, ovrigt: 3, brand: 4 };
  /* Brandvarnare (Tuya ywbj) samlas i ett eget kort och visas inte som rutor (Niklas 2026-12-18) */
  function brand(d) { var s = d.status || {}; return d.category === 'ywbj' || 'smoke_sensor_status' in s || 'smoke_sensor_state' in s; }
  function brandLarm(d) { var s = d.status || {}; return s.smoke_sensor_status === 'alarm' || s.smoke_sensor_state === '1' || s.smoke_sensor_state === 'alarm'; }
  function brandBatteri(d) {
    var s = d.status || {};
    if (typeof s.battery_percentage === 'number') return { pct: s.battery_percentage, lag: s.battery_percentage <= 20, text: s.battery_percentage + ' %' };
    if (typeof s.battery_state === 'string') {
      var m = { low: [15, 'Lågt'], middle: [55, 'Halvt'], high: [95, 'Fullt'] }[s.battery_state];
      if (m) return { pct: m[0], lag: s.battery_state === 'low', text: m[1] };
    }
    return null;
  }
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
    return (data && data.enheter || []).filter(function (d) { return !d.hidden; }).sort(function (a, b) {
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

  /* ---------- Kortet "Enheter": alla enheter som små rutor (Niklas 2026-12-18: kompakt, reglage) ---------- */
  var filter = 'alla', forraW = {};
  var FILTER = [['alla', 'Alla'], ['lampa', 'Lampor'], ['uttag', 'Stickproppar'], ['sensor', 'Sensorer']];
  function vaxel(d) {
    var p = !!pa(d), ber = !!bekrafta[d.id];
    var b = el('button', 'smh-vaxel' + (p ? ' pa' : '') + (ber ? ' bekrafta' : ''));
    b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(p));
    b.setAttribute('aria-label', (p ? 'Stäng av ' : 'Slå på ') + d.name);
    b.title = ber ? 'Klicka igen för att stänga av' : (p ? 'Stäng av' : 'Slå på');
    b.disabled = !!vantar[d.id];
    b.appendChild(el('span', 'smh-vaxel-knopp'));
    b.addEventListener('click', function (e) { e.stopPropagation(); klick(d); });
    return b;
  }
  function slider(d, l) {
    var sl = el('input', 'smh-reglage'); sl.type = 'range'; sl.min = 1; sl.max = 100; sl.value = procent(l);
    sl.setAttribute('aria-label', 'Ljusstyrka ' + d.name);
    function fyll() { sl.style.setProperty('--p', sl.value + '%'); }
    fyll();
    sl.addEventListener('input', function () { fyll(); var v = sl.closest('.smh-ruta').querySelector('.smh-ruta-tal'); if (v) v.firstChild.textContent = sl.value; });
    sl.addEventListener('change', function () { dimma(d, Number(sl.value)); });
    return sl;
  }
  function ruta(d, maxW) {
    var t = typ(d), p = pa(d), e = wNu(d), l = ljus(d), ber = !!bekrafta[d.id];
    var nu = !!(p && d.online), byte = d.id in forra && forra[d.id] !== nu;
    forra[d.id] = nu;
    var r = el('div', 'smh-ruta typ-' + t + (nu ? ' pa' : '') + (d.online ? '' : ' offline') + (vantar[d.id] ? ' vantar' : '') +
      (ber ? ' bekrafta' : '') + (byte ? (nu ? ' tands' : ' slacks') : ''));
    // Rad 1: ikon, namn och läge, reglage
    var topp = el('div', 'smh-ruta-topp');
    topp.appendChild(ikon(IKON[t]));
    var n = el('div', 'smh-ruta-namn');
    n.appendChild(el('span', 'smh-namn', d.name));
    var lage = !d.online ? 'Offline' : ber ? 'Klicka igen för att stänga av' : p == null ? (t === 'sensor' ? 'Online' : '') : p ? 'På' : 'Av';
    n.appendChild(el('span', 'smh-under' + (ber ? ' varning' : ''), lage + (d.online && paKod(d) && !d.controllable ? ' · låst' : '')));
    topp.appendChild(n);
    if (d.controllable && d.online && paKod(d)) topp.appendChild(vaxel(d));
    r.appendChild(topp);
    // Rad 2: stort tal
    var stortText, enhet = '', extra = [];
    if (e != null) { stortText = tal(e, e < 10 ? 1 : 0); enhet = 'W'; }
    else if (t === 'lampa') { if (!d.online) stortText = '–'; else if (p && l) { stortText = String(procent(l)); enhet = '%'; } else stortText = p ? 'Tänd' : 'Släckt'; }
    else if (t === 'sensor') { var s = sensorDelar(d); stortText = s.shift() || '–'; extra = s; }
    else stortText = !d.online ? '–' : p ? 'På' : 'Av';
    var tv = el('div', 'smh-ruta-tal', stortText);
    if (enhet) tv.appendChild(el('small', null, ' ' + enhet));
    r.appendChild(tv);
    if (window.HubDiagram && e != null && forraW[d.id] != null && forraW[d.id] !== e) HubDiagram.rakna(tv, forraW[d.id]);
    if (e != null) forraW[d.id] = e;
    // Rad 3: dimmer, effektmätare eller sensorvärden
    if (t === 'lampa' && l && d.controllable && d.online) r.appendChild(slider(d, l));
    else if (e != null) {
      var m = el('div', 'smh-matare'), f = el('div', 'smh-matare-fyll');
      f.style.width = (maxW ? Math.max(e > 0 ? 3 : 0, e / maxW * 100) : 0) + '%';
      m.appendChild(f); r.appendChild(m);
    }
    if (typeof d.todayKwh === 'number' || typeof d.monthKwh === 'number') {
      var k = [];
      if (typeof d.todayKwh === 'number') k.push('idag ' + kwh(d.todayKwh));
      if (typeof d.monthKwh === 'number') k.push('mån ' + kwh(d.monthKwh));
      r.appendChild(el('div', 'smh-ruta-kwh', k.join(' · ')));
    } else if (extra.length) r.appendChild(el('div', 'smh-ruta-kwh', extra.join(' · ')));
    return r;
  }
  function ritaEnheter(h) {
    if (!h) return;
    // Rita inte om medan ett reglage dras
    var aktiv = document.activeElement;
    if (aktiv && aktiv.classList && aktiv.classList.contains('smh-reglage') && h.contains(aktiv)) return;
    h.replaceChildren();
    if (!data) { h.appendChild(el('p', 'muted', fel || 'Hämtar enheterna…')); return; }
    var lista = enheter().filter(function (d) { return typ(d) !== 'brand'; });
    var huv = el('div', 'smh-enh-huv');
    var sum = el('div', 'smh-info');
    var styrs = lista.filter(function (d) { return d.controllable; }).length;
    [[lista.filter(function (d) { return d.online && pa(d); }).length, 'på'], [lista.filter(function (d) { return !d.online; }).length, 'offline'], [styrs, 'styrbara']].forEach(function (x) {
      var c = el('div', 'smh-info-del'); c.appendChild(el('b', null, String(x[0]))); c.appendChild(el('span', null, x[1])); sum.appendChild(c);
    });
    huv.appendChild(sum);
    var seg = el('div', 'seg smh-filter');
    FILTER.forEach(function (f) {
      var antal = f[0] === 'alla' ? lista.length : lista.filter(function (d) { return typ(d) === f[0]; }).length;
      if (!antal && f[0] !== 'alla') return;
      var b = el('button', f[0] === filter ? 'active' : null, f[1] + ' ' + antal); b.type = 'button';
      b.addEventListener('click', function () { filter = f[0]; ritaEnheter(h); if (window.HubKort) HubKort.layout('smart'); });
      seg.appendChild(b);
    });
    huv.appendChild(seg);
    h.appendChild(huv);
    var visa = lista.filter(function (d) { return filter === 'alla' || typ(d) === filter || (filter === 'sensor' && typ(d) === 'ovrigt'); });
    var maxW = Math.max.apply(null, [1].concat(lista.map(function (d) { return wNu(d) || 0; })));
    var g = el('div', 'smh-rutor');
    visa.forEach(function (d) { g.appendChild(ruta(d, maxW)); });
    h.appendChild(g);
    h.appendChild(el('p', 'muted small', (styrs ? 'Använd reglagen för att slå på och av. ' : 'Välj under Inställningar vilka enheter som syns och vilka som får slås på och av. ') + 'Uppdaterat ' + klock(data.t) + '.'));
    feltext(h);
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

  /* ---------- Kortet Brandvarnare ---------- */
  function ritaBrand(h) {
    if (!h) return;
    h.replaceChildren();
    if (!data) { h.appendChild(el('p', 'muted', fel || 'Hämtar…')); return; }
    var b = enheter().filter(function (d) { return typ(d) === 'brand'; });
    if (!b.length) { h.appendChild(el('p', 'muted', 'Inga brandvarnare hittades i Smart Life.')); return; }
    var larm = b.filter(function (d) { return d.online && brandLarm(d); });
    var off = b.filter(function (d) { return !d.online; });
    var lagt = b.filter(function (d) { var x = brandBatteri(d); return x && x.lag; });
    var topp = el('div', 'smh-brand-topp' + (larm.length ? ' larm' : off.length || lagt.length ? ' varning' : ' ok'));
    topp.appendChild(ikon('brand'));
    var t = el('div');
    t.appendChild(el('div', 'smh-brand-status', larm.length ? 'LARM: ' + larm.map(function (d) { return d.name; }).join(', ') :
      off.length || lagt.length ? 'Behöver tittas på' : 'Alla OK'));
    var delar = [b.length + ' brandvarnare'];
    if (off.length) delar.push(off.length + ' offline');
    if (lagt.length) delar.push(lagt.length + ' med lågt batteri');
    if (!off.length && !lagt.length && !larm.length) delar.push('ingen rök, batterierna räcker');
    t.appendChild(el('div', 'smh-under', delar.join(' · ')));
    topp.appendChild(t);
    h.appendChild(topp);
    if (storlek(h) === 'liten') return;
    var g = el('div', 'smh-brand-lista');
    // Det som kräver åtgärd först
    b.sort(function (x, y) {
      var v = function (d) { return brandLarm(d) && d.online ? 0 : !d.online ? 1 : (brandBatteri(d) || {}).lag ? 2 : 3; };
      return v(x) - v(y) || x.name.localeCompare(y.name, 'sv');
    }).forEach(function (d) {
      var bat = brandBatteri(d), l = d.online && brandLarm(d);
      var r = el('div', 'smh-brand' + (l ? ' larm' : !d.online ? ' offline' : bat && bat.lag ? ' varning' : ''));
      r.appendChild(el('span', 'smh-prick'));
      var n = el('div', 'smh-brand-namn');
      n.appendChild(el('span', 'smh-namn', d.name));
      n.appendChild(el('span', 'smh-under', l ? 'RÖK' : !d.online ? 'Offline' : bat && bat.lag ? 'Byt batteri' : 'OK'));
      r.appendChild(n);
      if (bat) {
        var m = el('div', 'smh-batt'); m.title = 'Batteri ' + bat.text;
        var f = el('div', 'smh-batt-fyll'); f.style.width = Math.max(4, Math.min(100, bat.pct)) + '%';
        m.appendChild(f); r.appendChild(m);
      }
      g.appendChild(r);
    });
    h.appendChild(g);
  }

  function ritaFlik() {
    ritaEnheter(kort('smart', 'enheter'));
    ritaBrand(kort('smart', 'brand'));
    ritaForbrukning(kort('smart', 'dag'), 'todayKwh', 'Räknas från effekten var femte minut sedan midnatt.');
    ritaForbrukning(kort('smart', 'manad'), 'monthKwh', 'Avslutade dagar ur arket nedis_dag plus idag.');
  }
  function feltext(h) {
    if (!fel) return;
    var t = /inte inloggad|NEDIS_AUTH|logga in/i.test(fel) ? 'Smart Life är inte inloggat. Kör nedisLoggaIn() i skripteditorn.' : fel;
    h.appendChild(el('p', 'smh-fel', t));
  }

  /* ---------- Inställningar: vilka enheter som får styras ---------- */
  function installningar() {
    if (!data) return;
    var valda = {}, dolda = {};
    data.enheter.forEach(function (d) { if (d.controllable) valda[d.id] = true; if (d.hidden) dolda[d.id] = true; });
    var foreV = JSON.stringify(Object.keys(valda).sort()), foreD = JSON.stringify(Object.keys(dolda).sort());
    var bg = el('div', 'kp-bg'), ruta = el('div', 'kp smh-kp');
    ruta.setAttribute('role', 'dialog'); ruta.setAttribute('aria-label', 'Inställningar för smarta hem');
    var huv = el('div', 'kp-huv'); huv.appendChild(el('b', null, 'Inställningar för smarta hem'));
    var x = el('button', 'kp-stang', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Stäng'); huv.appendChild(x);
    ruta.appendChild(huv);
    ruta.appendChild(el('p', 'muted small', 'Visa: om enheten syns på fliken och översikten. Styr: om den kan slås på och av med ett klick. Stickproppar och brytare kan sitta på frysarna eller djurvärmen: de kan bara slås av och på, och att stänga av kräver alltid två klick.'));
    var namn = { lampa: 'Lampor', uttag: 'Stickproppar & brytare', brand: 'Brandvarnare', sensor: 'Sensorer', ovrigt: 'Övrigt' };
    var alla = data.enheter.slice().sort(function (a, b) { return (ORDNING[typ(a)] - ORDNING[typ(b)]) || a.name.localeCompare(b.name, 'sv'); });
    var sok = el('input', 'kp-rub smh-kp-sok'); sok.type = 'search'; sok.placeholder = 'Sök enhet…';
    ruta.appendChild(sok);
    var rader = [];
    ['lampa', 'uttag', 'brand', 'sensor', 'ovrigt'].forEach(function (t) {
      var grupp = alla.filter(function (d) { return typ(d) === t; });
      if (!grupp.length) return;
      var rub = el('div', 'smh-kp-rub smh-kp-kol');
      rub.appendChild(el('span', null, namn[t]));
      rub.appendChild(el('span', 'smh-kp-kolrub', 'Visa'));
      rub.appendChild(el('span', 'smh-kp-kolrub', 'Styr'));
      ruta.appendChild(rub);
      var l = el('div', 'smh-kp-lista');
      grupp.forEach(function (d) {
        var rad = el('div', 'smh-kp-rad');
        var n = el('div', 'smh-kp-namn');
        n.appendChild(el('span', null, d.name));
        var info = [];
        if (!d.online) info.push('offline');
        if (typeof d.powerW === 'number') info.push(tal(d.powerW, 0) + ' W nu');
        if (info.length) n.appendChild(el('span', 'muted small', ' · ' + info.join(' · ')));
        rad.appendChild(n);
        var cv = el('input'); cv.type = 'checkbox'; cv.checked = !dolda[d.id]; cv.setAttribute('aria-label', 'Visa ' + d.name);
        cv.addEventListener('change', function () { if (cv.checked) delete dolda[d.id]; else dolda[d.id] = true; rad.classList.toggle('dold', !cv.checked); });
        rad.classList.toggle('dold', !!dolda[d.id]);
        rad.appendChild(cv);
        var kanStyras = (t === 'lampa' || t === 'uttag') && d.canAllow !== false;
        if (kanStyras) {
          var cs = el('input'); cs.type = 'checkbox'; cs.checked = !!valda[d.id]; cs.setAttribute('aria-label', 'Styr ' + d.name);
          cs.addEventListener('change', function () { if (cs.checked) valda[d.id] = true; else delete valda[d.id]; });
          rad.appendChild(cs);
        } else rad.appendChild(el('span', 'smh-kp-tom', '–'));
        l.appendChild(rad);
        rader.push({ rad: rad, namn: d.name.toLowerCase() });
      });
      ruta.appendChild(l);
    });
    sok.addEventListener('input', function () {
      var q = sok.value.trim().toLowerCase();
      rader.forEach(function (r) { r.rad.hidden = !!q && r.namn.indexOf(q) === -1; });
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
      var v = Object.keys(valda), dd = Object.keys(dolda), jobb = [];
      if (JSON.stringify(v.slice().sort()) !== foreV) jobb.push(C.api('nedisSattTillatna', { ids: v }));
      if (JSON.stringify(dd.slice().sort()) !== foreD) jobb.push(C.api('nedisSattDolda', { ids: dd }));
      Promise.all(jobb).then(function () {
        data.enheter.forEach(function (d) { d.controllable = !!valda[d.id]; d.hidden = !!dolda[d.id]; });
        try { localStorage.setItem(NYCKEL, JSON.stringify(data)); } catch (e) { /* fullt */ }
        stang(); hamtaSnart(); rita();
      }, function (e) { spara.disabled = false; status.textContent = 'Kunde inte spara: ' + (e && e.message || 'okänt fel'); });
    });
    bg.appendChild(ruta);
    document.body.appendChild(bg);
    sok.focus();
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
    var br = lista.filter(function (d) { return typ(d) === 'brand'; });
    if (br.length) {
      var bl = br.filter(function (d) { return d.online && brandLarm(d); }).length, bo = br.filter(function (d) { return !d.online; }).length;
      var bb = br.filter(function (d) { var x = brandBatteri(d); return x && x.lag; }).length;
      var rb = el('li', 'smh-rad' + (bl ? ' larm' : '')); rb.appendChild(el('div', 'smh-namn', br.length + ' brandvarnare'));
      rb.appendChild(el('span', 'smh-varde', bl ? 'LARM i ' + bl : bo || bb ? [bo ? bo + ' offline' : '', bb ? bb + ' lågt batteri' : ''].filter(String).join(' · ') : 'Alla OK'));
      lst.appendChild(rb);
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
      knapp = el('button', 'knapp', 'Inställningar'); knapp.type = 'button'; knapp.id = 'smart-styrning';
      knapp.title = 'Välj vilka enheter som syns och vilka som får slås på och av';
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
