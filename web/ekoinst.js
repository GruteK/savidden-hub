/* Savidden Hub – inställningarna i avdelningen Ekonomi (vyn en, från gamla ekonomisidan). Varje kort sparas för sig med
 * ekoSparaInst och gäller hela hushållet, utom kortet Utskrifter som ligger i webbläsaren. */
(function () {
  'use strict';
  var el = window.HubEkoKort.el, V = window.HubEkoVyer, D = V.del, C, state, andrad = {};
  var $ = function (id) { return document.getElementById(id); }, falt = D.falt, inmat = D.inmat;
  function heltal(v, std) { var i = inmat(v ? Math.round(v).toLocaleString('sv-SE') : '', { placeholder: std || '0' }); i.inputMode = 'numeric'; return i; }
  function decimal(v) { var i = inmat(String(v).replace('.', ',')); i.inputMode = 'decimal'; return i; }
  function text(v, ph, mx) { return inmat(v || '', { placeholder: ph || '', maxLength: mx || 80 }); }
  function yta(v, rader, ph) { var t = el('textarea'); t.rows = rader; t.value = v || ''; t.placeholder = ph || ''; return t; }
  function kryss(v, etikett) { var l = el('label', 'ev-val'), i = el('input'); i.type = 'checkbox'; i.checked = !!v; l.append(i, document.createTextNode(' ' + etikett)); return { nod: l, inp: i }; }
  function tva(nodes) { var h = el('div', 'ftg-tva'); h.append.apply(h, nodes); return h; }
  function tal(i, namn, std) { if (!i.value.trim()) return std || 0; var v = C.parseKr(i.value); if (v === null || isNaN(v) || v < 0) throw new Error('Skriv ' + namn + ' som ett tal.'); return v; }
  function rader(t) { return t.value.split(/[\n|]+/).map(function (x) { return x.trim(); }).filter(Boolean).join('|'); }
  /** Ett kort: fälten, en Spara-knapp och vad som ska skickas. hamta = transaktionerna räknas om på servern. */
  function kort(id, nodes, skicka, hamta) {
    var h = $(id), status = el('p', 'small'); if (andrad[id]) return;   // det som håller på att skrivas får ligga kvar
    var b = D.sparKnapp('Spara', status, function () { return V.spara(skicka()); }, function () { andrad[id] = false; status.textContent = 'Sparat.'; status.className = 'small good'; if (hamta) C.laddaAllt(true); });
    D.lagg(id, nodes.concat([b, status])); h.oninput = h.onchange = function () { andrad[id] = true; status.textContent = ''; };
  }
  function rita() {
    var S = state.d.inst, T = state.d.trans, X = S.ext, P = state.start.personer, w = X.warn, m = X.tax, v = X.inv;
    var mal = P.map(function (p) { var g = S.mal[p.id] || {}; return { p: p, kr: heltal(g.kr, 'till exempel 500 000'), d: inmat(g.datum || '', { type: 'date' }) }; });
    kort('en-mal', [tva(mal.reduce(function (a, x) { return a.concat([falt('Mål för ' + x.p.namn + ' (kr)', x.kr), falt('Måldatum, valfritt', x.d)]); }, []))], function () { var o = {}; mal.forEach(function (x) { o[x.p.id] = { kr: tal(x.kr, 'sparmålet') || '', datum: x.d.value }; }); return { mal: o }; });

    var rakn = P.map(function (p) { var valda = S.rakn[p.id] || [], k = {}; ((T && T.kategorier && T.kategorier[p.id]) || []).concat(valda).forEach(function (c) { k[c] = 1; }); return { p: p, l: Object.keys(k).sort(function (a, b) { return a.localeCompare(b, 'sv'); }).map(function (c) { return { c: c, k: kryss(valda.indexOf(c) >= 0, c) }; }) }; });
    kort('en-rakn', rakn.reduce(function (a, x) { var h = el('div', 'en-val'); x.l.forEach(function (q) { h.appendChild(q.k.nod); }); return a.concat([el('h3', null, x.p.namn), h]); }, []), function () { var o = {}; rakn.forEach(function (x) { o[x.p.id] = x.l.filter(function (q) { return q.k.inp.checked; }).map(function (q) { return q.c; }); }); return { rakn: o }; });

    var pa = kryss(S.overforing.pa, 'Räkna bort överföringar mellan er'), sok = P.slice(0, 2).map(function (p) { return { p: p, t: yta((S.overforing.sokord[p.id] || '').split('|').join('\n'), 3, 'Ett namn eller nummer per rad') }; });
    kort('en-over', [D.not('En överföring som bara flyttar pengar mellan er ska inte räknas som inkomst eller utgift. Skriv namn, telefonnummer eller kontonummer som brukar stå i texten.'), pa.nod].concat(sok.map(function (x, i) { return falt('Så ser överföringar från ' + x.p.namn + ' till ' + ((P[1 - i] || {}).namn || 'den andra') + ' ut', x.t); })),
      function () { var o = {}; sok.forEach(function (x) { o[x.p.id] = rader(x.t); }); return { overforing: { pa: pa.inp.checked, sokord: o } }; }, true);

    var andra = yta(X.external.names.split('|').join('\n'), 3, 'Ett namn per rad'), rakna = kryss(X.external.income, 'Räkna insättningarna som inkomst');
    kort('en-andra', [D.not('Andra som sätter in pengar på det gemensamma matkontot. Utan kryss räknas insättningarna inte alls.'), falt('Namn, så som det står i transaktionen', andra), rakna.nod], function () { return { ext: { external: { names: rader(andra), income: rakna.inp.checked } } }; }, true);

    var ihop = yta(X.merge, 5, 'youtube* = YouTube');
    kort('en-namn', [D.not('Slår ihop företag och kategorier som är samma sak. En regel per rad: Från = Till. Med en stjärna sist gäller alla namn som börjar så, till exempel youtube* = YouTube.'), falt('Regler', ihop)], function () { return { ext: { merge: ihop.value.trim() } }; }, true);

    var im = heltal(w.ica.min), id = heltal(w.ica.drop), rm = heltal(w.rak.min), rd = heltal(w.rak.drop), mat = heltal(X.food);
    kort('en-konto', [D.not('Varnar när kontot minskar mer än gränsen i snitt per månad, och när saldot väntas hamna under bufferten nästa månad.'), tva([falt('Matkontot, buffert (kr)', im), falt('Matkontot, minskar mer än (kr per månad)', id), falt('Räkningskontot, buffert (kr)', rm), falt('Räkningskontot, minskar mer än (kr per månad)', rd), falt('Matpengar per månad (kr)', mat)])],
      function () { return { ext: { warn: { ica: { min: tal(im, 'bufferten'), drop: tal(id, 'gränsen') }, rak: { min: tal(rm, 'bufferten'), drop: tal(rd, 'gränsen') } }, food: tal(mat, 'matpengarna') } }; });

    var dgr = heltal(X.remind.days, '35'), sen = D.valj([[0, 'Direkt'], [1, 'Efter 1 dag'], [2, 'Efter 2 dagar'], [3, 'Efter 3 dagar'], [5, 'Efter 5 dagar'], [7, 'Efter 7 dagar']], String(X.remind.late));
    kort('en-pam', [tva([falt('Visa kommande kostnader, dagar framåt', dgr), falt('Markera som Ej sett än', sen)])], function () { return { ext: { remind: { days: tal(dgr, 'antalet dagar', 35), late: +sen.value } } }; });

    var biz = yta(X.biz, 4, 'Text | 2026-06-05 | 510');
    kort('en-ftg', [D.not('Privata transaktioner som ska föreslås som företagets. En per rad: texten i transaktionen, och gärna datum och belopp efter ett lodrätt streck. Förslagen visas på företagets översikt.'), falt('Känn igen transaktioner som innehåller', biz)], function () { return { ext: { biz: biz.value.trim() } }; });

    var reg = D.valj([['0', 'Nej, momsbefriad'], ['1', 'Ja, momsregistrerad']], m.reg ? '1' : '0'), incl = D.valj([['1', 'Med moms'], ['0', 'Utan moms']], m.incl ? '1' : '0'), rate = D.valj([['25', '25 %'], ['12', '12 %'], ['6', '6 %']], String(m.rate)), cr = D.valj([['25', '25 %'], ['12', '12 %'], ['6', '6 %'], ['0', 'Ingen avdragsgill moms']], String(m.cr)),
      per = D.valj([['year', 'Per år'], ['quarter', 'Per kvartal'], ['month', 'Per månad']], m.per), nov = text(m.nov, 'till exempel Avgifter, Försäkring', 200), ea = decimal(m.ea), kom = decimal(m.kom);
    kort('en-moms', [tva([falt('Momsregistrerad', reg), falt('Försäljningspriser anges', incl), falt('Moms på försäljningen', rate), falt('Moms på inköp', cr), falt('Momsen redovisas', per), falt('Kategorier utan avdragsgill moms', nov), falt('Egenavgifter (%)', ea), falt('Kommunalskatt (%), för uppskattningen', kom)])],
      function () { return { ext: { tax: { reg: reg.value === '1', incl: incl.value === '1', rate: +rate.value, cr: +cr.value, per: per.value, nov: nov.value.trim(), ea: tal(ea, 'egenavgifterna'), kom: tal(kom, 'skatten') } } }; });

    var F = { name: text(v.name), org: text(v.org, '', 30), vat: text(v.vat, 'Bara om momsregistrerad', 30), mail: text(v.mail), phone: text(v.phone, '', 30), days: inmat(String(v.days), { maxLength: 3 }), addr: yta(v.addr, 3, 'Gata\nPostnummer och ort'), pay: yta(v.pay, 3, 'Swish, bankgiro eller konto'), note: yta(v.note, 2) }, fs = kryss(v.ftax, 'Godkänd för F-skatt'); F.days.inputMode = 'numeric';
    kort('en-fakt', [D.not('Skrivs på alla fakturor.'), tva([falt('Företagsnamn', F.name), falt('Organisations- eller personnummer', F.org), falt('Momsregistreringsnummer', F.vat), falt('E-post', F.mail), falt('Telefon', F.phone), falt('Betalningsvillkor (dagar)', F.days), falt('Adress', F.addr), falt('Betalningsuppgifter', F.pay), falt('Fast text på fakturan', F.note)]), fs.nod],
      function () { var o = { ftax: fs.inp.checked }; Object.keys(F).forEach(function (k) { o[k] = k === 'days' ? tal(F[k], 'betalningsvillkoret', 30) : F[k].value.trim(); }); return { ext: { inv: o } }; });
    ritaEnhet();
  }
  function ritaEnhet() {
    if ($('en-utskrift').firstChild) return;
    function las(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } } function satt(k, x) { try { localStorage.setItem(k, x); } catch (e) { /* fullt */ } }
    var fot = text(las('hub:eko:utskrift-fot'), 'Savidden Ekonomi', 60), sv = kryss(las('hub:eko:utskrift-svartvit') === '1', 'Skriv ut i svartvitt');
    fot.addEventListener('input', function () { satt('hub:eko:utskrift-fot', fot.value.trim()); }); sv.inp.addEventListener('change', function () { satt('hub:eko:utskrift-svartvit', sv.inp.checked ? '1' : '0'); });
    D.lagg('en-utskrift', [D.not('Gäller bara den här webbläsaren och sparas direkt.'), falt('Text i foten på utskrifter', fot), sv.nod]);
  }
  window.HubEkoInst = { rita: function (vy) { if (vy === 'en' && state.d.inst && state.d.inst.ext && state.start) rita(); }, start: function (c) { C = c; state = c.state; } };
})();
