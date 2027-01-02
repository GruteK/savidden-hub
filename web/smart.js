/* Smarta hem (Niklas 2026-12-18): kort på översikten och fliken Smarta hem, byggt på Nedis/Smart Life (backend Nedis.js).
 * Sedan 2027-01-02: Enheter visar allt i huset, varje kategori har ett eget kort, och kortet Favoriter har det man själv valt (favoriter.js).
 * Fliken: kortet "Enheter" med en liten ruta per enhet (på/av-reglage, dimmer, watt nu med mätare, kWh idag och
 * månad, filter per typ), plus "Dagens förbrukning" och "Månadens förbrukning". Rutan animeras när läget byts.
 * Styrning: BARA enheter som ägaren kryssat i under "Inställningar" (backend NEDIS_TILLATNA -> controllable).
 * Inställningar har också Visa: dolda enheter (backend NEDIS_DOLDA -> hidden) syns inte någonstans på sidan.
 * Stickproppar och brytare får bara slås av/på, och AV kräver ett andra klick (backend kräver confirm), eftersom
 * de kan sitta på frysarna eller värmen. Backend kontrollerar allt igen; knapparna här är bara bekvämlighet.
 * Svaret sparas lokalt (hub:smart). Backend cachar 60 s, så vi hämtar högst varje minut. */
(function () {
  'use strict';
  var NYCKEL = 'hub:smart';
  var LAMPOR = ['dj', 'dd', 'xdd', 'fwd', 'dc', 'tyndj', 'tgq', 'tgkg', 'gyd', 'sxd'];
  var UTTAG = ['cz', 'pc', 'kg', 'tdq', 'dlq', 'zndb'];
  var KAMEROR = ['sp', 'sp_wnq', 'dghsxj', 'ipc'];
  var VARME = ['qn', 'wk', 'wkf', 'rs', 'kt', 'dbl', 'wkcz', 'qt'];
  var ORDN_NYCKEL = 'hub:smart:ordning';
  var ordlista = [];
  try { ordlista = JSON.parse(localStorage.getItem(ORDN_NYCKEL) || '[]') || []; } catch (e) { ordlista = []; }
  var C, data = null, hamtar = false, senast = 0, tvinga = false, fel = null, vantar = {}, bekrafta = {}, forra = {};
  try { data = JSON.parse(localStorage.getItem(NYCKEL) || 'null'); } catch (e) { data = null; }

  /* Alla inloggade ser enheterna; bara ägaren kan styra, se kameror och ändra inställningar (Niklas 2026-12-18) */
  var agareNu = false, serKameror = false;   // Jessi ser också kamerornas bilder (Niklas 2026-12-29)
  function styrbar(d) { return agareNu && d.controllable; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kort(vy, id) { var k = HubKort.visad(vy, id); return k && k.querySelector('.smh'); }
  function storlek(h) { var k = h && h.closest('.kort'); return k ? k.dataset.storlek : ''; }
  var NF = {};
  function tal(v, dec) { return (NF[dec] || (NF[dec] = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: dec }))).format(v); }
  function klock(ms) { return new Date(ms).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }
  function ikon(n) { var s = el('span', 'smh-ik'); s.innerHTML = window.HubKort ? HubKort.ikon(n) : ''; return s; }

  /* ---------- Tolka Tuya-status ---------- */
  function typ(d) {
    if (d.airthings) return 'sensor';
    if (d.hogtalare) return 'hogtalare';
    if (brand(d)) return 'brand';
    if (LAMPOR.indexOf(d.category) !== -1) return 'lampa';
    if (UTTAG.indexOf(d.category) !== -1) return 'uttag';
    if (d.camera || KAMEROR.indexOf(d.category) !== -1 || /cam\b|cam |kamera/i.test(d.name)) return 'kamera';
    if (VARME.indexOf(d.category) !== -1 || /element|värm|radiator|termostat/i.test(d.name)) return 'varme';
    var s = d.status || {};
    if ('va_temperature' in s || 'temp_current' in s || 'va_humidity' in s || 'humidity_value' in s ||
        'doorcontact_state' in s || 'pir' in s || 'smoke_sensor_status' in s || 'watersensor_state' in s) return 'sensor';
    if (paKod(d)) return 'uttag';
    return 'ovrigt';
  }
  var IKON = { lampa: 'lampa', uttag: 'uttag', varme: 'varme', kamera: 'kamera', hogtalare: 'hogtalare', sensor: 'sensor', ovrigt: 'blixt', brand: 'brand' };
  var ORDNING = { lampa: 0, uttag: 1, varme: 2, hogtalare: 3, kamera: 4, sensor: 5, brand: 6, ovrigt: 7 };
  var GRUPPNAMN = { lampa: 'Belysning', uttag: 'Stickproppar & brytare', varme: 'Värme', hogtalare: 'Högtalare', kamera: 'Kameror', sensor: 'Sensorer', brand: 'Brandvarnare', ovrigt: 'Övrigt' };
  function plats(d) { var i = ordlista.indexOf(d.id); return i === -1 ? 1e6 : i; }
  /* Brandvarnare (Tuya ywbj) har ett eget kort (Niklas 2026-12-18), och ligger sedan 2027-01-02 också bland alla enheter i Enheter */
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
    if (d.airthings) return d.delar.slice();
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
      return (ORDNING[typ(a)] - ORDNING[typ(b)]) || (plats(a) - plats(b)) || a.name.localeCompare(b.name, 'sv');
    });
  }

  /* Allt i huset (Niklas 2027-01-02: "alla enheter", även högtalarna och de egna kamerorna): Smart Life, Airthings-mätarna (luft.js) bland
     sensorerna, bara visning, och Google Home-högtalarna (hogtalare.js). Används av Enheter, kategorikorten och Favoriter. */
  function allt() {
    var mer = (window.HubLuft ? HubLuft.enheter() : []).concat(window.HubHogtalare ? HubHogtalare.enheter() : []);
    return enheter().concat(mer).map(function (d, i) { return { d: d, i: i }; }).sort(function (a, b) {
      return (ORDNING[typ(a.d)] - ORDNING[typ(b.d)]) || (plats(a.d) - plats(b.d)) || ((a.d.airthings ? 1 : 0) - (b.d.airthings ? 1 : 0)) || (a.i - b.i);
    }).map(function (x) { return x.d; });
  }

  /* ---------- Hämta ---------- */
  function hamta(maxAlder) {
    if (hamtar || !C) return;
    var alder = data ? Date.now() - data.t : Infinity;
    if (!tvinga && (alder < maxAlder || Date.now() - senast < 30000)) return;
    hamtar = true; senast = Date.now(); tvinga = false;
    C.api('nedisDevices').then(function (lista) {
      data = { t: Date.now(), enheter: Array.isArray(lista) ? lista : [] }; fel = null;
      data.enheter.forEach(hallKvar);
      try { localStorage.setItem(NYCKEL, JSON.stringify(data)); } catch (e) { /* fullt */ }
    }, function (e) { fel = e && e.message || 'Smarta hem svarar inte'; })
      .then(function () { hamtar = false; rita(); });
  }
  function hamtaSnart() { setTimeout(function () { tvinga = true; hamta(0); }, 1500); }

  /* Smart Life svarar med det gamla värdet en stund efter ett kommando. Utan det här studsar reglaget tillbaka och sedan ut igen
     (Niklas 2026-12-27). Det man ställde in gäller tills enheten rapporterar samma sak, högst femton sekunder. */
  var onskat = {}, HALL_MS = 15000;
  function hallKvar(d) {
    var o = onskat[d.id];
    if (!o) return;
    var s = d.status || (d.status = {}), klar = Object.keys(o.koder).every(function (k) { return s[k] === o.koder[k]; });
    if (klar || Date.now() > o.till) { delete onskat[d.id]; return; }
    Object.assign(s, o.koder);
  }

  /* ---------- Styra ---------- */
  function styr(d, cmds, undo, extra) {
    var o = onskat[d.id] = { till: Date.now() + HALL_MS, koder: Object.assign({}, onskat[d.id] && onskat[d.id].koder) };
    cmds.forEach(function (c) { o.koder[c.code] = c.value; });
    vantar[d.id] = true; rita();
    var p = { id: d.id, commands: cmds };
    if (extra) Object.keys(extra).forEach(function (k) { p[k] = extra[k]; });
    return C.api('nedisSet', p).then(function () {
      delete vantar[d.id]; if (onskat[d.id]) hamtaSnart(); rita();
    }, function (e) {
      delete vantar[d.id];
      if (onskat[d.id] === o) { delete onskat[d.id]; undo(); }   // annars har ett nyare kommando tagit över
      fel = 'Kunde inte styra ' + d.name + ': ' + (e && e.message || 'okänt fel');
      rita();
    });
  }
  /* Ett klick slår på/av. Stickproppar och brytare: AV kräver ett andra klick inom 5 s. */
  function klick(d) {
    var k = paKod(d);
    if (!k || !styrbar(d) || !d.online || vantar[d.id]) return;
    var fore = d.status[k], uttag = typ(d) !== 'lampa';
    if (uttag && fore && !bekrafta[d.id]) {
      bekrafta[d.id] = setTimeout(function () { delete bekrafta[d.id]; rita(); }, 5000);
      rita(); return;
    }
    if (bekrafta[d.id]) { clearTimeout(bekrafta[d.id]); delete bekrafta[d.id]; }
    fel = null;
    d.status[k] = !fore;
    return styr(d, [{ code: k, value: !fore }], function () { d.status[k] = fore; }, uttag && fore ? { confirm: true } : null);
  }
  function dimma(d, pct) {
    var l = ljus(d); if (!l || !styrbar(d)) return;
    var fore = d.status[l.kod], v = pct <= 1 ? l.min : Math.round(l.min + (l.max - l.min) * pct / 100), k = paKod(d), slackt = k && !d.status[k];
    d.status[l.kod] = v;
    var cmds = [{ code: l.kod, value: v }];
    // Släckt lampa tänds direkt på det valda värdet: ljusstyrkan först, i samma kommando, så att den inte blinkar till starkt på natten (Niklas 2026-12-27)
    if (slackt) { d.status[k] = true; cmds.push({ code: k, value: true }); }
    styr(d, cmds, function () { d.status[l.kod] = fore; if (slackt) d.status[k] = false; });
  }
  function klickbar(node, d) {
    if (!(styrbar(d) && d.online && paKod(d))) return;
    node.classList.add('styrbar');
    node.tabIndex = 0; node.setAttribute('role', 'button'); node.setAttribute('aria-pressed', String(!!pa(d)));
    node.title = (pa(d) ? 'Stäng av ' : 'Slå på ') + d.name;
    node.addEventListener('click', function (e) { if (e.target.closest('input')) return; klick(d); });
    node.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); klick(d); } });
  }

  /* ---------- Samma ruta i flera kort: en enhet som byter läge rör sig i alla kort den ligger i ---------- */
  function nyOmgang() { forraBas = Object.assign({}, forra); forraWBas = Object.assign({}, forraW); }

  /* ---------- Kortet "Enheter": alla enheter som små rutor (Niklas 2026-12-18: kompakt, reglage) ---------- */
  var filter = 'alla', forraW = {}, forraBas = {}, forraWBas = {};
  var FILTER = [['alla', 'Alla'], ['lampa', 'Belysning'], ['uttag', 'Stickproppar'], ['varme', 'Värme'], ['hogtalare', 'Högtalare'], ['kamera', 'Kameror'], ['sensor', 'Sensorer'], ['brand', 'Brandvarnare'], ['ovrigt', 'Övrigt']];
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
    sl.addEventListener('input', function () { fyll(); var v = sl.closest('.smh-ruta').querySelector('.smh-ruta-tal'); if (v) { v._utanHojd = v.firstChild._utanHojd = true; v.firstChild.textContent = sl.value; } });
    sl.addEventListener('change', function () { dimma(d, Number(sl.value)); });
    return sl;
  }
  /** Automation som står still (backend reglerStopp_, Niklas 2026-12-20): t.ex. "Startas inte: elpriset för högt". */
  function autoRad(host, d) {
    if (!d.automation || !d.automation.length) return;
    var a = d.automation[0];
    var x = el('div', 'smh-auto', a.text);
    x.title = 'Automation: ' + d.automation.map(function (v) { return v.regel + ' – ' + v.text; }).join('\n');
    host.appendChild(x);
  }
  function ruta(d, maxW) {
    if (d.hogtalare) return HubHogtalare.ruta(d);
    var t = typ(d), p = pa(d), e = wNu(d), l = ljus(d), ber = !!bekrafta[d.id], larm = t === 'brand' && d.online && brandLarm(d);
    var nu = !!(p && d.online), byte = d.id in forraBas && forraBas[d.id] !== nu;
    forra[d.id] = nu;
    var r = el('div', 'smh-ruta typ-' + t + (nu ? ' pa' : '') + (d.online ? '' : ' offline') + (vantar[d.id] ? ' vantar' : '') +
      (ber ? ' bekrafta' : '') + (byte ? (nu ? ' tands' : ' slacks') : '') + (larm ? ' larm' : '') + (d.betyg ? ' luft-' + d.betyg : ''));
    r.dataset.id = d.id; r.dataset.grupp = t;
    if (d.airthings && window.HubLuft) {
      r.classList.add('klickbar'); r.title = 'Visa historik'; r.tabIndex = 0;
      r.addEventListener('click', function () { HubLuft.historik(d.sn); });
      r.addEventListener('keydown', function (e) { if (e.key === 'Enter') HubLuft.historik(d.sn); });
    }
    // Rad 1: ikon, namn och läge, reglage
    var topp = el('div', 'smh-ruta-topp');
    topp.appendChild(ikon(IKON[t]));
    var n = el('div', 'smh-ruta-namn');
    n.appendChild(el('span', 'smh-namn', d.name));
    var lage = d.airthings ? (d.online ? d.under : 'Inga nya värden · ' + d.under) : !d.online ? 'Offline' : ber ? 'Klicka igen för att stänga av' : p == null ? (t === 'sensor' ? 'Online' : '') : p ? 'På' : 'Av';
    n.appendChild(el('span', 'smh-under' + (ber ? ' varning' : ''), lage + (d.online && paKod(d) && !styrbar(d) ? ' · låst' : '')));
    topp.appendChild(n);
    if (styrbar(d) && d.online && paKod(d)) topp.appendChild(vaxel(d));
    r.appendChild(topp);
    // Rad 2: stort tal
    var stortText, enhet = '', extra = [];
    if (e != null) { stortText = tal(e, e < 10 ? 1 : 0); enhet = 'W'; }
    else if (t === 'lampa') { if (!d.online) stortText = '–'; else if (p && l) { stortText = String(procent(l)); enhet = '%'; } else stortText = p ? 'Tänd' : 'Släckt'; }
    else if ((t === 'sensor' || t === 'varme') && sensorDelar(d).length) { var s = sensorDelar(d); stortText = s.shift() || '–'; extra = s; }
    else if (t === 'brand') { var bat = brandBatteri(d); stortText = !d.online ? '–' : larm ? 'RÖK' : 'OK'; if (bat) extra = ['batteri ' + bat.text.toLowerCase()]; }
    else if (t === 'kamera' && p == null) stortText = d.online ? 'Online' : '–';
    else stortText = !d.online ? '–' : p ? 'På' : p == null ? 'Online' : 'Av';
    var tv = el('div', 'smh-ruta-tal', stortText);
    if (enhet) tv.appendChild(el('small', null, ' ' + enhet));
    r.appendChild(tv);
    if (window.HubDiagram && e != null && forraWBas[d.id] != null && forraWBas[d.id] !== e) HubDiagram.rakna(tv, forraWBas[d.id]);
    if (e != null) forraW[d.id] = e;
    // Rad 3: dimmer, effektmätare eller sensorvärden
    if (t === 'lampa' && l && styrbar(d) && d.online) r.appendChild(slider(d, l));
    else if (e != null) {
      var m = el('div', 'smh-matare'), f = el('div', 'smh-matare-fyll');
      f.style.width = (maxW ? Math.max(e > 0 ? 3 : 0, e / maxW * 100) : 0) + '%';
      m.appendChild(f); r.appendChild(m);
    }
    if (t === 'kamera' && serKameror) forhandsbild(r, d);
    if (t === 'kamera' && d.online && d.cameraAllowed && serKameror) {
      var kb = el('button', 'smh-kamera-knapp'); kb.type = 'button';
      kb.appendChild(ikon('spela')); kb.appendChild(el('span', null, 'Visa bild'));
      kb.addEventListener('click', function (ev) { ev.stopPropagation(); visaKamera(d); });
      r.appendChild(kb);
    } else if (t === 'kamera' && d.online && agareNu) r.appendChild(el('div', 'smh-ruta-kwh', 'Kryssa i Bild under Inställningar'));
    if (typeof d.todayKwh === 'number' || typeof d.monthKwh === 'number') {
      var k = [];
      if (typeof d.todayKwh === 'number') k.push('idag ' + kwh(d.todayKwh));
      if (typeof d.monthKwh === 'number') k.push('mån ' + kwh(d.monthKwh));
      r.appendChild(el('div', 'smh-ruta-kwh', k.join(' · ')));
    } else if (extra.length) r.appendChild(el('div', 'smh-ruta-kwh', extra.join(' · ')));
    autoRad(r, d);
    return r;
  }
  /* ---------- Visningar i kugghjulet (Niklas 2026-12-19: 3–5 visningsalternativ per kort) ---------- */
  function valdVy(h) { var k = h && h.closest('.kort'); return k && k.dataset.vald || ''; }
  /** Som valdVy, men ger kortets första visning när inget är valt. */
  function visning(h) { var k = h.closest('.kort'); return k.dataset.vald || (k.dataset.layouter || '').split('|')[0].toLowerCase(); }
  /** Stora eller små reglage för lampor och stickproppar. Låsta enheter visas men går inte att trycka på. */
  function reglage(lista, stor) {
    var l = lista.filter(function (d) { var t = typ(d); return t === 'lampa' || t === 'uttag'; });
    if (!l.length) return el('p', 'muted', 'Inga lampor eller stickproppar.');
    var g = el('div', stor ? 'smh-stora' : 'smh-sma');
    l.forEach(function (d) {
      var p = pa(d), e = wNu(d), ber = !!bekrafta[d.id], lj = ljus(d), t = typ(d);
      var r = el('div', (stor ? 'smh-stor' : 'smh-liten') + ' typ-' + t + (p && d.online ? ' pa' : '') + (d.online ? '' : ' offline') + (vantar[d.id] ? ' vantar' : '') + (ber ? ' bekrafta' : '') + (styrbar(d) ? '' : ' last'));
      r.appendChild(ikon(IKON[t]));
      var n = el('div', 'smh-text');
      n.appendChild(el('span', 'smh-namn', d.name));
      var lage = !d.online ? 'Offline' : ber ? 'Klicka igen för att stänga av' : (p ? (lj && t === 'lampa' ? procent(lj) + ' %' : 'På') : 'Av') + (e ? ' · ' + tal(e, e < 10 ? 1 : 0) + ' W' : '') + (styrbar(d) ? '' : ' · låst');
      n.appendChild(el('span', 'smh-under', lage));
      autoRad(n, d);
      r.appendChild(n);
      if (stor) {
        klickbar(r, d);
        if (t === 'lampa' && lj && styrbar(d) && d.online) r.appendChild(slider(d, lj));
      } else if (styrbar(d) && d.online && paKod(d)) r.appendChild(vaxel(d));
      g.appendChild(r);
    });
    return g;
  }
  /** Bollar (bollar.js): samma lampor och stickproppar som reglagen. Rutan från förra gången ligger kvar i kortet, så att kransen kan röra sig. */
  function gamlaBollar(h) { var b = visning(h) === 'bollar' && data ? h.querySelector(':scope > .bo') : null; window.HubBollar.byt(h, b ? [b] : []); return b; }
  function bollar(h, nu, lista) {
    var l = lista.filter(function (d) { var t = typ(d); return t === 'lampa' || t === 'uttag'; });
    if (!l.length) { if (nu) nu.remove(); h.appendChild(el('p', 'muted', 'Inga lampor eller stickproppar.')); return; }
    bollrutan(h, nu, l);
  }
  function bollrutan(h, nu, l) { var b = window.HubBollar.rita(nu, l, BOLLAR); if (!nu) h.appendChild(b); }
  /** Lista: en rad per enhet med läge, effekt och förbrukning. */
  function enhetsLista(lista, smal) {
    var t = el('table', 'smh-tabell' + (smal ? ' smal' : '')), hr = el('tr');
    (smal ? ['Enhet', 'Läge', 'Nu'] : ['Enhet', 'Läge', 'Nu', 'Idag', 'Månad']).forEach(function (x) { hr.appendChild(el('th', null, x)); });
    t.appendChild(hr);
    lista.forEach(function (d) {
      var p = pa(d), e = wNu(d), tr = el('tr', d.online ? (p ? 'pa' : '') : 'offline');
      var c = el('td', 'smh-tab-namn'); c.appendChild(ikon(IKON[typ(d)])); c.appendChild(el('span', null, d.name)); tr.appendChild(c);
      var s2 = typ(d) === 'sensor' || typ(d) === 'varme' ? sensorDelar(d).join(' · ') : '';
      if (d.hogtalare) s2 = HubHogtalare.lage(d); else if (typ(d) === 'brand') s2 = brandLarm(d) ? 'RÖK' : 'OK';
      tr.appendChild(el('td', null, !d.online ? 'Offline' : s2 || (p == null ? 'Online' : p ? 'På' : 'Av')));
      tr.appendChild(el('td', 'num', e == null ? '' : tal(e, e < 10 ? 1 : 0) + ' W'));
      if (!smal) {
        tr.appendChild(el('td', 'num', typeof d.todayKwh === 'number' ? kwh(d.todayKwh) : ''));
        tr.appendChild(el('td', 'num', typeof d.monthKwh === 'number' ? kwh(d.monthKwh) : ''));
      }
      t.appendChild(tr);
    });
    var w = el('div', 'table-wrap'); w.appendChild(t); return w;
  }

  /* ---------- Förhandsbild på kamerarutan (integrationstråden PR #105: kameraBild ger den senaste bilden som
     plattan laddat upp, ungefär var 10:e minut). Bilden hålls bara i minnet, aldrig i localStorage. */
  var bilder = {}, bildHamtas = {};
  function sedanText(ms) {
    var m = Math.max(0, Math.round((Date.now() - ms) / 60000));
    if (m < 1) return 'nyss';
    if (m < 60) return 'för ' + m + ' min sedan';
    var h = Math.floor(m / 60);
    return h < 24 ? 'för ' + h + ' h sedan' : new Date(ms).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' }) + ' ' + klock(ms);
  }
  function hamtaBild(d) {
    var b = bilder[d.id];
    if ((!b || Date.now() - b.hamtad > 4 * 60000) && !bildHamtas[d.id] && C) {
      bildHamtas[d.id] = true;
      C.api('kameraBild', { id: d.id }).then(function (x) {
        var forr = bilder[d.id];
        bilder[d.id] = { at: x && x.at ? Date.parse(x.at) || x.at : null, url: x && x.at && /^data:image\/(jpeg|png|webp);base64,/.test(x.dataUrl || '') ? x.dataUrl : null, hamtad: Date.now() };
        if (!forr || forr.at !== bilder[d.id].at) rita();
      }, function () { bilder[d.id] = { at: null, url: null, hamtad: Date.now() }; })
        .then(function () { delete bildHamtas[d.id]; });
    }
    return b;
  }
  function forhandsbild(r, d) {
    var b = hamtaBild(d);
    if (!b || !b.url) return;
    r.classList.add('med-bild');
    var f = el('div', 'smh-kambild'); f.dataset.vaxer = 'kam:' + d.id;
    var img = el('img'); img.src = b.url; img.alt = 'Senaste bilden från ' + d.name; img.decoding = 'async';
    f.appendChild(img);
    if (window.HubKamFolj) HubKamFolj.forhandsbild(d.id, img, b.url);
    f.appendChild(el('span', 'smh-kambild-tid', sedanText(typeof b.at === 'number' ? b.at : Date.parse(b.at))));
    if (d.online && d.cameraAllowed) { f.classList.add('klickbar'); f.title = 'Visa livebild'; f.addEventListener('click', function (e) { e.stopPropagation(); visaKamera(d); }); }
    r.insertBefore(f, r.firstChild);
  }

  /* ---------- Kamerabild (integrationstråden PR #65: nedisKameraStream ger en tillfällig HLS-adress) ----------
     Adressen hämtas på nytt varje gång och sparas aldrig (inte i localStorage, inte i loggar). */
  var hlsLaddar = null;
  function laddaHls() {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (!hlsLaddar) hlsLaddar = new Promise(function (ok, nej) {
      var sc = document.createElement('script');
      sc.src = 'vendor/hls.light.min.js?v=1';
      sc.onload = function () { ok(window.Hls); };
      sc.onerror = function () { hlsLaddar = null; nej(new Error('Videospelaren kunde inte laddas')); };
      document.head.appendChild(sc);
    });
    return hlsLaddar;
  }
  /* Rutan runt livebilden: rubrik, kryss, Escape och tryck utanför. stangt() körs en gång när den stängs. */
  function kameraRuta(namn, stangt, vaxer) {
    var stangs = false, bg = el('div', 'kp-bg'), ruta = el('div', 'kp smh-kam');
    ruta.setAttribute('role', 'dialog'); ruta.setAttribute('aria-label', namn);
    var huv = el('div', 'kp-huv'); huv.appendChild(el('b', null, namn));
    var x = el('button', 'kp-stang', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Stäng'); huv.appendChild(x);
    ruta.appendChild(huv);
    function stang() {
      if (stangs) return;
      stangs = true;
      if (document.fullscreenElement) try { document.exitFullscreen(); } catch (x5) { /* inte helskärm */ }
      document.removeEventListener('keydown', esc);
      // Bilden är igång tills rutan har krympt tillbaka till kortet
      function klart() { stangt(); bg.remove(); }
      if (window.HubVax) HubVax.stang(bg, ruta, ruta.querySelector('.smh-kanin, .smh-kam-ram'), vaxer, klart); else klart();
    }
    function esc(e) { if (e.key === 'Escape') stang(); }
    x.addEventListener('click', stang);
    bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.addEventListener('keydown', esc);
    bg.appendChild(ruta);
    document.body.appendChild(bg);
    ruta.vaxFram = function () { if (window.HubVax) HubVax.oppna(bg, ruta, ruta.querySelector('.smh-kanin, .smh-kam-ram'), vaxer); };
    return ruta;
  }
  function visaKamera(d) {
    var strom, ruta = kameraRuta(d.name, function () { strom.stang(); }, 'kam:' + d.id);
    var ram = el('div', 'smh-kam-ram'), rad = el('div', 'smh-kam-rad');
    ruta.append(ram, rad, el('p', 'muted small', 'Tryck på Markera och dra en ruta runt det som ska följas, så hålls det kvar även när det sitter still. Zoomen sparas per kamera.'));
    strom = kameraStrom(d, ram, rad);
    ruta.vaxFram();
  }

  /* Bunny tracker (Niklas 2026-12-30: "en ny kameravy som kombinerar båda"): hagarna ligger bredvid varandra, Gurkcam till
     vänster och Cookiecam till höger. Båda bilderna är igång, så att den andra kameran redan kan sin tomma hage när kaninen
     kommer dit. Den stora bilden är den där kaninen är, den lilla går att trycka på. Var för sig byter kamerorna aldrig. */
  function kaninKameror() {
    var l = enheter().filter(function (d) { return typ(d) === 'kamera' && d.cameraAllowed; });
    function hitta(m) { return l.filter(function (d) { return m.test(d.name); })[0]; }
    var v = hitta(/gurk/i), h = hitta(/cookie/i);
    return v && h && serKameror && window.HubKamFolj ? [v, h] : null;
  }
  function visaKanin() {
    var par = kaninKameror(); if (!par) return;
    var delar, spar, ruta = kameraRuta('Bunny tracker', function () { spar.stang(); delar.forEach(function (x) { x.strom.stang(); }); }, 'kam:kanin');
    var scen = el('div', 'smh-kanin'), text = el('p', 'muted small', 'Med Auto hitta letar den upp kaninen när den rör sig, och byter kamera när den byter hage. Du kan också markera kaninen själv, eller trycka på den andra bilden för att byta.');
    ruta.classList.add('smh-kaninvy'); ruta.appendChild(scen);
    delar = par.map(function (d) {
      var ram = el('div', 'smh-kam-ram'), rad = el('div', 'smh-kam-rad');
      ram.appendChild(el('span', 'smh-kanin-namn', d.name));
      scen.appendChild(ram); ruta.appendChild(rad);
      return { ram: ram, rad: rad, strom: kameraStrom(d, ram, rad, true) };
    });
    ruta.appendChild(text);
    spar = HubKamFolj.par(delar.map(function (x) { return x.strom.folj; }), function (i) {
      delar.forEach(function (x, n) { x.ram.classList.toggle('liten', n !== i); x.ram.classList.toggle('vald', n === i); x.rad.hidden = n !== i; });
    });
    // Trycket på den lilla bilden byter, och får inte räknas som ett tryck i bilden
    delar.forEach(function (x, n) { x.ram.addEventListener('click', function (e) { if (x.ram.classList.contains('liten') && !x.ram.classList.contains('stannad')) { e.stopImmediatePropagation(); spar.valj(n); } }, true); });
    ruta.vaxFram();
  }

  function kameraStrom(d, ram, kamRad, par) {
    var video = el('video', 'smh-kam-video');
    // Inga inbyggda kontroller: de skulle zoomas med bilden. Ljud/helskärm finns i raden under (kamfolj.js).
    video.muted = true; video.autoplay = true; video.playsInline = true; video.controls = false;
    video.setAttribute('playsinline', '');
    if (bilder[d.id] && bilder[d.id].url) video.poster = bilder[d.id].url;   // stillbilden från kortet tills videon är igång
    var info = el('div', 'smh-kam-info', 'Ansluter till kameran…');
    ram.prepend(video, info);
    /* Smart Life låter videoadressen gå ut efter några minuter, och då fryser bilden utan att det alltid blir ett fel.
       Därför hämtas en ny adress så fort bilden stannar (Niklas 2026-12-30: "varför slutar dom uppdatera"). Sista bilden
       ligger kvar under tiden. Livebilden går i fyra timmar, på mobildata i 15 minuter, sedan får man trycka. */
    var VANTA = [0, 3, 8, 15, 30, 60, 60, 60], MAX_MIN = 240, MAX_MOBIL = 15;
    var hls = null, stangd = false, stoppad = false, forsok = 0, spelade = 0, ansluter = false, stannad = false, vantar = false, timer = 0, omgang = 0;
    var sistTid = -1, sistRort = Date.now(), startad = Date.now();
    var folj = window.HubKamFolj ? HubKamFolj.koppla({ id: d.id, video: video, ram: ram, rad: kamRad, par: par }) : null;
    function felVisa(text, orsak) {
      if (stangd || (stoppad && info.textContent && ram.classList.contains('fel'))) return;
      info.textContent = text; info.hidden = false; ram.classList.add('fel');
      if (orsak) console.error('Kamera ' + d.name + ':', orsak);
    }
    function cspFel(e) {
      if (!/^(connect|media)-src/.test(e.violatedDirective)) return;
      var vard = '';
      try { vard = new URL(e.blockedURI).hostname; } catch (x1) { /* bara schemat */ }
      // Visar vilken värd som saknas i CSP (utan själva adressen, den är hemlig)
      try { console.error('Kamera ' + d.name + ': CSP blockerade ' + e.violatedDirective + ' för ' + new URL(e.blockedURI).host); } catch (x2) { console.error('Kamera: CSP blockerade', e.violatedDirective); }
      stoppad = true;
      felVisa('Smart Life skickar bilden från en server som hubben inte släpper in' + (vard ? ': ' + vard : ''));
    }
    document.addEventListener('securitypolicyviolation', cspFel);
    function slapp() { if (hls) { try { hls.destroy(); } catch (x3) { /* redan stängd */ } hls = null; } }
    /* Sista bilden ligger kvar medan en ny adress hämtas */
    function behallBild() {
      if (video.readyState < 2 || !video.videoWidth) return;
      try {
        var c = document.createElement('canvas'); c.width = 960; c.height = Math.round(960 * video.videoHeight / video.videoWidth);
        c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
        video.poster = c.toDataURL('image/jpeg', 0.8);
      } catch (x6) { /* bilden går inte att läsa */ }
    }
    function stanna(text) {
      if (stangd) return;
      behallBild(); omgang++; clearTimeout(timer); ansluter = false; vantar = false; stannad = true;
      slapp(); video.removeAttribute('src'); video.load();
      ram.classList.remove('fel', 'ater'); ram.classList.add('stannad'); info.textContent = text + ' Klicka för att fortsätta.'; info.hidden = false;
    }
    /* Bilden bröts: anslut igen, med längre väntan för varje försök. orsak skrivs bara i konsolen. */
    function igen(orsak) {
      if (stangd || stoppad || stannad || ansluter) return;
      console.warn('Kamera ' + d.name + ': ansluter igen,', orsak);
      if (spelade && Date.now() - spelade > 60000) forsok = 0;
      ansluter = true; behallBild(); omgang++; slapp();
      if (document.hidden) { vantar = true; return; }
      if (forsok >= VANTA.length) { stanna('Bilden kom inte tillbaka.'); return; }
      ram.classList.remove('fel'); ram.classList.add('ater'); info.textContent = 'Ansluter igen …'; info.hidden = false;
      timer = setTimeout(anslut, VANTA[forsok++] * 1000);
    }
    function synlig() { sistRort = Date.now(); if (!document.hidden && vantar) { vantar = false; ansluter = false; igen('sidan syns igen'); } }
    document.addEventListener('visibilitychange', synlig);
    var vakt = setInterval(function () {
      var nu = Date.now(), c = navigator.connection, max = c && c.type === 'cellular' ? MAX_MOBIL : MAX_MIN;
      if (stannad || stoppad) return;
      if (nu - startad > max * 60000) { stanna(max === MAX_MOBIL ? 'Bilden stannade efter 15 minuter på mobildata.' : 'Bilden stannade efter 4 timmar.'); return; }
      if (ansluter || !spelade || video.paused || document.hidden || video.currentTime !== sistTid) { sistTid = video.currentTime; sistRort = nu; return; }
      if (nu - sistRort > 12000) igen('bilden stod still');
    }, 2000);
    function stang() {
      stangd = true; omgang++; clearTimeout(timer); clearInterval(vakt);
      if (folj) folj.stang();
      slapp();
      video.pause(); video.removeAttribute('src'); video.load();
      document.removeEventListener('securitypolicyviolation', cspFel);
      document.removeEventListener('visibilitychange', synlig);
    }
    video.addEventListener('playing', function () {
      if (stannad || ansluter && !hls && !video.src) return;
      ansluter = false; spelade = Date.now(); sistRort = spelade; info.hidden = true; ram.classList.remove('fel', 'ater');
    });
    video.addEventListener('pause', function () { if (!stangd && !ansluter && !stannad) { info.textContent = 'Klicka för att spela'; info.hidden = false; } });
    video.addEventListener('ended', function () { igen('strömmen tog slut'); });
    video.addEventListener('error', function () {
      if (hls || !video.getAttribute('src')) return;                  // hls.js sköter sina egna fel
      if (spelade) igen('mediafel'); else felVisa('Kameran kan inte spelas upp i webbläsaren', 'mediafel ' + (video.error && video.error.code));
    });
    ram.addEventListener('click', function () {
      if (stannad) { stannad = false; ram.classList.remove('stannad'); forsok = 0; startad = Date.now(); info.textContent = 'Ansluter till kameran…'; ansluter = true; anslut(); return; }
      if (video.paused && video.readyState >= 2) { var pp = video.play(); if (pp && pp.catch) pp.catch(function () { /* nekad */ }); }
    });
    function anslut() {
      var min = ++omgang;                                              // ett svar från ett äldre försök räknas inte
      Promise.all([C.api('nedisKameraStream', { id: d.id, type: 'hls' }), laddaHls().catch(function () { return null; })]).then(function (svar) {
        if (stangd || min !== omgang) return;
        var url = svar[0] && svar[0].url, Hls = svar[1];
        if (!url) { if (spelade) { ansluter = false; igen('tomt svar'); } else felVisa('Kameran gav ingen bild', 'tomt svar'); return; }
        if (!spelade) info.textContent = 'Startar bilden…';
        if (Hls && Hls.isSupported()) {
          hls = new Hls({ enableWorker: false, lowLatencyMode: true, backBufferLength: 10 });
          hls.on(Hls.Events.ERROR, function (ev, fd) {
            if (!fd || !fd.fatal || min !== omgang) return;
            var orsak = fd.type + ' / ' + fd.details + (fd.response && fd.response.code != null ? ' (HTTP ' + fd.response.code + ')' : '');
            if (spelade) { ansluter = false; igen(orsak); return; }
            felVisa(fd.type === Hls.ErrorTypes.NETWORK_ERROR ? 'Ingen kontakt med kamerans videoserver. Stäng och prova igen.' : 'Webbläsaren klarar inte kamerans videoformat', orsak);
            slapp();
          });
          hls.loadSource(url);
          hls.attachMedia(video);
        } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
          video.src = url; // Safari spelar HLS själv
        } else felVisa('Webbläsaren kan inte spela upp kamerabild', 'varken MSE eller HLS');
        var p = video.play(); if (p && p.catch) p.catch(function () { /* autoplay nekad: kontrollerna finns */ });
        // Kommer ingen bild på 25 s efter ett avbrott: försök igen med en ny adress
        if (spelade) { clearTimeout(timer); timer = setTimeout(function () { if (ansluter && min === omgang) { ansluter = false; igen('ingen bild på 25 s'); } }, 25000); }
        url = null;
      }, function (e) {
        if (stangd || min !== omgang) return;
        var m = e && e.message || '';
        if (spelade) { ansluter = false; igen(m || 'okänt fel'); return; }
        felVisa(/ikryssad|403/.test(m) ? 'Kameran är inte ikryssad under Inställningar' : /offline|409/.test(m) ? d.name + ' är offline' : 'Kunde inte ansluta: ' + (m || 'okänt fel'), m);
      });
    }
    anslut();
    return { stang: stang, folj: folj };
  }

  /* ---------- Flytta rutorna i egen ordning (Niklas 2026-12-18) ----------
     Mus: dra direkt. Pekskärm: håll fingret still en stund, sedan går rutan att dra.
     Rutan flyttas bara inom sin kategori. Ordningen sparas i webbläsaren (hub:smart:ordning). */
  var drag = null, slapptes = 0, slappRuta = null;
  function sorterbar(g, h) {
    g.addEventListener('pointerdown', function (e) {
      if (e.button > 0 || drag) return;
      var r = e.target.closest('.smh-ruta');
      if (!r || e.target.closest('input, button, .smh-vaxel')) return;
      var rekt = r.getBoundingClientRect();
      var d = { r: r, g: g, h: h, id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: e.clientX - rekt.left, dy: e.clientY - rekt.top, aktiv: false, touch: e.pointerType !== 'mouse' };
      drag = d;
      if (d.touch) d.hall = setTimeout(function () { if (drag === d) borja(d); }, 380);
      document.addEventListener('pointermove', flytta);
      document.addEventListener('pointerup', slapp);
      document.addEventListener('pointercancel', slapp);
    });
    g.addEventListener('touchmove', function (e) { if (drag && drag.aktiv) e.preventDefault(); }, { passive: false });
    g.addEventListener('contextmenu', function (e) { if (drag) e.preventDefault(); });
    // Ett släpp ska inte räknas som ett klick (som annars slår på/av enheten)
    g.addEventListener('click', function (e) { if (Date.now() - slapptes < 350 && slappRuta && slappRuta.contains(e.target)) { e.stopPropagation(); e.preventDefault(); } }, true);
  }
  function borja(d) {
    d.aktiv = true;
    d.g.classList.add('sorterar', 'sorterad');
    d.r.classList.add('drar');
    if (navigator.vibrate && d.touch) try { navigator.vibrate(15); } catch (e) { /* ingen vibration */ }
  }
  function flytta(e) {
    var d = drag;
    if (!d || e.pointerId !== d.id) return;
    if (!d.aktiv) {
      var flytt = Math.abs(e.clientX - d.x0) + Math.abs(e.clientY - d.y0);
      if (d.touch) { if (flytt > 10) avsluta(); return; }
      if (flytt < 6) return;
      borja(d);
    }
    e.preventDefault();
    var under = document.elementFromPoint(e.clientX, e.clientY);
    var mal = under && under.closest('.smh-ruta');
    if (mal && mal !== d.r && mal.parentNode === d.r.parentNode && mal.dataset.grupp === d.r.dataset.grupp) {
      var syskon = Array.prototype.slice.call(d.g.querySelectorAll('.smh-ruta:not(.drar)'));
      var fore = syskon.map(function (x) { return x.getBoundingClientRect(); });
      var hylla = d.r.parentNode, barn = Array.prototype.slice.call(hylla.children);
      hylla.insertBefore(d.r, barn.indexOf(mal) > barn.indexOf(d.r) ? mal.nextSibling : mal);
      // Mjuk glidning för rutorna som fick flytta på sig
      syskon.forEach(function (x, i) {
        var ny = x.getBoundingClientRect(), ddx = fore[i].left - ny.left, ddy = fore[i].top - ny.top;
        if (!ddx && !ddy) return;
        x.style.transition = 'none';
        x.style.transform = 'translate(' + ddx + 'px,' + ddy + 'px)';
        requestAnimationFrame(function () { x.style.transition = ''; x.style.transform = ''; });
      });
    }
    d.r.style.transform = '';
    var rekt = d.r.getBoundingClientRect();
    d.r.style.transform = 'translate(' + (e.clientX - d.dx - rekt.left) + 'px,' + (e.clientY - d.dy - rekt.top) + 'px) scale(1.04)';
  }
  function avsluta() {
    var d = drag;
    if (!d) return;
    clearTimeout(d.hall);
    document.removeEventListener('pointermove', flytta);
    document.removeEventListener('pointerup', slapp);
    document.removeEventListener('pointercancel', slapp);
    drag = null;
    return d;
  }
  function slapp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = avsluta();
    if (!d.aktiv) return;
    slapptes = Date.now(); slappRuta = d.r;
    d.r.classList.remove('drar');
    d.r.style.transform = '';
    d.g.classList.remove('sorterar');
    // Spara: rutorna i den nya ordningen först, sedan övriga kända enheter i sin gamla ordning
    var ids = Array.prototype.map.call(d.g.querySelectorAll('.smh-ruta'), function (x) { return x.dataset.id; }).filter(Boolean);
    if (d.g._sparaOrdning) { d.g._sparaOrdning(ids); return; }   // Favoriter har sin egen ordning
    ordlista = ids.concat(ordlista.filter(function (id) { return ids.indexOf(id) === -1; })).slice(0, 300);
    try { localStorage.setItem(ORDN_NYCKEL, JSON.stringify(ordlista)); } catch (x) { /* fullt minne */ }
    if (d.ritaSen) rita();
  }

  /** Ligger fingret på ett reglage eller en ruta som flyttas i kortet? Då ritas det inte om. */
  function upptaget(h) {
    var aktiv = document.activeElement;
    if (aktiv && aktiv.classList && aktiv.classList.contains('smh-reglage') && h.contains(aktiv)) return true;
    if (drag && h.contains(drag.r)) { drag.ritaSen = true; return true; }
    return false;
  }
  /** Enheter av alla sorter i den visning kortet har. Bollar och reglage är för det man styr, resten ligger som rutor under, så att inget försvinner.
      fav: egen ordning utan kategorier, fav(ids) sparar den när man drar i rutorna. */
  function visaEnheter(h, boll, lista, maxW, fav) {
    var alt = visning(h), rest = lista;
    if (alt === 'lista') { h.appendChild(enhetsLista(lista, h.clientWidth < 640)); return; }
    if (alt === 'bollar' || alt === 'stora reglage' || alt === 'små reglage') {
      var somBoll = function (d) { var t = typ(d); return t === 'lampa' || t === 'uttag' || alt === 'bollar' && (t === 'hogtalare' || t === 'varme' && pa(d) != null); };
      var styrs = lista.filter(somBoll);
      rest = lista.filter(function (d) { return !somBoll(d); });
      if (styrs.length) { if (alt === 'bollar') bollrutan(h, boll, styrs); else h.appendChild(reglage(styrs, alt === 'stora reglage')); }
      else if (boll) boll.remove();
    }
    if (rest.length) h.appendChild(rutnat(h, rest, maxW, fav, rest === lista));
  }
  function rutnat(h, visa, maxW, fav, flyttbar) {
    var g = el('div', 'smh-rutor' + (h.dataset.framme ? ' klar' : '')), forraT = null, del = g;
    h.dataset.framme = '1';                                        // rutorna tonas in första gången, inte vid varje uppdatering
    // Kategorier efter typ (Niklas 2026-12-18); rubrik bara när flera kategorier visas
    var flera = !fav && visa.some(function (d) { return typ(d) !== typ(visa[0]); });
    visa.forEach(function (d) {
      var t = typ(d);
      if (flera && t !== forraT) {
        // Varje kategori för sig, så att små kategorier kan ligga bredvid varandra i breda nya kort (kortny.css). Annars ett enda rutnät som förut.
        var antal = visa.filter(function (x) { return typ(x) === t; }).length, rub = el('div', 'smh-grupp-rub');
        del = el('div', 'smh-grupp' + (antal < 5 ? ' n' + antal : '')); g.appendChild(del);
        rub.appendChild(ikon(IKON[t]));
        rub.appendChild(el('span', null, GRUPPNAMN[t]));
        rub.appendChild(el('small', null, String(antal)));
        del.appendChild(rub);
      }
      forraT = t;
      var r = ruta(d, maxW);
      if (fav) r.dataset.grupp = 'favorit';                        // alla går att byta plats med alla
      del.appendChild(r);
    });
    if (flyttbar) { if (fav) g._sparaOrdning = fav; sorterbar(g, h); }
    return g;
  }
  function storstaW(lista) { return Math.max.apply(null, [1].concat(lista.map(function (d) { return wNu(d) || 0; }))); }
  function kanStyras(d) { return d.hogtalare ? HubHogtalare.styrbar(d) : styrbar(d); }

  function ritaEnheter(h) {
    if (!h || upptaget(h)) return;
    var boll = gamlaBollar(h);
    if (!data) { h.appendChild(el('p', 'muted', fel || 'Hämtar enheterna…')); return; }
    var lista = allt();
    var huv = el('div', 'smh-enh-huv');
    var sum = el('div', 'smh-info');
    var styrs = lista.filter(kanStyras).length;
    [[lista.filter(function (d) { return d.online && pa(d); }).length, 'på'], [lista.filter(function (d) { return !d.online; }).length, 'offline'], [styrs, 'styrbara']].forEach(function (x) {
      var c = el('div', 'smh-info-del'); c.appendChild(el('b', null, String(x[0]))); c.appendChild(el('span', null, x[1])); sum.appendChild(c);
    });
    huv.appendChild(sum);
    var seg = el('div', 'seg smh-filter');
    if (filter !== 'alla' && !lista.some(function (d) { return typ(d) === filter; })) filter = 'alla';
    FILTER.forEach(function (f) {
      var antal = f[0] === 'alla' ? lista.length : lista.filter(function (d) { return typ(d) === f[0]; }).length;
      if (!antal && f[0] !== 'alla') return;
      var b = el('button', f[0] === filter ? 'active' : null, f[1] + ' ' + antal); b.type = 'button';
      b.addEventListener('click', function () { filter = f[0]; nyOmgang(); ritaEnheter(h); if (window.HubKort) HubKort.layout('smart'); });
      seg.appendChild(b);
    });
    huv.appendChild(seg);
    h.insertBefore(huv, boll);
    visaEnheter(h, boll, lista.filter(function (d) { return filter === 'alla' || typ(d) === filter; }), storstaW(lista));
    h.appendChild(el('p', 'muted small', visning(h) !== 'rutor' ? (!agareNu ? 'Bara ägaren kan slå på och av. ' : '') + 'Byt visning i kugghjulet. Uppdaterat ' + klock(data.t) + '.' :
      (!agareNu ? 'Bara ägaren kan slå på och av. ' : styrs ? 'Använd reglagen för att slå på och av. ' : 'Välj under Inställningar vilka enheter som syns och vilka som får slås på och av. ') +
      'Dra en ruta för att flytta den inom sin kategori (håll in fingret på mobil). Uppdaterat ' + klock(data.t) + '.'));
    feltext(h);
  }

  /* ---------- Ett kort per kategori (Niklas 2027-01-02). Kameror, Brandvarnare och Högtalare har redan egna kort. ----------
     Ett kort utan enheter visas inte. I appen finns Lampor och Stickproppar redan som appens egna kort (appen.js). */
  var KATEGORIER = { lampor: 'lampa', uttag: 'uttag', varme: 'varme', sensorer: 'sensor', ovrigt: 'ovrigt' };
  function kortinfo(h, text) { var i = h.closest('.kort').querySelector('.kort-info small'); if (i && i.textContent !== text) i.textContent = text; }
  function ritaKategori(id) {
    var h = kort('smart', id), t = KATEGORIER[id];
    if (!h || upptaget(h)) return;
    var l = allt().filter(function (d) { return typ(d) === t; }), k = h.closest('.kort'), dold = !!data && !l.length;
    if (k.hasAttribute('data-dold') !== dold) k.toggleAttribute('data-dold', dold);
    var boll = gamlaBollar(h);
    if (!data) { h.appendChild(el('p', 'muted', fel || 'Hämtar enheterna…')); return; }
    if (dold) return;
    var borta = l.filter(function (d) { return !d.online; }).length, igang = l.filter(function (d) { return d.online && pa(d); }).length, w = summan(l, wNu);
    kortinfo(h, (l.some(function (d) { return pa(d) != null; }) ? igang + ' av ' + l.length + (t === 'lampa' ? ' tända' : ' på') + (w ? ', ' + wText(w) : '') : String(l.length)) + (borta ? ', ' + borta + ' offline' : ''));
    if (t === 'lampa' && window.HubTema) HubTema.krans(h, igang / l.length);
    visaEnheter(h, boll, l, storstaW(l));
    if (!agareNu && (t === 'lampa' || t === 'uttag')) h.appendChild(el('p', 'muted small', 'Bara ägaren kan slå på och av.'));
    feltext(h);
  }

  /* ---------- Favoriter: det man själv valt, av alla sorter (Niklas 2027-01-02). Valet ligger i favoriter.js ---------- */
  function favoriter() {
    var l = allt();
    return HubFavoriter.ids().map(function (id) { return l.filter(function (d) { return d.id === id; })[0]; }).filter(Boolean);
  }
  function valjFavoriter() {
    HubFavoriter.valj(function () {
      var l = allt();
      return Object.keys(ORDNING).map(function (t) { return { namn: GRUPPNAMN[t], ikon: IKON[t], enheter: l.filter(function (d) { return typ(d) === t; }) }; }).filter(function (g) { return g.enheter.length; });
    });
  }
  function ritaFavoriter() {
    var h = kort('smart', 'favoriter');
    if (!h) return;
    HubFavoriter.farska(C, rita);
    if (upptaget(h)) return;
    var boll = gamlaBollar(h);
    if (!data) { h.appendChild(el('p', 'muted', fel || 'Hämtar enheterna…')); return; }
    var l = favoriter(), b = el('button', 'knapp fav-valj', l.length ? 'Ändra favoriter' : 'Välj favoriter');
    b.type = 'button'; b.addEventListener('click', valjFavoriter);
    if (!l.length) { if (boll) boll.remove(); h.append(el('p', 'muted', HubFavoriter.ids().length ? 'Dina favoriter svarar inte just nu.' : 'Välj det du använder mest: lampor, stickproppar, kameror, högtalare eller sensorer.'), b); feltext(h); return; }
    visaEnheter(h, boll, l, storstaW(l), function (ids) {
      // Favoriter som inte syns just nu, till exempel en högtalare innan plattan svarat, behåller sin plats
      var i = 0; HubFavoriter.satt(HubFavoriter.ids().map(function (id) { return ids.indexOf(id) < 0 ? id : ids[i++]; }));
    });
    h.appendChild(b);
    feltext(h);
  }
  /** Ska plattan läsa av högtalarna? Bara när någon ser dem: i Enheter, eller som favorit. */
  function visarHogtalare() {
    var e = HubKort.visad('smart', 'enheter'), f = HubKort.visad('smart', 'favoriter');
    return !!(e && !e.hidden || f && !f.hidden && HubFavoriter.ids().some(function (id) { return id.indexOf('hogtalare:') === 0; }));
  }

  /* ---------- Kortet Kameror: egna kameror i Smart Life (Niklas 2026-12-25: eget kort, inte bland enheterna).
     Finns på fliken Kameror och på Smarta hem. Kameror från andra ställen, t.ex. Bagghusbron, ligger i kortet webbkam (webbkam.js). ---------- */
  var karuseller = {};   // en per kort, båda kan visas på Översikt
  function kaninRuta() {
    var par = kaninKameror(); if (!par) return null;
    var r = el('div', 'smh-ruta typ-kamera smh-kaninruta'), topp = el('div', 'smh-ruta-topp');
    var f = el('div', 'smh-kambild klickbar'); f.title = 'Visa båda kamerorna'; f.dataset.vaxer = 'kam:kanin';
    par.forEach(function (d) { var b = hamtaBild(d), img; if (b && b.url) { img = el('img'); img.src = b.url; img.alt = 'Senaste bilden från ' + d.name; f.appendChild(img); } else f.appendChild(el('span')); });
    f.addEventListener('click', function (e) { e.stopPropagation(); visaKanin(); });
    var n = el('div', 'smh-ruta-namn'); n.append(el('span', 'smh-namn', 'Bunny tracker'), el('span', 'smh-under', 'Följer kaninen mellan hagarna'));
    topp.append(ikon('kamera'), n);
    var k = el('button', 'smh-kamera-knapp'); k.type = 'button'; k.append(ikon('spela'), el('span', null, 'Visa båda'));
    k.addEventListener('click', function (e) { e.stopPropagation(); visaKanin(); });
    r.classList.add('med-bild'); r.append(f, topp, k);
    return r;
  }
  function ritaKameror(h) {
    if (!h) return;
    var hem = h.closest('.kort').dataset.hem, karusell = karuseller[hem];
    if (drag && h.contains(drag.r)) { drag.ritaSen = true; return; }
    var lista = enheter().filter(function (d) { return typ(d) === 'kamera'; });
    var alt = valdVy(h), kar = data && lista.length && window.HubKarusell && (alt === 'karusell' || (!alt && hem === 'kameror'));
    var kanin = lista.length ? kaninRuta() : null;                 // först överallt (Niklas 2026-12-31: "som startkamera på alla ställen")
    var info = agareNu ? 'Stillbilden skickas av plattan eller telefonen när kamerakortet syns där. Visa bild ger livebilden.' : (serKameror ? 'Visa bild ger livebilden.' : 'Bara Niklas och Jessi kan se bilderna.');
    if (kar) {
      if (!karusell) karusell = karuseller[hem] = HubKarusell.skapa('Kameror hemma', function () { /* inget att hämta */ });
      // Karusellen ligger kvar i sidan när värdena uppdateras, så att den inte tappar fokus eller hoppar
      if (karusell.el.parentNode !== h) h.replaceChildren(karusell.el);
      else while (karusell.el.nextSibling) karusell.el.nextSibling.remove();
      karusell.uppdatera((kanin ? [{ id: 'kanintracker', namn: 'Bunny tracker', el: kanin }] : []).concat(lista.map(function (d) { return { id: d.id, namn: d.name, el: ruta(d, 1) }; })));
      h.appendChild(el('p', 'muted small', info)); feltext(h);
      return;
    }
    h.replaceChildren();
    if (!data) { h.appendChild(el('p', 'muted', fel || 'Hämtar kamerorna…')); return; }
    if (!lista.length) { h.appendChild(el('p', 'muted', 'Inga kameror att visa. Välj vilka som syns under Inställningar.')); feltext(h); return; }
    if (alt === 'lista') { if (kanin) h.appendChild(kanin.querySelector('button')); h.appendChild(enhetsLista(lista, true)); feltext(h); return; }
    var g = el('div', 'smh-rutor' + (hem === 'kameror' ? ' breda' : ''));
    if (kanin) g.appendChild(kanin);
    lista.forEach(function (d) { g.appendChild(ruta(d, 1)); });
    sorterbar(g, h);
    h.appendChild(g);
    h.appendChild(el('p', 'muted small', info));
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
    var alt = valdVy(h);
    if (alt && alt !== 'staplar' && window.HubVisning) {
      var sorterade = matta.slice().sort(function (a, b) { return b[falt] - a[falt]; });
      if (alt === 'tabell') {
        var t = el('table', 'smh-tabell'), hr = el('tr');
        ['Enhet', 'kWh', 'Andel', 'Nu'].forEach(function (x) { hr.appendChild(el('th', null, x)); }); t.appendChild(hr);
        sorterade.forEach(function (d) {
          var tr = el('tr'); tr.appendChild(el('td', null, d.name)); tr.appendChild(el('td', 'num', kwh(d[falt])));
          tr.appendChild(el('td', 'num', summa ? Math.round(d[falt] / summa * 100) + ' %' : '')); tr.appendChild(el('td', 'num', wNu(d) ? tal(wNu(d), 0) + ' W' : ''));
          t.appendChild(tr);
        });
        var tr2 = el('tr', 'summa'); tr2.appendChild(el('td', null, 'Totalt')); tr2.appendChild(el('td', 'num', kwh(summa))); tr2.appendChild(el('td')); tr2.appendChild(el('td')); t.appendChild(tr2);
        var w2 = el('div', 'table-wrap'); w2.appendChild(t); h.appendChild(w2); return;
      }
      var m = { varde: kwh(summa), under: (falt === 'monthKwh' ? 'denna månad' : 'idag') + ' · ' + matta.length + ' enheter med mätning',
        delar: sorterade.slice(0, 8).map(function (d, i) { return { namn: d.name, v: d[falt], text: kwh(d[falt]), cls: 'f' + (i % 6) }; }),
        rader: sorterade.slice(0, 5).map(function (d, i) { return { cls: i === 0 ? 'ins-varning' : '', tagg: i === 0 ? 'Mest' : String(i + 1), text: d.name + ': ' + kwh(d[falt]), detalj: summa ? Math.round(d[falt] / summa * 100) + ' % av allt' + (wNu(d) ? ' · drar ' + tal(wNu(d), 0) + ' W nu' : '') : '' }; }) };
      if (HubVisning.rita(h, m, alt)) return;
    }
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
    var alt = valdVy(h);
    if (alt === 'nyckeltal') {
      var k = el('div', 'kpi ovs-kpi');
      k.appendChild(el('div', 'kpi-v ' + (larm.length ? 'lv-exp' : off.length || lagt.length ? '' : 'c-battery'), larm.length ? 'LARM' : off.length || lagt.length ? String(off.length + lagt.length) : 'OK'));
      k.appendChild(el('div', 'kpi-s', larm.length ? larm.map(function (d) { return d.name; }).join(', ') : b.length + ' brandvarnare' + (off.length ? ' · ' + off.length + ' offline' : '') + (lagt.length ? ' · ' + lagt.length + ' lågt batteri' : '')));
      h.appendChild(k); return;
    }
    if (alt === 'rutor') {
      var gr = el('div', 'smh-brand-rutor');
      b.forEach(function (d) {
        var bat = brandBatteri(d), l = d.online && brandLarm(d);
        var r = el('div', 'smh-brand-ruta' + (l ? ' larm' : !d.online ? ' offline' : bat && bat.lag ? ' varning' : ' ok'));
        r.appendChild(ikon('brand'));
        r.appendChild(el('span', 'smh-namn', d.name));
        r.appendChild(el('span', 'smh-under', l ? 'RÖK' : !d.online ? 'Offline' : bat ? 'Batteri ' + bat.text : 'OK'));
        gr.appendChild(r);
      });
      h.appendChild(gr); return;
    }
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

  function ritaDagManad(dag, manad) {
    ritaForbrukning(dag, 'todayKwh', 'Räknas från effekten var femte minut sedan midnatt.');
    ritaForbrukning(manad, 'monthKwh', 'Avslutade dagar ur arket nedis_dag plus idag.');
  }
  /** Samma förbrukning visas på fliken El */
  function ritaEl() { ritaDagManad(kort('el', 'smdag'), kort('el', 'smmanad')); }

  function ritaFlik() {
    ritaFavoriter();
    ritaEnheter(kort('smart', 'enheter'));
    Object.keys(KATEGORIER).forEach(ritaKategori);
    ritaKameror(kort('smart', 'kameror'));
    ritaBrand(kort('smart', 'brand'));
    ritaDagManad(kort('smart', 'dag'), kort('smart', 'manad'));
  }
  function feltext(h) {
    if (!fel) return;
    var t = /inte inloggad|NEDIS_AUTH|logga in/i.test(fel) ? 'Smart Life är inte inloggat. Kör nedisLoggaIn() i skripteditorn.' : fel;
    h.appendChild(el('p', 'smh-fel', t));
  }

  /* ---------- Inställningar: vilka enheter som får styras ---------- */
  function installningar() {
    if (!data) return;
    var valda = {}, dolda = {}, kameror = {};
    data.enheter.forEach(function (d) { if (d.controllable) valda[d.id] = true; if (d.hidden) dolda[d.id] = true; if (d.cameraAllowed) kameror[d.id] = true; });
    var foreV = JSON.stringify(Object.keys(valda).sort()), foreD = JSON.stringify(Object.keys(dolda).sort()), foreK = JSON.stringify(Object.keys(kameror).sort());
    var bg = el('div', 'kp-bg'), ruta = el('div', 'kp smh-kp');
    ruta.setAttribute('role', 'dialog'); ruta.setAttribute('aria-label', 'Inställningar för smarta hem');
    var huv = el('div', 'kp-huv'); huv.appendChild(el('b', null, 'Inställningar för smarta hem'));
    var x = el('button', 'kp-stang', '×'); x.type = 'button'; x.setAttribute('aria-label', 'Stäng'); huv.appendChild(x);
    ruta.appendChild(huv);
    ruta.appendChild(el('p', 'muted small', 'Visa: om enheten syns på fliken och översikten. Styr: om den kan slås på och av med ett klick. Bild: om kamerans livebild får visas. Stickproppar och brytare kan sitta på frysarna eller värmen: de kan bara slås av och på, och att stänga av kräver alltid två klick.'));
    var namn = GRUPPNAMN;
    var alla = data.enheter.slice().sort(function (a, b) { return (ORDNING[typ(a)] - ORDNING[typ(b)]) || a.name.localeCompare(b.name, 'sv'); });
    var sok = el('input', 'kp-rub smh-kp-sok'); sok.type = 'search'; sok.placeholder = 'Sök enhet…';
    ruta.appendChild(sok);
    var rader = [];
    ['lampa', 'uttag', 'varme', 'kamera', 'brand', 'sensor', 'ovrigt'].forEach(function (t) {
      var grupp = alla.filter(function (d) { return typ(d) === t; });
      if (!grupp.length) return;
      var rub = el('div', 'smh-kp-rub smh-kp-kol');
      rub.appendChild(el('span', null, namn[t]));
      rub.appendChild(el('span', 'smh-kp-kolrub', 'Visa'));
      rub.appendChild(el('span', 'smh-kp-kolrub', t === 'kamera' ? 'Bild' : 'Styr'));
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
        } else if (t === 'kamera' && d.camera) {
          var ck = el('input'); ck.type = 'checkbox'; ck.checked = !!kameror[d.id]; ck.setAttribute('aria-label', 'Visa bild från ' + d.name);
          ck.addEventListener('change', function () { if (ck.checked) kameror[d.id] = true; else delete kameror[d.id]; });
          rad.appendChild(ck);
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
      var kk = Object.keys(kameror);
      if (JSON.stringify(kk.slice().sort()) !== foreK) jobb.push(C.api('nedisSattKameror', { ids: kk }));
      Promise.all(jobb).then(function () {
        data.enheter.forEach(function (d) { d.controllable = !!valda[d.id]; d.hidden = !!dolda[d.id]; if (d.camera) d.cameraAllowed = !!kameror[d.id]; });
        try { localStorage.setItem(NYCKEL, JSON.stringify(data)); } catch (e) { /* fullt */ }
        stang(); hamtaSnart(); rita();
      }, function (e) { spara.disabled = false; status.textContent = 'Kunde inte spara: ' + (e && e.message || 'okänt fel'); });
    });
    bg.appendChild(ruta);
    document.body.appendChild(bg);
    sok.focus();
  }

  /* ---------- Förbrukningen längst till höger i kortet på Översikt (Niklas 2027-01-01) ----------
     Syns bara när bollarna eller reglagen ändå får plats på bredden. Delen ligger utanför flödet och gör aldrig kortet högre:
     enheterna visas så långt höjden räcker. */
  var sidoVakt = null;
  function sidoLage(h) { h.classList.toggle('med-forb', h.clientWidth >= Number(h.dataset.forb || 1e6)); }
  /** Plats för delen, eller inte. Anropas före ritningen, så att innehållet vet hur brett det får bli. */
  function sidoPlats(h, pa, antal) {
    h.dataset.forb = pa ? Math.max(900, Math.min(1240, antal * 128 + 340)) : 1e6;
    sidoLage(h);
    if (!sidoVakt && window.ResizeObserver) sidoVakt = new ResizeObserver(function (l) { l.forEach(function (x) { sidoLage(x.target); }); });
    if (sidoVakt) sidoVakt.observe(h);
  }
  function sidoForbrukning(h, matta) {
    function summa(f) { return matta.reduce(function (s, d) { return s + (f(d) || 0); }, 0); }
    function idag(d) { return d.todayKwh; }
    var w = summa(wNu), r = el('aside', 'smh-forb'), topp = el('div', 'smh-forb-topp'), nu = el('b', null, tal(w, w < 10 ? 1 : 0) + ' W');
    r._utanHojd = true; r.setAttribute('aria-label', 'Förbrukning');
    topp.append(nu, el('span', null, 'drar just nu'));
    r.appendChild(topp);
    var t = [];
    if (matta.some(function (d) { return typeof d.todayKwh === 'number'; })) t.push(kwh(summa(idag)) + ' idag');
    if (matta.some(function (d) { return typeof d.monthKwh === 'number'; })) t.push(kwh(summa(function (d) { return d.monthKwh; })) + ' denna månad');
    if (t.length) r.appendChild(el('div', 'smh-forb-under', t.join(' · ')));
    var l = matta.filter(idag).sort(function (a, b) { return b.todayKwh - a.todayKwh; });
    if (l.length) {
      var ul = el('ul', 'smh-forb-lista');
      l.forEach(function (d) {
        var li = el('li'), rad = el('div', 'smh-stapel-topp'), bar = el('div', 'smh-stapel'), fyll = el('div', 'smh-stapel-fyll' + (wNu(d) ? ' aktiv' : ''));
        rad.append(el('span', 'smh-namn', d.name), el('span', 'smh-varde', kwh(d.todayKwh)));
        fyll.style.width = Math.max(1.5, d.todayKwh / l[0].todayKwh * 100) + '%';
        bar.appendChild(fyll); li.append(rad, bar); ul.appendChild(li);
      });
      r.appendChild(ul);
    }
    h.appendChild(r);
  }

  /* ---------- Översiktens kort (följer samma styrval) ---------- */
  function ritaOversikt() {
    var h = kort('now', 'smart'); if (!h) return;
    var boll = gamlaBollar(h);
    if (!data) { h.appendChild(el('p', 'muted', fel || 'Hämtar enheterna…')); return; }
    var lista = enheter();
    var lampor = lista.filter(function (d) { return typ(d) === 'lampa'; });
    var tanda = lampor.filter(function (d) { return d.online && pa(d); });
    if (lampor.length) HubTema.krans(h, tanda.length / lampor.length);
    var off = lista.filter(function (d) { return !d.online; });
    var alt = valdVy(h), matta = lista.filter(function (d) { return effekt(d) != null; }), forb = matta.length > 0 && alt !== 'nyckeltal';
    if (alt === 'bollar' || alt === 'stora reglage' || alt === 'små reglage') {
      var val = lista.filter(function (d) { return styrbar(d); });
      if (!val.length) val = lista.filter(function (d) { var t = typ(d); return (t === 'lampa' || t === 'uttag') && d.online; });
      sidoPlats(h, forb, alt === 'bollar' ? val.length : 0);
      if (alt === 'bollar') bollar(h, boll, val); else h.appendChild(reglage(val, alt === 'stora reglage'));
      if (forb) sidoForbrukning(h, matta);
      feltext(h); return;
    }
    sidoPlats(h, forb, 0);
    if (alt === 'lista') { h.appendChild(enhetsLista(lista.filter(function (d) { return typ(d) !== 'brand'; }), h.clientWidth - (h.classList.contains('med-forb') ? 340 : 0) < 640)); if (forb) sidoForbrukning(h, matta); feltext(h); return; }
    if (alt === 'nyckeltal') {
      var wSum = lista.reduce(function (s2, d) { return s2 + (wNu(d) || 0); }, 0);
      var tre = el('div', 'smh-tre');
      [[tanda.length + ' av ' + lampor.length, 'lampor tända'], [tal(wSum, 0) + ' W', 'drar just nu'], [String(off.length), 'offline']].forEach(function (x) {
        var c = el('div', 'smh-tre-del'); c.appendChild(el('b', null, x[0])); c.appendChild(el('span', null, x[1])); tre.appendChild(c);
      });
      h.appendChild(tre); return;
    }
    var k = el('div', 'kpi ovs-kpi');
    k.appendChild(el('div', 'kpi-v', tanda.length + ' av ' + lampor.length));
    k.appendChild(el('div', 'kpi-s', 'lampor tända' + (off.length ? ' · ' + off.length + ' enheter offline' : ' · alla enheter online')));
    h.appendChild(k);
    if (storlek(h) === 'liten') return;
    var styrbara = lista.filter(function (d) { return styrbar(d); });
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
    if (matta.length) {
      var w = matta.reduce(function (s, d) { return s + (wNu(d) || 0); }, 0);
      var idag = matta.reduce(function (s, d) { return s + (d.todayKwh || 0); }, 0);
      var li = el('li', 'smh-rad smh-rad-nu'); li.appendChild(el('div', 'smh-namn', 'Mätta enheter drar nu'));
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
    if (forb) sidoForbrukning(h, matta);
    feltext(h);
  }

  var vy = null;
  function rita() {
    nyOmgang();
    try { ritaOversikt(); ritaFlik(); ritaEl(); ritaKameror(kort('kameror', 'egna')); } catch (e) { console.warn('Smarta hem:', e); }
    if (window.HubKort && vy) HubKort.layout(vy);
    if (window.HubAppen) HubAppen.smart(APP);
  }
  /* Till Androidappens egen del på Smarta hem (appen.js) */
  var APP = {
    enheter: function () { return data ? enheter() : null; }, fel: function () { return fel; }, typ: typ, pa: pa, ljus: ljus, procent: procent, watt: wNu, styrbar: styrbar,
    vantar: function (d) { return !!vantar[d.id]; }, bekraftas: function (d) { return !!bekrafta[d.id]; }, klick: klick, dimma: dimma, visaKamera: visaKamera, kaninKameror: kaninKameror, visaKanin: visaKanin,
    bild: function (d) { var b = hamtaBild(d); return b && { url: b.url, nar: b.at ? sedanText(typeof b.at === 'number' ? b.at : Date.parse(b.at)) : '' }; }
  };

  /* Bollarna får både Smart Lifes enheter och högtalarna: varje fråga går till den som äger enheten */
  var BOLLAR = {};
  Object.keys(APP).forEach(function (k) { BOLLAR[k] = function (d, x) { return d && d.hogtalare ? HubHogtalare.api[k](d, x) : APP[k](d, x); }; });
  ['under', 'spelar', 'gor'].forEach(function (k) { BOLLAR[k] = function (d) { return HubHogtalare.api[k](d); }; });
  BOLLAR.procent = function (l) { return l.min == null ? l.v : procent(l); };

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
  /* ---------- Samlad info bakom kortens ikon (kortinfo.js) ---------- */
  function infoKalla() { return HubKortInfo.kalla('Smart Life', data && data.t, fel); }
  function elNu() { var s = C && C.currentSlot(C.prices()); return s ? s.p : null; }
  function mest(lista, f, visa, antal) { return lista.filter(f).sort(function (a, b) { return f(b) - f(a); }).slice(0, antal).map(function (d) { return [d.name, visa(f(d))]; }); }
  function summan(lista, f) { return lista.reduce(function (s, d) { return s + (f(d) || 0); }, 0); }
  function wText(w) { return tal(w, w < 10 ? 1 : 0) + ' W'; }
  function dagsKwh(d) { return d.todayKwh; }
  function manadsKwh(d) { return d.monthKwh; }
  function namnen(l) { return l.slice(0, 4).map(function (d) { return d.name; }).join(', ') + (l.length > 4 ? ' och ' + (l.length - 4) + ' till' : ''); }
  /** sorter: bara de typerna (kategorikorten och appens kort), annars allt. medAllt: även luftmätarna och högtalarna. egna: en färdig lista (Favoriter). */
  function infoEnheter(sorter, medAllt, egna) {
    if (!data) return { kallor: [infoKalla()] };
    var l = egna || (medAllt ? allt() : enheter()).filter(function (d) { return !sorter || sorter.indexOf(typ(d)) >= 0; }), uppe = l.filter(function (d) { return d.online; }), borta = l.filter(function (d) { return !d.online; });
    var igang = uppe.filter(pa), matta = l.filter(function (d) { return effekt(d) != null; }), w = summan(matta, wNu), pris = elNu(), rader = [];
    Object.keys(GRUPPNAMN).forEach(function (t) {
      var g = l.filter(function (d) { return typ(d) === t; }), on = g.filter(function (d) { return d.online; }), p = on.filter(pa).length, larm = on.filter(brandLarm).length;
      if (!g.length || sorter && sorter.length === 1) return;
      if (t === 'brand') rader.push([GRUPPNAMN[t], larm ? 'Larm i ' + larm : on.length + ' av ' + g.length + ' uppkopplade, inget larm', larm ? 'fel' : on.length < g.length ? 'obs' : 'bra']);
      else if (g.some(function (d) { return pa(d) != null; })) rader.push([GRUPPNAMN[t], p + ' av ' + g.length + (t === 'lampa' ? ' tända' : ' på')]);
      else rader.push([GRUPPNAMN[t], on.length + ' av ' + g.length + ' uppkopplade']);
    });
    if (borta.length) rader.push(['Svarar inte', namnen(borta), 'obs']);
    if (matta.length) {
      var mw = mest(matta, wNu, wText, 1)[0], i = summan(l, dagsKwh), m = summan(l, manadsKwh);
      if (mw) rader.push(['Drar mest nu', mw.join(', ')]);
      if (w && pris != null) rader.push(['Kostar just nu', C.kr(w / 1000 * pris) + ' i timmen']);
      if (i) rader.push(['Förbrukat i dag', kwh(i)]);
      if (m) rader.push(['Förbrukat denna månad', kwh(m)]);
      rader.push(['Mäter sin el', matta.length + ' av ' + l.length + ' enheter']);
    }
    if (agareNu) rader.push(['Går att styra härifrån', String(l.filter(kanStyras).length)]);
    return {
      tal: [[uppe.length + ' av ' + l.length, 'uppkopplade', borta.length ? 'obs' : ''], [String(igang.length), 'igång']].concat(matta.length ? [[wText(w), 'drar just nu']] : []),
      rader: rader, kallor: [infoKalla(), medAllt && window.HubLuft && l.some(function (d) { return d.airthings; }) ? HubLuft.kalla() : null, medAllt && l.some(function (d) { return d.hogtalare; }) ? HubHogtalare.kalla() : null]
    };
  }
  function infoEl(manad) {
    if (!data) return { kallor: [infoKalla()] };
    var f = manad ? manadsKwh : dagsKwh, l = enheter().filter(function (d) { return f(d) > 0; }), s = summan(l, f), nu = new Date().toLocaleDateString('sv-SE'), k = 0, kr = 0;
    C.dailyRows().forEach(function (r) { if (r.kwh && r.cost != null && (manad ? r.date.slice(0, 7) === nu.slice(0, 7) : r.date === nu)) { k += r.kwh; kr += r.cost; } });
    return {
      tal: [[kwh(s), manad ? 'denna månad' : 'i dag']].concat(k && s ? [['ca ' + C.nf(0).format(s * kr / k) + ' kr', 'med ert snittpris']] : [], [[wText(summan(enheter(), wNu)), 'drar just nu']]),
      rader: mest(l, f, function (v) { return kwh(v) + (s ? ', ' + tal(v / s * 100, 0) + ' %' : ''); }, 5).concat(s && s < k ? [['Andel av gårdens köpta el', tal(s / k * 100, 0) + ' %']] : [], [['Enheter som mäter', String(enheter().filter(function (d) { return effekt(d) != null; }).length)]]),
      kallor: [infoKalla()]
    };
  }
  function infoKameror() {
    if (!data) return { kallor: [infoKalla()] };
    var l = enheter().filter(function (d) { return typ(d) === 'kamera'; }), uppe = l.filter(function (d) { return d.online; }).length;
    return {
      tal: [[uppe + ' av ' + l.length, 'uppkopplade', uppe < l.length ? 'obs' : '']],
      rader: l.map(function (d) { var b = bilder[d.id]; return [d.name, !d.online ? 'Svarar inte' : b && b.url && b.at ? 'Bild ' + sedanText(typeof b.at === 'number' ? b.at : Date.parse(b.at)) : 'Uppkopplad', d.online ? 'bra' : 'obs']; }),
      kallor: [infoKalla()]
    };
  }
  function infoBrand() {
    if (!data) return { kallor: [infoKalla()] };
    var l = enheter().filter(brand), uppe = l.filter(function (d) { return d.online; }), larm = uppe.filter(brandLarm).length;
    return {
      tal: [[larm ? String(larm) : 'Inget', 'larm just nu', larm ? 'fel' : 'bra'], [uppe.length + ' av ' + l.length, 'uppkopplade', uppe.length < l.length ? 'obs' : '']],
      rader: l.map(function (d) { var b = brandBatteri(d); return [d.name, !d.online ? 'Svarar inte' : brandLarm(d) ? 'Larm' : b ? 'Batteri ' + b.text.toLowerCase() : 'OK', !d.online ? 'obs' : brandLarm(d) ? 'fel' : b && b.lag ? 'obs' : 'bra']; }),
      kallor: [infoKalla()]
    };
  }
  HubKortInfo.reg(['now.smart'], function () { return infoEnheter(); });
  HubKortInfo.reg(['smart.enheter'], function () { return infoEnheter(null, true); });
  Object.keys(KATEGORIER).forEach(function (id) { HubKortInfo.reg(['smart.' + id], function () { return infoEnheter([KATEGORIER[id]], true); }); });
  HubKortInfo.reg(['smart.favoriter'], function () { return infoEnheter(null, true, favoriter()); });
  HubKortInfo.reg(['smart.ap-lampor'], function () { return infoEnheter(['lampa']); });
  HubKortInfo.reg(['smart.ap-uttag'], function () { return infoEnheter(['uttag']); });
  HubKortInfo.reg(['smart.dag', 'el.smdag', 'smart.ap-forbruk'], function () { return infoEl(false); });
  HubKortInfo.reg(['smart.manad', 'el.smmanad'], function () { return infoEl(true); });
  HubKortInfo.reg(['smart.kameror', 'kameror.egna', 'smart.ap-kameror'], infoKameror);
  HubKortInfo.reg(['smart.brand'], infoBrand);

  window.HubSmart = {
    ritaOm: function () { if (HubKort.syns('smart')) rita(); },
    visarHogtalare: visarHogtalare,
    render: function (core, v, agare, kameror) {
      C = core; vy = v;
      if (!!agare !== agareNu) { agareNu = !!agare; }
      serKameror = agareNu || !!kameror;
      styrKnapp((v === 'smart' || v === 'kameror') && agare);
      if (v !== 'now' && v !== 'smart' && v !== 'el' && v !== 'kameror') return;
      // Kort från Smarta hem och Kameror på Översikt hålls färska, men lugnare än på sina egna flikar
      var lanat = v === 'now' && (HubKort.syns('smart') || HubKort.syns('kameror') || !!HubKort.visad('now', 'smart'));
      rita();
      var tatt = v === 'smart' || v === 'kameror';
      hamta(tatt ? 60000 : 5 * 60000);
      clearInterval(timer);
      if (tatt) timer = setInterval(function () { if (!document.hidden && vy === v) hamta(60000); }, 60000);
      else if (lanat) timer = setInterval(function () { if (!document.hidden && vy === v) hamta(5 * 60000); }, 60000);
    }
  };
})();
