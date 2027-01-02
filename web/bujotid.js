/* Modifierad årsöversikt i Bujjo utskrifter (Niklas 2027-01-02): egna tider för varje dag, och timmarna räknas ut med rasten avdragen (Bujo.arbetstid).
 *
 * Tiderna är privata. De sparas i den inloggades egen bok i hubben (backend/Bujon.js, filen ar-ÅÅÅÅ, nyckeln a:datum, värdet { f: från, t: till }) och
 * ligger här bara i minnet, aldrig i webbläsarens lager. Kortet Utskrifter (jessi.js) ritar sidan och skriver ut den. */
(function () {
  'use strict';
  var C = null, panel = null, andrad = null, ar = 0, man = 0, data = {}, ko = {}, pagar = false, varv = 0, nr = 0, efter = null, timer = null, fel = '', rader = {}, status = null, summa = null;
  var DAG = ['sön', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör'];

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function tva(x) { return ('0' + x).slice(-2); }
  /** "8", "830", "8.30" och "08:30" blir 08:30. Tomt är '', det som inte är en tid null. */
  function tolka(s) {
    s = String(s).trim(); if (!s) return '';
    var a = /^(\d{1,2})[:.,\s](\d\d)$/.exec(s) || /^(\d{1,2})$/.exec(s) || /^(\d{1,2})(\d\d)$/.exec(s);
    return a && +a[1] < 24 && +(a[2] || 0) < 60 ? tva(+a[1]) + ':' + tva(+(a[2] || 0)) : null;
  }
  function dagen(y, d) { return (data[y] || {})[d] || {}; }

  function hamta(y) {
    if (!C) return;
    var mitt = varv, mittNr = nr, q = {}; q['ar-' + y] = -1;
    C.api('hubbBujo', { filer: q }).then(function (r) {
      if (mitt !== varv) return;
      if (mittNr !== nr) { hamta(y); return; }   // något sparades medan svaret var på väg, då kan det vara gammalt
      var p = ((r.filer || {})['ar-' + y] || {}).p || {}, ny = {};
      Object.keys(p).forEach(function (k) { if (/^a:\d{4}-\d\d-\d\d$/.test(k) && p[k]) ny[k.slice(2)] = { f: tolka(p[k].f || '') || '', t: tolka(p[k].t || '') || '' }; });
      Object.keys(ko).forEach(function (d) { if (d.slice(0, 4) === String(y)) ny[d] = ko[d]; });   // det som inte hunnit sparas gäller
      data[y] = ny; fel = ''; if (y === ar) { fyll(); andrad(); } visaStatus();
    }, function (e) { if (mitt === varv) { fel = 'Tiderna gick inte att hämta. ' + e.message; visaStatus(); } });
  }
  function satt(d, v) {
    data[ar][d] = v; ko[d] = v; fel = ''; nr++;
    clearTimeout(timer); timer = setTimeout(skicka, 700); visaStatus(); andrad();
  }
  function skicka() {
    var med = Object.keys(ko).slice(0, 40); if (!C || pagar || !med.length) return;
    var mitt = varv, skickat = {}; pagar = true; med.forEach(function (d) { skickat[d] = ko[d]; }); visaStatus();
    C.api('hubbBujo', { andra: med.map(function (d) { var v = ko[d], x = {}; if (v.f) x.f = v.f; if (v.t) x.t = v.t; return { fil: 'ar-' + d.slice(0, 4), k: 'a:' + d, v: v.f || v.t ? x : null }; }) }).then(function () {
      if (mitt !== varv) return; pagar = false; fel = ''; nr++;
      med.forEach(function (d) { if (ko[d] === skickat[d]) delete ko[d]; }); visaStatus(); skicka(); if (!Object.keys(ko).length && efter) { var fn = efter; efter = null; fn(); }
    }, function (e) { if (mitt !== varv) return; pagar = false; efter = null; fel = 'Inte sparat än, försöker igen. ' + e.message; visaStatus(); clearTimeout(timer); timer = setTimeout(skicka, 15000); });
  }
  function visaStatus() {
    if (!status) return;
    status.textContent = fel || (!data[ar] ? 'Hämtar tiderna …' : pagar || Object.keys(ko).length ? 'Sparar …' : 'Sparat. Bara du ser tiderna.');
    status.classList.toggle('error', !!fel);
  }

  /** Raden räknas om utan att fälten ritas om, så att det man håller på att skriva ligger kvar. */
  function rakna(d) {
    var r = rader[d], v = dagen(ar, d), a = Bujo.arbetstid(v.f, v.t), fart = !a && v.f && v.t;
    r.rast.textContent = fart ? 'Slutet är före starten' : a && a.rast ? Bujo.timmar(a.rast) : ''; r.tim.textContent = a ? Bujo.timmar(a.tid) : '';
    r.rad.classList.toggle('fel', !!fart);
    var s = Object.keys(rader).reduce(function (n, k) { var q = dagen(ar, k), b = Bujo.arbetstid(q.f, q.t); return n + (b ? b.tid : 0); }, 0); summa.textContent = Bujo.timmar(s);
  }
  function fyll() {
    Object.keys(rader).forEach(function (d) {
      var v = dagen(ar, d); ['f', 't'].forEach(function (k) { var i = rader[d][k]; i.disabled = !data[ar]; if (document.activeElement !== i) { i.value = v[k] || ''; i.classList.remove('fel'); } }); rakna(d);
    });
  }
  function falt(d, k, namn) {
    var i = el('input'); i.type = 'text'; i.inputMode = 'numeric'; i.maxLength = 5; i.autocomplete = 'off'; i.enterKeyHint = 'next'; i.setAttribute('aria-label', namn + ' ' + Bujo.del(Bujo.tid(d)).d + ' ' + Bujo.MAN[man - 1].toLowerCase());
    i.addEventListener('focus', function () { i.select(); });
    i.addEventListener('change', function () {
      var t = tolka(i.value), v = dagen(ar, d); i.classList.toggle('fel', t === null); i.setAttribute('aria-invalid', String(t === null)); if (t === null) return;
      i.value = t; if ((v[k] || '') === t) return;
      var n = { f: v.f || '', t: v.t || '' }; n[k] = t; satt(d, n); rakna(d);
    });
    i.addEventListener('keydown', function (e) { if (e.key !== 'Enter') return; e.preventDefault(); var l = [].slice.call(panel.querySelectorAll('input')), n = l[l.indexOf(i) + 1]; if (n) n.focus(); else i.blur(); });
    return i;
  }
  function rita() {
    var lista = el('div', 'bt-lista'), huvud = el('div', 'bt-rad bt-huvud'), fot = el('div', 'bt-rad bt-huvud'), sist = new Date(ar, man, 0).getDate();
    ['', 'Från', 'Till', 'Rast', 'Timmar'].forEach(function (t) { huvud.append(el('span', null, t)); }); lista.append(huvud); rader = {};
    for (var n = 1; n <= sist; n++) {
      var d = ar + '-' + tva(man) + '-' + tva(n), r = { rad: el('div', 'bt-rad'), rast: el('span', 'bt-rast'), tim: el('b') }, v = new Date(ar, man - 1, n).getDay();
      r.f = falt(d, 'f', 'Från'); r.t = falt(d, 't', 'Till'); r.rad.append(el('span', Bujo.dagen(Bujo.tid(d)).rod ? 'bt-rod' : null, n + ' ' + DAG[v]), r.f, r.t, r.rast, r.tim); rader[d] = r; lista.append(r.rad);
    }
    summa = el('b'); fot.append(el('span'), el('span'), el('span'), el('span', null, 'Summa'), summa); lista.append(fot);
    status = el('p', 'muted small bt-status'); status.setAttribute('role', 'status');
    panel.replaceChildren(el('p', 'muted small', 'Skriv start och slut, till exempel 830 eller 08:30. Timmarna räknas ut och rasten dras av.'), status, lista); fyll(); visaStatus();
  }

  addEventListener('beforeunload', function (e) { if (Object.keys(ko).length) { skicka(); e.preventDefault(); } });
  document.addEventListener('visibilitychange', function () { if (document.hidden) { clearTimeout(timer); skicka(); } });

  window.HubBujotid = {
    /** Visar månaden i p. fn körs när sidan ska ritas om. */
    visa: function (core, p, y, m, fn, om) { C = core; var byt = panel !== p || ar !== y || man !== m, nytt = om || ar !== y || !data[y]; panel = p; andrad = fn; ar = y; man = m; if (byt) rita(); if (nytt) hamta(y); },
    /** Årets ifyllda dagar till adressen efter #: MMDD-från-till. */
    text: function (y) { var l = data[y] || {}; return Object.keys(l).sort().filter(function (d) { return Bujo.arbetstid(l[d].f, l[d].t); }).map(function (d) { return d.slice(5, 7) + d.slice(8) + '-' + (l[d].f + '-' + l[d].t).replace(/:/g, ''); }).join('.'); },
    /** Sant när allt är sparat. Annars sparas det nu, och fn körs när det är gjort. */
    klar: function (fn) { if (!Object.keys(ko).length) return true; efter = fn; clearTimeout(timer); skicka(); return false; },
    glom: function () { varv++; efter = null; clearTimeout(timer); data = {}; ko = {}; pagar = false; fel = ''; rader = {}; panel = status = summa = null; ar = man = 0; }
  };
})();
