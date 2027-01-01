/* Recept (Niklas 2026-12-19): fliken "Recept". Samma recept som i GK Launchers receptkort (arket "Recept",
 * backend Recept.js via action "recept"). Kortet "Har hemma" söker recept på ICA, Arla, Köket, 56kilo, Tasteline och Zeta med det man har hemma
 * (många basvaror att klicka i), och "Sparade recept" visar alla sparade som små kort efter kategori.
 * Ett recept öppnas i en stor ruta som bara stängs med Stäng. All text sätts med textContent. */
(function () {
  'use strict';
  var C;
  var lista = null, kategorier = [], fel = null, hamtar = false, senast = 0;
  var sok = { text: '', soker: false, svar: null, fel: null, lchf: false };
  try { sok.lchf = localStorage.getItem('hub:recept:lchf') === '1'; } catch (e) { /* privat läge */ }
  var filter = '', katFilter = '';
  var LS = 'hub:recept:hemma';
  try { sok.text = localStorage.getItem(LS) || ''; } catch (e) { /* privat läge */ }

  var BASVAROR = [
    ['Kött & fågel', ['Kyckling', 'Kycklingfilé', 'Kycklingfärs', 'Köttfärs', 'Fläskfärs', 'Fläskkaré', 'Fläskfilé', 'Bacon', 'Falukorv', 'Korv', 'Skinka', 'Högrev', 'Lammfärs', 'Biff']],
    ['Fisk & skaldjur', ['Lax', 'Torsk', 'Sej', 'Räkor', 'Tonfisk', 'Musslor']],
    ['Mejeri & vegetariskt', ['Ägg', 'Grädde', 'Crème fraiche', 'Ost', 'Fetaost', 'Halloumi', 'Mozzarella', 'Kokosmjölk', 'Tofu', 'Bönor', 'Linser', 'Kikärtor']],
    ['Grönsaker', ['Potatis', 'Sötpotatis', 'Lök', 'Vitlök', 'Tomat', 'Paprika', 'Broccoli', 'Blomkål', 'Morot', 'Zucchini', 'Spenat', 'Svamp', 'Purjolök', 'Avokado']],
    ['Skafferi', ['Ris', 'Pasta', 'Nudlar', 'Bulgur', 'Couscous', 'Krossade tomater', 'Tortilla', 'Mjöl']]
  ];
  var KAT = ['Middag', 'Soppa', 'Sallad', 'Förrätt & smårätt', 'Frukost', 'Bakning', 'Efterrätt', 'Sås & tillbehör', 'Dryck', 'Övrigt'];

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function knapp(text, cls, fn) { var b = el('button', cls || 'rc-knapp', text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function kort(id) { var k = HubKort.visad('recept', id); return k && k.querySelector('.rc'); }
  function ord() {
    var ut = [];
    sok.text.split(/[,;\n]+/).forEach(function (s) { s = s.trim(); if (s && ut.map(lc).indexOf(lc(s)) === -1) ut.push(s); });
    return ut;
  }
  function lc(s) { return String(s).toLowerCase(); }
  function sattText(t) { sok.text = t; try { localStorage.setItem(LS, t); } catch (e) { /* privat läge */ } }
  function bild(url, cls) {
    var b = el('div', cls);
    if (/^https:\/\//.test(url || '')) {
      var i = el('img'); i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; i.src = url;
      i.addEventListener('error', function () { i.remove(); });
      b.appendChild(i);
    }
    return b;
  }
  function kalla(r) { var k = String(r.kalla || '').replace(/^www\./, '').split('.')[0]; return k && k !== 'eget' ? ({ koket: 'KÖKET' }[k] || k.toUpperCase()) : ''; }
  function api(params) { return C.api('recept', params); }

  /* ---------- Data ---------- */
  function hamta(tvinga) {
    if (hamtar || !C) return;
    if (!tvinga && lista && Date.now() - senast < 60000) return;
    hamtar = true; senast = Date.now();
    api({ op: 'lista' }).then(function (d) {
      lista = d && Array.isArray(d.recept) ? d.recept : [];
      if (d && Array.isArray(d.kategorier)) kategorier = d.kategorier;
      fel = null;
    }, function (e) { fel = e && e.message || 'Recepten svarar inte'; })
      .then(function () { hamtar = false; rita(); });
  }
  function soka() {
    var o = ord();
    if (!o.length || sok.soker) return;
    sok.soker = true; sok.fel = null; ritaSok();
    api({ op: 'sok', ingredienser: o, lchf: sok.lchf }).then(function (d) { sok.svar = d; }, function (e) { sok.fel = e && e.message || 'Sökningen misslyckades'; })
      .then(function () { sok.soker = false; ritaSok(); });
  }
  function arSparad(url) { return !!(lista || []).filter(function (r) { return r.url === url; }).length; }

  /* ---------- Har hemma ---------- */
  function ritaSok() {
    var host = kort('rsok');
    if (!host) return;
    doljStor(true);
    var valda = ord().map(lc);
    var rad = el('div', 'rc-sokrad');
    var inp = el('input', 'rc-falt'); inp.type = 'search'; inp.placeholder = 'Skriv vad du har, t.ex. kyckling, ris, broccoli'; inp.value = sok.text;
    inp.setAttribute('aria-label', 'Ingredienser du har hemma');
    inp.addEventListener('input', function () { sattText(inp.value); ritaChips(); });
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') soka(); });
    rad.appendChild(inp);
    rad.appendChild(knapp(sok.soker ? 'Söker …' : 'Sök recept', 'rc-knapp rc-prim', soka));
    // LCHF (Niklas 2026-12-20): bara recept utan pasta, ris, potatis, bröd, socker och mjöl. Valet sparas i webbläsaren.
    var lchf = el('label', 'rc-lchf');
    var kb = el('input'); kb.type = 'checkbox'; kb.checked = !!sok.lchf;
    kb.addEventListener('change', function () {
      sok.lchf = kb.checked;
      try { localStorage.setItem('hub:recept:lchf', sok.lchf ? '1' : ''); } catch (e) { /* privat läge */ }
      if (sok.svar) soka();
    });
    lchf.appendChild(kb); lchf.appendChild(document.createTextNode(' Bara LCHF'));
    lchf.title = 'Visar bara recept utan pasta, ris, potatis, bröd, socker och mjöl';
    rad.appendChild(lchf);
    if (sok.text) rad.appendChild(knapp('Rensa', 'rc-knapp', function () { sattText(''); sok.svar = null; ritaSok(); }));

    var chips = el('div', 'rc-grupper');
    function ritaChips() {
      valda = ord().map(lc);
      chips.replaceChildren();
      BASVAROR.forEach(function (g) {
        var grupp = el('div', 'rc-grupp');
        grupp.appendChild(el('span', 'rc-grupp-rub', g[0]));
        var wrap = el('div', 'rc-chips');
        g[1].forEach(function (v) {
          var pa = valda.indexOf(lc(v)) !== -1;
          var b = knapp((pa ? '✓ ' : '') + v, 'rc-chip' + (pa ? ' pa' : ''), function () {
            var o = ord();
            sattText((pa ? o.filter(function (x) { return lc(x) !== lc(v); }) : o.concat([v.toLowerCase()])).join(', '));
            inp.value = sok.text; ritaChips();
          });
          b.setAttribute('aria-pressed', pa ? 'true' : 'false');
          wrap.appendChild(b);
        });
        grupp.appendChild(wrap);
        chips.appendChild(grupp);
      });
    }
    ritaChips();

    var ut = el('div', 'rc-traffar');
    if (sok.soker) ut.appendChild(el('p', 'muted small', 'Söker på ICA, Arla, Köket, 56kilo, Tasteline och Zeta och läser recepten …'));
    else if (sok.fel) ut.appendChild(el('p', 'rc-fel', sok.fel));
    else if (sok.svar) {
      var s = sok.svar;
      if (s.fel && s.fel.length) ut.appendChild(el('p', 'muted small', s.fel.join(' · ')));
      if (!s.traffar || !s.traffar.length) ut.appendChild(el('p', 'muted', 'Hittade inget recept med de ingredienserna. Prova färre eller andra ord.'));
      else {
        ut.appendChild(el('p', 'muted small', s.traffar.length + (s.lchf ? ' LCHF-recept. ' : ' recept. ') + 'Det du valt av kött och fisk först, recept som kräver annat kött eller fisk sist'));
        var g = el('div', 'rc-rutnat');
        s.traffar.forEach(function (t) {
          var k = receptKort(t, (arSparad(t.url) || t.sparad) ? '✓ Sparat' : '');
          var m = el('div', 'rc-match', 'Har ' + t.matchar.length + ' av ' + t.antal + ': ' + t.matchar.join(', '));
          k.querySelector('.rc-kort-text').insertBefore(m, k.querySelector('.rc-meta'));
          if (t.saknas && t.saknas.length) { k.classList.add('rc-saknar'); k.querySelector('.rc-kort-text').insertBefore(el('div', 'rc-krav', 'Kräver ' + t.saknas.join(', ')), k.querySelector('.rc-meta')); }
          k.addEventListener('click', function () { oppna(t, true); });
          g.appendChild(k);
        });
        ut.appendChild(g);
      }
    } else ut.appendChild(el('p', 'muted small', 'Klicka i det du har hemma eller skriv egna ord med komma emellan. Kött eller fisk du väljer styr sökningen. Kryssa i Bara LCHF för recept utan pasta, ris, potatis, bröd och socker.'));
    host.replaceChildren(rad, chips, ut);
    if (window.HubKort) HubKort.layout('recept');
  }

  /* ---------- Sparade ---------- */
  function receptKort(r, stampel) {
    var k = el('button', 'rc-kort'); k.type = 'button';
    var b = bild(r.bild, 'rc-kort-bild');
    if (r.favorit) b.appendChild(el('span', 'rc-stjarna', '★'));
    if (stampel) b.appendChild(el('span', 'rc-stampel', stampel));
    k.appendChild(b);
    var tx = el('div', 'rc-kort-text');
    tx.appendChild(el('div', 'rc-namn', r.namn));
    tx.appendChild(el('div', 'rc-meta', [r.minuter ? r.minuter + ' min' : '', kalla(r)].filter(String).join(' · ') || '\u00a0'));
    k.appendChild(tx);
    storre(k, r);
    return k;
  }

  /* ---------- Större under musen (Niklas 2026-12-30: "se mer av bilderna ... lite extra info") ---------- */
  /* En enda ruta i body, så att kortets kant aldrig klipper den. Den tar inte emot musen: klick och rullning går till det lilla kortet
   * under, och nästa recept tar över när musen når dit. Bara med mus, aldrig vid tryck på platta och telefon. */
  /* Rörelsen (Niklas 2026-12-30: "mer avancerat och lite långsammare"): rutan börjar exakt som det lilla kortet och växer ur det, bilden
   * glider från kortets beskärning till hela bilden, och raderna tonar in en i taget. Samma väg tillbaka. Varje recept har en egen ruta,
   * så att det förra kan krympa medan nästa växer. */
  var STOR_MS = 620, rutor = [], lyssnar = false, storKort = null, storTimer = null, vilaTimer = null, ritaSen = false;
  function hemma(r) {
    var hem = (r.matchar || []).map(function (w) { return lc(w).replace(/[rn]+$/, '') || lc(w); });
    return function (i) { return hem.some(function (w) { return lc(i).indexOf(w) !== -1; }); };
  }
  function storre(k, r) {
    k.addEventListener('pointerenter', function (e) {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      clearTimeout(storTimer); clearTimeout(vilaTimer);
      storTimer = setTimeout(function () { if (k.isConnected) visaStor(k, r); }, storKort ? 130 : 220);
    });
    k.addEventListener('pointerleave', function () {
      clearTimeout(storTimer);
      // Kort väntan, så att rutan byter recept i stället för att blinka när musen går över mellanrummet
      storTimer = setTimeout(doljStor, 90);
    });
  }
  /** Krymper tillbaka rutan. genast: utan rörelse, när kortet inte ligger kvar på sin plats eller hela receptet öppnas. */
  function doljStor(genast) {
    clearTimeout(storTimer);
    rutor.slice().forEach(function (o) { if (genast === true) slapp(o); else krymp(o); });
    storKort = null;
    if (ritaSen) { clearTimeout(vilaTimer); vilaTimer = setTimeout(function () { if (!storKort && ritaSen) rita(); }, 700); }
  }
  function slapp(o) { o.e.remove(); rutor = rutor.filter(function (x) { return x !== o; }); }
  function krymp(o) {
    if (o.stangs) return;
    o.stangs = true;
    o.text.animate([{ opacity: 0 }], { duration: 200, fill: 'forwards', easing: 'ease-out' });
    o.rorelser.forEach(function (a) { a.updatePlaybackRate(-1.35); a.play(); });
  }
  function vaxIgen(o) {
    o.stangs = false;
    o.text.animate([{ opacity: 1 }], { duration: 260, fill: 'forwards', easing: 'ease-out' });
    o.rorelser.forEach(function (a) { a.updatePlaybackRate(1); a.play(); });
  }
  /** a = kortets plats, x y w h = rutans plats. Allt räknas i rutans egna mått, där det lilla kortet är lika brett som rutan. */
  function vax(o, k, a, x, y, w, h) {
    var e = o.e, tid = { duration: STOR_MS, easing: 'cubic-bezier(.45, .05, .15, 1)', fill: 'both' };
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      o.rorelser = [e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease', fill: 'both' })];
    } else {
      var s = a.width / w, b = e.querySelector('.rc-stor-bild'), bh = b ? b.offsetHeight : 0;
      var lb = k.querySelector('.rc-kort-bild'), lh = lb.offsetHeight / s, d = bh - lh;
      // Skuggan ligger utanför rutan, därför slutar urklippet på minus 90
      o.rorelser = [e.animate([
        { transform: 'translate(' + (a.left - x) + 'px,' + (a.top - y) + 'px) scale(' + s + ')', clipPath: 'inset(0px 0px ' + Math.max(0, h - a.height / s) + 'px 0px round ' + 14 / s + 'px)' },
        { transform: 'none', clipPath: 'inset(-90px -90px -90px -90px round 18px)' }], tid)];
      if (b) o.rorelser.push(b.animate(d > 0
        ? [{ transform: 'translateY(' + -d / 2 + 'px)', clipPath: 'inset(' + d / 2 + 'px 0px)' }, { transform: 'none', clipPath: 'inset(0px 0px)' }]
        : [{ transform: 'scale(' + lh / bh + ')', clipPath: 'inset(0px 0px)' }, { transform: 'none', clipPath: 'inset(0px 0px)' }], tid));
      o.rorelser.push(o.text.animate([{ transform: 'translateY(' + -d + 'px)' }, { transform: 'none' }], tid));
      // Det lilla kortets egen text ligger kvar först och tonar bort, så att rutan inte är tom medan den växer
      var gl = k.querySelector('.rc-kort-text').cloneNode(true);
      gl.classList.add('rc-stor-forst'); gl.style.width = a.width + 'px'; gl.style.top = lh + 'px'; gl.style.transform = 'scale(' + 1 / s + ')';
      e.appendChild(gl);
      o.rorelser.push(gl.animate([{ opacity: 1 }, { opacity: 0, offset: .4 }, { opacity: 0 }], { duration: STOR_MS, fill: 'both' }));
      var rader = [];
      [].forEach.call(o.text.children, function (c) { if (c.tagName === 'UL') rader.push.apply(rader, c.children); else rader.push(c); });
      rader.forEach(function (c, i) {
        c.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 420, delay: 260 + i * 45, easing: 'cubic-bezier(.2, .7, .3, 1)', fill: 'backwards' });
      });
    }
    o.rorelser[0].onfinish = function () { if (o.stangs) slapp(o); };
  }
  function visaStor(k, r) {
    if (!lyssnar) {
      lyssnar = true;
      document.addEventListener('scroll', function (e) { if (rutor.some(function (o) { return e.target.contains(o.k); })) doljStor(true); }, { capture: true, passive: true });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && storKort) doljStor(); });
      window.addEventListener('hashchange', function () { doljStor(true); });
    }
    storKort = k;
    var fanns = null;
    rutor.forEach(function (o) { if (o.k === k) fanns = o; else krymp(o); });
    if (fanns) { if (fanns.stangs) vaxIgen(fanns); return; }
    var ruta = el('div', 'rc-stor'); ruta.setAttribute('aria-hidden', 'true');
    var delar = [], liten = k.querySelector('.rc-kort-bild img');
    if (liten) {
      var b = bild(r.bild, 'rc-stor-bild'), nw = liten.naturalWidth, nh = liten.naturalHeight;
      // Bildens egna proportioner, så att så lite som möjligt skärs bort
      if (nw && nh) b.style.aspectRatio = String(Math.min(1.8, Math.max(1, nw / nh)));
      if (b.firstChild) b.firstChild.loading = 'eager';
      delar.push(b);
    }
    var tx = el('div', 'rc-stor-text');
    tx.appendChild(el('div', 'rc-stor-namn', (r.favorit ? '★ ' : '') + r.namn));
    tx.appendChild(el('div', 'rc-meta', [r.kategori, r.minuter ? r.minuter + ' min' : '', r.portioner, kalla(r)].filter(String).join(' · ')));
    if (r.matchar) tx.appendChild(el('div', 'rc-match', 'Har ' + r.matchar.length + ' av ' + r.antal + ': ' + r.matchar.join(', ')));
    if (r.saknas && r.saknas.length) tx.appendChild(el('div', 'rc-krav', 'Kräver ' + r.saknas.join(', ')));
    var ing = r.ingredienser || [], steg = (r.steg || []).length;
    if (ing.length) {
      var ul = el('ul', 'rc-stor-ingr'), har = hemma(r), n = ing.length > 10 ? 9 : ing.length;
      ing.slice(0, n).forEach(function (i) { ul.appendChild(el('li', har(i) ? 'har' : '', i)); });
      if (ing.length > n) ul.appendChild(el('li', 'mer', 'och ' + (ing.length - n) + ' till'));
      tx.appendChild(ul);
    }
    tx.appendChild(el('div', 'rc-meta', (steg ? steg + ' steg · ' : '') + 'Klicka för hela receptet'));
    delar.push(tx);
    ruta.append.apply(ruta, delar);
    document.body.appendChild(ruta);
    // Mitt över kortet, men alltid helt inne i fönstret
    var a = k.getBoundingClientRect(), w = ruta.offsetWidth, h = ruta.offsetHeight, bw = document.documentElement.clientWidth, bh = window.innerHeight;
    var x = Math.max(10, Math.min(bw - w - 10, a.left + a.width / 2 - w / 2)), y = Math.max(10, Math.min(bh - h - 10, a.top + a.height / 2 - h / 2));
    ruta.style.left = x + 'px'; ruta.style.top = y + 'px';
    var o = { k: k, e: ruta, text: tx, rorelser: [], stangs: false };
    rutor.push(o);
    vax(o, k, a, x, y, w, h);
  }
  function ritaSparade() {
    var host = kort('rsparade');
    if (!host) return;
    var topp = el('div', 'rc-sokrad');
    var f = el('input', 'rc-falt'); f.type = 'search'; f.placeholder = 'Sök bland sparade'; f.value = filter; f.setAttribute('aria-label', 'Sök bland sparade recept');
    f.addEventListener('input', function () { filter = f.value; ritaLista(); });
    topp.appendChild(f);
    var sel = el('select', 'rc-falt rc-kat'); sel.setAttribute('aria-label', 'Kategori');
    [''].concat(kategorier.length ? kategorier : KAT).forEach(function (k) { var o = el('option', null, k || 'Alla kategorier'); o.value = k; sel.appendChild(o); });
    sel.value = katFilter;
    sel.addEventListener('change', function () { katFilter = sel.value; ritaLista(); });
    topp.appendChild(sel);
    topp.appendChild(knapp('+ Länk', 'rc-knapp', sparaLank));
    var listHost = el('div', 'rc-lista');
    host.replaceChildren(topp, listHost);
    function ritaLista() {
      doljStor(true);
      listHost.replaceChildren();
      if (fel) listHost.appendChild(el('p', 'rc-fel', fel));
      if (!lista) { listHost.appendChild(el('p', 'muted small', 'Hämtar recepten …')); return; }
      var q = lc(filter.trim());
      var rs = lista.filter(function (r) {
        return (!katFilter || r.kategori === katFilter) && (!q || lc(r.namn).indexOf(q) !== -1 || lc(r.taggar).indexOf(q) !== -1 ||
          r.ingredienser.some(function (i) { return lc(i).indexOf(q) !== -1; }));
      });
      if (!rs.length) { listHost.appendChild(el('p', 'muted', lista.length ? 'Inget sparat recept matchar.' : 'Inga sparade recept än. Sök under Har hemma och tryck Spara recept.')); return; }
      var ordning = kategorier.length ? kategorier : KAT;
      ordning.forEach(function (kat) {
        var i = rs.filter(function (r) { return r.kategori === kat; })
          .sort(function (a, b) { return (b.favorit - a.favorit) || a.namn.localeCompare(b.namn, 'sv'); });
        if (!i.length) return;
        listHost.appendChild(el('div', 'rc-katrub', kat + ' · ' + i.length));
        var g = el('div', 'rc-rutnat');
        i.forEach(function (r) { var k = receptKort(r, ''); k.addEventListener('click', function () { oppna(r, false); }); g.appendChild(k); });
        listHost.appendChild(g);
      });
    }
    ritaLista();
    if (window.HubKort) HubKort.layout('recept');
  }
  function sparaLank() {
    var u = window.prompt('Länk till ett recept (ICA, Arla, Köket, Coop …)');
    if (!u || !/https:\/\//.test(u)) return;
    fel = null;
    api({ op: 'spara', url: u }).then(function () { hamta(true); }, function (e) { fel = e && e.message || 'Kunde inte spara'; ritaSparade(); });
  }

  /* ---------- Inköpslistan (Niklas 2026-12-29, inkop.js) ---------- */
  /* En knapp vid varje ingrediens och en för alla. Knapparna följer listan: bockas något av på en telefon går det att lägga till igen. */
  var inkopRader = [];
  function inkopRita() { inkopRader.forEach(function (f) { f(); }); }
  if (window.HubInkop) HubInkop.andrad(function () { if (dlg && dlg.open) inkopRita(); });
  function inkopKnapp(text) {
    var b = knapp('', 'rc-knapp rc-ink', function () { if (HubInkop.finns(text)) HubInkop.taBort(text); else HubInkop.laggTill([text], true); });
    inkopRader.push(function () {
      var i = HubInkop.finns(text), t = i ? '✓ I listan' : 'Lägg till';
      if (b.textContent === t) return;
      b.textContent = t; b.classList.toggle('pa', i);
      b.title = i ? 'Ta bort ur inköpslistan' : 'Lägg till i inköpslistan';
      b.setAttribute('aria-label', b.title + ': ' + text);
    });
    return b;
  }
  function inkopAlla(texter) {
    var b = knapp('', 'rc-knapp rc-prim', function () { HubInkop.laggTill(texter, true); });
    inkopRader.push(function () {
      var alla = texter.every(HubInkop.finns);
      b.textContent = alla ? '✓ Alla är i inköpslistan' : 'Lägg till alla i inköpslistan'; b.disabled = alla;
    });
    return b;
  }
  function inkopFel() {
    var p = el('p', 'rc-fel small');
    inkopRader.push(function () { var l = HubInkop.lage(); p.hidden = !(l.fel && l.vantar); p.textContent = p.hidden ? '' : 'Inköpslistan: ' + l.fel + '. Det skickas igen av sig själv.'; });
    return p;
  }

  /* ---------- Receptrutan ---------- */
  var dlg = null;
  function oppna(r, arTraff) {
    doljStor(true);
    if (!dlg) {
      dlg = el('dialog', 'rc-dlg');
      dlg.setAttribute('aria-label', 'Recept');
      // Rutan stängs bara med Stäng (Niklas 2026-12-19)
      dlg.addEventListener('cancel', function (e) { e.preventDefault(); });
      document.body.appendChild(dlg);
    }
    if (window.HubInkop) HubInkop.hamta(C);
    ritaDlg(r, arTraff, null);
    // Raderna glider bara in när rutan öppnas, inte när den ritas om (favorit, spara)
    dlg.classList.add('rc-ny');
    clearTimeout(dlg.rcTimer); dlg.rcTimer = setTimeout(function () { dlg.classList.remove('rc-ny'); }, 1400);
    if (!dlg.open) dlg.showModal();
  }
  function ritaDlg(r, arTraff, meddelande) {
    var har = arTraff ? hemma(r) : function () { return false; };
    var topp = el('div', 'rc-dlg-topp');
    var h = el('div', 'rc-dlg-rub');
    h.appendChild(el('h2', null, r.namn));
    h.appendChild(el('p', 'muted small', [r.kategori, r.minuter ? r.minuter + ' min' : '', r.portioner, kalla(r),
      arTraff ? 'har ' + r.matchar.length + ' av ' + r.antal + ' hemma' : ''].filter(String).join(' · ')));
    topp.appendChild(h);
    var kn = el('div', 'rc-dlg-knappar');
    if (arTraff) {
      if (arSparad(r.url) || r.sparad) kn.appendChild(el('span', 'muted small', '✓ Sparat'));
      else kn.appendChild(knapp('Spara recept', 'rc-knapp rc-prim', function (e) {
        e.target.disabled = true; e.target.textContent = 'Sparar …';
        api({ op: 'spara', url: r.url }).then(function () { r.sparad = true; hamta(true); ritaDlg(r, true, null); ritaSok(); },
          function (err) { ritaDlg(r, true, err && err.message || 'Kunde inte spara'); });
      }));
    } else {
      var sel = el('select', 'rc-falt rc-kat'); sel.setAttribute('aria-label', 'Kategori');
      (kategorier.length ? kategorier : KAT).forEach(function (k) { var o = el('option', null, k); o.value = k; sel.appendChild(o); });
      sel.value = r.kategori;
      sel.addEventListener('change', function () {
        var k = sel.value; r.kategori = k; ritaSparade();
        api({ op: 'kategori', id: r.id, kategori: k }).then(null, function (err) { fel = err && err.message; ritaSparade(); });
      });
      kn.appendChild(sel);
      kn.appendChild(knapp(r.favorit ? '★ Favorit' : '☆ Favorit', 'rc-knapp', function () {
        r.favorit = !r.favorit; ritaDlg(r, false, null); ritaSparade();
        api({ op: 'favorit', id: r.id, on: r.favorit }).then(null, function (err) { fel = err && err.message; ritaSparade(); });
      }));
      kn.appendChild(knapp('Ta bort', 'rc-knapp', function () {
        if (!window.confirm('Ta bort ' + r.namn + '?')) return;
        dlg.close();
        lista = (lista || []).filter(function (x) { return x.id !== r.id; }); ritaSparade();
        api({ op: 'ta_bort', id: r.id }).then(function () { hamta(true); }, function (err) { fel = err && err.message; hamta(true); });
      }));
    }
    if (r.url) { var a = el('a', 'rc-knapp', 'Originalsidan'); a.href = r.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; kn.appendChild(a); }
    kn.appendChild(knapp('Stäng', 'rc-knapp rc-stang', function () { dlg.close(); }));
    topp.appendChild(kn);

    inkopRader = [];
    var nr = 0;
    function anim(e, i) { e.classList.add('rc-anim'); e.style.setProperty('--i', String(Math.min(i == null ? nr++ : i, 14))); return e; }
    anim(h, 0);
    var kropp = el('div', 'rc-dlg-kropp');
    var v = el('div', 'rc-dlg-vanster');
    if (r.bild) v.appendChild(anim(bild(r.bild, 'rc-dlg-bild'), 1));
    if (r.ingredienser.length) {
      var irub = el('div', 'rc-ingr-topp');
      irub.appendChild(el('div', 'rc-katrub', 'Ingredienser'));
      if (window.HubInkop) irub.appendChild(inkopAlla(r.ingredienser));
      v.appendChild(irub);
      if (window.HubInkop) v.appendChild(inkopFel());
      var ul = el('ul', 'rc-ingr');
      r.ingredienser.forEach(function (i) {
        var li = el('li'); var lb = el('label'); var cb = el('input'); cb.type = 'checkbox';
        lb.appendChild(cb); lb.appendChild(el('span', null, i));
        if (har(i)) { li.className = 'har'; lb.appendChild(el('small', null, 'har hemma')); }
        li.appendChild(lb);
        if (window.HubInkop) li.appendChild(inkopKnapp(i));
        ul.appendChild(anim(li, 3 + ul.childNodes.length));
      });
      v.appendChild(ul);
    }
    var hger = el('div', 'rc-dlg-hoger');
    hger.appendChild(el('div', 'rc-katrub', 'Gör så här'));
    // Varje steg är ett eget kort; klick markerar steget man är på (Niklas 2026-12-19)
    var ol = el('ol', 'rc-steg');
    r.steg.forEach(function (s, i) {
      var li = el('li'); li.tabIndex = 0;
      li.appendChild(el('span', 'rc-steg-nr', String(i + 1)));
      li.appendChild(el('span', 'rc-steg-text', s));
      function valj() {
        var hade = li.classList.contains('vald');
        ol.querySelectorAll('li.vald').forEach(function (x) { x.classList.remove('vald'); });
        if (!hade) li.classList.add('vald');
      }
      anim(li, 2 + i);
      li.addEventListener('click', valj);
      li.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); valj(); } });
      ol.appendChild(li);
    });
    hger.appendChild(ol);
    kropp.appendChild(v); kropp.appendChild(hger);
    var delar = [topp];
    if (meddelande) delar.push(el('p', 'rc-fel', meddelande));
    delar.push(kropp);
    inkopRita();
    dlg.replaceChildren.apply(dlg, delar);
  }

  /** Nya uppgifter från hubben väntar medan ett recept visas stort, annars byts kortet ut under musen. */
  function rita() { if (storKort) { ritaSen = true; return; } ritaSen = false; ritaSok(); ritaSparade(); }

  /* Samlad info bakom kortens ikon (kortinfo.js) */
  HubKortInfo.reg(['recept.rsparade', 'recept.rsok'], function () {
    var per = {};
    (lista || []).forEach(function (r) { var k = r.kategori || 'Utan kategori'; per[k] = (per[k] || 0) + 1; });
    return {
      tal: lista ? [[String(lista.length), 'sparade recept']].concat(sok.svar ? [[String(ord().length), 'varor i sökningen']] : []) : [],
      rader: Object.keys(per).sort(function (a, b) { return per[b] - per[a]; }).slice(0, 6).map(function (k) { return [k, String(per[k])]; }),
      kallor: [HubKortInfo.kalla('Receptsamlingen', lista && senast, fel)]
    };
  });

  window.HubRecept = {
    ritaOm: function () { hamta(true); },
    render: function (core) {
      C = core;
      if (!HubKort.syns('recept')) return;
      // Rita inte om medan man skriver i ett fält i fliken (då tappas markören)
      var falt = document.activeElement;
      var skriver = falt && falt.closest('.kort[data-hem="recept"]') && /INPUT|SELECT/.test(falt.tagName);
      if (kort('rsok') && !kort('rsok').childNodes.length) ritaSok();
      if (storKort) ritaSen = true; else if (!skriver) ritaSparade();
      hamta(false);
    }
  };
})();
