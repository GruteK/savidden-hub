/* Lappar på Översikten (Niklas 2026-12-29): kortet "lappar" med samma post-it-lappar som widgeten Lappar i GK Launcher (backend Lappar.js).
 * Går via åtgärden "hubbLappar", aldrig "lappar": den är launcherns och svarar 401 utan feednyckel, vilket loggar ut webben. En backend som är
 * äldre än sidan svarar 400 på det nya namnet, och då säger kortet bara att lapparna kommer strax.
 * Hubben avgör vem man är ur inloggningen. Kortet visas bara för de två som skriver lappar. Texterna sparas aldrig i webbläsaren. */
(function () {
  'use strict';
  var FARGER = ['Gul', 'Rosa', 'Blå', 'Grön', 'Lila', 'Orange', 'Turkos', 'Vit'], MAX = 240, TAKT = 60000;
  var C, svar = null, fel = '', pagar = false, senast = 0, timer = null, varv = 0;
  var skriver = false, arkiv = false, farg = null, utkast = '', saker = null, sakerTimer = null, svarar = null, svarsform = null;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function knapp(text, cls, fn) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function host() { var k = window.HubKort && HubKort.visad('now', 'lappar'); return k && k.querySelector('.lpp'); }
  function syns() { var h = !document.hidden && host(); return !!h && h.offsetParent !== null; }
  function namn(v) { return v === 'jessi' ? 'Jessi' : 'Niklas'; }
  function andra(v) { return v === 'jessi' ? 'Niklas' : 'Jessi'; }
  function nyttId() { var a = crypto.getRandomValues(new Uint8Array(8)), s = ''; a.forEach(function (x) { s += ('0' + x.toString(16)).slice(-2); }); return s; }
  function klamp(f) { return FARGER[f] ? f | 0 : 0; }   // en färg som är nyare än sidan blir gul, aldrig genomskinlig
  /** Allt som skrivits på lappen, i ordning. Det sista avgör vem den väntar på. */
  function inlagg(l) { return [{ fran: l.fran, text: l.text, t: l.t }].concat(l.svar || []); }
  function sist(l) { var a = inlagg(l); return a[a.length - 1]; }
  function nar(t) {
    var d = new Date(t), nu = new Date(), dagar = Math.round((new Date(nu.toDateString()) - new Date(d.toDateString())) / 86400000);
    if (dagar < 2) return (dagar > 0 ? 'i går ' : '') + d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString('sv-SE', d.getFullYear() === nu.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  }
  /** Färgen man valde sist. Innan dess är Jessis lappar lila (Niklas 2026-12-29) och Niklas gula. */
  function nuFarg() { return farg !== null ? farg : svar && svar.jag === 'jessi' ? 4 : 0; }
  /** Lite snett, alltid lika för samma lapp. */
  function lutning(id) { var n = 0; for (var i = 0; i < id.length; i++) n = (n * 31 + id.charCodeAt(i)) % 997; return (n % 31 - 15) / 10; }

  /* ---------- Hubben ---------- */
  /** Lovar true när det gick bra. Ett fel visas i kortet och kastas aldrig vidare. */
  function anrop(p) {
    if (pagar) return Promise.resolve(false);
    var mitt = varv, las = p.gor === 'las';
    pagar = true; senast = Date.now();
    if (!las) rita();
    return C.api('hubbLappar', p).then(function (d) {
      if (mitt !== varv) return false;
      if (d && !d.notModified) svar = { v: Number(d.v) || 0, jag: d.jag, lappar: d.lappar || [] };
      fel = '';
      return true;
    }, function (e) {
      if (mitt !== varv) return false;
      fel = (e && e.message || 'Hubben svarar inte').replace(/\.$/, '');
      if (fel === 'Okänd åtgärd') fel = 'Hubben uppdateras. Lapparna kommer om några minuter';
      return false;
    }).then(function (ok) { if (mitt === varv) { pagar = false; rita(); } return ok; });
  }
  function hamta() { if (C && !pagar) anrop({ gor: 'las', v: svar ? svar.v : -1 }); }
  function folj() {
    if (timer) return;
    timer = setInterval(function () { if (syns() && (!svar || svar.jag) && Date.now() - senast >= TAKT) hamta(); }, 5000);
  }
  document.addEventListener('visibilitychange', function () { if (C && syns() && (!svar || svar.jag) && Date.now() - senast > 5000) hamta(); });

  // Med fördröjning, så att ett tryck på Skicka hinner fram innan knappen ritas om
  document.addEventListener('focusout', function (e) {
    if (vantar && svarsform && e.target === svarsform.text) setTimeout(function () { if (vantar) rita(); }, 1000);
  });

  /* ---------- Stor under musen (Niklas 2026-12-30) ----------
   * Kortet klipper allt som går utanför, så den stora lappen är en egen ruta direkt på sidan med samma innehåll och knappar.
   * Den växer kring musen, så att det man pekar på ligger kvar under pekaren. Svarar man i den stannar den tills svaret är skickat eller avbrutet. */
  var STOR = 2, KANT = 10, stor = null, storTimer = null, vilaTill = 0;
  function svararStort() { return !!stor && svarar === stor.id; }
  function vaxer(a, l) {
    a.addEventListener('pointerenter', function (e) {
      if (e.pointerType !== 'mouse' || e.buttons || stor || svarar === l.id || Date.now() < vilaTill) return;
      var x = e.clientX, y = e.clientY;
      a.onpointermove = function (m) { x = m.clientX; y = m.clientY; };
      clearTimeout(storTimer);
      storTimer = setTimeout(function () { a.onpointermove = null; if (a.isConnected && !stor && svarar !== l.id) oppnaStor(a, l, x, y); }, 150);
    });
    // Ett klick som redan börjat ska landa på den lilla lappen
    ['pointerleave', 'pointerdown'].forEach(function (n) { a.addEventListener(n, function () { clearTimeout(storTimer); a.onpointermove = null; }); });
  }
  function oppnaStor(a, l, x, y) {
    var r = a.getBoundingClientRect(), b = a.offsetWidth, h = a.offsetHeight, x0 = r.left + (r.width - b) / 2, y0 = r.top + (r.height - h) / 2;
    var m = new DOMMatrix(getComputedStyle(a).transform), ram = el('div', 'lpp-stor');
    stor = { id: l.id, ram: ram, x0: x0, y0: y0, b: b };
    var kopia = lapp(l, svar.jag, true);
    kopia.style.transform = 'rotate(' + Math.atan2(m.b, m.a) + 'rad)';
    ram.style.cssText = 'left:' + x0 + 'px;top:' + y0 + 'px;width:' + b + 'px;';
    kopia.style.minHeight = h + 'px';
    ram.appendChild(kopia);
    ram.addEventListener('pointerleave', function () { if (!svararStort()) { clearTimeout(storTimer); storTimer = setTimeout(function () { if (stor && stor.ram === ram && !svararStort()) stangStor(); }, 80); } });
    ram.addEventListener('pointerenter', function () { clearTimeout(storTimer); });
    document.body.appendChild(ram);
    a.classList.add('lpp-borta');
    ram.getBoundingClientRect();   // utgångsläget ritas först, annars blir det ingen rörelse
    var s = skala(h);
    stor.x = x - (x - x0) * s; stor.y = y - (y - y0) * s;
    kopia.style.transform = 'rotate(' + lutning(l.id) * .4 + 'deg)';
    placera();
    // Byter man flik eller tas kortet bort följer den stora lappen inte med
    stor.vakt = setInterval(function () { var h = host(); if (!h || h.offsetParent === null) stangStor(); }, 400);
  }
  function skala(h) { return Math.max(1, Math.min(STOR, (document.documentElement.clientWidth - 2 * KANT) / stor.b, (window.innerHeight - 2 * KANT) / h)); }
  function placera() {
    var h = stor.ram.offsetHeight, s = skala(h);
    var x = Math.max(KANT, Math.min(stor.x, document.documentElement.clientWidth - KANT - stor.b * s)), y = Math.max(KANT, Math.min(stor.y, window.innerHeight - KANT - h * s));
    stor.ram.style.translate = (x - stor.x0) + 'px ' + (y - stor.y0) + 'px'; stor.ram.style.scale = s;
  }
  /** Samma ändringar som på den lilla lappen. Skrivrutan lossas aldrig medan man skriver i den. */
  function ritaStor(nya, jag) {
    if (!stor) return;
    var l = nya.filter(function (x) { return x.id === stor.id; })[0];
    if (!l || arkiv) { stangStor(!l); return; }
    var a = stor.ram.firstChild, ny = lapp(l, jag, true);
    a.className = ny.className;
    if (svararStort() && a.contains(svarsform)) a.firstChild.replaceWith(ny.firstChild);
    else { if (stor.svarade && !svararStort()) { stangStor(); return; } a.replaceChildren.apply(a, Array.from(ny.childNodes)); if (svararStort()) a.appendChild(svarsform); }
    stor.svarade = svararStort();
    if (stor.svarade) svarsform.upp.disabled = pagar || !svarsform.text.value.trim();
    var f = a.querySelector('.lpp-storfel'); if (f) f.remove();
    if (fel) a.appendChild(el('p', 'lpp-storfel', fel + '.'));
    placera();
  }
  function stangStor(borta) {
    if (!stor) return;
    var ram = stor.ram, kvar = svararStort();
    clearInterval(stor.vakt); clearTimeout(storTimer); stor = null; vilaTill = Date.now() + 700;
    ram.classList.add('pavag');
    if (borta) ram.style.opacity = 0; else { ram.style.translate = '0px 0px'; ram.style.scale = 1; }
    setTimeout(function () { ram.remove(); if (!stor) document.querySelectorAll('.lpp-borta').forEach(function (e) { e.classList.remove('lpp-borta'); }); }, 230);
    if (kvar) rita();   // det man hunnit skriva flyttar till den lilla lappen
  }
  window.addEventListener('scroll', function (e) { if (stor && !svararStort() && !stor.ram.contains(e.target)) stangStor(); }, true);
  window.addEventListener('resize', function () { if (stor) { if (svararStort()) placera(); else stangStor(); } });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !stor) return;
    if (svararStort()) { svarar = svarsform = null; fel = ''; rita(); } else stangStor();
  });

  /* ---------- Kortet ---------- */
  var ritatLage = null, vantar = false;
  function rita() {
    var h = host();
    if (!h) return;
    var k = h.closest('.kort'), dold = !!svar && !svar.jag;
    if (dold !== 'dold' in k.dataset) { if (dold) k.dataset.dold = ''; else delete k.dataset.dold; HubKort.layout(k.hubVy.vy); }
    if (dold) { stangStor(true); h.replaceChildren(); return; }
    // Skrivrutan görs en gång, så att det man skriver ligger kvar när lapparna ritas om
    if (!h.firstChild) h.append(el('div', 'lpp-topp'), skrivruta(), el('div', 'lpp-kropp'));
    var alla = svar ? svar.lappar : [], jag = svar && svar.jag;
    var nya = alla.filter(function (l) { return !l.last; }), lasta = alla.filter(function (l) { return l.last; }).sort(function (a, b) { return b.last - a.last; });
    nya = nya.filter(function (l) { return sist(l).fran !== jag; }).concat(nya.filter(function (l) { return sist(l).fran === jag; }));
    if (svarar && !nya.some(function (l) { return l.id === svarar; })) { svarar = svarsform = null; }
    if (arkiv && !lasta.length) arkiv = false;
    ritaStor(nya, jag);

    var topp = [];
    if (svar && !skriver) topp.push(knapp('Skriv en lapp', 'rc-knapp rc-prim', function () { oppna(); }));
    if (lasta.length) topp.push(knapp(arkiv ? 'Visa lapparna' : 'Arkiv', 'rc-knapp', function () { arkiv = !arkiv; rita(); }));
    h.children[0].replaceChildren.apply(h.children[0], topp);
    h.children[0].hidden = !topp.length;

    var form = h.children[1];
    form.hidden = !skriver; form._farga();
    if (svar) form.text.placeholder = 'Till ' + andra(jag);
    form.upp.disabled = pagar || !utkast.trim();

    // Lossa aldrig svarsrutan medan man skriver: då stängs tangentbordet i appen. Nya lappar får vänta tills markören lämnat rutan.
    var falt = svarsform && svarsform.text, skrivs = !!falt && document.activeElement === falt;
    var lage = JSON.stringify([svarar, fel, pagar, arkiv, saker, skriver]);
    if (skrivs && lage === ritatLage && h.contains(falt)) { vantar = true; HubKort.layout(k.hubVy.vy); return; }

    var ut = [];
    if (fel) ut.push(el('p', 'rc-fel', fel + '.'));
    if (!svar) { if (!fel) ut.push(el('p', 'muted small', 'Hämtar lapparna …')); }
    else if (arkiv) ut.push(arkivlista(lasta));
    else if (nya.length) { var t = el('div', 'lpp-tavla'); nya.forEach(function (l) { t.appendChild(lapp(l, jag)); }); ut.push(t); }
    else if (!skriver) ut.push(el('p', 'muted', 'Inga nya lappar.'));
    var fokus = skrivs ? [falt.selectionStart, falt.selectionEnd] : null;
    ritatLage = lage; vantar = false;
    h.children[2].replaceChildren.apply(h.children[2], ut);
    if (fokus) { falt.focus({ preventScroll: true }); falt.setSelectionRange(fokus[0], fokus[1]); }
    HubKort.layout(k.hubVy.vy);
  }

  function slang(l, cls) {
    var pa = saker === l.id;
    var b = knapp(pa ? 'Tryck igen' : 'Släng', cls, function () {
      clearTimeout(sakerTimer);
      if (saker === l.id) { saker = null; anrop({ gor: 'bort', id: l.id }); return; }
      saker = l.id; sakerTimer = setTimeout(function () { saker = null; rita(); }, 4000); rita();
    });
    b.disabled = pagar;
    b.setAttribute('aria-label', pa ? 'Tryck igen för att slänga lappen' : 'Släng lappen');
    return b;
  }
  /** iStor = lappen som ligger stor under musen. Skrivrutan finns bara på en av dem. */
  function lapp(l, jag, iStor) {
    var alla = inlagg(l), s = alla[alla.length - 1], till = s.fran !== jag;
    var a = el('article', 'lpp-lapp lpp-f' + klamp(l.farg)), rad = el('div', 'lpp-knappar'), kropp = el('div', 'lpp-samtal');
    a.style.setProperty('--lut', lutning(l.id) + 'deg');
    a.style.setProperty('--fas', -((Date.now() / 1000 + (lutning(l.id) + 1.5) * 1.7) % 5.2).toFixed(2) + 's');   // varje lapp i egen takt, ett varv är 5,2 s
    alla.forEach(function (x, i) {
      var nu = i === alla.length - 1;
      kropp.append(el('p', 'lpp-text' + (x.text.length > 110 || alla.length > 1 ? ' lang' : ''), x.text),
        el('span', 'lpp-fot' + (nu && till ? ' ny' : ''), namn(x.fran) + ' ' + nar(x.t) + (nu && !till ? ', inte läst än' : '')));
    });
    a.appendChild(kropp);
    if (!iStor) { vaxer(a, l); if (stor && stor.id === l.id) a.classList.add('lpp-borta'); }
    if (svarar === l.id && iStor) return a;   // ritaStor sätter dit skrivrutan
    if (svarar === l.id && !svararStort()) { a.appendChild(svarsform); svarsform.upp.disabled = pagar || !svarsform.text.value.trim(); return a; }
    rad.appendChild(slang(l, 'lpp-knapp'));
    var v = knapp(till ? 'Svara' : 'Skriv mer', 'lpp-knapp', function () { oppnaSvar(l); });
    v.disabled = pagar;
    rad.append(v);
    if (till) {
      var b = knapp('Läst', 'lpp-knapp stark', function () { anrop({ gor: 'last', ids: [l.id], antal: alla.length - 1 }); });
      b.disabled = pagar;
      rad.append(b);
    }
    a.appendChild(rad);
    return a;
  }
  /** Svaret skrivs på samma lapp (Niklas 2026-12-29). */
  function oppnaSvar(l) {
    var form = el('form', 'lpp-svar'), t = el('textarea', 'lpp-svarfalt'), rad = el('div', 'lpp-knappar'), sid = nyttId();
    t.name = 'text'; t.maxLength = MAX; t.rows = 2; t.placeholder = 'Skriv på lappen'; t.setAttribute('aria-label', 'Skriv på lappen');
    var upp = el('button', 'lpp-knapp stark', 'Skicka'); upp.type = 'submit'; upp.name = 'upp';
    t.addEventListener('input', function () { upp.disabled = pagar || !t.value.trim(); });
    rad.append(knapp('Avbryt', 'lpp-knapp', function () { svarar = svarsform = null; fel = ''; rita(); }), upp);
    form.append(t, rad);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (pagar || !t.value.trim()) return;
      anrop({ gor: 'svara', id: l.id, sid: sid, text: t.value }).then(function (ok) { if (ok && svarar === l.id) { svarar = svarsform = null; rita(); } });
    });
    svarar = l.id; svarsform = form; rita(); t.focus({ preventScroll: svararStort() });
  }
  function arkivlista(lasta) {
    var ul = el('ul', 'lpp-arkiv');
    lasta.forEach(function (l) {
      var li = el('li'), d = el('div', 'lpp-arkivtext');
      inlagg(l).forEach(function (x) { d.append(el('span', null, x.text), el('small', null, namn(x.fran) + ' ' + nar(x.t))); });
      d.lastChild.textContent += ', läst ' + nar(l.last);
      li.append(el('i', 'lpp-prick lpp-f' + klamp(l.farg)), d, slang(l, 'rc-knapp lpp-liten'));
      ul.appendChild(li);
    });
    return ul;
  }

  function oppna() {
    skriver = true; arkiv = false; rita();
    var h = host(); if (h) h.children[1].text.focus();
  }
  function skrivruta() {
    var form = el('form', 'lpp-skriv'), t = el('textarea', 'lpp-falt lpp-f' + nuFarg()), rad = el('div', 'lpp-farger');
    t.name = 'text'; t.maxLength = MAX; t.rows = 4; t.value = utkast; t.setAttribute('aria-label', 'Text på lappen');
    var upp = el('button', 'rc-knapp rc-prim', 'Sätt upp'); upp.type = 'submit'; upp.name = 'upp';
    t.addEventListener('input', function () { utkast = t.value; upp.disabled = pagar || !utkast.trim(); });
    var prickar = FARGER.map(function (n, i) {
      var b = knapp('', 'lpp-farg lpp-f' + i, function () {
        farg = i; form._farga();
      });
      b.setAttribute('aria-label', n);
      return b;
    });
    form._farga = function () {
      t.className = 'lpp-falt lpp-f' + nuFarg();
      prickar.forEach(function (p, j) { p.setAttribute('aria-pressed', String(j === nuFarg())); });
    };
    rad.append.apply(rad, prickar.concat([el('span', 'lpp-luft'), knapp('Avbryt', 'rc-knapp', function () { skriver = false; utkast = t.value = ''; fel = ''; rita(); }), upp]));
    form.append(t, rad);
    // Samma id om man trycker igen efter ett fel: då blir det aldrig två lappar av samma text
    var id = nyttId();
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (pagar || !utkast.trim()) return;
      var skickad = utkast;
      anrop({ gor: 'skriv', id: id, text: skickad, farg: nuFarg() }).then(function (ok) {
        if (!ok) return;
        id = nyttId();
        if (utkast === skickad) { utkast = t.value = ''; skriver = false; }
        rita();
      });
    });
    return form;
  }

  /* Samlad info bakom kortets ikon (kortinfo.js) */
  HubKortInfo.reg(['now.lappar'], function () {
    var l = svar && svar.jag ? svar.lappar : [], nya = l.filter(function (x) { return !x.last; }), till = nya.filter(function (x) { return sist(x).fran !== svar.jag; }).length;
    var nyast = l.reduce(function (m, x) { return Math.max(m, sist(x).t || 0); }, 0);
    return {
      tal: svar && svar.jag ? [[String(nya.length), nya.length === 1 ? 'lapp uppe' : 'lappar uppe'], [String(till), 'väntar på dig', till ? 'obs' : ''], [String(nya.length - till), 'väntar på ' + andra(svar.jag)]] : [],
      rader: [l.length > nya.length ? ['I arkivet', String(l.length - nya.length)] : null, nyast ? ['Senast skrivet', HubKortInfo.nar(nyast)] : null],
      kallor: [HubKortInfo.kalla('Hubben', svar && senast, fel)]
    };
  });

  window.HubLappar = {
    /** Utloggad: nästa som loggar in får inte se något av det som låg här. */
    glom: function () {
      varv++; svar = null; fel = ''; pagar = false; senast = 0; skriver = arkiv = false; utkast = ''; farg = null; svarar = svarsform = null;
      stangStor(true);
      var h = document.querySelector('.lpp'); if (h) h.replaceChildren();
    },
    /** Till kortet Dagen: de olästa lapparna till den som är inloggad, [{ fran, text }], nyast först. */
    olasta: function () {
      return !svar || !svar.jag ? [] : svar.lappar.filter(function (l) { return !l.last && sist(l).fran !== svar.jag; }).map(function (l) { return { fran: namn(sist(l).fran), text: sist(l).text }; });
    },
    /** Hämtar när det är dags även om lapparnas eget kort inte syns. klar ropas när svaret kom. */
    hamta: function (core, klar) {
      C = core;
      if (pagar || svar && !svar.jag || Date.now() - senast < (svar ? TAKT : 5000)) return;
      anrop({ gor: 'las', v: svar ? svar.v : -1 }).then(klar);
    },
    render: function (core) {
      C = core;
      if (!host()) return;
      rita(); folj();
      if (syns() && (!svar || svar.jag) && Date.now() - senast > (svar ? TAKT : 5000)) hamta();
    }
  };
})();
