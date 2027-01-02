/* Skärmarna i en säkerhetskopia (Niklas 2026-12-27), så att man ser vad som kommer tillbaka innan man återställer.
 * Ritas bara ur kopian (mobilBackupView_ i launcherns Code.gs). Förhandsvisningen i gk-admin blandar in webbens tema, enhetens
 * nuvarande appar och exempel där något saknas, och kan därför inte visa en gammal kopia rätt.
 * Det som inte ligger i kopian gissas aldrig: det ritas streckat eller står i listan under skärmarna.
 * Måtten följer launcherns HomeScreen.kt, WidgetLayer.kt och TabletHome.kt. Ny widget eller nytt plattkort: lägg namnet här. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';
  var WIDGETAR = { clock: 'Klocka', weather: 'Väder', solar: 'Solceller', tibber: 'Elpris', energy: 'Månadsanalys', elstund: 'Bästa elstunden', elprognos: 'Månadsprognos el',
    budget: 'Budget', todo: 'Att göra', kalender: 'Kalender', ronny: 'Ronnys platta', matlista: 'Ronnys mat', dag: 'Dagen', styrning: 'Styrning', forbrukning: 'Förbrukning',
    kamera: 'Kameror', smarthub: 'Hemmet', hemel: 'Elen i hemmet', garden: 'Gården', luft: 'Luftkvalitet', lufthistorik: 'Lufthistorik', recept_sparade: 'Sparade recept',
    eltips: 'Bästa eltider', eltext: 'Elråd', vrmanalysis: 'Victron-analys', tibberanalysis: 'Tibber-analys', enheter: 'Enheter', bujjo: 'Bujjo', arbetsdag: 'Arbetsdagen', logga: 'Savidden', lappar: 'Lappar', inkop: 'Inköpslista', mestpratat: 'Mest pratat',
    favoriter: 'Favoriter', smartlampor: 'Lampor', smartuttag: 'Stickproppar', smartvarme: 'Värme', smartsensorer: 'Sensorer', smarthogtalare: 'Högtalare', smartovrigt: 'Övrigt i hemmet',
    vic_system: 'Hela solcellsinstallationen', vic_batteri: 'Solcellsbatteriet', vic_sol: 'Solcellerna', vic_forbrukning: 'Solcellernas egenförbrukning', vic_enheter: 'Victron-enheterna', vic_prognos: 'Solprognosen', vic_manad: 'Solel i månaden' };
  var KORT = { lampor: 'Smart hem', recept: 'Recept', musik: 'Musik', billigast: 'Billigaste timmarna', morgon: 'Morgonvy', radar: 'Väderradar', paket: 'Paket', luft: 'Luftkvalitet', nyheter: 'Nyheter',
    'sol:nu': 'Sol: just nu', 'sol:idag': 'Sol: idag', 'sol:sparat': 'Sol: sparade pengar', 'sol:dagar': 'Sol: senaste dagarna', 'sol:prognos': 'Sol: prognos', 'sol:analys': 'Sol: analys', 'sol:dc': 'Sol: DC-förbrukning',
    'eko:stora': 'Största utgifterna', 'eko:flode': 'Inkomster och utgifter', 'eko:stallen': 'Vanligaste ställena',
    'tal:EL_IDAG': 'Gårdens el idag', 'tal:ELPRIS_NU': 'Elpris nu', 'tal:ELKOSTNAD_MANAD': 'Elkostnad i månaden', 'tal:SOL_IDAG': 'Sol idag', 'tal:BATTERI': 'Batteri',
    'tal:SMART_EFFEKT': 'Smarta hem just nu', 'tal:SMART_IDAG': 'Smarta hem idag', 'tal:BUDGET_KVAR': 'Budget kvar' };
  /* Sidorna i plattans panel och korten de har när ingen har ändrat dem (defaultTabletCards). */
  var SIDOR = [
    ['HEM', 'Hem', [['tal:EL_IDAG', 1, 1], ['tal:ELPRIS_NU', 1, 1], ['tal:SOL_IDAG', 1, 1], ['tal:SMART_EFFEKT', 1, 1], ['widget:styrning', 2, 2], ['widget:dag', 1, 2], ['widget:budget', 1, 2]]],
    ['LAMPOR', 'Smart hem', [['lampor', 3, 3], ['tal:SMART_EFFEKT', 1, 1], ['widget:forbrukning', 1, 2]]],
    ['KAMEROR', 'Kameror', [['widget:kamera', 4, 3]]],
    ['EL', 'El', [['tal:ELPRIS_NU', 1, 1], ['tal:EL_IDAG', 1, 1], ['tal:ELKOSTNAD_MANAD', 1, 1], ['tal:SOL_IDAG', 1, 1], ['widget:tibber', 2, 2], ['widget:vic_system', 1, 2], ['widget:elstund', 1, 2]]],
    ['SOL', 'Sol', [['widget:vic_system', 2, 2], ['widget:vic_sol', 2, 1], ['widget:vic_forbrukning', 2, 1], ['widget:vic_batteri', 1, 1], ['widget:vic_enheter', 1, 1], ['widget:vic_prognos', 1, 1], ['widget:vic_manad', 1, 1]]],
    ['EKONOMI', 'Ekonomi', [['tal:BUDGET_KVAR', 1, 1], ['tal:ELKOSTNAD_MANAD', 1, 1], ['widget:elprognos', 2, 1], ['widget:budget', 4, 2], ['eko:stora', 2, 2], ['eko:flode', 1, 2], ['eko:stallen', 1, 2]]],
    ['RECEPT', 'Recept', [['recept', 6, 3]]]
  ];
  /* Bakgrundens namn och färger uppifrån och ner, för telefonen (BackgroundSource) och plattan. */
  var BAKGRUND = { LEVANDE: ['Skiftande blå', '#0A3E53', '#030F16'], GRASMARK: ['Gräsmark', '#6E93AD', '#0A0F08'], LILAGRAS: ['Gräsmark i lila', '#6C308E', '#0B0612'], HIMMEL: ['Himmel efter tid och väder', '#2B6CB0', '#A9C8DD'],
    FARGFALT: ['Långsamma färgfält', '#1E3A8A', '#5B3FA8'], ELPRIS: ['Elpris-aura', '#0E5A50', '#101418'], NATT: ['Norrsken och stjärnor', '#0B3B46', '#060A14'], METALL: ['Åska och stål', '#3A3F47', '#2A0D0D'],
    GARDEN: ['Gården', '#2B6CB0', '#26351A'], FLODE: ['Energiflöde', '#122A40', '#060A14'], LANDSKAP: ['Elpriset som landskap', '#2F8F6B', '#101418'] };
  var TEMAN = { glas: ['Glas', '#0C4553', '#04181D'], grafit: ['Grafit', '#1C1F22', '#16181A'], skiffer: ['Skiffer', '#22303D', '#121A22'], jessi: ['Jessis tema', '#5B2BA8', '#150A2B'], jessi2: ['Jessis tema+', '#5B2BA8', '#150A2B'] };

  function lista(s) { try { var a = typeof s === 'string' ? JSON.parse(s) : s; return Array.isArray(a) ? a.filter(function (x) { return x && typeof x === 'object'; }) : []; } catch (e) { return []; } }
  function rader(s) { return String(s == null ? '' : s).split('\n').filter(function (x) { return x.trim(); }); }
  function tal(v, std, min, max) { v = v === null || v === '' || typeof v === 'boolean' ? NaN : Number(v); return isFinite(v) ? Math.max(min, Math.min(max, v)) : std; }
  function finns(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function el(tag, cls, barn) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    [].concat(barn == null ? [] : barn).forEach(function (b) { e.append(b); });
    return e;
  }
  function svg(tag, attr, text) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attr || {}).forEach(function (k) { e.setAttribute(k, attr[k]); });
    if (text != null) e.textContent = text;
    return e;
  }
  function kapa(s, bredd, storlek) { var n = Math.max(2, Math.floor(bredd / (storlek * 0.55))); return s.length > n ? s.slice(0, n - 1).trim() + '…' : s; }
  function text(g, s, x, y, storlek, attr) { g.appendChild(svg('text', Object.assign({ x: x, y: y, 'font-size': storlek, fill: '#fff', 'text-anchor': 'middle' }, attr), s)); }

  /* ---------- Namn ---------- */
  function app(vy, nyckel, okanda) {
    var s = String(nyckel), genvag = s.indexOf('shortcut:') === 0;
    if (s.indexOf('kontakt:') === 0) return { namn: vy.contacts[s.slice(8)] || 'Kontakt', rund: true };
    var paket = s.replace(/^shortcut:/, '').split('/')[0].split('#')[0];
    var namn = finns(vy.apps, paket) ? vy.apps[paket] : '';
    if (!namn) okanda[paket] = true;
    return { namn: (namn || paket.split('.').pop()) + (genvag ? ' (genväg)' : ''), okand: !namn };
  }
  /* En widget: launcherns egen, en annan apps, eller en sort som hubben inte känner till. */
  function widget(vy, id, kind) {
    if (kind) return finns(WIDGETAR, kind) ? { namn: WIDGETAR[kind] } : { namn: 'Okänd widget (' + kind + ')', annan: true, sort: 'okand' };
    var w = finns(vy.widgets, id) ? vy.widgets[id] : null, namn = w && (w.name || vy.apps[w.package]);
    return { namn: namn || 'Annan apps widget', annan: true, sort: 'app' };
  }
  function kortnamn(vy, typ) {
    typ = String(typ);
    if (typ.indexOf('appwidget:') === 0) return widget(vy, typ.slice(10), '');
    if (typ.indexOf('widget:') === 0) return widget(vy, '', typ.slice(7) || '?');
    return finns(KORT, typ) ? { namn: KORT[typ] } : { namn: 'Okänt kort (' + typ + ')', annan: true, sort: 'okand' };
  }

  /* ---------- Ritning ---------- */
  var nr = 0;
  function duk(w, h, farger, titel) {
    var s = svg('svg', { viewBox: '0 0 ' + w + ' ' + h, role: 'img', 'aria-label': titel, 'font-family': 'Inter, system-ui, sans-serif' });
    var id = 'kv-bg-' + (++nr), g = svg('linearGradient', { id: id, x1: 0, y1: 0, x2: w > h ? 1 : 0, y2: 1 });
    farger.forEach(function (f, i) { g.appendChild(svg('stop', { offset: farger.length > 1 ? i / (farger.length - 1) : 0, 'stop-color': f })); });
    s.appendChild(g);
    s.appendChild(svg('rect', { width: w, height: h, fill: 'url(#' + id + ')' }));
    return s;
  }
  /* En ruta med ett eller flera namn. Streckad ram = en annan apps widget eller en okänd. */
  function ruta(g, x, y, w, h, delar, storlek) {
    var annan = delar.some(function (d) { return d.annan; }), cx = x + w / 2;
    var r = svg('rect', { x: x, y: y, width: Math.max(1, w), height: Math.max(1, h), rx: Math.min(20, h / 3), fill: '#000', 'fill-opacity': annan ? 0.18 : 0.38, stroke: '#fff', 'stroke-opacity': annan ? 0.6 : 0.25, 'stroke-width': annan ? 2 : 1 });
    if (annan) r.setAttribute('stroke-dasharray', '7 6');
    g.appendChild(r);
    r.appendChild(svg('title', {}, delar.map(function (d) { return d.namn; }).join(', ')));
    var radH = storlek * 1.3, plats = Math.max(1, Math.floor((h - 6) / radH)), rad = delar.map(function (d) { return d.namn; });
    var not = delar.length > 1 ? 'Stapel, ' + delar.length + ' st' : annan ? (delar[0].sort === 'app' ? 'från en annan app' : '') : '';
    if (rad.length > plats) rad = plats > 1 ? rad.slice(0, plats - 1).concat('+' + (rad.length - plats + 1) + ' till') : [rad[0] + ' +' + (rad.length - 1)];
    var medNot = not && plats > rad.length, y0 = y + h / 2 - (rad.length + (medNot ? 1 : 0)) * radH / 2 + storlek;
    rad.forEach(function (t, i) { text(g, kapa(t, w - 12, storlek), cx, y0 + i * radH, storlek); });
    if (medNot) text(g, kapa(not, w - 12, storlek * 0.75), cx, y0 + rad.length * radH, storlek * 0.75, { 'fill-opacity': 0.7 });
  }
  function ikon(g, a, cx, y, st, bredd) {
    var r = svg('rect', { x: cx - st / 2, y: y, width: st, height: st, rx: a.rund ? st / 2 : st * 0.28, fill: '#fff', 'fill-opacity': a.okand ? 0.05 : 0.2, stroke: '#fff', 'stroke-opacity': a.okand ? 0.6 : 0.3 });
    if (a.okand) r.setAttribute('stroke-dasharray', '4 4');
    r.appendChild(svg('title', {}, a.namn));
    g.appendChild(r);
    if (a.mapp) [0, 1, 2, 3].forEach(function (i) { if (i < a.mapp) g.appendChild(svg('rect', { x: cx - st * 0.3 + (i % 2) * st * 0.33, y: y + st * 0.2 + Math.floor(i / 2) * st * 0.33, width: st * 0.27, height: st * 0.27, rx: 4, fill: '#fff', 'fill-opacity': 0.6 })); });
    else text(g, a.namn.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2) || '?', cx, y + st * 0.64, st * 0.4, { 'font-weight': 600 });
    text(g, kapa(a.namn, bredd, 11.5), cx, y + st + 14, 11.5);
  }

  /* ---------- Telefonens hemskärmar, eller plattans när den har stilen Android ---------- */
  function hemskarmar(vy, m) {
    var P = vy.prefs, W = m.platta ? 800 : 412, H0 = m.platta ? 1240 : 892, topp = 46, cols = Math.round(tal(P.home_cols, 4, 1, 12)), radantal = Math.round(tal(P.home_rows, 5, 1, 14));
    var cell = (W - 24) / cols, mappar = {}, ut = [];
    lista(P.dock_folders).forEach(function (f) { mappar[f.id] = f; });
    var platser = Math.round(tal(P.dock_slots, 5, 3, 7)), docksidor = Math.round(tal(P.dock_pages, 1, 1, 5)), dockhem = Math.round(tal(P.dock_home, 0, 0, docksidor - 1));
    var dock = rader(P.dock).slice(0, platser * docksidor).map(function (k) {
      if (k === '-') return null;
      if (k.indexOf('dockfolder:') !== 0) return app(vy, k, m.okanda);
      var f = mappar[k.slice(11)], appar = f && Array.isArray(f.apps) ? f.apps.map(function (a) { return app(vy, a, m.okanda).namn; }) : [];
      if (f) m.dockmappar.push([f.name || 'Mapp', appar]);
      return { namn: f && f.name || 'Mapp', mapp: Math.max(1, appar.length) };
    });
    for (var i = 0; i < docksidor; i++) m.dockor.push(dock.slice(i * platser, (i + 1) * platser));
    var visad = m.dockor[dockhem] || [], medDock = visad.some(Boolean), dockH = medDock ? 104 : 40;

    var widgetar = lista(P.widgets).map(function (w) {
      return { id: w.id, x: tal(w.x, 0, 0, cols), y: tal(w.y, 0, 0, 40), w: tal(w.w, cols, 0.25, cols), h: tal(w.h, 1, 0.25, 40), page: Math.round(tal(w.page, 0, 0, 30)),
        pad: tal(w.padding, 4, 0, 24), stack: w.stack == null ? null : w.stack, plats: tal(w.stapelPlats, 0, -1000, 1000), del: widget(vy, w.id, w.kind) };
    });
    widgetar.forEach(function (w) { if (w.del.annan) m.annan[w.del.sort] = (m.annan[w.del.sort] || 0) + 1; });
    var sidor = widgetar.reduce(function (n, w) { return Math.max(n, w.page + 1); }, Math.round(tal(P.home_pages, 1, 1, 30))), hem = Math.round(tal(P.home_index, 0, 0, sidor - 1));
    // Är widgetarna högre än en vanlig skärm är enheten det också: rita då hela.
    var H = widgetar.reduce(function (h, w) { return Math.max(h, topp + (w.y + w.h) * cell + dockH + 10); }, H0);
    var appar = rader(P.home).slice(0, cols * radantal).map(function (k) { return app(vy, k, m.okanda); });
    for (var s = 0; s < sidor; s++) {
      var titel = 'Skärm ' + (s + 1) + (s === hem && sidor > 1 ? ', hem' : ''), g = duk(W, H, m.farger, titel), stapel = {};
      if (s === hem && appar.length) {
        var y0 = topp + cell * 1.75 + 24, ch = (H - dockH - 8 - y0) / radantal, st = Math.max(28, Math.min(ch - 24, cell * 0.72, 64));
        appar.forEach(function (a, i) { ikon(g, a, 12 + cell * (i % cols + 0.5), y0 + ch * Math.floor(i / cols) + Math.max(0, (ch - st - 18) / 2), st, cell - 4); });
      }
      var har = widgetar.filter(function (w) { return w.page === s; });
      har.forEach(function (w) { var k = w.stack == null ? 'w' + w.id : 's' + w.stack; (stapel[k] = stapel[k] || []).push(w); });
      Object.keys(stapel).forEach(function (k) {
        var l = stapel[k].sort(function (a, b) { return a.plats - b.plats || Number(a.id) - Number(b.id); }), w = l[0];
        ruta(g, 12 + cell * w.x + w.pad, topp + cell * w.y + w.pad, cell * w.w - 2 * w.pad, cell * w.h - 2 * w.pad, l.map(function (x) { return x.del; }), 21);
      });
      if (!har.length && !(s === hem && appar.length)) text(g, 'Tom', W / 2, H / 2, 21, { 'fill-opacity': 0.6 });
      if (medDock) visad.forEach(function (a, i) { if (a) ikon(g, a, 12 + (W - 24) / platser * (i + 0.5), H - dockH + 6, Math.min(54, (W - 24) / platser - 8), (W - 24) / platser - 4); });
      ut.push([titel, g]);
    }
    return ut;
  }
  /* Mitt Flöde: widgetarna uppifrån och ner. Halva i bredd ligger bredvid varandra. */
  function flode(vy, m) {
    var alla = lista(vy.prefs.feed_widgets), grupper = [];
    if (!alla.length || vy.prefs.feed_on === false) return [];
    alla.forEach(function (w) {
      var sist = grupper[grupper.length - 1], d = widget(vy, w.id, w.kind);
      if (d.annan) m.annan[d.sort] = (m.annan[d.sort] || 0) + 1;
      if (sist && w.stack != null && sist.stack === w.stack) sist.delar.push(d);
      else grupper.push({ stack: w.stack == null ? null : w.stack, h: tal(w.h, 180, 80, 700), half: w.half === true, delar: [d] });
    });
    var W = 412, y = 60, vanster = null, rut = [];
    grupper.forEach(function (r) {
      if (r.half && vanster) { rut.push([W / 2 + 4, vanster.y, W / 2 - 16, r]); y = Math.max(y, vanster.y + r.h + 8); vanster = null; return; }
      vanster = r.half ? { y: y } : null;
      rut.push([12, y, r.half ? W / 2 - 16 : W - 24, r]);
      y += r.h + 8;
    });
    var g = duk(W, Math.max(892, y + 10), m.farger, 'Mitt Flöde');
    text(g, 'Mitt Flöde', 16, 40, 22, { 'text-anchor': 'start', 'font-weight': 600 });
    rut.forEach(function (r) { ruta(g, r[0], r[1], r[2], r[3].h, r[3].delar, 21); });
    return [['Mitt Flöde', g]];
  }

  /* ---------- Plattans panel ---------- */
  function packa(kort, cols) {
    var upp = {};
    return kort.map(function (k) {
      var w = Math.min(k.w, cols), x, y;
      function ledig(r, c) { for (y = r; y < r + k.h; y++) for (x = c; x < c + w; x++) if (upp[y + ':' + x]) return false; return true; }
      for (var r = 0; ; r++) for (var c = 0; c + w <= cols; c++) if (ledig(r, c)) {
        for (y = r; y < r + k.h; y++) for (x = c; x < c + w; x++) upp[y + ':' + x] = true;
        return { x: c, y: r, w: w, h: k.h, delar: k.delar };
      }
    });
  }
  function panel(vy, m) {
    var v = vy.panel.val || {}, layout = vy.panel.layout || {}, W = 1280, H0 = 800, gap = 12, vagg = vy.panel.stil === 'VAGGPANEL';
    var valda = String(v.sidor || '').toUpperCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    var sidor = SIDOR.filter(function (s) { return !valda.length || valda.indexOf(s[0]) >= 0; });
    if (!sidor.length) sidor = SIDOR;
    var x0 = vagg ? 12 : 116, y0 = vagg ? 80 : 12, bredd = W - 12 - x0, kol = Math.round(tal(v.kolumner, 0, 0, 6)), cols = kol >= 2 ? kol : 4, rad = Math.round(tal(v.rader, 3, 2, 5));
    var cw = (bredd - gap * (cols - 1)) / cols, rh = (H0 - 12 - y0 - gap * (rad - 1)) / rad;
    return sidor.map(function (s) {
      var egen = Array.isArray(layout[s[0]]), kort = egen ? lista(layout[s[0]]) : s[2].map(function (k) { return { typ: k[0], w: k[1], h: k[2] }; });
      if (!egen) m.forval.push(s[1]);
      var lagt = packa(kort.map(function (k) {
        var delar = [k.typ].concat(Array.isArray(k.stapel) ? k.stapel.slice(0, 8) : []).map(function (t) { return kortnamn(vy, t); });
        delar.forEach(function (d) { if (d.annan) m.annan[d.sort] = (m.annan[d.sort] || 0) + 1; });
        return { w: Math.round(tal(k.w, 1, 1, 6)), h: Math.round(tal(k.h, 1, 1, 6)), delar: delar };
      }), cols);
      var H = lagt.reduce(function (h, k) { return Math.max(h, y0 + (k.y + k.h) * (rh + gap)); }, H0), g = duk(W, H, m.farger, 'Panelen, sidan ' + s[1]);
      g.appendChild(svg('rect', { x: 12, y: 12, width: vagg ? W - 24 : 92, height: vagg ? 56 : H - 24, rx: 18, fill: '#000', 'fill-opacity': 0.5 }));
      sidor.forEach(function (t, i) { text(g, t[1], vagg ? 80 + i * 130 : 58, vagg ? 47 : 60 + i * 54, vagg ? 20 : 17, t === s ? { 'font-weight': 700 } : { 'fill-opacity': 0.6 }); });
      lagt.forEach(function (k) { ruta(g, x0 + k.x * (cw + gap), y0 + k.y * (rh + gap), cw * k.w + gap * (k.w - 1), rh * k.h + gap * (k.h - 1), k.delar, 28); });
      if (!lagt.length) text(g, 'Tom', (x0 + W) / 2, H / 2, 30, { 'fill-opacity': 0.6 });
      return [s[1], g];
    });
  }

  /* ---------- Allt ihop ---------- */
  function farger(vy, arPanel, noter) {
    var P = vy.prefs, tema = finns(TEMAN, P.theme || 'glas') ? TEMAN[P.theme || 'glas'] : null, v = arPanel ? vy.panel.val || {} : {};
    if (arPanel && (!v.bakgrund || v.bakgrund === 'dynamisk')) {
      var f = String(v.farger || '').split(',').filter(function (x) { return /^[0-9a-f]{8}$/i.test(x.trim()); }).map(function (x) { return '#' + x.trim().slice(2); });
      return f.length === 6 ? f.slice(0, 3) : ['#1E3A8A', '#0E7C7B', '#5B3FA8'];
    }
    var b = String(arPanel && v.bakgrund !== 'launcher' ? v.bakgrund : P.background || 'TEMA').toUpperCase();
    if (b === 'BAKGRUNDSBILD') { noter.push('Bakgrunden är enhetens egen bild. Den visas inte här.'); return ['#2A2E33', '#14171A']; }
    if (finns(BAKGRUND, b)) { noter.push('Bakgrund: ' + BAKGRUND[b][0] + ', här bara som en enkel färgton.'); return BAKGRUND[b].slice(1); }
    if (b !== 'TEMA' || !tema) { noter.push(b !== 'TEMA' ? 'Bakgrunden (' + b.toLowerCase() + ') går inte att visa här.' : 'Temat (' + P.theme + ') går inte att visa här.'); return ['#2A2E33', '#14171A']; }
    return tema.slice(1);
  }
  function rad(rubrik, varde) { return el('div', 'kv-rad small', [el('strong', null, rubrik), el('span', null, varde)]); }

  /** vy = svaret från mobilBackupView_. om.platta = enheten är en platta, om.aldre = kopian saknar widgetarnas inställningar och panelen. */
  function rita(vy, om) {
    vy = Object.assign({}, vy);
    ['prefs', 'widgets', 'contacts', 'apps'].forEach(function (k) { vy[k] = vy[k] || {}; });
    var P = vy.prefs, noter = [];
    if (!Object.keys(P).length) return el('p', 'muted', 'Den här kopian har ett innehåll som hubben inte kan läsa, så skärmarna går inte att visa.');
    if (vy.format && vy.format !== 'gk-launcher-1') noter.push('Kopian är gjord av en launcher med ett nyare format. Allt kanske inte visas.');
    var arPanel = !!vy.panel && vy.panel.stil !== 'ANDROID' && (om.platta || vy.panel.tvinga);
    var m = { platta: om.platta, okanda: {}, annan: {}, forval: [], dockor: [], dockmappar: [], farger: farger(vy, arPanel, noter) };
    var skarmar = arPanel ? panel(vy, m) : hemskarmar(vy, m).concat(flode(vy, m));
    if (m.annan.app) noter.push('Streckad ram är en widget från en annan app (' + m.annan.app + ' st). ' + (Object.keys(vy.widgets).length ? 'Bara namnet finns i kopian. Den kommer tillbaka om appen finns på enheten och Android tillåter det.' : 'Den här kopian säger inte vilken app, och widgeten kan saknas efter en återställning.'));
    if (m.annan.okand) noter.push('Hubben känner inte igen ' + m.annan.okand + (m.annan.okand === 1 ? ' widget eller kort.' : ' widgetar eller kort.') + ' De visas med namnet i kopian.');
    if (Object.keys(m.okanda).length) noter.push('Streckad ikon är en app som hubben inte vet namnet på.');
    if (m.forval.length) noter.push('Launcherns vanliga kort visas på ' + m.forval.join(', ') + ', för de sidorna var inte ändrade.');
    if (om.platta && !vy.panel) noter.push('Plattans panel finns inte i den här äldre kopian. Hemskärmarna under panelen visas i stället.');
    if (om.aldre) noter.push('Äldre kopia, utan widgetarnas egna inställningar. De behålls som de är vid en återställning.');

    var ram = el('div', 'kv-skarmar' + (arPanel ? ' platta' : ''), skarmar.map(function (s) {
      var b = el('button', 'kv-skarm', [s[1], el('span', null, s[0])]);
      b.type = 'button'; b.setAttribute('aria-expanded', 'false');
      b.addEventListener('click', function () {
        var pa = b.getAttribute('aria-expanded') !== 'true';
        ram.querySelectorAll('.kv-skarm').forEach(function (x) { x.setAttribute('aria-expanded', String(x === b && pa)); });
        if (pa) b.scrollIntoView({ block: 'nearest' });
      });
      return b;
    }));
    var mer = [];
    if (finns(TEMAN, P.theme || 'glas')) mer.push(rad('Tema', TEMAN[P.theme || 'glas'][0]));
    if (m.dockor.length > 1) m.dockor.forEach(function (d, i) { mer.push(rad('Dockan, sida ' + (i + 1), d.filter(Boolean).map(function (a) { return a.namn; }).join(', ') || 'Tom')); });
    m.dockmappar.forEach(function (f) { mer.push(rad('Dockmapp ' + f[0], f[1].join(', ') || 'Tom')); });
    // Lådans mappar: nyckel, tabb, mapp per rad.
    var iMapp = {};
    rader(P.folder_of).forEach(function (r) { var i = r.indexOf('\t'); if (i > 0) { var k = '_' + r.slice(i + 1); (iMapp[k] = iMapp[k] || []).push(app(vy, r.slice(0, i), {}).namn); } });
    lista(P.folders).forEach(function (f) { mer.push(rad('Lådan, ' + f.name, (iMapp['_' + f.name] || []).join(', ') || 'Tom')); });
    var fav = rader(P.categories).filter(function (r) { return r.indexOf('FAVORITER=') === 0; }).map(function (r) { return app(vy, r.slice(10), {}).namn; });
    if (fav.length) mer.push(rad('Favoriter i lådan', fav.join(', ')));
    return el('div', null, [
      el('p', 'kv-info muted small', 'Förenklad bild: rutor och bokstäver i stället för riktiga widgetar och ikoner. Tryck på en skärm för att förstora den.'), ram,
      el('ul', 'kv-not muted small', noter.map(function (n) { return el('li', null, n); }))].concat(mer));
  }

  window.KopiaVisning = { rita: rita };
})();
