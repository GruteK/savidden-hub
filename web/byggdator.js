/**
 * Byggdatorn sist i kortet Enheter i Mobilkontroll (Niklas 2026-12-30): går det att bygga just nu? Bara ägaren.
 * Inga egna anrop: läget (d.dator) följer med i svaret till byggindikatorn i menyn (launcherBygge), som app.js hämtar varje minut.
 *   d.dator = { runner: { online, busy } | null, egen, reserv, error: null | 'ratt' | 'nyckel' | 'grans' | felkod, ko: [{ nr, sort: 'bygg' | 'prov', titel, status, sedan }] | null }, se runnerStatus_ i launcherns Code.gs.
 *   d.av = den beställda nedstängningen { sort: 'tid' | 'ko' | 'claude', hur: 'av' | 'vila', tid, skapad, lage, text, sedd, slut }, null = ingen, saknas = äldre backend. Se backend/Dator.js.
 *   d.pc = { vila, vack: går att väcka (bara ur strömsparläge), sover: sedan när, 0 = nej, vackt: null | { tid, av: enheten som skickade signalen, nej: vad som hindrade en annan, klar } }, saknas = äldre backend.
 */
(function () {
  'use strict';
  var KO_MS = 3 * 60000;   // så länge får ett bygge vänta på en ledig dator innan det är GitHubs kö som står still
  var SVAR_MS = 3 * 60000;   // så lång tid får datorn på sig att svara på en beställning innan det syns att den inte gjort det
  var VAL = [
    ['claude', 'När Claude är klar', 'Allt du bett om är färdigt, byggt och optimerat. Säg till i projektchatten om inget arbete pågår just nu.'],
    ['ko', 'När byggkön är klar', 'Alla byggen som väntar eller pågår görs färdigt först.'],
    ['tid', 'Vid ett klockslag', 'Ett bygge som pågår då görs färdigt först.']
  ];
  var VACK_MS = 4 * 60000;   // Fjärrhjälp frågar hubben senast var tredje minut om väckningen via Firebase inte går fram
  var marke = '', senast, api = null, ruta = null, vantar = 0;

  /** d = svaret från launcherBygge, undefined = inte hämtat än, null = gick inte att hämta. Ger { ord, klass, text } eller null = ingen rad. */
  function lage(d, nu) {
    if (d === undefined) return { ord: 'Hämtar…', klass: 'muted', text: '' };
    if (!d) return { ord: 'Okänt', klass: 'muted', text: 'Statusen gick inte att hämta just nu.' };
    var x = d.dator, r = d.run, kor = !!r && r.status === 'in_progress', ko = !!r && /^(queued|waiting|pending)$/.test(r.status);
    if (!x) return { ord: 'Okänt', klass: 'muted', text: 'Tryck Publicera backend en gång så visas statusen.' };
    if (x.reserv) return { ord: 'Upptagen', klass: 'warn', text: 'Bygger #' + x.reserv + ' direkt på datorn, utan GitHub' };
    if (kor && d['var'] === 'dator') return { ord: 'Upptagen', klass: 'warn', text: 'Bygger #' + r.number + kvar(d, nu) };
    if (!x.runner) return x.error ? felet(x.error)
      : { ord: 'Saknas', klass: 'muted', text: 'Ingen byggdator är inkopplad.' };
    var vantar = ko ? 'Bygge #' + r.number + ' väntar' : '';
    if (!x.runner.online) return { ord: 'Offline', klass: 'muted', text: x.egen === false ? 'Byggen görs i GitHubs moln.' : vantar ? vantar + ' tills datorn är på.' : 'Nya byggen väntar tills datorn är på.' };
    var gors = (x.ko || []).filter(function (k) { return k.status === 'in_progress'; })[0];
    if (x.runner.busy && gors && gors.sort === 'prov') return { ord: 'Upptagen', klass: 'warn', text: 'Provkompilerar: ' + gors.titel };
    if (x.runner.busy) return { ord: 'Upptagen', klass: 'warn', text: vantar ? 'Kör ett annat jobb. ' + vantar + '.' : 'Kör ett jobb åt GitHub' };
    if (x.egen === false) return { ord: 'Online', klass: 'good', text: 'Byggen görs ändå i GitHubs moln just nu.' };
    var ms = ko ? nu - Date.parse(r.started || '') : 0;
    if (ms > KO_MS) return { ord: 'Online', klass: 'warn', text: vantar + ' sedan ' + Math.floor(ms / 60000) + ' min, GitHubs kö verkar stå still.' };
    return { ord: 'Online', klass: 'good', text: vantar ? vantar + ' på att starta' : 'Redo att bygga' };
  }
  /* fel = byggdatorFel_ i backend/Launcher.js. Säger vad som är fel, för det är sällan GitHub som ligger nere (Niklas 2026-12-30). */
  function felet(fel) {
    var l = { ord: 'Okänt', klass: 'muted', text: 'Statusen gick inte att läsa hos GitHub' + (/^\d+$/.test(fel) ? ' (fel ' + fel + ').' : '.') };
    if (fel === 'grans') l.text = 'För många frågor till GitHub just nu. Statusen kommer tillbaka av sig själv.';
    if (fel === 'nyckel') l.text = 'GitHub godtar inte nyckeln i launcherns backend längre.';
    if (fel === 'ratt') l.text = 'GitHub-nyckeln får inte läsa byggdatorns status. Den behöver rätten Administration, bara läsa.';
    if (fel === 'ratt' || fel === 'nyckel') l.lank = 'https://github.com/settings/personal-access-tokens';
    return l;
  }
  function kvar(d, nu) {
    var gatt = (nu - Date.parse(d.run.started || '')) / 1000, min = Math.ceil(((d.est || 360) - gatt) / 60);
    return isNaN(min) ? '' : min > 0 ? ', cirka ' + min + ' min kvar' : ', snart klart';
  }

  function nod(tag, cls, barn) { var e = document.createElement(tag); if (cls) e.className = cls; e.append.apply(e, [].concat(barn)); return e; }
  function lank(url) { var a = nod('a', 'small', 'Ändra på GitHub'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; return a; }
  function knapp(text, cls, fn) { var k = nod('button', 'knapp ' + (cls || ''), text); k.type = 'button'; k.addEventListener('click', fn); return k; }

  /* ---------- Kön ---------- */
  /** Det som väntar på datorn, äldst först. null = går inte att veta. Det som görs just nu står redan i statusen. */
  function ko(d) {
    var x = d && d.dator;
    if (!x || !Array.isArray(x.ko) || x.egen === false) return null;
    return x.ko.filter(function (k) { return k.status !== 'in_progress' && k.nr !== x.reserv; });
  }
  function koRad(k) { return (k.sort === 'bygg' ? 'Bygge #' + k.nr : 'Provkompilering') + (k.titel ? ': ' + k.titel : ''); }

  /* ---------- Nedstängning ---------- */
  function klocka(ms) { return new Date(ms).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }
  function sover(d) { return !!(d && d.pc && d.pc.sover); }
  /** Texten om väckningen: { rubrik, text, klass, pagar } eller null. */
  function vackText(d, nu) {
    var v = d && d.pc && d.pc.vackt;
    if (!v) return null;
    if (v.klar) return nu - v.klar < 5 * 60000 ? { rubrik: 'Datorn är vaken', text: 'Den hålls vaken tills du väljer strömsparläge igen, högst ett dygn.', klass: 'good' } : null;
    if (nu - v.tid < VACK_MS) return { rubrik: 'Väcker datorn…', text: v.av ? 'Signalen skickas av ' + v.av + '.' : v.nej ? 'Söker en enhet hemma. ' + v.nej + '.' : 'Söker en enhet hemma som kan skicka signalen.', klass: '', pagar: true };
    return { rubrik: 'Datorn vaknade inte', text: v.av ? 'Den svarade inte på signalen. Är den i strömsparläge?' : v.nej ? 'Ingen enhet kunde skicka signalen. ' + v.nej + '.' : 'Ingen enhet hemma på wifi har svarat.', klass: 'warn' };
  }
  /** Texten om den beställda nedstängningen: { rubrik, text, klass, slut } eller null. */
  function avText(a, nu) {
    if (!a) return null;
    if (a.slut) return a.lage === 'avbruten' || a.lage === 'prov klart' ? null
      : a.lage === 'sover' ? { rubrik: 'I strömsparläge' + (a.sedd ? ' sedan ' + (nu - a.sedd > 20 * 3600000 ? new Date(a.sedd).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' }) + ' ' : '') + klocka(a.sedd) : ''), text: '', klass: 'muted', slut: true }
      : a.lage === 'stänger av' ? { rubrik: 'Stängdes av' + (a.sedd ? ' ' + klocka(a.sedd) : ''), text: '', klass: 'muted', slut: true }
        : { rubrik: a.hur === 'vila' ? 'Datorn gick inte i strömsparläge' : 'Datorn stängdes inte av', text: a.text, klass: 'warn', slut: true };
    var r = (a.hur === 'vila' ? 'Strömsparläge ' : 'Stängs av ') + (a.sort === 'tid' ? klocka(a.tid) : a.sort === 'ko' ? 'när byggkön är klar' : 'när Claude är klar');
    if (!a.lage) return nu - a.skapad > SVAR_MS ? { rubrik: r, text: 'Datorn har inte tagit emot det än. Är den på?', klass: 'warn' } : { rubrik: r, text: 'Skickas till datorn…', klass: '' };
    if (nu - a.sedd > 5 * 60000) return { rubrik: r, text: 'Datorn har inte svarat sedan ' + klocka(a.sedd) + '.', klass: 'warn' };
    return { rubrik: r, text: a.text, klass: a.lage === 'nedräkning' ? 'warn' : '' };
  }
  /** Nästa gång klockan är hh:mm, i millisekunder. NaN när tiden inte är ifylld. Den här minuten och nästa betyder strax, inte i morgon
   * (Niklas 2026-12-31 valde 11:46 när klockan var 11:45): hubben vill ha minst en minut, så det blir då en och en halv minut fram. */
  function nasta(hhmm, nu) {
    var m = /^(\d\d):(\d\d)$/.exec(window.HubTid.las(hhmm)); if (!m) return NaN;
    var t = new Date(nu); t.setHours(+m[1], +m[2], 0, 0);
    if (t.getTime() > nu - 60000 && t.getTime() < nu + 90000) return nu + 90000;
    if (t.getTime() < nu) t.setDate(t.getDate() + 1);
    return t.getTime();
  }
  function skicka(params) {
    return api('datorAv', params).then(function (av) { senast = Object.assign({}, senast, { av: av }); rita(senast); });
  }

  /** Väcker datorn och följer hur det går, i högst fyra minuter. */
  function vack() {
    return api('datorAv', { gor: 'vack' }).then(function (pc) { senast = Object.assign({}, senast, { pc: pc }); rita(senast); folj(); });
  }
  function folj() {
    clearTimeout(vantar);
    var v = vackText(senast, Date.now());
    if (!v || !v.pagar) return;
    vantar = setTimeout(function () {
      if (document.hidden) return folj();
      api('datorAv', { gor: 'pc' }).then(function (pc) { senast = Object.assign({}, senast, { pc: pc }); rita(senast); }, function () { /* nästa försök */ }).then(folj);
    }, 8000);
  }

  function byggRuta() {
    var d = nod('dialog', 'rc-dlg mk-dlg ba-dlg bd-dlg', []), x = nod('button', 'kp-stang', '×'), form = nod('form', 'mk-dlg-kropp', []), utanfor = false;
    var tv = window.HubTid.bygg('Klockslag', '23:00'), tid = tv.input, not = nod('p', 'muted small', ''), ok = nod('button', 'knapp prim', 'Stäng av datorn'), kor = false, hur = 'av';
    var rubrik = nod('strong', '', ''), fraga = nod('span', 'muted small', ''), info = nod('p', 'muted small', '');
    x.type = 'button'; x.setAttribute('aria-label', 'Stäng'); x.addEventListener('click', function () { d.close(); });
    ok.type = 'submit'; not.setAttribute('role', 'status');
    function vald() { var v = form.querySelector('input[name="bd-val"]:checked'); return v ? v.value : ''; }
    function text() {
      var t = nasta(tid.value, Date.now());
      not.className = 'small ' + (vald() === 'tid' && new Date(t).getDate() !== new Date().getDate() ? 'warn' : 'muted');
      not.textContent = vald() === 'tid' && !isNaN(t) ? (hur === 'vila' ? 'Strömsparläge ' : 'Stängs av ') + (new Date(t).getDate() === new Date().getDate() ? 'i dag ' : 'i morgon ') + klocka(t) + '.' : '';
      ok.disabled = kor || !vald() || vald() === 'tid' && isNaN(t);
    }
    VAL.forEach(function (v) {
      var r = nod('input', '', []); r.type = 'radio'; r.name = 'bd-val'; r.value = v[0];
      form.append(nod('label', 'bd-val', [r, nod('span', 'mk-vem', [nod('strong', '', v[1]), nod('span', 'muted small', v[2])])].concat(v[0] === 'tid' ? [tv.falt] : [])));
    });
    tv.falt.addEventListener('focusin', function () { form.querySelector('[value="tid"]').checked = true; text(); });
    form.addEventListener('input', text);
    form.append(info, nod('div', 'adm-knappar', [not, ok]));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (kor || !vald()) return;
      var forr = not.textContent;
      text();
      if (/i morgon/.test(not.textContent) && !/i morgon/.test(forr)) return;   // tiden hann passera medan rutan var öppen: visa det först
      kor = true; text();
      skicka({ gor: 'satt', sort: vald(), hur: hur, tid: vald() === 'tid' ? nasta(tid.value, Date.now()) : 0 })
        .then(function () { kor = false; d.close(); }, function (f) { kor = false; text(); not.textContent = f.message; });
    });
    d.append(nod('div', 'mk-dlg-topp', [nod('div', 'mk-vem', [rubrik, fraga]), x]), form);
    // Ett tryck utanför stänger, men inte ett drag som börjar inne i popupen
    d.addEventListener('pointerdown', function (e) { utanfor = e.target === d; });
    d.addEventListener('pointercancel', function () { utanfor = false; });
    d.addEventListener('click', function (e) { var ut = utanfor && e.detail > 0; utanfor = false; if (ut) d.close(); });
    document.body.appendChild(d);
    return { dlg: d, oppna: function (h) { hur = h; var vila = h === 'vila';
      rubrik.textContent = vila ? 'Strömsparläge' : 'Stäng av datorn'; fraga.textContent = vila ? 'När ska datorn gå i strömsparläge?' : 'När ska den stängas av?'; ok.textContent = vila ? 'Välj strömsparläge' : 'Stäng av datorn';
      info.textContent = (vila && senast.pc.vack ? 'Datorn går att väcka härifrån. ' : '') + 'Tio minuter innan visas en nedräkning på datorn med knappen Ångra. Du kan också ångra här.';
      d.setAttribute('aria-label', rubrik.textContent); tid.defaultValue = window.HubTid.las(tid.value) || '23:00'; form.reset(); text(); d.showModal(); } };
  }

  function avDel(d, nu) {
    if (!api || !d || d.av === undefined) return null;   // backend är äldre än knappen
    var av = d.dator && d.dator.runner && !d.dator.runner.online, v = vackText(d, nu), a = v ? null : avText(d.av || (sover(d) ? { slut: true, lage: 'sover', sedd: d.pc.sover } : null), nu), delar = [];
    if (d.av && !d.av.slut) { a = avText(d.av, nu); v = null; }   // en ny beställning är viktigare än hur väckningen gick
    if (v) a = { rubrik: v.rubrik, text: v.text, klass: v.klass, slut: true };
    if (a) delar.push(nod('span', 'mk-vem', [nod('strong', a.klass, a.rubrik), a.text ? nod('span', 'muted small', a.text) : '']));
    if (a && !a.slut) {
      delar.push(knapp('Ångra', '', function () {
        var k = this; k.disabled = true; k.textContent = 'Ångrar…';
        skicka({ gor: 'avbryt' }).catch(function (f) { k.disabled = false; k.textContent = 'Ångra'; k.title = f.message; k.after(nod('span', 'warn small', f.message)); });
      }));
    } else if (av || sover(d)) {
      if (d.pc && d.pc.vack && !(v && (v.pagar || v.klass === 'good'))) delar.push(knapp('Väck datorn', '', function () {
        var k = this; k.disabled = true; k.textContent = 'Väcker…';
        vack().catch(function (f) { k.disabled = false; k.textContent = 'Väck datorn'; k.after(nod('span', 'warn small', f.message)); });
      }));
    } else if (!(v && v.pagar)) {
      var oppna = function (hur) { return function () { if (!ruta) ruta = byggRuta(); ruta.oppna(hur); }; };
      if (d.pc && d.pc.vila) delar.push(knapp('Strömsparläge…', '', oppna('vila')));
      delar.push(knapp('Stäng av…', '', oppna('av')));
    }
    return delar.length ? nod('div', 'bd-av', delar) : null;
  }

  function rita(d) {
    senast = d;
    var host = document.getElementById('mk-dator'), nu = Date.now(), l = lage(d, nu), k = ko(d), av = avDel(d, nu);
    var ny = JSON.stringify([l, k, av && av.textContent]);
    if (!host || ny === marke) return;
    marke = ny;
    var bild = document.createElement('img');
    bild.alt = ''; bild.src = 'enheter/dator.svg?v=1';
    var under = [];
    if (k && k.length) {
      under.push(nod('div', 'bd-ko', [nod('span', 'mk-rubrik', 'I kö till datorn (' + k.length + ')'),
        nod('ol', '', k.slice(0, 5).map(function (r) { return nod('li', 'small', koRad(r)); }))].concat(k.length > 5 ? [nod('span', 'muted small', 'och ' + (k.length - 5) + ' till')] : [])));
    } else if (k) under.push(nod('div', 'bd-ko', nod('span', 'muted small', 'Inget står i kö')));
    if (av) under.push(av);
    host.replaceChildren(nod('div', 'mk-grupp mk-telefon mk-utan', [
      nod('span', 'mk-bild', bild),
      nod('span', 'mk-vem', [
        nod('span', 'mk-namn', nod('strong', '', 'Byggdatorn')),
        nod('span', 'small ' + l.klass, [nod('i', 'mk-ov-prick', []), l.ord]),
        nod('span', 'muted small', l.text),
        l.lank ? lank(l.lank) : ''
      ])
    ].concat(under.length ? [nod('div', 'bd-under', under)] : [])));
  }

  window.HubByggdator = { rita: rita, lage: lage, nasta: nasta, avText: avText, start: function (a) { api = a; }, glom: function () { clearTimeout(vantar); if (ruta && ruta.dlg.open) ruta.dlg.close(); rita(); } };
  rita();
})();
