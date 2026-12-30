/**
 * Byggdatorn sist i kortet Enheter i Mobilkontroll (Niklas 2026-12-30): går det att bygga just nu? Bara ägaren.
 * Inga egna anrop: läget (d.dator) följer med i svaret till byggindikatorn i menyn (launcherBygge), som app.js hämtar varje minut.
 *   d.dator = { runner: { online, busy } | null, egen, reserv, error: null | 'ratt' | 'nyckel' | 'grans' | felkod }, se runnerStatus_ i launcherns Code.gs.
 */
(function () {
  'use strict';
  var KO_MS = 3 * 60000;   // så länge får ett bygge vänta på en ledig dator innan det är GitHubs kö som står still
  var marke = '';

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
  function rita(d) {
    var host = document.getElementById('mk-dator'), l = lage(d, Date.now());
    if (!host || JSON.stringify(l) === marke) return;
    marke = JSON.stringify(l);
    var bild = document.createElement('img');
    bild.alt = ''; bild.src = 'enheter/dator.svg?v=1';
    host.replaceChildren(nod('div', 'mk-grupp mk-telefon mk-utan', [
      nod('span', 'mk-bild', bild),
      nod('span', 'mk-vem', [
        nod('span', 'mk-namn', nod('strong', '', 'Byggdatorn')),
        nod('span', 'small ' + l.klass, [nod('i', 'mk-ov-prick', []), l.ord]),
        nod('span', 'muted small', l.text),
        l.lank ? lank(l.lank) : ''
      ])
    ]));
  }

  window.HubByggdator = { rita: rita, lage: lage };
  rita();
})();
