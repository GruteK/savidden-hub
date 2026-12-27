/* Savidden Hub – gemensamma visningar för kort som inte är rena diagram (Niklas 2026-12-19:
 * "3–5 olika visningsalternativ på varje kort"). Kortet väljer visning i kugghjulet (data-layouter i index.html,
 * valet hamnar i article.kort[data-vald]). Kortets egen kod bygger en modell och anropar HubVisning.rita,
 * som ritar vald visning, eller returnerar false så att kortet ritar sin vanliga (Auto) visning.
 *
 * Modell: { varde, under, cls, graf: [{v, cls, title, label}], rader: [{tagg, text, detalj, cls, oppna, lank}],
 *           delar: [{namn, v, text, cls}], matare: {andel, borde} }
 */
(function () {
  'use strict';
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  var NS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs) { var e = document.createElementNS(NS, tag); Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); }); return e; }

  function vald(host) { var k = host && host.closest('.kort'); return k && k.dataset.vald || ''; }

  function stort(host, m) {
    var k = el('div', 'kpi ovs-kpi');
    var v = el('div', 'kpi-v' + (m.cls ? ' ' + m.cls : ''), m.varde == null ? '–' : String(m.varde));
    k.appendChild(v);
    if (m.under) k.appendChild(el('div', 'kpi-s', m.under));
    host.appendChild(k);
    if (window.HubDiagram) {
      var forra = host.dataset.tal ? Number(host.dataset.tal) : null, nytt = HubDiagram.tal(v.textContent);
      if (nytt != null && nytt !== forra) { HubDiagram.rakna(v, forra); host.dataset.tal = nytt; }
    }
  }
  function matare(host, m) {
    if (!m.matare) return;
    var b = el('div', 'eko-matare'), f = el('div', 'eko-matare-fyll');
    f.style.width = Math.min(100, Math.max(0, m.matare.andel * 100)) + '%';
    if (m.matare.andel > 1) f.classList.add('over');
    b.appendChild(f);
    if (m.matare.borde != null) { var p = el('div', 'eko-matare-takt'); p.style.left = Math.min(100, m.matare.borde * 100) + '%'; b.appendChild(p); }
    host.appendChild(b);
  }
  /** Radens text. Med r.oppna blir den en knapp som gäller hela raden, med r.lank en länk i ny flik. */
  function radText(r, cls) {
    if (r.lank) {
      var a = el('a', (cls ? cls + ' ' : '') + 'rad-oppna', r.text);
      a.href = r.lank; a.target = '_blank'; a.rel = 'noopener noreferrer';
      return a;
    }
    if (!r.oppna) return el('div', cls, r.text);
    var b = el('button', (cls ? cls + ' ' : '') + 'rad-oppna', r.text);
    b.type = 'button'; b.setAttribute('aria-haspopup', 'dialog');
    b.addEventListener('click', r.oppna);
    return b;
  }
  function lista(host, rader, max) {
    var ul = el('ul', 'insikt-lista');
    rader.slice(0, max || 99).forEach(function (r) {
      var li = el('li', r.cls || '');
      li.appendChild(el('span', 'ins-tag', r.tagg || '·'));
      var d = el('div');
      d.appendChild(radText(r));
      if (r.detalj) d.appendChild(el('div', 'ins-detalj', r.detalj));
      li.appendChild(d);
      ul.appendChild(li);
    });
    host.appendChild(ul);
  }
  function staplar(host, delar, fmt) {
    var max = Math.max.apply(null, delar.map(function (d) { return d.v || 0; }).concat([0])) || 1, box = el('div', 'vx-topp');
    delar.forEach(function (d, i) {
      var rad = el('div', 'vx-topp-rad');
      rad.appendChild(el('span', 'vx-topp-namn', d.namn));
      rad.appendChild(el('span', 'vx-topp-v', d.text != null ? d.text : fmt ? fmt(d.v) : String(d.v)));
      var b = el('div', 'vx-topp-bar'), f = el('div', 'vx-topp-fyll ' + (d.cls || ''));
      f.style.setProperty('--w', Math.max(d.v > 0 ? 2 : 0, (d.v || 0) / max * 100) + '%');
      f.style.setProperty('--f', i * 70 + 'ms');
      b.appendChild(f); rad.appendChild(b);
      box.appendChild(rad);
    });
    host.appendChild(box);
  }
  /** Ring (munkdiagram) med andelar och mitten-text. */
  function ring(host, m) {
    var delar = (m.delar || []).filter(function (d) { return d.v > 0; });
    var tot = delar.reduce(function (a, d) { return a + d.v; }, 0);
    var box = el('div', 'vx-ring');
    var R = 54, C = 2 * Math.PI * R, svg = s('svg', { viewBox: '0 0 140 140', class: 'vx-ring-svg', role: 'img', 'aria-label': m.under || '' });
    svg.appendChild(s('circle', { cx: 70, cy: 70, r: R, class: 'vx-ring-bana' }));
    var start = 0;
    delar.forEach(function (d, i) {
      var l = tot ? d.v / tot * C : 0;
      var c = s('circle', { cx: 70, cy: 70, r: R, class: 'vx-ring-del ' + (d.cls || 'f' + (i % 6)), 'stroke-dasharray': Math.max(0, l - 2).toFixed(2) + ' ' + C.toFixed(2), 'stroke-dashoffset': (-start).toFixed(2) });
      c.style.setProperty('--f', i * 90 + 'ms');
      var t = s('title'); t.textContent = d.namn + ': ' + (d.text != null ? d.text : d.v); c.appendChild(t);
      svg.appendChild(c);
      start += l;
    });
    var mitt = el('div', 'vx-ring-mitt');
    mitt.appendChild(el('b', null, m.varde == null ? '–' : String(m.varde)));
    if (m.under) mitt.appendChild(el('span', null, m.under));
    var fig = el('div', 'vx-ring-fig'); fig.append(svg, mitt);
    box.appendChild(fig);
    var leg = el('div', 'vx-ring-leg');
    delar.slice(0, 8).forEach(function (d, i) {
      var r = el('div', 'vx-ring-rad');
      r.appendChild(el('i', 'vx-prov ' + (d.cls || 'f' + (i % 6))));
      r.appendChild(el('span', null, d.namn));
      r.appendChild(el('b', null, tot ? Math.round(d.v / tot * 100) + ' %' : ''));
      leg.appendChild(r);
    });
    box.appendChild(leg);
    if (!delar.length) box.replaceChildren(el('p', 'muted', 'Inget att visa ännu.'));
    host.appendChild(box);
  }

  /** Ritar vald visning. Returnerar false för Auto (kortet ritar själv). */
  function rita(host, m, val) {
    if (!host) return false;
    val = val || vald(host);
    if (!val || val === 'auto') { if (window.HubDiagram) HubDiagram.stoppaVaxla(host); return false; }
    if (val !== 'växlande' && window.HubDiagram) HubDiagram.stoppaVaxla(host);
    host.replaceChildren();
    if (val === 'nyckeltal') {
      stort(host, m); matare(host, m);
      if (m.graf && m.graf.length && window.HubDiagram) { var g = el('div', 'kpi-graf ovs-graf'); host.appendChild(g); HubDiagram.spark(g, m.graf, 'staplar'); }
    } else if (val === 'lista') {
      if (m.rader && m.rader.length) lista(host, m.rader); else host.appendChild(el('p', 'muted', 'Inget att visa just nu.'));
    } else if (val === 'ring') {
      ring(host, m);
    } else if (val === 'staplar' || val === 'diagram') {
      if (m.delar && m.delar.length) staplar(host, m.delar, m.fmt);
      else if (m.graf && m.graf.length && window.HubDiagram) {
        var ch = el('div', 'chart fyll vx-graf'); host.appendChild(ch);
        HubDiagram.rita(ch, m.graf, { fmt: m.fmt || function (x) { return String(Math.round(x)); }, title: m.under || '', typ: 'staplar' });
      } else if (m.rader && m.rader.length) lista(host, m.rader);
      else host.appendChild(el('p', 'muted', 'Inget diagram för det här kortet ännu.'));
    } else if (val === 'växlande') {
      // Huvudtalet först, sedan en rad i taget i stor stil
      var delar = [function (d) { stort(d, m); matare(d, m); }];
      (m.rader || []).slice(0, 6).forEach(function (r) {
        delar.push(function (d) {
          var b = el('div', 'vx-stor ' + (r.cls || ''));
          b.appendChild(el('span', 'ins-tag', r.tagg || '·'));
          b.appendChild(radText(r, 'vx-stor-text'));
          if (r.detalj) b.appendChild(el('div', 'ins-detalj', r.detalj));
          d.appendChild(b);
        });
      });
      if (window.HubDiagram) HubDiagram.vaxla(host, delar.length, function (d, i) { delar[i](d); });
      else delar[0](host);
    } else return false;
    return true;
  }

  window.HubVisning = { rita: rita, vald: vald, lista: lista, radText: radText, staplar: staplar, ring: ring };
})();
