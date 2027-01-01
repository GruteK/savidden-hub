/* Kortet AI-reflektioner på Översikten (Niklas 2026-12-27): läget på mobilsidan just nu, Claudes reflektioner och projekten som väntar.
 * Allt kommer från backend-åtgärden "reflektion" (backend/Reflektion.js), bara för ägaren. Svaret kan innehålla det Ronny har skrivit i en
 * felrapport, så det ligger bara i minnet och glöms vid utloggning. */
(function () {
  'use strict';
  var MAX_ALDER = 5 * 60000;
  var C, data = null, hamtar = false, senast = 0, fel = '', omgang = 0;

  function host() { var k = HubKort.visad('now', 'reflektion'); return k && k.querySelector('.refl'); }
  function el(tag, cls, text) { return C.el(tag, cls, text); }
  function klass(ton) { return ton === 'varning' ? 'ins-varning' : ton === 'bra' ? 'ins-bra' : ''; }
  function tid(ms) {
    var d = new Date(ms), nu = new Date(), igar = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate() - 1);
    var dag = d.toDateString() === nu.toDateString() ? 'idag' : d.toDateString() === igar.toDateString() ? 'igår' : d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'long' });
    return dag + ' ' + C.hhmm(ms);
  }
  /* Reflektioner och projekt visar bara rubriken, ett tryck fäller ut resten. Det som är öppet förblir öppet när kortet ritas om. */
  var oppna = {};
  function utfallbar(r) {
    var d = el('details'), s = el('summary', null, r.text);
    d.open = !!oppna[r.text];
    d.append(s, el('div', 'ins-detalj', r.detalj));
    d.addEventListener('toggle', function () { if (oppna[r.text] === d.open) return; oppna[r.text] = d.open; if (window.HubKort) window.HubKort.layout('now'); });
    return d;
  }
  function del(h, rubrik, rader, fall) {
    if (!rader.length) return;
    var box = el('div'), ul = el('ul', 'insikt-lista');
    rader.forEach(function (r) {
      var li = el('li', r.cls + (fall ? ' refl-under' : '')), d = el('div'), rub = el('div');
      li.appendChild(el('span', 'ins-tag', r.tagg));
      if (fall && r.detalj) d.appendChild(utfallbar(r));
      else {
        if (r.flik) { var a = el('a', null, r.text); a.href = '#' + r.flik; rub.appendChild(a); } else rub.textContent = r.text;
        d.appendChild(rub);
        if (r.detalj) d.appendChild(el('div', 'ins-detalj', r.detalj));
      }
      li.appendChild(d); ul.appendChild(li);
    });
    box.append(el('h3', null, rubrik), ul); h.appendChild(box);
  }

  function rita(agare) {
    var h = host();
    if (!h) return;
    if (!agare) { h.replaceChildren(el('p', 'muted', 'Bara ägaren ser reflektionerna.')); return; }
    if (!data) { h.replaceChildren(el('p', 'muted', fel || 'Går igenom läget …')); return; }
    var nu = data.nu.map(function (r) { return { cls: klass(r.ton), tagg: r.tagg, text: r.text, detalj: r.detalj, flik: r.flik }; });
    if (data.fel.length) nu.unshift({ cls: 'ins-varning', tagg: 'Okänt', text: 'Kunde inte läsa: ' + data.fel.join(', '), detalj: 'Läget där är alltså inte kontrollerat' });
    var t = data.text, punkter = t ? t.punkter.map(function (p) { return { cls: klass(p.ton), tagg: p.tagg || 'Tanke', text: p.text, detalj: p.detalj }; }) : [];
    var projekt = t ? t.projekt.map(function (p) { return { cls: '', tagg: p.lage || 'Väntar', text: p.namn, detalj: p.detalj }; }) : [];
    var obs = nu.filter(function (r) { return r.cls === 'ins-varning'; }).length;
    var under = (obs === 1 ? 'sak att se över' : 'saker att se över') + (projekt.length ? ' · ' + projekt.length + ' projekt väntar' : '');
    if (window.HubVisning && HubVisning.rita(h, { varde: String(obs), under: under, rader: nu.concat(punkter, projekt) })) return;
    h.replaceChildren();
    if (h.closest('.kort').dataset.storlek === 'liten') {
      var k = el('div', 'kpi ovs-kpi'); k.append(el('div', 'kpi-v', String(obs)), el('div', 'kpi-s', under)); h.appendChild(k);
      return;
    }
    if (t && t.sammanfattning) h.appendChild(el('p', null, t.sammanfattning));
    var delar = el('div', 'refl-delar');
    del(delar, 'Just nu', nu); del(delar, 'Reflektioner', punkter, true); del(delar, 'Större projekt som väntar', projekt, true);
    h.appendChild(delar);
    h.appendChild(el('div', 'ins-detalj', 'Just nu räknades fram ' + tid(data.t) + '.' + (t ? ' Resten skrev Claude ' + tid(t.t) + '.' : ' Claude har inte skrivit något ännu.')));
  }

  function hamta() {
    if (hamtar || Date.now() - senast < 60000) return;
    hamtar = true; senast = Date.now();
    var min = omgang;
    C.api('reflektion').then(function (d) { if (min === omgang) { data = d; fel = ''; } }).catch(function (e) {
      if (min === omgang) fel = /Okänd åtgärd/.test(e.message) ? 'Hubben uppdaterar sig själv just nu. Kortet fylls om en kvart.' : 'Läget gick inte att hämta: ' + e.message;
    }).then(function () {
      hamtar = false;
      if (min !== omgang || !host()) return;
      rita(true);
      if (window.HubKort) window.HubKort.layout('now');
    });
  }

  /* Samlad info bakom kortets ikon (kortinfo.js) */
  HubKortInfo.reg(['now.reflektion'], function () {
    var t = data && data.text, obs = data ? data.nu.filter(function (r) { return r.ton === 'varning'; }).length : 0;
    return {
      tal: data ? [[String(obs), 'att se över', obs ? 'obs' : 'bra'], [String(data.nu.length), 'saker kontrollerade'], [String(t ? t.projekt.length : 0), 'projekt väntar']] : [],
      rader: data ? [t ? ['Claude skrev senast', tid(t.t)] : null, data.fel.length ? ['Kunde inte läsas', data.fel.join(', '), 'obs'] : null] : [],
      kallor: [HubKortInfo.kalla('Hubben', data && data.t, fel)]
    };
  });

  window.HubReflektion = {
    render: function (core, vy, agare) {
      if (vy !== 'now' || !host()) { return; }
      C = core;
      rita(agare);
      if (agare && (!data || Date.now() - data.t > MAX_ALDER)) hamta();
    },
    glom: function () { data = null; oppna = {}; fel = ''; senast = 0; omgang++; }
  };
})();
