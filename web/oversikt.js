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

  /* Visning i kugghjulet: Auto | Nyckeltal | Lista | Växlande | Staplar/Ring (web/visning.js). Raderna byggs först
     som en lista med {cls, tagg, text, detalj}; Auto ritar som förut. */
  function radObj(rader, cls, tagg, text, detalj) { rader.push({ cls: cls, tagg: tagg, text: text, detalj: detalj }); }
  function ritaRader(h, rader) {
    if (!rader.length) return;
    var lista = el('ul', 'insikt-lista');
    rader.forEach(function (r) { rad(lista, r.cls, r.tagg, r.text, r.detalj); });
    h.appendChild(lista);
  }
  function visning(h, m) { return window.HubVisning && HubVisning.rita(h, m); }

  /* ---------- Ronnys dag ---------- */
  function ritaRonny(h) {
    var r = data && data.ronny;
    if (!data) return tomt(h, 'Hämtar Ronnys dag …');
    if (!r) return tomt(h, data.fel && data.fel.ronny ? data.fel.ronny + '.' : 'Bara ägaren ser Ronnys dag.');
    if (r.tom) return tomt(h, 'Ingen användning registrerad ännu.');
    var sedan = r.senast ? Date.now() - r.senast : null;
    var nuH = new Date().getHours();
    var graf = (r.timmar || []).map(function (s, i) {
      var klock = (nuH - 23 + i + 24) % 24;
      return { v: s / 60, cls: 'battery' + (i === 23 ? ' cur' : ''), label: i % 6 === 0 ? String(klock).padStart(2, '0') : '', title: String(klock).padStart(2, '0') + ':00: ' + minuter(s) };
    });
    var rader = [];
    (r.saker || []).slice(0, 3).forEach(function (s, i) {
      radObj(rader, i === 0 ? 'ins-bra' : '', i === 0 ? 'Mest' : 'Även', s.namn + ': ' + minuter(s.sek), s.mest ? 'Mest ' + s.mest : (s.ggr ? s.ggr + ' gånger' : ''));
    });
    (r.reakt || []).slice(0, 2).forEach(function (x) { radObj(rader, 'ins-bra', 'Gillade', x.text, tid(x.t)); });
    var vecka = (r.vecka || []).map(function (d) { return d.sek; }), snitt = vecka.length > 1 ? vecka.slice(0, -1).reduce(function (a, b) { return a + b; }, 0) / (vecka.length - 1) : 0;
    if (snitt > 300 && r.sek < snitt * 0.4) radObj(rader, 'ins-varning', 'Obs', 'Mindre på plattan än vanligt', 'Snitt ' + minuter(snitt) + ' per dag senaste veckan');
    else if (snitt > 300 && r.sek > snitt * 1.6) radObj(rader, 'ins-bra', 'Mycket', 'Mer på plattan än vanligt', 'Snitt ' + minuter(snitt) + ' per dag senaste veckan');
    if (sedan != null && sedan > 6 * 36e5 && nuH >= 10 && nuH < 21) radObj(rader, 'ins-varning', 'Obs', 'Ingen aktivitet på ' + Math.floor(sedan / 36e5) + ' timmar');
    var under = 'på plattan senaste dygnet' + (r.senast ? ' · senast ' + tid(r.senast) : '');
    var delar = (r.saker || []).slice(0, 6).map(function (s) { return { namn: s.namn, v: s.sek, text: minuter(s.sek) }; });
    if (visning(h, { varde: minuter(r.sek), under: under, graf: graf, rader: rader, delar: delar.length ? delar : null, fmt: function (x) { return Math.round(x) + ' min'; } })) return;
    h.replaceChildren();
    stort(h, minuter(r.sek), under);
    if (liten(h)) return;
    var g = el('div', 'kpi-graf ovs-graf');
    h.appendChild(g);
    HubDiagram.spark(g, graf, 'staplar');
    ritaRader(h, rader);
  }

  /* ---------- Familjen för Ronny ---------- */
  function ritaFamilj(h) {
    var f = data && data.familj;
    if (!data) return tomt(h, 'Hämtar …');
    if (!f) return tomt(h, data.fel && data.fel.familj ? data.fel.familj + '.' : 'Bara ägaren ser familjens aktivitet.');
    var skapat = f.skapat || [], medd = f.meddelanden || [], besok = f.besok || [];
    var dygn = Date.now() - 864e5;
    var idag = skapat.filter(function (x) { return x.t >= dygn; }).length + medd.filter(function (x) { return x.t >= dygn; }).length;
    var rader = [];
    skapat.slice(0, 4).forEach(function (x) {
      radObj(rader, x.live ? 'ins-bra' : '', x.ny ? 'Nytt' : 'Ändrat', x.vem + (x.ny ? ' skapade ' : ' ändrade ') + x.vad + (x.titel ? ': ' + x.titel : ''),
        tid(x.t) + (x.live ? '' : ' · utkast, syns inte för Ronny ännu'));
    });
    // Meddelanden per person (texten visas aldrig här)
    var perVem = {}, perPerson = {};
    medd.forEach(function (m) { (perVem[m.vem] = perVem[m.vem] || []).push(m.t); });
    skapat.concat(medd).forEach(function (x) { perPerson[x.vem] = (perPerson[x.vem] || 0) + 1; });
    Object.keys(perVem).sort(function (a, b) { return perVem[b][0] - perVem[a][0]; }).slice(0, 3).forEach(function (v) {
      var n = perVem[v].length;
      radObj(rader, 'ins-bra', 'Hälsning', v + ' skickade ' + (n === 1 ? 'ett meddelande' : n + ' meddelanden'), 'Senast ' + tid(perVem[v][0]));
    });
    besok.slice(0, 2).forEach(function (b) {
      radObj(rader, '', 'Besök', (b.vilka || b.vem) + ' kommer ' + datumText(b.datum) + (b.tid ? ' kl ' + b.tid : ''), 'Inlagt av ' + b.vem);
    });
    if (!rader.length) radObj(rader, 'ins-varning', 'Tips', 'Ingen har skapat något åt Ronny den senaste veckan');
    var under = (idag ? idag + ' senaste dygnet · ' : '') + 'saker till Ronny senaste veckan';
    var delar = Object.keys(perPerson).sort(function (a, b) { return perPerson[b] - perPerson[a]; }).map(function (v) { return { namn: v, v: perPerson[v], text: String(perPerson[v]) }; });
    if (visning(h, { varde: String(skapat.length + medd.length), under: under, rader: rader, delar: delar })) return;
    h.replaceChildren();
    stort(h, String(skapat.length + medd.length), under);
    if (liten(h)) return;
    ritaRader(h, rader);
  }

  /* ---------- Budgeten ---------- */
  function ritaBudget(h) {
    var b = data && data.budget;
    if (!data) return tomt(h, 'Hämtar budgeten …');
    if (!b) return tomt(h, data.fel && data.fel.budget ? data.fel.budget + '.' : 'Ingen budget ännu. Lägg in den under Ekonomi.');
    var over = b.kvar < 0, takt = b.takt, kr0 = function (x) { return C.kr(x).replace(',00', ''); };
    var varde = kr0(Math.abs(b.kvar)), under = (over ? 'över' : 'kvar') + ' av rörliga ' + kr0(b.budget) + ' i ' +
      new Date(b.manad + '-15').toLocaleDateString('sv-SE', { month: 'long' });
    var andel = b.budget ? b.utfall / b.budget : 0, borde = b.dagar ? b.dagarGatt / b.dagar : 0;
    var rader = [];
    if (b.kvarPerDag != null && !over && b.dagar > b.dagarGatt) radObj(rader, 'ins-bra', 'Per dag', kr0(b.kvarPerDag) + ' kvar att använda per dag', (b.dagar - b.dagarGatt) + ' dagar kvar av månaden');
    if (takt != null && b.budget) {
      var mot = takt - b.budget;
      if (mot > b.budget * 0.05) radObj(rader, 'ins-varning', 'Takt', 'I nuvarande takt landar månaden på ' + kr0(takt), kr0(mot) + ' över budgeten');
      else radObj(rader, 'ins-bra', 'Takt', 'I nuvarande takt landar månaden på ' + kr0(takt), 'Inom budgeten');
    }
    (b.over || []).slice(0, 3).forEach(function (o) { radObj(rader, 'ins-varning', 'Över', o.k + ': ' + kr0(o.over) + ' över'); });
    if (b.fasta && b.fasta.budget) radObj(rader, '', 'Fasta', 'Fasta kostnader ' + kr0(b.fasta.utfall) + ' av ' + kr0(b.fasta.budget));
    var delar = [{ namn: 'Använt', v: Math.max(0, b.utfall || 0), text: kr0(b.utfall || 0), cls: over ? 'f-exp' : 'f1' }, { namn: 'Kvar', v: Math.max(0, b.kvar || 0), text: kr0(Math.max(0, b.kvar || 0)), cls: 'f0' }];
    if (visning(h, { varde: varde, under: under, cls: over ? 'lv-exp' : '', rader: rader, delar: delar, matare: { andel: andel, borde: borde } })) return;
    h.replaceChildren();
    stort(h, varde, under, over ? 'lv-exp' : '');
    // Mätare: hur mycket som gått åt, och var man borde vara efter dagarna som gått
    var m = el('div', 'eko-matare'), fyll = el('div', 'eko-matare-fyll'), pos = el('div', 'eko-matare-takt');
    fyll.style.width = Math.min(100, andel * 100) + '%';
    if (andel > 1) fyll.classList.add('over'); else if (andel > borde * 1.1) fyll.classList.add('varm');
    pos.style.left = Math.min(100, borde * 100) + '%';
    m.append(fyll, pos);
    h.appendChild(m);
    if (liten(h)) return;
    ritaRader(h, rader);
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
