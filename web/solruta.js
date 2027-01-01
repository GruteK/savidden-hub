/* Rutorna på sidan Solceller (Niklas 2027-01-01): ett tryck på Nät, Solceller, Egenförbrukning, Batteri, växelriktaren eller solcellsladdaren
 * visar dagen timme för timme, som rutorna i Victrons VRM men i hubbens design. Dagens timmar och VRM:s prognos hämtas av hubbens action
 * solDag (Vrm.js) när en ruta öppnas, högst var femte minut. Bara läsning.
 * Ny ruta: lägg till den i RUTOR. rita(H, m, dag) svarar med innehållet. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg', dag = null, hamtad = 0, fel = null, oppen = null;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function s(tag, a, text) { var e = document.createElementNS(NS, tag); Object.keys(a || {}).forEach(function (k) { e.setAttribute(k, a[k]); }); if (text != null) e.textContent = text; return e; }
  /** Två decimaler under en kilowattimme: på vintern ger panelerna bara några wattimmar. */
  /** Under en hel kWh visas Wh (Niklas 2027-01-01), i steg om 10 som solcellsladdaren räknar. wh tvingar enheten, så att allt i ett diagram har samma. */
  function kwh(v, dec, wh) {
    if (v == null) return '–';
    if (wh === undefined ? v < .995 : wh) return v > 0 && v < .005 ? 'under 10 Wh' : (Math.round(v * 100) * 10).toLocaleString('sv-SE') + ' Wh';
    return v.toLocaleString('sv-SE', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + ' kWh';
  }
  function summa(l) { return l.reduce(function (a, b) { return a + (b || 0); }, 0); }
  function tva(i) { return (i < 10 ? '0' : '') + i + ':00'; }
  function timme(r) { return Number(r.from.slice(11, 13)); }   // from står i svensk tid
  /** Ett fält ur dagens rader som 24 timmar, null där inget finns. */
  function serie(k) { var l = Array(24).fill(null); (dag ? dag.rader : []).forEach(function (r) { if (r[k] != null) l[timme(r)] = (l[timme(r)] || 0) + r[k]; }); return l; }
  function nuTimme() { return new Date().getHours(); }
  /** Det som är kvar av prognosen: hela timmar framåt och resten av timmen som pågår. */
  function rest(prognos, utfall) { var n = nuTimme(); return prognos ? prognos.map(function (v, i) { return i < n ? 0 : i === n ? Math.max(0, v - (utfall[i] || 0)) : v; }) : null; }
  function steg(max) { var p = Math.pow(10, Math.floor(Math.log10(max / 4))), q = max / 4 / p; return (q <= 1 ? 1 : q <= 2 ? 2 : q <= 2.5 ? 2.5 : q <= 5 ? 5 : 10) * p; }

  /** Staplarnas och ytans toning i de nya korten: full färg överst som tonar ner mot botten. */
  function toning(defs, cls) {
    [['so-ton-', 1, .34], ['so-tonyta-', .5, .03]].forEach(function (t) {
      var g = s('linearGradient', { id: t[0] + cls, x1: 0, y1: 0, x2: 0, y2: 1, 'class': cls });
      [[0, t[1]], [1, t[2]]].forEach(function (q) { var e = s('stop', { offset: q[0] }); e.style.stopColor = 'var(--c)'; e.style.stopOpacity = q[1]; g.appendChild(e); });
      defs.appendChild(g);
    });
  }

  /**
   * Dygnet i 24 timmar. d.serier: [{ namn, cls, v: [24] }] staplas på varandra, d.prognos: { namn, cls, v } ritas streckad ovanpå.
   * d.linje: { namn, cls, v, max, enhet } ritas i stället som yta. Peka eller tryck på en timme för att se dess värden.
   */
  function diagram(d) {
    var box = el('div', 'so-dia'), B = innerWidth < 560 ? 350 : 640, H = B < 400 ? 220 : 250, V = B < 400 ? 40 : 46, O = 26, N = 26, hojd = H - O - N, kb = (B - V - 6) / 24, nu = nuTimme(), vald = nu;
    var svg = s('svg', { viewBox: '0 0 ' + B + ' ' + H, role: 'img', 'aria-label': d.titel }), rub = el('div', 'dov small'), leg = el('div', 'so-leg');
    var tot = Array.from({ length: 24 }, function (x, i) { return summa(d.serier ? d.serier.map(function (q) { return q.v[i]; }) : [0]) + (d.prognos ? d.prognos.v[i] : 0); });
    var max = d.linje ? d.linje.max : Math.max.apply(null, tot.concat(.001)), st = d.linje ? max / 4 : steg(max), topp = d.linje ? max : Math.ceil(max / st - 1e-9) * st, wh = !d.linje && max < .995, dec = Math.max(0, Math.min(4, Math.ceil(-Math.log10(st) + (String(+(st / Math.pow(10, Math.floor(Math.log10(st)))).toFixed(2)).length > 1 ? 1 : 0))));
    var y = function (v) { return O + hojd - v / topp * hojd; }, X = function (i) { return V + i * kb; };
    var id = 'so-str-' + (d.prognos ? d.prognos.cls : 'x'), mark, punkt, grupper, yta = el('div', 'so-diayta'), delar = Array.from({ length: 24 }, function () { return []; }), defs = s('defs');
    svg.appendChild(defs);
    (d.linje ? [d.linje] : d.serier).forEach(function (q) { toning(defs, q.cls); });
    if (d.prognos) { var p = s('pattern', { id: id, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }); p.appendChild(s('rect', { width: 2.6, height: 6, 'class': 'so-fyll ' + d.prognos.cls })); defs.appendChild(p); }
    svg.appendChild(s('text', { x: 0, y: 12, 'class': 'so-ax' }, d.linje ? d.linje.enhet : wh ? 'Wh' : 'kWh'));
    for (var t = 0; t <= topp + st / 2; t += st) { svg.appendChild(s('path', { d: 'M' + V + ' ' + y(t) + 'H' + B, 'class': 'so-rut' })); svg.appendChild(s('text', { x: V - 7, y: y(t) + 4, 'text-anchor': 'end', 'class': 'so-ax' }, (wh ? t * 1000 : t).toLocaleString('sv-SE', { maximumFractionDigits: wh ? 1 : dec }))); }
    svg.appendChild(s('rect', { x: X(nu), y: O, width: kb, height: hojd, 'class': 'so-nu' }));
    svg.appendChild(s('text', { x: X(nu) + kb / 2, y: 16, 'text-anchor': 'middle', 'class': 'so-ax nu' }, 'Nu'));
    svg.appendChild(mark = s('rect', { x: X(vald), y: O, width: kb, height: hojd, 'class': 'so-vald' }));
    if (d.linje) {
      var pk = []; d.linje.v.forEach(function (v, i) { if (v != null) pk.push([X(i) + kb / 2, y(v)]); });
      if (pk.length) {
        pk.unshift([pk[0][0] - kb / 2, pk[0][1]]); pk.push([pk[pk.length - 1][0] + kb / 2, pk[pk.length - 1][1]]);
        var w = pk.map(function (q) { return q.join(' '); }).join('L');
        svg.appendChild(s('path', { d: 'M' + w + 'V' + y(0) + 'H' + pk[0][0] + 'Z', 'class': 'so-yta ' + d.linje.cls })); svg.appendChild(s('path', { d: 'M' + w, 'class': 'so-linje ' + d.linje.cls }));
      }
      punkt = glans(d.linje.cls, 0, 0, 16, 16); delar.forEach(function (l, n) { l.push(punkt); });
    } else {
      // En grupp per slag, så att skenet räknas en gång för alla timmar och inte en gång per stapel
      grupper = d.serier.map(function (q) { return svg.appendChild(s('g', { 'class': 'so-staplar ' + q.cls })); });
    }
    if (!d.linje) for (var i = 0; i < 24; i++) {
      var bas = 0, overst = null;
      d.serier.forEach(function (q, nr) {
        var v = q.v[i] || 0, h = y(bas) - y(bas + v); if (v <= 0) return;
        delar[i].push(grupper[nr].appendChild(s('rect', { x: X(i) + 1, y: y(bas + v), width: kb - 2, height: Math.max(.6, h), rx: 1.5, 'class': 'so-fyll stapel ' + q.cls })));
        if (h > 3) delar[i].push(grupper[nr].appendChild(s('rect', { x: X(i) + 1, y: y(bas + v), width: kb - 2, height: 2, rx: 1, 'class': 'so-kant ' + q.cls })));
        bas += v; overst = q.cls;
      });
      if (overst) delar[i].push(glans(overst, X(i) + kb / 2, y(bas) + 1, kb * 1.15, 9));
      if (d.prognos && d.prognos.v[i] > 0) svg.appendChild(s('rect', { x: X(i) + 1, y: y(bas + d.prognos.v[i]), width: kb - 2, height: y(bas) - y(bas + d.prognos.v[i]), rx: 1.5, fill: 'url(#' + id + ')', 'class': 'so-streck ' + d.prognos.cls }));
    }
    for (i = 0; i <= 24; i += 4) svg.appendChild(s('text', { x: X(i), y: H - 6, 'text-anchor': i === 24 ? 'end' : 'middle', 'class': 'so-ax' }, i === 24 ? '24' : tva(i)));
    /** Ljuset på en stapels kant eller linjens punkt: riktig HDR där skärmen klarar det, annars ett vanligt sken (solceller.css). */
    function glans(cls, cx, cy, w, h) { var g = el('i', 'so-glans ' + cls); g.style.width = w / B * 100 + '%'; g.style.height = h / H * 100 + '%'; flytta(g, cx, cy); yta.appendChild(g); return g; }
    function flytta(g, cx, cy) { g.style.left = cx / B * 100 + '%'; g.style.top = cy / H * 100 + '%'; }
    function valj(n) {
      delar[vald].forEach(function (e) { e.classList.remove('vald'); }); delar[n].forEach(function (e) { e.classList.add('vald'); });
      if (punkt) { var pv = d.linje.v[n]; punkt.hidden = pv == null; if (pv != null) flytta(punkt, X(n) + kb / 2, y(pv)); }
      vald = n; mark.setAttribute('x', X(n)); rub.textContent = tva(n) + '–' + (n === 23 ? '24:00' : tva(n + 1));
      var rader = d.linje ? [[d.linje.namn, d.linje.cls, d.linje.v[n] == null ? '–' : d.linje.v[n].toLocaleString('sv-SE', { maximumFractionDigits: 1 }) + ' ' + d.linje.enhet]]
        : d.serier.map(function (q) { return [q.namn, q.cls, n > nu ? '–' : kwh(q.v[n] || 0, 2, wh)]; }).concat(d.prognos ? [[d.prognos.namn, d.prognos.cls + ' prognos', n < nu ? '–' : kwh(d.prognos.v[n], 2, wh)]] : []);
      leg.replaceChildren.apply(leg, rader.map(function (r) { var e = el('div'); e.append(el('i', r[1]), el('span', null, r[0]), el('b', null, r[2])); return e; }));
    }
    function peka(e) { var r = svg.getBoundingClientRect(), n = Math.floor(((e.clientX - r.left) / r.width * B - V) / kb); if (n >= 0 && n < 24 && n !== vald) valj(n); }
    svg.addEventListener('pointermove', peka); svg.addEventListener('pointerdown', peka);
    // Musen lämnar diagrammet: tillbaka till timmen som är nu, annars blir en timme man bara råkade dra över kvar som vald
    svg.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse' && vald !== nu) valj(nu); });
    svg.tabIndex = 0; svg.setAttribute('aria-description', 'Piltangenterna väljer timme');
    svg.addEventListener('keydown', function (e) { var n = vald + (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0); if (n !== vald && n >= 0 && n < 24) { e.preventDefault(); valj(n); } });
    valj(nu); rub.setAttribute('aria-live', 'polite');
    yta.prepend(svg); box.append(yta, rub, leg);
    return box;
  }
  function rutor(rub, l) {
    var ut = [rub ? el('h3', 'so-rub', rub) : null], r = el('div', 'so-summor');
    l.forEach(function (x) { var d = el('div', 'so-summa ' + x[0]); d.append(el('span', null, x[1]), el('b', null, x[2])); r.appendChild(d); });
    return ut.concat(r);
  }
  /** Hittills mot det som väntas för hela dagen. */
  function oversikt(rub, cls, hittills, totalt) {
    var b = el('div', 'so-over'), rad = function (namn, text, del) {
      var r = el('div', 'so-over-rad'), st = el('div', 'so-stapel'), f = el('i', cls), g = el('u', 'so-glans ' + cls); f.style.width = g.style.left = Math.max(0, Math.min(1, del)) * 100 + '%'; st.append(f, g); r.append(el('span', null, namn), el('b', null, text)); b.append(r, st);
    };
    var dec = totalt < 1 ? 2 : 1;
    rad('Hittills i dag', kwh(hittills, dec), totalt ? hittills / totalt : 0); rad('Väntas för hela dagen', 'cirka ' + kwh(totalt, dec), 1);
    return [el('h3', 'so-rub', rub), b];
  }
  function pf(k) { return dag && dag.prognos && dag.prognos[k] || null; }

  /** Allt som en enhet skickar till VRM, hämtas först när listan öppnas. Serienummer och liknande visas inte. */
  function allt(tjanst, H) {
    var d = el('details', 'so-allt'), l = el('div', 'so-allt-lista'), hamtat = false; d.append(el('summary', null, 'Allt den skickar till VRM'), l);
    d.addEventListener('toggle', function () {
      if (!d.open || hamtat) return;
      hamtat = true; l.textContent = 'Hämtar…';
      H.api('vrmCodes').then(function (r) {
        var rader = (r || []).filter(function (x) { return x.service === tjanst && x.value != null && x.value !== '' && !/serial|serie|identif|custom ?name|device ?instance|product ?id/i.test(x.description + ' ' + x.path); });
        l.replaceChildren.apply(l, rader.length ? rader.map(function (x) { var e = el('div'); e.append(el('span', null, x.description || x.path), el('b', null, String(x.value))); return e; }) : [el('p', 'dov small', 'Inga värden just nu.')]);
      }, function (e) { hamtat = false; l.textContent = e && e.message || 'Hubben svarar inte'; });
    });
    return d;
  }

  var RUTOR = {
    nat: { namn: 'Elnätet', under: 'Vad solcellsinstallationen tar från nätet i dag', dag: true, rita: function () {
      var hus = serie('gridToHouse'), bat = serie('gridToBattery');
      return [diagram({ titel: 'Från nätet per timme', serier: [{ namn: 'Direktanvändning', cls: 'grid', v: hus }, { namn: 'Till batteriet', cls: 'battery', v: bat }] })]
        .concat(rutor('Från nät', [['grid', 'Direktanvändning', kwh(summa(hus), 1)], ['battery', 'Till batteriet', kwh(summa(bat), 1)], ['grid', 'Totalt från nätet', kwh(summa(hus) + summa(bat), 1)]]));
    } },
    sol: { namn: 'Solceller', under: 'Vad panelerna har gett i dag och vart det tog vägen', dag: true, prognos: true, rita: function (H, m) {
      var hus = serie('solarToHouse'), bat = serie('solarToBattery'), tot = serie('solar'), kvar = rest(pf('sol'), tot), n = summa(tot), dec = n < 1 ? 2 : 1;
      var ser = [{ namn: 'Direktanvändning', cls: 'solar', v: hus }, { namn: 'Till batteriet', cls: 'battery', v: bat }];
      return [diagram({ titel: 'Solel per timme', serier: ser, prognos: kvar && { namn: 'Prognos', cls: 'solar', v: kvar } })]
        .concat(kvar ? oversikt('Solenergin', 'solar', n, n + summa(kvar)) : [], rutor('Vart solelen tog vägen', [['solar', 'Direktanvändning', kwh(summa(hus), dec)], ['battery', 'Till batteriet', kwh(summa(bat), dec)]]), el('h3', 'so-rub', 'Solcellsladdaren'), H.laddare(m));
    } },
    last: { namn: 'Egenförbrukning', under: 'Vad solcellsinstallationen driver, och var elen kommer ifrån', dag: true, prognos: true, rita: function () {
      var nat = serie('gridToHouse'), sol = serie('solarToHouse'), bat = serie('batteryToHouse'), tot = serie('house'), kvar = rest(pf('last'), tot), n = summa(tot);
      var andel = function (v) { return kwh(summa(v), 1) + (n ? ' · ' + Math.round(summa(v) / n * 100) + ' %' : ''); };
      return [diagram({ titel: 'Förbrukning per timme', serier: [{ namn: 'Från nät', cls: 'grid', v: nat }, { namn: 'Från solceller', cls: 'solar', v: sol }, { namn: 'Från batteriet', cls: 'battery', v: bat }], prognos: kvar && { namn: 'Prognos', cls: 'house', v: kvar } })]
        .concat(kvar ? oversikt('Förbrukningen', 'house', n, n + summa(kvar)) : rutor('Förbrukningen', [['house', 'Hittills i dag', kwh(n, 1)]]), rutor('Var energin kommer ifrån', [['solar', 'Solceller', andel(sol)], ['battery', 'Batteriet', andel(bat)], ['grid', 'Nätet', andel(nat)]]));
    } },
    bat: { namn: 'Batteri', under: 'Batteristatus och detaljer', dag: true, rita: function (H, m) {
      var topp = el('div', 'so-battopp'), soc = serie('socAvg'), ladd = summa(serie('solarToBattery')) + summa(serie('gridToBattery')), ur = summa(serie('batteryToHouse')), h = el('div', 'so-summor tre');
      topp.append(el('b', null, m.ba.modell || 'Batterimätaren'), el('span', 'so-status', H.batText(m)), el('strong', null, H.soc(m)));
      [['Spänning', H.enhet(m.ba.v, 'V', 2)], ['Ström', H.enhet(m.ba.a, 'A', 1)], ['Effekt', H.watt(m.bat)]].forEach(function (x) { var d = el('div', 'so-summa battery'); d.append(el('span', null, x[0]), el('b', null, x[1])); h.appendChild(d); });
      return [topp, diagram({ titel: 'Batteriets laddning per timme', linje: { namn: 'Laddning, snitt', cls: 'battery', v: soc, max: 100, enhet: '%' } }), h].concat(rutor('I dag', [['battery', 'Laddat', kwh(ladd, 1)], ['battery', 'Urladdat', kwh(ur, 1)]]), el('p', 'dov small', 'På batteriet sitter en Smart Battery Sense. Den skickar spänning och temperatur till solcellsladdaren med Bluetooth.' + (H.lage().ba.temp == null ? ' Temperaturen har inte kommit fram till VRM.' : '')));
    } },
    vaxel: { namn: 'Växelriktaren', under: 'Gör batteriets likström till vanlig ström, och laddar batteriet från nätet', rita: function (H, m) { return [H.vaxel(m), allt('vebus', H)]; } },
    laddare: { namn: 'Solcellsladdaren', under: 'Laddar batteriet med solen', rita: function (H, m) { return [H.laddare(m), allt('solarcharger', H)]; } }
  };

  /** H: hjälpfunktioner från solceller.js, H.lage() ger läget just nu. */
  function oppna(id, H) {
    var R = RUTOR[id], innan = document.activeElement;
    if (!R || oppen) return;
    var d = el('dialog', 'rc-dlg so-dlg'), huv = el('div', 'so-huv'), rub = el('div'), x = el('button', 'kp-stang', '×'), kropp = el('div', 'so-kropp'), ned = false;
    rub.append(el('h2', null, R.namn), el('p', 'dov small', R.under)); x.type = 'button'; x.setAttribute('aria-label', 'Stäng'); d.setAttribute('aria-label', R.namn);
    huv.append(rub, x); d.append(huv, kropp);
    function fyll() {
      var idag = new Date().toLocaleDateString('sv-SE');
      if (dag && dag.dag !== idag) dag = null;
      if (R.dag && !dag) { kropp.replaceChildren(el('p', 'dov', fel || 'Hämtar dagens timmar…')); return; }
      kropp.replaceChildren.apply(kropp, R.rita(H, H.lage()).filter(Boolean));
      if (R.dag) kropp.appendChild(el('p', 'dov small', fel ? 'Senaste hämtningen misslyckades: ' + fel : 'Timmarna hämtades ' + HubKortInfo.nar(Date.parse(dag.at)) + ' från Victron VRM' + (R.prognos && dag.prognos ? ', prognosen är Victrons egen.' : '.')));
    }
    function hamta() {
      if (!R.dag || dag && Date.now() - hamtad < 5 * 60000) return;
      H.api('solDag').then(function (r) { dag = r; hamtad = Date.now(); fel = null; }, function (e) { fel = e && e.message || 'Hubben svarar inte'; }).then(function () { if (oppen === d) fyll(); });
    }
    x.addEventListener('click', function () { d.close(); });
    // Stängs bara när både nedtrycket och släppet är utanför rutan
    d.addEventListener('pointerdown', function (e) { ned = e.target === d; });
    d.addEventListener('click', function (e) { if (ned && e.target === d) d.close(); });
    d.addEventListener('close', function () { clearInterval(timer); d.remove(); oppen = null; if (innan && innan.isConnected) innan.focus({ preventScroll: true }); });
    oppen = d; document.body.appendChild(d); fyll(); d.showModal(); hamta();
    var timer = setInterval(function () { if (!document.hidden) hamta(); }, 60000);
  }
  window.HubSolRuta = { oppna: oppna };
})();
