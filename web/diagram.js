/* Savidden Hub – diagram för korten (Design 2026-12-16).
 * Samma data kan visas på flera sätt. Kortets kugghjul väljer layout (data-layouter), annars väljer storleken:
 *   liten 1×1 = nyckeltal, bred 2+×1 = nyckeltal med liten kurva, hög 1×2+ = nyckeltal med kurva under, stor = helt diagram.
 * items: [{ v, label, cls, title, sep }]  (cls: lv-cheap/lv-normal/lv-exp, cur = nu, best, buy …)
 * opts:  { fmt(v) axelvärde, stor(v) stort tal, nyckel: 'nu'|'summa'|'snitt'|'sista', typ: standardtyp, title }
 */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs, text) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    if (text != null) e.textContent = text;
    return e;
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  var lugn = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  /** Animera bara när innehållet faktiskt ändrats (inte vid varje omritning eller synk). */
  function nyttInnehall(host, items, t) {
    var sig = t + ':' + items.length + ':' + items.reduce(function (a, i) { return a + (i.v || 0); }, 0).toFixed(3) + ':' + Math.round(host.clientWidth / 40) + ':' + Math.round(host.clientHeight / 40);
    var ny = host.dataset.sig !== sig;
    host.dataset.sig = sig;
    return ny && !lugn.matches;
  }

  /** Räknar upp talet i ett element från förra värdet (eller 0) till det nya. Behåller enhet och decimaler. */
  function rakna(elem, fran) {
    if (!elem || lugn.matches) return;
    var text = elem.textContent, m = /-?\d[\d\s\u00a0\u202f]*(?:,\d+)?/.exec(text);
    if (!m) return;
    var raw = m[0], dec = raw.indexOf(',') >= 0 ? raw.split(',')[1].length : 0;
    var mal = parseFloat(raw.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
    var start = fran == null || !isFinite(fran) ? 0 : fran;
    if (!isFinite(mal) || start === mal) return;
    var nf = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    var fore = text.slice(0, m.index), efter = text.slice(m.index + raw.length), t0 = null, tid = 900;
    function steg(ts) {
      if (t0 == null) t0 = ts;
      var k = Math.min(1, (ts - t0) / tid), e = 1 - Math.pow(1 - k, 3);
      elem.textContent = fore + nf.format(start + (mal - start) * e) + efter;
      if (k < 1 && elem.isConnected) requestAnimationFrame(steg);
      else elem.textContent = text;
    }
    requestAnimationFrame(steg);
  }
  /** Talet i ett nyckeltal som siffra, för att kunna räkna upp från det nästa gång. */
  function tal(text) {
    var m = /-?\d[\d\s\u00a0\u202f]*(?:,\d+)?/.exec(text || '');
    return m ? parseFloat(m[0].replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')) : null;
  }

  function niceMax(v) {
    if (!(v > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    var steps = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10];
    for (var i = 0; i < steps.length; i++) if (n <= steps[i]) return steps[i] * p;
    return 10 * p;
  }

  /** Vilken visning kortet ska ha just nu. */
  function typ(kort, opts) {
    var v = kort && kort.dataset.vald;
    if (v && v !== 'auto') return v;
    var st = kort && kort.dataset.storlek;
    if (kort && !kort.classList.contains('folj') && st && st !== 'stor') return 'nyckeltal';
    return opts.typ || 'staplar';
  }

  function sammanfatta(items, opts) {
    var vals = items.map(function (i) { return i.v; }).filter(function (v) { return v != null && isFinite(v); });
    if (!vals.length) return null;
    var sum = vals.reduce(function (a, b) { return a + b; }, 0);
    var cur = items.filter(function (i) { return /\bcur\b/.test(i.cls || ''); })[0];
    var n = opts.nyckel || 'summa', varde, text;
    if (n === 'nu' && cur) { varde = cur.v; text = 'Nu'; }
    else if (n === 'snitt' || (n === 'nu' && !cur)) { varde = sum / vals.length; text = 'Snitt'; }
    else if (n === 'sista') { varde = vals[vals.length - 1]; text = 'Senast'; }
    else { varde = sum; text = 'Totalt'; }
    return { varde: varde, text: text, min: Math.min.apply(null, vals), max: Math.max.apply(null, vals), snitt: sum / vals.length, cur: cur };
  }

  /** Liten kurva eller små staplar utan axlar, fyller sin ruta. */
  function spark(host, items, form) {
    var W = Math.max(60, host.clientWidth || 200), H = Math.max(24, host.clientHeight || 48);
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'spark', 'aria-hidden': 'true' });
    var vals = items.map(function (i) { return i.v || 0; });
    var max = Math.max.apply(null, vals.concat([0])) || 1, min = Math.min.apply(null, vals.concat([0]));
    var span = (max - min) || 1, n = items.length;
    if (!n) { host.replaceChildren(); return; }
    if (form === 'staplar') {
      var bw = W / n;
      items.forEach(function (it, i) {
        var h = Math.max(1, ((it.v || 0) - Math.min(0, min)) / span * (H - 2));
        var r = s('rect', { x: i * bw + bw * 0.12, y: H - h, width: Math.max(1, bw * 0.76), height: h, rx: Math.min(2, bw * 0.2), class: 'bar ' + (it.cls || 'buy') });
        if (it.title) r.appendChild(s('title', {}, it.title));
        svg.appendChild(r);
      });
    } else {
      var px = function (i) { return n === 1 ? W / 2 : i / (n - 1) * (W - 6) + 3; };
      var py = function (v) { return H - 3 - ((v || 0) - min) / span * (H - 8); };
      var d = items.map(function (it, i) { return (i ? 'L' : 'M') + px(i).toFixed(1) + ' ' + py(it.v).toFixed(1); }).join(' ');
      svg.appendChild(s('path', { d: d + ' L' + px(n - 1).toFixed(1) + ' ' + H + ' L' + px(0).toFixed(1) + ' ' + H + ' Z', class: 'yta' }));
      svg.appendChild(s('path', { d: d, class: 'linje', pathLength: 1 }));
      items.forEach(function (it, i) {
        if (/\bcur\b/.test(it.cls || '')) svg.appendChild(s('circle', { cx: px(i), cy: py(it.v), r: 3.5, class: 'punkt nu' }));
      });
    }
    if (nyttInnehall(host, items, 'spark-' + form)) animera(svg);
    host.replaceChildren(svg);
  }

  /** Staplar växer upp en i taget, linjer dras från vänster, ytor tonas in. */
  function animera(svg) {
    svg.classList.add('anim');
    var bars = svg.querySelectorAll('.bar'), n = bars.length;
    Array.prototype.forEach.call(bars, function (b, i) { b.style.setProperty('--f', (Math.min(600, n * 12) * i / Math.max(1, n)) + 'ms'); });
  }

  function nyckeltal(host, items, opts, kort) {
    var sm = sammanfatta(items, opts);
    if (!sm) { host.replaceChildren(el('p', 'muted', 'Ingen data ännu.')); return; }
    var stor = opts.stor || opts.fmt;
    var box = el('div', 'kpi med-graf');
    var forra = host.dataset.tal ? Number(host.dataset.tal) : null;
    var v = el('div', 'kpi-v' + (sm.cur && opts.nyckel === 'nu' ? ' ' + (sm.cur.cls || '').split(' ')[0] : ''), stor(sm.varde));
    var under = sm.text + ' · min ' + opts.fmt(sm.min) + ' · max ' + opts.fmt(sm.max) + (sm.text !== 'Snitt' ? ' · snitt ' + opts.fmt(sm.snitt) : '');
    box.appendChild(v);
    box.appendChild(el('div', 'kpi-s', under));
    var st = kort && kort.dataset.storlek, utanGraf = st === 'liten' && (!kort.dataset.vald || kort.dataset.vald === 'auto');
    host.replaceChildren(box);
    var nyttTal = tal(v.textContent);
    if (nyttTal !== forra) { rakna(v, forra); host.dataset.tal = nyttTal; }
    if (!utanGraf) {
      var g = el('div', 'kpi-graf');
      box.appendChild(g);
      spark(g, items, opts.typ === 'linje' || opts.typ === 'yta' ? 'linje' : 'staplar');
    }
  }

  function tabell(host, items, opts) {
    var wrap = el('div', 'table-wrap'), t = el('table'), head = el('tr');
    head.appendChild(el('th', null, 'Period'));
    head.appendChild(el('th', null, opts.title || 'Värde'));
    var rows = items.map(function (it) {
      var tr = el('tr'), txt = String(it.title || it.label || ''), i = txt.lastIndexOf(': ');
      tr.appendChild(el('td', null, i > 0 ? txt.slice(0, i) : txt));
      tr.appendChild(el('td', null, i > 0 ? txt.slice(i + 2) : opts.fmt(it.v)));
      if (/\bcur\b/.test(it.cls || '')) tr.className = 'nu';
      return tr;
    });
    t.replaceChildren.apply(t, [head].concat(rows));
    wrap.appendChild(t);
    host.replaceChildren(wrap);
  }

  /** Staplar, linje eller yta med axlar. */
  function diagram(host, items, opts, form, kort) {
    var W = Math.max(240, host.clientWidth || 1000), H = host.classList.contains('tall') ? 300 : 220;
    if (host.classList.contains('fyll') && kort && !kort.classList.contains('folj')) H = Math.max(110, host.clientHeight || H);
    var L = 44, R = 8, T = 10, B = 28;
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img', 'aria-label': opts.title || '' });
    var max = Math.max.apply(null, items.map(function (i) { return i.v || 0; })) || 1;
    var nice = niceMax(max), plotH = H - T - B, n = items.length, bw = (W - L - R) / n;
    for (var g = 0; g <= 4; g++) {
      var y = T + plotH - plotH * g / 4;
      svg.appendChild(s('line', { x1: L, x2: W - R, y1: y, y2: y, class: 'grid' }));
      svg.appendChild(s('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', class: 'axis' }, opts.fmt(nice * g / 4)));
    }
    var px = function (i) { return L + i * bw + bw / 2; };
    var py = function (v) { return T + plotH - Math.max(0, (v || 0)) / nice * plotH; };
    items.forEach(function (it, i) {
      var x = L + i * bw;
      if (it.sep) svg.appendChild(s('line', { x1: x, x2: x, y1: T, y2: T + plotH, class: 'day-sep' }));
      if (it.label) svg.appendChild(s('text', { x: px(i), y: H - 8, 'text-anchor': 'middle', class: 'axis' }, it.label));
      if (form === 'staplar') {
        var h = Math.max(0, (it.v || 0) / nice * plotH);
        var r = s('rect', { x: x + bw * 0.1, y: T + plotH - h, width: Math.max(1, bw * 0.8), height: h, class: 'bar ' + (it.cls || '') });
        r.appendChild(s('title', {}, it.title || ''));
        svg.appendChild(r);
      }
    });
    if (form !== 'staplar') {
      var d = items.map(function (it, i) { return (i ? 'L' : 'M') + px(i).toFixed(1) + ' ' + py(it.v).toFixed(1); }).join(' ');
      if (form === 'yta') svg.appendChild(s('path', { d: d + ' L' + px(n - 1).toFixed(1) + ' ' + (T + plotH) + ' L' + px(0).toFixed(1) + ' ' + (T + plotH) + ' Z', class: 'yta' }));
      svg.appendChild(s('path', { d: d, class: 'linje', pathLength: 1 }));
      // Punkter i nivåns färg (pris) och träffytor för tooltip
      items.forEach(function (it, i) {
        var nu = /\bcur\b/.test(it.cls || '');
        if (nu || (n <= 60 && /lv-/.test(it.cls || ''))) svg.appendChild(s('circle', { cx: px(i), cy: py(it.v), r: nu ? 4.5 : 2.6, class: 'punkt ' + (it.cls || '') }));
        var hit = s('rect', { x: L + i * bw, y: T, width: bw, height: plotH, class: 'traff' });
        hit.appendChild(s('title', {}, it.title || ''));
        svg.appendChild(hit);
      });
    }
    if (nyttInnehall(host, items, form)) animera(svg);
    host.replaceChildren(svg);
  }

  function rita(host, items, opts) {
    if (!host) return;
    opts = opts || {};
    var kort = host.closest('.kort'), t = typ(kort, opts);
    host.dataset.typ = t;
    if (kort) kort.dataset.visar = t;
    if (!items.length) { host.replaceChildren(el('p', 'muted', 'Ingen data ännu.')); return; }
    if (t === 'tabell') tabell(host, items, opts);
    else if (t === 'nyckeltal') nyckeltal(host, items, opts, kort);
    else diagram(host, items, opts, t === 'linje' || t === 'yta' ? t : 'staplar', kort);
  }

  window.HubDiagram = { rita: rita, spark: spark, typ: typ, niceMax: niceMax, rakna: rakna, tal: tal, animera: animera, lugn: function () { return lugn.matches; } };
})();
