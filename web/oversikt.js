/* Översikten som översikt av allt (Niklas 2026-12-17): insiktskort för Ronnys dag, vad familjen gjort för Ronny
 * och månadens budget, bredvid el och sol. Datan kommer från backend-åtgärden "oversikt" (bara läsning; Ronnyhub
 * ändras aldrig). Svaret sparas lokalt så att korten syns direkt, och hämtas om högst var femte minut.
 * Korten: article.kort med data-id ronny, familj och budget i sektionen now (index.html). */
(function () {
  'use strict';
  var NYCKEL = 'hub:oversikt', MAX_ALDER = 5 * 60000;
  var data = null, hamtar = false, senastForsok = 0;
  try { data = JSON.parse(localStorage.getItem(NYCKEL) || 'null'); } catch (e) { data = null; }

  var C;   // core från app.js
  function el(tag, cls, text) { return C.el(tag, cls, text); }
  function $(id) { return document.getElementById(id); }
  function host(id) { var k = document.querySelector('[data-view="now"] > .kort[data-id="' + id + '"] .ovs'); return k; }
  function liten(h) { var k = h && h.closest('.kort'); return k && k.dataset.storlek === 'liten'; }

  function tid(ms) {
    if (!ms) return '';
    var d = new Date(ms), idag = new Date(), igar = new Date(Date.now() - 864e5);
    var dag = d.toDateString() === idag.toDateString() ? 'idag' : d.toDateString() === igar.toDateString() ? 'igår' :
      d.toLocaleDateString('sv-SE', { weekday: 'long' });
    return dag + ' ' + C.hhmm(ms);
  }
  function minuter(sek) {
    var m = Math.round((sek || 0) / 60);
    if (m < 60) return m + ' min';
    var h = Math.floor(m / 60), r = m % 60;
    return h + ' h' + (r ? ' ' + r + ' min' : '');
  }
  function datumText(iso) {
    var d = new Date(iso + 'T12:00'), idag = new Date().toLocaleDateString('sv-SE'), imorgon = new Date(Date.now() + 864e5).toLocaleDateString('sv-SE');
    if (iso === idag) return 'idag';
    if (iso === imorgon) return 'imorgon';
    return d.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  function rad(lista, cls, tagg, text, detalj) {
    var li = el('li', cls);
    li.appendChild(el('span', 'ins-tag', tagg));
    var d = el('div');
    d.appendChild(el('div', null, text));
    if (detalj) d.appendChild(el('div', 'ins-detalj', detalj));
    li.appendChild(d);
    lista.appendChild(li);
  }
  function stort(h, varde, under, cls) {
    var k = el('div', 'kpi ovs-kpi');
    var v = el('div', 'kpi-v' + (cls ? ' ' + cls : ''), varde);
    k.appendChild(v);
    if (under) k.appendChild(el('div', 'kpi-s', under));
    h.appendChild(k);
    if (window.HubDiagram) {
      var forra = h.dataset.tal ? Number(h.dataset.tal) : null, nytt = HubDiagram.tal(varde);
      if (nytt != null && nytt !== forra) { HubDiagram.rakna(v, forra); h.dataset.tal = nytt; }
    }
  }
  function tomt(h, text) { h.replaceChildren(el('p', 'muted', text)); }

  /* ---------- Ronnys dag ---------- */
  function ritaRonny(h) {
    var r = data && data.ronny;
    if (!data) return tomt(h, 'Hämtar Ronnys dag …');
    if (!r) return tomt(h, data.fel && data.fel.ronny ? data.fel.ronny + '.' : 'Bara ägaren ser Ronnys dag.');
    if (r.tom) return tomt(h, 'Ingen användning registrerad ännu.');
    h.replaceChildren();
    var sedan = r.senast ? Date.now() - r.senast : null;
    stort(h, minuter(r.sek), 'på plattan senaste dygnet' + (r.senast ? ' · senast ' + tid(r.senast) : ''));
    if (liten(h)) return;
    // Timmar senaste dygnet som små staplar, timmen som pågår markerad
    var g = el('div', 'kpi-graf ovs-graf');
    h.appendChild(g);
    var nuH = new Date().getHours();
    HubDiagram.spark(g, (r.timmar || []).map(function (s, i) {
      var klock = (nuH - 23 + i + 24) % 24;
      return { v: s / 60, cls: 'battery' + (i === 23 ? ' cur' : ''), title: String(klock).padStart(2, '0') + ':00: ' + minuter(s) };
    }), 'staplar');
    var lista = el('ul', 'insikt-lista');
    (r.saker || []).slice(0, 3).forEach(function (s, i) {
      rad(lista, i === 0 ? 'ins-bra' : '', i === 0 ? 'Mest' : 'Även', s.namn + ': ' + minuter(s.sek), s.mest ? 'Mest ' + s.mest : (s.ggr ? s.ggr + ' gånger' : ''));
    });
    (r.reakt || []).slice(0, 2).forEach(function (x) { rad(lista, 'ins-bra', 'Gillade', x.text, tid(x.t)); });
    // Observationer över veckan
    var vecka = (r.vecka || []).map(function (d) { return d.sek; }), snitt = vecka.length > 1 ? vecka.slice(0, -1).reduce(function (a, b) { return a + b; }, 0) / (vecka.length - 1) : 0;
    if (snitt > 300 && r.sek < snitt * 0.4) rad(lista, 'ins-varning', 'Obs', 'Mindre på plattan än vanligt', 'Snitt ' + minuter(snitt) + ' per dag senaste veckan');
    else if (snitt > 300 && r.sek > snitt * 1.6) rad(lista, 'ins-bra', 'Mycket', 'Mer på plattan än vanligt', 'Snitt ' + minuter(snitt) + ' per dag senaste veckan');
    if (sedan != null && sedan > 6 * 36e5 && new Date().getHours() >= 10 && new Date().getHours() < 21) rad(lista, 'ins-varning', 'Obs', 'Ingen aktivitet på ' + Math.floor(sedan / 36e5) + ' timmar');
    if (lista.children.length) h.appendChild(lista);
  }

  /* ---------- Familjen för Ronny ---------- */
  function ritaFamilj(h) {
    var f = data && data.familj;
    if (!data) return tomt(h, 'Hämtar …');
    if (!f) return tomt(h, data.fel && data.fel.familj ? data.fel.familj + '.' : 'Bara ägaren ser familjens aktivitet.');
    h.replaceChildren();
    var skapat = f.skapat || [], medd = f.meddelanden || [], besok = f.besok || [];
    var dygn = Date.now() - 864e5;
    var idag = skapat.filter(function (x) { return x.t >= dygn; }).length + medd.filter(function (x) { return x.t >= dygn; }).length;
    stort(h, String(skapat.length + medd.length), (idag ? idag + ' senaste dygnet · ' : '') + 'saker till Ronny senaste veckan');
    if (liten(h)) return;
    var lista = el('ul', 'insikt-lista');
    skapat.slice(0, 4).forEach(function (x) {
      rad(lista, x.live ? 'ins-bra' : '', x.ny ? 'Nytt' : 'Ändrat', x.vem + (x.ny ? ' skapade ' : ' ändrade ') + x.vad + (x.titel ? ': ' + x.titel : ''),
        tid(x.t) + (x.live ? '' : ' · utkast, syns inte för Ronny ännu'));
    });
    // Meddelanden per person (texten visas aldrig här)
    var perVem = {};
    medd.forEach(function (m) { (perVem[m.vem] = perVem[m.vem] || []).push(m.t); });
    Object.keys(perVem).sort(function (a, b) { return perVem[b][0] - perVem[a][0]; }).slice(0, 3).forEach(function (v) {
      var n = perVem[v].length;
      rad(lista, 'ins-bra', 'Hälsning', v + ' skickade ' + (n === 1 ? 'ett meddelande' : n + ' meddelanden'), 'Senast ' + tid(perVem[v][0]));
    });
    besok.slice(0, 2).forEach(function (b) {
      rad(lista, '', 'Besök', (b.vilka || b.vem) + ' kommer ' + datumText(b.datum) + (b.tid ? ' kl ' + b.tid : ''), 'Inlagt av ' + b.vem);
    });
    if (!lista.children.length) rad(lista, 'ins-varning', 'Tips', 'Ingen har skapat något åt Ronny den senaste veckan');
    h.appendChild(lista);
  }

  /* ---------- Budgeten ---------- */
  function ritaBudget(h) {
    var b = data && data.budget;
    if (!data) return tomt(h, 'Hämtar budgeten …');
    if (!b) return tomt(h, data.fel && data.fel.budget ? data.fel.budget + '.' : 'Ingen budget ännu. Lägg in den under Ekonomi.');
    h.replaceChildren();
    var over = b.kvar < 0, takt = b.takt;
    stort(h, C.kr(Math.abs(b.kvar)).replace(',00', ''), (over ? 'över' : 'kvar') + ' av rörliga ' + C.kr(b.budget).replace(',00', '') + ' i ' +
      new Date(b.manad + '-15').toLocaleDateString('sv-SE', { month: 'long' }), over ? 'lv-exp' : '');
    // Mätare: hur mycket som gått åt, och var man borde vara efter dagarna som gått
    var m = el('div', 'eko-matare'), fyll = el('div', 'eko-matare-fyll'), pos = el('div', 'eko-matare-takt');
    var andel = b.budget ? b.utfall / b.budget : 0, borde = b.dagar ? b.dagarGatt / b.dagar : 0;
    fyll.style.width = Math.min(100, andel * 100) + '%';
    if (andel > 1) fyll.classList.add('over'); else if (andel > borde * 1.1) fyll.classList.add('varm');
    pos.style.left = Math.min(100, borde * 100) + '%';
    m.append(fyll, pos);
    h.appendChild(m);
    if (liten(h)) return;
    var lista = el('ul', 'insikt-lista');
    if (b.kvarPerDag != null && !over && b.dagar > b.dagarGatt) rad(lista, 'ins-bra', 'Per dag', C.kr(b.kvarPerDag).replace(',00', '') + ' kvar att använda per dag', (b.dagar - b.dagarGatt) + ' dagar kvar av månaden');
    if (takt != null && b.budget) {
      var mot = takt - b.budget;
      if (mot > b.budget * 0.05) rad(lista, 'ins-varning', 'Takt', 'I nuvarande takt landar månaden på ' + C.kr(takt).replace(',00', ''), C.kr(mot).replace(',00', '') + ' över budgeten');
      else rad(lista, 'ins-bra', 'Takt', 'I nuvarande takt landar månaden på ' + C.kr(takt).replace(',00', ''), 'Inom budgeten');
    }
    (b.over || []).slice(0, 3).forEach(function (o) { rad(lista, 'ins-varning', 'Över', o.k + ': ' + C.kr(o.over).replace(',00', '') + ' över'); });
    if (b.fasta && b.fasta.budget) rad(lista, '', 'Fasta', 'Fasta kostnader ' + C.kr(b.fasta.utfall).replace(',00', '') + ' av ' + C.kr(b.fasta.budget).replace(',00', ''));
    if (lista.children.length) h.appendChild(lista);
    if (b.senastData) h.appendChild(el('div', 'ins-detalj', 'Kontoutdrag till och med ' + new Date(b.senastData + 'T12:00').toLocaleDateString('sv-SE', { day: 'numeric', month: 'long' })));
  }

  function rita() {
    var r = host('ronny'), f = host('familj'), b = host('budget');
    if (r) ritaRonny(r);
    if (f) ritaFamilj(f);
    if (b) ritaBudget(b);
  }

  function hamta(c) {
    if (hamtar || Date.now() - senastForsok < 60000) return;
    hamtar = true; senastForsok = Date.now();
    c.api('oversikt').then(function (d) {
      data = d;
      try { localStorage.setItem(NYCKEL, JSON.stringify(d)); } catch (e) { /* fullt */ }
    }).catch(function () { /* visar det som finns sparat */ }).then(function () {
      hamtar = false;
      if (document.querySelector('[data-view="now"]:not([hidden])')) rita();
    });
  }

  function render(c) {
    C = c;
    rita();
    if (!data || Date.now() - (data.t || 0) > MAX_ALDER) hamta(c);
  }
  // Rensas vid utloggning (app.js tar bort hub:-nycklar); håll minnet i takt
  window.addEventListener('storage', function (e) { if (e.key === NYCKEL && !e.newValue) data = null; });

  window.HubOversikt = { render: render };
})();
