/* Sidan som skrivs ut, och förhandsvisningen i kortet Utskrifter (jessi.js). Valen står efter # i adressen, en egen bild i webbläsarens lager.
 * Dubbelsidigt: bladets framsida är veckan, baksidan listan till veckan efter, så att lista och vecka möts när pärmen är uppslagen
 * (Niklas 2026-12-29). På A4 ligger två blad bredvid varandra. Arket vänds längs kortsidan, därför byter bladen plats på baksidan. */
(function () {
  'use strict';
  var q = new URLSearchParams(location.hash.slice(1)), arken = document.getElementById('arken');

  function val(q) {
    var o = { fran: Bujo.tid(q.get('fran')), till: Bujo.tid(q.get('till')), tema: q.get('tema') || 'arstid', papper: q.get('papper') || 'a4', bild: null };
    ['namn', 'temadagar', 'manen', 'hal', 'manader', 'arsoversikt', 'forsatt', 'anteck'].forEach(function (k) { o[k] = q.get(k) !== '0'; });
    // Födelsedagar: fest=månad-dag-födelseår-namn, en per person. Högtidsdagar: hogtid=motiv-månad-dag-år-namn. Efter # i adressen, så de lämnar aldrig webbläsaren.
    o.fest = q.getAll('fest').slice(0, 60).map(function (f) { var a = /^(\d{1,2})-(\d{1,2})-(\d{4})?-(.{1,30})$/.exec(f); return a && { man: +a[1], d: +a[2], ar: +a[3] || null, namn: a[4], m: 'fest' }; }).concat(
      q.getAll('hogtid').slice(0, 60).map(function (f) { var a = /^([a-z]+)-(\d{1,2})-(\d{1,2})-(\d{4})?-(.{1,30})$/.exec(f); return a && Bujo.MOTIV.hasOwnProperty(a[1]) && { man: +a[2], d: +a[3], ar: +a[4] || null, namn: a[5], m: a[1] }; })).filter(Boolean);
    o.los = q.get('los') || ''; o.blad = Math.max(1, Math.min(20, +q.get('blad') || 1));   // lösa sidor
    if (q.has('arbetstid')) { o.tider = {}; q.get('arbetstid').split('.').slice(0, 366).forEach(function (t) { var a = /^(\d\d)(\d\d)-(\d\d)(\d\d)-(\d\d)(\d\d)$/.exec(t); if (a) o.tider[q.get('fran').slice(0, 4) + '-' + a[1] + '-' + a[2]] = [a[3] + ':' + a[4], a[5] + ':' + a[6]]; }); }   // modifierad årsöversikt, bara efter # i adressen
    o.sidor = {}; q.forEach(function (v, k) { if (/^([lmev]s(1[0-2]|[1-9])?|t(1[0-2]|[1-9])|as|ta|tl|fs)$/.test(k)) o.sidor[k] = v; });
    var egna = Object.keys(o.sidor).filter(function (k) { return k[0] === 't' && o.sidor[k] === 'egen'; });   // t1 till t12: eget tema för en månad
    if (o.sidor.ta === 'egen' && egna.indexOf('ta') < 0) egna.push('ta');
    if (o.tema === 'egen' || egna.length) { o.bild = q.get('bild'); if (!o.bild) try { o.bild = localStorage.getItem('hub:bujo:bild'); } catch (e) { /* spärrat */ } if (!/^data:image\/jpeg;base64,[\w+/=]+$/.test(o.bild || '')) { o.bild = null; if (o.tema === 'egen') o.tema = 'arstid'; egna.forEach(function (k) { delete o.sidor[k]; }); } }
    return o;
  }
  /** Arken i utskriftsordning: varje ark är de sidor (nummer i sidor) som ligger från vänster till höger. null = tom halva. */
  function ordna(antal, papper, utanKant) {   // utanKant: första och sista sidan är tomma, så enkelsidigt behövs inte det arket
    var ut = [], i;
    if (papper === 'a5') { for (i = 0; i < antal; i++) ut.push([i]); return ut; }
    if (papper === 'enkel') { ut.push([antal - 1, 0]); if (utanKant) ut.pop(); for (i = 1; i < antal - 1; i += 2) ut.push([i, i + 1]); return ut; }
    // Blad i och blad i + halva på samma ark: klipp hela bunten på en gång och lägg den vänstra högen på den högra
    var blad = antal / 2, halva = Math.ceil(blad / 2);
    function sida(b, bak) { return b < blad ? b * 2 + bak : null; }
    for (i = 0; i < halva; i++) ut.push([sida(i, 0), sida(i + halva, 0)], [sida(i + halva, 1), sida(i, 1)]);
    return ut;
  }
  function rita(ark, sidor, o) {
    arken.innerHTML = Bujo.motiv(Object.keys(o.sidor).some(function (k) { return k[0] === 't'; }) ? '' : o.tema) + ark.map(function (a) {   // bara egna, renade texter: se esc() i bujo.js
      return '<section class="ark">' + a.map(function (i) { return '<div class="halva">' + (i === null ? '' : sidor[i]) + '</div>'; }).join('') + '</section>';
    }).join('');
  }

  window.Utskrift = { ordna: ordna, forhand: function (q) {
    q = new URLSearchParams(q); var o = val(q); if (!o.fran || !o.till) return;
    // visa=manad: uppslaget med extrasidan och månadens sida. Annars en hel vecka, så att uppslaget visar den månad man valt.
    var m = +q.get('visaman') || 0, t0 = m ? Bujo.tid(Bujo.del(o.fran).ar + '-' + ('0' + m).slice(-2) + '-01') : o.fran, a = Bujo.del(t0), v = Bujo.veckor(t0, m ? t0 + 14 * 864e5 : o.till);
    rita([q.get('fsida') ? [null, 0] : [0, 1]], Bujo.sidor(o, q.get('visa') === 'losa' ? Bujo.losplan(1, a.man).reverse() : q.get('visa') === 'ar' ? Bujo.arsplan(Bujo.del(o.fran).ar, o).slice(q.get('fsida') ? 0 : 1 + 2 * (Math.min(+q.get('del') || 0, Bujo.arlag(o).sidor / 2 - 1))).slice(0, q.get('fsida') ? 1 : 2) : q.get('visa') === 'manad' ? [['es', [a.ar, a.man]], ['ms', [a.ar, a.man]]] : [['ls', v[1] || v[0]], ['vecka', v[1] || v[0]]]), o);
  } };

  if (q.get('forhand')) { document.documentElement.classList.add('forhand'); document.body.classList.add('forhand'); window.Utskrift.forhand(q); return; }
  var o = val(q);
  document.getElementById('rad').hidden = false;
  if (!o.fran || !o.till || o.till < o.fran || o.till - o.fran > 800 * 864e5) {
    document.getElementById('skriv').hidden = true;
    document.getElementById('hur').textContent = 'Datumen går inte att använda. Gå tillbaka till hubben och välj igen.';
    return;
  }
  document.body.classList.add(o.papper === 'a5' ? 'a5' : 'klipp');
  if (o.papper === 'a5') { var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'papper-a5.css?v=' + (/v=(\d+)/.exec(document.scripts[0].src) || [])[1]; document.head.appendChild(l); }
  var losa = q.get('bara') === 'losa', bara = q.get('bara') === 'ar', sidor = Bujo.sidor(o, losa ? Bujo.losplan(o.blad, Bujo.del(o.fran).man) : bara ? Bujo.arsplan(Bujo.del(o.fran).ar, o) : null), tom = !sidor[0] && !sidor[sidor.length - 1], ark = ordna(sidor.length, o.papper, tom);
  // En helt tom första sida hoppas över av en del skrivare, och då byter alla sidor efter den plats med varandra. En liten prick räcker för att den ska komma med.
  if (o.papper === 'a5' && !sidor[0]) sidor[0] = Bujo.prick();
  rita(ark, sidor, o);
  // I telefonen: arken i skärmens bredd, och i Savidden-appen från version 7 skriver appen ut själv (app/, Skarm.skrivUt)
  var app = /SaviddenApp\/(\d+)/.exec(navigator.userAgent), mobil = /Android|iPhone/.test(navigator.userAgent);
  function bredd() { var b = arken.firstElementChild && (o.papper === 'a5' ? 148 : 297) * 96 / 25.4, plats = document.documentElement.clientWidth - 20; document.body.style.setProperty('--skala', String(Math.min(1, plats / b))); }
  bredd(); window.addEventListener('resize', bredd);
  var S = Bujo.steg(o.papper, sidor.length, losa ? 'losa' : bara, tom), lista = document.getElementById('steg');
  if (mobil) S = Bujo.mobilsteg(S);
  S.steg.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; lista.appendChild(li); });
  document.getElementById('hur').textContent = S.info;
  if (S.halad) { document.getElementById('halad').hidden = false; document.getElementById('halrubrik').textContent = S.halrubrik; S.halad.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; document.getElementById('hallista').appendChild(li); }); }
  document.title = o.tider ? 'Tider ' + Bujo.del(o.fran).ar : losa ? Bujo.lossort(o).namn.split(',')[0] : bara ? 'Årsöversikt ' + Bujo.del(o.fran).ar : 'Bujosidor ' + q.get('fran') + ' till ' + q.get('till');
  document.getElementById('skriv').addEventListener('click', function () {
    if (app) location.href = 'savidden://skriv-ut?papper=' + o.papper + '&namn=' + encodeURIComponent(document.title); else window.print();
  });
  if (app) {
    window.HubAppen = { bak: function () { history.back(); return true; } };   // telefonens bakåtknapp
    document.getElementById('tillbaka').hidden = document.getElementById('webben').hidden = false;
    document.getElementById('tillbaka').addEventListener('click', function () { history.back(); });
    document.getElementById('webben').addEventListener('click', function () { Bujo.utanfor(location.hash.slice(1), function (u) { location.href = u; }); });
  }
  document.fonts.load('10px Allison').then(function () { return document.fonts.ready; }).then(function () { document.body.dataset.klar = '1'; });
})();
