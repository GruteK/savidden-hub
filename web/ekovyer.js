/* Savidden Hub – vyerna i avdelningen Ekonomi som kom från gamla ekonomisidan (Niklas 2026-12-29: "Allt som saknas"):
 * varningar, månad för månad, analys, kommande, räkningar, mat, elkostnad och sparande. Räknar inget själv, det gör
 * ekoberakna.js. Ekonomidata ligger bara i minnet. ekonomi.js startar vyerna med HubEkoVyer.start(C) och ritar med rita(vy). */
(function () {
  'use strict';
  var K = window.HubEkoRakna, E = window.HubEkoKort, el = E.el, kr = K.kr, nf = K.nf, C, state;
  var $ = function (id) { return document.getElementById(id); };
  var FARG = ['var(--grid)', 'var(--solar)', 'var(--battery)', '#b48be8', 'var(--roda)', '#8fb573'], GRA = 'var(--ljus)';
  var MINA = { em: { typ: 'Utgift', kat: '', sok: '', n: 50 }, ea: '12', ec: { kat: '' }, eh: { extra: ['rest', 'snabb', 'cafe', 'alk'] }, ew: { co: '', buffert: 10, inkomst: false } };

  /* ---------- delar ---------- */
  function lagg(id, nodes) { var h = $(id); if (h) h.replaceChildren.apply(h, nodes.filter(Boolean)); return h; }
  function knapp(text, fn, cls) { var b = el('button', 'knapp' + (cls ? ' ' + cls : ''), text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function not(text) { return el('p', 'dov small', text); }
  function tal(l, v, s, cls) { var c = el('div', 'card'); c.append(el('div', 'label', l), el('div', 'value' + (cls ? ' ' + cls : ''), v)); if (s) c.appendChild(el('div', 'sub', s)); return c; }
  function talrad(lista) { var h = el('div', 'cards'); h.append.apply(h, lista.filter(Boolean)); return h; }
  function klick(nod, fn, titel) {
    nod.classList.add('klick'); nod.tabIndex = 0; if (titel) nod.title = titel;
    if (nod.tagName !== 'TR') nod.setAttribute('role', 'button');
    nod.addEventListener('click', fn);
    nod.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target === nod) { e.preventDefault(); fn(); } });
    return nod;
  }
  /** Tabell. rader: listor av celler (text, nod eller { t, cls }). klickar(i) = det som händer när en rad trycks. */
  function tabell(rubriker, rader, num, klickar, titel) {
    var t = el('table'), hr = el('tr'), w = el('div', 'table-wrap');
    rubriker.forEach(function (h, i) { hr.appendChild(el('th', num.indexOf(i) >= 0 ? 'num' : null, h)); });
    t.appendChild(hr);
    rader.forEach(function (r, ri) {
      var tr = el('tr');
      r.forEach(function (c, i) {
        var o = c && c.t !== undefined ? c : { t: c }, td = el('td', [num.indexOf(i) >= 0 ? 'num' : '', o.cls || ''].join(' ').trim() || null);
        if (o.t && o.t.nodeType) td.appendChild(o.t); else td.textContent = o.t == null ? '' : String(o.t);
        tr.appendChild(td);
      });
      var fn = klickar && klickar(ri); if (fn) klick(tr, fn, titel);
      t.appendChild(tr);
    });
    if (!rader.length) { var tr0 = el('tr'), td0 = el('td', 'dov', 'Inget att visa.'); td0.colSpan = rubriker.length; tr0.appendChild(td0); t.appendChild(tr0); }
    w.appendChild(t); return w;
  }
  function tipsLista(lista) {
    var u = el('ul', 'insikt-lista');
    lista.forEach(function (t) {
      var li = el('li', t.k === 'good' ? 'ins-bra' : t.k ? 'ins-varning' : 'ins-info'), d = el('div');
      d.append(el('b', null, t.titel), el('div', 'ins-detalj', t.text));
      li.append(el('span', 'ins-tag', t.k === 'good' ? 'Bra' : t.k === 'bad' ? 'Viktigt' : t.k ? 'Obs' : 'Info'), d); u.appendChild(li);
    });
    return u;
  }
  /** Liggande staplar: { n, v, text, farg, under, klick }. */
  function staplar(lista, max) {
    var h = el('div', 'ev-staplar'), mx = max || Math.max.apply(null, lista.map(function (x) { return x.v; }).concat([1]));
    lista.forEach(function (x) {
      var r = el('div', 'ev-stapel'), b = el('div', 'ev-bana'), i = el('i'), u = el('u', 'lj lj-spets');
      i.style.width = u.style.left = Math.max(0, Math.min(100, x.v / mx * 100)) + '%'; u.hidden = !(x.v > 0); if (x.farg) { i.style.background = x.farg; b.style.setProperty('--c', x.farg); }
      var n = el('span', 'ev-namn', x.n); if (x.under) n.appendChild(el('em', null, ' ' + x.under));
      b.append(i, u); r.append(n, b, el('b', null, x.text)); if (x.klick) klick(r, x.klick, 'Visa raderna'); h.appendChild(r);
    });
    return h;
  }
  function forklaring(lista) { var h = el('div', 'ev-forkl small dov'); lista.forEach(function (x) { var s = el('span'); if (x[1]) { var i = el('i'); i.style.background = i.style.color = x[1]; s.appendChild(i); } s.appendChild(document.createTextNode(x[0])); h.appendChild(s); }); return h; }

  /* ---------- diagram ---------- */
  function s(tag, a, text) { var e = document.createElementNS('http://www.w3.org/2000/svg', tag); Object.keys(a || {}).forEach(function (k) { e.setAttribute(k, a[k]); }); if (text != null) e.textContent = text; return e; }
  function steg(mx) { var p = Math.pow(10, Math.floor(Math.log10(mx / 4 || 1))), v = p * 10; [1, 2, 2.5, 5].some(function (f) { if (f * p * 4 >= mx) { v = f * p; return true; } return false; }); return v; }
  function yta(host, mx, titel) {
    var W = Math.max(280, host.clientWidth || 700), H = 240, m = { W: W, H: H, L: 48, R: 8, T: 10, B: 26 };
    m.pw = W - m.L - m.R; m.ph = H - m.T - m.B; m.topp = steg(mx || 1) * 4; m.y = function (v) { return m.T + m.ph - m.ph * Math.max(0, v) / m.topp; };
    m.svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img', 'aria-label': titel });
    for (var g = 0; g <= 4; g++) { var y = m.y(m.topp * g / 4); m.svg.append(s('line', { x1: m.L, x2: W - m.R, y1: y, y2: y, class: 'grid' }), s('text', { x: m.L - 6, y: y + 4, 'text-anchor': 'end', class: 'axis' }, nf(0).format(m.topp * g / 4))); }
    return m;
  }
  /* Staplarna ligger i en grupp per färg, så att skenet räknas en gång för alla månader. Ljuset på kanterna (ekoljus.css) syns bara i de nya korten. */
  function skikt(m, serier) { return serier.map(function (q) { var g = s('g', { class: 'ek-serie' }); g.style.setProperty('--c', q.farg); m.svg.appendChild(g); return g; }); }
  function stapel(m, lag, farg, x, y, w, h, svag) {
    var r = s('rect', { x: x, y: y, width: w, height: h, rx: 1.5, class: 'ek-st' });
    r.style.setProperty('--ton', window.HubDiagram.ton(farg)); r.style.setProperty('--y0', m.T + m.ph + 'px'); if (svag) r.style.opacity = .5;
    lag.appendChild(r);
  }
  /** Lägger in diagrammet. kanter: [{ x, y, w, farg, g }], g = månadens grupp, som tänder ljuset när man pekar på den. Staplarna växer bara upp när innehållet är nytt. */
  function visaDiagram(host, m, kanter) {
    var sig = m.W + ':' + kanter.map(function (k) { return k.x.toFixed(0) + ',' + k.y.toFixed(0); }).join(' '), nytt = host.dataset.ljsig !== sig && !window.HubDiagram.lugn();
    host.dataset.ljsig = sig;
    host.replaceChildren(m.svg); m.svg.classList.toggle('ek-nytt', nytt);
    window.HubDiagram.ljus(host, m.W, m.H, kanter.map(function (k) { return { x: k.x, y: k.y, w: k.w, h: k.h || 10, farg: k.farg }; })).forEach(function (e, i) {
      var g = kanter[i].g; if (!g) { e.classList.add('vald'); return; }
      function pa() { e.classList.add('vald'); } function av() { e.classList.remove('vald'); }
      g.addEventListener('pointerenter', pa); g.addEventListener('pointerleave', av); g.addEventListener('focus', pa); g.addEventListener('blur', av);
    });
    host.lastChild.classList.toggle('tands', nytt);
  }
  /** Staplar i lager. perioder: { l, tip, delar: { namn: v }, svag, klick }, serier: [{ n, farg }]. */
  function lager(id, perioder, serier, fmt, titel) {
    var host = $(id); if (!host) return; fmt = fmt || kr;
    if (!perioder.length) { host.replaceChildren(not('Ingen data ännu.')); return; }
    function tot(p) { return serier.reduce(function (a, x) { return a + (p.delar[x.n] || 0); }, 0); }
    var m = yta(host, Math.max.apply(null, perioder.map(tot)), titel), gw = m.pw / perioder.length, bw = Math.min(30, gw * 0.7), var_ = Math.ceil(perioder.length * 46 / m.pw), lag = skikt(m, serier), kanter = [];
    perioder.forEach(function (p, i) {
      var g = s('g', {}), y = m.T + m.ph, x = m.L + gw * i + (gw - bw) / 2, rader = serier.filter(function (q) { return p.delar[q.n] > 0; });
      g.appendChild(s('title', {}, p.tip + (p.svag ? ' (pågår)' : '') + ': ' + fmt(tot(p)) + (serier.length > 1 ? '\n' + rader.map(function (q) { return q.n + ': ' + fmt(p.delar[q.n]); }).join('\n') : '')));
      rader.forEach(function (q) { var h = m.ph * p.delar[q.n] / m.topp; stapel(m, lag[serier.indexOf(q)], q.farg, x, y - h, bw, Math.max(0.5, h - 1), p.svag); y -= h; });
      if (m.T + m.ph - y > 3) kanter.push({ x: x + bw / 2, y: y + 1, w: bw * 1.2, farg: rader[rader.length - 1].farg, g: g });
      g.appendChild(s('rect', { x: m.L + gw * i, y: m.T, width: gw, height: m.ph, class: 'traff' }));
      if (p.klick && tot(p) > 0) { klick(g, p.klick); g.setAttribute('aria-label', 'Visa ' + p.tip); }
      m.svg.appendChild(g);
      if (i % var_ === 0) m.svg.appendChild(s('text', { x: m.L + gw * i + gw / 2, y: m.H - 7, 'text-anchor': 'middle', class: 'axis' }, p.l));
    });
    visaDiagram(host, m, kanter);
  }
  /** Inkomster bredvid utgifter per månad. */
  function parvis(id, perioder, titel) {
    var host = $(id), mx = 1; perioder.forEach(function (p) { mx = Math.max(mx, p.a, p.b); });
    var m = yta(host, mx, titel), gw = m.pw / perioder.length, bw = Math.min(18, gw * 0.36), var_ = Math.ceil(perioder.length * 46 / m.pw), lag = skikt(m, [{ farg: 'var(--battery)' }, { farg: 'var(--warn)' }]), kanter = [];
    perioder.forEach(function (p, i) {
      var mitt = m.L + gw * i + gw / 2, g = s('g', {});
      g.appendChild(s('title', {}, p.tip + '\nInkomster: ' + kr(p.a) + '\nUtgifter: ' + kr(p.b) + '\nKvar: ' + kr(p.a - p.b)));
      [[p.a, mitt - bw - 1, 'var(--battery)'], [p.b, mitt + 1, 'var(--warn)']].forEach(function (q, n) {
        var h = m.ph * Math.max(0, q[0]) / m.topp; stapel(m, lag[n], q[2], q[1], m.T + m.ph - h, bw, h);
        if (h > 3) kanter.push({ x: q[1] + bw / 2, y: m.T + m.ph - h + 1, w: bw * 1.25, farg: q[2], g: g });
      });
      g.appendChild(s('rect', { x: m.L + gw * i, y: m.T, width: gw, height: m.ph, class: 'traff' })); klick(g, p.klick); g.setAttribute('aria-label', 'Visa ' + p.tip); m.svg.appendChild(g);
      if (i % var_ === 0) m.svg.appendChild(s('text', { x: mitt, y: m.H - 7, 'text-anchor': 'middle', class: 'axis' }, p.l));
    });
    visaDiagram(host, m, kanter);
  }
  /** År mot år: en linje per år över månaderna. varde(k) = summan för månaden eller 0. */
  function arMotAr(id, ar, varde, titel) {
    var host = $(id), alla = []; ar.forEach(function (y) { for (var i = 1; i <= 12; i++) alla.push(varde(y + '-' + ('0' + i).slice(-2))); });
    var m = yta(host, Math.max.apply(null, alla.concat([1])), titel), f = arFarg(ar), kanter = [];
    E.MAN.forEach(function (n, i) { m.svg.appendChild(s('text', { x: m.L + 8 + (m.pw - 16) * i / 11, y: m.H - 7, 'text-anchor': 'middle', class: 'axis' }, n)); });
    ar.forEach(function (y, yi) {
      var d = '', ps = []; for (var i = 0; i < 12; i++) { var k = y + '-' + ('0' + (i + 1)).slice(-2), v = varde(k); if (v > 0) { var x = m.L + 8 + (m.pw - 16) * i / 11, yy = m.y(v); d += (d ? 'L' : 'M') + x.toFixed(1) + ' ' + yy.toFixed(1); ps.push([x, yy, k, v]); } }
      var sist = yi === ar.length - 1, p;
      if (sist && ps.length > 1) { p = s('path', { d: d + 'L' + ps[ps.length - 1][0].toFixed(1) + ' ' + (m.T + m.ph) + 'L' + ps[0][0].toFixed(1) + ' ' + (m.T + m.ph) + 'Z', class: 'ek-yta' }); p.style.setProperty('--ton', window.HubDiagram.ton(f[yi])); m.svg.appendChild(p); }
      if (sist && ps.length) { var q0 = ps[ps.length - 1]; kanter.push({ x: q0[0], y: q0[1], w: 18, h: 18, farg: f[yi] }); }
      p = s('path', { class: sist ? 'ek-linje' : 'ek-aldre', d: d || 'M0 0', fill: 'none', 'stroke-width': sist ? 2.6 : 1.7, 'stroke-linejoin': 'round' }); p.style.stroke = f[yi]; p.style.setProperty('--c', f[yi]); m.svg.appendChild(p);
      ps.forEach(function (q) { var c = s('circle', { cx: q[0], cy: q[1], r: 3.4 }); c.style.fill = f[yi]; c.appendChild(s('title', {}, K.lang(q[2]) + ': ' + kr(q[3]))); m.svg.appendChild(c); });
    });
    visaDiagram(host, m, kanter);
  }
  function arFarg(ar) { return [GRA, 'var(--grid)', 'var(--battery)', 'var(--solar)'].slice(4 - ar.length); }

  /** Poängen i en ring av streck med ljus i spetsen. Utan de nya korten syns bara talet, som förut. */
  function poang(p, ruta_) {
    var h = talrad([ruta_]), r = el('div', 'ek-ring'), v = p / 100 * 2 * Math.PI, l = el('i', 'lj');
    r.setAttribute('aria-hidden', 'true'); r.style.setProperty('--del', p / 100); r.style.setProperty('--c', p >= 60 ? 'var(--good)' : p < 40 ? 'var(--bad)' : 'var(--warn)');
    l.style.left = 50 + 45 * Math.sin(v) + '%'; l.style.top = 50 - 45 * Math.cos(v) + '%';
    r.append(el('u'), l, el('b', null, String(p))); h.classList.add('ek-poang'); h.prepend(r);
    return h;
  }

  /* ---------- rutor (dialog) ---------- */
  function stang() { $('eko-ruta').close(); }
  function ruta(titel, nodes, knappar, bred) {
    var d = $('eko-ruta'), rad = el('div', 'eko-dlg-knappar');
    rad.append.apply(rad, (knappar || []).concat([el('span', 'sp'), knapp('Stäng', stang)]).filter(Boolean));
    d.classList.toggle('bred', !!bred); d.setAttribute('aria-label', titel);
    d.replaceChildren.apply(d, [el('h2', null, titel)].concat(nodes.filter(Boolean), [rad]));
    if (!d.open) d.showModal(); d.scrollTop = 0;
    return d;
  }
  function falt(etikett, inp) { var l = el('label', 'ev-falt', etikett); l.appendChild(inp); return l; }
  function inmat(v, a) { var i = el('input'); i.value = v == null ? '' : v; i.autocomplete = 'off'; Object.keys(a || {}).forEach(function (k) { i[k] = a[k]; }); return i; }
  function valj(lista, v) { var e = el('select'); lista.forEach(function (x) { var o = el('option', null, x[1]); o.value = x[0]; e.appendChild(o); }); e.value = v; return e; }
  /** En knapp som sparar: låser sig, visar felet i status och kör klart(svar) när det gått bra. */
  function sparKnapp(text, status, gor, klart, cls) {
    var b = knapp(text, function () {
      var p; try { p = gor(); } catch (e) { status.textContent = e.message; status.className = 'small error'; return; }
      if (!p) return;
      b.disabled = true; status.textContent = 'Sparar…'; status.className = 'small dov';
      p.then(function (x) { b.disabled = false; status.textContent = ''; klart(x); }, function (e) { b.disabled = false; status.textContent = e.message; status.className = 'small error'; });
    }, cls === undefined ? 'prim' : cls);
    return b;
  }
  /** Lista med köp eller inkomster. En rad öppnar transaktionen. */
  function visaRader(titel, rader, extra) {
    var l = rader.slice().sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : b.v - a.v; }), tot = K.summa(l, function (r) { return r.v; }), ar = {};
    l.forEach(function (r) { ar[r.d.slice(0, 4)] = (ar[r.d.slice(0, 4)] || 0) + r.v; });
    var ys = Object.keys(ar).sort().reverse().map(function (y) { return y + ': ' + kr(ar[y]); }).join(' · ');
    ruta(titel, [not(l.length + (l.length === 1 ? ' tillfälle' : ' tillfällen') + ', totalt ' + kr(tot) + (l.length ? ', snitt ' + kr(tot / l.length) : '') + (ys ? '. ' + ys : '') + '. Klicka på en rad för att ändra den.'), radTabell(l.slice(0, 400)), l.length > 400 ? not('Visar de 400 senaste.') : null], extra, true);
  }
  function radTabell(l) {
    return tabell(['Datum', 'Vem', 'Företag', 'Beskrivning', 'Kategori', 'Belopp'], l.map(function (r) { return [r.d, r.pn, r.co, { t: r.desc, cls: 'ev-bryt' }, r.cat, kr(r.r[5], 2)]; }), [5], function (i) { return function () { oppna(l[i]); }; });
  }
  function oppna(x) { if ($('eko-ruta').open) stang(); C.oppnaTx({ r: x.r, vem: x.pn, pid: x.p }); }
  function visaAter(x) {
    visaRader(x.co + ', återkommande', R().utg().filter(function (r) { return r.co.toLowerCase() === x.co.toLowerCase(); }), [knapp('Inte återkommande, räkna som inköp', function () { stang(); norec(x.co, true); })]);
  }
  function norec(namn, pa) { var o = {}; o[namn.toLowerCase()] = pa; spara({ norec: o }).catch(function () {}); }
  function visaStick(o, k) {
    var o2 = R().utg().filter(function (r) { return r.cat === o.c && K.mk(r.d) === k; }), st = el('span', 'small');
    ruta(o.c + ', ' + K.lang(k), [el('p', null, kr(o.v) + ' hittills. ' + (o.snitt >= 1 ? 'Vanligtvis blir det ' + kr(o.snitt) + ' per månad, högst ' + kr(o.max) + ' de senaste månaderna. Det är alltså ' + nf(1).format(o.v / o.snitt) + ' gånger så mycket.' : 'Normalt har ni ingen kostnad i den här kategorin.')),
      radTabell(o2.sort(function (a, b) { return b.v - a.v; })), el('h3', null, 'Tidigare månader'), tabell(['Månad', 'Kostnad'], o.hist.map(function (h) { return [K.lang(h.m), h.v ? kr(h.v) : '–']; }), [1]), st],
      [sparKnapp(o.vantad ? 'Ta bort markeringen' : 'Det här är väntat', st, function () { var v = {}; v[k + '|' + o.c] = !o.vantad; return spara({ vantade: v }); }, stang)], true);
  }
  function visaFaren() {
    var st = el('p', 'small'), lista = R().faren(), t = (state.d.trans.kategorier || {});
    ruta('Faren', [not('Allt som innehåller Faren hålls utanför er ekonomi. Här kan du ta med enstaka poster, till exempel en julklapp. Välj kategori och tryck Räkna med, så räknas posten som vanlig utgift eller inkomst.'), st,
      tabell(['Datum', 'Beskrivning', 'Belopp', 'Status', ''], lista.map(function (f) {
        var x = f.x, kats = (t[x.p] || []).filter(function (c) { return c !== 'Intern överföring' && c !== 'Lön'; }); if (kats.indexOf('Privat & Swish') < 0) kats = ['Privat & Swish'].concat(kats);
        var sel = valj(kats.map(function (c) { return [c, c]; }), f.med && kats.indexOf(x.cat) >= 0 ? x.cat : 'Privat & Swish'), h = el('div', 'calc');
        if (!f.med) h.appendChild(sel);
        h.appendChild(sparKnapp(f.med ? 'Ta bort igen' : 'Räkna med', st, function () { return C.api('ekoSparaEgen', { agare: x.p, tx: { datum: x.d, beskrivning: x.r[1], foretag: x.r[2], typ: x.typ, belopp: x.a, kategori: f.med ? '' : sel.value, egen: '', anteckning: '', nyttForetag: '', ta_bort: f.med } }); },
          function () { stang(); C.laddaAllt(true).then(visaFaren); }, f.med ? '' : 'prim'));
        return [x.d, { t: x.desc, cls: 'ev-bryt' }, kr(x.a, 2), f.med ? 'Medräknad (' + x.cat + ')' : 'Utanför ekonomin', h];
      }), [2])], [], true);
  }

  /* ---------- data ---------- */
  var cache = {};
  function idag() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function R() {
    var d = state.d, n = [d.trans, d.inst, d.sparande, d.konton, d.elrakning, idag()];
    if (!cache.r || n.some(function (x, i) { return x !== cache.n[i]; })) cache = { n: n, r: K.skapa({ trans: d.trans, inst: d.inst, sparande: d.sparande, konton: d.konton, elrakning: d.elrakning, idag: n[5] }) };
    return cache.r;
  }
  /** Sparar en ändring i inställningarna. Svaret är alla inställningar, så allt som bygger på dem ritas om. */
  function spara(andring) { return C.api('ekoSparaInst', andring).then(function (x) { state.d.inst = x; if (window.HubEkoFtg) window.HubEkoFtg.glom(); C.renderAll(); return x; }, function (e) { C.meddela(e.message); throw e; }); }
  function ar() { return state.arAlla ? '' : state.ar; }
  function iPeriod(d) { return state.arAlla || d.slice(0, 4) === state.ar; }
  function vemOk(p) { return state.vem === 'alla' || p === state.vem; }
  function periodText() { return state.arAlla ? 'alla år' : state.ar; }
  function kolPers(o, f) { return R().vem.map(function (p) { return kr((f ? f(o) : o.p)[p.id] || 0); }); }
  function katFarg(rader) {
    var t = {}, f = {}; rader.forEach(function (r) { t[r.cat] = (t[r.cat] || 0) + r.v; });
    var ord = Object.keys(t).sort(function (a, b) { return t[b] - t[a]; }); ord.forEach(function (c, i) { f[c] = FARG[i] || GRA; });
    return { ord: ord, f: f, t: t };
  }
  /** De sex största kategorierna får egen färg, resten slås ihop till Övriga i diagrammet. */
  function lagerKat(id, A, man, F, senast, titel, pavaljd) {
    var stora = F.ord.slice(0, FARG.length), fler = F.ord.length > stora.length, serier = stora.map(function (c) { return { n: c, farg: F.f[c] }; }); if (fler) serier.push({ n: 'Övriga', farg: GRA });
    lager(id, man.map(function (k) {
      var m = A.M[k] || { kat: {} }, d = {}; Object.keys(m.kat).forEach(function (c) { var n = stora.indexOf(c) >= 0 ? c : 'Övriga'; d[n] = (d[n] || 0) + m.kat[c]; });
      return { l: K.kort(k), tip: K.lang(k), delar: d, svag: K.pagar(k, senast), klick: pavaljd && function () { pavaljd(k); } };
    }), serier, null, titel);
    return forklaring(serier.map(function (x) { return [x.n, x.farg]; }).concat(man.some(function (k) { return K.pagar(k, senast); }) ? [['Månaden som pågår är blekare', '']] : []));
  }
  function senaste24(man) { return state.arAlla ? man.slice(-24) : man; }

  /* ---------- varningar ---------- */
  function ga(g) {
    if (g.flik) C.visaFlik(g.flik); else if (g.ater) visaAter(g.ater); else if (g.stick) visaStick(g.stick, g.manad); else if (g.tx) oppna(g.tx); else if (g.faren) visaFaren(); else if (g.saldo) saldoRuta(g.saldo.agare, g.saldo.k);
  }
  function varnRad(v, full) {
    var r = el('div', 'ev-varn ' + (v.av ? 'av' : v.k)), t = el('div'), kn = el('div', 'ev-varn-kn');
    t.append(el('b', null, v.titel), el('div', 'small dov', v.text));
    if (v.ga && !v.av) kn.appendChild(knapp(v.ga.l, function () { ga(v.ga); }));
    if (full) kn.appendChild(knapp(v.av ? 'Visa igen' : 'Dölj', function () { var o = {}; o[v.nyckel] = !v.av; spara({ dis: o }).catch(function () {}); }));
    r.append(t, kn); return r;
  }
  function ritaVarnKort() {
    var V = redo() ? R().varningar() : [], pa = V.filter(function (v) { return !v.av; }), h = $('eo-varn'); if (!h) return;
    $('eo-varn-info').textContent = !redo() ? '' : pa.length ? pa.length + ' st' : 'inga just nu';
    lagg('eo-varn', !redo() ? [not('Hämtar…')] : pa.length ? pa.slice(0, 3).map(function (v) { return varnRad(v); }).concat([knapp(pa.length > 3 ? 'Visa alla ' + pa.length : 'Visa varningarna', function () { C.visaFlik('ev'); })]) : [el('p', 'good', 'Allt ser bra ut.')]);
  }
  function redo() { return !!(state.d.trans && state.d.inst && state.d.inst.ext); }
  function ritaVarningar() {
    var V = R().varningar(), grupper = ['Konton', 'Betalningar', 'Budget', 'Granskning'];
    grupper.forEach(function (g) {
      var l = V.filter(function (v) { return v.grupp === g && !v.av; }), id = 'ev-' + g.toLowerCase();
      $(id + '-info').textContent = l.length ? l.length + ' st' : ''; lagg(id, l.length ? l.map(function (v) { return varnRad(v, true); }) : [not('Inget att visa här.')]);
    });
    var av = V.filter(function (v) { return v.av; });
    lagg('ev-dolda', [not('Dölj gömmer en varning tills något ändras, till exempel nästa månad eller ett nytt saldo. Dolda varningar gäller er båda.')].concat(av.length ? av.map(function (v) { return varnRad(v, true); }) : [not('Inga dolda varningar.')]));
  }

  /* ---------- månad för månad ---------- */
  function ritaMan() {
    var M = MINA.em, ut = M.typ === 'Utgift', r = R(), bas = (ut ? r.utg() : r.ink()), ord = M.sok.toLowerCase().split(/\s+/).filter(Boolean), senast = r.sist(bas);
    var kats = {}; bas.forEach(function (x) { kats[x.cat] = 1; }); if (M.kat && !kats[M.kat]) M.kat = '';
    var sel = $('em-kat'); sel.replaceChildren.apply(sel, [['', 'Alla kategorier']].concat(Object.keys(kats).sort(function (a, b) { return a.localeCompare(b, 'sv'); }).map(function (c) { return [c, c]; })).map(function (x) { var o = el('option', null, x[1]); o.value = x[0]; return o; })); sel.value = M.kat;
    Array.prototype.forEach.call($('em-typ').children, function (b) { b.classList.toggle('active', b.dataset.v === M.typ); });
    var pq = bas.filter(function (x) { if (!vemOk(x.p)) return false; var h = (x.co + ' ' + x.desc + ' ' + x.cat + ' ' + x.not).toLowerCase(); return ord.every(function (o) { return h.indexOf(o) >= 0; }); });
    var utanKat = pq.filter(function (x) { return iPeriod(x.d); }), val = utanKat.filter(function (x) { return !M.kat || x.cat === M.kat; }), A = r.perManad(val), hela = A.man.filter(function (k) { return !K.pagar(k, senast); });
    var tot = K.summa(val, function (x) { return x.v; }), stor = val.reduce(function (a, x) { return !a || x.v > a.v ? x : a; }, null), sista = hela[hela.length - 1], fore = sista && A.M[K.plusM(sista, -1)], spann = hela.length ? (+sista.slice(0, 4) - +hela[0].slice(0, 4)) * 12 + +sista.slice(5) - +hela[0].slice(5) + 1 : 1;
    $('em-info').textContent = periodText() + (senast ? ', senast ' + K.dagNamn(senast) : '');
    lagg('em-kpi', [tal('Totalt', kr(tot), val.length + (ut ? ' utgifter' : ' inkomster')), tal('Snitt per månad', kr(K.summa(hela, function (k) { return A.M[k].tot; }) / spann), hela.length ? 'över ' + spann + ' hela månader' : 'inga hela månader än'),
      tal('Senaste hela månaden', sista ? kr(A.M[sista].tot) : '–', sista ? K.lang(sista) + (fore ? ', ' + (Math.abs(A.M[sista].tot - fore.tot) / fore.tot < 0.005 ? 'oförändrat' : (A.M[sista].tot >= fore.tot ? 'upp ' : 'ner ') + K.pct(Math.abs(A.M[sista].tot - fore.tot) / fore.tot)) : '') : ''), tal('Största enskilda', stor ? kr(stor.v) : '–', stor ? stor.co + ', ' + stor.d : '')]);
    var F = katFarg(val), rub = ut ? 'Utgifter' : 'Inkomster';
    C.rubrik('em-diagram', rub + ' per månad');
    var fk = lagerKat('em-diagram', A, senaste24(A.man), F, senast, rub + ' per månad', function (k) { visaRader(rub + ' ' + K.lang(k), val.filter(function (x) { return K.mk(x.d) === k; })); }); lagg('em-forkl', [fk]);
    var G = katFarg(utanKat), gt = K.summa(utanKat, function (x) { return x.v; }) || 1;
    lagg('em-katlista', [staplar(G.ord.slice(0, 14).map(function (c) { return { n: c, v: G.t[c], text: kr(G.t[c]) + ' · ' + K.pct(G.t[c] / gt), farg: G.f[c], klick: function () { visaRader(c + ', ' + periodText(), utanKat.filter(function (x) { return x.cat === c; })); } }; }))]);
    lagg('em-stallen', [topp(val, 14)]); C.rubrik('em-stallen', ut ? 'Största mottagare' : 'Största källor');
    var Y = r.perManad(pq.filter(function (x) { return !M.kat || x.cat === M.kat; })), pn = r.vem.map(function (p) { return p.namn; });
    lagg('em-ar', [tabell(['År', 'Totalt', 'Snitt/månad'].concat(pn, ['Förändring']), Object.keys(Y.Y).sort().reverse().map(function (y) {
      var o = Y.Y[y], j = r.arsJmf(pq.filter(function (x) { return !M.kat || x.cat === M.kat; }).map(function (x) { return { m: K.mk(x.d), v: x.v }; }), y, o.man);
      return [y, kr(o.tot), kr(o.tot / Object.keys(o.man).length)].concat(kolPers(o), [j.text]);
    }), [1, 2, 3, 4, 5, 6])]);
    lagg('em-man', [tabell(['Månad', 'Totalt'].concat(pn), A.man.slice().reverse().slice(0, 24).map(function (k) { return [K.lang(k) + (K.pagar(k, senast) ? ' (pågår)' : ''), kr(A.M[k].tot)].concat(kolPers(A.M[k])); }), [1, 2, 3, 4], function (i) { var k = A.man.slice().reverse()[i]; return function () { visaRader(rub + ' ' + K.lang(k), val.filter(function (x) { return K.mk(x.d) === k; })); }; })]);
    var l = val.slice().sort(function (a, b) { return a.d < b.d ? 1 : a.d > b.d ? -1 : 0; });
    lagg('em-rader', [radTabell(l.slice(0, M.n)), l.length > M.n ? knapp('Visa fler (' + (l.length - M.n) + ' kvar)', function () { M.n += 100; C.renderAll(); }) : null]);
    lagg('em-kolla', ut ? [] : r.ovanliga().filter(function (o) { return vemOk(o.x.p) && iPeriod(o.x.d); }).slice(0, 8).map(function (o) { return varnRad({ k: o.stor ? 'bad' : 'warn', titel: (o.x.co !== '(okänd)' ? o.x.co : o.x.desc) + ' ' + kr(o.x.v), text: K.dagNamn(o.x.d) + ' ' + o.x.d.slice(0, 4) + ', ' + o.x.pn + '. ' + o.text, ga: { tx: o.x, l: 'Granska' } }); }));
  }
  /* ---------- en månad (gamla sidans Aktuellt) ---------- */
  function ritaManaden() {
    var r = R(), utg = r.utg(), ink = r.ink(), senast = r.sist(utg.concat(ink)), nu = K.mk(senast || r.idag), man = {};
    utg.forEach(function (x) { man[K.mk(x.d)] = 1; }); man[nu] = 1; man = Object.keys(man).sort().reverse().slice(0, 36);
    var k = man.indexOf(MINA.ed) >= 0 ? MINA.ed : nu, fj = K.plusM(k, -1), sel = $('ed-man'), dag = K.pagar(k, senast) ? +senast.slice(8) : 31;
    sel.replaceChildren.apply(sel, man.map(function (m) { var o = el('option', null, K.lang(m)); o.value = m; return o; })); sel.value = k;
    function i(m) { return function (x) { return K.mk(x.d) === m && vemOk(x.p); }; } function s(l) { return K.summa(l, function (x) { return x.v; }); }
    var U = utg.filter(i(k)), I = ink.filter(i(k)), Sp = r.alla().filter(function (x) { return x.typ === 'Sparande' && !x.bort && i(k)(x); }), F = utg.filter(function (x) { return i(fj)(x) && +x.d.slice(8) <= dag; });
    var a = s(I), b = s(U), c = s(Sp), diff = b - s(F);
    $('ed-info').textContent = 'senaste transaktion ' + K.dagNamn(senast);
    lagg('ed-kpi', [tal('Inkomster', kr(a), I.length ? '' : 'inga inkomster än'), tal('Utgifter', kr(b), F.length ? (Math.abs(diff) < 1 ? 'lika mycket som' : kr(Math.abs(diff)) + (diff > 0 ? ' mer än' : ' mindre än')) + (dag < 31 ? ' vid samma tid i ' : ' i ') + K.manad(fj) : ''),
      tal('Kvar efter utgifter', kr(a - b), '', a - b < 0 ? 'bad' : 'good'), tal('Sparat', kr(c), a > 0 ? K.pct(c / a, 1) + ' av inkomsten' : '')]);
    var dagar = []; for (var n = 1; n <= K.dagarI(k); n++) dagar.push(k + '-' + ('0' + n).slice(-2));
    parvis('ed-diagram', dagar.map(function (d) { function p(x) { return x.d === d; } return { l: String(+d.slice(8)), tip: K.dagNamn(d), a: s(I.filter(p)), b: s(U.filter(p)), klick: function () { ruta(K.dagNamn(d) + ' ' + d.slice(0, 4), [not('Inkomster ' + kr(s(I.filter(p))) + ', utgifter ' + kr(s(U.filter(p))) + '. Klicka på en rad för att ändra den.'), radTabell(I.concat(U).filter(p))], [], true); } }; }), 'Inkomster och utgifter per dag');
    lagg('ed-forkl', [forklaring([['Inkomster', 'var(--battery)'], ['Utgifter', 'var(--warn)']])]);
    var G = katFarg(U), titel = ', ' + K.lang(k);
    lagg('ed-kat', [G.ord.length ? staplar(G.ord.slice(0, 8).map(function (q) { var l = U.filter(function (x) { return x.cat === q; }); return { n: q, under: r.vem.map(function (p) { var v = s(l.filter(function (x) { return x.p === p.id; })); return v ? p.namn + ' ' + kr(v) : ''; }).filter(Boolean).join(', '), v: G.t[q], text: kr(G.t[q]), farg: G.f[q], klick: function () { visaRader(q + titel, l); } }; })) : not('Inga utgifter den här månaden.')]);
    var kanda = U.filter(function (x) { return x.co && x.co !== 'Övriga inköp' && x.co !== '(okänd)'; }); lagg('ed-stallen', [kanda.length ? topp(kanda, 8, K.lang(k)) : not('Inga igenkända ställen den här månaden.')]);
    lagg('ed-kop', [radTabell(U.slice().sort(function (x, y) { return y.v - x.v; }).slice(0, 8))]);
    var t = r.tips(); lagg('ed-tips', [t.length ? tipsLista(t) : not('Inget särskilt just nu.'), not('Tipsen jämför de senaste hela månaderna.')]);
  }
  /** De största företagen i en lista med rader. */
  function topp(rader, n, period) {
    var S = {}; rader.forEach(function (x) { var o = S[x.co] || (S[x.co] = { v: 0, n: 0 }); o.v += x.v; o.n++; });
    return staplar(Object.keys(S).sort(function (a, b) { return S[b].v - S[a].v; }).slice(0, n).map(function (c) { return { n: c, under: S[c].n + ' st', v: S[c].v, text: kr(S[c].v), klick: function () { visaRader(c + ', ' + (period || periodText()), rader.filter(function (x) { return x.co === c; })); } }; }));
  }

  /* ---------- analys ---------- */
  function ritaAnalys() {
    var r = R(), H = r.helhet(MINA.ea);
    Array.prototype.forEach.call($('ea-period').children, function (b) { b.classList.toggle('active', b.dataset.v === MINA.ea); });
    if (!H) { $('ea-info').textContent = ''; lagg('ea-kpi', [not('Det finns inte tillräckligt med data än. Analysen bygger på avslutade månader.')]); return; }
    $('ea-info').textContent = H.n + ' hela månader, ' + K.kort(H.man[0]) + ' till ' + K.kort(H.man[H.n - 1]);
    lagg('ea-kpi', [tal('Snittinkomst', kr(H.sInk), 'per månad'), tal('Snittutgifter', kr(H.sUtg), 'per månad'), tal('Över i snitt', kr(H.netto), 'per månad efter utgifter', H.netto < 0 ? 'bad' : 'good'), tal('Sparkvot', K.pct(H.kvot, 1), kr(H.sSpar) + ' sparat per månad', H.kvot >= 0.1 ? 'good' : ''),
      tal('Sparkapital', H.kapital != null ? kr(H.kapital) : '–', H.buffert != null ? 'räcker ' + nf(1).format(H.buffert) + ' månader' : '')]);
    var p = H.poang;
    lagg('ea-halsa', [poang(p, tal('Poäng av 100', String(p), p >= 80 ? 'Mycket stark' : p >= 60 ? 'Stabil' : p >= 40 ? 'Okej, men kan bli bättre' : 'Behöver ses över', p >= 60 ? 'good' : p < 40 ? 'bad' : '')),
      staplar(H.delar.map(function (x) { return { n: x.n, v: x.p, text: K.pct(x.p), farg: x.p >= 0.75 ? 'var(--good)' : x.p >= 0.4 ? 'var(--warn)' : 'var(--bad)' }; }), 1), not(H.delar.map(function (x) { return x.n + ': ' + x.t; }).join('. ') + '.')]);
    var tr = r.trender(H); lagg('ea-trend', [tr.length ? tipsLista(tr) : not('Det behövs minst 4 avslutade månader för att se trender.')]);
    parvis('ea-diagram', H.man.map(function (k, i) { return { l: K.kort(k), tip: K.lang(k), a: H.ink[i], b: H.utg[i], klick: function () { visaRader('Utgifter ' + K.lang(k), r.utg().filter(function (x) { return K.mk(x.d) === k; })); } }; }), 'Inkomster och utgifter');
    lagg('ea-forkl', [forklaring([['Inkomster', 'var(--battery)'], ['Utgifter', 'var(--warn)']])]);
    var med = {}; H.man.forEach(function (k) { med[k] = 1; });
    lagg('ea-kat', [tabell(['Kategori', 'Snitt/mån', 'Andel', 'Senaste 3 mån', 'Förändring', 'Utveckling'], H.kat.map(function (c) {
      var ch = c.f3 > 0 ? (c.l3 - c.f3) / c.f3 : null, sp = el('div', 'ev-spark'); sp._serie = c.serie;
      return [c.c, kr(c.snitt), K.pct(c.andel, 1), kr(c.l3), { t: ch == null ? '–' : (Math.abs(ch) < 0.005 ? '' : ch > 0 ? '+' : '−') + K.pct(Math.abs(ch)), cls: ch == null || Math.abs(ch) < 0.05 ? '' : ch > 0 ? 'bad' : 'good' }, sp];
    }), [1, 2, 3, 4], function (i) { var c = H.kat[i].c; return function () { visaRader(c, r.utg().filter(function (x) { return x.cat === c && med[K.mk(x.d)]; })); }; })]);
    $('ea-kat').querySelectorAll('.ev-spark').forEach(function (h) { window.HubDiagram.spark(h, h._serie.map(function (v) { return { v: v }; }), 'linje'); });
    lagg('ea-fast', [talrad([tal('Per månad', kr(H.fast), H.ater.length + ' återkommande'), tal('Per år', kr(H.fast * 12)), tal('Av inkomsten', H.sInk > 0 ? K.pct(H.fastAndel) : '–', H.fastAndel > 0.5 ? 'högt' : 'rörligt utrymme ' + kr(Math.max(0, H.sInk - H.fast)), H.fastAndel > 0.5 ? 'bad' : '')]),
      staplar(H.ater.slice(0, 8).map(function (x) { return { n: x.co, under: x.cat, v: x.manad, text: r.ca(x, x.manad), klick: function () { visaAter(x); } }; })), knapp('Öppna Kommande', function () { C.visaFlik('eu'); })]);
    function del(f) { var tot = K.summa(H.vem, function (q) { return q[f]; }) || 1; return staplar(H.vem.filter(function (q) { return q[f] || q.id !== 'gem'; }).map(function (q) { return { n: q.namn, v: q[f] / tot, text: kr(q[f] / H.n) + ' · ' + K.pct(q[f] / tot) }; }), 1); }
    lagg('ea-vem', [el('h3', null, 'Inkomster'), del('ink'), el('h3', null, 'Utgifter'), del('utg'), not('Snitt per månad i perioden.')]);
    lagg('ea-vecka', [staplar(['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag'].map(function (n, i) { return { n: n, v: H.vecka[i], text: kr(H.vecka[i]) }; })), not('Snitt per dag. Återkommande kostnader, överföringar och enskilda köp över 5 000 kr är borträknade.')]);
    var arS = H.sSpar * 12, om5 = H.kapital || 0; for (var i = 0; i < 5; i++) om5 = om5 * 1.05 + arS;
    lagg('ea-prognos', [tabell(['På ett år', 'Belopp'], [['Inkomster', kr(H.sInk * 12)], ['Utgifter', kr(H.sUtg * 12)], ['Över efter utgifter', kr(H.netto * 12)], ['Nysparande', kr(arS)]].concat(H.kapital != null ? [['Sparkapital om 12 mån, utan avkastning', kr(H.kapital + arS)], ['Sparkapital om 5 år, med 5 % avkastning per år', kr(om5)]] : []), [1]), not('Bygger på snittet i perioden. Avkastningen på 5 % är bara ett räkneexempel.')]);
    lagg('ea-tips', [tipsLista(r.rad(H))]);
  }

  /* ---------- kommande ---------- */
  function ritaKommande() {
    var r = R(), L = r.ater().lista, I = r.kommande().filter(function (i) { return vemOk(i.x.p) || i.x.p === 'båda'; }), nu = K.mk(r.idag), dgr = r.paminn().days;
    function sum(f) { return K.summa(I.filter(f), function (i) { return i.v; }); }
    var rest = sum(function (i) { return K.mk(i.d) <= nu; }), nasta = sum(function (i) { return K.mk(i.d) > nu; }), sena = I.filter(function (i) { return i.sen; }).length, mo = K.summa(L, function (x) { return x.manad; });
    lagg('eu-kpi', [tal('Väntas resten av månaden', kr(rest), 'inom ' + dgr + ' dagar totalt ' + kr(rest + nasta)), tal('Nästa månad', kr(nasta), 'väntas dras'), tal('Återkommande per månad', kr(mo), kr(mo * 12) + ' per år'), tal('Ej sett än', String(sena), sena ? 'borde ha dragits redan' : 'allt väntat har dragits', sena ? 'bad' : 'good')]);
    lagg('eu-lista', [tabell(['Datum', 'Namn', 'Kategori', 'Vem', 'Belopp', 'Status'], I.map(function (i) { return [K.dagNamn(i.d), i.x.co, i.x.cat, r.namn(i.x.p), r.ca(i.x, i.v), { t: i.sen ? 'Ej sett än' : 'Väntas', cls: i.sen ? 'bad' : '' }]; }), [4], function (n) { return function () { visaAter(I[n].x); }; }),
      not('Hittas automatiskt: kostnader som återkommer i minst 4 av de senaste 12 månaderna. Mat och restaurang ingår inte. Datum och belopp är en prognos. Ej sett än betyder att betalningen borde ha skett men inte syns i importerna.')]);
    var V = {}; I.forEach(function (i) { var k = K.mk(i.d) + '|' + Math.ceil(+i.d.slice(8, 10) / 7); V[k] = (V[k] || 0) + i.v; });
    lagg('eu-vecka', [staplar(Object.keys(V).sort().map(function (k) { var p = k.split('|'), a = (p[1] - 1) * 7 + 1; return { n: a + '–' + Math.min(K.dagarI(p[0]), a + 6) + ' ' + K.manad(p[0]), v: V[k], text: kr(V[k]) }; }))]);
    var t = r.kommandeTips(); lagg('eu-tips', [t.length ? tipsLista(t) : not('Inget särskilt just nu.')]);
    function lista(id, l) {
      $(id + '-info').textContent = l.length + ' st, ' + kr(K.summa(l, function (x) { return x.manad; })) + ' per månad';
      lagg(id, [tabell(['Namn', 'Kategori', 'Vem', 'Per månad', 'Per år', 'Dras ca', 'Prisändring'], l.map(function (x) { var c = Math.abs(x.andr) >= 0.05 && x.n >= 3 ? x.andr : 0; return [x.co, x.cat, r.namn(x.p), r.ca(x, x.manad), kr(x.ar), x.dag + ':e', { t: c ? (c > 0 ? '+' : '−') + K.pct(Math.abs(c)) : '–', cls: c > 0 ? 'bad' : c < 0 ? 'good' : '' }]; }), [3, 4, 6], function (i) { return function () { visaAter(l[i]); }; })]);
    }
    var sub = L.filter(function (x) { return x.fast && x.manad <= 1500; }); lista('eu-pren', sub); lista('eu-ovrigt', L.filter(function (x) { return sub.indexOf(x) < 0; }));
    var nr = Object.keys(r.ext.norec || {});
    lagg('eu-inte', nr.length ? [not('Räknas som inköp, inte återkommande. Tryck för att räkna som återkommande igen:'), (function () { var h = el('div', 'calc'); nr.forEach(function (n) { h.appendChild(knapp(n + ' ✕', function () { norec(n, false); })); }); return h; })()] : [not('Inget är undantaget. Klicka på en kostnad i listorna för att ta bort den härifrån.')]);
  }

  /* ---------- räkningar ---------- */
  function ritaRakningar() {
    var r = R(), alla = r.rakningar(), M = MINA.ec, senast = r.sist(alla), sel = $('ec-kat'), F = katFarg(alla); if (M.kat && !F.t[M.kat]) M.kat = '';
    sel.replaceChildren.apply(sel, [['', 'Alla kategorier']].concat(F.ord.map(function (c) { return [c, c]; })).map(function (x) { var o = el('option', null, x[1]); o.value = x[0]; return o; })); sel.value = M.kat;
    var bas = alla.filter(function (x) { return vemOk(x.p) && (!M.kat || x.cat === M.kat); }), val = bas.filter(function (x) { return iPeriod(x.d); }), A = r.perManad(val), B = r.perManad(bas), tot = K.summa(val, function (x) { return x.v; });
    function hel(l) { return l.filter(function (k) { return !K.pagar(k, senast); }); }
    var hm = hel(A.man), bh = hel(B.man), l = bh[bh.length - 1], f = bh[bh.length - 2], d = f ? B.M[l].tot - B.M[f].tot : 0, dyr = A.man.slice().sort(function (a, b) { return A.M[b].tot - A.M[a].tot; })[0];
    $('ec-info').textContent = periodText() + (senast ? ', senast ' + K.dagNamn(senast) : '');
    lagg('ec-kpi', [tal('Totalt', kr(tot), val.length + ' betalningar'), tal('Snitt per månad', hm.length ? kr(K.summa(hm, function (k) { return A.M[k].tot; }) / hm.length) : '–', hm.length + ' hela månader'), tal('Senaste hela månad', l ? kr(B.M[l].tot) : '–', l ? K.lang(l) + (f ? ', ' + (d >= 0 ? 'upp ' : 'ner ') + kr(Math.abs(d)) : '') : ''), tal('Dyraste månad', dyr ? kr(A.M[dyr].tot) : '–', dyr ? K.lang(dyr) : '')]
      .concat(state.vem === 'alla' ? r.vem.map(function (p) { var v = K.summa(val.filter(function (x) { return x.p === p.id; }), function (x) { return x.v; }); return tal(p.namn, kr(v), tot ? K.pct(v / tot) + ' av räkningarna' : ''); }) : []));
    lagg('ec-forkl', [lagerKat('ec-diagram', A, senaste24(A.man), F, senast, 'Räkningar per månad', function (k) { visaRader('Räkningar ' + K.lang(k), val.filter(function (x) { return x.m === k; })); })]);
    var ys = Object.keys(B.Y).sort().slice(-4); arMotAr('ec-armot', ys, function (k) { return B.M[k] ? B.M[k].tot : 0; }, 'Räkningar år mot år'); lagg('ec-armot-forkl', [forklaring(ys.map(function (y, i) { return [y, arFarg(ys)[i]]; }))]);
    var t = r.rakningTips(bas, senast); lagg('ec-tips', [t.length ? tipsLista(t) : not('För lite data än.')]);
    var G = katFarg(val); lagg('ec-katlista', [staplar(G.ord.map(function (c) { return { n: c, v: G.t[c], text: kr(G.t[c]), farg: F.f[c], klick: function () { visaRader(c + ', ' + periodText(), val.filter(function (x) { return x.cat === c; })); } }; }))]);
    lagg('ec-stallen', [topp(val, 12)]);
    lagg('ec-ar', [tabell(['År', 'Totalt'].concat(r.vem.map(function (p) { return p.namn; }), ['Förändring']), Object.keys(B.Y).sort().reverse().map(function (y) { var o = B.Y[y], n = Object.keys(o.man).length; return [y + (n < 12 ? ' (' + n + ' mån)' : ''), kr(o.tot)].concat(kolPers(o), [jmfCell(r.arsJmf(bas, y, o.man))]); }), [1, 2, 3, 4, 5])]);
    lagg('ec-rader', [radTabell(val.slice().sort(function (a, b) { return a.d < b.d ? 1 : -1; }).slice(0, 200)), val.length > 200 ? not('Visar de 200 senaste av ' + val.length + '.') : null]);
  }
  function jmfCell(j) { return { t: j.text, cls: j.v > 0.01 ? 'bad' : j.v < -0.01 ? 'good' : '' }; }

  /* ---------- mat ---------- */
  function ritaMat() {
    var r = R(), alla = r.mat(), X = MINA.eh.extra, senast = r.sist(alla), bas = alla.filter(function (x) { return vemOk(x.p); }), val = bas.filter(function (x) { return iPeriod(x.d); }), M = r.matMan(val), ms = Object.keys(M).sort(), hela = ms.filter(function (k) { return !K.pagar(k, senast); });
    var spann = hela.length ? (+hela[hela.length - 1].slice(0, 4) - +hela[0].slice(0, 4)) * 12 + +hela[hela.length - 1].slice(5) - +hela[0].slice(5) + 1 : 1;
    function sum(g, l) { return K.summa(l || ms, function (k) { return M[k].v[g] || 0; }); }
    function exSum(l) { return K.summa(X, function (g) { return sum(g, l); }); }
    Array.prototype.forEach.call($('eh-extra').querySelectorAll('input'), function (i) { i.checked = X.indexOf(i.value) >= 0; });
    var liv = sum('liv'), ex = exSum(), nb = K.summa(ms, function (k) { return r.besok(M[k]); }), ute = sum('rest') + sum('snabb') + sum('cafe');
    $('eh-info').textContent = periodText() + (senast ? ', senast ' + K.dagNamn(senast) : '');
    lagg('eh-kpi', [tal('Livsmedel', kr(liv), 'snitt ' + kr(sum('liv', hela) / spann) + ' per månad'), tal('Onödigt', kr(ex), 'snitt ' + kr(exSum(hela) / spann) + ' per månad'), tal('Andel onödigt', liv + ex > 0 ? K.pct(ex / (liv + ex)) : '–', 'av ' + kr(liv + ex) + ' totalt'), tal('Besök', nf(0).format(nb), nb ? 'snitt ' + kr(ute / nb) + ' per besök' : 'restaurang, snabbmat, café')]);
    var G = ['liv', 'rest', 'snabb', 'cafe', 'alk'], fg = { liv: FARG[0], rest: FARG[1], snabb: FARG[4], cafe: FARG[2], alk: FARG[3] };
    function per(gs, f) { return senaste24(ms).map(function (k) { var d = {}; gs.forEach(function (g) { d[K.MAT[g]] = M[k][f][g] || 0; }); return { l: K.kort(k), tip: K.lang(k), delar: d, svag: K.pagar(k, senast), klick: function () { visaRader('Mat och äta ute ' + K.lang(k), val.filter(function (x) { return K.mk(x.d) === k && gs.indexOf(x.g) >= 0; })); } }; }); }
    function ser(gs) { return gs.map(function (g) { return { n: K.MAT[g], farg: fg[g] }; }); }
    var B = ['rest', 'snabb', 'cafe'];
    lager('eh-diagram', per(G, 'v'), ser(G), null, 'Matkostnad per månad'); lagg('eh-forkl', [forklaring(ser(G).map(function (x) { return [x.n, x.farg]; }))]);
    lager('eh-besok', per(B, 'n'), ser(B), function (v) { return nf(0).format(v) + ' besök'; }, 'Besök per månad'); lagg('eh-besok-forkl', [forklaring(ser(B).map(function (x) { return [x.n, x.farg]; }))]);
    var t = r.matTips(bas, X); lagg('eh-tips', [t.length ? tipsLista(t) : not('För lite data än.')]);
    lagg('eh-ute', [topp(val.filter(function (x) { return x.g !== 'liv'; }), 12)]); lagg('eh-liv', [topp(val.filter(function (x) { return x.g === 'liv'; }), 12)]);
    lagg('eh-man', [tabell(['Månad', 'Livsmedel', 'Restaurang', 'Snabbmat', 'Café', 'Alkohol', 'Besök', 'Onödigt'], ms.slice().reverse().slice(0, 24).map(function (k) { return [K.lang(k) + (K.pagar(k, senast) ? ' (pågår)' : '')].concat(G.map(function (g) { return kr(M[k].v[g] || 0); }), [r.besok(M[k]), kr(exSum([k]))]); }), [1, 2, 3, 4, 5, 6, 7])]);
    var l = val.filter(function (x) { return x.g !== 'liv'; }).sort(function (a, b) { return a.d < b.d ? 1 : -1; }); lagg('eh-rader', [radTabell(l.slice(0, 200)), l.length > 200 ? not('Visar de 200 senaste av ' + l.length + '.') : null]);
  }

  /* ---------- elkostnad ---------- */
  function ritaEl() {
    var r = R(), M = MINA.ew, alla = r.elRader(), A0 = r.elAlla(), bas = alla.filter(function (x) { return !M.co || x.co === M.co; }), val = bas.filter(function (x) { return iPeriod(x.m); }), A = r.elSumma(val), B = r.elSumma(bas);
    Array.prototype.forEach.call($('ew-co').children, function (b) { b.classList.toggle('active', b.dataset.v === M.co); });
    var tot = K.summa(val, function (x) { return x.v; }), tib = K.summa(val.filter(function (x) { return x.co === 'Tibber'; }), function (x) { return x.v; }), hela = A0.man.filter(r.elHel), l = hela[hela.length - 1], f = hela[hela.length - 2], d = f ? A0.M[l].tot - A0.M[f].tot : 0, dyr = A.man.slice().sort(function (a, b) { return A.M[b].tot - A.M[a].tot; })[0], senast = r.sist(alla);
    $('ew-info').textContent = periodText() + (senast ? ', senast ' + K.dagNamn(senast) : '');
    lagg('ew-kpi', [tal('Totalt', kr(tot), A.man.length + ' månader'), tal('Snitt per månad', A.man.length ? kr(tot / A.man.length) : '–'), tal('Senaste hela månad', l ? kr(A0.M[l].tot) : '–', l ? K.lang(l) + (f ? ', ' + (d >= 0 ? 'upp ' : 'ner ') + kr(Math.abs(d)) : '') : ''), tal('Dyraste månad', dyr ? kr(A.M[dyr].tot) : '–', dyr ? K.lang(dyr) : '')]
      .concat(M.co ? [] : [tal('Tibber (elhandel)', kr(tib), tot ? K.pct(tib / tot) : ''), tal('Vattenfall (elnät)', kr(tot - tib), tot ? K.pct(1 - tib / tot) : '')]));
    var ser = [{ n: 'Vattenfall', farg: FARG[0] }, { n: 'Tibber', farg: FARG[1] }], nu = A0.man[A0.man.length - 1];
    lager('ew-diagram', senaste24(A.man).map(function (k) { return { l: K.kort(k), tip: K.lang(k), delar: A.M[k], svag: k === nu && !r.elHel(k), klick: function () { visaRader('El ' + K.lang(k), val.filter(function (x) { return x.m === k; })); } }; }), ser, null, 'Elkostnad per månad'); lagg('ew-forkl', [forklaring(ser.map(function (x) { return [x.n, x.farg]; }))]);
    var ys = Object.keys(B.Y).sort(), y4 = ys.slice(-4); arMotAr('ew-armot', y4, function (k) { return B.M[k] ? B.M[k].tot : 0; }, 'Elkostnad år mot år'); lagg('ew-armot-forkl', [forklaring(y4.map(function (y, i) { return [y, arFarg(y4)[i]]; }))]);
    lagg('ew-tips', [r.elTips().length ? tipsLista(r.elTips()) : not('För lite data än.')]);
    lagg('ew-ar', [tabell(['År', 'Tibber', 'Vattenfall', 'Totalt', 'Förändring'], ys.slice().reverse().map(function (y) { var o = B.Y[y], n = Object.keys(o.man).length; return [y + (n < 12 ? ' (' + n + ' mån)' : ''), kr(o.Tibber), kr(o.Vattenfall), kr(o.tot), jmfCell(r.arsJmf(bas, y, o.man))]; }), [1, 2, 3, 4])]);
    var S = r.elSpar();
    lagg('ew-spar', !S ? [not('Hittade inget elkonto bland kontona.')] : S.forLite ? [not('Det behövs minst tre månader med både Tibber och Vattenfall, varav två mellan april och oktober.')] : [
      tipsLista([{ k: S.k, titel: S.k === 'good' ? 'Elsparet räcker' : 'Elsparet räcker inte hela vintern', text: S.text }]), talrad([tal('Saldo på elkontot', kr(S.saldo), 'per ' + S.per), tal('Insatt per månad', kr(S.inn), 'snitt ' + S.innN + ' månader'), tal('Normal elräkning', kr(S.norm), 'snitt april–oktober'), tal('Extra i vinter', kr(S.behov), S.rader.length + ' vintermånader framåt')]),
      tabell(['Månad', 'Väntad räkning', 'Extra över normal', 'Saldo efter'], S.rader.map(function (x) { return [K.lang(x.m), (x.ifjol ? '' : 'ca ') + kr(x.v), kr(x.extra), { t: kr(x.saldo), cls: x.saldo < 0 ? 'bad' : '' }]; }), [1, 2, 3]), not('Elsparet används i november–mars för det som är över normalnivån. Väntad räkning är samma månad i fjol, ca betyder snitt.')]);
    var P = r.elPlan(M.buffert, M.inkomst), b = valj([0, 5, 10, 15, 20, 25].map(function (x) { return [x, x ? '+ ' + x + ' % buffert' : 'Ingen buffert']; }), M.buffert), ff = valj([['', 'Lika mycket var'], ['1', 'Efter inkomst']], M.inkomst ? '1' : ''), h = el('div', 'calc'); h.append(b, ff);
    b.setAttribute('aria-label', 'Buffert'); ff.setAttribute('aria-label', 'Fördelning'); b.addEventListener('change', function () { M.buffert = +b.value; ritaOm(); }); ff.addEventListener('change', function () { M.inkomst = !!ff.value; ritaOm(); });
    lagg('ew-plan', !P ? [not('Det behövs minst tre månader med både Tibber och Vattenfall.')] : [h, talrad([tal('Snitt elkostnad', kr(P.snitt), 'senaste ' + P.n + ' månaderna'), tal('Att spara per månad', kr(P.tot), M.buffert ? 'med ' + M.buffert + ' % buffert' : 'utan buffert')].concat(P.delar.map(function (x) { return tal(x.namn + ' skickar', kr(x.v), K.pct(x.andel)); }))),
      not(M.buffert && P.over > 0 ? 'Bufferten gör att elkontot växer med ungefär ' + kr(P.extraAr) + ' per år. Dyraste månaden (' + K.lang(P.maxM) + ', ' + kr(P.max) + ') låg ' + kr(P.over) + ' över snittet, så bufferten täcker ungefär ' + (P.tacker >= 1 ? Math.floor(P.tacker) + ' sådana toppmånader per år.' : 'en del av en sådan toppmånad.') : 'Utan buffert täcker ni precis snittet. Elkostnaden varierar med årstiden, så en liten buffert gör att kontot klarar vintern.')]);
    lagg('ew-rad', [tipsLista(ELRAD.map(function (x) { return { k: '', titel: x[0], text: x[1] }; }))]);
    lagg('ew-rader', [radTabell(val.slice().sort(function (a, c) { return a.d < c.d ? 1 : -1; }))]);
  }
  var ELRAD = [['Sänk inomhustemperaturen en grad', 'En grad lägre sänker uppvärmningskostnaden med ungefär 5 %. Sänk mer i rum ni inte använder, men håll dem så varma att det inte blir fuktskador.'], ['Flytta förbrukning till billiga timmar', 'Kör tvätt, diskmaskin, varmvatten och bilvärmare när elen är billig. Kommande timpriser finns på fliken El.'],
    ['Jämna ut effekttopparna', 'Starta inte alla stora förbrukare samtidigt, särskilt kalla morgnar och kvällar, om nätavgiften har en effektdel.'], ['Se över uppvärmningen', 'Värmepumpen ska ha rent filter och rätt inställning. Dra för gardiner på natten, täta drag och stäng dörrar till kalla utrymmen.'],
    ['Leta efter dolda elslukare', 'Gamla frysar, värmekablar och uttag som står på dygnet runt. Se efter vad som drar på natten när ingen använder något.'], ['Jämför elavtal och elnät', 'Jämför påslaget på elpriskollen.se när avtalet går ut. Elnätet går inte att byta, men abonnemangsnivån går ofta att justera.']];

  /* ---------- sparande ---------- */
  function persFarg() { var o = {}; R().vem.forEach(function (p, i) { o[p.id] = [FARG[0], FARG[3], FARG[2]][i] || GRA; }); return o; }
  function ritaSparande() {
    var r = R(), S = state.d.sparande;
    if (!S || S.personer.some(function (p) { return p.rutor; })) { lagg('es-cards', [not('Sparandet uppdateras. Ladda om om en stund.')]); return; } // servern har den gamla versionen några minuter efter en uppdatering
    var kap = r.kapital(), f = persFarg(), sm = r.sparMan(), s12 = r.spar12(), P = S.personer.filter(function (p) { return vemOk(p.id); });
    $('es-info').textContent = sm.senast ? 'senaste transaktion ' + K.dagNamn(sm.senast) : '';
    var kn = el('div', 'calc'); kn.append(knapp('Justera saldo', function () { saldoRuta(state.vem === 'alla' ? S.personer[0].id : state.vem); }, 'prim'), knapp('Nytt konto', function () { saldoRuta(state.vem === 'alla' ? S.personer[0].id : state.vem, null, true); }));
    lagg('es-cards', [talrad([tal('Totalt sparkapital', kr(kap), S.personer.map(function (p) { return p.namn; }).join(' + '))].concat(S.personer.map(function (p) { return tal(p.namn, kr(p.totalt), kap ? K.pct(p.totalt / kap) + ' av totalen' : ''); }), [tal('Sparat senaste 12 mån', kr(s12), 'snitt ' + kr(s12 / 12) + ' per månad')])), kn]);
    var b = r.budgetSpar(), till = knapp(b ? 'Ändra i Budget' : 'Sätt sparmål i Budget', function () { C.visaFlik('eb'); });
    lagg('es-budget', !b ? [not('Inget månadssparmål är satt. Sätt ett i Budget, så visas här hur det går och hur mycket som ska skickas till sparkontot.'), till] : [
      talrad([tal('Månadssparmål', kr(b.mal), 'enligt Budget'), tal('Sparat i ' + K.manad(b.m), kr(b.sparat), b.pagar ? 'månaden pågår' : 'månaden är klar', b.kvar ? '' : 'good'), tal(b.kvar ? 'Kvar att skicka' : 'Målet är nått', b.kvar ? kr(b.kvar) : kr(b.sparat - b.mal), b.kvar ? 'till sparkontot denna månad' : 'över målet', b.kvar ? 'bad' : 'good'), tal('Klarat målet', b.klarat + ' av ' + b.hist.length, 'senaste hela månaderna')]),
      tabell(['', 'Andel', 'Ska spara', 'Sparat', 'Kvar att skicka'], b.delar.map(function (x) { return [x.namn, K.pct(x.andel), kr(x.mal), kr(x.sparat), { t: x.kvar ? kr(x.kvar) : 'klart', cls: x.kvar ? 'bad' : 'good' }]; }), [1, 2, 3, 4]),
      tabell(['Månad', 'Sparat', 'Mot målet'], b.hist.map(function (x) { return [K.lang(x.m), kr(x.v), { t: (x.diff > 0 ? '+' : '') + kr(x.diff), cls: x.diff < 0 ? 'bad' : 'good' }]; }), [1, 2]),
      not('Målet fördelas efter inkomst, snitt de senaste 12 månaderna. Ni ligger ' + kr(Math.abs(b.diff)) + (b.diff >= 0 ? ' över' : ' under') + ' målet totalt de senaste ' + b.hist.length + ' månaderna. Överföringar till sparkonton som inte syns i importerna räknas inte.'), till]);
    var ser = r.personer.map(function (p) { return { n: p.namn, farg: f[p.id] }; }), man = []; for (var j = 23; j >= 0 && sm.nu; j--) man.push(K.plusM(sm.nu, -j)); while (man.length > 1 && !r.sparat(man[0])) man.shift();
    lager('es-diagram', man.map(function (k) { var d = {}; r.personer.forEach(function (p) { d[p.namn] = r.sparat(k, p.id); }); return { l: K.kort(k), tip: K.lang(k), delar: d, svag: K.pagar(k, sm.senast), klick: function () { visaRader('Sparande ' + K.lang(k), r.alla().filter(function (x) { return x.typ === 'Sparande' && x.p !== 'gem' && K.mk(x.d) === k; })); } }; }), ser, null, 'Sparande per månad'); lagg('es-forkl', [forklaring(ser.map(function (x) { return [x.n, x.farg]; }))]);
    var t = r.sparTips(); lagg('es-tips', [t.length ? tipsLista(t) : not('Inget särskilt just nu.')]);
    var kont = P.reduce(function (a, p) { return a.concat(p.konton.filter(function (k) { return k.v > 0; }).map(function (k) { return { p: p, k: k }; })); }, []).sort(function (a, c) { return c.k.v - a.k.v; });
    lagg('es-fordel', [staplar(kont.map(function (x) { return { n: x.k.n, under: x.p.namn, v: x.k.v, text: kr(x.k.v) + ' · ' + K.pct(x.k.v / (kap || 1)), farg: f[x.p.id], klick: function () { saldoRuta(x.p.id, x.k); } }; }))]);
    lagg('es-konton', S.personer.concat([S.gemensam]).filter(function (p) { return vemOk(p.id) && p.konton.length; }).reduce(function (a, p) {
      return a.concat([el('h3', null, p.namn + (p.id === 'gem' ? ', ingår inte i sparkapitalet' : '')), tabell(['Konto', 'Typ', 'Värde', 'Andel', 'Senaste aktivitet', 'Saldo inskrivet'], p.konton.map(function (k) {
        var gammal = !k.auto && k.v > 0 && k.per && K.dagar(k.per, r.idag) > 30; return [k.n, k.t, kr(k.v), p.totalt ? K.pct(k.v / p.totalt) : '–', k.senast || '–', { t: k.auto ? 'från banken ' + (k.per || '') : k.per || '–', cls: gammal ? 'bad' : '' }];
      }), [2, 3], function (i) { return function () { saldoRuta(p.id, p.konton[i]); }; }, 'Klicka för att justera')]);
    }, []).concat([not('Klicka på en rad för att justera saldot, byta namn eller ta bort kontot. Värdet är det inskrivna saldot plus det som importerats efter den dagen.')]));
    var mal = r.personer.filter(function (p) { return vemOk(p.id); }).map(function (p) { return [p, r.sparMalInfo(p.id)]; }).filter(function (x) { return x[1]; });
    lagg('es-mal', mal.reduce(function (a, x) { var dl = el('dl', 'kv'); x[1].rader.forEach(function (q) { dl.append(el('dt', null, q[0]), el('dd', null, q[1])); }); return a.concat([staplar([{ n: x[0].namn, v: x[1].andel, text: K.pct(x[1].andel), farg: f[x[0].id] }], 1), dl, x[1].text ? not(x[1].text) : null]); }, mal.length ? [] : [not('Inga sparmål är inställda än.')]).concat([knapp('Ställ in sparmål', malRuta)]));
    var av = P.filter(function (p) { return p.avanza && p.avanza.ar.length; });
    lagg('es-ar', av.length ? av.reduce(function (a, p) { return a.concat([el('h3', null, p.namn), talrad([tal('Ränta senaste 12 mån', kr(p.avanza.ranta12), 'till ' + p.avanza.sist)]), tabell(['År', 'Nysparande', 'Ränta minus skatt', 'Total ökning'], p.avanza.ar.slice().reverse().map(function (x) { return [x.ar, kr(x.nytt), kr(x.netto), kr(x.nytt + x.netto)]; }), [1, 2, 3])]); }, []) : [not('Ingen Avanza-data.')]);
  }
  function saldoRuta(agare, konto, ny) {
    var S = state.d.sparande, r = R(), pers = S.personer.concat([S.gemensam]), st = el('p', 'small');
    var vem = valj(pers.map(function (p) { return [p.id, p.namn]; }), agare), val = el('select'), namn = inmat('', { maxLength: 60 }), typ = inmat('', { maxLength: 60, placeholder: 't.ex. Sparkonto' }), v = inmat('', { inputMode: 'decimal', placeholder: 't.ex. 125 000' }), d = inmat(r.idag, { type: 'date', max: r.idag }), info = not(''), bort = knapp('Ta bort kontot', function () {
      var ja = sparKnapp('Ja, ta bort', st, function () { return C.api('ekoSparaSaldo', { agare: vem.value, id: nu().id, ta_bort: true }); }, klar, 'fara'); bort.replaceWith(ja); ja.focus();
    }, 'fara');
    function nu() { return pers.filter(function (p) { return p.id === vem.value; })[0].konton.filter(function (k) { return k.id === val.value; })[0]; }
    function klar() { stang(); C.meddelaKort('Sparat.'); C.laddaAllt(true); }
    function fyll() {
      var k = nu(); namn.value = k ? k.n : ''; typ.value = k ? k.t : ''; v.value = k ? String(Math.round(k.v * 100) / 100).replace('.', ',') : ''; v.disabled = d.disabled = !!(k && k.auto); bort.hidden = !k;
      info.textContent = !k ? 'Ett nytt konto uppdateras för hand.' : k.auto ? 'Saldot hämtas från bankens kontoutdrag och går inte att ändra här. Namn och typ går att ändra.' : 'Nu ' + kr(k.v, 2) + '. Inskrivet ' + kr(k.bas, 2) + ' per ' + (k.per || 'okänt datum') + (k.nya ? ', ' + (k.nya > 0 ? '+' : '') + kr(k.nya, 2) + ' importerat sedan dess.' : '.');
    }
    function lista(id) { var p = pers.filter(function (x) { return x.id === vem.value; })[0], e = valj(p.konton.map(function (k) { return [k.id, k.n + (k.auto ? ' (automatiskt)' : '')]; }).concat([['', '+ Nytt konto']]), id); val.replaceChildren.apply(val, Array.prototype.slice.call(e.children)); val.value = id; fyll(); }
    vem.addEventListener('change', function () { var p = pers.filter(function (x) { return x.id === vem.value; })[0], f = p.konton.filter(function (k) { return !k.auto; })[0]; lista(f && !ny ? f.id : ''); }); val.addEventListener('change', fyll);
    ruta(ny ? 'Nytt konto' : 'Justera saldo', [not('Skriv in saldot du läst av på kontot och vilken dag det gäller. Det som importeras efter den dagen läggs på automatiskt.'), falt('Vem', vem), falt('Konto', val), info, falt('Namn', namn), falt('Typ', typ), falt('Saldo (kr)', v), falt('Saldo per', d), st],
      [sparKnapp('Spara', st, function () {
        var k = nu(), t = C.parseKr(v.value); if (!namn.value.trim()) throw new Error('Skriv vad kontot heter.'); if (!(k && k.auto) && t === null) throw new Error('Skriv saldot som ett tal, till exempel 125 000 eller 8 841,50.');
        return C.api('ekoSparaSaldo', { agare: vem.value, id: k ? k.id : undefined, namn: namn.value, typ: typ.value, saldo: t, per: d.value });
      }, klar), bort]);
    var p0 = pers.filter(function (x) { return x.id === vem.value; })[0], f0 = p0.konton.filter(function (k) { return !k.auto; })[0]; lista(konto ? konto.id : !ny && f0 ? f0.id : ''); v.focus(); v.select();
  }
  function malRuta() {
    var r = R(), st = el('p', 'small'), f = r.personer.map(function (p) { var g = (r.inst.mal || {})[p.id] || {}; return { p: p, kr: inmat(g.kr ? nf(0).format(g.kr) : '', { inputMode: 'decimal', placeholder: 'inget mål' }), d: inmat(g.datum || '', { type: 'date' }) }; });
    ruta('Sparmål', [not('Sparat hittills är summan av kontona. Måldatum behövs inte, men då visas vad som krävs per månad.')].concat(f.reduce(function (a, x) { return a.concat([falt('Mål för ' + x.p.namn + ' (kr)', x.kr), falt('Måldatum', x.d)]); }, []), [st]), [sparKnapp('Spara', st, function () {
      var m = {}; f.forEach(function (x) { var t = x.kr.value.trim(), v = t ? C.parseKr(t) : 0; if (v === null || v < 0) throw new Error('Ogiltigt sparmål för ' + x.p.namn + '.'); m[x.p.id] = { kr: v, datum: x.d.value }; }); return spara({ mal: m });
    }, stang)]);
  }

  /* ---------- konton: läget för de gemensamma kontona ---------- */
  function ritaKontoLage() {
    if (!redo() || !state.d.konton) return;
    var r = R(), l = ['ica', 'rak'].map(function (x) { return r.kontoLage(x) || r.kontoInsikt(x); }).filter(Boolean);
    lagg('ek-lage', [l.length ? tipsLista(l) : not('Inga gemensamma konton.')]);
  }

  /* ---------- styrning ---------- */
  var VYER = { ev: ritaVarningar, em: ritaMan, ed: ritaManaden, ea: ritaAnalys, eu: ritaKommande, ec: ritaRakningar, eh: ritaMat, ew: ritaEl, es: ritaSparande };
  function ritaOm() { C.renderAll(); }
  function start(c) {
    C = c; state = c.state;
    $('eko-ruta').addEventListener('click', function (e) { if (e.target === this) this.close(); });
    $('em-typ').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { MINA.em.typ = b.dataset.v; MINA.em.kat = ''; MINA.em.n = 50; ritaOm(); } });
    $('ed-man').addEventListener('change', function () { MINA.ed = this.value; ritaOm(); });
    $('em-kat').addEventListener('change', function () { MINA.em.kat = this.value; ritaOm(); });
    var t; $('em-sok').addEventListener('input', function () { var v = this.value; clearTimeout(t); t = setTimeout(function () { MINA.em.sok = v; MINA.em.n = 50; ritaOm(); }, 200); });
    $('ea-period').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { MINA.ea = b.dataset.v; ritaOm(); } });
    $('ec-kat').addEventListener('change', function () { MINA.ec.kat = this.value; ritaOm(); });
    $('eh-extra').addEventListener('change', function () { MINA.eh.extra = Array.prototype.filter.call(this.querySelectorAll('input'), function (i) { return i.checked; }).map(function (i) { return i.value; }); ritaOm(); });
    $('ew-co').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) { MINA.ew.co = b.dataset.v; ritaOm(); } });
  }
  window.HubEkoVyer = {
    start: start, vyer: VYER, redo: redo, R: R, spara: spara, ritaVarnKort: ritaVarnKort, ritaKontoLage: ritaKontoLage,
    rita: function (vy) { if (VYER[vy] && redo()) VYER[vy](); },
    // Delarna som företaget, utskrifterna och inställningarna också bygger av
    del: { lagg: lagg, knapp: knapp, not: not, tal: tal, talrad: talrad, klick: klick, tabell: tabell, tipsLista: tipsLista, staplar: staplar, forklaring: forklaring, lager: lager, ruta: ruta, stang: stang, falt: falt, inmat: inmat, valj: valj, sparKnapp: sparKnapp, visaRader: visaRader, FARG: FARG }
  };
})();
