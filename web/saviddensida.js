/* Sidan Savidden-appen, underflik i Mobilkontroll (Niklas 2026-12-29). Bara ägaren.
 *
 * Förhandsvisningen (appvisning.js) är arbetsytan: korten ställs i ordning där, och valen här (raden, startsidan, loggan, maskinerna)
 * skrivs direkt till sidan i ramen så att de syns. Inget når telefonerna förrän det skickas ut (backend/Layout.js, appSkicka och appNy).
 * Det färdiga paketet byggs av ramens egen layout.js, som känner appens kort. */
(function () {
  'use strict';
  var C = null, lage = null, synlig = false, upptagen = false, svar = '', fel = false, V = window.HubAppvisning;
  function $(id) { return document.getElementById(id); }
  function nod(tag, cls, barn) {
    var e = document.createElement(tag); if (cls) e.className = cls;
    [].concat(barn == null ? [] : barn).forEach(function (b) { if (b) e.append(b); });
    return e;
  }
  function knapp(text, cls, fn, namn) {
    var b = nod('button', 'knapp' + (cls ? ' ' + cls : ''), text); b.type = 'button';
    if (namn) { b.setAttribute('aria-label', namn); b.title = namn; }
    b.addEventListener('click', fn); return b;
  }
  function nar(iso) { return new Date(iso).toLocaleString('sv-SE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); }
  function text(e) { return /Okänd åtgärd/.test(e.message) ? 'Hubben håller på att uppdateras. Försök igen om en stund.' : e.message; }

  /* ---------- Baslayouten ---------- */
  function paket() {
    var w = V.app();
    if (!w) throw new Error('Förhandsvisningen är inte klar än, vänta några sekunder.');
    if (!V.vanlig()) throw new Error('Välj textstorleken Vanlig i förhandsvisningen först. Telefoner med större text räknar själva om korten.');
    return w.HubLayout.appPaket();
  }
  function gor(params, klart) {
    if (upptagen) return;
    upptagen = true; fel = false; svar = 'Vänta…'; ritaLayout();
    Promise.resolve().then(function () { return C.api('layout', params()); }).then(function (d) { lage = d; svar = klart; })
      .catch(function (e) { fel = true; svar = text(e); }).then(function () { upptagen = false; ritaLayout(); });
  }
  function ritaLayout() {
    var bekrafta = window.HubMobil.bekrafta;
    var knappar = [
      knapp('Skicka ut till alla…', 'prim', function () {
        bekrafta(this, 'Ja, skicka ut till alla', 'Ersätter korten i allas appar en gång, även dina. Går att ångra.', function () {
          gor(function () { return { gor: 'appSkicka', layout: paket() }; }, 'Utskickad. Varje telefon får den när appen öppnas, och nya installationer börjar med den.');
        });
      }),
      knapp('Bara för nya installationer…', '', function () {
        bekrafta(this, 'Ja, gör till standard', 'Telefoner som redan har appen ändras inte.', function () {
          gor(function () { return { gor: 'appNy', layout: paket() }; }, 'Sparad som standard för nya installationer.');
        });
      }),
      lage && lage.kanAngra ? knapp('Ångra utskicket…', '', function () {
        bekrafta(this, 'Ja, ångra utskicket', 'Alla får tillbaka korten de hade innan. Det de har ändrat sedan dess försvinner.', function () {
          gor(function () { return { gor: 'appAngra' }; }, 'Utskicket är ångrat. Förhandsvisningen är kvar som den är.');
        });
      }) : null
    ];
    knappar.forEach(function (b) { if (b) b.disabled = upptagen; });
    var not = nod('p', 'small ' + (fel ? 'error' : 'muted'), svar); not.setAttribute('role', 'status');
    $('sv-layout').replaceChildren(
      nod('p', 'muted small', 'Ställ i ordning korten i förhandsvisningen och skicka sedan ut dem. Efteråt kan var och en ändra sin egen app. Textstorlek och tema följer inte med.'),
      nod('div', 'sv-knappar', knappar), not,
      nod('p', 'muted small', !lage ? '' : [
        lage.utskickad ? 'Senast utskickad till alla ' + nar(lage.utskickad) + '.' : 'Inget är utskickat till alla än.',
        lage.standard ? 'Nya installationer får layouten från ' + nar(lage.standard) + '.' : 'Nya installationer får appens ursprungliga layout.'].join(' ')));
  }

  /* ---------- Inställningarna ---------- */
  var NAMN = { el: 'El', smart: 'Hemma', kameror: 'Annat', recept: 'Recept', jessi: 'Egna sidan', ekonomi: 'Ekonomi', launcher: 'Admin' };
  function andra(v, rita) { var w = V.app(); if (w) { w.HubAppen.sattVal(v); if (rita !== false) ritaVal(); } }
  function ritaVal() {
    var host = $('sv-val'), w = V.app();
    if (!w) { host.replaceChildren(nod('p', 'muted small', 'Hämtas när förhandsvisningen är klar …')); return; }
    if (host.contains(document.activeElement) && document.activeElement.matches('.sv-maskin input')) return;   // någon skriver
    var v = w.HubAppen.val(), fokus = host.contains(document.activeElement) && document.activeElement.getAttribute('aria-label');
    function kryss(namn, pa, av, fn, info) {
      var c = nod('input'); c.type = 'checkbox'; c.checked = pa; c.disabled = av; c.setAttribute('aria-label', namn);
      c.addEventListener('change', function () { fn(c.checked); });
      return nod('label', 'sv-kryss', [c, nod('span', null, [namn, info ? nod('span', 'muted small', ' ' + info) : null])]);
    }
    function flytta(i, d) { var f = v.rad.splice(i, 1)[0]; v.rad.splice(i + d, 0, f); andra(v); }
    var ordning = v.rad.concat(Object.keys(NAMN).filter(function (f) { return v.rad.indexOf(f) < 0; }));
    var rad = nod('div', 'sv-lista', ordning.map(function (f) {
      var i = v.rad.indexOf(f), pa = i >= 0, upp = pa && knapp('↑', '', function () { flytta(i, -1); }, 'Flytta ' + NAMN[f] + ' åt vänster'), ner = pa && knapp('↓', '', function () { flytta(i, 1); }, 'Flytta ' + NAMN[f] + ' åt höger');
      if (pa) { upp.disabled = !i; ner.disabled = i === v.rad.length - 1; }
      return nod('div', 'sv-post', [kryss(NAMN[f], pa, pa ? v.rad.length === 1 : v.rad.length >= 4, function (ja) {
        if (ja) v.rad.push(f); else v.rad.splice(i, 1);
        andra(v);
      }, f === 'launcher' ? 'bara hos dig, de andra får Ekonomi' : f === 'kameror' && v.rad.indexOf('jessi') < 0 ? 'Jessi får Jessis på den platsen' : f === 'jessi' ? 'heter Niklas hos dig och Jessis hos Jessi' : ''), upp, ner]);
    }));
    var start = nod('div', 'seg sv-start', [['now', 'Översikt']].concat(Object.keys(NAMN).map(function (f) { return [f, NAMN[f]]; })).map(function (x) {
      var b = nod('button', x[0] === v.start ? 'active' : '', x[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(x[0] === v.start)); b.setAttribute('aria-label', 'Börja på ' + x[1]);
      b.addEventListener('click', function () { v.start = x[0]; andra(v); });
      return b;
    }));
    start.setAttribute('role', 'group'); start.setAttribute('aria-label', 'Sidan som appen öppnar på');
    function falt(m, n, typ, etikett) {
      var i = nod('input'); i.type = typ; i.value = m[n]; i.required = true; i.setAttribute('aria-label', etikett);
      if (typ === 'number') { i.step = 'any'; i.min = n === 1 ? 0.1 : 0.25; i.max = n === 1 ? 200 : 24; } else i.maxLength = 24;
      i.addEventListener('change', function () { if (!i.checkValidity() || !i.value.trim()) { i.reportValidity(); return; } m[n] = typ === 'number' ? Number(i.value) : i.value.trim(); andra(v, false); });
      return i;
    }
    var maskiner = nod('div', 'sv-lista', [nod('div', 'sv-maskin muted small', [nod('span', null, 'Namn'), nod('span', null, 'kWh'), nod('span', null, 'Timmar'), nod('span')])].concat(v.maskiner.map(function (m, i) {
      return nod('div', 'sv-maskin', [falt(m, 0, 'text', 'Maskinens namn'), falt(m, 1, 'number', 'kWh för ' + m[0]), falt(m, 2, 'number', 'Timmar för ' + m[0]),
        knapp('×', '', function () { v.maskiner.splice(i, 1); andra(v); }, 'Ta bort ' + m[0])]);
    })));
    var ny = knapp('Lägg till maskin', '', function () { v.maskiner.push(['Ny maskin', 1, 1]); andra(v); }); ny.disabled = v.maskiner.length >= 8;
    function rub(t) { return nod('h3', 'adm-grupp sv-del', t); }
    host.replaceChildren(rub('Raden längst ner'), nod('p', 'muted small', 'Översikt ligger alltid först. Välj upp till fyra till, resten finns kvar i menyn.'), rad,
      rub('Appen öppnas på'), start, rub('Översikt'), kryss('Loggan med animation överst', v.logga, false, function (ja) { v.logga = ja; andra(v); }, 'annars rubriken Översikt'),
      rub('Bästa tid att köra'), nod('p', 'muted small', 'Maskinerna i kortet på fliken El, med vad en körning drar.'), maskiner, nod('div', 'sv-knappar', ny));
    if (fokus) { var e = Array.prototype.filter.call(host.querySelectorAll('[aria-label]'), function (x) { return x.getAttribute('aria-label') === fokus; })[0]; if (e) e.focus({ preventScroll: true }); }
  }

  /* ---------- Brandlarmet ---------- */
  function ritaBrand() {
    var b = lage && lage.brand, host = $('sv-brand');
    if (!b) { host.replaceChildren(nod('p', 'muted small', fel ? svar : 'Hämtar …')); return; }
    var vem = Object.keys(b.telefoner);
    host.replaceChildren(
      nod('p', null, !b.klart ? 'Firebase är inte inställt i hubben, så larmet kan inte skickas.' : vem.length ? 'På hos ' + vem.map(function (u) { return u.charAt(0).toUpperCase() + u.slice(1) + ' (' + b.telefoner[u] + (b.telefoner[u] === 1 ? ' telefon)' : ' telefoner)'); }).join(' och ') + '.' : 'Ingen telefon har brandlarmet på.'),
      nod('p', 'muted small', [b.senast ? 'Hubben läste ' + b.antal + (b.antal === 1 ? ' brandvarnare ' : ' brandvarnare ') + nar(b.senast) + '.' : '', 'Ett komplement till varnarna, aldrig en ersättning.'].filter(Boolean).join(' ')));
  }

  if (V) {
    V.ram.addEventListener('load', function () { if (synlig) ritaVal(); });
    V.ram.addEventListener('appvy-val', function () { if (synlig) ritaVal(); });
  }
  window.HubSavidden = {
    load: function (core) {
      C = core; synlig = true; svar = ''; fel = false;
      if (V) { ritaLayout(); ritaVal(); }
      ritaBrand();
      C.api('layout', { gor: 'appLage' }).then(function (d) { lage = d; }).catch(function (e) { fel = true; svar = text(e); }).then(function () { if (!synlig) return; if (V && !upptagen) ritaLayout(); ritaBrand(); });
      $('sv-tel-not').textContent = 'Hämtar enheterna …';
      window.HubMobil.appen(core).then(function () { $('sv-tel-not').textContent = ''; }, function (e) { $('sv-tel-not').textContent = e.message; });
    },
    stang: function (behall) { synlig = false; if (!behall) window.HubMobil.stang(); }
  };
})();
