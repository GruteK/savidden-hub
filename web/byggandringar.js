/**
 * Popupen med ändringarna i launcherbygget (Niklas 2026-12-30): tryck på Senaste bygget eller Väntar på bygge i kortet Bygge och backend.
 * Inga egna anrop: listan (b.pending, de senaste 15 rubrikerna på dev sedan förra lyckade bygget, nyast först) följer med i launcherBuildStatus.
 */
(function () {
  'use strict';
  var ruta = null, marke = '';

  /** Delar listan vid koden som byggs: { byggs, vantar, antal }. antal = hur många som väntar på ett senare bygge. byggs = null när det inte går att säga. */
  function dela(b, nummer) {
    var p = b && b.pending || [], r = b && b.run, ahead = b && b.ahead != null ? b.ahead : null;
    if (!r || r.status === 'completed' || nummer && nummer !== r.number) return { byggs: null, vantar: p, antal: ahead };
    var i = p.findIndex(function (c) { return String(r.sha || '').indexOf(c.sha) === 0; });
    if (i < 0) return { byggs: null, vantar: p, antal: ahead };
    return { byggs: p.slice(i), vantar: p.slice(0, i), antal: i, fler: Math.max(0, ahead - p.length) };
  }
  /** "Ny widget (363) (#338)" => { text, nr }. Byggnumret och [skip ci] säger inget här. */
  function rubrik(msg) {
    var m = /\(#(\d+)\)/.exec(msg);
    return { text: msg.replace(/\s*\[skip ci\]/ig, '').replace(/(\s*\(#?\d+\))+\s*$/, '') || msg, nr: m && m[1] };
  }

  function nod(tag, cls, barn) { var e = document.createElement(tag); if (cls) e.className = cls; e.append.apply(e, [].concat(barn == null ? [] : barn)); return e; }
  function rad(c) {
    var r = rubrik(c.msg), t = new Date(c.date), under = [];
    if (!isNaN(t)) under.push(t.toLocaleString('sv-SE', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }));
    if (r.nr) {
      var a = nod('a', '', '#' + r.nr);
      a.href = 'https://github.com/GruteK/gk-launcher/pull/' + r.nr; a.target = '_blank'; a.rel = 'noopener'; a.setAttribute('aria-label', 'Ändring ' + r.nr + ' på GitHub');
      if (under.length) under.push(' · ');
      under.push(a);
    }
    return nod('li', '', [nod('span', '', r.text), nod('span', 'muted small', under)]);
  }
  function del(titel, lista, tomt) {
    return [nod('h3', 'adm-grupp', titel), lista.length ? nod('ul', 'ba-lista', lista.map(rad)) : nod('p', 'muted small', tomt)];
  }

  /** x = { b: svaret från launcherBuildStatus eller null, run: det senast kända bygget, lage: text om förloppet, hamtar, fel } */
  function rita(x) {
    if (!ruta || !ruta.dlg.open) return;
    var r = x.run, pagar = !!r && r.status !== 'completed', d = dela(x.b, r && r.number), delar = [];
    ruta.titel.textContent = pagar ? 'Bygge #' + r.number : 'Ändringar i launchern';
    ruta.under.textContent = pagar ? x.lage : 'Inget byggs just nu';
    ruta.not.textContent = x.fel || (x.hamtar ? 'Hämtar listan…' : '');
    var nyckel = JSON.stringify([pagar, d, !!x.b, x.hamtar]);
    if (nyckel === marke) return;   // förloppet ritas varje sekund, listan bara när den ändrats
    marke = nyckel;
    if (x.b) {
      if (pagar && d.byggs) {
        delar = del('Ingår i bygget', d.byggs);
        if (d.fler) delar.push(nod('p', 'muted small', 'och ' + d.fler + ' äldre'));
        if (d.vantar.length) delar = delar.concat(del('Väntar på nästa bygge', d.vantar));
      } else if (pagar) {
        // Listan är från före bygget, eller så byggs samma kod en gång till
        if (!x.hamtar) delar = d.vantar.length ? del('Nytt sedan förra bygget', d.vantar) : [nod('p', 'muted', 'Inga nya ändringar sedan förra lyckade bygget.')];
      } else if (d.antal == null) delar = [nod('p', 'muted', 'Kunde inte läsa ändringarna från GitHub.')];
      else {
        delar = del('Väntar på bygge', d.vantar, 'Inga ändringar väntar på att byggas.');
        if (d.antal > d.vantar.length && d.vantar.length) delar.push(nod('p', 'muted small', 'och ' + (d.antal - d.vantar.length) + ' äldre'));
      }
    }
    ruta.kropp.replaceChildren.apply(ruta.kropp, delar);
  }
  function oppna() {
    if (!ruta) {
      var d = nod('dialog', 'rc-dlg mk-dlg ba-dlg'), x = nod('button', 'kp-stang', '×'), utanfor = false;
      ruta = { dlg: d, titel: nod('strong'), under: nod('span', 'muted small'), not: nod('p', 'muted small'), kropp: nod('div', 'mk-dlg-kropp') };
      x.type = 'button'; x.setAttribute('aria-label', 'Stäng');
      x.addEventListener('click', function () { d.close(); });
      d.setAttribute('aria-label', 'Ändringar som byggs'); ruta.not.setAttribute('role', 'status');
      d.append(nod('div', 'mk-dlg-topp', [nod('div', 'mk-vem', [ruta.titel, ruta.under]), x, ruta.not]), ruta.kropp);
      // Ett tryck utanför stänger, men inte ett drag som börjar inne i popupen
      d.addEventListener('pointerdown', function (e) { utanfor = e.target === d; });
      d.addEventListener('pointercancel', function () { utanfor = false; });
      d.addEventListener('click', function (e) { var ut = utanfor && e.detail > 0; utanfor = false; if (ut) d.close(); });
      document.body.appendChild(d);
    }
    marke = '';
    if (!ruta.dlg.open) ruta.dlg.showModal();
    ruta.kropp.scrollTop = 0;
  }

  window.HubByggAndringar = { oppna: oppna, rita: rita, dela: dela, oppen: function () { return !!ruta && ruta.dlg.open; } };
})();
