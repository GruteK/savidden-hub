/* Smarta hem (Niklas 2026-12-18): kort på översikten och fliken Smarta hem, byggt på Nedis/Smart Life (backend Nedis.js).
 * Läsning: alla enheter med status (action nedisDevices, bara ägaren, cachas 60 s i backend).
 * Styrning: BARA lampor som backend märkt controllable (id i NEDIS_TILLATNA och lampkategori). Stickproppar och
 * strömbrytare visas men kan aldrig styras härifrån: de kan sitta på frysarna eller djurvärmen. Backend kontrollerar
 * samma sak en gång till (nedisSet_), så knapparna här är bara bekvämlighet, inte skyddet.
 * Svaret sparas lokalt (hub:smart) så att korten syns direkt. */
(function () {
  'use strict';
  var NYCKEL = 'hub:smart';
  var LAMPOR = ['dj', 'dd', 'xdd', 'fwd', 'dc', 'tyndj', 'tgq', 'tgkg', 'gyd', 'sxd'];
  var UTTAG = ['cz', 'pc', 'kg', 'tdq', 'dlq', 'zndb'];
  var C, data = null, hamtar = false, senast = 0, fel = null, vantar = {};
  try { data = JSON.parse(localStorage.getItem(NYCKEL) || 'null'); } catch (e) { data = null; }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kort(vy, id) { return document.querySelector('[data-view="' + vy + '"] > .kort[data-id="' + id + '"] .smh'); }
  function liten(h) { var k = h && h.closest('.kort'); return k && k.dataset.storlek === 'liten'; }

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
  function paKod(d) {
    var s = d.status || {};
    var k = ['switch_led', 'switch', 'switch_1'];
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
  function kwhIdag(d) { return typeof d.todayKwh === 'number' ? d.todayKwh : null; }
  function kwhText(v) { return v.toLocaleString('sv-SE', { maximumFractionDigits: v < 10 ? 2 : 1 }) + ' kWh'; }
  function sensorText(d) {
    var s = d.status || {}, ut = [];
    // Tuyas temperatursensorer (wsdcg) skickar tiondels grader i va_temperature
    var t = typeof s.va_temperature === 'number' ? s.va_temperature / 10 : s.temp_current;
    if (typeof t === 'number') ut.push(t.toLocaleString('sv-SE', { maximumFractionDigits: 1 }) + ' °C');
    var h = s.va_humidity != null ? s.va_humidity : s.humidity_value;
    if (typeof h === 'number') ut.push((h > 100 ? h / 10 : h).toLocaleString('sv-SE', { maximumFractionDigits: 0 }) + ' %');
    if (typeof s.doorcontact_state === 'boolean') ut.push(s.doorcontact_state ? 'Öppen' : 'Stängd');
    if (s.pir != null) ut.push(s.pir === 'pir' ? 'Rörelse' : 'Ingen rörelse');
    if (s.smoke_sensor_status != null) ut.push(s.smoke_sensor_status === 'alarm' ? 'RÖKLARM' : 'Ingen rök');
    if (s.watersensor_state != null) ut.push(s.watersensor_state === 'alarm' ? 'VATTEN' : 'Torrt');
    if (typeof s.battery_percentage === 'number') ut.push('batteri ' + s.battery_percentage + ' %');
    return ut.join(' · ');
  }
  function sortera(a, b) { return (b.online - a.online) || a.name.localeCompare(b.name, 'sv'); }
  function grupper() {
    var g = { lampa: [], uttag: [], sensor: [], ovrigt: [] };
    (data && data.enheter || []).forEach(function (d) { g[typ(d)].push(d); });
    Object.keys(g).forEach(function (k) { g[k].sort(sortera); });
    return g;
  }

  /* ---------- Hämta ---------- */
  function hamta(maxAlder) {
    if (hamtar || !C) return;
    var alder = data ? Date.now() - data.t : Infinity;
    if (alder < maxAlder || Date.now() - senast < 30000) return;
    hamtar = true; senast = Date.now();
    C.api('nedisDevices').then(function (lista) {
      data = { t: Date.now(), enheter: Array.isArray(lista) ? lista : [] }; fel = null;
      try { localStorage.setItem(NYCKEL, JSON.stringify(data)); } catch (e) { /* fullt */ }
    }, function (e) { fel = e && e.message || 'Smarta hem svarar inte'; })
      .then(function () { hamtar = false; rita(); });
  }

  /* ---------- Styra en lampa ---------- */
  function styr(d, cmds, undo) {
    vantar[d.id] = true; rita();
    return C.api('nedisSet', { id: d.id, commands: cmds }).then(function () {
      delete vantar[d.id]; senast = 0; data.t = 0;
      setTimeout(function () { hamta(0); }, 1500);
      rita();
    }, function (e) {
      delete vantar[d.id]; undo(); fel = 'Kunde inte styra ' + d.name + ': ' + (e && e.message || 'okänt fel');
      rita();
    });
  }
  function vaxla(d) {
    var k = paKod(d); if (!k || !d.controllable || vantar[d.id]) return;
    var fore = d.status[k];
    d.status[k] = !fore;
    styr(d, [{ code: k, value: !fore }], function () { d.status[k] = fore; });
  }
  function dimma(d, pct) {
    var l = ljus(d); if (!l || !d.controllable) return;
    var fore = d.status[l.kod], v = Math.round(l.min + (l.max - l.min) * pct / 100), k = paKod(d);
    d.status[l.kod] = v;
    var cmds = [{ code: l.kod, value: v }];
    if (k && !d.status[k]) { d.status[k] = true; cmds.unshift({ code: k, value: true }); }
    styr(d, cmds, function () { d.status[l.kod] = fore; });
  }

  /* ---------- Byggstenar ---------- */
  function lampRuta(d, kompakt) {
    var p = pa(d), l = ljus(d), styrbar = d.controllable && d.online;
    var r = el(styrbar ? 'button' : 'div', 'smh-lampa' + (p ? ' pa' : '') + (d.online ? '' : ' offline') + (vantar[d.id] ? ' vantar' : '') + (styrbar ? ' styrbar' : ''));
    if (styrbar) {
      r.type = 'button'; r.setAttribute('aria-pressed', String(!!p));
      r.title = (p ? 'Släck ' : 'Tänd ') + d.name;
      r.addEventListener('click', function () { vaxla(d); });
    }
    var ik = el('span', 'smh-ik'); ik.innerHTML = window.HubKort ? HubKort.ikon('lampa') : ''; r.appendChild(ik);
    var t = el('span', 'smh-text');
    t.appendChild(el('span', 'smh-namn', d.name));
    var under = !d.online ? 'Offline' : p == null ? '–' : p ? 'Tänd' + (l ? ' · ' + procent(l) + ' %' : '') : 'Släckt';
    t.appendChild(el('span', 'smh-under', under + (styrbar || !d.online ? '' : ' · bara visning')));
    r.appendChild(t);
    if (!kompakt && styrbar && l) {
      var wrap = el('div', 'smh-dimmer');
      wrap.appendChild(r);
      var sl = el('input', 'smh-slider'); sl.type = 'range'; sl.min = 1; sl.max = 100; sl.value = procent(l);
      sl.setAttribute('aria-label', 'Ljusstyrka ' + d.name);
      sl.addEventListener('change', function () { dimma(d, Number(sl.value)); });
      wrap.appendChild(sl);
      return wrap;
    }
    return r;
  }
  function rad(d, hoger, cls) {
    var r = el('li', 'smh-rad' + (d.online ? '' : ' offline') + (cls ? ' ' + cls : ''));
    var v = el('div');
    v.appendChild(el('div', 'smh-namn', d.name));
    if (d.home && data && data.flerHem) v.appendChild(el('div', 'smh-under', d.home));
    r.appendChild(v);
    r.appendChild(el('span', 'smh-varde', d.online ? hoger : 'Offline'));
    return r;
  }
  function stort(h, varde, under) {
    var k = el('div', 'kpi ovs-kpi');
    k.appendChild(el('div', 'kpi-v', varde));
    if (under) k.appendChild(el('div', 'kpi-s', under));
    h.appendChild(k);
  }
  function feltext(h) {
    if (!fel) return;
    var t = /inte inloggad|NEDIS_AUTH|logga in/i.test(fel) ? 'Smart Life är inte inloggat. Kör nedisLoggaIn() i skripteditorn.' : fel;
    h.appendChild(el('p', 'smh-fel', t));
  }

  /* ---------- Översiktens kort ---------- */
  function ritaOversikt() {
    var h = kort('now', 'smart'); if (!h) return;
    h.replaceChildren();
    if (!data) { h.appendChild(el('p', 'muted', fel || 'Hämtar enheterna…')); return; }
    var g = grupper(), tanda = g.lampa.filter(function (d) { return d.online && pa(d); });
    var off = data.enheter.filter(function (d) { return !d.online; });
    stort(h, tanda.length + ' av ' + g.lampa.length, 'lampor tända' + (off.length ? ' · ' + off.length + ' enheter offline' : ' · alla enheter online'));
    if (liten(h)) return;
    var styrbara = g.lampa.filter(function (d) { return d.controllable; });
    if (styrbara.length) {
      var rut = el('div', 'smh-lampor kompakt');
      styrbara.slice(0, 6).forEach(function (d) { rut.appendChild(lampRuta(d, true)); });
      h.appendChild(rut);
    }
    var w = g.uttag.reduce(function (s, d) { var e = d.online ? effekt(d) : null; return e != null ? s + e : s; }, 0);
    var lista = el('ul', 'smh-lista');
    if (g.uttag.some(function (d) { return effekt(d) != null; })) {
      var li = el('li', 'smh-rad'); li.appendChild(el('div', 'smh-namn', 'Stickproppar drar nu'));
      var kwSum = g.uttag.reduce(function (s, d) { var k = kwhIdag(d); return k != null ? s + k : s; }, 0);
      li.appendChild(el('span', 'smh-varde', Math.round(w).toLocaleString('sv-SE') + ' W' + (kwSum ? ' · ' + kwhText(kwSum) + ' idag' : ''))); lista.appendChild(li);
    }
    g.sensor.filter(function (d) { return d.online; }).slice(0, 3).forEach(function (d) { lista.appendChild(rad(d, sensorText(d))); });
    off.slice(0, 3).forEach(function (d) { lista.appendChild(rad(d, '')); });
    if (lista.children.length) h.appendChild(lista);
    feltext(h);
  }

  /* ---------- Fliken Smarta hem ---------- */
  function ritaFlik() {
    var g = data ? grupper() : null;
    var hl = kort('smart', 'lampor');
    if (hl) {
      hl.replaceChildren();
      if (!g) hl.appendChild(el('p', 'muted', fel || 'Hämtar enheterna…'));
      else if (!g.lampa.length) hl.appendChild(el('p', 'muted', 'Inga lampor hittades i Smart Life.'));
      else {
        var tanda = g.lampa.filter(function (d) { return d.online && pa(d); }).length;
        var styr = g.lampa.filter(function (d) { return d.controllable; }).length;
        hl.appendChild(el('p', 'smh-sum', tanda + ' av ' + g.lampa.length + ' tända' + (styr ? ' · tryck på en lampa för att tända eller släcka' : ' · ingen lampa är tillåten att styra ännu')));
        var rut = el('div', 'smh-lampor');
        g.lampa.forEach(function (d) { rut.appendChild(lampRuta(d, false)); });
        hl.appendChild(rut);
        if (!styr) hl.appendChild(el('p', 'muted small', 'Vilka lampor som får styras bestäms i backend (NEDIS_TILLATNA). Säg till vilka lampor du vill kunna styra.'));
      }
      feltext(hl);
    }
    var hu = kort('smart', 'uttag');
    if (hu && g) {
      hu.replaceChildren();
      var l = el('ul', 'smh-lista');
      g.uttag.forEach(function (d) {
        var p = pa(d), e = effekt(d);
        var kw = kwhIdag(d);
        l.appendChild(rad(d, (p == null ? '' : p ? 'På' : 'Av') + (e != null && p ? ' · ' + e.toLocaleString('sv-SE', { maximumFractionDigits: 1 }) + ' W' : '') + (kw != null ? ' · ' + kwhText(kw) + ' idag' : ''), p ? 'pa' : ''));
      });
      if (!g.uttag.length) hu.appendChild(el('p', 'muted', 'Inga stickproppar eller brytare.'));
      else hu.appendChild(l);
      hu.appendChild(el('p', 'smh-las', 'Visas bara. Stickproppar och brytare kan sitta på frysarna eller djurvärmen och styrs aldrig härifrån.'));
    }
    var hs = kort('smart', 'sensorer');
    if (hs && g) {
      hs.replaceChildren();
      var ls = el('ul', 'smh-lista');
      g.sensor.concat(g.ovrigt).forEach(function (d) { ls.appendChild(rad(d, typ(d) === 'sensor' ? sensorText(d) : (pa(d) == null ? '' : pa(d) ? 'På' : 'Av'))); });
      if (ls.children.length) hs.appendChild(ls); else hs.appendChild(el('p', 'muted', 'Inga sensorer eller andra enheter.'));
      if (data) hs.appendChild(el('p', 'muted small', data.enheter.length + ' enheter i Smart Life · uppdaterat ' + new Date(data.t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' })));
    }
  }

  var vy = null;
  function rita() {
    if (data) data.flerHem = (data.enheter || []).some(function (d, i, a) { return d.home !== a[0].home; });
    try { if (vy === 'now') ritaOversikt(); else if (vy === 'smart') ritaFlik(); } catch (e) { console.warn('Smarta hem:', e); }
    if (window.HubKort) HubKort.layout(vy);
  }

  var timer = null;
  window.HubSmart = {
    render: function (core, v, agare) {
      C = core; vy = v;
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
