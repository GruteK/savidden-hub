/* Sidan Jessis grejer (Niklas 2026-12-29), fliken Bujjo utskrifter, kortet Utskrifter: färdiga bujosidor i A5 att skriva ut för valfri tid.
 * Sidorna ritas av bujo.js i utskrift.html, här som förhandsvisning i en ram. Valen sparas i webbläsaren, inget skickas till hubben.
 * Fler saker till Jessi läggs som nya flikar eller kort i index.html. */
(function () {
  'use strict';
  var C = null, dagar = null, dagfel = '', kanHogtid = false, kanDela = false, hamtar = false, NYCKEL = 'hub:bujo', BILD = 'hub:bujo:bild', DOLDA = 'hub:bujo:dolda', TID = 'hub:bujo:tid', ritat = false, ram = null, delar = {}, val;
  var KRYSS = [['namn', 'Namnsdagar'], ['temadagar', 'Temadagar, som kanelbullens dag'], ['manen', 'Månens faser'], ['manader', 'Ett uppslag för varje månad'], ['arsoversikt', 'Årsöversikten först, när du skriver ut hela året'], ['forsatt', 'Försättssida till årsöversikten'], ['anteck', 'Anteckningssida sist, när det är flera månader'], ['hal', 'Ringar där hålen ska sitta']];
  var PLATSER = [['ls', 'Listan bredvid veckan'], ['vs', 'Veckans sida'], ['es', 'Månadens extrasida'], ['ms', 'Månadens sida'], ['as', 'Årsöversikten'], ['fs', 'Årsöversiktens försättssida']], mod = { ar: new Date().getFullYear(), man: new Date().getMonth() + 1 }, galler = 0, vald = '', visa = 'vecka', del_ = 0;   // visa = uppslaget i förhandsvisningen: vecka, manad eller ar (del_ = vilket uppslag, -1 = försättssidan). galler: 0 = alla månader
  var PAPPER = [['a4', 'A4, dubbelsidigt, klipps i mitten'], ['a5', 'A5, dubbelsidigt'], ['enkel', 'A4, enkelsidigt, klipps i mitten']];

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function knapp(text, cls, fn) { var b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function tva(x) { return ('0' + x).slice(-2); }
  function las() {
    var nu = new Date(), nasta = new Date(nu.getFullYear(), nu.getMonth() + (nu.getDate() > 19 ? 1 : 0), 1), s = {};   // sent i månaden är det nästa man vill ha
    try { s = JSON.parse(localStorage.getItem(NYCKEL)) || {}; } catch (e) { /* trasigt */ }
    var v = { tid: 'manad', man: nasta.getMonth() + 1, ar: nasta.getFullYear(), fran: '', till: '', tema: 'arstid', papper: 'a4', namn: true, temadagar: true, manen: true, hal: true, manader: true, arsoversikt: true, forsatt: true, anteck: false, los: 'tradgard', blad: 2, sidor: {}, utan: [] };
    ['tema', 'papper', 'namn', 'temadagar', 'manen', 'hal', 'manader', 'arsoversikt', 'forsatt', 'anteck', 'los', 'blad'].forEach(function (k) { if (typeof s[k] === typeof v[k]) v[k] = s[k]; });
    Object.keys(s.sidor || {}).forEach(function (k) { if (/^([lmev]s\d*|t\d+|as|ta|tl|fs)$/.test(k) && typeof s.sidor[k] === 'string') v.sidor[k] = s.sidor[k]; });
    if (Array.isArray(s.utan)) v.utan = s.utan.map(String);   // födelsedagar och högtidsdagar som inte ska med: bara deras id sparas här
    if (!PAPPER.some(function (p) { return p[0] === v.papper; })) v.papper = 'a4';
    v.fran = v.ar + '-' + tva(v.man) + '-01'; v.till = slut(v.ar, v.man);
    return v;
  }
  function spara() { try { localStorage.setItem(NYCKEL, JSON.stringify({ tema: val.tema, papper: val.papper, namn: val.namn, temadagar: val.temadagar, manen: val.manen, hal: val.hal, manader: val.manader, arsoversikt: val.arsoversikt, forsatt: val.forsatt, anteck: val.anteck, los: val.los, blad: val.blad, sidor: val.sidor, utan: val.utan })); } catch (e) { /* fullt */ } }
  /** Tiden man valt ligger kvar när man kommer tillbaka från utskriften. */
  function minnsTid(v) { try { var t = JSON.parse(sessionStorage.getItem(TID)); if (Array.isArray(t) && /^(manad|ar|eget)$/.test(t[0]) && +t[1] >= 1 && +t[1] <= 12 && +t[2] > 2000) { v.tid = t[0]; v.man = +t[1]; v.ar = +t[2]; v.fran = String(t[3] || ''); v.till = String(t[4] || ''); if (t[5] === 'mod' && +t[6] && +t[7]) { visa = 'mod'; mod = { ar: +t[6], man: +t[7] }; } } } catch (e) { /* trasigt */ } return v; }
  function slut(ar, man) { return ar + '-' + tva(man) + '-' + tva(new Date(ar, man, 0).getDate()); }
  function bild() { try { return localStorage.getItem(BILD); } catch (e) { return null; } }
  function tider() {
    if (val.tid === 'manad') return [val.ar + '-' + tva(val.man) + '-01', slut(val.ar, val.man)];
    if (val.tid === 'ar') return [val.ar + '-01-01', val.ar + '-12-31'];
    return [val.fran, val.till];
  }
  function fel() {
    var t = tider(), a = Bujo.tid(t[0]), b = Bujo.tid(t[1]);
    return a === null || b === null ? 'Välj båda datumen.' : b < a ? 'Slutdatumet ligger före startdatumet.' : b - a > 800 * 864e5 ? 'Välj högst två år åt gången.' : '';
  }
  /** Året för årsöversikten: det man valt, eller året där det egna intervallet börjar. */
  function aret() { return visa === 'mod' ? mod.ar : +tider()[0].slice(0, 4) || val.ar; }
  /** bara: 'ar' = årsöversikten för sig, alltid ett helt kalenderår. 'losa' = lösa sidor, månaden avgör bara bilden överst. */
  function fraga(bara) {
    var egna = bara === 'mod'; if (egna) bara = 'ar';
    var t = bara === 'ar' ? [aret() + '-01-01', aret() + '-12-31'] : tider(), q = new URLSearchParams({ fran: t[0], till: t[1], tema: val.tema, papper: val.papper });
    KRYSS.forEach(function (k) { if (!val[k[0]]) q.set(k[0], '0'); });
    Object.keys(val.sidor).forEach(function (k) { q.set(k, val.sidor[k]); });
    if (bara === 'losa') { q.set('los', val.los); q.set('blad', val.blad); } else (dagar || []).forEach(function (f) { if (val.utan.indexOf(f.id) < 0) q.append(f.motiv ? 'hogtid' : 'fest', (f.motiv ? f.motiv + '-' : '') + f.man + '-' + f.d + '-' + (f.ar || '') + '-' + f.namn); });
    if (egna) { q.set('as', 'tider'); q.set('arbetstid', HubBujotid.text(mod.ar)); }
    if (bara) q.set('bara', bara);
    return q.toString();
  }
  function iAppen() { return document.documentElement.classList.contains('appen') || /SaviddenApp\//.test(navigator.userAgent); }

  /* ---------- Kortet ---------- */
  function valjare(poster, nu, namn, fn) {
    var s = el('select'); s.setAttribute('aria-label', namn);
    var grupper = {};   // tredje fältet: rubriken posten hör till i listan
    poster.forEach(function (p) {
      var o = el('option', null, p[1]), g = p[2] && (grupper[p[2]] || (grupper[p[2]] = s.appendChild(el('optgroup')))); o.value = p[0];
      if (g) g.label = p[2]; (g || s).appendChild(o);
    });
    s.value = String(nu); s.addEventListener('change', function () { fn(s.value); andrad(); });
    return s;
  }
  function datum(k, namn) {
    var l = el('label', 'jg-datum', namn), f = el('input'); f.type = 'date'; f.value = val[k]; f.min = '2020-01-01'; f.max = '2099-12-31';
    f.addEventListener('change', function () { val[k] = f.value; andrad(); }); l.appendChild(f); return l;
  }
  function ritaTid() {
    var ar = [], nu = new Date().getFullYear(); for (var i = nu - 1; i <= nu + 5; i++) ar.push([i, String(i)]);
    delar.lagen.replaceChildren.apply(delar.lagen, [['manad', 'En månad'], ['ar', 'Hela året'], ['eget', 'Eget']].map(function (x) {
      var b = knapp(x[1], val.tid === x[0] ? 'active aktiv' : '', function () { if (x[0] === 'eget' && val.tid !== 'eget') { var t = tider(); val.fran = t[0]; val.till = t[1]; }
        var nu = new Date(); if (x[0] === 'ar' && val.ar === nu.getFullYear() && nu.getMonth() > 9) val.ar++;   // sent på året är det nästa år man vill ha
        val.tid = x[0]; ritaTid(); andrad(); });
      b.setAttribute('aria-pressed', String(val.tid === x[0])); return b;
    }));
    delar.tid.replaceChildren.apply(delar.tid, val.tid === 'eget' ? [datum('fran', 'Från och med'), datum('till', 'Till och med')] :
      (val.tid === 'manad' ? [valjare(Bujo.MAN.map(function (m, i) { return [i + 1, m]; }), val.man, 'Månad', function (v) { val.man = +v; })] : []).concat(valjare(ar, val.ar, 'År', function (v) { val.ar = +v; })));
  }
  /** Temat och vilken sorts sida som ligger var, för alla månader eller en i taget. En egen månad går före. */
  function ritaSidor(fokus) {
    var man = valjare([[0, 'Alla månader']].concat(Bujo.MAN.map(function (m, i) { return [i + 1, m + (val.sidor['t' + (i + 1)] || PLATSER.some(function (p) { return val.sidor[p[0] + (i + 1)]; }) ? ' (egen)' : '')]; })), galler, 'Gäller', function (v) { galler = +v; ritaSidor(); });
    delar.sidor.replaceChildren.apply(delar.sidor, [falt('Gäller', man), falt('Tema', temaval(galler))].concat(PLATSER.filter(function (p) { return !arsval(p[0]) || !galler && (p[0] === 'as' || val.forsatt); }).map(function (p) {
      var sorter = (p[0] === 'vs' ? Bujo.VECKOR : p[0] === 'as' ? Bujo.ARLAG : p[0] === 'fs' ? Bujo.FORSATT : Bujo.SORTER).filter(function (s) { return p[0] === 'vs' || arsval(p[0]) || Bujo.passar(s, p[0]); }).map(function (s) { return [s.id, s.namn, s.g]; }), k = p[0] + (galler || '');
      if (galler) sorter.unshift(['', 'Samma som alla månader']);
      var f = falt('', valjare(sorter, val.sidor[k] || (galler ? '' : Bujo.FORVAL[p[0]]), p[1], function (v) {
        if (v && !(!galler && v === Bujo.FORVAL[p[0]])) val.sidor[k] = v; else delete val.sidor[k];
        visa = uppslag(p[0]); ratt(p[0]); ritaVisa(); ritaSidor(p[0]);
      }));
      f.prepend(sidnamn(p[0])); f.dataset.plats = p[0];
      f.querySelector('select').addEventListener('focus', function () { visaPlats(p[0]); });
      return f;
    }), sidtips()));
    if (fokus) { var q = delar.sidor.querySelector('[data-plats=' + fokus + '] select'); if (q) q.focus(); }
  }
  /** Samma nummer i menyn och på förhandsvisningen (Niklas 2026-12-29): 1 och 2 är veckans uppslag, 3 och 4 månadens, 5 årsöversikten och 6 dess försättssida. Skrivs aldrig ut. */
  function nummer(plats) { return PLATSER.map(function (p) { return p[0]; }).indexOf(plats) + 1; }
  function sidnamn(plats) { var r = el('span', 'jg-sidnamn'); r.append(el('b', 'jg-nr', nummer(plats)), PLATSER[nummer(plats) - 1][1]); return r; }
  function arsval(plats) { return plats === 'as' || plats === 'fs'; }
  function uppslag(plats) { return plats === 'ls' || plats === 'vs' ? 'vecka' : arsval(plats) ? 'ar' : 'manad'; }
  /** Bläddrar till försättssidan eller bort från den. Svarar om något ändrades. */
  function ratt(plats) { if (!arsval(plats) || (plats === 'fs') === (del_ < 0)) return false; del_ = plats === 'fs' ? -1 : 0; return true; }
  /** Visar uppslaget där sidan ligger och lyfter fram dess nummer. */
  function visaPlats(plats) {
    var v = uppslag(plats); vald = plats;
    if (ratt(plats) || v !== visa) { visa = v; andrad(); }
    ritaVisa();
  }
  function ritaNummer() {
    delar.nummer.replaceChildren.apply(delar.nummer, (visa === 'vecka' ? ['ls', 'vs'] : visa === 'losa' ? [] : visa === 'manad' ? ['es', 'ms'] : del_ < 0 ? ['fs'] : ['as']).map(function (plats, i) {
      var b = knapp(String(nummer(plats)), 'jg-nr jg-nr-stor' + (i || plats === 'fs' ? ' hoger' : '') + (vald === plats ? ' vald' : ''), function () {
        var a = delar.host.querySelector('[data-avd=sidor]'), q = delar.sidor.querySelector('[data-plats=' + plats + '] select');
        a.open = true; q.focus(); q.scrollIntoView({ block: 'nearest' });
      });
      b.title = PLATSER[nummer(plats) - 1][1]; b.setAttribute('aria-label', 'Sida ' + nummer(plats) + ', ' + b.title + '. Gå till valet i menyn'); return b;
    }));
    delar.sidor.querySelectorAll('[data-plats]').forEach(function (f) { f.querySelector('.jg-nr').classList.toggle('vald', f.dataset.plats === vald); });
  }
  /** Korta råd när ett val påverkar ett annat. */
  function sidtips() {
    function valt(p) { return val.sidor[p + (galler || '')] || val.sidor[p] || Bujo.FORVAL[p]; }
    var ut = [];
    if (valt('vs') === 'uppslag') ut.push('Veckan tar båda sidorna, så listan bredvid skrivs inte ut.');
    if (['ls', 'ms', 'es'].some(function (p) { return valt(p) === 'brollop'; })) ut.push('Nedräkningen går till bröllopet du lagt in under Högtidsdagar, med årtal. Finns inget blir det tomma rader att fylla i.');
    return ut.map(function (t) { return el('p', 'muted small', t); });
  }
  /* ---------- Födelsedagar och högtidsdagar: ligger privat i hubben (backend Dagar.js), aldrig i koden eller i webbläsarens lager ---------- */
  function dagAnrop(p, klar) {
    if (hamtar || !C) return;
    hamtar = true;
    C.api('hubbDagar', p).then(function (d) { dagar = d.dagar || []; kanHogtid = !!d.hogtid; kanDela = !!d.dela; dagfel = ''; hamtar = false; if (klar) klar(); ritaDagar(); andrad(); if (p.gor !== 'las' && window.HubBujobok) HubBujobok.nyaDagar(); }, function (e) {
      hamtar = false; dagfel = /Okänd|unknown/i.test(e.message) ? 'Dagarna kommer om några minuter, hubben uppdateras.' : e.message; ritaDagar();
    });
  }
  function nyttId() { var a = crypto.getRandomValues(new Uint8Array(8)), s = ''; a.forEach(function (x) { s += ('0' + x.toString(16)).slice(-2); }); return s; }
  function ritaDagar() { ritaLista(false); ritaLista(true); }
  function ritaLista(hogtid) {
    var h = hogtid ? delar.hogtid : delar.dagar; if (!h) return;
    var lista = (dagar || []).filter(function (f) { return !!f.motiv === hogtid; }), antal = hogtid ? delar.antalHogtid : delar.antalDagar;
    function rakna() { var med = lista.filter(function (f) { return val.utan.indexOf(f.id) < 0; }).length; antal.textContent = !lista.length ? '' : med === lista.length ? String(med) : med + ' av ' + lista.length; }
    function rad(f) {
      var r = el('div', 'jg-dag'), l = el('label'), c = el('input'), b = knapp('Ta bort', 'jg-bort', function () {
        if (b.dataset.saker) { dagAnrop({ gor: 'bort', id: f.id }); return; }
        b.dataset.saker = '1'; b.textContent = 'Tryck igen'; setTimeout(function () { delete b.dataset.saker; b.textContent = 'Ta bort'; }, 4000);
      });
      c.type = 'checkbox'; c.checked = val.utan.indexOf(f.id) < 0; b.setAttribute('aria-label', 'Ta bort ' + f.namn);
      c.addEventListener('change', function () { val.utan = val.utan.filter(function (x) { return x !== f.id; }); if (!c.checked) val.utan.push(f.id); rakna(); andrad(); });
      l.append(c, f.namn + ', ' + f.d + ' ' + Bujo.MAN[f.man - 1].toLowerCase() + (hogtid && f.ar ? ' ' + f.ar : '')); r.append(l);
      if (kanDela && f.min) r.append(delknapp(f)); r.append(b); return r;
    }
    var delade = lista.filter(function (f) { return f.delad !== false; }), mina = lista.filter(function (f) { return f.delad === false; });
    function grupp(namn, l) { return l.length ? (kanDela ? [el('h4', 'jg-delhuvud', namn)] : []).concat(l.map(rad)) : []; }
    h.replaceChildren.apply(h, grupp('Delade', delade).concat(grupp('Bara dina', mina), dagfel ? el('p', 'muted small', dagfel) : dagar ? [] : el('p', 'muted small', 'Hämtar dagarna …'),
      hogtid && dagar && !dagfel && !lista.length ? el('p', 'muted small', kanHogtid ? 'Till exempel dagen ni blev ihop eller bröllopsdagen.' : 'Högtidsdagarna kommer om några minuter, hubben uppdateras. Ladda om sidan då.') : []));
    rakna();
    if (hogtid) delar.nyHogtid.hidden = !kanHogtid || !kanDela; else delar.nyDag.hidden = !kanDela;   // en äldre backend skulle spara dagen som en födelsedag, eller dela den fast man inte valt det
  }
  /** Dela en dag eller ha den för sig själv (Niklas 2026-12-29). Att sluta dela tar bort den för de andra, så då trycker man två gånger. */
  function delknapp(f) {
    var b = knapp(f.delad ? 'Sluta dela' : 'Dela', 'jg-bort jg-dela', function () {
      if (!f.delad || b.dataset.saker) { dagAnrop({ gor: 'dela', id: f.id, dela: !f.delad }); return; }
      b.dataset.saker = '1'; b.textContent = 'Tryck igen'; setTimeout(function () { delete b.dataset.saker; b.textContent = 'Sluta dela'; }, 4000);
    });
    b.setAttribute('aria-label', (f.delad ? 'Sluta dela ' : 'Dela ') + f.namn); return b;
  }
  function dagform(hogtid) {
    var f = el('form', 'jg-ny'), namn = el('input'), d = el('input'), ar = el('input'), m = el('select'), motiv = null, arText = hogtid ? 'Vilket år, även framåt (valfritt)' : 'Födelseår (valfritt)';
    namn.maxLength = 30; namn.placeholder = hogtid ? 'Vad ni firar, till exempel Blev ihop' : 'Namn'; namn.required = true; namn.setAttribute('aria-label', hogtid ? 'Vad ni firar' : 'Namn'); namn.autocomplete = 'off';
    d.type = 'number'; d.min = 1; d.max = 31; d.required = true; d.placeholder = 'Dag'; d.setAttribute('aria-label', 'Dag');
    ar.type = 'number'; ar.min = 1900; ar.max = new Date().getFullYear() + (hogtid ? 20 : 0);   // högtidsdagar får ligga framåt
    ar.placeholder = arText; ar.setAttribute('aria-label', arText);
    m.setAttribute('aria-label', 'Månad'); Bujo.MAN.forEach(function (x, i) { var o = el('option', null, x); o.value = i + 1; m.appendChild(o); });
    var b = el('button', 'rc-knapp', 'Lägg till'); b.type = 'submit';
    d.inputMode = ar.inputMode = 'numeric'; namn.enterKeyHint = d.enterKeyHint = 'next'; namn.autocapitalize = 'words';
    f.append(namn, d, m, ar);
    if (hogtid) {
      motiv = el('select'); motiv.setAttribute('aria-label', 'Motiv');
      Object.keys(Bujo.MOTIV).forEach(function (k) { if (k === 'fest') return; var o = el('option', null, 'Motiv: ' + Bujo.MOTIV[k].namn.toLowerCase()); o.value = k; motiv.appendChild(o); });
      f.append(motiv);
    }
    var dl = el('label', 'jg-delval'), dc = el('input'); dc.type = 'checkbox'; dl.append(dc, 'Dela dagen. Utan bock är det bara du som ser den.');
    f.append(dl, b);
    f.addEventListener('submit', function (e) {
      e.preventDefault();
      var p = { gor: 'ny', id: nyttId(), namn: namn.value, man: +m.value, d: +d.value, ar: ar.value ? +ar.value : null, dela: dc.checked };
      if (motiv) p.motiv = motiv.value;
      dagAnrop(p, function () { f.reset(); });
    });
    var ruta = el('details', 'jg-lagg'); ruta.append(el('summary', null, hogtid ? 'Lägg till en högtidsdag' : 'Lägg till en födelsedag'), f); return ruta;
  }
  /** En avdelning som går att fälla ihop när man är klar med den (Niklas 2026-12-29). Vilka som är ihopfällda minns webbläsaren. */
  function mobil() { return document.documentElement.dataset.mode === 'mobile'; }
  function doldaNyckel() { return DOLDA + (mobil() ? ':mobil' : ''); }
  /** I mobilen är allt ihopfällt från början, så att vägen från tid till utskrift ryms på en skärm eller två. */
  function dolda() { try { var l = JSON.parse(localStorage.getItem(doldaNyckel())); if (Array.isArray(l)) return l; } catch (e) { /* trasigt */ } return mobil() ? ['med', 'fodelse', 'hogtid', 'sidor', 'gor', 'teman'] : []; }
  function avdelning(id, namn, barn, antal) {
    var a = el('details', 'jg-avd'), s = el('summary'), h = el('h3', null, namn); s.append(h); if (antal) s.append(antal);
    a.dataset.avd = id; a.open = dolda().indexOf(id) < 0; a.append(s); a.append.apply(a, barn);
    a.addEventListener('toggle', function () {
      var l = dolda().filter(function (x) { return x !== id; }); if (!a.open) l.push(id);
      try { localStorage.setItem(doldaNyckel(), JSON.stringify(l)); } catch (e) { /* fullt */ }
    });
    return a;
  }
  function falt(namn, inne) { var l = el('label', 'jg-datum', namn); l.appendChild(inne); return l; }
  function ritaVisa() {
    delar.visa.replaceChildren.apply(delar.visa, [['vecka', 'Vecka'], ['manad', 'Månad'], ['ar', 'Årsöversikt'], ['mod', 'Modifierad årsöversikt'], ['losa', 'Lösa sidor']].map(function (x) {
      var b = knapp(x[1], visa === x[0] ? 'active aktiv' : '', function () { visa = x[0]; vald = ''; if (visa === 'mod') { ritaMod(true); del_ = mod.man > 6 ? 1 : 0; } ritaVisa(); andrad(); }); b.setAttribute('aria-pressed', String(visa === x[0])); return b;
    }));
    delar.halvar.hidden = !egen(); delar.host.classList.toggle('jg-mod', visa === 'mod');
    if (visa === 'losa') { ritaLosa(); ritaTemaval(); ritaNummer(); return; }
    // Årsöversikten: ett uppslag i taget, och en egen utskrift
    var L = Bujo.arlag(arval()), st = 24 / L.sidor, delval = el('div', 'seg' + (L.sidor > 6 ? ' jg-manga' : '')), bitar = val.forsatt ? [[-1, 'Försättssida']] : [];
    for (var i = 0; i < L.sidor / 2; i++) bitar.push([i, L.sidor > 6 ? Bujo.MAN[i * st].slice(0, 3) + ' och ' + Bujo.MAN[i * st + 1].slice(0, 3).toLowerCase() : L.sidor > 2 ? Bujo.MAN[i * st] + ' till ' + Bujo.MAN[(i + 1) * st - 1].toLowerCase() : 'Hela året']);
    if (del_ >= L.sidor / 2 || del_ < 0 && !val.forsatt) del_ = 0;
    bitar.forEach(function (x) { var b = knapp(x[1], del_ === x[0] ? 'active aktiv' : '', function () { del_ = x[0]; vald = ''; ritaVisa(); andrad(); }); b.setAttribute('aria-pressed', String(del_ === x[0])); delval.appendChild(b); });
    delar.halvar.replaceChildren.apply(delar.halvar, (bitar.length > 1 ? [delval] : []).concat(knapp(visa === 'mod' ? 'Skriv ut' : 'Skriv ut årsöversikten', 'rc-knapp rc-prim jg-arsknapp', function () { skriv(visa); })));
    ritaTemaval();
    ritaNummer();
  }
  /** Det man tittar på som har en egen utskrift, eller tomt. */
  /** Modifierad årsöversikt (Niklas 2027-01-02): layouten med tider och summa, ifylld med egna tider (bujotid.js). Har egen månad och eget år i menyn. */
  function arval() { return visa === 'mod' ? Object.assign({}, val, { sidor: Object.assign({}, val.sidor, { as: 'tider' }) }) : val; }
  function ritaMod(om) {
    // Vilket år som helst (Niklas 2027-01-02), varje år har sina egna tider
    var i = el('input', 'bt-ar'); i.type = 'text'; i.inputMode = 'numeric'; i.maxLength = 4; i.value = mod.ar; i.setAttribute('aria-label', 'År att fylla i');
    function byt(y) { if (!(y >= 1950 && y <= 2100)) { i.value = mod.ar; return; } if (y === mod.ar) return; mod.ar = y; ritaMod(); andrad(); }
    function steg(t, namn, n) { var b = knapp(t, 'rc-knapp bt-steg', function () { byt(mod.ar + n); var k = delar.modval.querySelector('[aria-label="' + namn + '"]'); if (k) k.focus(); }); b.setAttribute('aria-label', namn); return b; }
    i.addEventListener('focus', function () { i.select(); }); i.addEventListener('change', function () { byt(+i.value); }); i.addEventListener('keydown', function (e) { if (e.key === 'Enter') i.blur(); });
    var ar = el('div', 'bt-arval'); ar.append(steg('‹', 'Året före', -1), i, steg('›', 'Året efter', 1));
    delar.modval.replaceChildren(valjare(Bujo.MAN.map(function (m, k) { return [k + 1, m]; }), mod.man, 'Månad att fylla i', function (v) { mod.man = +v; if (del_ >= 0) del_ = mod.man > 6 ? 1 : 0; ritaVisa(); ritaMod(); }), ar);
    HubBujotid.visa(C, delar.modlista, mod.ar, mod.man, function () { if (visa === 'mod') andrad(); }, om);
  }
  function egen() { return visa === 'ar' || visa === 'mod' || visa === 'losa' ? visa : ''; }
  /** Lösa sidor (Niklas 2026-12-29): en sort för sig, samma sida på båda sidor av bladet. */
  function ritaLosa() {
    var antal = []; for (var i = 1; i <= 20; i++) antal.push([i, i + ' blad']);
    val.los = Bujo.lossort(val).id;
    delar.halvar.replaceChildren(falt('Sida', valjare(Bujo.losa().map(function (s) { return [s.id, s.namn, s.g]; }), val.los, 'Lös sida', function (v) { val.los = v; })),
      falt('Antal', valjare(antal, val.blad, 'Antal blad', function (v) { val.blad = +v; })), knapp('Skriv ut lösa sidor', 'rc-knapp rc-prim jg-arsknapp', function () { skriv('losa'); }),
      el('p', 'muted small jg-lostips', 'Hör inte till någon vecka eller månad. På dubbelsidigt papper blir det samma sida på båda sidor av bladet.'));
  }
  /** Droplistan med teman: ovanför sidorna och i sidomenyn (man = 0, gäller alla månader) eller för en månad. */
  function temaval(man) {
    var l = [['arstid', 'Byter varje månad']].concat(Bujo.TEMAN.map(function (t) { return [t.id, t.namn]; })), k = 't' + man;
    if (bild()) l.push(['egen', 'Egen bild']);
    if (man) l.unshift(['', 'Samma som alla månader']);
    return valjare(l, man ? val.sidor[k] || '' : val.tema, man ? 'Tema för månaden' : 'Tema', function (v) {
      if (!man) val.tema = v; else if (v) val.sidor[k] = v; else delete val.sidor[k];
      ritaTemaval(); ritaSidor();
    });
  }
  /** Årsöversikten (ta) och de lösa sidorna (tl) har en egen bild överst (Niklas 2026-12-29). */
  function artema() {
    var l = [['', 'Samma som resten'], ['arstid', 'Byter med årstiden']].concat(Bujo.TEMAN.map(function (t) { return [t.id, t.namn]; })); if (bild()) l.push(['egen', 'Egen bild']);
    var k = visa === 'losa' ? 'tl' : 'ta';
    return valjare(l, val.sidor[k] || '', k === 'tl' ? 'De lösa sidornas bild' : 'Årsöversiktens bild', function (v) { if (v) val.sidor[k] = v; else delete val.sidor[k]; });
  }
  function ritaTemaval() { var l = el('label', 'jg-temaval', egen() ? 'Bild överst' : 'Tema'); l.appendChild(egen() ? artema() : temaval(0)); delar.temaval.replaceChildren(l); }
  /** Bilderna under sidorna är bara till för att titta på (Niklas 2026-12-29). */
  function temabild(namn, prov) {
    var b = el('div', 'jg-tema'), ruta = el('span', 'jg-prov'); prov(ruta);
    b.append(ruta, el('span', 'jg-namn', namn)); return b;
  }
  function ritaTeman() {
    var b = bild(), alla = Bujo.TEMAN.map(function (t) { return temabild(t.namn, function (r) { r.innerHTML = Bujo.prov(t.id); }); });
    if (b) alla.push(temabild('Egen bild', function (r) { var i = el('img'); i.src = b; i.alt = ''; r.appendChild(i); }));
    delar.teman.replaceChildren.apply(delar.teman, alla);
    delar.valjBild.textContent = b ? 'Byt egen bild' : 'Välj egen bild';
    delar.taBort.hidden = !b;
    ritaTemaval(); ritaSidor();
  }
  /** Bilden beskärs till listens form och krymps, så att den ryms i webbläsarens lager. Den lämnar aldrig enheten. */
  function lasBild(fil) {
    var url = new FileReader(); delar.fel.textContent = '';
    url.onerror = trasig;
    url.onload = function () {
      var i = new Image(); i.onerror = trasig;
      i.onload = function () {
        var c = document.createElement('canvas'), W = 1536, H = 180, s = Math.max(W / i.naturalWidth, H / i.naturalHeight), x = c.getContext('2d');
        c.width = W; c.height = H; x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
        x.drawImage(i, (W - i.naturalWidth * s) / 2, (H - i.naturalHeight * s) / 2, i.naturalWidth * s, i.naturalHeight * s);
        try { localStorage.setItem(BILD, c.toDataURL('image/jpeg', .86)); } catch (e) { delar.fel.textContent = 'Bilden fick inte plats i webbläsaren.'; return; }
        val.tema = 'egen'; ritaTeman(); andrad();
      };
      i.src = url.result;
    };
    function trasig() { delar.fel.textContent = 'Bilden gick inte att läsa. Prova en JPG eller PNG.'; }
    url.readAsDataURL(fil);
  }

  /** Den stora knappen: i mobilen skriver den ut det man tittar på, på datorn alltid den valda tiden. Stegen gäller alltid det man tittar på. */
  function ritaKnapp(antal) {
    var v = egen(), e = (mobil() || visa === 'mod') && v, S = v && (v === 'losa' ? Bujo.steg(val.papper, val.blad * 2, 'losa') : Bujo.steg(val.papper, Bujo.arsplan(aret(), arval()).length, true, !val.forsatt && !val.anteck));
    delar.skriv.textContent = e === 'losa' ? 'Skriv ut lösa sidor' : e === 'mod' ? 'Skriv ut tiderna' : e ? 'Skriv ut årsöversikten' : 'Skriv ut'; if (e) antal = (e === 'losa' ? val.blad + ' blad, ' : aret() + ', ') + S.ark + (val.papper === 'a5' ? ' A5-ark' : ' A4-ark');
    delar.skriv.dataset.antal = delar.antal.textContent = antal; return S;
  }
  function andrad() {
    spara();
    var f = visa === 'mod' ? '' : fel(), t = visa === 'mod' ? [mod.ar + '-01-01', mod.ar + '-12-31'] : tider(); delar.fel.textContent = f; delar.skriv.disabled = !!f;
    if (f) { ritaKnapp(''); return; }
    var v = Bujo.veckor(Bujo.tid(t[0]), Bujo.tid(t[1])).length, P = Bujo.plan({ fran: Bujo.tid(t[0]), till: Bujo.tid(t[1]), manader: val.manader, arsoversikt: val.arsoversikt }), S = Bujo.steg(val.papper, P.length, false, (P[0][0] === 'tom' || P[0][0] === 'fs' && !val.forsatt) && !val.anteck);
    // Fel år ser nästan likadant ut på sidorna, så säg till när det mesta av tiden redan har varit
    var a = Bujo.tid(t[0]), b = Bujo.tid(t[1]); if (visa !== 'mod' && Date.now() > (a + b) / 2 + 864e5) delar.fel.textContent = 'Obs, det mesta av tiden du valt har redan varit (' + t[0].slice(0, 4) + '). Kontrollera året.';
    S = ritaKnapp(v + (v === 1 ? ' vecka, ' : ' veckor, ') + S.ark + (val.papper === 'a5' ? ' A5-ark' : ' A4-ark')) || S;
    if (mobil()) S = Bujo.mobilsteg(S);
    delar.steg.replaceChildren.apply(delar.steg, S.steg.map(function (x) { return el('li', null, x); }));
    delar.hur.textContent = S.info; delar.hur.hidden = !S.info;
    delar.halad.hidden = !S.halad; delar.halad.replaceChildren.apply(delar.halad, S.halad ? [el('h4', null, S.halrubrik), el('ul', 'jg-steg')] : []);
    (S.halad || []).forEach(function (x) { delar.halad.lastChild.appendChild(el('li', null, x)); });
    var w = ram.contentWindow;
    if (w && w.Utskrift) w.Utskrift.forhand(fraga(egen()) + '&visa=' + (visa === 'mod' ? 'ar' : visa) + (visa === 'ar' || visa === 'mod' ? (del_ < 0 ? '&fsida=1' : '&del=' + del_) : '') + (galler ? '&visaman=' + galler : ''));
  }
  function skriv(bara) {
    // I appen lämnar man sidan: det som nyss skrevs ska hinna sparas först
    if (bara === 'mod' && iAppen() && !HubBujotid.klar(function () { skriv(bara); })) return;
    var f = fraga(typeof bara === 'string' ? bara : ''), m = /SaviddenApp\/(\d+)/.exec(navigator.userAgent);
    try { sessionStorage.setItem(TID, JSON.stringify([val.tid, val.man, val.ar, val.fran, val.till, visa, mod.ar, mod.man])); } catch (e) { /* spärrat */ }
    // Appen skriver ut själv från version 7. Äldre appar lämnar över till webbläsaren.
    if (m && +m[1] >= 7) location.href = 'utskrift.html#' + f;
    else if (iAppen()) Bujo.utanfor(f, function (u) { location.href = u; });
    else window.open('utskrift.html#' + f, '_blank');
  }
  /** Tillbaka till det som gällde från början. Födelsedagarna, högtidsdagarna och den egna bilden ligger kvar, men bilden är inte vald. */
  function aterstall() {
    var b = delar.nollstall;
    if (!b.dataset.saker) { b.dataset.saker = '1'; b.textContent = 'Tryck igen för att återställa'; setTimeout(function () { delete b.dataset.saker; b.textContent = 'Återställ till standard'; }, 4000); return; }
    try { sessionStorage.removeItem(TID); localStorage.removeItem(NYCKEL); localStorage.removeItem(DOLDA); localStorage.removeItem(DOLDA + ':mobil'); } catch (e) { /* spärrat */ }
    val = las(); galler = 0; vald = ''; visa = 'vecka'; del_ = 0; bygg(delar.host);
  }
  function bygg(host) {
    ritat = true; delar.host = host; delar.nollstall = knapp('Återställ till standard', 'rc-knapp', aterstall);
    var vanster = el('div', 'jg-val'), hoger = el('div', 'jg-visa'), fil = el('input'); fil.type = 'file'; fil.accept = 'image/*'; fil.hidden = true;
    fil.addEventListener('change', function () { if (fil.files[0]) lasBild(fil.files[0]); fil.value = ''; });
    delar.lagen = el('div', 'seg'); delar.temaval = el('div'); delar.nummer = el('div'); delar.visa = el('div', 'seg'); delar.halvar = el('div', 'jg-halvar'); delar.sidor = el('div', 'jg-sidor'); delar.dagar = el('div', 'jg-kryss'); delar.hogtid = el('div', 'jg-kryss'); delar.nyHogtid = dagform(true); delar.nyDag = dagform(false); delar.antalDagar = el('span', 'muted small'); delar.antalHogtid = el('span', 'muted small'); delar.visa.setAttribute('role', 'group'); delar.visa.setAttribute('aria-label', 'Visa uppslag'); delar.tid = el('div', 'jg-tid'); delar.teman = el('div', 'jg-teman'); delar.fel = el('p', 'error jg-fel'); delar.fel.setAttribute('role', 'alert');
    delar.valjBild = knapp('', 'rc-knapp', function () { fil.click(); });
    delar.taBort = knapp('Ta bort egen bild', 'rc-knapp', function () { localStorage.removeItem(BILD); if (val.tema === 'egen') val.tema = 'arstid'; Object.keys(val.sidor).forEach(function (k) { if (k[0] === 't' && val.sidor[k] === 'egen') delete val.sidor[k]; }); ritaTeman(); andrad(); });
    delar.skriv = knapp('Skriv ut', 'rc-knapp rc-prim', function () { skriv(mobil() ? egen() : ''); }); delar.antal = el('span', 'muted small'); delar.hur = el('p', 'muted small'); delar.steg = el('ol', 'jg-steg'); delar.halad = el('div', 'jg-halad');
    var apv = /SaviddenApp\/(\d+)/.exec(navigator.userAgent), app = el('p', 'muted small jg-app', 'Sidorna öppnas i webbläsaren, där skriver du ut dem.'); app.hidden = !iAppen() || !!apv && +apv[1] >= 7;
    var kryss = el('div', 'jg-kryss');
    KRYSS.forEach(function (k) { var l = el('label'), c = el('input'); c.type = 'checkbox'; c.checked = val[k[0]]; c.addEventListener('change', function () { val[k[0]] = c.checked; if (k[0] === 'forsatt') { ritaVisa(); ritaSidor(); } andrad(); }); l.append(c, k[1]); kryss.appendChild(l); });
    var bilder = el('div', 'jg-rad'); bilder.append(delar.valjBild, delar.taBort, fil);
    var ut = el('div', 'jg-rad jg-ut'); ut.append(delar.skriv, delar.antal);
    var nar = el('div', 'jg-nar'), papper = el('div', 'jg-papper'); nar.append(el('h3', null, 'Tid'), delar.lagen, delar.tid);
    papper.append(el('h3', null, 'Papper'), valjare(PAPPER, val.papper, 'Papper', function (v) { val.papper = v; }));
    var modruta = el('div', 'jg-modruta'); delar.modval = el('div', 'jg-tid'); delar.modlista = el('div'); modruta.append(el('h3', null, localStorage.getItem('hub:jessi') === '1' ? 'Jessis tider' : 'Dina tider'), delar.modval, delar.modlista);
    vanster.append(modruta, nar, avdelning('med', 'Med på sidorna', [kryss]), avdelning('fodelse', 'Födelsedagar', [delar.dagar, delar.nyDag], delar.antalDagar),
      avdelning('hogtid', 'Högtidsdagar', [delar.hogtid, delar.nyHogtid], delar.antalHogtid), avdelning('sidor', 'Sidorna', [delar.sidor]), papper, delar.fel, ut, app, avdelning('gor', 'Så gör du', [delar.steg, delar.hur, delar.halad]), delar.nollstall);
    ram = el('iframe', 'jg-ram'); ram.title = 'Så ser ett uppslag ut'; ram.tabIndex = -1; ram.src = 'utskrift.html#forhand=1&' + fraga();
    ram.addEventListener('load', function () { andrad(); });
    var topp = el('div', 'jg-topp'); topp.append(delar.visa, delar.temaval, delar.halvar);
    var ramhall = el('div', 'jg-ramhall'); ramhall.append(ram, delar.nummer);
    // Mobilen: tryck på sidorna för att se dem i full bredd och svep mellan dem
    var rull = el('div', 'jg-rull'), stor = knapp('Visa större', 'rc-knapp jg-stor', function () { rull.classList.toggle('stor'); stor.textContent = rull.classList.contains('stor') ? 'Visa hela uppslaget' : 'Visa större'; }); rull.append(ramhall);
    ramhall.addEventListener('click', function (e) { if (mobil() && !e.target.closest('button')) stor.click(); });
    var fast = el('div', 'jg-fast'), nere = el('div', 'jg-nere'); fast.append(topp, rull, stor); hoger.append(fast);
    nere.append(avdelning('teman', 'Så ser temana ut', [delar.teman, bilder]));
    host.replaceChildren(vanster, hoger, nere);
    // Medan man väljer sidor följer förhandsvisningen med högst upp i mobilen, annars inte
    delar.sidor.addEventListener('focusin', function () { host.style.setProperty('--jg-topp', 8 - rull.offsetTop + fast.offsetTop + 'px'); host.classList.add('valjer'); });
    if (window.IntersectionObserver) new IntersectionObserver(function (p) { if (!p[p.length - 1].isIntersecting) host.classList.remove('valjer'); }, { rootMargin: '-250px 0px 0px 0px' }).observe(delar.sidor);
    delar.sidor.addEventListener('focusout', function (e) { if (e.relatedTarget && !delar.sidor.contains(e.relatedTarget)) host.classList.remove('valjer'); });
    vanster.addEventListener('focusin', function (e) { if (!delar.sidor.contains(e.target)) host.classList.remove('valjer'); });
    ritaDagar(); dagAnrop({ gor: 'las' }); ritaTid(); ritaTeman(); if (visa === 'mod') ritaMod(true); ritaVisa(); andrad();
  }

  window.HubJessi = {
    /** En dag har lagts till med pluset i boken. */
    nyaDagar: function (d) { if (!dagar) return; dagar = d.dagar || []; if (ritat) { ritaDagar(); andrad(); } },
    /** Utloggad: namnen ska inte ligga kvar på sidan. */
    glom: function () { dagar = null; kanHogtid = kanDela = false; dagfel = ''; HubBujotid.glom(); visa = 'vecka'; try { sessionStorage.removeItem(TID); } catch (e) { /* spärrat */ } ritat = false; ram = null; delar = {}; var h = document.querySelector('.jg'); if (h) h.replaceChildren(); },
    render: function (core) {
    C = core;
    var k = window.HubKort && HubKort.visad('bujo', 'utskrifter'), host = k && k.querySelector('.jg');
    if (host && !ritat) { val = minnsTid(las()); bygg(host); }
  } };
})();
