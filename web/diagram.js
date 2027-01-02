/* Savidden Hub – diagram för korten (Design 2026-12-16).
 * Samma data kan visas på flera sätt. Kortets kugghjul väljer layout (data-layouter), annars väljer storleken:
 *   liten 1×1 = nyckeltal, bred 2+×1 = nyckeltal med liten kurva, hög 1×2+ = nyckeltal med kurva under, stor = helt diagram.
 * items: [{ v, label, cls, title, sep }]  (cls: lv-cheap/lv-normal/lv-exp, cur = nu, best, buy …)
 * opts:  { fmt(v) axelvärde, stor(v) stort tal, nyckel: 'nu'|'summa'|'snitt'|'sista', typ: standardtyp, title,
 *          hog: helt diagram även i höga smala kort (mobilen), sikte: linje och yta får ett sikte som följer pekaren, och värden som saknas (null) blir luckor }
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
  // I Androidappen står siffror och staplar rätt direkt: uppräkningen lade ut alla kort på nytt i varje bildruta
  var lugn = window.HubAppen ? { matches: true } : window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };

  /** Animera bara när innehållet faktiskt ändrats (inte vid varje omritning eller synk). */
  function nyttInnehall(host, items, t, matt) {
    var sig = t + ':' + items.length + ':' + items.reduce(function (a, i) { return a + (i.v || 0); }, 0).toFixed(3) + ':' + Math.round((matt ? matt.w : host.clientWidth) / 40) + ':' + Math.round((matt ? matt.h : host.clientHeight) / 40);
    var ny = host.dataset.sig !== sig;
    host.dataset.sig = sig;
    return ny && !lugn.matches;
  }

  /** Räknar upp talet i ett element från förra värdet (eller 0) till det nya. Behåller enhet och decimaler. */
  var NF = {};
  function rakna(elem, fran) {
    if (!elem || lugn.matches) return;
    var text = elem.textContent, m = /-?\d(?:[\d\s\u00a0\u202f]*\d)?(?:,\d+)?/.exec(text);
    if (!m) return;
    var raw = m[0], dec = raw.indexOf(',') >= 0 ? raw.split(',')[1].length : 0;
    var mal = parseFloat(raw.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.'));
    var start = fran == null || !isFinite(fran) ? 0 : fran;
    if (!isFinite(mal) || start === mal) return;
    var nf = NF[dec] || (NF[dec] = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
    elem._utanHojd = true;   // korten läggs ut på nytt först när talet är framme (kort.js)
    var fore = text.slice(0, m.index), efter = text.slice(m.index + raw.length), t0 = null, tid = 900;
    function steg(ts) {
      if (t0 == null) t0 = ts;
      var k = Math.min(1, (ts - t0) / tid), e = 1 - Math.pow(1 - k, 3);
      elem.textContent = fore + nf.format(start + (mal - start) * e) + efter;
      if (k < 1 && elem.isConnected) requestAnimationFrame(steg);
      else { elem._utanHojd = false; elem.textContent = text; }
    }
    requestAnimationFrame(steg);
  }
  /** Talet i ett nyckeltal som siffra, för att kunna räkna upp från det nästa gång. */
  function tal(text) {
    var m = /-?\d[\d\s\u00a0\u202f]*(?:,\d+)?/.exec(text || '');
    return m ? parseFloat(m[0].replace(/[\s\u00a0\u202f]/g, '').replace(',', '.')) : null;
  }

  /* Toningarna till staplarna i de nya korten (kortny.css). Färgerna är variabler, så de följer temat. */
  function toningar() {
    var svg = s('svg', { width: 0, height: 0, 'aria-hidden': 'true' }), defs = s('defs');
    [['grid', 'var(--grid)'], ['cheap', 'var(--cheap)'], ['normal', 'var(--normal)'], ['exp', 'var(--exp)'], ['solar', 'var(--solar)'], ['warn', 'var(--warn)'], ['good', 'var(--good)'],
      ['prognos', 'var(--dov)'], ['nu', 'color-mix(in srgb, rgb(var(--ka, 255 255 255)) 45%, #fff)', .55], ['yta', 'rgb(var(--ka, 255 255 255))', 0, .3]].forEach(function (f) {
      var g = s('linearGradient', { id: 'kg-' + f[0], x1: 0, y1: 0, x2: 0, y2: 1 });
      function stopp(vid, farg, tathet) { var e = s('stop', { offset: vid }); e.style.stopColor = farg; e.style.stopOpacity = tathet; g.appendChild(e); }
      if (f[3]) stopp(0, f[1], f[3]);
      else { stopp(0, 'color-mix(in srgb, ' + f[1] + ' 45%, #fff)', 1); stopp(.035, 'color-mix(in srgb, ' + f[1] + ' 60%, #fff)', 1); stopp(.04, f[1], 1); }
      stopp(1, f[1], f[2] == null ? .22 : f[2]);
      defs.appendChild(g);
    });
    svg.style.position = 'absolute';
    svg.appendChild(defs); document.body.appendChild(svg);
  }
  if (document.body) toningar(); else document.addEventListener('DOMContentLoaded', toningar);
  /* ---------- Ljus och sken i ekonomins diagram (ekoljus.css, bara i de nya korten) ---------- */
  var toner = {}, tonSvg = null, antalToner = 0;
  /** Toningen till en stapel i valfri färg (även var(--…)). Varje färg görs en gång och delas av alla diagram. */
  function ton(farg) {
    if (toner[farg]) return toner[farg];
    if (!tonSvg) { tonSvg = s('svg', { width: 0, height: 0, 'aria-hidden': 'true' }); tonSvg.style.position = 'absolute'; document.body.appendChild(tonSvg); }
    var id = 'lj-ton-' + (++antalToner), g = s('linearGradient', { id: id, x1: 0, y1: 0, x2: 0, y2: 1 });
    [[0, 'color-mix(in srgb, ' + farg + ' 72%, #fff)', 1], [.16, farg, 1], [1, farg, .3]].forEach(function (x) { var e = s('stop', { offset: x[0] }); e.style.stopColor = x[1]; e.style.stopOpacity = x[2]; g.appendChild(e); });
    tonSvg.appendChild(g);
    return (toner[farg] = 'url(#' + id + ')');
  }
  /** Ljuset på staplarnas kanter: vitt i HDR på skärmar som klarar det, annars ett vanligt sken. punkter: { x, y, w, h, farg } i diagrammets mått.
   *  Ger elementen i samma ordning, så att den som ritar kan tända ett av dem (klassen vald). */
  function ljus(host, W, H, punkter) {
    var lager = el('div', 'lj-lager');
    lager.style.aspectRatio = W + ' / ' + H;
    var ut = punkter.map(function (p) {
      var g = el('i', 'lj');
      g.style.left = p.x / W * 100 + '%'; g.style.top = p.y / H * 100 + '%'; g.style.width = p.w / W * 100 + '%'; g.style.height = p.h / H * 100 + '%';
      g.style.setProperty('--c', p.farg);
      lager.appendChild(g);
      return g;
    });
    host.classList.add('har-ljus'); host.appendChild(lager);
    return ut;
  }

  /** Staplarna före nu tonas ner i de nya korten. Inte när nu är sist, då är allt historik. */
  function gatt(items) {
    var nu = items.findIndex(function (it) { return /\bcur\b/.test(it.cls || ''); });
    return nu > 0 && nu < items.length - 1 ? nu : 0;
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
    if (kort && !kort.classList.contains('folj') && st && st !== 'stor' && !(opts.hog && st === 'hog')) return 'nyckeltal';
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

  /** Skenet bakom stapeln för nu. Ett eget element som bara tonar in och ut: då sköter grafikkortet pulsen, i stället för att sidan ritas om 60 gånger i sekunden. */
  function sken(svg, stapel, it) {
    if (!/\bcur\b/.test(it.cls || '')) return;
    var a = { class: 'bar-sken' };
    ['x', 'y', 'width', 'height', 'rx'].forEach(function (k) { if (stapel.hasAttribute(k)) a[k] = stapel.getAttribute(k); });
    svg.appendChild(s('rect', a));
  }
  /* När en hel flik ritas (app.js renderAll) väntar allt som måste veta sin storlek till sist. Då mäts alla rutor på en gång. Annars tvingar varje
     diagram fram en ny utläggning av sidan, för att det förra just har ritats. */
  var ko = null;
  function samla(pa) {
    if (pa) { ko = ko || []; return; }
    var l = ko; ko = null;
    if (!l || !l.length) return;
    l = l.filter(function (x) { return x.nr === x.host._ritnr && x.host.isConnected; });   // ritades rutan om under tiden gäller det sista
    l.forEach(function (x) { x.matt = { w: x.host.clientWidth, h: x.host.clientHeight }; });
    l.forEach(function (x) { try { x.fn(x.matt); } catch (e) { setTimeout(function () { throw e; }); } });   // ett fel i ett diagram stoppar inte resten
  }
  var ritnr = 0;
  /** Sant om fn väntar till samla(false). */
  function senare(host, fn) {
    host._ritnr = ++ritnr;
    if (!ko) return false;
    ko.push({ host: host, nr: ritnr, fn: fn });
    return true;
  }

  /** Liten kurva eller små staplar utan axlar, fyller sin ruta. */
  function spark(host, items, form, matt) {
    if (!matt && senare(host, function (m) { spark(host, items, form, m); })) return;
    var W = Math.max(60, (matt ? matt.w : host.clientWidth) || 200), H = Math.max(24, (matt ? matt.h : host.clientHeight) || 48);
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, class: 'spark', 'aria-hidden': 'true' });
    var vals = items.map(function (i) { return i.v || 0; });
    var max = Math.max.apply(null, vals.concat([0])) || 1, min = Math.min.apply(null, vals.concat([0]));
    var span = (max - min) || 1, n = items.length;
    if (!n) { host.replaceChildren(); return; }
    if (form === 'staplar') {
      var bw = W / n, fore = gatt(items);
      items.forEach(function (it, i) {
        var h = Math.max(1, ((it.v || 0) - Math.min(0, min)) / span * (H - 2));
        var r = s('rect', { x: i * bw + bw * 0.12, y: H - h, width: Math.max(1, bw * 0.76), height: h, rx: Math.min(2, bw * 0.2), class: 'bar ' + (it.cls || 'buy') + (i < fore ? ' gatt' : '') });
        if (it.title) r.appendChild(s('title', {}, it.title));
        sken(svg, r, it);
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
    if (nyttInnehall(host, items, 'spark-' + form, matt)) animera(svg);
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
  function diagram(host, items, opts, form, kort, matt) {
    if (!matt && senare(host, function (m) { diagram(host, items, opts, form, kort, m); })) return;
    var W = Math.max(240, (matt ? matt.w : host.clientWidth) || 1000), H = host.classList.contains('tall') ? 300 : 220;
    if (host.classList.contains('fyll') && kort && !kort.classList.contains('folj')) H = Math.max(110, (matt ? matt.h : host.clientHeight) || H);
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
    var fore = gatt(items), kanter = [];
    items.forEach(function (it, i) {
      var x = L + i * bw;
      if (it.sep) svg.appendChild(s('line', { x1: x, x2: x, y1: T, y2: T + plotH, class: 'day-sep' }));
      if (it.label) svg.appendChild(s('text', { x: px(i), y: H - 8, 'text-anchor': 'middle', class: 'axis' }, it.label));
      if (form === 'staplar') {
        var h = Math.max(0, (it.v || 0) / nice * plotH);
        var r = s('rect', { x: x + bw * 0.1, y: T + plotH - h, width: Math.max(1, bw * 0.8), height: h, class: 'bar ' + (it.cls || '') + (i < fore ? ' gatt' : '') });
        r.appendChild(s('title', {}, it.title || ''));
        sken(svg, r, it);
        svg.appendChild(r);
        if (opts.ljus && h > 3) kanter.push({ x: px(i), y: T + plotH - h + 1, w: bw * .92, h: 10, farg: opts.ljus });
      }
    });
    if (form !== 'staplar') {
      // Sammanhängande delar: [första, sista]. Utan sikte ritas allt som en del, som förut.
      var delar = [];
      if (!opts.sikte) delar.push([0, n - 1]);
      else items.forEach(function (it, i) {
        if (it.v == null) return;
        if (i && items[i - 1].v != null) delar[delar.length - 1][1] = i; else delar.push([i, i]);
      });
      var d = '', ytor = '', botten = T + plotH;
      delar.forEach(function (del) {
        var bit = items.slice(del[0], del[1] + 1).map(function (it, j) { return (j ? 'L' : 'M') + px(del[0] + j).toFixed(1) + ' ' + py(it.v).toFixed(1); }).join(' ');
        d += (d ? ' ' : '') + bit;
        ytor += (ytor ? ' ' : '') + bit + ' L' + px(del[1]).toFixed(1) + ' ' + botten + ' L' + px(del[0]).toFixed(1) + ' ' + botten + ' Z';
      });
      if (form === 'yta') svg.appendChild(s('path', { d: ytor, class: 'yta' }));
      svg.appendChild(s('path', { d: d, class: 'linje' + (opts.sikte ? ' tat' : ''), pathLength: 1 }));
      // Punkter i nivåns färg (pris) och träffytor för tooltip
      items.forEach(function (it, i) {
        var nu = /\bcur\b/.test(it.cls || '');
        if (nu || (n <= 60 && /lv-/.test(it.cls || ''))) svg.appendChild(s('circle', { cx: px(i), cy: py(it.v), r: nu ? 4.5 : 2.6, class: 'punkt ' + (it.cls || '') }));
        if (opts.sikte) return;
        var hit = s('rect', { x: L + i * bw, y: T, width: bw, height: plotH, class: 'traff' });
        hit.appendChild(s('title', {}, it.title || ''));
        svg.appendChild(hit);
      });
    }
    var nytt = nyttInnehall(host, items, form, matt);
    if (nytt) animera(svg);
    host.replaceChildren(svg);
    if (kanter.length) { ljus(host, W, H, kanter); host.lastChild.classList.toggle('tands', nytt); }
    if (opts.sikte && form !== 'staplar') sikte(host, svg, items, { L: L, T: T, bw: bw, W: W, H: H, plotH: plotH, px: px, py: py });
  }

  /** Lodrät linje, punkt och text för värdet närmast pekaren. Texten ligger i ett attribut (inte i DOM-innehållet),
   *  annars skulle kortmotorn räkna om hela layouten vid varje rörelse. */
  function sikte(host, svg, items, m) {
    var g = s('g', { class: 'sikte', visibility: 'hidden' });
    var linje = s('line', { y1: m.T, y2: m.T + m.plotH }), punkt = s('circle', { r: 4 });
    g.appendChild(linje); g.appendChild(punkt);
    svg.appendChild(g);
    var tips = el('div', 'sikte-text');
    tips.hidden = true;
    host.classList.add('har-sikte');
    host.appendChild(tips);
    function dolj() { g.setAttribute('visibility', 'hidden'); tips.hidden = true; }
    function visa(e) {
      var r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * m.W;
      var i = Math.max(0, Math.min(items.length - 1, Math.floor((x - m.L) / m.bw)));
      if (items[i].v == null) { dolj(); return; }
      var cx = m.px(i);
      linje.setAttribute('x1', cx); linje.setAttribute('x2', cx);
      punkt.setAttribute('cx', cx); punkt.setAttribute('cy', m.py(items[i].v));
      g.setAttribute('visibility', 'visible');
      tips.dataset.text = items[i].title || '';
      tips.hidden = false;
      var halv = tips.offsetWidth / 2;
      tips.style.left = Math.max(halv, Math.min(host.clientWidth - halv, cx / m.W * r.width)) + 'px';
    }
    svg.addEventListener('pointermove', visa);
    svg.addEventListener('pointerdown', visa);
    svg.addEventListener('pointerleave', dolj);
  }

  /* ---------- Fler visningar (Niklas 2026-12-19: 3–5 visningsalternativ per kort) ---------- */
  function etikett(it) { var t = String(it.title || it.label || ''), i = t.lastIndexOf(': '); return i > 0 ? t.slice(0, i) : t; }
  function pctText(x) { return Math.round(Math.abs(x) * 100) + ' %'; }

  /** Insikt: vad siffrorna säger i ord (högst, lägst, trend, läget nu mot snittet). */
  function insikt(host, items, opts) {
    var sm = sammanfatta(items, opts);
    if (!sm) { host.replaceChildren(el('p', 'muted', 'Ingen data ännu.')); return; }
    var stor = opts.stor || opts.fmt, box = el('div', 'vx-insikt');
    var top = el('div', 'kpi');
    top.appendChild(el('div', 'kpi-v', stor(sm.varde)));
    top.appendChild(el('div', 'kpi-s', sm.text + (opts.title ? ' · ' + opts.title : '')));
    box.appendChild(top);
    var ul = el('ul', 'insikt-lista');
    function rad(cls, tagg, text) { var li = el('li', cls); li.appendChild(el('span', 'ins-tag', tagg)); li.appendChild(el('div', null, text)); ul.appendChild(li); }
    var giltiga = items.filter(function (i) { return i.v != null && isFinite(i.v); });
    var hog = giltiga.reduce(function (a, b) { return b.v > a.v ? b : a; }, giltiga[0]);
    var lag = giltiga.reduce(function (a, b) { return b.v < a.v ? b : a; }, giltiga[0]);
    if (sm.cur && sm.snitt) {
      var d = sm.cur.v / sm.snitt - 1;
      rad(Math.abs(d) < 0.1 ? 'ins-info' : d > 0 ? 'ins-varning' : 'ins-bra', 'Nu', Math.abs(d) < 0.1 ? 'Nära snittet just nu' : pctText(d) + (d > 0 ? ' över' : ' under') + ' snittet just nu');
    }
    rad('ins-varning', 'Högst', etikett(hog) + ': ' + opts.fmt(hog.v));
    rad('ins-bra', 'Lägst', etikett(lag) + ': ' + opts.fmt(lag.v));
    if (giltiga.length >= 6) {
      var tredje = Math.max(1, Math.floor(giltiga.length / 3));
      var a = giltiga.slice(0, tredje).reduce(function (x, y) { return x + y.v; }, 0) / tredje;
      var b = giltiga.slice(-tredje).reduce(function (x, y) { return x + y.v; }, 0) / tredje;
      if (a > 0) {
        var t = b / a - 1;
        rad(Math.abs(t) < 0.08 ? 'ins-info' : 'ins-info', 'Trend', Math.abs(t) < 0.08 ? 'Ganska jämnt över perioden' : (t > 0 ? 'Stigande' : 'Sjunkande') + ', ' + pctText(t) + ' från början till slutet');
      }
    }
    box.appendChild(ul);
    host.replaceChildren(box);
  }

  /** Mätare: halvcirkel från lägsta till högsta värdet, med läget nu. */
  function matare(host, items, opts) {
    var sm = sammanfatta(items, opts);
    if (!sm) { host.replaceChildren(el('p', 'muted', 'Ingen data ännu.')); return; }
    var giltiga = items.filter(function (i) { return i.v != null && isFinite(i.v); });
    var nu = sm.cur || giltiga[giltiga.length - 1], span = (sm.max - sm.min) || 1;
    var andel = Math.max(0, Math.min(1, (nu.v - sm.min) / span));
    var W = 220, H = 128, R = 92, cx = W / 2, cy = 112;
    function pkt(a) { var v = Math.PI * (1 - a); return (cx + R * Math.cos(v)).toFixed(1) + ' ' + (cy - R * Math.sin(v)).toFixed(1); }
    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'vx-matare', role: 'img', 'aria-label': (opts.title || '') + ' ' + opts.fmt(nu.v) });
    svg.appendChild(s('path', { d: 'M' + pkt(0) + ' A' + R + ' ' + R + ' 0 0 1 ' + pkt(1), class: 'vx-bana' }));
    svg.appendChild(s('path', { d: 'M' + pkt(0) + ' A' + R + ' ' + R + ' 0 0 1 ' + pkt(Math.max(0.001, andel)), class: 'vx-fyll ' + ((nu.cls || '').split(' ').filter(function (c) { return /^lv-|^c-|buy|sell|solar|battery|grid/.test(c); })[0] || ''), pathLength: 1 }));
    var snittA = Math.max(0, Math.min(1, (sm.snitt - sm.min) / span));
    svg.appendChild(s('circle', { cx: pkt(snittA).split(' ')[0], cy: pkt(snittA).split(' ')[1], r: 4, class: 'vx-snitt' }));
    var box = el('div', 'vx-matare-box');
    box.appendChild(svg);
    var tal_ = el('div', 'vx-matare-tal');
    tal_.appendChild(el('b', null, (opts.stor || opts.fmt)(nu.v)));
    tal_.appendChild(el('span', null, sm.cur ? 'nu' : 'senast'));
    box.appendChild(tal_);
    var skala = el('div', 'vx-matare-skala');
    skala.appendChild(el('span', null, opts.fmt(sm.min)));
    skala.appendChild(el('span', null, 'snitt ' + opts.fmt(sm.snitt)));
    skala.appendChild(el('span', null, opts.fmt(sm.max)));
    box.appendChild(skala);
    host.replaceChildren(box);
  }

  /** Topplista: de fem största värdena som liggande staplar. */
  function topplista(host, items, opts) {
    var giltiga = items.filter(function (i) { return i.v != null && isFinite(i.v); }).slice().sort(function (a, b) { return b.v - a.v; });
    if (!giltiga.length) { host.replaceChildren(el('p', 'muted', 'Ingen data ännu.')); return; }
    var max = giltiga[0].v || 1, lista = el('div', 'vx-topp');
    giltiga.slice(0, 5).forEach(function (it, i) {
      var rad = el('div', 'vx-topp-rad');
      rad.appendChild(el('span', 'vx-topp-nr', String(i + 1)));
      rad.appendChild(el('span', 'vx-topp-namn', etikett(it)));
      rad.appendChild(el('span', 'vx-topp-v', opts.fmt(it.v)));
      var b = el('div', 'vx-topp-bar'), f = el('div', 'vx-topp-fyll ' + ((it.cls || '').split(' ')[0] || ''));
      f.style.setProperty('--w', Math.max(2, it.v / max * 100) + '%');
      f.style.setProperty('--f', i * 70 + 'ms');
      b.appendChild(f); rad.appendChild(b);
      lista.appendChild(rad);
    });
    host.replaceChildren(lista);
  }

  /** Växlande: byter mellan flera visningar var 7:e sekund (prickarna visar var man är, klick byter direkt). */
  function vaxla(host, antal, ritaDel) {
    var st = host._vx = host._vx || { i: 0 };
    st.antal = antal; st.rita = ritaDel;
    function visa() {
      var del = el('div', 'vx-del');
      var prickar = el('div', 'vx-prickar');
      for (var n = 0; n < st.antal; n++) {
        var p = el('button', 'vx-prick' + (n === st.i % st.antal ? ' aktiv' : ''));
        p.type = 'button'; p.setAttribute('aria-label', 'Visa del ' + (n + 1));
        (function (n2) { p.addEventListener('click', function (e) { e.stopPropagation(); st.i = n2; visa(); }); })(n);
        prickar.appendChild(p);
      }
      host.replaceChildren(del, prickar);
      st.rita(del, st.i % st.antal);
    }
    visa();
    if (!st.timer) st.timer = setInterval(function () {
      var k = host.closest('.kort');
      if (!host.isConnected || !host._vx || (k && k.dataset.vald && k.dataset.vald !== 'växlande') || (k && !k.dataset.vald)) { clearInterval(st.timer); st.timer = null; host._vx = null; return; }
      if (document.hidden || (k && k.matches(':hover'))) return;
      st.i++; visa();
    }, 7000);
  }
  function stoppaVaxla(host) { if (host._vx) { clearInterval(host._vx.timer); host._vx = null; } }

  /* Diagram i kort som inte visas ritas först när kortet kommer fram. Kortmotorn säger till efter varje utläggning. */
  var sena = [], senaRaf = 0;
  function dolt(kort) { var vy = kort.closest('.view'); return kort.hidden || !!vy && vy.hidden; }
  function ritaSena() {
    if (!sena.length || senaRaf) return;
    // Nästa bildruta: vid ett flikbyte ritar fliken själv om sina diagram först
    senaRaf = requestAnimationFrame(function () {
      senaRaf = 0;
      var kvar = [], nu = [];
      sena.forEach(function (h) { if (h._sen && h.isConnected) (dolt(h.closest('.kort')) ? kvar : nu).push(h); });
      sena = kvar;
      nu.forEach(function (h) { rita(h, h._sen[0], h._sen[1]); });
    });
  }

  function rita(host, items, opts) {
    if (!host) return;
    opts = opts || {};
    var kort = host.closest('.kort');
    host._sen = null;
    host._ritnr = ++ritnr;   // en väntande ritning i samma ruta gäller inte längre
    if (kort && dolt(kort)) {
      host._sen = [items, opts];
      if (sena.indexOf(host) < 0) sena.push(host);
      stoppaVaxla(host);
      return;
    }
    var t = typ(kort, opts);
    host.dataset.typ = t;
    if (kort) kort.dataset.visar = t;
    if (t !== 'växlande') stoppaVaxla(host);
    if (!items.length) { host.replaceChildren(el('p', 'muted', 'Ingen data ännu.')); return; }
    if (t === 'växlande') {
      var former = ['nyckeltal', opts.typ === 'linje' || opts.typ === 'yta' ? 'linje' : 'staplar', 'insikt', 'topplista'];
      vaxla(host, former.length, function (del, i) {
        var f = former[i];
        if (f === 'nyckeltal') nyckeltal(del, items, opts, null);
        else if (f === 'insikt') insikt(del, items, opts);
        else if (f === 'topplista') topplista(del, items, opts);
        else { del.classList.add('vx-graf'); del.style.height = Math.max(110, Math.min(260, host.clientHeight - 30)) + 'px'; diagram(del, items, opts, f, kort); }
      });
      return;
    }
    if (t === 'insikt') insikt(host, items, opts);
    else if (t === 'mätare') matare(host, items, opts);
    else if (t === 'topplista') topplista(host, items, opts);
    else if (t === 'tabell') tabell(host, items, opts);
    else if (t === 'nyckeltal') nyckeltal(host, items, opts, kort);
    else diagram(host, items, opts, t === 'linje' || t === 'yta' ? t : 'staplar', kort);
  }

  window.HubDiagram = { vaxla: vaxla, stoppaVaxla: stoppaVaxla, insikt: insikt, topplista: topplista, ton: ton, ljus: ljus, rita: rita, samla: samla, sena: ritaSena, spark: spark, typ: typ, niceMax: niceMax, rakna: rakna, tal: tal, animera: animera, lugn: function () { return lugn.matches; } };
})();
