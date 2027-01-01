/* Sidan Samtal-appen, underflik i Mobilkontroll (Niklas 2027-01-01: "Samtal-appen med inställningar relaterat till telefonappen"). Bara ägaren.
 *
 * Samtal beskriver själv sina inställningar och launchern på samma telefon bär dem hit och tillbaka (backend/Samtalval.js), så en ny inställning i appen
 * syns här utan att sidan ändras. Det som är ändrat här men inte framme i telefonen än står som väntar. */
(function () {
  'use strict';
  var C = null, D = null, synlig = false, fel = '', vald = '', timer = null, snabbt = 0, skickar = 0, senast = 0;
  function $(id) { return document.getElementById(id); }
  function nod(tag, cls, barn) {
    var e = document.createElement(tag); if (cls) e.className = cls;
    [].concat(barn == null ? [] : barn).forEach(function (b) { if (b) e.append(b); });
    return e;
  }
  function text(e) { return /Okänd åtgärd/.test(e.message) ? 'Hubben håller på att uppdateras. Försök igen om en stund.' : e.message; }
  function nar(ms) {
    var m = Math.round((Date.now() - ms) / 60000);
    return m < 2 ? 'nyss' : m < 60 ? 'för ' + m + ' min sedan' : m < 1440 ? 'för ' + Math.round(m / 60) + ' tim sedan' : new Date(ms).toLocaleString('sv-SE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  }
  function namn(id) { return window.HubMobil.namn(id) || 'Telefon'; }
  function enheter() { return D ? Object.keys(D.enheter).sort(function (a, b) { return D.enheter[b].t - D.enheter[a].t; }) : []; }
  function nu() { var l = enheter(); if (l.indexOf(vald) < 0) vald = l[0] || ''; return vald ? D.enheter[vald] : null; }

  /* ---------- Hämta och skicka ---------- */
  function hamta() {
    clearTimeout(timer);
    var nr = ++senast;
    return C.api('samtalval', { gor: 'las' }).then(function (d) { if (nr !== senast || skickar) return; D = d; fel = ''; }, function (e) { if (nr === senast) fel = text(e); })
      .then(function () { if (!synlig) return; rita(); igen(); });
  }
  function vantar() { return enheter().some(function (id) { return Object.keys(D.enheter[id].vantar).length; }); }
  /* Medan något väntar frågas det tätare den första minuten, annars varannan minut medan sidan syns. */
  function igen() {
    clearTimeout(timer);
    timer = setTimeout(function () { if (document.hidden) igen(); else hamta(); }, vantar() && Date.now() - snabbt < 60000 ? 4000 : 120000);
  }
  function satt(i, v) {
    var id = vald, e = D.enheter[id];
    e.vantar[i.id] = v; skickar++; senast++; fel = ''; rita();
    C.api('samtalval', { gor: 'satt', enhet: id, id: i.id, v: v }).then(function (d) { skickar--; if (!skickar) D = d; }, function (x) { skickar--; delete e.vantar[i.id]; fel = text(x); })
      .then(function () { snabbt = Date.now(); if (!synlig) return; rita(); igen(); });
  }

  /* ---------- Korten ---------- */
  function kontroll(i, v) {
    var c;
    if (i.typ === 'av') {
      c = nod('input'); c.type = 'checkbox'; c.checked = v;
      c.addEventListener('change', function () { satt(i, c.checked); });
    } else if (i.typ === 'val') {
      c = nod('select', null, i.lista.map(function (x) { var o = nod('option', null, x[1]); o.value = x[0]; return o; })); c.value = v;
      c.addEventListener('change', function () { satt(i, c.value); });
    } else {
      c = nod('input'); c.type = 'range'; c.min = i.min; c.max = i.max; c.step = i.steg; c.value = v;
      var ut = nod('output', 'sa-tal', v + (i.enhet ? ' ' + i.enhet : ''));
      c.addEventListener('input', function () { ut.textContent = c.value + (i.enhet ? ' ' + i.enhet : ''); });
      c.addEventListener('change', function () { satt(i, Number(c.value)); });
    }
    c.setAttribute('aria-label', i.namn); c.dataset.id = i.id;
    return ut ? nod('span', 'sa-drag', [c, ut]) : c;
  }
  function ritaVal(e) {
    var host = $('sa-val'), f = document.activeElement, fokus = host.contains(f) && f.dataset.id;
    if (f && f.type === 'range' && fokus && f.matches(':active')) return;   // någon drar
    if (!D) { host.replaceChildren(nod('p', fel ? 'small error' : 'muted small', fel || 'Hämtar …')); return; }
    if (!e) {
      host.replaceChildren(nod('p', 'muted small', 'Ingen telefon har skickat sina inställningar än. Det händer av sig självt när den senaste versionen av både Samtal och GK Launcher är inlagd.'));
      return;
    }
    var v = {}, ut = [], grupp = null;
    e.val.forEach(function (i) { v[i.id] = i.id in e.vantar ? e.vantar[i.id] : i.v; });
    if (enheter().length > 1) {
      var s = nod('div', 'seg sa-vem', enheter().map(function (id) {
        var b = nod('button', id === vald ? 'active' : '', namn(id)); b.type = 'button'; b.setAttribute('aria-pressed', String(id === vald));
        b.addEventListener('click', function () { vald = id; rita(); });
        return b;
      }));
      s.setAttribute('role', 'group'); s.setAttribute('aria-label', 'Telefon'); ut.push(s);
    }
    e.val.forEach(function (i) {
      if (i.om && v[i.om] === false) return;
      if (i.grupp !== grupp) { grupp = i.grupp; ut.push(nod('h3', 'adm-grupp sv-del', grupp)); }
      var info = nod('span', 'sa-text', [nod('b', null, i.namn), i.text ? nod('span', 'muted small', i.text) : null, i.id in e.vantar ? nod('span', 'small sa-vantar', 'Väntar på telefonen') : null]);
      ut.push(nod('label', 'sa-rad', [info, kontroll(i, v[i.id])]));
    });
    var antal = Object.keys(e.vantar).length;
    var not = nod('p', 'small ' + (fel ? 'error' : 'muted'), fel || (antal ? 'Ändringen går fram när telefonen är på och har nät, oftast inom någon minut.' : 'Telefonen har allt. Senast ändrat ' + nar(e.t) + '.'));
    not.setAttribute('role', 'status'); ut.push(not);
    host.replaceChildren.apply(host, ut);
    if (fokus) { var mal = Array.prototype.filter.call(host.querySelectorAll('[data-id]'), function (x) { return x.dataset.id === fokus; })[0]; if (mal) mal.focus({ preventScroll: true }); }
  }
  function ritaLage(e) {
    var host = $('sa-lage');
    if (!e) { host.replaceChildren(nod('p', 'muted small', D ? 'Visas när telefonen har hört av sig.' : fel || 'Hämtar …')); return; }
    function rad(namnet, pa, utan) { return nod('div', 'sa-rad', [nod('span', 'sa-text', [nod('b', null, namnet), pa ? null : nod('span', 'muted small', utan)]), nod('span', pa ? 'sa-ja' : 'warn', pa ? 'Ja' : 'Nej')]); }
    host.replaceChildren(
      nod('p', 'muted small', namn(vald) + ', Samtal 1.' + e.kod + '. Rättigheterna ges bara på telefonen.'),
      rad('Läsa kontakterna', e.ratt.kontakter, 'Favoriter och Kontakter är tomma. Öppna fliken Kontakter i appen och tillåt.'),
      rad('Läsa samtalsloggen', e.ratt.logg, 'Samtalslistan är tom, och missade samtal syns inte i Dagen. Öppna fliken Samtal i appen och tillåt.'),
      rad('Ringa direkt', e.ratt.ring, 'Numret lämnas ifyllt i telefonens egen app. Appen frågar första gången du ringer.'),
      nod('p', 'muted small', 'Samtal, nummer och namn skickas aldrig hit.'));
  }
  function rita() { var e = nu(); ritaVal(e); ritaLage(e); }

  window.HubSamtal = {
    load: function (core) {
      C = core; synlig = true; fel = ''; rita(); hamta();
      $('sa-tel-not').textContent = 'Hämtar enheterna …';
      window.HubMobil.appen(core).then(function () { $('sa-tel-not').textContent = ''; if (synlig) rita(); }, function (e) { $('sa-tel-not').textContent = e.message; });
    },
    stang: function (behall) { synlig = false; clearTimeout(timer); if (!behall) window.HubMobil.stang(); },
    glom: function () { D = null; vald = ''; senast++; }
  };
})();
