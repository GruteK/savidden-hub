/* Savidden Hub – kortmotorn. Samma kortsystem som Fordonshantering 2.0 (docs/design-riktlinjer.md §1–3):
 * rutnät med fasta platser, flytta i rubriken, ändra storlek i hörnen, fäll ihop, kugghjul per kort,
 * Lägg till kort per flik. Allt sparas i localStorage per flik och antal kolumner.
 *
 * Ett kort i HTML: <article class="kort" data-id="pris" data-w="1" data-h="1" data-ikon="blixt"
 *                    data-layouter="Diagram|Tabell"><h2>Rubrik <small>info</small></h2> … innehåll … </article>
 * data-h: 1–4 stora rutor (170 px) eller "a" (följ innehållet). Rutnätet har halva rader (1–8) och 6 kolumner på bred skärm.
 * Plats och storlek går i fjärdedelar av en kolumn och en rad (STEG, Niklas 2026-12-27), alltså 24 steg på bredden på en bred skärm.
 * Antalet kolumner följer sidans bredd, från 1 till 16. Platserna sparas för varje antal. Ett antal som inget är sparat för får
 * en layout härledd ur närmaste sparade (harled). På fler än 6 kolumner läggs korten då ut automatiskt (_auto) tills man flyttar något.
 * Sparade platser räknas fortfarande i hela kolumner och rader, med decimaler (x: 2.25), så gamla layouter gäller som de är.
 * Staplar: flera kort på samma plats (stapel.js har sorterna och rörelsen). Dra ett kort mitt på ett annat, eller
 * välj i kugghjulet. Staplarna sparas i hub:kortval:<vy> under _staplar, platsen per kolumnantal som ett eget kort.
 * data-w gäller 4 kolumner, data-w6 (valfri) 6 kolumner, annars 1→1 och övriga ×1,5. data-layouter: valfria layouter (första = standard).
 * data-stapel: kort på fliken med samma namn ligger i en stapel från början, tills man ändrar någon stapel.
 * data-dold: modulen sätter det på ett kort som inte gäller just nu. Kortet visas inte, men val, plats och stapel finns kvar.
 * data-gaster på sektionen (Översikt): kort från alla andra flikar går att välja dit (Niklas 2026-12-27). Det är samma kort i
 * sidan, det flyttas dit medan fliken visas och hem igen när dess egen flik öppnas. Där heter det "<flik>.<id>", så val och
 * platser är egna. Listan sparas i hub:kortval:<vy> under _gaster. Moduler hittar sina kort med visad(flik, id), aldrig via sektionen.
 */
(function () {
  'use strict';

  var GAP = 16, HDR = 54;
  // Standard textstorlek (Niklas 2026-12-17: mindre som standard, går att ändra per kort och flik)
  // I Androidappen är grundstorleken större: där läser man på en telefon, och Välj kort håller nere antalet
  var TS = window.HubAppen ? 105 : 90;
  var IK = {
    blixt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    batteri: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M6 10v4M10 10v4"/>',
    plånbok: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.5h2"/>',
    diagram: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
    kalender: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    tabell: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
    hus: '<path d="M3 11 12 4l9 7M5 10v10h14V10"/>',
    snö: '<path d="M12 2v20M4 6l16 12M20 6 4 18"/>',
    klocka: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    telefon: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/>',
    kontakt: '<circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.5c.6-4 3.6-6 7.5-6s6.9 2 7.5 6"/>',
    lista: '<path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/>',
    lapp: '<path d="M4 4h16v11l-5 5H4zM15 20v-5h5M8 9h8M8 13h4"/>',
    kugg: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    lampa: '<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.2 1 2V17h6v-.3c0-.8.4-1.5 1-2A7 7 0 0 0 12 2z"/>',
    uttag: '<path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4"/>',
    brand: '<path d="M12 22c4 0 7-3 7-7.5 0-3.5-2.5-5.5-4-8.5-.8 1.8-1.8 3-3.5 3.2.3-2.4-.6-4.7-2.5-7.2-.8 4.2-4 6.5-4 12.5C5 19 8 22 12 22z"/>',
    sensor: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0z"/>',
    kamera: '<path d="M15 10l5-3v10l-5-3z"/><rect x="2" y="6" width="13" height="12" rx="2"/>',
    varme: '<path d="M5 20V8a2 2 0 0 1 4 0v12M10 20V8a2 2 0 0 1 4 0v12M15 20V8a2 2 0 0 1 4 0v12M3 20h18M7 4c0-1 1-1 1-2M12 4c0-1 1-1 1-2M17 4c0-1 1-1 1-2"/>',
    bil: '<path d="M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v2.5M17 16v2.5"/>',
    blomma: '<path d="M12 21V9M12 9V3M12 9 7.8 4.8M12 9l4.2-4.2M12 9H6M12 9h6M12 18c-3 0-4.5-1.5-5-4 3 0 4.5 1.5 5 4M12 18c3 0 4.5-1.5 5-4-3 0-4.5 1.5-5 4"/>',
    skold: '<path d="M12 3 5 5.5v5.5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V5.5zM9 11.5l2.2 2.2L15.2 9.5"/>',
    varning: '<path d="M12 4 2.5 20h19zM12 10v4.5M12 17v.5"/>',
    hogtalare: '<circle cx="12" cy="12" r="9"/><path d="M7.5 12h.01M10.5 12h.01M13.5 12h.01M16.5 12h.01"/>',
    spela: '<path d="M7 4v16l13-8z"/>',
    tidning: '<path d="M4 5h13v13a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2zM17 9h3v9a2 2 0 0 1-4 0M7 9h7M7 13h7M7 16h4"/>',
    stjarna: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1-5.4-3-5.4 3 1.1-6.1L3.2 9.4l6.1-.8z"/>',
    bock: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    pil: '<path d="m6 9 6 6 6-6"/>',
    uppdatera: '<path d="M20 11a8 8 0 0 0-14.3-4L3 9.5M3 4v5.5h5.5M4 13a8 8 0 0 0 14.3 4l2.7-2.5M21 20v-5.5h-5.5"/>'
  };
  function svg(namn) {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IK[namn] || IK.lista) + '</svg>';
  }

  var RAM = window.HubKortram;   // ändringsläget med ram och grepp, bara i appen (kortram.js)
  var vilar = false;      // appen ritar om flera delar i rad och lägger ut korten själv när allt är klart
  var vyer = {};          // vy -> { rot, kort: {id: el}, def: {id: {w,h}}, ordning: [] }
  var onAndrad = function () {};
  // Appen svarar på vad en flik heter och om den som är inloggad får se den (ägarens flikar)
  var flikar = { namn: function (vy) { return vy; }, far: function () { return true; } };
  var reducera = matchMedia('(prefers-reduced-motion: reduce)');

  function laeg() { return document.documentElement.dataset.mode || 'desktop'; }
  // Halva rader (Niklas 2026-12-16: finare rutnät): 2 rader + mellanrum = en gammal ruta (170 resp. 130 px)
  function rutH() { return laeg() === 'mobile' ? 57 : 77; }
  // I appen går höjden att dra till drygt två skärmar, som kort i launcherns flöde
  var MAXH = window.HubAppen ? 24 : 8;
  // Finaste steget i rutnätet, i kolumner och rader. En fjärdedel går att räkna med exakt. MINB = minsta bredd man kan dra till.
  var STEG = 0.25, MINB = 0.75;
  function steg(n) { return Math.round(n / STEG) * STEG; }
  function kolumner(rot) {
    var m = laeg(), w = rot.clientWidth || window.innerWidth;
    if (m === 'mobile') return window.HubAppen && w < 300 ? 1 : 2;   // appen med stor text: ett kort i taget
    if (m === 'tablet') return window.innerWidth > window.innerHeight ? 4 : 2;
    if (w < 700) return 1;
    if (w < 1000) return 2;
    if (w < 1250) return 4;
    // Stora skärmar (Niklas 2026-12-30): fler kolumner i stället för bredare kort, alltid ett jämnt antal och minst 200 px breda
    return Math.max(6, Math.min(16, 2 * Math.floor((w + GAP) / (200 + GAP) / 2)));
  }

  /* ---------- Sparat läge ---------- */
  // data-lv på sektionen: höjs när en fliks standardlayout görs om, så att gamla sparade platser inte gäller längre
  function lv(vy) { var v = vyer[vy]; return v && v.rot.dataset.lv ? ':' + v.rot.dataset.lv : ''; }
  function nyckel(vy, kol) { return 'hub:kort2:' + vy + lv(vy) + ':' + kol; }
  function las(vy, kol) {
    try {
      var s = localStorage.getItem(nyckel(vy, kol));
      if (s) return JSON.parse(s) || {};
      if (lv(vy)) return harled(vy, kol);
      // Flytta en sparad layout från det gamla rutnätet (hela rader) till halva rader
      var gammal = JSON.parse(localStorage.getItem('hub:kort:' + vy + ':' + kol) || 'null');
      if (!gammal) return harled(vy, kol);
      Object.keys(gammal).forEach(function (id) {
        var c = gammal[id];
        if (c.y != null) c.y *= 2;
        if (typeof c.h === 'number') c.h *= 2;
      });
      return gammal;
    } catch (e) { return {}; }
  }
  /** Platserna räknade i proportion från `fran` kolumner till `till`, mellan 4 och 6 kolumner. */
  function raknaOm(s, fran, till) {
    var ut = {};
    Object.keys(s).forEach(function (id) {
      if (id[0] === '_') return;
      var c = JSON.parse(JSON.stringify(s[id]));
      if (c.x != null) {
        var x = Math.min(till - MINB, steg(c.x * till / fran));
        if (c.w) c.w = Math.max(MINB, steg((c.x + c.w) * till / fran) - x);
        c.x = x;
      } else if (c.w) c.w = Math.max(MINB, steg(c.w * till / fran));
      ut[id] = c;
    });
    ut._packa = true;
    return ut;
  }
  /**
   * Inget är sparat för det här antalet kolumner: utgå från närmaste antal som har något sparat.
   * Mellan 4 och 6 kolumner behåller korten sina platser i proportion. Med fler än 6 inblandade behåller de storlek och ordning
   * (_ordn) och läggs ut på nytt, så att fler får plats bredvid varandra. Ett smalt fönster på datorn får bara ordningen.
   */
  function harled(vy, kol) {
    var fore = 'hub:kort2:' + vy + lv(vy) + ':', fran = [6, 4, 8, 10, 12, 14, 16].filter(function (n) { return n !== kol && localStorage.getItem(fore + n); })
      .sort(function (a, b) { return Math.abs(a - kol) - Math.abs(b - kol); })[0];
    if (!fran || (kol <= 2 && laeg() !== 'desktop')) return kol > 6 ? { _auto: true } : {};
    var s = JSON.parse(localStorage.getItem(fore + fran)) || {};
    if (kol <= 6 && kol > 2 && fran <= 6) return raknaOm(s, fran, kol);
    var ut = {}, ids = Object.keys(s).filter(function (id) { return s[id] && s[id].y != null; }).sort(function (a, b) { return s[a].y - s[b].y || s[a].x - s[b].x; });
    if (s._ordn || ids.length) ut._ordn = ids.length ? ids : s._ordn;
    if (kol <= 2) return ut;
    Object.keys(s).forEach(function (id) {
      if (id[0] === '_') return;
      ut[id] = { h: s[id].h, min: s[id].min };
      // Kolumnerna är ungefär lika breda från 6 och uppåt, men bredare när de är 4
      if (s[id].w) ut[id].w = steg(Math.max(MINB, Math.min(kol, s[id].w * Math.min(6, kol) / Math.min(6, fran))));
    });
    ut._auto = true;
    return ut;
  }
  /** Läser platserna för att ändra dem. En automatisk utläggning blir då flikens egen, så att bara det man ändrar flyttar sig. */
  function lasEgen(v) {
    var s = las(v.vy, v.kol);
    if (!s._auto) return s;
    var pos = platser(v);
    knuffa(v, pos);
    Object.keys(pos).forEach(function (id) { var p = pos[id]; s[id] = { x: p.x, y: p.y, w: p.w, h: p.h, min: p.min }; });
    delete s._auto; delete s._ordn;
    return s;
  }
  function spara(vy, kol, s) { try { localStorage.setItem(nyckel(vy, kol), JSON.stringify(s)); } catch (e) { /* fullt */ } }
  function gemensamt(vy) {
    var g;
    try { g = JSON.parse(localStorage.getItem('hub:kortval:' + vy)) || {}; } catch (e) { g = {}; }
    if (!g._staplar && vyer[vy] && vyer[vy].std.length) g._staplar = JSON.parse(JSON.stringify(vyer[vy].std));
    if (!g._gaster && vyer[vy] && vyer[vy].rot.dataset.gaster) g._gaster = Object.keys(forstaGaster(vyer[vy].rot));
    return g;
  }
  /** Kort från andra flikar som ligger på sidan från början, tills man valt själv: data-gaster="flik.kort flik.kort:bredd" -> { gid: kolumner av 6 eller 0 }. */
  function forstaGaster(rot) {
    var ut = {};
    (rot.dataset.gaster || '').split(' ').filter(Boolean).forEach(function (x) { var p = x.split(':'); ut[p[0]] = Number(p[1]) || 0; });
    return ut;
  }
  /** Staplarna enligt data-stapel i sidan. tagna: kort som redan ligger i en egen stapel. */
  function standardStaplar(rot, tagna) {
    var per = {}, ut = [];
    Array.prototype.forEach.call(rot.querySelectorAll('.kort[data-stapel]'), function (k) {
      var id = k.dataset.id, n = k.dataset.stapel;
      if (tagna && tagna[id]) return;
      if (!per[n]) ut.push(per[n] = { id: 'std-' + n, typ: 'svep', kort: [], oppna: [] });
      per[n].kort.push(id);
    });
    ut = ut.filter(function (st) { return st.kort.length > 1; });
    ut.forEach(function (st) { st.nu = st.kort[0]; });
    return ut;
  }
  /**
   * Kort har flyttat till andra flikar: ta med enhetens egna val (rubrik, visning, textstorlek, borttagna), storlekar
   * och staplar, en gång (namn = flyttens namn). Körs före init. Platserna följer inte med, de gäller en annan sida.
   * mal: flikarna korten ligger på nu. kallor: [{ vy, lv (sparnyckelns version), kvar: fliken finns kvar med andra kort, id: { gammalt: nytt id } }]
   */
  function flyttaVal(namn, mal, kallor) {
    var FLAGGA = 'hub:kortflytt:' + namn;
    if (localStorage.getItem(FLAGGA)) return;
    function json(k) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } }
    // Läs allt först, skriv sedan
    var las1 = kallor.map(function (q) {
      var fore = 'hub:kort2:' + q.vy + (q.lv || '') + ':', platser = {};
      Object.keys(localStorage).forEach(function (k) { if (k.indexOf(fore) === 0) platser[k.slice(fore.length)] = json(k); });
      return { q: q, fore: fore, g: json('hub:kortval:' + q.vy), platser: platser };
    });
    function nytt(q, id) { return (q.id || {})[id] || id; }
    var flyttade = {}, skriv = {};
    mal.forEach(function (till) {
      var rot = document.querySelector('.view[data-view="' + till + '"]'), finns = {}, ny = {}, staplar = [], tagna = {}, ut = {};
      Array.prototype.forEach.call(rot.querySelectorAll('.kort'), function (k) { finns[k.dataset.id] = flyttade[k.dataset.id] = true; });
      las1.forEach(function (x) {
        var stId = {};
        function har(id) { var n = nytt(x.q, id); return finns[n] ? n : null; }
        Object.keys(x.g).forEach(function (id) { var n = id[0] !== '_' && har(id); if (n) ny[n] = x.g[id]; });
        if (x.g._sida && !ny._sida) ny._sida = x.g._sida;
        (x.g._staplar || []).forEach(function (st) {
          var kort = st.kort.map(har).filter(function (id) { return id && !tagna[id]; });
          if (kort.length < 2) return;
          kort.forEach(function (id) { tagna[id] = true; });
          stId[st.id] = true;
          staplar.push({ id: st.id, typ: st.typ, kort: kort, nu: har(st.nu) || kort[0], oppna: (st.oppna || []).map(har).filter(Boolean) });
        });
        Object.keys(x.platser).forEach(function (kol) {
          var s = x.platser[kol], u = ut[kol] = ut[kol] || {};
          Object.keys(s).forEach(function (id) { var n = stId[id] ? id : har(id); if (n) u[n] = { w: s[id].w, h: s[id].h, min: s[id].min }; });
        });
      });
      if (staplar.length) ny._staplar = staplar.concat(standardStaplar(rot, tagna));
      if (Object.keys(ny).length) skriv['hub:kortval:' + till] = ny;
      Object.keys(ut).forEach(function (kol) { skriv['hub:kort2:' + till + ':' + kol] = ut[kol]; });
    });
    // Flikar som finns kvar: ta bort de flyttade korten och dra ihop resten vid nästa utritning, så att det inte blir hål
    las1.filter(function (x) { return x.q.kvar; }).forEach(function (x) {
      Object.keys(x.platser).forEach(function (kol) {
        var s = x.platser[kol];
        (x.g._staplar || []).forEach(function (st) {
          var rest = st.kort.filter(function (id) { return !flyttade[nytt(x.q, id)]; });
          if (rest.length > 1 || !s[st.id]) return;
          // Ett ensamt kort som blir kvar ur en stapel tar över stapelns plats
          if (rest.length) s[rest[0]] = { x: s[st.id].x, y: s[st.id].y, w: s[st.id].w, h: (s[rest[0]] || {}).h };
          delete s[st.id];
        });
        Object.keys(s).forEach(function (id) { if (flyttade[nytt(x.q, id)]) delete s[id]; });
        s._packa = true;
        skriv[x.fore + kol] = s;
      });
    });
    try {
      Object.keys(skriv).forEach(function (k) { localStorage.setItem(k, JSON.stringify(skriv[k])); });
      localStorage.setItem(FLAGGA, '1');
    } catch (e) { return; /* fullt: försök igen nästa gång */ }
    kallor.forEach(function (q) { if (!q.kvar) rensaVal(q.vy); });
  }
  var FORE = 'hub:kortfore:';   // flikens layout innan alla kort togs bort, till Ångra (tom)
  function rensaVal(vy) {
    Object.keys(localStorage).forEach(function (k) {
      if (k.indexOf('hub:kort:' + vy + ':') === 0 || k.indexOf('hub:kort2:' + vy + ':') === 0 || k === 'hub:kortval:' + vy || k === FORE + vy) localStorage.removeItem(k);
    });
  }
  function sparaGem(vy, g) { try { localStorage.setItem('hub:kortval:' + vy, JSON.stringify(g)); } catch (e) { /* fullt */ } }

  /* ---------- Bygg korten ---------- */
  function init(vy, rot) {
    var v = vyer[vy] = { vy: vy, rot: rot, kort: {}, def: {}, ordning: [], ramar: {}, st: { lista: [], av: {} }, std: standardStaplar(rot) };
    rot.classList.add('rutnat');
    if (window.HubAppen) window.HubAppen.egnaKort(vy, rot);   // appens egna kort ligger först
    Array.prototype.forEach.call(rot.querySelectorAll(':scope > .kort'), function (k) {
      var id = k.dataset.id;
      v.ordning.push(id);
      var w4 = Number(k.dataset.w) || 1;
      v.def[id] = { w: w4, w6: Number(k.dataset.w6) || (w4 === 1 ? 1 : Math.round(w4 * 1.5)), h: k.dataset.h === 'a' ? 'a' : (Number(k.dataset.h) || 1) * 2 };
      k.dataset.hem = vy; k.hubVy = v;
      bygg(v, k);
      v.kort[id] = k;
    });
    var fot = document.createElement('div');
    fot.className = 'rut-fot';
    fot.innerHTML = '<button type="button" class="knapp">+ Lägg till kort</button>';
    fot.firstChild.addEventListener('click', function () { laggTill(vy); });
    rot.after(fot);
    v.fot = fot;
    dra(v);
    new ResizeObserver(function () { if (!v.drar) layout(vy); }).observe(rot);
    // En lista som fälls ut eller ihop (details) ändrar bara ett attribut, det ser inte bevakningen nedan. Händelsen bubblar inte.
    rot.addEventListener('toggle', function (e) { if (e.target.localName === 'details' && !v.drar) layout(vy); }, true);
    // Innehåll som ritas om (tabeller, listor) ändrar höjden på kort som följer innehållet
    var vantar = false;
    v.snart = function () {
      if (vantar || v.drar) return;
      vantar = true;
      requestAnimationFrame(function () { vantar = false; layout(vy); });
    };
    v.vakt = new MutationObserver(function (poster) { if (poster.some(andrarHojd)) v.snart(); });
    v.vakt.observe(rot, { childList: true, subtree: true, characterData: true });
  }
  /** Kan ändringen påverka utläggningen? Bara kort som följer innehållet ändrar höjd. _utanHojd: text som räknas upp eller följer ett reglage. data-fast: en yta med egen höjd, som boken i Bujjo.
      Det som redan är borttaget räknas inte, borttagningen är en egen ändring i rutan det låg i. */
  function utanHojd(n) { return !!n._utanHojd; }
  function andrarHojd(m) {
    var e = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    if (m.type === 'childList' && [].every.call(m.addedNodes, utanHojd) && [].every.call(m.removedNodes, utanHojd)) return false;
    if (!e || e._utanHojd || !e.isConnected || e.closest('[data-fast]')) return false;
    var k = e.closest('.kort');
    return !k || k.classList.contains('folj') || !!e.closest('.kort-huv');
  }

  /* Lägg till ett kort efter start (t.ex. ett per enhet i Smarta hem). Finns id redan returneras det kortet. */
  function lagg(vy, k) {
    var v = vyer[vy];
    if (!v) return null;
    var id = k.dataset.id;
    if (v.kort[id]) return v.kort[id];
    v.rot.appendChild(k);
    v.ordning.push(id);
    var w4 = Number(k.dataset.w) || 1;
    v.def[id] = { w: w4, w6: Number(k.dataset.w6) || (w4 === 1 ? 1 : Math.round(w4 * 1.5)), h: k.dataset.h === 'a' ? 'a' : (Number(k.dataset.h) || 1) * 2 };
    k.dataset.hem = vy; k.hubVy = v;
    bygg(v, k);
    v.kort[id] = k;
    return k;
  }

  /* ---------- Kort från andra flikar ---------- */
  /** Fliken som visas just nu. */
  function aktiv() {
    return Object.keys(vyer).map(function (x) { return vyer[x]; }).filter(function (v) { return !v.rot.hidden; })[0] || null;
  }
  /** Fliken där kortet ligger just nu: den egna, eller den som har lånat det. */
  function plats(k) { return k.hubVy; }
  /** Visas något av flikens kort just nu, på sin egen flik eller lånat? */
  function syns(hem) {
    var v = aktiv();
    return !!v && (v.vy === hem || v.ordning.some(function (id) { return v.kort[id].dataset.hem === hem; }));
  }
  /** Kortet, om fliken där det ligger visas, annars null. */
  function visad(hem, id) {
    var k = vyer[hem] && vyer[hem].kort[id];
    return k && !plats(k).rot.hidden ? k : null;
  }
  /** Sätter kortet direkt i fliken, på sin plats i flikens ordning. */
  function iOrdning(v, id) {
    var k = v.kort[id];
    if (window.HubStapel) window.HubStapel.rensa(k);
    var efter = v.ordning.slice(v.ordning.indexOf(id) + 1).map(function (x) { return v.kort[x]; }).filter(function (x) { return x.parentNode === v.rot; })[0];
    v.rot.insertBefore(k, efter || null);
  }
  /** Tar bort stapelns ram. Korten i den läggs direkt i fliken, nästa utritning bygger ramen igen om stapeln finns kvar. */
  function rivRam(v, sid) {
    var ram = v.ramar[sid];
    v.ordning.forEach(function (id) { if (ram.el.contains(v.kort[id])) iOrdning(v, id); });
    ram.uppdatera({ typ: 'rader', ids: [], els: [], namn: [], nu: null }); // släpper korten, så att ramen inte rör dem mer
    ram.el.remove();
    delete v.ramar[sid];
  }
  function lossa(v, k) { Object.keys(v.ramar).forEach(function (sid) { if (v.ramar[sid].el.contains(k)) rivRam(v, sid); }); }
  function lana(v, gid) {
    var p = gid.split('.'), hem = vyer[p[0]], k = hem.kort[p[1]];
    lossa(plats(k), k);
    var bredd = forstaGaster(v.rot)[gid], d = hem.def[p[1]];   // egen bredd på den här sidan, tills man drar i kortet
    v.def[gid] = bredd ? { w: Math.min(4, bredd), w6: bredd, h: d.h } : d; v.kort[gid] = k; v.ordning.push(gid);
    k.dataset.id = gid; k.hubVy = v;
    iOrdning(v, gid);
  }
  function lamnaHem(v, gid) {
    var p = gid.split('.'), k = v.kort[gid];
    lossa(v, k);
    v.ordning.splice(v.ordning.indexOf(gid), 1);
    delete v.kort[gid]; delete v.def[gid];
    k.dataset.id = p[1]; k.hubVy = vyer[p[0]];
    iOrdning(k.hubVy, p[1]);
  }
  function arGast(id) { return id.indexOf('.') > 0; }
  /** De valda korten från andra flikar som finns och som den inloggade får se. */
  function valdaGaster(v, g) {
    if (!('gaster' in v.rot.dataset)) return [];
    return (g._gaster || []).filter(function (gid) { var p = gid.split('.'); return vyer[p[0]] && vyer[p[0]].kort[p[1]] && flikar.far(p[0]); });
  }
  /** Fliken ska visas: egna kort kommer hem, valda kort från andra flikar flyttas hit. */
  function synkGaster(v, g) {
    v.ordning.slice().forEach(function (id) {
      var borta = !arGast(id) && plats(v.kort[id]);
      if (borta && borta !== v) lamnaHem(borta, v.vy + '.' + id);
    });
    var valda = valdaGaster(v, g);
    v.ordning.filter(arGast).forEach(function (gid) { if (valda.indexOf(gid) < 0) lamnaHem(v, gid); });
    valda.forEach(function (gid) { if (!v.kort[gid]) lana(v, gid); });
  }
  function valjGast(v, gid, pa) {
    var g = gemensamt(v.vy), s = lasEgen(v);
    g._gaster = (g._gaster || []).filter(function (x) { return x !== gid; });
    if (pa) g._gaster.push(gid);
    else {
      delete g[gid];
      if (g._staplar) g._staplar.forEach(function (st) { st.kort = st.kort.filter(function (x) { return x !== gid; }); });
    }
    delete s[gid];
    spara(v.vy, v.kol, s); sparaGem(v.vy, g);
    layout(v.vy); onAndrad(v.vy);
  }

  /** Uppdateringsknappen (data-uppdatera): kor() läser om kortet och lovar true när allt gick att läsa. */
  function uppdatera(k, kor) {
    k.addEventListener('uppdatera', function () {
      var ny = k.querySelector('.kort-ny'), info = k.querySelector('.kort-info').firstElementChild;
      if (ny.classList.contains('snurrar')) return;
      ny.classList.remove('klar', 'fel'); ny.classList.add('snurrar');
      info.textContent = 'kontrollerar…';
      kor().then(function (ok) {
        var kl = new Date().toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
        info.textContent = ok ? 'kontrollerat ' + kl : 'allt gick inte att kontrollera, försök igen';
        ny.title = ok ? 'Kontrollerat ' + kl + '. Tryck för att kontrollera igen.' : 'Allt gick inte att kontrollera. Tryck för att försöka igen.';
        ny.classList.remove('snurrar'); ny.classList.add(ok ? 'klar' : 'fel');
        if (ok) setTimeout(function () { ny.classList.remove('klar'); }, 3000);
      });
    });
  }

  /** v är kortets egen flik. Knapparna frågar plats(k), eftersom kortet kan ligga på en annan flik. */
  function bygg(v, k) {
    var h2 = k.querySelector('h2');
    var hv = document.createElement('div');
    hv.className = 'kort-huv';
    hv.innerHTML = '<span class="kort-ik">' + svg(k.dataset.ikon) + '</span><span class="kort-rub"></span><span class="kort-info"></span>' +
      '<button type="button" class="kort-min" title="Fäll ihop">' + svg('pil') + '</button>' +
      '<button type="button" class="kort-kugg" title="Inställningar för kortet">' + svg('kugg') + '</button>';
    // data-uppdatera: ikonen är en knapp som läser om kortet. Den som äger kortet lyssnar på händelsen "uppdatera".
    if (k.dataset.uppdatera) {
      var ny = document.createElement('button');
      ny.type = 'button'; ny.className = 'kort-ny'; ny.title = k.dataset.uppdatera; ny.setAttribute('aria-label', k.dataset.uppdatera);
      ny.innerHTML = svg('uppdatera');
      ny.addEventListener('click', function (e) { e.stopPropagation(); k.dispatchEvent(new Event('uppdatera')); });
      hv.querySelector('.kort-ik').replaceWith(ny);
    }
    // Ikonen öppnar en liten ruta med samlad info om ämnet (kortinfo.js), på de kort som har någon
    else if (window.HubKortInfo && HubKortInfo.har(v.vy, k.dataset.id)) {
      var ik = document.createElement('button');
      ik.type = 'button'; ik.className = 'kort-ik kort-ik-info'; ik.title = 'Visa samlad info'; ik.innerHTML = svg(k.dataset.ikon);
      ik.setAttribute('aria-label', 'Samlad info om ' + (h2 ? h2.firstChild.textContent.trim() : 'kortet'));
      ik.addEventListener('click', function (e) { e.stopPropagation(); HubKortInfo.oppna(k, svg(k.dataset.ikon)); });
      hv.querySelector('.kort-ik').replaceWith(ik);
    }
    if (h2) {
      var info = h2.querySelector('small, .small');
      if (info) { hv.querySelector('.kort-info').appendChild(info); }
      hv.querySelector('.kort-rub').textContent = h2.textContent.trim();
      if (h2.id) { hv.querySelector('.kort-rub').id = h2.id; h2.removeAttribute('id'); }
      k.dataset.rubrik = h2.textContent.trim();
      var head = h2.parentElement.classList.contains('panel-head') ? h2.parentElement : null;
      h2.remove();
      if (head && !head.children.length) head.remove();
    }
    var inne = document.createElement('div');
    inne.className = 'kort-inne';
    while (k.firstChild) inne.appendChild(k.firstChild);
    k.append(hv, inne);
    ['nw', 'ne', 'sw', 'se'].forEach(function (h) {
      var d = document.createElement('i');
      d.className = 'kort-horn h-' + h;
      d.dataset.horn = h;
      k.appendChild(d);
    });
    hv.querySelector('.kort-min').addEventListener('click', function (e) {
      e.stopPropagation();
      var v = plats(k), st = v.st.av[k.dataset.id];
      if (st && st.typ === 'rader') { vaxlaRad(v, st.id, k.dataset.id); return; }
      var eid = st ? st.id : k.dataset.id, s = lasEgen(v), c = s[eid] = s[eid] || {};
      c.min = !c.min;
      spara(v.vy, v.kol, s);
      layout(v.vy);
      onAndrad(v.vy);
    });
    hv.querySelector('.kort-kugg').addEventListener('click', function (e) { e.stopPropagation(); panel(plats(k).vy, k.dataset.id); });
    // I namnrader öppnar ett tryck på hela raden kortet
    hv.addEventListener('click', function (e) {
      var v = plats(k), st = v.st.av[k.dataset.id];
      if (!st || st.typ !== 'rader' || e.target.closest('button') || Date.now() - (v.drogs || 0) < 350) return;
      vaxlaRad(v, st.id, k.dataset.id);
    });
  }

  /* ---------- Staplar ---------- */
  function borta(v, id, g) { return !!(g[id] || {}).bort || 'dold' in v.kort[id].dataset; }
  /** Staplarna på fliken med de kort som finns just nu. Färre än två kort räknas som ett vanligt kort. */
  function lasStaplar(v, g) {
    var ut = { lista: [], av: {} };
    if (!window.HubStapel) return ut;
    (g._staplar || []).forEach(function (st) {
      var kort = st.kort.filter(function (id) { return v.kort[id] && !borta(v, id, g) && !ut.av[id]; });
      if (kort.length < 2) return;
      var x = { id: st.id, typ: st.typ, kort: kort, nu: kort.indexOf(st.nu) < 0 ? kort[0] : st.nu, oppna: st.oppna || [] };
      ut.lista.push(x);
      kort.forEach(function (id) { ut.av[id] = x; });
    });
    return ut;
  }
  function elFor(v, id) { return v.ramar[id] ? v.ramar[id].el : v.kort[id]; }
  function rubrik(v, id, g) { return (g[id] || {}).rub || v.kort[id].dataset.rubrik || id; }
  /** Ändrar en sparad stapel. fn får stapeln, hela valet och platserna för nuvarande kolumnantal. */
  function andraStapel(v, sid, fn, tyst) {
    // tyst: bara vilket kort som ligger överst, platserna rörs inte
    var g = gemensamt(v.vy), s = tyst ? las(v.vy, v.kol) : lasEgen(v), st = (g._staplar || []).filter(function (x) { return x.id === sid; })[0];
    if (!st) return;
    fn(st, g, s);
    if (!tyst) spara(v.vy, v.kol, s);
    sparaGem(v.vy, g);
    layout(v.vy);
    if (!tyst) onAndrad(v.vy);
  }
  /** Tar fram kortet när det ligger i en stapel. */
  function framfor(hem, id) {
    var k = vyer[hem] && vyer[hem].kort[id], v = k && plats(k), st = v && v.st.av[k.dataset.id];
    if (!st) return;
    if (st.typ !== 'rader') andraStapel(v, st.id, function (x) { x.nu = k.dataset.id; }, true);
    else if (st.oppna.indexOf(k.dataset.id) < 0) vaxlaRad(v, st.id, k.dataset.id);
  }
  function vaxlaRad(v, sid, id) {
    andraStapel(v, sid, function (st) {
      var o = st.oppna = st.oppna || [], i = o.indexOf(id);
      if (i >= 0) o.splice(i, 1); else { o.push(id); st.nu = id; }
    });
  }
  function bytSort(v, sid, typ) {
    andraStapel(v, sid, function (st, g, s) {
      if (st.typ === typ) return;
      var c = s[sid] = s[sid] || {};
      if (typ === 'rader') { c.h = 'a'; c.min = false; if (!(st.oppna || []).length) st.oppna = [st.nu]; }
      else if (st.typ === 'rader') c.h = stapelHojd(v, st.kort);
      st.typ = typ;
    });
  }
  /** Så många rader som det högsta kortet i stapeln har för sig självt, minst 3 (namnraden tar plats) och högst MAXH. */
  function stapelHojd(v, ids) {
    var s = las(v.vy, v.kol);
    return Math.min(MAXH, Math.max.apply(null, [3].concat(ids.map(function (id) {
      return hojdRutor(v, { id: id, h: (s[id] || {}).h || standard(v, id).h });
    }))));
  }
  /** Lägger fran (kort eller stapel) i till (kort eller stapel). Ny stapel: fråga hur den ska fungera. */
  function stapla(v, fran, till) {
    var s = lasEgen(v), g = gemensamt(v.vy), pos = platser(v), p = pos[till], lista = g._staplar = g._staplar || [];
    if (!p || fran === till) return;
    function hitta(id) { return lista.filter(function (x) { return x.id === id; })[0]; }
    var A = hitta(till), B = hitta(fran), nya = B ? B.kort : [fran], h = Math.max(3, hojdRutor(v, p), hojdRutor(v, pos[fran] || p)), ny = !A;
    if (B) lista.splice(lista.indexOf(B), 1);
    // Rester av gamla staplar (t.ex. där kort har tagits bort) får inte hålla kvar korten
    lista.forEach(function (x) { if (x !== A) x.kort = x.kort.filter(function (id) { return id !== till && nya.indexOf(id) < 0; }); });
    if (A) A.kort = A.kort.filter(function (id) { return nya.indexOf(id) < 0; }).concat(nya);
    else {
      A = { id: 'st' + Date.now().toString(36), typ: B ? B.typ : 'svep', kort: [till].concat(nya), oppna: B ? B.oppna : [] };
      lista.push(A);
      s[A.id] = { x: p.x, y: p.y, w: p.w, h: A.typ === 'rader' ? 'a' : Math.min(MAXH, h) };
    }
    // På mobilen (två kolumner) blir stapeln så stor att även det bredaste kortet går att läsa
    if (v.kol <= 2 && pos[fran]) {
      var c = s[A.id] = s[A.id] || { x: p.x, y: p.y, h: p.h };
      c.w = Math.max(p.w, pos[fran].w);
      if (c.x + c.w > v.kol) c.x = v.kol - c.w;
      if (A.typ !== 'rader' && c.h !== 'a') c.h = Math.min(MAXH, h);
    }
    A.nu = B ? B.nu : fran;
    if (A.typ === 'rader') A.oppna = (A.oppna || []).concat(A.nu);
    if (B) delete s[fran];
    g._staplar = lista.filter(function (x) { return x.kort.length > 1; });
    spara(v.vy, v.kol, s); sparaGem(v.vy, g);
    layout(v.vy); onAndrad(v.vy);
    if (ny && !B) valjSort(v, A.id);
  }
  /** Tar ut ett kort ur stapeln och lägger det rakt under. Är bara ett kort kvar blir det ett vanligt kort igen. */
  function taUr(v, sid, id) {
    var p = platser(v)[sid];
    andraStapel(v, sid, function (st, g, s) {
      st.kort = st.kort.filter(function (x) { return x !== id; });
      st.oppna = (st.oppna || []).filter(function (x) { return x !== id; });
      if (st.nu === id) st.nu = st.kort[0];
      if (p) {
        var c = s[id] = s[id] || {};
        c.x = Math.min(p.x, Math.max(0, v.kol - Math.min(v.kol, c.w || standard(v, id).w))); c.y = p.y + hojdRutor(v, p);
      }
      if (st.kort.length > 1) return;
      g._staplar = g._staplar.filter(function (x) { return x !== st; });
      var sist = st.kort[0];
      if (sist && p) { var k = s[sist] = s[sist] || {}; k.x = p.x; k.y = p.y; k.w = p.w; }
      delete s[sid];
    });
  }
  /** Ramarna i sidan följer de sparade staplarna. Korten flyttas bara när de går in i eller ur en stapel. */
  function synkRamar(v, g) {
    var kvar = {};
    v.st.lista.forEach(function (st) {
      kvar[st.id] = true;
      var ram = v.ramar[st.id];
      if (!ram) {
        ram = v.ramar[st.id] = window.HubStapel.skapa(st.id, { nu: function (id) {
          // Bara höjden kan ändras av ett byte, innehållet är redan ritat
          andraStapel(v, st.id, function (x) { x.nu = id; }, true);
        } });
        v.rot.appendChild(ram.el);
      }
    });
    // Ut ur staplar: tillbaka på sin plats i flikens ordning
    v.ordning.forEach(function (id) { if (!v.st.av[id] && v.kort[id].parentNode !== v.rot) iOrdning(v, id); });
    Object.keys(v.ramar).forEach(function (sid) { if (!kvar[sid]) rivRam(v, sid); });
    v.st.lista.forEach(function (st) {
      v.ramar[st.id].uppdatera({ typ: st.typ, ids: st.kort, els: st.kort.map(function (id) { return v.kort[id]; }), namn: st.kort.map(function (id) { return rubrik(v, id, g); }), nu: st.nu });
    });
  }

  /* ---------- Placering ---------- */
  function overlapp(a, b) {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }
  /** Kortets storlek när inget är sparat. */
  function standard(v, id) {
    var kol = v.kol, d = v.def[id], dw = kol >= 6 ? d.w6 : d.w, dh = d.h;
    if (kol <= 2 && !(d.w === 1 && (d.h === 2 || v.kort[id].dataset.halv))) {
      // Smal skärm: större kort tar hela bredden, kort utan diagram följer innehållet
      dw = kol;
      if (!v.kort[id].querySelector('.fyll')) dh = 'a';
      else if (dh > 4) dh = 4;
    }
    return { w: dw, h: dh };
  }
  /** Flikens ordning, eller den som följde med en layout från en skärm med annan bredd (_ordning, se layout.js). */
  function lasordning(v, g, s) {
    var o = s._ordn || g._ordning;
    if (!o) return v.ordning;
    function plats(id) { if (s._ordn && v.st.av[id]) id = v.st.av[id].id; var i = o.indexOf(id); return i < 0 ? o.length : i; }
    return v.ordning.slice().sort(function (a, b) { return plats(a) - plats(b) || v.ordning.indexOf(a) - v.ordning.indexOf(b); });
  }
  /** Lägger kort utan sparad plats på första lediga ruta, i flikens ordning. En stapel räknas som ett kort. */
  /** Appen visar inte tomma kort som bara ägaren har något i. */
  function appDold(v, id) { return !!window.HubAppen && !window.HubAppen.arAgare() && 'agare' in v.kort[id].dataset; }
  function platser(v) {
    var kol = v.kol, s = las(v.vy, kol), g = gemensamt(v.vy), pos = {}, lagda = [];
    v.st = lasStaplar(v, g);
    var lista = [];
    lasordning(v, g, s).forEach(function (id) {
      if (borta(v, id, g) || appDold(v, id)) return;
      var st = v.st.av[id], c = s[id] || {}, d;
      if (st) {
        if (lista.some(function (p) { return p.id === st.id; })) return;
        // Annat kolumnantal än där stapeln skapades: börja på första kortets plats
        c = s[st.id] || { x: (s[st.kort[0]] || {}).x, y: (s[st.kort[0]] || {}).y };
        d = { w: standard(v, st.kort[0]).w, h: st.typ === 'rader' || (st.id.indexOf('std-') === 0 && standard(v, st.kort[0]).h === 'a') ? 'a' : 4 };
        id = st.id;
      } else d = standard(v, id);
      var w = Math.min(kol, c.w || d.w), h = c.h || d.h;
      lista.push({ id: id, w: w, h: h, x: c.x, y: c.y, min: !!c.min });
    });
    if (s._auto) breddaUt(lista, kol);
    lista.forEach(function (p) {
      var w = p.w;
      if (p.x == null || p.y == null || p.x + w > kol) {
        p.x = null;
        var hojd = hojdRutor(v, p);
        // Den första lediga rutan börjar alltid vid en kant: överst, till vänster, eller där ett annat kort slutar
        var ner = kanter(lagda, 'y', 'h'), hoger = kanter(lagda, 'x', 'w').filter(function (x) { return x + w <= kol; });
        ner.some(function (y) {
          return hoger.some(function (x) {
            var prov = { x: x, y: y, w: w, h: hojd };
            if (lagda.some(function (q) { return overlapp(prov, q); })) return false;
            p.x = x; p.y = y;
            return true;
          });
        });
      }
      pos[p.id] = p;
      lagda.push(rutor(v, p));
    });
    return pos;
  }
  /**
   * Automatisk utläggning på en bred skärm: fyll raden. Korten räknas rad för rad i ordning, och det som blir över delas mellan
   * de breda korten på raden (3 kolumner eller mer). Små kort behåller sin storlek, luckan efter dem tar nästa lilla kort.
   * Räknar bara på bredden, aldrig på höjden, annars skulle bredden kunna ändras fram och tillbaka när innehållet mäts.
   */
  function breddaUt(lista, kol) {
    var rad = [], summa = 0;
    function klar() {
      var breda = rad.filter(function (p) { return p.w >= 3; }), over = kol - summa, tot = breda.reduce(function (n, p) { return n + p.w; }, 0);
      breda.forEach(function (p, i) {
        var till = i === breda.length - 1 ? over : steg(over * p.w / tot);
        tot -= p.w; over -= till; p.w += till;
      });
      rad = []; summa = 0;
    }
    lista.forEach(function (p) {
      if (summa + p.w > kol) klar();
      rad.push(p); summa += p.w;
    });
    klar();
  }
  /** 0 och alla ställen där ett kort slutar, i ordning. */
  function kanter(lagda, start, langd) {
    return [0].concat(lagda.map(function (q) { return q[start] + q[langd]; })).sort(function (a, b) { return a - b; });
  }
  /** Kort som följer innehållet tar hela rader, så att sparade platser gäller även när texten ändras. Luften som blir över dras av när raderna ritas, se radkanter. */
  function hojdRutor(v, p) {
    if (p.h !== 'a') return p.h;
    var px = (v.auto || {})[p.id] || 200;
    return Math.max(1, Math.ceil((px + GAP) / (rutH() + GAP)));
  }
  function rutor(v, p) { return { x: p.x, y: p.y, w: p.w, h: hojdRutor(v, p) }; }

  /** Flyttar kort som hamnar under ett annat rakt nedåt (bara de som krockar). */
  function knuffa(v, pos, fast) {
    var lista = Object.keys(pos).map(function (id) { return pos[id]; }), hojd = {};
    lista.forEach(function (p) { hojd[p.id] = hojdRutor(v, p); });   // ändras inte här, bara platserna
    for (var varv = 0; varv < 60; varv++) {
      var flytt = false;
      lista.sort(function (a, b) { return a.y - b.y || (a.id === fast ? -1 : b.id === fast ? 1 : 0); });
      for (var i = 0; i < lista.length; i++) {
        for (var j = 0; j < lista.length; j++) {
          var a = lista[i], b = lista[j];
          if (a === b || b.id === fast) continue;
          if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + hojd[b.id] && b.y < a.y + hojd[a.id] && (b.y >= a.y || a.id === fast)) { b.y = a.y + hojd[a.id]; flytt = true; }
        }
      }
      if (!flytt) break;
    }
  }

  /** Drar korten uppåt till första lediga rad i sina kolumner och sparar platserna. */
  function packa(v, pos, s) {
    var klara = [];
    Object.keys(pos).map(function (id) { return pos[id]; }).sort(function (a, b) { return a.y - b.y || a.x - b.x; }).forEach(function (p) {
      function krock() { return klara.some(function (q) { return overlapp(rutor(v, p), rutor(v, q)); }); }
      while (p.y > 0) { p.y -= STEG; if (krock()) { p.y += STEG; break; } }
      klara.push(p);
      if (s[p.id] && s[p.id].y != null) s[p.id].y = p.y;
    });
    delete s._packa;
    spara(v.vy, v.kol, s);
  }

  /**
   * Överkanten för varje steg nedåt, mellanrummet inräknat. Ett steg blir lägre när alla kort som ligger på det har luft över:
   * kort som följer innehållet sluter då tätt (Niklas 2027-01-02: "varför så mycket döyta"), och kort bredvid varandra har kvar samma nederkant.
   * Räknas nerifrån, så att luften tas från kortens nederkant. Medan ett kort dras behåller raderna det lämnat sin höjd (v.kanter0),
   * annars skulle de andra korten glida undan från muspekaren.
   */
  function radkanter(v, lista) {
    var steg = STEG * (rutH() + GAP), antal = 0, hojder = [], toppar = [0], r;
    var kort = lista.map(function (p) {
      var slut = p.ey + p.eh, px = p.min ? HDR : p.h === 'a' ? (v.auto || {})[p.id] : 0;
      antal = Math.max(antal, Math.round(slut / STEG));
      return { fran: p.ey, till: slut, luft: px ? Math.max(0, p.eh * (rutH() + GAP) - GAP - px) : 0 };
    });
    for (r = antal - 1; r >= 0; r--) {
      var har = kort.filter(function (k) { return k.fran <= r * STEG && k.till > r * STEG; });
      var bort = har.reduce(function (m, k) { return Math.min(m, k.luft); }, steg);
      if (!har.length) bort = v.kanter0 && r + 1 < v.kanter0.length ? steg - v.kanter0[r + 1] + v.kanter0[r] : 0;
      har.forEach(function (k) { k.luft -= bort; });
      hojder[r] = steg - bort;
    }
    hojder.forEach(function (h) { toppar.push(toppar[toppar.length - 1] + h); });
    return toppar;
  }

  /* ---------- Rita ut ---------- */
  function layout(vy, tillfallig) {
    var v = vyer[vy];
    if (!v || vilar) return;
    if (!v.rot.offsetParent) {
      // Fliken syns inte, men dess kort kan ligga på den som gör det
      var a = v.rot.hidden && syns(vy) && aktiv();
      if (a) a.snart();
      if (RAM) RAM.folj(v);
      return;
    }
    var kol = kolumner(v.rot);
    if (kol !== v.kol) { v.kol = kol; }
    v.rot.style.setProperty('--kol', kol);
    var g = gemensamt(vy);
    if (!v.drar) synkGaster(v, g);
    // Mät korten som följer innehållet (i sin riktiga bredd)
    var colW = (v.rot.clientWidth - GAP * (kol - 1)) / kol;
    v.auto = v.auto || {};
    var pos = tillfallig || platser(v), sparat = las(vy, kol), mats = [];
    synkRamar(v, g);
    Object.keys(v.kort).forEach(function (id) {
      var k = v.kort[id], st = v.st.av[id], p = pos[st ? st.id : id], rader = st && st.typ === 'rader';
      k.hidden = !p;
      if (!p) return;
      var gg = g[id] || {};
      var kr = k.querySelector('.kort-rub');
      if (gg.rub) { if (kr.textContent !== gg.rub) kr.textContent = gg.rub; k.dataset.egen = '1'; }
      else if (k.dataset.egen) { kr.textContent = k.dataset.rubrik || ''; delete k.dataset.egen; }
      k.style.setProperty('--ts', (gg.ts || TS) / 100);
      k.dataset.vald = gg.lay || '';
      // Kort i namnrader har sin egen höjd när stapeln följer innehållet, annars delar de öppna på platsen
      var h = p.h, stang = p.min, bredPx = colW * p.w + GAP * (p.w - 1);
      if (st) {
        var kant = window.HubStapel.kanter(st.typ, st.kort.length);
        bredPx -= kant[0] + kant[1];
        if (rader) {
          stang = st.oppna.indexOf(id) < 0;
          if (h === 'a') h = (sparat[id] || {}).h || standard(v, id).h;
        }
      }
      var min = k.querySelector('.kort-min');
      min.title = rader && stang ? 'Öppna' : stang ? 'Fäll ut' : 'Fäll ihop';
      k.classList.toggle('ihop', stang);
      k.classList.toggle('folj', h === 'a');
      // Storleksklass som innehållet anpassar sig efter, i pixlar så att den gäller för 4 och 6 kolumner:
      // liten (smal och låg), bred (bred och låg), hog (smal och hög), stor. Följ innehållet räknas som hög.
      var smal = bredPx < 400 || (v.kol <= 2 && p.w <= 1);
      var lag = h !== 'a' && h < 3;
      k.dataset.storlek = smal ? (lag ? 'liten' : 'hog') : (lag ? 'bred' : 'stor');
      k.classList.toggle('liten', k.dataset.storlek === 'liten');
      if (rader) { k.style.height = stang ? HDR + 'px' : p.h !== 'a' ? '' : h === 'a' ? 'auto' : (h * (rutH() + GAP) - GAP) + 'px'; return; }
      if (p.h === 'a' && !p.min && (!st || st.nu === id)) {
        k.style.width = bredPx + 'px';
        // Mät med höjd auto, annars växer kortet med sin egen gamla höjd
        mats.push({ k: k, st: st, id: st ? st.id : id, gammal: k.style.height });
        k.style.height = 'auto';
        if (st) k.style.bottom = 'auto';
      }
    });
    // Alla kort läses på en gång och ställs sedan tillbaka. Vartannat skriva och läsa tvingar fram en ny utläggning av sidan för varje kort.
    mats.forEach(function (m) { m.px = Math.max(HDR + 40, m.k.offsetHeight); });
    mats.forEach(function (m) {
      m.k.style.height = m.gammal;
      if (m.st) { m.k.style.bottom = ''; m.k.style.width = ''; }
      v.auto[m.id] = m.px + (m.st ? window.HubStapel.RAD : 0);
    });
    v.st.lista.forEach(function (st) {
      var p = pos[st.id], ram = v.ramar[st.id].el;
      if (!p) return;
      ram.classList.toggle('ihop', p.min);
      ram.classList.toggle('fast', p.h !== 'a');
      if (st.typ !== 'rader' || p.h !== 'a') return;
      // Mäts i den slutliga bredden, ramen kan vara på väg dit
      st.kort.forEach(function (id) { v.kort[id].style.width = (colW * p.w + GAP * (p.w - 1)) + 'px'; });
      v.auto[st.id] = st.kort.reduce(function (sum, id) { return sum + v.kort[id].offsetHeight + 8; }, -8);
      st.kort.forEach(function (id) { v.kort[id].style.width = ''; });
    });
    if (!tillfallig) {
      pos = platser(v);
      knuffa(v, pos);
      if (sparat._packa) packa(v, pos, sparat);
    }
    // Effektiv rad: hopfällda kort tar bara rubrikens höjd, korten under i samma kolumner följer med
    var lista = Object.keys(pos).map(function (id) { return pos[id]; });
    lista.forEach(function (p) {
      var upp = 0;
      lista.forEach(function (q) {
        if (q === p || !q.min) return;
        var r = rutor(v, q);
        if (r.y + r.h <= p.y && q.x <= p.x && q.x + q.w >= p.x + p.w) upp += r.h - 1;
      });
      p.ey = p.y - upp;
      p.eh = p.min ? 1 : hojdRutor(v, p);
    });
    var toppar = radkanter(v, lista);
    function topp(rad) { return toppar[rad / STEG]; }
    var botten = 0;
    lista.forEach(function (p) {
      var k = elFor(v, p.id);
      var dras = k.classList.contains('flyttas') || k.classList.contains('andras');
      if (dras && !RAM) return;
      var t = topp(p.ey), h;
      if (p.min) h = HDR;
      else h = topp(p.ey + p.eh) - GAP - t; // följ innehållet: fylls bara ut när ett högre kort ligger bredvid
      if (dras) {
        // Kortet sitter vid fingret, men platsen där det hamnar hålls ledig och ritas streckad
        v.landa = { l: p.x * (colW + GAP), t: t, w: colW * p.w + GAP * (p.w - 1), h: h };
        botten = Math.max(botten, t + h);
        return;
      }
      k.style.left = (p.x * (colW + GAP)) + 'px';
      k.style.top = t + 'px';
      k.style.width = (colW * p.w + GAP * (p.w - 1)) + 'px';
      k.style.height = h + 'px';
      botten = Math.max(botten, t + h);
    });
    if (arTatt(v)) botten = tatt(v, lista);
    v.rot.style.height = botten + 'px';
    v.colW = colW; v.toppar = toppar;
    if (RAM) RAM.folj(v);
    if (!tillfallig) v.vakt.takeRecords();   // allt som ändrats hittills är redan mätt här
    if (window.HubDiagram && window.HubDiagram.sena) window.HubDiagram.sena();
  }

  /** Appen: korten tätt under varandra i sin exakta höjd, utan utfyllnad till hela rader. */
  function arTatt(v) { return !!window.HubAppen && v.kol <= 2; }
  /** Överkanten för varje kort när de ligger tätt: { id: { t, h } }, och hur långt ner det sista når. */
  function tataLagen(v, lista) {
    var ned = [], ut = {}, botten = 0;
    lista.slice().sort(function (a, b) { return a.ey - b.ey || a.x - b.x; }).forEach(function (p) {
      var t = 0, x, h = p.min ? HDR : p.h === 'a' && v.auto[p.id] ? v.auto[p.id] : hojdRutor(v, p) * (rutH() + GAP) - GAP;
      for (x = p.x / STEG; x < (p.x + p.w) / STEG; x++) t = Math.max(t, ned[x] || 0);
      for (x = p.x / STEG; x < (p.x + p.w) / STEG; x++) ned[x] = t + h + GAP;
      ut[p.id] = { t: t, h: h }; botten = Math.max(botten, t + h);
    });
    return { kort: ut, botten: botten };
  }
  function tatt(v, lista) {
    var l = tataLagen(v, lista);
    lista.forEach(function (p) {
      var k = elFor(v, p.id), q = l.kort[p.id];
      if (k.classList.contains('flyttas')) { v.landa.t = q.t; v.landa.h = q.h; return; }
      k.style.top = q.t + 'px'; k.style.height = q.h + 'px';
    });
    return l.botten;
  }
  /** Raden där kortet ska ligga för att hamna närmast höjden T när korten ligger tätt. Bara kanterna på de andra korten är möjliga. */
  function tatRad(v, start, id, x, T) {
    var bast = null, y0 = start[id].y, nyckel = x + JSON.stringify(v.auto), minne = v.tatMinne;
    // Var kortet hamnar för varje möjlig rad beror inte på fingrets höjd. Räknas om när draget är nytt, kolumnen byts eller ett kort får en ny höjd.
    if (!minne || minne.start !== start || minne.nyckel !== nyckel) {
      var ys = [0];
      Object.keys(start).forEach(function (n) { if (n !== id) { var r = rutor(v, start[n]); ys.push(r.y, r.y + r.h); } });
      minne = v.tatMinne = { start: start, nyckel: nyckel, rader: ys.filter(function (y, i) { return ys.indexOf(y) === i; }).map(function (y) {
        var pos = kopia(start), lista;
        pos[id].x = x; pos[id].y = y;
        knuffa(v, pos, id);
        lista = Object.keys(pos).map(function (n) { pos[n].ey = pos[n].y; return pos[n]; });
        return { y: y, t: tataLagen(v, lista).kort[id].t };
      }) };
    }
    minne.rader.forEach(function (r) {
      var d = Math.abs(r.t - T);
      if (!bast || d < bast.d - 0.5 || (d < bast.d + 0.5 && Math.abs(r.y - y0) < Math.abs(bast.y - y0))) bast = { d: d, y: r.y };
    });
    return bast.y;
  }
  function kopia(pos) { var ut = {}; Object.keys(pos).forEach(function (id) { ut[id] = Object.assign({}, pos[id]); }); return ut; }

  /* ---------- Flytta och ändra storlek ---------- */
  function dra(v) {
    var akt = null, hall = null;
    function cell(px, py) {
      // närmaste steg nedåt utifrån radernas lägen, och upp till sex rader under det sista kortet
      var toppar = v.kanter0 || v.toppar, sist = toppar.length - 1, y = 0, bast = Infinity;
      for (var r = 0; r <= sist + 6 / STEG; r++) {
        var t = toppar[Math.min(r, sist)] + Math.max(0, r - sist) * STEG * (rutH() + GAP);
        if (Math.abs(t - py) <= bast) { bast = Math.abs(t - py); y = r * STEG; }   // ihoptryckta steg ligger på samma höjd: det sista är det under kortet
      }
      return { x: steg(px / (v.colW + GAP)), y: y };
    }
    /** Mitten på de andra korten, där ett släpp staplar i stället för att flytta. Mäts innan något har knuffats undan. */
    function malRutor(id) {
      return window.HubStapel ? Object.keys(platser(v)).filter(function (x) { return x !== id; }).map(function (x) {
        var k = elFor(v, x), l = k.offsetLeft, t = k.offsetTop, w = k.offsetWidth, h = k.offsetHeight;
        return { id: x, k: k, cx: l + w / 2, cy: t + h / 2, rx: Math.min(w * 0.3, 170), ry: Math.min(h * 0.3, 110) };
      }) : [];
    }
    function visaMal(m) {
      if (akt.stapla === m) return;
      if (akt.stapla) akt.stapla.k.classList.remove('stapla-mal');
      if (akt.tips) { akt.tips.remove(); akt.tips = null; }
      akt.stapla = m;
      akt.k.classList.toggle('staplas', !!m);
      if (!m) return;
      m.k.classList.add('stapla-mal');
      akt.tips = document.createElement('div');
      akt.tips.className = 'stapla-tips';
      akt.tips.textContent = m.k.classList.contains('stapel') ? 'Släpp för att lägga i stapeln' : 'Släpp för att stapla';
      akt.tips.style.left = m.cx + 'px'; akt.tips.style.top = m.cy + 'px';
      v.rot.appendChild(akt.tips);
    }
    /** Appen: draget följer bildrutorna i stället för varje rörelse, och sidan rullar med när fingret når skärmens kant. */
    function folj() {
      if (!akt) return;
      var e = akt.sista, h = akt.horn, ned = RAM.nederkant(), d = 0;
      if (!h || /[ns]/.test(h)) {
        if (e.clientY > ned - 70) d = Math.min(16, (e.clientY - ned + 70) / 5); else if (e.clientY < 70) d = -Math.min(16, (70 - e.clientY) / 5);
        if (d && akt.rort) window.scrollBy(0, d);
      }
      if (akt.rort && (d || akt.ny || akt.over)) { akt.ny = false; flytta(e); }
      akt.raf = requestAnimationFrame(folj);
    }
    function start(e, k, horn) {
      var id = k.dataset.id, start = platser(v), p = start[id];
      var rect = k.getBoundingClientRect(), rot = v.rot.getBoundingClientRect();
      akt = { e0: e, k: k, id: id, horn: horn, start: start, p0: JSON.parse(JSON.stringify(p)),
        dx: e.clientX - rect.left, dy: e.clientY - rect.top, rot: rot, l0: rect.left - rot.left, t0: rect.top - rot.top,
        w0: rect.width, h0: rect.height, sist: null, mal: horn ? [] : malRutor(id) };
      v.drar = true; v.kanter0 = v.toppar;
      // I appen följer ramen fingret, och kortet lägger sig i närmaste steg innanför
      if (!RAM || !horn) k.classList.add(horn ? 'andras' : 'flyttas');
      document.body.classList.add('kort-drar');
      if (RAM) {
        akt.sista = e; RAM.valj(v, id);
        if (e.pointerType !== 'mouse' && navigator.vibrate) navigator.vibrate(12);
        folj();
      }
    }
    function ror(e) {
      if (!akt) return;
      if (e.cancelable) e.preventDefault();
      if (!RAM) { flytta(e); return; }
      if (e.pointerId !== akt.e0.pointerId) return;
      if (!akt.rort && Math.abs(e.clientX - akt.e0.clientX) + Math.abs(e.clientY - akt.e0.clientY) < 5) return;
      akt.sista = e; akt.ny = akt.rort = true;
    }
    function flytta(e) {
      var rot = v.rot.getBoundingClientRect(), k = akt.k, pos = kopia(akt.start), p = pos[akt.id];
      if (!akt.horn) {
        var L = e.clientX - rot.left - akt.dx, T = e.clientY - rot.top - akt.dy;
        k.style.left = L + 'px'; k.style.top = T + 'px';
        var mx = e.clientX - rot.left, my = e.clientY - rot.top;
        var m = akt.mal.filter(function (x) { return Math.abs(mx - x.cx) < x.rx && Math.abs(my - x.cy) < x.ry; })[0] || null;
        if (RAM) {
          // Man ska kunna dra förbi ett kort utan att det blir en stapel: håll kvar en liten stund
          if (akt.over !== m) { akt.over = m; akt.overT = Date.now(); }
          if (m && Date.now() - akt.overT < 600) m = null;
          RAM.drar({ horn: null, y: e.clientY, r: { l: L, t: T, w: akt.w0, h: akt.h0 }, matt: [p.w, hojdRutor(v, p)], mal: m && m.id });
        }
        visaMal(m);
        if (m) {
          // De andra korten går tillbaka till sina platser medan man siktar på ett av dem
          if (akt.sist !== 'stapla') { akt.sist = 'stapla'; akt.pos = null; layout(v.vy, pos); }
          return;
        }
        var c = cell(L, T);
        p.x = Math.max(0, Math.min(v.kol - p.w, c.x));
        p.y = arTatt(v) ? tatRad(v, akt.start, akt.id, p.x, T) : Math.max(0, c.y);
      } else {
        var h = akt.horn, ex = e.clientX - rot.left, ey = e.clientY - rot.top;
        var l = akt.l0, t = akt.t0, r = akt.l0 + akt.w0, b = akt.t0 + akt.h0;
        if (h.indexOf('w') >= 0) l = Math.min(ex, r - 60); else if (h.indexOf('e') >= 0) r = Math.max(ex, l + 60);
        if (h.indexOf('n') >= 0) t = Math.min(ey, b - 40); else if (h.indexOf('s') >= 0) b = Math.max(ey, t + 40);
        if (RAM) { l = Math.max(0, l); r = Math.min(v.rot.clientWidth, r); }
        else { k.style.left = l + 'px'; k.style.top = t + 'px'; k.style.width = (r - l) + 'px'; k.style.height = (b - t) + 'px'; }
        var cw = v.colW + GAP, ch = rutH() + GAP;
        // Inte utanför kanten, då skulle kortet hoppa till en annan ledig plats
        var plats = h.indexOf('w') >= 0 ? akt.p0.x + akt.p0.w : v.kol - akt.p0.x;
        var w = Math.max(Math.min(MINB, plats), Math.min(plats, steg((r - l + GAP) / cw)));
        var hh = Math.max(1, Math.min(MAXH, steg((b - t + GAP) / ch)));
        if (h.indexOf('w') >= 0) p.x = Math.max(0, akt.p0.x + akt.p0.w - w);
        if (h.indexOf('n') >= 0) p.y = Math.max(0, akt.p0.y + rutor(v, akt.p0).h - hh);
        // Kanterna finns bara i appen: där ändras bara det ena måttet, och ett kort som följer innehållet fortsätter med det när bredden ändras
        if (/[ew]/.test(h)) p.w = w;
        if (/[ns]/.test(h)) { p.h = hh; p.min = false; }
        if (RAM) RAM.drar({ horn: h, y: e.clientY, r: { l: l, t: t, w: r - l, h: b - t }, matt: [p.w, hojdRutor(v, p)], mal: null });
      }
      var sig = p.x + ',' + p.y + ',' + p.w + ',' + p.h;
      if (sig === akt.sist) return;
      akt.sist = sig;
      knuffa(v, pos, akt.id);
      akt.pos = pos;
      layout(v.vy, pos);
      // Ny bredd kan ha gett kortet en ny höjd: då måste korten under flyttas en gång till
      if (RAM && akt.horn && p.h === 'a') { knuffa(v, pos, akt.id); layout(v.vy, pos); }
    }
    function slut(e) {
      var avbrutet = e && e.type === 'pointercancel';
      if (!akt || (RAM && e && e.pointerId !== akt.e0.pointerId)) return;
      if (RAM) { cancelAnimationFrame(akt.raf); if (akt.ny && !avbrutet) flytta(akt.sista); }
      var k = akt.k, pos = akt.pos, id = akt.id, m = akt.stapla;
      visaMal(null);
      k.classList.remove('flyttas', 'andras', 'lyft');
      if (pos || m || akt.e0.pointerType === 'touch') v.drogs = Date.now();
      document.body.classList.remove('kort-drar');
      if (pos) {
        var s = lasEgen(v);
        Object.keys(pos).forEach(function (id) {
          var c = s[id] = s[id] || {}, p = pos[id];
          c.x = p.x; c.y = p.y;
          if (id === akt.id) { c.w = p.w; c.h = p.h; c.min = p.min; }
        });
        spara(v.vy, v.kol, s);
      }
      akt = null; v.drar = false; v.kanter0 = null; v.tatMinne = null;
      if (m && !avbrutet) { if (RAM) RAM.stang(); stapla(v, id, m.id); return; }
      layout(v.vy);
      if (RAM) RAM.klart();
      onAndrad(v.vy);
    }
    v.rot.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      // I ändringsläget går hela kortet att hålla i
      var horn = e.target.closest('.kort-horn'), huv = e.target.closest(RAM && RAM.pa(v) ? '.kort, .stapel' : '.kort-huv, .stapel-rad');
      // Namnen fyller hela raden på en telefon: i appen går det att hålla inne på dem också, ett vanligt tryck byter kort som förut
      if (!horn && (!huv || (e.target.closest('button') && !(RAM && e.pointerType === 'touch' && e.target.closest('.stapel-namn'))))) return;
      var k = e.target.closest('.stapel') || e.target.closest('.kort');
      if (!k || v.kol < 1) return;
      if (e.pointerType === 'touch') {
        // Håll fingret still en halv sekund, sedan går kortet att dra (surfplatta och telefon)
        var x0 = e.clientX, y0 = e.clientY;
        clearTimeout(hall);
        hall = setTimeout(function () { start(e, k, horn && horn.dataset.horn); k.classList.add('lyft'); }, 450);
        var avbryt = function (ev) { if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) > 10 && !akt) clearTimeout(hall); };
        document.addEventListener('pointermove', avbryt, { passive: true });
        document.addEventListener('pointerup', function upp() { clearTimeout(hall); document.removeEventListener('pointermove', avbryt); document.removeEventListener('pointerup', upp); }, { once: true });
        return;
      }
      e.preventDefault();
      start(e, k, horn && horn.dataset.horn);
    });
    v.rot.addEventListener('touchmove', function (e) { if (akt) e.preventDefault(); }, { passive: false });
    document.addEventListener('pointermove', ror);
    v.borja = start;
    document.addEventListener('pointerup', slut);
    document.addEventListener('pointercancel', slut);
  }

  /* ---------- Kugghjulet: panel mitt på skärmen ---------- */
  function panel(vy, id) {
    var v = vyer[vy], k = v.kort[id];
    var s, c, g, gg, st, w, h, hojd;
    /** Läser om det sparade. I en stapel gäller bredd och höjd hela stapeln. */
    function hamta() {
      s = lasEgen(v); g = gemensamt(vy); gg = g[id] = g[id] || {};
      var p = platser(v)[(v.st.av[id] || { id: id }).id] || { w: 1, h: 1 };
      st = v.st.av[id];
      var eid = st ? st.id : id;
      c = s[eid] = s[eid] || {};
      if (st && c.x == null) { c.x = p.x; c.y = p.y; }
      w = p.w; h = p.h; hojd = hojdRutor(v, p);
    }
    var lays = (k.dataset.layouter || '').split('|').filter(Boolean);
    var bg = document.createElement('div');
    bg.className = 'kp-bg';
    function val(lista, aktiv, fn) {
      var rad = document.createElement('div');
      rad.className = 'kp-val';
      lista.forEach(function (x) {
        var b = document.createElement('button');
        b.type = 'button';
        if (x[2]) { b.className = 'med-ikon'; b.innerHTML = x[2]; }
        b.append(x[1]);
        if (String(x[0]) === String(aktiv)) b.classList.add('aktiv');
        b.addEventListener('click', function () { fn(x[0]); rita(); });
        rad.appendChild(b);
      });
      return rad;
    }
    /** Hela mått som knappar, och minus och plus för ett litet steg i taget. nu: måttet just nu, även när kortet följer innehållet. */
    function matt(lista, aktiv, nu, min, max, fn) {
      var r = val(lista, aktiv, fn), grupp = document.createElement('div'), visar = document.createElement('span');
      function kn(tecken, text, n) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'kp-steg'; b.textContent = tecken; b.title = text; b.setAttribute('aria-label', text);
        b.disabled = n < min || (n > max && n > nu);
        b.addEventListener('click', function () {
          fn(Math.min(max, n)); rita();
          var igen = bg.querySelector('.kp-steg[aria-label="' + text + '"]');
          if (igen) igen.focus();
        });
        return b;
      }
      grupp.className = 'kp-stegar'; visar.textContent = String(nu).replace('.', ',');
      var namn = max === MAXH ? ['Lite lägre', 'Lite högre'] : ['Lite smalare', 'Lite bredare'];
      grupp.append(kn('−', namn[0], nu - STEG), visar, kn('+', namn[1], nu + STEG));
      r.append(grupp);
      return r;
    }
    function rad(etikett, inn) {
      var r = document.createElement('div');
      r.className = 'kp-rad';
      var e = document.createElement('span');
      e.className = 'kp-etikett';
      e.textContent = etikett;
      r.append(e, inn);
      return r;
    }
    function verkst() { spara(vy, v.kol, s); sparaGem(vy, g); layout(vy); onAndrad(vy); }
    function rita() {
      hamta();
      var ruta = document.createElement('div');
      ruta.className = 'kp';
      ruta.setAttribute('role', 'dialog');
      ruta.setAttribute('aria-label', 'Inställningar för kortet');
      var huv = document.createElement('div');
      huv.className = 'kp-huv';
      huv.innerHTML = '<b></b><button type="button" class="kp-stang" aria-label="Stäng">×</button>';
      huv.querySelector('b').textContent = gg.rub || k.dataset.rubrik;
      huv.querySelector('button').addEventListener('click', stang);
      var rub = document.createElement('input');
      rub.className = 'kp-rub';
      rub.value = gg.rub || '';
      rub.placeholder = k.dataset.rubrik;
      rub.addEventListener('change', function () { gg.rub = rub.value.trim() || undefined; verkst(); });
      var bredd = [];
      for (var i = 1; i <= v.kol; i++) bredd.push([i, String(i)]);
      var ts = document.createElement('div');
      ts.className = 'kp-val';
      ts.innerHTML = '<button type="button">A−</button><span></span><button type="button">A+</button>';
      ts.querySelector('span').textContent = (gg.ts || TS) + ' %';
      ts.children[0].addEventListener('click', function () { gg.ts = Math.max(70, (gg.ts || TS) - 10); verkst(); rita(); });
      ts.children[2].addEventListener('click', function () { gg.ts = Math.min(160, (gg.ts || TS) + 10); verkst(); rita(); });
      var bort = document.createElement('button');
      bort.type = 'button';
      bort.className = 'knapp fara';
      bort.textContent = 'Ta bort kortet';
      bort.addEventListener('click', function () {
        if (st) { taUr(v, st.id, id); hamta(); }
        if (arGast(id)) { stang(); valjGast(v, id, false); return; }
        gg.bort = true; verkst(); stang();
      });
      var kids = [huv, rad('Rubrik', rub)];
      if (lays.length > 1) kids.push(rad('Visning', val(lays.map(function (x) { return [x.toLowerCase(), x]; }), gg.lay || lays[0].toLowerCase(), function (x) { gg.lay = x; verkst(); })));
      if (st) kids.push(rad('Textstorlek', ts), stapelDel());
      kids.push(rad('Bredd', matt(bredd, w, w, Math.min(MINB, v.kol), v.kol, function (x) { c.w = x; if (c.x + x > v.kol) c.x = v.kol - x; verkst(); })));
      kids.push(rad('Höjd', matt([['a', 'Följ innehållet']].concat([1, 2, 3, 4, 5, 6, 7, 8].map(function (n) { return [n, String(n)]; })), h, hojd, 1, MAXH, function (x) { c.h = x === 'a' ? 'a' : Number(x); c.min = false; verkst(); })));
      if (RAM) {
        var ram = document.createElement('button');
        ram.type = 'button'; ram.className = 'knapp'; ram.textContent = 'Ändra med fingret';
        ram.addEventListener('click', function () { stang(); RAM.valj(v, st ? st.id : id); });
        kids.push(rad('Storlek', ram));
      }
      if (!st) { kids.push(rad('Textstorlek', ts)); var med = staplaMed(); if (med) kids.push(med); }
      var fot = document.createElement('div');
      fot.className = 'kp-fot';
      fot.appendChild(bort);
      kids.push(fot);
      ruta.replaceChildren.apply(ruta, kids);
      bg.replaceChildren(ruta);
    }
    /** Kortet ligger i en stapel: byt animation, ändra ordning, ta ut kort. */
    function stapelDel() {
      var del = document.createElement('div'), rub = document.createElement('div'), sid = st.id, ids = st.kort;
      rub.className = 'kp-del'; rub.textContent = 'Stapeln';
      var ord = document.createElement('div');
      ord.className = 'kp-ordning';
      ids.forEach(function (x, i) {
        var r = document.createElement('div'), n = document.createElement('span');
        n.textContent = rubrik(v, x, g);
        function kn(text, inne, fn, av, cls) {
          var b = document.createElement('button');
          b.type = 'button'; b.title = text; b.setAttribute('aria-label', text + ': ' + n.textContent); b.innerHTML = inne; b.disabled = !!av; b.className = cls || '';
          b.addEventListener('click', function () { fn(); rita(); });
          return b;
        }
        function flytta(steg) { andraStapel(v, sid, function (y) { var l = ids.slice(); l.splice(i, 1); l.splice(i + steg, 0, x); y.kort = l; }); }
        r.append(n, kn('Flytta upp', svg('pil'), function () { flytta(-1); }, i === 0, 'upp'), kn('Flytta ner', svg('pil'), function () { flytta(1); }, i === ids.length - 1),
          kn('Ta ut ur stapeln', 'Ta ut', function () { taUr(v, sid, x); }));
        ord.appendChild(r);
      });
      del.append(rub, rad('Animation', val(window.HubStapel.TYPER.map(function (t) { return [t.id, t.kort, window.HubStapel.ikon(t.id)]; }), st.typ, function (t) { bytSort(v, sid, t); })), rad('Ordning', ord));
      return del;
    }
    /** Kortet ligger för sig: välj ett annat kort att stapla det på (samma som att dra det dit). */
    function staplaMed() {
      if (!window.HubStapel) return null;
      var val2 = document.createElement('select'), pos = platser(v);
      val2.className = 'kp-rub';
      val2.setAttribute('aria-label', 'Stapla med');
      val2.add(new Option('Välj kort…', ''));
      Object.keys(pos).forEach(function (x) {
        if (x === id) return;
        var t = v.st.lista.filter(function (y) { return y.id === x; })[0];
        val2.add(new Option(t ? 'Stapeln ' + t.kort.map(function (y) { return rubrik(v, y, g); }).join(', ') : rubrik(v, x, g), x));
      });
      if (val2.options.length < 2) return null;
      val2.addEventListener('change', function () { if (val2.value) { stang(); stapla(v, id, val2.value); } });
      return rad('Stapla med', val2);
    }
    function stang() { bg.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') stang(); }
    bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.addEventListener('keydown', esc);
    rita();
    document.body.appendChild(bg);
    bg.querySelector('.kp-stang').focus();
  }

  /** Frågan när en stapel skapas, samma som i launchern. Stängs den utan val gäller svep. */
  function valjSort(v, sid) {
    var bg = document.createElement('div'), ruta = document.createElement('div'), lista = document.createElement('div');
    bg.className = 'kp-bg'; ruta.className = 'kp'; lista.className = 'kp-sorter';
    ruta.setAttribute('role', 'dialog'); ruta.setAttribute('aria-label', 'Hur ska stapeln fungera?');
    ruta.innerHTML = '<div class="kp-huv"><b>Hur ska stapeln fungera?</b><button type="button" class="kp-stang" aria-label="Stäng">×</button></div>';
    window.HubStapel.TYPER.forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'kp-sort' + (t.id === 'svep' ? ' aktiv' : '');
      b.innerHTML = window.HubStapel.ikon(t.id) + '<span><b></b><small></small></span>';
      b.querySelector('b').textContent = t.namn; b.querySelector('small').textContent = t.text;
      b.addEventListener('click', function () { stang(); bytSort(v, sid, t.id); });
      lista.appendChild(b);
    });
    var tips = document.createElement('p');
    tips.className = 'dov small'; tips.textContent = 'Du kan byta när du vill i kugghjulet på ett kort i stapeln.';
    ruta.append(lista, tips); bg.appendChild(ruta);
    function stang() { bg.remove(); document.removeEventListener('keydown', esc); }
    function esc(e) { if (e.key === 'Escape') stang(); }
    ruta.querySelector('.kp-stang').addEventListener('click', stang);
    bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.addEventListener('keydown', esc);
    document.body.appendChild(bg);
    lista.firstChild.focus();
  }

  /* ---------- Ta bort alla kort på fliken (Niklas 2027-01-02: "så man kan börja om från början") ---------- */
  function synliga(v) { var g = gemensamt(v.vy); return v.ordning.filter(function (id) { return !borta(v, id, g) && !appDold(v, id); }); }
  /** Tömmer fliken. Korten och deras innehåll finns kvar under Lägg till kort, och rubrik, visning och textstorlek följer med. Platser,
      storlekar och staplar börjar om. Det som fanns sparas i FORE. false: det fick inte plats, då är inget ändrat. */
  function tom(vy) {
    var v = vyer[vy], g = gemensamt(vy), fore = {};
    Object.keys(localStorage).forEach(function (k) {
      if (k.indexOf('hub:kort:' + vy + ':') === 0 || k.indexOf('hub:kort2:' + vy + ':') === 0 || k === 'hub:kortval:' + vy) fore[k] = localStorage.getItem(k);
    });
    v.ordning.forEach(function (id) { if (arGast(id)) delete g[id]; else (g[id] = g[id] || {}).bort = true; });
    g._gaster = []; g._staplar = []; delete g._ordning;
    rensaVal(vy);
    try {
      localStorage.setItem(FORE + vy, JSON.stringify(fore));
      localStorage.setItem('hub:kortval:' + vy, JSON.stringify(g));
    } catch (e) { tillbaka(vy, fore); return false; }
    layout(vy); onAndrad(vy);
    return true;
  }
  function tillbaka(vy, fore) {
    rensaVal(vy);
    Object.keys(fore).forEach(function (k) { localStorage.setItem(k, fore[k]); });
    layout(vy); onAndrad(vy);
  }
  /** Knapparna Ta bort alla kort och Ångra till rutorna Layout och Välj kort (appen.js). efter() körs när fliken har ändrats. */
  function tomKnappar(vy, efter) {
    var ut = document.createElement('div');
    ut.className = 'kp-tom';
    function knapp(text, cls, fn) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'knapp' + cls; b.textContent = text;
      b.addEventListener('click', fn);
      ut.appendChild(b);
      return b;
    }
    /** Bekräftelsen står i själva knappen. Ett dubbelklick räknas inte som ett ja. */
    function fraga(b, text, fn) {
      var start = Date.now(), ja = knapp(text, ' fara', function () { if (Date.now() - start > 500) { clearTimeout(t); fn(); } });
      var t = setTimeout(function () { if (ja.isConnected) { var f = document.activeElement === ja; ja.remove(); b.hidden = false; if (f) b.focus({ preventScroll: true }); } }, 10000);
      b.before(ja); b.hidden = true; ja.focus({ preventScroll: true });
    }
    function klar() { rita(); efter(); }
    function rita(fel) {
      var n = synliga(vyer[vy]).length, fore = localStorage.getItem(FORE + vy);
      ut.replaceChildren();
      if (n) var bort = knapp('Ta bort alla kort på sidan', ' fara', function () {
        fraga(bort, n === 1 ? 'Ja, ta bort kortet' : 'Ja, ta bort alla ' + n + ' kort', function () { if (tom(vy)) klar(); else rita(true); });
      });
      if (fore) var angra = knapp('Ångra, ta tillbaka korten', '', function () {
        function gor() { tillbaka(vy, JSON.parse(fore)); klar(); }
        if (synliga(vyer[vy]).length) fraga(angra, 'Ja, byt mot korten som låg här innan', gor); else gor();
      });
      if (!n || fel) {
        var p = document.createElement('p');
        p.className = 'small ' + (fel ? 'error' : 'dov'); p.setAttribute('role', 'status');
        p.textContent = fel ? 'Det gick inte att spara, inget är ändrat.' : 'Sidan är tom. Välj vilka kort som ska ligga här.';
        ut.appendChild(p);
      }
    }
    rita();
    return { nod: ut, rita: rita };
  }

  /* ---------- Lägg till kort ---------- */
  /** topp (valfri): { rubrik, nod } visas överst i rutan (layout.js). */
  function laggTill(vy, topp) {
    var v = vyer[vy], g = gemensamt(vy);
    var bg = document.createElement('div');
    bg.className = 'kp-bg';
    var ruta = document.createElement('div');
    ruta.className = 'kp';
    ruta.innerHTML = '<div class="kp-huv"><b>Lägg till kort</b><button type="button" class="kp-stang" aria-label="Stäng">×</button></div>';
    if (topp) {
      ruta.querySelector('b').textContent = topp.rubrik;
      var del = document.createElement('div');
      del.className = 'kp-del'; del.textContent = 'Lägg till kort';
      ruta.append(topp.nod, del);
    }
    var lista = document.createElement('div');
    lista.className = 'kp-lista';
    var gaster = 'gaster' in v.rot.dataset, bygger = !synliga(v).length;   // bygger: fliken är tom, låt rutan vara öppen så att flera kort går att välja
    if (gaster) ruta.classList.add('kp-valj');
    function rita() {
      g = gemensamt(vy);
      var borttagna = v.ordning.filter(function (id) { return !arGast(id) && (g[id] || {}).bort; });
      lista.replaceChildren();
      if (!borttagna.length && !gaster) lista.innerHTML = '<p class="dov">Alla kort på fliken visas redan.</p>';
      borttagna.forEach(function (id) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'kp-post';
        b.innerHTML = svg(v.kort[id].dataset.ikon) + '<span></span>';
        b.querySelector('span').textContent = (g[id] || {}).rub || v.kort[id].dataset.rubrik;
        b.addEventListener('click', function () {
          visa(vy, id, true);
          if (!bygger) { stang(); return; }
          var i = Array.prototype.indexOf.call(lista.children, b);
          b.remove(); tomma.rita();
          (lista.children[i] || ruta.querySelector('.kp-stang')).focus({ preventScroll: true });
          if (!lista.children.length) rita();
        });
        lista.appendChild(b);
      });
      if (gaster) gastLista(v, lista, function () { tomma.rita(); });
    }
    var tomma = tomKnappar(vy, function () { bygger = !synliga(v).length; rita(); });
    rita();
    var aterst = document.createElement('button');
    aterst.type = 'button';
    aterst.className = 'knapp';
    aterst.textContent = 'Återställ flikens layout';
    aterst.addEventListener('click', function () { aterstall(vy); stang(); });
    var fot = document.createElement('div');
    fot.className = 'kp-fot';
    fot.append(aterst, tomma.nod);
    ruta.append(lista, fot);
    bg.appendChild(ruta);
    function stang() { bg.remove(); }
    ruta.querySelector('.kp-stang').addEventListener('click', stang);
    bg.addEventListener('click', function (e) { if (e.target === bg) stang(); });
    document.body.appendChild(bg);
  }

  /** Alla andra flikars kort, en utfällbar grupp per flik. Ett tryck visar kortet på fliken, ett till tar bort det. */
  function gastLista(v, lista, efter) {
    Object.keys(vyer).forEach(function (hem) {
      if (hem === v.vy || !flikar.far(hem)) return;
      var h = vyer[hem], d = document.createElement('details'), rub = document.createElement('summary'), antal = document.createElement('small'), post = document.createElement('div');
      var egna = h.ordning.filter(function (id) { return !arGast(id); }), gh = gemensamt(hem);
      if (!egna.length) return;
      function valda() { return gemensamt(v.vy)._gaster || []; }
      function rakna() {
        var n = egna.filter(function (id) { return valda().indexOf(hem + '.' + id) >= 0; }).length;
        antal.textContent = (egna.length === 1 ? '1 kort' : egna.length + ' kort') + (n ? ', ' + n + (n === 1 ? ' vald' : ' valda') : '');
      }
      d.className = 'kp-flik'; post.className = 'kp-lista';
      rub.innerHTML = svg('pil') + '<b></b>';
      rub.querySelector('b').textContent = flikar.namn(hem);
      rub.appendChild(antal);
      egna.forEach(function (id) {
        var b = document.createElement('button'), gid = hem + '.' + id;
        b.type = 'button'; b.className = 'kp-post';
        b.innerHTML = svg(h.kort[id].dataset.ikon) + '<span></span>' + svg('bock');
        b.querySelector('span').textContent = (gh[id] || {}).rub || h.kort[id].dataset.rubrik;
        function visa() { b.setAttribute('aria-pressed', String(valda().indexOf(gid) >= 0)); }
        b.addEventListener('click', function () { valjGast(v, gid, valda().indexOf(gid) < 0); visa(); rakna(); efter(); });
        visa();
        post.appendChild(b);
      });
      rakna();
      d.append(rub, post);
      lista.appendChild(d);
    });
  }

  /** Flikens egna kort till appens Välj kort (appen.js): [{ id, namn, dold }]. Kort som bara ägaren har något i visas bara för ägaren. */
  function korten(vy, agare) {
    var v = vyer[vy], g = gemensamt(vy);
    return v.ordning.filter(function (id) { return !arGast(id) && (agare || !('agare' in v.kort[id].dataset)); }).map(function (id) {
      return { id: id, namn: rubrik(v, id, g), dold: !!(g[id] || {}).bort };
    }).concat((g._gaster || []).filter(function (gid) { return v.kort[gid]; }).map(function (gid) { return { id: gid, namn: rubrik(v, gid, g), dold: false }; }));
  }
  /** Visar eller döljer ett kort på fliken. Kortet hamnar sist bland de lediga platserna när det kommer tillbaka. */
  function visa(vy, id, pa) {
    var v = vyer[vy], g = gemensamt(vy), s;
    if (arGast(id)) { valjGast(v, id, pa); return; }
    g[id] = g[id] || {};
    if (pa) { delete g[id].bort; s = lasEgen(v); if (s[id]) { delete s[id].x; delete s[id].y; } spara(vy, v.kol, s); }
    else g[id].bort = true;
    sparaGem(vy, g); layout(vy); onAndrad(vy);
  }

  function aterstall(vy) {
    rensaVal(vy);
    standardlayout(vy);
    layout(vy);
    onAndrad(vy);
  }

  /* ---------- För layout.js: spara och byta hela hubbens layout ---------- */
  var standardlayout = function () {};
  /** Det som ligger på fliken i läsordning: [{ id, w, kort: [id, …] }], även om den inte har visats än. null när fliken inte finns här. */
  function utlagt(vy) {
    var v = vyer[vy], a = aktiv();
    if (!v || !a || !a.kol) return null;
    if (v !== a) v.kol = a.kol;
    var g = gemensamt(vy), s = las(vy, v.kol), pos = platser(v), sedda = {};
    knuffa(v, pos);
    var ut = Object.keys(pos).map(function (id) {
      var st = v.st.lista.filter(function (x) { return x.id === id; })[0], p = pos[id];
      return { id: id, w: p.w, x: p.x, y: p.y, kort: st ? st.kort : [id] };
    });
    ut.forEach(function (p) { p.kort.forEach(function (id) { sedda[id] = true; }); });
    // Kort från andra flikar flyttas hit först när fliken visas: ta deras sparade plats
    function sist(id, kort) {
      kort = kort.filter(function (x) { return !sedda[x]; });
      if (!kort.length) return;
      var c = s[id] || {};
      kort.forEach(function (x) { sedda[x] = true; });
      ut.push({ id: id, w: c.w, x: c.x || 0, y: c.y == null ? 1e6 : c.y, kort: kort });
    }
    var gaster = valdaGaster(v, g);
    (g._staplar || []).forEach(function (st) {
      var k = st.kort.filter(function (id) { return gaster.indexOf(id) >= 0; });
      if (k.length > 1) sist(st.id, k);
    });
    gaster.forEach(function (id) { sist(id, [id]); });
    return ut.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
  }
  /** Flikarna på sidan: [{ vy, lv, agarkort: kort som bara ägaren har något i (data-agare) }]. */
  function sidans() {
    return Object.keys(vyer).map(function (vy) {
      var v = vyer[vy];
      return { vy: vy, lv: lv(vy), agarkort: v.ordning.filter(function (id) { return !arGast(id) && 'agare' in v.kort[id].dataset; }) };
    });
  }
  /** Kan den inloggade se kortet från den här fliken? Flikar som inte finns på sidan prövas där de visas. */
  function far(vy) { return !vyer[vy] || flikar.far(vy); }
  /** Det sparade har bytts ut: lägg ut fliken som visas på nytt. De andra läses när de öppnas. */
  function omrita() { var a = aktiv(); if (a) { layout(a.vy); onAndrad(a.vy); } }

  /** Textstorlek för hela fliken: sätter alla kort på fliken och nollar kortens egna. */
  function textSida(vy, steg) {
    var g = gemensamt(vy), v = vyer[vy], nu = (g._sida || TS) + steg * 10;
    nu = Math.max(70, Math.min(160, nu));
    g._sida = nu;
    v.ordning.forEach(function (id) { g[id] = g[id] || {}; g[id].ts = nu; });
    sparaGem(vy, g);
    layout(vy); onAndrad(vy);
    return nu;
  }
  function textSidaNu(vy) { return gemensamt(vy)._sida || TS; }
  function layoutVal(vy, id) { return (gemensamt(vy)[id] || {}).lay || ''; }

  /* ---------- För ändringsläget i appen (kortram.js). id är ett kort eller en stapel ---------- */
  function stapeln(v, id) { return v.st.lista.filter(function (x) { return x.id === id; })[0]; }
  if (RAM) RAM.koppla({
    elFor: elFor, ikon: svg, steg: STEG, tatt: arTatt,
    stapel: function (v, id) { return !!stapeln(v, id); },
    namn: function (v, id) { var st = stapeln(v, id); return st ? 'stapeln med ' + rubrik(v, st.nu, gemensamt(v.vy)) : rubrik(v, id, gemensamt(v.vy)); },
    matt: function (v, id) { var p = platser(v)[id]; return { w: p.w, h: hojdRutor(v, p), foljer: p.h === 'a', minst: MINB, mest: MAXH }; },
    satt: function (v, id, m) {
      var s = lasEgen(v), c = s[id] = s[id] || {};
      if (m.w) { c.w = m.w; if (c.x + m.w > v.kol) c.x = v.kol - m.w; }
      if (m.h) { c.h = m.h; c.min = false; }
      spara(v.vy, v.kol, s); layout(v.vy); onAndrad(v.vy);
    },
    taBort: function (v, id) {
      if (arGast(id)) { valjGast(v, id, false); return; }
      var g = gemensamt(v.vy);
      (g[id] = g[id] || {}).bort = true;
      sparaGem(v.vy, g); layout(v.vy); onAndrad(v.vy);
    },
    panel: function (v, id) { var st = stapeln(v, id); panel(v.vy, st ? st.nu : id); }
  });

  window.HubKort = {
    init: init, korten: korten, visa: visa, flyttaVal: flyttaVal, lagg: lagg, layout: layout, aterstall: aterstall, laggTill: laggTill, tomKnappar: tomKnappar, textSida: textSida, textSidaNu: textSidaNu,
    layoutVal: layoutVal, uppdatera: uppdatera, ikon: svg, syns: syns, visad: visad, framfor: framfor,
    flikar: function (o) { flikar = o; }, vila: function (pa) { vilar = pa; },
    onAndrad: function (fn) { onAndrad = fn; },
    utlagt: utlagt, sidans: sidans, far: far, omrita: omrita, kol: function () { var a = aktiv(); return a && a.kol || 0; }, rensaVal: rensaVal,
    steg: steg, minBredd: MINB, raknaOm: raknaOm, las: las,
    standardlayout: function (fn) { standardlayout = fn; },
    reduceraRorelse: function () { return reducera.matches; }
  };
})();
