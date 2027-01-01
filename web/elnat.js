/* Kortet Elnätet på Solceller (Niklas 2027-01-01: "varning för när inkommande el från nätet är svajigt eller orimligt lågt").
 * Hubbens action elnat (Elnat.js) bedömer och ger läget, händelserna och historiken. Hämtas var femte minut medan kortet syns. Bara läsning.
 * Mätaren går från 190 till 270 V, så att mitten är 230. Diagrammets streckade linjer är gränserna 207 och 253 V. */
(function () {
  'use strict';
  var FEM = 300000, LAGST = 207, HOGST = 253, NS = 'http://www.w3.org/2000/svg', VAL = [[1, 'Dygnet', 'dygnet'], [7, 'Veckan', 'veckan'], [30, 'Månaden', 'månaden']];
  var C = null, dagar = 1, svar = {}, hamtad = {}, forsokt = {}, fel = null, hamtar = false, timer = null, vakt = null;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function s(tag, a, text) { var e = document.createElementNS(NS, tag); Object.keys(a || {}).forEach(function (k) { e.setAttribute(k, a[k]); }); if (text != null) e.textContent = text; return e; }
  function kl(t) { return new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }
  function dagKort(t) { return new Date(t).toLocaleDateString('sv-SE', { weekday: 'short', day: 'numeric', month: 'short' }); }
  function samma(a, b) { return new Date(a).toDateString() === new Date(b).toDateString(); }
  function volt(v) { return Math.round(v) + ' V'; }
  function plats() { var k = HubKort.visad('solceller', 'elnat'); return k && k.querySelector('.so'); }
  function syns() { return !!C && !document.hidden && HubKort.syns('solceller') && !!plats(); }
  /** Det senaste svaret, oavsett vilken period det hämtades för, har färskast läge. */
  function nu() {
    var b = null; Object.keys(svar).forEach(function (k) { if (!b || hamtad[k] > hamtad[b]) b = k; });
    return b && svar[b].nu || { t: null, v: null, hz: null, lage: null, logg: [] };
  }

  function hamta() {
    clearTimeout(timer); timer = null;
    if (!syns() || hamtar) return;
    var val = dagar, kvar = Math.max(hamtad[val] || 0, forsokt[val] || 0) + FEM - Date.now();
    if (kvar > 0) { timer = setTimeout(hamta, kvar + 200); return; }
    hamtar = true; forsokt[val] = Date.now();
    C.api('elnat', { dagar: val }).then(function (d) { svar[val] = d; hamtad[val] = Date.now(); fel = null; }, function (e) { fel = e && e.message || 'Hubben svarar inte'; })
      .then(function () { hamtar = false; rita(); hamta(); });
  }

  function diagram(d, bredd) {
    var H = 210, V = 38, O = 12, N = 24, B = Math.max(260, bredd), p = d.v, t1 = p[p.length - 1][0], t0 = t1 - d.dagar * 864e5, lo = 200, hi = 260, i;
    p.forEach(function (x) { lo = Math.min(lo, Math.floor((x[1] - 5) / 10) * 10); hi = Math.max(hi, Math.ceil((x[1] + 5) / 10) * 10); });
    var X = function (t) { return V + Math.max(0, (t - t0) / (t1 - t0)) * (B - V - 6); }, Y = function (v) { return O + (hi - v) / (hi - lo) * (H - O - N); };
    var svg = s('svg', { viewBox: '0 0 ' + B + ' ' + H, width: B, height: H, role: 'img', 'aria-label': 'Spänningen från elnätet, ' + d.dagar + ' dygn' }), id = 'en-ton', defs = s('defs'), g = s('linearGradient', { id: id, x1: 0, y1: 0, x2: 0, y2: 1 });
    g.append(s('stop', { offset: 0, 'stop-color': 'var(--grid)', 'stop-opacity': .34 }), s('stop', { offset: 1, 'stop-color': 'var(--grid)', 'stop-opacity': 0 })); defs.appendChild(g); svg.appendChild(defs);
    for (i = lo; i <= hi; i += hi - lo > 120 ? 50 : 20) svg.append(s('path', { d: 'M' + V + ' ' + Y(i) + 'H' + B, 'class': 'so-rut' }), s('text', { x: V - 7, y: Y(i) + 4, 'text-anchor': 'end', 'class': 'so-ax' }, String(i)));
    // Tiden längs med: var fjärde timme, varje dag eller var femte dag
    var steg = new Date(t0), smal = B < 480; steg.setMinutes(0, 0, 0); steg.setHours(d.dagar === 1 ? steg.getHours() - steg.getHours() % 4 : 0);
    for (i = 0; i < 40; i++) {
      var tt = steg.getTime(); if (tt > t1) break;
      if (X(tt) > V + 14 && tt > t0 && X(tt) < B - 16) svg.appendChild(s('text', { x: X(tt), y: H - 6, 'text-anchor': 'middle', 'class': 'so-ax' }, d.dagar === 1 ? String(steg.getHours()).padStart(2, '0') : d.dagar === 7 ? steg.toLocaleDateString('sv-SE', { weekday: 'short' }) : steg.getDate() + '/' + (steg.getMonth() + 1)));
      if (d.dagar === 1) steg.setHours(steg.getHours() + 4); else steg.setDate(steg.getDate() + (d.dagar === 7 ? 1 : smal ? 7 : 5));
    }
    [LAGST, HOGST].forEach(function (v) { svg.append(s('path', { d: 'M' + V + ' ' + Y(v) + 'H' + B, 'class': 'en-grans' }), s('text', { x: V + 5, y: Y(v) + (v === LAGST ? 14 : -5), 'class': 'so-ax en-granstext' }, v + ' V')); });
    // Uppehåll i mätningen ritas som uppehåll
    var lucka = (d.dagar === 30 ? 2.5 : .7) * 36e5, del = [], rader = [];
    p.forEach(function (x, n) { if (n && x[0] - p[n - 1][0] > lucka) { rader.push(del); del = []; } del.push(x); }); rader.push(del);
    rader.forEach(function (r) {
      var w = r.map(function (x) { return X(x[0]).toFixed(1) + ' ' + Y(x[1]).toFixed(1); }).join('L');
      svg.append(s('path', { d: 'M' + w + 'V' + Y(lo) + 'H' + X(r[0][0]).toFixed(1) + 'Z', fill: 'url(#' + id + ')' }), s('path', { d: 'M' + w, 'class': 'so-linje' + (d.dagar > 1 ? ' tunn' : '') }));
    });
    var prick = s('circle', { r: 4.5, 'class': 'en-prick' }), rad = el('div', 'dov small en-rad'), vald = p.length - 1;
    function valj(n) {
      vald = Math.max(0, Math.min(p.length - 1, n)); var x = p[vald];
      prick.setAttribute('cx', X(x[0])); prick.setAttribute('cy', Y(x[1]));
      rad.replaceChildren(el('span', null, (d.dagar === 1 && samma(x[0], Date.now()) ? 'I dag' : dagKort(x[0])) + ' ' + kl(x[0])), el('b', null, x[1].toLocaleString('sv-SE', { minimumFractionDigits: 1 }) + ' V i snitt'));
    }
    function peka(e) { var r = svg.getBoundingClientRect(), t = t0 + ((e.clientX - r.left) / r.width * B - V) / (B - V - 6) * (t1 - t0), bast = 0; p.forEach(function (x, n) { if (Math.abs(x[0] - t) < Math.abs(p[bast][0] - t)) bast = n; }); if (bast !== vald) valj(bast); }
    svg.appendChild(prick); valj(vald);
    svg.addEventListener('pointermove', peka); svg.addEventListener('pointerdown', peka);
    svg.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') valj(p.length - 1); });
    svg.tabIndex = 0; svg.setAttribute('aria-description', 'Piltangenterna flyttar i tiden');
    svg.addEventListener('keydown', function (e) { var n = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (n) { e.preventDefault(); valj(vald + n); } });
    var ut = el('div', 'en-diagram'); ut.append(svg, rad); return ut;
  }

  function nar(h) { var d = samma(h.sedan, Date.now()) ? 'I dag' : dagKort(h.sedan); return d + ' ' + kl(h.sedan) + (h.slut ? ' till ' + (samma(h.sedan, h.slut) ? '' : dagKort(h.slut) + ' ') + kl(h.slut) : ''); }
  function laget(n) {
    if (n.lage) return [n.lage.niva === 'bad' ? 'fel' : 'obs', n.lage.text, 'Sedan ' + (samma(n.lage.sedan, Date.now()) ? '' : dagKort(n.lage.sedan) + ' ') + kl(n.lage.sedan)];
    if (!n.t) return fel ? ['fel', 'Ingen kontakt', fel] : ['', 'Väntar på första mätningen', ''];
    if (Date.now() - n.t > 30 * 60000) return ['obs', 'Ingen färsk mätning', 'Mättes senast ' + HubKortInfo.nar(n.t)];
    return ['bra', 'Stabilt', 'Mättes ' + HubKortInfo.nar(n.t)];
  }

  function rita() {
    var h = plats(); if (!h || !C) return;
    var D = window.HubSolceller.delar, d = svar[dagar], n = nu(), L = laget(n), bredd = h.clientWidth, nyckel = JSON.stringify([dagar, d && d.at, n, L, fel, bredd]);
    if (!vakt) vakt = new ResizeObserver(function () { rita(); });
    if (h !== vakt._h) { vakt.disconnect(); vakt.observe(h); vakt._h = h; }
    if (!bredd || h._nyckel === nyckel && h.firstChild) return;
    h._nyckel = nyckel;
    var v = n.v, vs = d ? d.v.map(function (x) { return x[1]; }) : [], namn = VAL.filter(function (x) { return x[0] === dagar; })[0][2], hoger = el('div', 'so-hoger'), topp = el('div', 'so-topp en-topp');
    topp.append(el('span', 'so-status' + (L[0] ? ' ' + L[0] : ''), L[1]), el('span', 'dov small', L[2]));
    hoger.append(topp, D.brickor([n.hz ? ['Frekvens', n.hz.toLocaleString('sv-SE', { maximumFractionDigits: 1 }) + ' Hz', 'grid'] : null,
      vs.length ? ['Lägst ' + namn, volt(Math.min.apply(null, vs)), Math.min.apply(null, vs) < LAGST ? 'lag' : 'grid'] : null, vs.length ? ['Högst ' + namn, volt(Math.max.apply(null, vs)), Math.max.apply(null, vs) > HOGST ? 'lag' : 'grid'] : null]));
    var kort = el('div', 'so-kort'), seg = el('div', 'seg en-val'), under = el('div', 'en-under'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Period');
    VAL.forEach(function (x) { var b = el('button', x[0] === dagar ? 'active' : '', x[1]); b.type = 'button'; b.setAttribute('aria-pressed', x[0] === dagar); b.addEventListener('click', function () { if (dagar === x[0]) return; dagar = x[0]; rita(); hamta(); var k = h.querySelector('.en-val .active'); if (k) k.focus(); }); seg.appendChild(b); });
    under.append(seg, vs.length ? diagram(d, bredd) : el('p', 'dov small', d ? 'Inga värden för perioden.' : fel || 'Hämtar…'));
    if (n.logg.length) {
      var logg = el('div', 'so-brickor en-logg');
      n.logg.slice(0, 6).forEach(function (x) { var b = el('div', 'so-bricka ' + (x.niva === 'bad' ? 'lag' : 'solar')); b.append(el('span', null, nar(x)), el('b', null, x.text)); logg.appendChild(b); });
      under.appendChild(logg);
    }
    under.appendChild(el('p', 'dov small', 'Elnätet ska hålla 207 till 253 V. Spänningen mäts en gång i minuten och bedöms var femte, så korta blinkningar syns inte.'));
    kort.append(D.matare(v === null ? null : (v - 190) / 80, n.lage ? 'lag' : 'grid', v === null ? '–' : volt(v), 'från elnätet', 'Spänningen'), hoger);
    h.replaceChildren(kort, under);
  }

  HubKortInfo.reg(['solceller.elnat'], function () {
    var n = nu(), L = laget(n), d = svar[dagar], vs = d ? d.v.map(function (x) { return x[1]; }) : [];
    return {
      tal: [[n.v === null ? '–' : volt(n.v), 'just nu', n.lage ? 'obs' : ''], [vs.length ? volt(Math.min.apply(null, vs)) : '–', 'lägst'], [vs.length ? volt(Math.max.apply(null, vs)) : '–', 'högst']],
      rader: [['Läget', L[1], L[0]], ['Senaste avvikelsen', n.logg[0] ? nar(n.logg[0]) : 'Ingen noterad']], kallor: [HubKortInfo.kalla('Victron VRM', n.t, fel)]
    };
  });
  document.addEventListener('visibilitychange', hamta);
  window.HubElnat = { render: function (core) { C = core; rita(); hamta(); } };
})();
