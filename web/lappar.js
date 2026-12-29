/* Lappar på Översikten (Niklas 2026-12-29): kortet "lappar" med samma post-it-lappar som widgeten Lappar i GK Launcher (backend Lappar.js).
 * Går via åtgärden "hubbLappar", aldrig "lappar": den är launcherns och svarar 401 utan feednyckel, vilket loggar ut webben. En backend som är
 * äldre än sidan svarar 400 på det nya namnet, och då säger kortet bara att lapparna kommer strax.
 * Hubben avgör vem man är ur inloggningen. Kortet visas bara för de två som skriver lappar. Texterna sparas aldrig i webbläsaren. */
(function () {
  'use strict';
  var FARGER = ['Gul', 'Rosa', 'Blå', 'Grön', 'Lila', 'Orange', 'Turkos', 'Vit'], MAX = 240, TAKT = 60000;
  var C, svar = null, fel = '', pagar = false, senast = 0, timer = null, varv = 0;
  var skriver = false, arkiv = false, farg = null, utkast = '', saker = null, sakerTimer = null;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function knapp(text, cls, fn) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function host() { var k = window.HubKort && HubKort.visad('now', 'lappar'); return k && k.querySelector('.lpp'); }
  function syns() { var h = !document.hidden && host(); return !!h && h.offsetParent !== null; }
  function namn(v) { return v === 'jessi' ? 'Jessi' : 'Niklas'; }
  function andra(v) { return v === 'jessi' ? 'Niklas' : 'Jessi'; }
  function nyttId() { var a = crypto.getRandomValues(new Uint8Array(8)), s = ''; a.forEach(function (x) { s += ('0' + x.toString(16)).slice(-2); }); return s; }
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

  /* ---------- Kortet ---------- */
  function rita() {
    var h = host();
    if (!h) return;
    var k = h.closest('.kort'), dold = !!svar && !svar.jag;
    if (dold !== 'dold' in k.dataset) { if (dold) k.dataset.dold = ''; else delete k.dataset.dold; HubKort.layout(k.hubVy.vy); }
    if (dold) { h.replaceChildren(); return; }
    // Skrivrutan görs en gång, så att det man skriver ligger kvar när lapparna ritas om
    if (!h.firstChild) h.append(el('div', 'lpp-topp'), skrivruta(), el('div', 'lpp-kropp'));
    var alla = svar ? svar.lappar : [], jag = svar && svar.jag;
    var nya = alla.filter(function (l) { return !l.last; }), lasta = alla.filter(function (l) { return l.last; }).sort(function (a, b) { return b.last - a.last; });
    nya = nya.filter(function (l) { return l.fran !== jag; }).concat(nya.filter(function (l) { return l.fran === jag; }));
    if (arkiv && !lasta.length) arkiv = false;

    var topp = [];
    if (svar && !skriver) topp.push(knapp('Skriv en lapp', 'rc-knapp rc-prim', function () { oppna(); }));
    if (lasta.length) topp.push(knapp(arkiv ? 'Visa lapparna' : 'Arkiv', 'rc-knapp', function () { arkiv = !arkiv; rita(); }));
    h.children[0].replaceChildren.apply(h.children[0], topp);
    h.children[0].hidden = !topp.length;

    var form = h.children[1];
    form.hidden = !skriver; form._farga();
    if (svar) form.text.placeholder = 'Till ' + andra(jag);
    form.upp.disabled = pagar || !utkast.trim();

    var ut = [];
    if (fel) ut.push(el('p', 'rc-fel', fel + '.'));
    if (!svar) { if (!fel) ut.push(el('p', 'muted small', 'Hämtar lapparna …')); }
    else if (arkiv) ut.push(arkivlista(lasta));
    else if (nya.length) { var t = el('div', 'lpp-tavla'); nya.forEach(function (l) { t.appendChild(lapp(l, jag)); }); ut.push(t); }
    else if (!skriver) ut.push(el('p', 'muted', 'Inga nya lappar.'));
    h.children[2].replaceChildren.apply(h.children[2], ut);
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
  function lapp(l, jag) {
    var a = el('article', 'lpp-lapp lpp-f' + (l.farg | 0)), till = l.fran !== jag, rad = el('div', 'lpp-knappar');
    a.style.setProperty('--lut', lutning(l.id) + 'deg');
    a.append(el('p', 'lpp-text' + (l.text.length > 110 ? ' lang' : ''), l.text), el('span', 'lpp-fot' + (till ? ' ny' : ''), namn(l.fran) + ' ' + nar(l.t) + (till ? '' : ', inte läst än')));
    rad.appendChild(slang(l, 'lpp-knapp'));
    if (till) {
      var s = knapp('Svara', 'lpp-knapp', function () { anrop({ gor: 'last', ids: [l.id] }).then(function (ok) { if (ok) oppna(); }); });
      var b = knapp('Läst', 'lpp-knapp stark', function () { anrop({ gor: 'last', ids: [l.id] }); });
      s.disabled = b.disabled = pagar;
      rad.append(s, b);
    }
    a.appendChild(rad);
    return a;
  }
  function arkivlista(lasta) {
    var ul = el('ul', 'lpp-arkiv');
    lasta.forEach(function (l) {
      var li = el('li'), d = el('div', 'lpp-arkivtext');
      d.append(el('span', null, l.text), el('small', null, namn(l.fran) + ' ' + nar(l.t) + ', läst ' + nar(l.last)));
      li.append(el('i', 'lpp-prick lpp-f' + (l.farg | 0)), d, slang(l, 'rc-knapp lpp-liten'));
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

  window.HubLappar = {
    /** Utloggad: nästa som loggar in får inte se något av det som låg här. */
    glom: function () {
      varv++; svar = null; fel = ''; pagar = false; senast = 0; skriver = arkiv = false; utkast = ''; farg = null;
      var h = document.querySelector('.lpp'); if (h) h.replaceChildren();
    },
    render: function (core) {
      C = core;
      if (!host()) return;
      rita(); folj();
      if (syns() && (!svar || svar.jag) && Date.now() - senast > (svar ? TAKT : 5000)) hamta();
    }
  };
})();
