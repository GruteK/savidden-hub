/* Google Home-högtalarna (Niklas 2027-01-01): kortet "hogtalare" på fliken Smarta hem, som bollar (bollar.js). Ringen är volymen.
 *
 * Sidan når inte hemnätet. Plattan läser av högtalarna när någon tittar här och lämnar läget till hubben (backend/Hogtalare.js), så det
 * tar några sekunder innan ett nytt läge eller en ändring syns. Alla inloggade ser dem, bara ägaren styr. Sparas lokalt i hub:hogtalare. */
(function () {
  'use strict';
  var NYCKEL = 'hub:hogtalare', GAMMALT = 5 * 60000, HALL = 25000;
  var C, agare = false, data = null, fel = null, hamtar = false, sedan = 0, timer = null, snart = null, vantar = {};
  try { data = JSON.parse(localStorage.getItem(NYCKEL) || 'null'); } catch (e) { data = null; }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kort() { var k = window.HubKort && HubKort.visad('smart', 'hogtalare'); return k && k.querySelector('.smh'); }
  function klock(t) { return new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }
  function lista() { return (data && data.enheter || []).slice().sort(function (a, b) { return (a.grupp - b.grupp) || a.namn.localeCompare(b.namn, 'sv'); }); }
  function farsk() { return !!data && Date.now() - data.t < GAMMALT; }

  /* ---------- Hämta ---------- */
  function hamta() {
    if (hamtar || !C) return;
    hamtar = true;
    C.api('hogtalare', { gor: 'las' }).then(function (d) {
      fel = null;
      // Ett tomt svar betyder att hubben inte minns läget längre. Då ligger det senaste kvar tills plattan har svarat.
      if (d.t || !data) data = d; else data.platta = d.platta;
      data.enheter.forEach(hallKvar);
      try { localStorage.setItem(NYCKEL, JSON.stringify(data)); } catch (e) { /* fullt */ }
    }, function (e) { fel = e && e.message || 'Hubben svarar inte'; }).then(function () { hamtar = false; rita(); });
  }
  /** Plattan behöver några sekunder på sig: fråga tätt en kort stund, tills svaret är nytt. */
  function folj(klar) {
    var nar = [2500, 2500, 3000, 4000, 6000, 8000], i = 0;
    clearTimeout(snart);
    (function nasta() {
      if (i >= nar.length) { rita(); return; }
      snart = setTimeout(function () { if (!behovs() || document.hidden || klar()) return; hamta(); nasta(); }, nar[i++]);
    })();
  }
  function titta() { var t = Date.now(); sedan = t; hamta(); folj(function () { return farsk() && data.t > t - 40000; }); }

  /* ---------- Styra ---------- */
  /* Det man ställde in gäller tills plattan har utfört det, så att ringen inte studsar tillbaka. */
  function hallKvar(d) {
    var o = vantar[d.id];
    if (!o) return;
    if (o.nr && data.nr >= o.nr || Date.now() > o.till) delete vantar[d.id]; else Object.assign(d, o.nya);
  }
  function styr(d, g, v, nya) {
    var fore = {}, o = vantar[d.id] = { till: Date.now() + HALL, nya: Object.assign({}, vantar[d.id] && vantar[d.id].nya, nya) };
    Object.keys(nya).forEach(function (k) { fore[k] = d[k]; });
    Object.assign(d, nya); fel = null; rita();
    C.api('hogtalare', { gor: 'styr', id: d.id, g: g, v: v }).then(function (s) {
      o.nr = s.nr;
      folj(function () { return !Object.keys(vantar).length; });
    }, function (e) {
      if (vantar[d.id] === o) { delete vantar[d.id]; Object.assign(d, fore); }
      fel = 'Kunde inte ändra ' + d.namn + ': ' + (e && e.message || 'okänt fel'); rita();
    });
  }
  function klick(d) {
    if (d.tyst) styr(d, 'tyst', false, { tyst: false });
    else if (d.lage && d.styrbar) styr(d, d.lage === 'spelar' ? 'paus' : 'spela', true, { lage: d.lage === 'spelar' ? 'paus' : 'spelar' });
    else styr(d, 'tyst', true, { tyst: true });
  }
  function volym(d, v) { styr(d, 'volym', v, { volym: v, tyst: false }); }

  /* ---------- Rita ---------- */
  function spelas(d) { return [d.titel || d.app, d.titel && d.artist].filter(Boolean).join(', '); }
  function under(d) {
    if (!d.uppe) return '';
    if (d.lage) return (d.lage === 'paus' ? 'Pausad: ' : '') + (spelas(d) || 'Spelar');
    return d.grupp ? 'Grupp' : '';
  }
  function kan(d) { return agare && d.uppe && farsk(); }
  var API = {
    typ: function () { return 'hogtalare'; }, pa: function (d) { return !d.tyst; }, ljus: function (d) { return { v: d.volym }; }, procent: function (l) { return l.v; },
    watt: function () { return null; }, styrbar: kan, vantar: function (d) { return !!vantar[d.id]; }, bekraftas: function () { return false; },
    klick: klick, dimma: volym, under: under, spelar: function (d) { return d.lage === 'spelar' && !d.tyst; },
    gor: function (d) { return d.tyst ? 'Slå på ljudet' : d.lage && d.styrbar ? (d.lage === 'spelar' ? 'Pausa' : 'Spela') : 'Stäng av ljudet'; }
  };
  function rad(d) {
    var r = el('div', 'hgt-rad' + (d.uppe ? '' : ' borta')), ik = el('span', 'smh-ik'), t = el('div', 'smh-text');
    ik.innerHTML = HubKort.ikon('hogtalare');
    t.append(el('span', 'smh-namn', d.namn), el('span', 'smh-under', !d.uppe ? 'Svarar inte' : under(d) || 'Inget spelas'));
    r.append(ik, t);
    if (kan(d)) {
      var s = reglage(d), b = el('button', 'knapp', API.gor(d));
      b.type = 'button'; b.addEventListener('click', function () { klick(d); });
      r.append(s, b);
    }
    r.append(el('b', 'hgt-v', d.uppe ? d.tyst ? 'Tyst' : d.volym + ' %' : '–'));
    return r;
  }
  /** Högtalarna ligger också i Enheter och Favoriter (smart.js). */
  function rita() { ritaKort(); if (window.HubSmart && HubSmart.visarHogtalare()) HubSmart.ritaOm(); }
  function behovs() { return !!(kort() || window.HubSmart && HubSmart.visarHogtalare()); }
  function ritaKort() {
    var h = kort(), l, barn = [], bo;
    if (!h) return;
    if (h.contains(document.activeElement) && document.activeElement.type === 'range' && document.activeElement.classList.contains('smh-reglage')) return;
    l = lista();
    if (l.length) {
      if ((h.closest('.kort').dataset.vald || '').toLowerCase() === 'lista') { bo = el('div', 'hgt-lista'); l.forEach(function (d) { bo.append(rad(d)); }); }
      else {
        // Samma ruta ligger kvar mellan uppdateringarna, annars avbryts drag och rörelse
        bo = window.HubBollar.rita(h.querySelector(':scope > .bo'), l.map(som), BO);
      }
      barn.push(bo);
    }
    var vantat = Date.now() - sedan > 27000, info;
    if (fel) info = fel;
    else if (!data) info = 'Hämtar högtalarna …';
    else if (!data.platta) info = 'Plattan läser av högtalarna. Den behöver en nyare version av GK Launcher först.';
    else if (farsk()) info = l.length ? '' : 'Plattan hittar inga högtalare på hemnätet.';
    else info = !vantat ? (l.length ? 'Plattan läser av högtalarna …' : 'Plattan letar efter högtalarna …') : 'Plattan svarar inte.' + (data.t ? ' Läget är från ' + klock(data.t) + '.' : '');
    if (info) barn.push(el('p', fel ? 'smh-fel' : 'muted small', info));
    window.HubBollar.byt(h, barn);
    HubKort.layout(h.closest('[data-view]').dataset.view);
  }
  function som(d) { return Object.assign(Object.create(d), { id: 'hogtalare:' + d.id, name: d.namn, online: d.uppe, egen: d, hogtalare: true }); }
  /** En högtalare som ruta bland enheterna, samma form som i smart.js. */
  function ruta(x) {
    var d = x.egen, r = el('div', 'smh-ruta typ-hogtalare' + (d.uppe ? '' : ' offline') + (vantar[d.id] ? ' vantar' : '') + (API.spelar(d) ? ' pa' : ''));
    r.dataset.id = x.id; r.dataset.grupp = 'hogtalare';
    var topp = el('div', 'smh-ruta-topp'), ik = el('span', 'smh-ik'), n = el('div', 'smh-ruta-namn'), v = el('div', 'smh-ruta-tal', !d.uppe ? '–' : d.tyst ? 'Tyst' : String(d.volym));
    ik.innerHTML = HubKort.ikon('hogtalare');
    n.append(el('span', 'smh-namn', d.namn), el('span', 'smh-under', d.uppe ? under(d) || 'Inget spelas' : 'Svarar inte'));
    topp.append(ik, n); r.append(topp, v);
    if (d.uppe && !d.tyst) v.append(el('small', null, ' %'));
    if (kan(d)) {
      var b = el('button', 'smh-kamera-knapp', API.gor(d)); b.type = 'button';
      b.addEventListener('click', function (e) { e.stopPropagation(); klick(d); });
      r.append(reglage(d, function (p) { v._utanHojd = true; v.textContent = p; v.append(el('small', null, ' %')); }), b);
    }
    return r;
  }
  function reglage(d, visa) {
    var s = el('input', 'smh-reglage');
    s.type = 'range'; s.min = 1; s.max = 100; s.value = d.volym; s.setAttribute('aria-label', 'Volym för ' + d.namn);
    s.style.setProperty('--p', s.value + '%');
    s.addEventListener('input', function () { s.style.setProperty('--p', s.value + '%'); if (visa) visa(s.value); });
    s.addEventListener('change', function () { s.blur(); volym(d, Number(s.value)); });
    return s;
  }
  function kalla() { return HubKortInfo.kalla('Plattan (Google Cast)', data && data.t, fel); }

  /* Bollarna får en kopia med de namn bollar.js väntar sig. Alla frågor går till den riktiga. */
  var BO = {};
  Object.keys(API).forEach(function (k) { BO[k] = k === 'procent' ? API[k] : function (d, x) { return API[k](d.egen, x); }; });

  /* Samlad info bakom kortets ikon (kortinfo.js) */
  HubKortInfo.reg(['smart.hogtalare'], function () {
    var l = lista(), uppe = l.filter(function (d) { return d.uppe; }), sp = uppe.filter(function (d) { return d.lage === 'spelar'; });
    return {
      tal: l.length ? [[uppe.length + ' av ' + l.length, 'svarar', uppe.length < l.length ? 'obs' : 'bra'], [String(sp.length), 'spelar']] : [],
      rader: l.map(function (d) { return [d.namn, d.uppe ? (d.tyst ? 'Tyst' : 'Volym ' + d.volym + ' %') + (d.modell ? ', ' + d.modell : '') : 'Svarar inte', d.uppe ? '' : 'obs']; }),
      kallor: [kalla()]
    };
  });

  window.HubHogtalare = {
    /* Till Enheter och Favoriter (smart.js) */
    enheter: function () { return lista().map(som); }, ruta: ruta, api: BO, kalla: kalla, styrbar: function (x) { return kan(x.egen); },
    lage: function (x) { var d = x.egen; return (d.tyst ? 'Tyst' : 'Volym ' + d.volym + ' %') + (d.lage ? ', ' + under(d) : ''); },
    render: function (core, ar) {
      C = core; agare = !!ar;
      if (!behovs()) { clearInterval(timer); clearTimeout(snart); timer = null; sedan = 0; return; }
      if (!sedan || Date.now() - sedan > 60000) titta();
      ritaKort();
      if (!timer) timer = setInterval(function () { if (!document.hidden && behovs()) titta(); }, 90000);
    }
  };
})();
