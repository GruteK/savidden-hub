/* Inköpslistan i hubben (Niklas 2026-12-29): underflik på Recept, och knapparna Lägg till vid ingredienserna i ett recept (recept.js).
 * Samma lista som widgeten Inköpslista i GK Launcher (backend Inkop.js, action "inkop"). En ändring syns direkt och läggs i en kö
 * som skickas på en gång. Svarar hubben inte ligger den kvar och skickas igen, så länge sidan är öppen. */
(function () {
  'use strict';
  var C, svar = { v: 0, lista: [], klara: [], vanliga: [], tidigare: [] }, hamtat = false, ko = [], fel = '', pagar = false, igen = false;
  var timer = null, andrad = 0, senast = 0, lyssnare = [], PER_ANROP = 40;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function knapp(text, cls, fn) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function kort(id) { var k = HubKort.visad('inkop', id); return k && k.querySelector('.ink'); }
  function lc(s) { return s.toLocaleLowerCase('sv'); }
  /* Samma städning som inkopText_ i backend, så att en ingrediens känns igen i listan */
  function stada(s) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 80).trim(); }
  function id() { var a = crypto.getRandomValues(new Uint8Array(16)), s = ''; a.forEach(function (x) { s += ('0' + x.toString(16)).slice(-2); }); return s; }

  /* ---------- Listan: hubbens senaste svar med de egna ändringarna ovanpå ---------- */
  function visad() {
    var lista = svar.lista.slice(), klara = svar.klara.slice(), glomda = {};
    function i(l, x) { for (var n = 0; n < l.length; n++) if (l[n].id === x) return n; return -1; }
    ko.forEach(function (a) {
      var n = i(lista, a.id), k = i(klara, a.id);
      if (a.gor === 'ny' && n < 0 && k < 0) lista.push({ id: a.id, t: a.t });
      else if (a.gor === 'klar' && n >= 0) klara.unshift(lista.splice(n, 1)[0]);
      else if (a.gor === 'angra' && n < 0 && k >= 0) lista.push(klara.splice(k, 1)[0]);
      else if (a.gor === 'bort' && n >= 0) lista.splice(n, 1);
      else if (a.gor === 'bort' && k >= 0) klara.splice(k, 1);
      else if (a.gor === 'glom') glomda['#' + lc(a.t)] = 1;
    });
    function kvar(t) { return !glomda['#' + lc(t)]; }
    return { lista: lista, klara: klara, vanliga: svar.vanliga.filter(kvar), tidigare: svar.tidigare.filter(kvar) };
  }
  function gor(nya) {
    if (!nya.length) return;
    ko = ko.concat(nya); andrad = Date.now();
    sag(); skicka();
  }
  /** recept = ingredienser: de räknas inte till det som köps ofta. Det som redan står i listan läggs inte till en gång till. */
  function laggTill(texter, recept) {
    var finns = {};
    visad().lista.forEach(function (p) { finns['#' + lc(p.t)] = 1; });
    gor(texter.map(stada).filter(function (t) { var k = '#' + lc(t); if (!t || finns[k]) return false; finns[k] = 1; return true; })
      .map(function (t) { var a = { gor: 'ny', id: id(), t: t }; if (recept) a.r = 1; return a; }));
  }
  function taBort(text) {
    var k = lc(stada(text));
    gor(visad().lista.filter(function (p) { return lc(p.t) === k; }).map(function (p) { return { gor: 'bort', id: p.id }; }));
  }
  function skicka() {
    if (!C) return;
    if (pagar) { igen = true; return; }
    pagar = true; igen = false; senast = Date.now();
    var skickas = ko.slice(0, PER_ANROP);
    C.api('inkop', { v: hamtat ? svar.v : -1, andra: skickas }).then(function (d) {
      ko = ko.slice(skickas.length); fel = '';
      if (d && !d.notModified) {
        if (hamtat && d.v !== svar.v) andrad = Date.now();
        svar = { v: Number(d.v) || 0, lista: d.lista || [], klara: d.klara || [], vanliga: d.vanliga || [], tidigare: d.tidigare || d.vanliga || [] };
      }
      hamtat = true;
    }, function (e) { fel = (e && e.message || 'Hubben svarar inte').replace(/\.$/, ''); igen = false; })
      .then(function () { pagar = false; sag(); if (igen || !fel && ko.length) skicka(); });
  }
  function sag() { rita(); lyssnare.forEach(function (f) { f(); }); }

  /* Var tionde sekund medan någon ändrar, sedan var trettionde. Bara när listan syns, eller när något väntar på att skickas. */
  function folj() {
    if (timer) return;
    timer = setInterval(function () {
      var syns = !document.hidden && HubKort.syns('inkop');
      if (!syns && !ko.length) { if (!HubKort.syns('inkop')) { clearInterval(timer); timer = null; } return; }
      if (Date.now() - senast >= (Date.now() - andrad < 300000 || ko.length || fel ? 9500 : 29500)) skicka();
    }, 5000);
  }
  document.addEventListener('visibilitychange', function () { if (C && !document.hidden && HubKort.syns('inkop') && Date.now() - senast > 5000) skicka(); });

  /* ---------- Korten ---------- */
  /** "mjölk, 2 bröd" blir två rader. Komma mellan siffror är ett decimaltal. */
  function dela(s) {
    return s.replace(/(\d),(?=\d)/g, '$1\u0001').split(/[\n;,]+/).map(function (x) { x = x.replace(/\u0001/g, ',').trim(); return x.charAt(0).toLocaleUpperCase('sv') + x.slice(1); }).filter(Boolean);
  }
  function rita() {
    if (!C) return;
    var v = visad(), h = kort('inkoplista'), k = kort('inkopklara');
    if (h) ritaLista(h, v);
    if (k) k.replaceChildren(v.klara.length ? lista(v.klara, function (p) { return [el('span', 'ink-namn', p.t), knapp('Lägg tillbaka', 'rc-knapp', function () { gor([{ gor: 'angra', id: p.id }]); }),
        kryss('Ta bort, räknas inte som köpt', 'Ta bort ' + p.t, function () { gor([{ gor: 'bort', id: p.id }]); })]; })
      : el('p', 'muted small', hamtat ? 'Inget är avbockat det senaste dygnet.' : 'Hämtar listan …'));
    if ((h || k) && window.HubKort) HubKort.layout('inkop');
  }
  function lista(poster, rad) {
    var ul = el('ul', 'ink-lista');
    poster.forEach(function (p) { var li = el('li'); li.append.apply(li, rad(p)); ul.appendChild(li); });
    return ul;
  }
  function ritaLista(h, v) {
    // Fältet görs bara en gång, så att det man skriver ligger kvar när listan ritas om
    if (!h.firstChild) {
      var form = el('form', 'rc-sokrad'), f = el('input', 'rc-falt'); f.type = 'text'; f.maxLength = 300; f.placeholder = 'Lägg till, t.ex. mjölk, 2 bröd'; f.enterKeyHint = 'done'; f.autocomplete = 'off';
      f.setAttribute('aria-label', 'Lägg till i inköpslistan');
      var b = el('button', 'rc-knapp rc-prim', 'Lägg till'); b.type = 'submit';
      form.append(f, b);
      form.addEventListener('submit', function (e) { e.preventDefault(); var t = dela(f.value); f.value = ''; laggTill(t); rita(); f.focus(); });
      f.addEventListener('input', function () { ritaForslag(h, visad()); HubKort.layout('inkop'); });
      h.append(form, el('div', 'ink-forslag'), el('div', 'ink-kropp'));
    }
    var ut = [];
    if (fel) ut.push(el('p', 'rc-fel', fel + (ko.length ? '. ' + (ko.length === 1 ? 'En ändring' : ko.length + ' ändringar') + ' väntar och skickas igen av sig själv.' : '.')));
    if (!hamtat && !v.lista.length) { if (!fel) ut.push(el('p', 'muted small', 'Hämtar listan …')); }
    else if (!v.lista.length) ut.push(el('p', 'muted', 'Listan är tom. Skriv här ovanför, eller öppna ett recept och lägg till det som saknas hemma.'));
    else ut.push(lista(v.lista, function (p) {
      var b = knapp('', 'ink-bock', function () { gor([{ gor: 'klar', id: p.id }]); });
      b.append(el('span', 'ink-ruta'), el('span', 'ink-namn', p.t));
      b.setAttribute('aria-label', 'Bocka av ' + p.t);
      return [b, kryss('Ta bort utan att räkna den som köpt', 'Ta bort ' + p.t, function () { gor([{ gor: 'bort', id: p.id }]); })];
    }));
    var i = {}; v.lista.forEach(function (p) { i['#' + lc(p.t)] = 1; });
    var ofta = v.vanliga.filter(function (t) { return !i['#' + lc(t)]; }).slice(0, 14);
    if (ofta.length) ut.push(el('div', 'rc-katrub', 'Köps ofta'), chips(ofta, function (t) { laggTill([t]); }));
    h.lastChild.replaceChildren.apply(h.lastChild, ut);
    ritaForslag(h, v);
  }
  function kryss(titel, namn, fn) { var x = knapp('×', 'ink-bort', fn); x.title = titel; x.setAttribute('aria-label', namn); return x; }
  /** Förslag att trycka på. Krysset glömmer varan, t.ex. en felskriven, tills den skrivs igen. */
  function chips(texter, valj) {
    var ut = el('div', 'rc-chips');
    texter.forEach(function (t) {
      var par = el('span', 'rc-chip ink-chip'), c = knapp('+ ' + t, 'ink-valj', function () { valj(t); });
      c.setAttribute('aria-label', 'Lägg till ' + t);
      par.append(c, kryss('Ta bort ur förslagen', 'Glöm ' + t, function () { gor([{ gor: 'glom', t: t }]); }));
      ut.appendChild(par);
    });
    return ut;
  }
  /* Medan man skriver: det som skrivits in tidigare och passar det sista ordet efter kommat (Niklas 2026-12-29). Början av ett ord går först. */
  function ritaForslag(h, v) {
    var f = h.querySelector('input'), plats = h.querySelector('.ink-forslag'), delar = f.value.split(/[\n;,]/), sok = lc(delar[delar.length - 1].trim()), i = {}, traff = [];
    if (sok) {
      v.lista.forEach(function (p) { i['#' + lc(p.t)] = 1; });
      var sist = [];
      v.tidigare.forEach(function (t) {
        var n = lc(t), p = n.indexOf(sok);
        if (p < 0 || i['#' + n]) return;
        (p === 0 || n.indexOf(' ' + sok) >= 0 ? traff : sist).push(t);
      });
      traff = traff.concat(sist).slice(0, 8);
    }
    plats.replaceChildren.apply(plats, traff.length ? [chips(traff, function (t) {
      f.value = f.value.replace(/[^\n;,]*$/, '').replace(/^\s+/, '');
      if (f.value) f.value += ' ';
      laggTill([t]); f.focus();
    })] : []);
    plats.hidden = !traff.length;
  }

  /* Samlad info bakom kortens ikon (kortinfo.js) */
  HubKortInfo.reg(['inkop.inkoplista', 'inkop.inkopklara'], function () {
    var v = visad(), k = HubKortInfo.kalla('Hubben', hamtat && senast, fel);
    return {
      tal: hamtat ? [[String(v.lista.length), 'kvar att handla'], [String(v.klara.length), 'avbockat senaste dygnet']] : [],
      rader: [ko.length ? ['Väntar på att skickas', String(ko.length), 'obs'] : null], kallor: [k]
    };
  });

  window.HubInkop = {
    laggTill: laggTill, taBort: taBort,
    finns: function (text) { var k = lc(stada(text)); return visad().lista.some(function (p) { return lc(p.t) === k; }); },
    lage: function () { return { hamtat: hamtat, fel: fel, vantar: ko.length }; },
    /** Det som står på listan just nu, till kortet Dagen. */
    lista: function () { return visad().lista.map(function (p) { return p.t; }); },
    andrad: function (fn) { lyssnare.push(fn); },
    /** Hämtar listan, till knapparna i ett recept. */
    hamta: function (core) { C = core; if (Date.now() - senast > 5000) skicka(); folj(); },
    render: function (core) {
      C = core;
      if (!HubKort.syns('inkop')) return;
      rita(); folj();
      if (Date.now() - senast > 5000) skicka();
    }
  };
})();
