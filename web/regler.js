/* Automation (Niklas 2026-12-18): underfliken "Automation" på Smarta hem (egen flik till 2026-12-25). Egna regler av typen
 * "NÄR det här händer, OM villkoren stämmer, GÖR det här", t.ex. "När TV:n startar och elpriset är under 180 öre:
 * slå på stereon". Reglerna körs i backend (Regler.js) var minut, även när sidan är stängd.
 * Bara ägaren ser fliken. Bara enheter som är ikryssade som styrbara under Smarta hem > Inställningar kan styras,
 * och en regel får bara stänga AV en stickpropp om ägaren kryssat i det för just den regeln. Backend kontrollerar allt. */
(function () {
  'use strict';
  var C, agareNu = false, data = null, enheter = [], fel = null, hamtar = false, senast = 0, timer = null;
  var redigerar = null; // regel som redigeras (kopia), eller null
  var gredigerar = null; // grupp som redigeras (kopia), eller null
  var sparar = false, testar = {};
  var LAMPOR = ['dj', 'dd', 'xdd', 'fwd', 'dc', 'tyndj', 'tgq', 'tgkg', 'gyd', 'sxd'];

  var NAR = [
    ['pa', 'slås på'], ['av', 'stängs av'], ['effekt_over', 'drar mer än'], ['effekt_under', 'drar mindre än'],
    ['pris_under', 'Elpriset går under'], ['pris_over', 'Elpriset går över'], ['klockan', 'Klockan blir'],
    ['brand', 'larmar']
  ];
  var ALLA_LAMPOR = '*lampor';
  var OM = [['pris_under', 'Elpriset är under'], ['pris_over', 'Elpriset är över'], ['tid_mellan', 'Tiden är mellan'], ['enhet_pa', 'Enhet är på'], ['enhet_av', 'Enhet är av'],
    ['effekt_over', 'Enhet drar mer än'], ['effekt_under', 'Enhet drar mindre än'], ['dagar', 'Veckodag är']];
  var DAGAR = ['', 'Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör', 'Sön'];
  function dagText(d) {
    var k = d.slice().sort().join(',');
    if (k === '6,7') return 'helger';
    if (k === '1,2,3,4,5') return 'vardagar';
    return d.slice().sort().map(function (x) { return DAGAR[x].toLowerCase(); }).join(', ');
  }
  function mattar(d) { return typeof d.powerW === 'number'; }

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kort(id) { var k = HubKort.visad('regler', id); return k && k.querySelector('.rg'); }
  function enhet(id) { return enheter.filter(function (d) { return d.id === id; })[0] || null; }
  function namn(id) {
    if (id === ALLA_LAMPOR) return 'alla lampor';
    if (arGrupp(id)) { var g = grupp(id); return g ? g.namn : 'okänd grupp'; }
    var d = enhet(id); return d ? d.name : 'okänd enhet';
  }
  /* Egna grupper (kortet Grupper, Niklas 2026-12-20). I reglerna skrivs en grupp som "g:<id>". */
  function grupper() { return data && Array.isArray(data.grupper) ? data.grupper : []; }
  function arGrupp(id) { return /^g:/.test(String(id || '')); }
  function grupp(id) { var g = String(id).slice(2); return grupper().filter(function (x) { return x.id === g; })[0] || null; }
  function medlemmar(g) { return (g.enheter || []).map(enhet).filter(Boolean); }
  function arBrand(d) { var s = d.status || {}; return d.category === 'ywbj' || 'smoke_sensor_status' in s || 'smoke_sensor_state' in s; }
  function brandvarnare() { return enheter.filter(arBrand); }
  function arLampa(d) { return !!d && LAMPOR.indexOf(d.category) !== -1; }
  function arUttag(d) { return !!d && LAMPOR.indexOf(d.category) === -1; }
  function harPaAv(d) { var s = d.status || {}; return ['switch_led', 'switch', 'switch_1'].some(function (k) { return typeof s[k] === 'boolean'; }); }
  function styrbara() { return enheter.filter(function (d) { return d.controllable && harPaAv(d) && !d.hidden; }); }
  function matbara() { return enheter.filter(function (d) { return typeof d.powerW === 'number'; }); }
  function alla() { return enheter.filter(function (d) { return harPaAv(d) || typeof d.powerW === 'number'; }); }
  function tal(v) { return Number(v).toLocaleString('sv-SE', { maximumFractionDigits: 1 }); }
  function klock(ms) {
    var d = new Date(ms), idag = new Date().toDateString() === d.toDateString();
    return (idag ? '' : d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' }) + ' ') + d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
  }
  function nyttId() { return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  /* ---------- Hämta och spara ---------- */
  function hamta(tvinga) {
    if (hamtar || !C || !agareNu) return;
    if (!tvinga && Date.now() - senast < 30000) return;
    hamtar = true; senast = Date.now();
    Promise.all([C.api('reglerLista'), C.api('nedisDevices')]).then(function (r) {
      data = r[0]; enheter = Array.isArray(r[1]) ? r[1] : []; fel = null;
    }, function (e) { fel = e && e.message || 'Automationen svarar inte'; })
      .then(function () { hamtar = false; rita(); });
  }
  function spara(lista, klar) {
    sparar = true; fel = null; rita();
    C.api('reglerSpara', { regler: lista }).then(function (svar) {
      data = svar; sparar = false; if (klar) klar(); rita();
    }, function (e) {
      sparar = false; fel = e && e.message || 'Kunde inte spara'; rita();
    });
  }
  function regler() { return data && Array.isArray(data.regler) ? data.regler : []; }
  function utan(id) { return regler().filter(function (r) { return r.id !== id; }); }

  /* ---------- Text för en regel ---------- */
  function narText(n) {
    var t = narText0(n);
    return n.min ? t + ' i ' + n.min + ' min' : t;
  }
  function narText0(n) {
    if (n.typ === 'pa' && arGrupp(n.enhet)) return 'något i ' + namn(n.enhet) + ' slås på';
    if (n.typ === 'av' && arGrupp(n.enhet)) return 'allt i ' + namn(n.enhet) + ' är av';
    if (n.typ === 'pa') return namn(n.enhet) + ' slås på';
    if (n.typ === 'av') return namn(n.enhet) + ' stängs av';
    if (n.typ === 'effekt_over') return namn(n.enhet) + ' drar mer än ' + n.w + ' W';
    if (n.typ === 'effekt_under') return namn(n.enhet) + ' drar mindre än ' + n.w + ' W';
    if (n.typ === 'brand') return (n.enhet ? namn(n.enhet) : 'någon brandvarnare') + ' larmar';
    if (n.typ === 'pris_under') return 'elpriset går under ' + tal(n.ore) + ' öre';
    if (n.typ === 'pris_over') return 'elpriset går över ' + tal(n.ore) + ' öre';
    return 'klockan blir ' + n.tid;
  }
  function omText(o) {
    if (o.typ === 'pris_under') return 'elpriset är under ' + tal(o.ore) + ' öre';
    if (o.typ === 'pris_over') return 'elpriset är över ' + tal(o.ore) + ' öre';
    if (o.typ === 'tid_mellan') return 'klockan är ' + o.fran + '–' + o.till;
    if (o.typ === 'dagar') return 'det är ' + dagText(o.dagar || []);
    if (o.typ === 'effekt_over') return namn(o.enhet) + ' drar mer än ' + o.w + ' W';
    if (o.typ === 'effekt_under') return namn(o.enhet) + ' drar mindre än ' + o.w + ' W';
    if (arGrupp(o.enhet)) return o.typ === 'enhet_pa' ? 'något i ' + namn(o.enhet) + ' är på' : 'allt i ' + namn(o.enhet) + ' är av';
    return namn(o.enhet) + ' är ' + (o.typ === 'enhet_pa' ? 'på' : 'av');
  }
  function gorText(g) { return (g.till === 'av' ? 'stäng av ' : g.till === 'blinka' ? 'blinka ' : 'slå på ') + namn(g.enhet); }
  function blinkar(r) { return r.gor.some(function (g) { return g.till === 'blinka'; }); }
  function motsatsText(r) {
    var n = r.nar;
    if (n.typ === 'pa') return namn(n.enhet) + ' stängs av';
    if (n.typ === 'av') return namn(n.enhet) + ' slås på igen';
    if (n.typ === 'effekt_over') return namn(n.enhet) + ' drar mindre igen';
    if (n.typ === 'effekt_under') return namn(n.enhet) + ' drar mer igen';
    if (n.typ === 'pris_under') return 'elpriset går över ' + tal(n.ore) + ' öre igen';
    if (n.typ === 'pris_over') return 'elpriset går under ' + tal(n.ore) + ' öre igen';
    return '';
  }

  /* ---------- Rita ---------- */
  function rita() {
    if (!HubKort.syns('regler')) return;
    try { ritaRegler(); ritaGrupper(); ritaLogg(); } catch (e) { console.warn('Automation:', e); }
    if (window.HubKort) HubKort.layout('regler');
  }

  function ritaRegler() {
    var h = kort('regler');
    if (!h) return;
    var ut = [];
    var topp = el('div', 'rg-topp');
    var info = el('div', 'rg-info');
    if (data && data.prisOre != null) {
      var p = el('span', 'rg-pris'); p.appendChild(el('b', null, tal(data.prisOre) + ' öre'));
      p.appendChild(document.createTextNode(' elpris nu'));
      info.appendChild(p);
    }
    info.appendChild(el('span', 'muted small', 'Tibbers pris inkl. moms, utan nätavgift. Reglerna kollas var ' +
      ((data && data.intervallMin) || 1) + ':e minut, även när sidan är stängd.'));
    topp.appendChild(info);
    var ny = el('button', 'knapp prim', '+ Ny regel'); ny.type = 'button';
    ny.disabled = !!redigerar || sparar;
    ny.addEventListener('click', function () { redigerar = tomRegel(); rita(); });
    var knappar = el('div', 'rg-knappar');
    if (brandvarnare().length) {
      var br = el('button', 'knapp', '+ Brandlarm'); br.type = 'button'; br.title = 'Ny regel: när någon brandvarnare larmar blinkar alla lampor';
      br.disabled = !!redigerar || sparar;
      br.addEventListener('click', function () {
        redigerar = tomRegel(); redigerar.namn = 'Brandlarm: blinka alla lampor';
        redigerar.nar = { typ: 'brand', enhet: '' }; redigerar.gor = [{ enhet: ALLA_LAMPOR, till: 'blinka' }]; rita();
      });
      knappar.appendChild(br);
    }
    knappar.appendChild(ny);
    topp.appendChild(knappar);
    ut.push(topp);
    if (fel && !gredigerar) { var f = el('p', 'error', fel); f.setAttribute('role', 'alert'); ut.push(f); }
    if (!data && hamtar) ut.push(el('p', 'muted', 'Hämtar reglerna…'));
    if (redigerar && !regler().some(function (r) { return r.id === redigerar.id; })) ut.push(editor());
    regler().forEach(function (r) { ut.push(redigerar && redigerar.id === r.id ? editor() : regelRad(r)); });
    if (data && !regler().length && !redigerar) {
      var tom = el('div', 'rg-tom');
      tom.appendChild(el('p', null, 'Inga regler än. Exempel: när TV:n startar och elpriset är under 180 öre, slå på stereon.'));
      var ex = el('button', 'knapp', 'Börja från exemplet'); ex.type = 'button';
      ex.addEventListener('click', function () { redigerar = exempel(); rita(); });
      tom.appendChild(ex);
      ut.push(tom);
    }
    if (data && !styrbara().length) {
      ut.push(el('p', 'muted small', 'Ingen enhet är ikryssad som styrbar än. Kryssa i dem under Smarta hem > Inställningar > Styr.'));
    }
    h.replaceChildren.apply(h, ut);
  }

  function regelRad(r) {
    var st = data && data.status && data.status[r.id] || {};
    var rad = el('div', 'rg-regel' + (r.aktiv ? ' pa' : ''));
    var huvud = el('div', 'rg-huvud');
    var v = el('button', 'smh-vaxel' + (r.aktiv ? ' pa' : '')); v.type = 'button';
    v.setAttribute('role', 'switch'); v.setAttribute('aria-checked', String(!!r.aktiv));
    v.setAttribute('aria-label', (r.aktiv ? 'Pausa ' : 'Aktivera ') + r.namn); v.title = r.aktiv ? 'Pausa regeln' : 'Aktivera regeln';
    v.disabled = sparar || !!redigerar;
    v.appendChild(el('span', 'smh-vaxel-knopp'));
    v.addEventListener('click', function () {
      spara(regler().map(function (x) { return x.id === r.id ? Object.assign({}, x, { aktiv: !x.aktiv }) : x; }));
    });
    huvud.appendChild(v);
    var nm = el('div', 'rg-namn'); nm.appendChild(el('b', null, r.namn));
    nm.appendChild(el('span', 'muted small', !r.aktiv ? 'Pausad' : st.korde ? 'Körde senast ' + klock(st.korde) : 'Har inte körts än'));
    huvud.appendChild(nm);
    var knappar = el('div', 'rg-knappar');
    var t = el('button', 'knapp', testar[r.id] ? 'Testar…' : 'Testa'); t.type = 'button';
    t.title = 'Gör GÖR-delen direkt, utan att vänta på NÄR och OM';
    t.disabled = !!testar[r.id] || sparar;
    t.addEventListener('click', function () {
      testar[r.id] = true; rita();
      C.api('reglerTesta', { id: r.id }).then(function () { delete testar[r.id]; hamta(true); },
        function (e) { delete testar[r.id]; fel = 'Testet misslyckades: ' + (e && e.message || 'okänt fel'); rita(); });
    });
    var red = el('button', 'knapp', 'Ändra'); red.type = 'button'; red.disabled = !!redigerar || sparar;
    red.addEventListener('click', function () { redigerar = JSON.parse(JSON.stringify(r)); rita(); });
    knappar.appendChild(t); knappar.appendChild(red);
    huvud.appendChild(knappar);
    rad.appendChild(huvud);

    var mening = el('div', 'rg-mening');
    var del = function (etikett, text, cls) {
      var d = el('span', 'rg-del ' + cls); d.appendChild(el('small', null, etikett)); d.appendChild(el('span', null, text)); mening.appendChild(d);
    };
    del('NÄR', narText(r.nar), 'nar');
    if (r.om.length) del('OM', r.om.map(omText).join(' och '), 'om');
    del('GÖR', r.gor.map(gorText).join(', '), 'gor');
    if (r.aterstall) del('SEN', 'gör tvärtom när ' + motsatsText(r), 'sen');
    if (blinkar(r)) del('SEN', 'lamporna lyser när larmet upphört (blinkar högst 30 min)', 'sen');
    rad.appendChild(mening);
    return rad;
  }

  function ritaLogg() {
    var h = kort('rlogg');
    if (!h) return;
    var logg = data && data.logg || [];
    if (!logg.length) { h.replaceChildren(el('p', 'muted', 'Här syns vad reglerna gjort.')); return; }
    var ul = el('ul', 'rg-logg');
    logg.forEach(function (x) {
      var li = el('li');
      li.appendChild(el('span', 'rg-tid', klock(x.t)));
      var txt = el('span', null);
      if (x.r) txt.appendChild(el('b', null, x.r + ': '));
      txt.appendChild(document.createTextNode(x.text));
      li.appendChild(txt);
      ul.appendChild(li);
    });
    h.replaceChildren(ul);
  }

  /* ---------- Kortet Grupper ---------- */
  function anvandI(g) {
    var ref = 'g:' + g.id;
    return regler().filter(function (r) {
      return [r.nar.enhet].concat(r.om.map(function (o) { return o.enhet; }), r.gor.map(function (x) { return x.enhet; })).indexOf(ref) !== -1;
    });
  }
  function sparaGrupper(lista, klar) {
    sparar = true; fel = null; rita();
    C.api('reglerSparaGrupper', { grupper: lista }).then(function (svar) {
      data = svar; sparar = false; if (klar) klar(); rita();
    }, function (e) { sparar = false; fel = e && e.message || 'Kunde inte spara grupperna'; rita(); });
  }
  function ritaGrupper() {
    var h = kort('grupper');
    if (!h) return;
    var ut = [];
    var topp = el('div', 'rg-topp');
    topp.appendChild(el('span', 'muted small', 'Samla enheter i egna grupper och välj dem i reglerna, bredvid de enskilda enheterna.'));
    var ny = el('button', 'knapp prim', '+ Ny grupp'); ny.type = 'button';
    ny.disabled = !!gredigerar || sparar || !data;
    ny.addEventListener('click', function () { gredigerar = { id: nyttId().slice(0, 14), namn: '', enheter: [], ny: true }; rita(); });
    topp.appendChild(ny);
    ut.push(topp);
    if (gredigerar && gredigerar.ny) ut.push(gruppEditor());
    grupper().forEach(function (g) {
      if (gredigerar && gredigerar.id === g.id) { ut.push(gruppEditor()); return; }
      var rad = el('div', 'rg-grupp');
      var huvud = el('div', 'rg-huvud');
      var nm = el('div', 'rg-namn'); nm.appendChild(el('b', null, g.namn));
      var anv = anvandI(g);
      nm.appendChild(el('span', 'muted small', g.enheter.length + ' enheter' + (anv.length ? ' · används i ' + anv.length + (anv.length === 1 ? ' regel' : ' regler') : '')));
      huvud.appendChild(nm);
      var red = el('button', 'knapp', 'Ändra'); red.type = 'button'; red.disabled = !!gredigerar || sparar;
      red.addEventListener('click', function () { gredigerar = JSON.parse(JSON.stringify(g)); rita(); });
      huvud.appendChild(red);
      rad.appendChild(huvud);
      var chips = el('div', 'rg-mening');
      g.enheter.forEach(function (id) { chips.appendChild(el('span', 'rg-del', namn(id))); });
      rad.appendChild(chips);
      ut.push(rad);
    });
    if (data && !grupper().length && !gredigerar) ut.push(el('p', 'muted', 'Inga grupper än. Exempel: "Lampor nere" med alla lampor på nedervåningen.'));
    h.replaceChildren.apply(h, ut);
  }
  var GRUPP_TYPER = [
    ['Belysning', function (d) { return arLampa(d); }],
    ['Stickproppar & brytare', function (d) { return !arLampa(d) && harPaAv(d); }],
    ['Brandvarnare', arBrand],
    ['Övrigt', function (d) { return !arLampa(d) && !harPaAv(d) && !arBrand(d); }]
  ];
  function gruppEditor() {
    var g = gredigerar;
    var box = el('form', 'rg-editor');
    box.addEventListener('submit', function (e) { e.preventDefault(); sparaGrupp(); });
    var namnRad = el('div', 'rg-rad');
    namnRad.appendChild(el('label', 'rg-etikett', 'Namn'));
    namnRad.appendChild(falt('text', g.namn, function (v) { g.namn = v; }, { maxlength: '40', placeholder: 't.ex. Lampor nere' }));
    box.appendChild(namnRad);
    var synliga = enheter.filter(function (d) { return !d.hidden || g.enheter.indexOf(d.id) !== -1; });
    GRUPP_TYPER.forEach(function (t) {
      var lista = synliga.filter(t[1]).sort(function (a, b) { return a.name.localeCompare(b.name, 'sv'); });
      if (!lista.length) return;
      var sek = el('div', 'rg-gsek');
      var rubrik = el('div', 'rg-grubrik');
      rubrik.appendChild(el('span', 'rg-etikett', t[0].toUpperCase()));
      var alla_ = el('button', 'knapp rg-bort', 'Alla'); alla_.type = 'button';
      alla_.addEventListener('click', function () {
        var allaValda = lista.every(function (d) { return g.enheter.indexOf(d.id) !== -1; });
        lista.forEach(function (d) {
          var i = g.enheter.indexOf(d.id);
          if (allaValda && i !== -1) g.enheter.splice(i, 1);
          if (!allaValda && i === -1) g.enheter.push(d.id);
        });
        rita();
      });
      rubrik.appendChild(alla_);
      sek.appendChild(rubrik);
      var rut = el('div', 'rg-gval');
      lista.forEach(function (d) {
        var lbl = el('label', 'rg-gruta' + (g.enheter.indexOf(d.id) !== -1 ? ' vald' : ''));
        var cb = el('input'); cb.type = 'checkbox'; cb.checked = g.enheter.indexOf(d.id) !== -1;
        cb.addEventListener('change', function () {
          var i = g.enheter.indexOf(d.id);
          if (cb.checked && i === -1) g.enheter.push(d.id);
          if (!cb.checked && i !== -1) g.enheter.splice(i, 1);
          lbl.classList.toggle('vald', cb.checked);
        });
        lbl.appendChild(cb);
        lbl.appendChild(el('span', null, d.name + (d.online ? '' : ' (offline)')));
        if (harPaAv(d) && !d.controllable && !arBrand(d)) lbl.title = 'Inte ikryssad under Styr: kan utlösa regler men styrs inte';
        rut.appendChild(lbl);
      });
      sek.appendChild(rut);
      box.appendChild(sek);
    });
    var fot = el('div', 'rg-fot');
    var sp = el('button', 'knapp prim', sparar ? 'Sparar…' : 'Spara'); sp.type = 'submit'; sp.disabled = sparar;
    var av = el('button', 'knapp', 'Avbryt'); av.type = 'button';
    av.addEventListener('click', function () { gredigerar = null; fel = null; rita(); });
    fot.appendChild(sp); fot.appendChild(av);
    if (!g.ny) {
      var anv = anvandI(g);
      var tb = el('button', 'knapp fara', 'Ta bort gruppen'); tb.type = 'button';
      if (anv.length) { tb.disabled = true; tb.title = 'Används i ' + anv.map(function (r) { return r.namn; }).join(', ') + '. Ändra reglerna först.'; }
      tb.addEventListener('click', function () {
        if (tb.dataset.bekrafta) { sparaGrupper(grupper().filter(function (x) { return x.id !== g.id; }), function () { gredigerar = null; }); return; }
        tb.dataset.bekrafta = '1'; tb.textContent = 'Klicka igen för att ta bort';
        setTimeout(function () { delete tb.dataset.bekrafta; tb.textContent = 'Ta bort gruppen'; }, 4000);
      });
      fot.appendChild(tb);
    }
    box.appendChild(fot);
    if (fel) { var f = el('p', 'error', fel); f.setAttribute('role', 'alert'); box.appendChild(f); }
    return box;
  }
  function sparaGrupp() {
    var g = gredigerar;
    fel = null;
    if (!g.namn.trim()) { fel = 'Ge gruppen ett namn.'; rita(); return; }
    if (!g.enheter.length) { fel = 'Välj minst en enhet.'; rita(); return; }
    var ren = { id: g.id, namn: g.namn.trim().slice(0, 40), enheter: g.enheter.slice() };
    var lista = grupper().some(function (x) { return x.id === g.id; })
      ? grupper().map(function (x) { return x.id === g.id ? ren : x; })
      : grupper().concat([ren]);
    sparaGrupper(lista, function () { gredigerar = null; });
  }

  /* ---------- Redigera ---------- */
  function tomRegel() {
    var s = styrbara()[0];
    return { id: nyttId(), namn: '', aktiv: true, nar: { typ: 'pa', enhet: (alla()[0] || {}).id || '' }, om: [], gor: [{ enhet: s ? s.id : '', till: 'pa' }], aterstall: false, ny: true };
  }
  function exempel() {
    var r = tomRegel();
    var tv = alla().filter(function (d) { return /tv/i.test(d.name); })[0];
    var stereo = styrbara().filter(function (d) { return /stereo|förstärk|receiver|högtal|ljud/i.test(d.name); })[0];
    r.namn = 'Stereon följer TV:n';
    if (tv) r.nar.enhet = tv.id;
    if (tv && typeof tv.powerW === 'number') r.nar = { typ: 'effekt_over', enhet: tv.id, w: 20 };
    if (stereo) r.gor[0].enhet = stereo.id;
    r.om = [{ typ: 'pris_under', ore: 180 }];
    return r;
  }

  function valj(alternativ, varde, onChange, tomText) {
    var s = el('select', 'rg-falt');
    if (tomText) { var o0 = el('option', null, tomText); o0.value = ''; s.appendChild(o0); }
    alternativ.forEach(function (a) { var o = el('option', null, a[1]); o.value = a[0]; if (String(a[0]) === String(varde)) o.selected = true; s.appendChild(o); });
    s.addEventListener('change', function () { onChange(s.value); });
    return s;
  }
  function falt(typ, varde, onChange, attr) {
    var i = el('input', 'rg-falt'); i.type = typ; i.value = varde == null ? '' : varde;
    Object.keys(attr || {}).forEach(function (k) { i.setAttribute(k, attr[k]); });
    i.addEventListener('input', function () { onChange(i.value); });
    return i;
  }
  /* Enheter att välja bland, med egna grupper överst. gruppOk(medlemmar) avgör vilka grupper som passar. */
  function enhetsVal(lista, varde, onChange, gruppOk, tomText) {
    var s = el('select', 'rg-falt');
    var o0 = el('option', null, tomText || 'Välj enhet eller grupp…'); o0.value = tomText ? '' : ''; s.appendChild(o0);
    var opt = function (parent, v, text) { var o = el('option', null, text); o.value = v; if (String(v) === String(varde)) o.selected = true; parent.appendChild(o); };
    var gr = grupper().filter(function (g) { return !gruppOk || gruppOk(medlemmar(g)); });
    if (varde && arGrupp(varde) && !gr.some(function (g) { return 'g:' + g.id === varde; })) opt(s, varde, namn(varde));
    if (varde && varde !== ALLA_LAMPOR && !arGrupp(varde) && !lista.some(function (d) { return d.id === varde; })) opt(s, varde, namn(varde));
    if (gr.length) {
      var og = el('optgroup'); og.label = 'Grupper';
      gr.forEach(function (g) { opt(og, 'g:' + g.id, g.namn + ' (' + g.enheter.length + ')'); });
      s.appendChild(og);
    }
    var oe = el('optgroup'); oe.label = 'Enheter';
    lista.forEach(function (d) { opt(oe, d.id, d.name + (d.online ? '' : ' (offline)')); });
    s.appendChild(oe);
    s.addEventListener('change', function () { onChange(s.value); });
    return s;
  }
  function harNagon(f) { return function (m) { return m.some(f); }; }
  function editor() {
    var r = redigerar;
    var box = el('form', 'rg-editor');
    box.addEventListener('submit', function (e) { e.preventDefault(); sparaEditor(); });
    var ny = r.ny || !regler().some(function (x) { return x.id === r.id; });

    var namnRad = el('div', 'rg-rad');
    namnRad.appendChild(el('label', 'rg-etikett', 'Namn'));
    namnRad.appendChild(falt('text', r.namn, function (v) { r.namn = v; }, { maxlength: '50', placeholder: 't.ex. Stereon följer TV:n' }));
    box.appendChild(namnRad);

    // NÄR
    var nar = el('div', 'rg-rad');
    nar.appendChild(el('label', 'rg-etikett nar', 'NÄR'));
    var n = r.nar;
    var enhetsTyp = /^(pa|av|effekt_)/.test(n.typ);
    var typVal = valj(NAR.map(function (a) { return [a[0], /^(pa|av|effekt)/.test(a[0]) ? 'Enhet ' + a[1] : a[0] === 'brand' ? 'Brandvarnare larmar' : a[1]]; }), n.typ, function (v) {
      var e = n.enhet; r.nar = { typ: v };
      if (v === 'brand') { r.nar.enhet = ''; r.aterstall = false; if (!r.gor.some(function (g) { return g.till === 'blinka'; })) r.gor = [{ enhet: ALLA_LAMPOR, till: 'blinka' }]; rita(); return; }
      if (/^(pa|av|effekt_)/.test(v)) r.nar.enhet = e || (alla()[0] || {}).id || '';
      if (/^effekt_/.test(v)) { r.nar.w = 20; if (!matbara().some(function (d) { return d.id === r.nar.enhet; })) r.nar.enhet = (matbara()[0] || {}).id || ''; }
      if (/^pris_/.test(v)) r.nar.ore = 180;
      if (v === 'klockan') r.nar.tid = '07:00';
      if (!/^(pa|av|effekt_|pris_)/.test(v)) r.aterstall = false;
      rita();
    });
    if (n.typ === 'brand') {
      nar.appendChild(enhetsVal(brandvarnare(), n.enhet || '', function (v) { n.enhet = v; }, harNagon(arBrand), 'Vilken brandvarnare som helst'));
    }
    if (enhetsTyp) {
      var eff = /^effekt_/.test(n.typ);
      nar.appendChild(enhetsVal(eff ? matbara() : alla(), n.enhet, function (v) { n.enhet = v; rita(); },
        harNagon(eff ? function (d) { return typeof d.powerW === 'number'; } : harPaAv)));
    }
    nar.appendChild(typVal);
    if (/^effekt_/.test(n.typ)) { nar.appendChild(falt('number', n.w, function (v) { n.w = Number(v); }, { min: '0', max: '4000', step: '1' })); nar.appendChild(el('span', 'rg-enhet', 'W')); }
    if (/^(pa|av|effekt_)/.test(n.typ)) {
      // "i minst N minuter" (Niklas 2026-12-20): tomt = direkt
      nar.appendChild(el('span', 'rg-enhet', 'i minst'));
      nar.appendChild(falt('number', n.min || '', function (v) { var m = Math.round(Number(v)); if (m > 0) n.min = m; else delete n.min; },
        { min: '0', max: '240', step: '1', placeholder: '0', title: 'Hur länge det ska ha stämt innan regeln körs. Tomt eller 0 = direkt.' }));
      nar.appendChild(el('span', 'rg-enhet', 'min'));
    }
    if (/^pris_/.test(n.typ)) { nar.appendChild(falt('number', n.ore, function (v) { n.ore = Number(v); }, { min: '-500', max: '2000', step: '1' })); nar.appendChild(el('span', 'rg-enhet', 'öre/kWh')); }
    if (n.typ === 'klockan') nar.appendChild(falt('time', n.tid, function (v) { n.tid = v; }));
    box.appendChild(nar);
    if (n.typ === 'pa' || n.typ === 'av') {
      var d0 = enhet(n.enhet);
      if (d0 && typeof d0.powerW === 'number') {
        box.appendChild(el('p', 'muted small rg-tips', 'Tips: står stickproppen alltid på räcker "drar mer än" (t.ex. 20 W), så märks det när själva TV:n startas.'));
      }
    }

    // OM
    r.om.forEach(function (o, i) {
      var rad = el('div', 'rg-rad');
      rad.appendChild(el('label', 'rg-etikett om', i === 0 ? 'OM' : 'OCH'));
      rad.appendChild(valj(OM, o.typ, function (v) {
        var ny_ = { typ: v };
        if (/^pris_/.test(v)) ny_.ore = o.ore != null ? o.ore : 180;
        if (v === 'tid_mellan') { ny_.fran = '06:00'; ny_.till = '23:00'; }
        if (/^enhet_/.test(v)) ny_.enhet = o.enhet || (alla()[0] || {}).id || '';
        if (v === 'dagar') ny_.dagar = [6, 7];
        if (/^effekt_/.test(v)) { ny_.enhet = o.enhet && (arGrupp(o.enhet) || mattar(enhet(o.enhet) || {})) ? o.enhet : (matbara()[0] || {}).id || ''; ny_.w = 10; }
        r.om[i] = ny_; rita();
      }));
      if (/^pris_/.test(o.typ)) { rad.appendChild(falt('number', o.ore, function (v) { o.ore = Number(v); }, { min: '-500', max: '2000', step: '1' })); rad.appendChild(el('span', 'rg-enhet', 'öre/kWh')); }
      if (o.typ === 'tid_mellan') {
        rad.appendChild(falt('time', o.fran, function (v) { o.fran = v; }));
        rad.appendChild(el('span', 'rg-enhet', '–'));
        rad.appendChild(falt('time', o.till, function (v) { o.till = v; }));
      }
      if (/^enhet_/.test(o.typ)) rad.appendChild(enhetsVal(alla(), o.enhet, function (v) { o.enhet = v; rita(); }, harNagon(harPaAv)));
      if (o.typ === 'dagar') {
        // Alla dagar valbara (Niklas 2026-12-20) + genvägar Vardag och Helg
        var dg = el('div', 'rg-dagar');
        [1, 2, 3, 4, 5, 6, 7].forEach(function (x) {
          var b = el('button', 'rg-dag' + (o.dagar.indexOf(x) !== -1 ? ' vald' : ''), DAGAR[x]); b.type = 'button';
          b.setAttribute('aria-pressed', String(o.dagar.indexOf(x) !== -1));
          b.addEventListener('click', function () {
            var i = o.dagar.indexOf(x);
            if (i === -1) o.dagar.push(x); else o.dagar.splice(i, 1);
            o.dagar.sort(); rita();
          });
          dg.appendChild(b);
        });
        [['Vardag', [1, 2, 3, 4, 5]], ['Helg', [6, 7]]].forEach(function (p) {
          var b = el('button', 'knapp rg-bort', p[0]); b.type = 'button';
          b.addEventListener('click', function () { o.dagar = p[1].slice(); rita(); });
          dg.appendChild(b);
        });
        rad.appendChild(dg);
      }
      if (/^effekt_/.test(o.typ)) {
        rad.appendChild(enhetsVal(matbara(), o.enhet, function (v) { o.enhet = v; rita(); }, harNagon(mattar)));
        rad.appendChild(falt('number', o.w, function (v) { o.w = Number(v); }, { min: '0', max: '4000', step: '1' }));
        rad.appendChild(el('span', 'rg-enhet', 'W'));
      }
      var x = el('button', 'knapp rg-bort', '×'); x.type = 'button'; x.title = 'Ta bort villkoret';
      x.addEventListener('click', function () { r.om.splice(i, 1); rita(); });
      rad.appendChild(x);
      box.appendChild(rad);
    });
    if (r.om.length < 4) {
      var omKnapp = el('button', 'knapp rg-lagg', '+ villkor (OM)'); omKnapp.type = 'button';
      omKnapp.addEventListener('click', function () { r.om.push({ typ: 'pris_under', ore: 180 }); rita(); });
      box.appendChild(omKnapp);
    }

    // GÖR
    r.gor.forEach(function (g, i) {
      var rad = el('div', 'rg-rad');
      rad.appendChild(el('label', 'rg-etikett gor', i === 0 ? 'GÖR' : 'OCH'));
      rad.appendChild(valj([['pa', 'Slå på'], ['av', 'Stäng av'], ['blinka', 'Blinka']], g.till, function (v) {
        g.till = v;
        if (v === 'av' && g.enhet === ALLA_LAMPOR) g.enhet = '';
        if (v === 'blinka' && g.enhet !== ALLA_LAMPOR && !arLampa(enhet(g.enhet))) g.enhet = ALLA_LAMPOR;
        if (v === 'blinka') r.aterstall = false;
        rita();
      }));
      var mal = g.till === 'blinka' ? styrbara().filter(arLampa) : styrbara();
      var ev = enhetsVal(mal, g.enhet, function (v) { g.enhet = v; delete g.tillatAv; rita(); },
        harNagon(function (d) { return d.controllable && harPaAv(d) && (g.till !== 'blinka' || arLampa(d)); }));
      if (g.till !== 'av') {
        var oa = el('option', null, 'Alla styrbara lampor (' + styrbara().filter(arLampa).length + ' st)'); oa.value = ALLA_LAMPOR;
        if (g.enhet === ALLA_LAMPOR) oa.selected = true;
        ev.insertBefore(oa, ev.children[1] || null);
      }
      rad.appendChild(ev);
      if (r.gor.length > 1) {
        var x = el('button', 'knapp rg-bort', '×'); x.type = 'button'; x.title = 'Ta bort';
        x.addEventListener('click', function () { r.gor.splice(i, 1); rita(); });
        rad.appendChild(x);
      }
      box.appendChild(rad);
      var d = enhet(g.enhet);
      var proppar = arGrupp(g.enhet) ? medlemmar(grupp(g.enhet) || {}).filter(function (x) { return x.controllable && arUttag(x); })
        : arUttag(d) ? [d] : [];
      if (proppar.length && (g.till === 'av' || r.aterstall)) {
        var lbl = el('label', 'rg-varning');
        var cb = el('input'); cb.type = 'checkbox'; cb.checked = !!g.tillatAv;
        cb.addEventListener('change', function () { g.tillatAv = cb.checked; });
        lbl.appendChild(cb);
        lbl.appendChild(document.createTextNode(' Regeln får stänga av ' + proppar.map(function (x) { return x.name; }).join(', ') +
          '. Kontrollera att ' + (proppar.length > 1 ? 'de' : 'den') + ' inte sitter på frysar eller värme.'));
        box.appendChild(lbl);
      }
      if (arGrupp(g.enhet)) {
        var gg = grupp(g.enhet), ej = gg ? medlemmar(gg).filter(function (x) { return harPaAv(x) && !x.controllable; }) : [];
        if (ej.length) box.appendChild(el('p', 'muted small rg-tips', 'Hoppar över ' + ej.map(function (x) { return x.name; }).join(', ') + ' (inte ikryssade under Styr).'));
      }
    });
    if (r.gor.length < 4) {
      var gorKnapp = el('button', 'knapp rg-lagg', '+ åtgärd (GÖR)'); gorKnapp.type = 'button';
      gorKnapp.addEventListener('click', function () { var s = styrbara()[0]; r.gor.push({ enhet: s ? s.id : '', till: 'pa' }); rita(); });
      box.appendChild(gorKnapp);
    }

    if (blinkar(r)) {
      box.appendChild(el('p', 'muted small rg-tips', 'Lamporna blinkar så snabbt Tuya hinner så länge larmet pågår, högst 30 minuter, och lyser sedan. Hubben kollar brandvarnarna varje minut, så det kan dröja upp till en minut innan det börjar. Bara lampor som är ikryssade under Styr kan blinka.'));
    }
    if (/^(pa|av|effekt_|pris_)/.test(n.typ) && !blinkar(r)) {
      var ts = el('label', 'rg-tvartom');
      var cb2 = el('input'); cb2.type = 'checkbox'; cb2.checked = !!r.aterstall;
      cb2.addEventListener('change', function () { r.aterstall = cb2.checked; rita(); });
      ts.appendChild(cb2);
      ts.appendChild(document.createTextNode(' Gör tvärtom när ' + motsatsText(r) + ' (bara om regeln själv ändrade läget)'));
      box.appendChild(ts);
    }

    var fot = el('div', 'rg-fot');
    var sp = el('button', 'knapp prim', sparar ? 'Sparar…' : 'Spara'); sp.type = 'submit'; sp.disabled = sparar;
    var av = el('button', 'knapp', 'Avbryt'); av.type = 'button';
    av.addEventListener('click', function () { redigerar = null; fel = null; rita(); });
    fot.appendChild(sp); fot.appendChild(av);
    if (!ny) {
      var tb = el('button', 'knapp fara', 'Ta bort regeln'); tb.type = 'button';
      tb.addEventListener('click', function () {
        if (tb.dataset.bekrafta) { spara(utan(r.id), function () { redigerar = null; }); return; }
        tb.dataset.bekrafta = '1'; tb.textContent = 'Klicka igen för att ta bort';
        setTimeout(function () { delete tb.dataset.bekrafta; tb.textContent = 'Ta bort regeln'; }, 4000);
      });
      fot.appendChild(tb);
    }
    box.appendChild(fot);
    return box;
  }

  function sparaEditor() {
    var r = redigerar;
    fel = null;
    if (!r.namn.trim()) r.namn = narText(r.nar).replace(/^./, function (c) { return c.toUpperCase(); });
    if (blinkar(r)) r.aterstall = false;
    if (/^(pa|av|effekt_)/.test(r.nar.typ) && !r.nar.enhet) { fel = 'Välj vilken enhet som ska utlösa regeln.'; rita(); return; }
    if (r.gor.some(function (g) { return !g.enhet; })) { fel = 'Välj vilken enhet regeln ska styra.'; rita(); return; }
    var ren = { id: r.id, namn: r.namn.trim().slice(0, 50), aktiv: r.aktiv !== false, nar: r.nar, om: r.om, gor: r.gor, aterstall: !!r.aterstall };
    var lista = regler().some(function (x) { return x.id === r.id; })
      ? regler().map(function (x) { return x.id === r.id ? ren : x; })
      : regler().concat([ren]);
    spara(lista, function () { redigerar = null; });
  }

  /* Samlad info bakom kortens ikon (kortinfo.js) */
  HubKortInfo.reg(['regler.regler', 'regler.rlogg', 'regler.grupper'], function () {
    var l = regler(), pa = l.filter(function (r) { return r.aktiv; }).length, st = data && data.status || {}, logg = data && data.logg || [], sist = null;
    l.forEach(function (r) { var t = (st[r.id] || {}).korde; if (t && (!sist || t > sist.t)) sist = { t: t, namn: r.namn }; });
    return {
      tal: data ? [[pa + ' av ' + l.length, 'regler på'], [String(grupper().length), 'grupper'], [String(styrbara().length), 'enheter går att styra']] : [],
      rader: data ? [sist ? ['Körde senast', sist.namn + ', ' + klock(sist.t)] : ['Körde senast', 'Inte än'], pa < l.length ? ['Pausade', l.filter(function (r) { return !r.aktiv; }).map(function (r) { return r.namn; }).join(', ')] : null,
        ['Händelser i loggen', String(logg.length)]] : [],
      kallor: [HubKortInfo.kalla('Hubben och Smart Life', data && senast, fel)]
    };
  });

  window.HubRegler = {
    render: function (core, agare) {
      C = core; agareNu = !!agare;
      if (!HubKort.syns('regler')) { clearInterval(timer); timer = null; return; }
      // Medan en regel redigeras ritas inte formuläret om (då tappar man markören mitt i ett fält)
      if (!redigerar && !gredigerar) rita(); else if (window.HubKort) HubKort.layout('regler');
      hamta(false);
      if (!timer) timer = setInterval(function () { if (!document.hidden && HubKort.syns('regler') && !redigerar) hamta(true); }, 60000);
    }
  };
})();
