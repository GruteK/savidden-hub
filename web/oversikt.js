/* Översikten som översikt av allt (Niklas 2026-12-17): insiktskort för Ronnys dag, vad familjen gjort för Ronny
 * och månadens budget, bredvid el och sol. Datan kommer från backend-åtgärden "oversikt" (bara läsning; Ronnyhub
 * ändras aldrig). Svaret sparas lokalt så att korten syns direkt, och hämtas om högst var femte minut.
 * Korten: article.kort med data-id ronny, familj, budget och elrakning i sektionen now (index.html). */
(function () {
  'use strict';
  var NYCKEL = 'hub:oversikt', MAX_ALDER = 5 * 60000;
  var data = null, hamtar = false, senastForsok = 0, felet = '';
  try { data = JSON.parse(localStorage.getItem(NYCKEL) || 'null'); } catch (e) { data = null; }

  var C;   // core från app.js
  function el(tag, cls, text) { return C.el(tag, cls, text); }
  function $(id) { return document.getElementById(id); }
  function host(id) { var k = HubKort.visad('now', id); return k && k.querySelector('.ovs'); }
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
     som en lista med {cls, tagg, text, detalj, oppna}; Auto ritar som förut. */
  function radObj(rader, cls, tagg, text, detalj, oppna) { rader.push({ cls: cls, tagg: tagg, text: text, detalj: detalj, oppna: oppna }); }
  function ritaRader(h, rader) {
    if (!rader.length) return;
    HubVisning.lista(h, rader);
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
        tid(x.t) + (x.live ? '' : ' · utkast, syns inte för Ronny ännu'), x.id ? function () { oppnaInlagg(x); } : null);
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

  /* Popupen med ett quiz, bildspel, minne eller veckans fråga (Niklas 2026-12-27). Bara att titta på: inget skickas till Ronnys sida.
     Bilderna hämtas direkt från Drive utan referrer. De är redan delade med länk för Ronnys platta. */
  var inlagg = null, oppet = '', bladdra = null;
  function oppnaInlagg(x) {
    if (!inlagg) {
      var d = el('dialog', 'rc-dlg mk-dlg ri-dlg'), topp = el('div', 'mk-dlg-topp'), stang = el('button', 'kp-stang', '×');
      inlagg = { dlg: d, vem: el('div', 'mk-vem'), kropp: el('div', 'mk-dlg-kropp ri-kropp') };
      stang.type = 'button'; stang.setAttribute('aria-label', 'Stäng');
      stang.addEventListener('click', function () { d.close(); });
      topp.append(inlagg.vem, stang);
      d.append(topp, inlagg.kropp);
      // Ett tryck utanför stänger, men inte ett drag som börjar inne i popupen
      var utanfor = false;
      d.addEventListener('pointerdown', function (e) { utanfor = e.target === d; });
      d.addEventListener('pointercancel', function () { utanfor = false; });
      d.addEventListener('click', function (e) { var ut = utanfor && e.detail > 0; utanfor = false; if (ut) d.close(); });
      d.addEventListener('keydown', function (e) {
        if (!bladdra || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
        e.preventDefault(); bladdra(e.key === 'ArrowRight' ? 1 : -1);
      });
      d.addEventListener('close', function () { oppet = ''; bladdra = null; inlagg.kropp.replaceChildren(); });
      document.body.appendChild(d);
    }
    var r = inlagg, nyckel = oppet = x.id + ':' + Date.now();   // ett sent svar ska inte hamna i en annan popup
    bladdra = null;
    r.dlg.setAttribute('aria-label', x.titel || x.vad);
    r.vem.replaceChildren(el('strong', null, x.titel || x.vad), el('span', 'muted small', x.vem + ' · ' + tid(x.t) + (x.live ? '' : ' · utkast')));
    r.kropp.replaceChildren(el('p', 'muted', 'Hämtar …'));
    r.dlg.showModal();
    C.api('ronnyInnehall', { id: x.id }).then(function (s) {
      if (oppet === nyckel) { r.kropp.replaceChildren(); ritaInlagg(r.kropp, s); r.kropp.scrollTop = 0; }
    }).catch(function (e) {
      if (oppet === nyckel) r.kropp.replaceChildren(el('p', 'muted', e.message));
    });
  }
  function ritaInlagg(h, s) {
    if (s.typ === 'minne') { h.appendChild(el('p', 'ri-minne', s.text)); return; }
    if (s.typ === 'bildspel') {
      if (s.bilder.length) bladdra = bildspel(h, s.bilder); else h.appendChild(el('p', 'muted', 'Bildspelet har inga bilder.'));
      return;
    }
    var fr = s.fragor || [];
    if (!fr.length) h.appendChild(el('p', 'muted', 'Det finns inga frågor.'));
    fr.forEach(function (f, i) {
      var b = el('section', 'ri-fraga');
      if (fr.length > 1) b.appendChild(el('div', 'ins-rub', 'Fråga ' + (i + 1) + ' av ' + fr.length));
      b.appendChild(el('h3', null, f.fraga));
      if (f.bilder.length) { var steg = bildspel(b, f.bilder); if (fr.length === 1) bladdra = steg; }
      if (f.svar.length) {
        var ul = el('ul', 'ri-svar');
        f.svar.forEach(function (t, n) {
          var li = el('li', n === f.ratt ? 'ratt' : '', t);
          if (n === f.ratt) li.appendChild(el('span', null, 'Rätt svar'));
          ul.appendChild(li);
        });
        b.appendChild(ul);
      } else if (!f.facit) b.appendChild(el('p', 'muted', 'Öppen fråga, Ronny svarar med egna ord.'));
      [['Svar', f.facit], ['Ledtråd', f.ledtrad], ['Berättelse', f.berattelse]].forEach(function (p) {
        if (!p[1]) return;
        var rad = el('p', 'ri-mer'); rad.append(el('b', null, p[0]), ' ' + p[1]); b.appendChild(rad);
      });
      h.appendChild(b);
    });
  }
  /* En bild i taget med knappar, svep och piltangenter. Returnerar steg(±1), eller null när det bara finns en bild. */
  function bildspel(h, bilder) {
    var i = 0, box = el('div', 'ri-spel'), ram = el('div', 'ri-ram'), text = el('p', 'ri-text'), rad = el('div', 'ri-rad'), nr = el('span', 'muted small');
    function bild(n) {
      var b = new Image(); b.referrerPolicy = 'no-referrer'; b.draggable = false;
      b.alt = bilder[n].text || 'Bild ' + (n + 1) + ' av ' + bilder.length;
      b.src = 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(bilder[n].id) + '&sz=w1600';
      return b;
    }
    function visa() {
      var b = bild(i);
      b.addEventListener('error', function () { if (b.isConnected) b.replaceWith(el('p', 'muted', 'Bilden gick inte att hämta.')); });
      ram.replaceChildren(b);
      text.textContent = bilder[i].text;
      nr.textContent = (i + 1) + ' av ' + bilder.length;
      if (bilder.length > 1) bild((i + 1) % bilder.length);   // nästa bild hämtas i förväg
    }
    function steg(d) { i = (i + d + bilder.length) % bilder.length; visa(); }
    box.append(ram, text);
    if (bilder.length > 1) {
      [['Förra', -1], ['Nästa', 1]].forEach(function (k) {
        var b = el('button', 'knapp', k[0]); b.type = 'button';
        b.addEventListener('click', function () { steg(k[1]); });
        rad.appendChild(b);
      });
      rad.insertBefore(nr, rad.lastChild); nr.setAttribute('aria-live', 'polite');
      box.appendChild(rad);
      var x0 = null;
      ram.addEventListener('pointerdown', function (e) { x0 = e.isPrimary ? e.clientX : null; });
      ram.addEventListener('pointerup', function (e) { var dx = x0 == null ? 0 : e.clientX - x0; x0 = null; if (Math.abs(dx) > 40) steg(dx < 0 ? 1 : -1); });
      ram.addEventListener('pointercancel', function () { x0 = null; });
    }
    h.appendChild(box); visa();
    return bilder.length > 1 ? steg : null;
  }

  /* ---------- Budgeten ---------- */
  /** Vad månadens rörliga utgifter landar på om ni fortsätter som hittills. b.takt är något annat: vad som borde vara använt i dag.
      Räknas på dagarna som finns i kontoutdragen, annars ser en månad med gamla uppgifter för billig ut. null = för få dagar (under 5) att räkna på. */
  function landar(b) {
    var d = b.dagarGatt, s = b.senastData;
    if (s && s.slice(0, 7) <= b.manad) d = s.slice(0, 7) === b.manad ? Math.min(d, +s.slice(8, 10)) : 0;
    return d >= 5 ? { kr: b.utfall / d * b.dagar, dagar: d } : null;
  }
  function ritaBudget(h) {
    var b = data && data.budget;
    if (!data) return tomt(h, 'Hämtar budgeten …');
    if (!b) return tomt(h, data.fel && data.fel.budget ? data.fel.budget + '.' : 'Ingen budget ännu. Lägg in den under Ekonomi.');
    var over = b.kvar < 0, prognos = landar(b), kr0 = function (x) { return C.kr(x).replace(',00', ''); };
    var varde = kr0(Math.abs(b.kvar)), under = (over ? 'över' : 'kvar') + ' av rörliga ' + kr0(b.budget) + ' i ' +
      new Date(b.manad + '-15').toLocaleDateString('sv-SE', { month: 'long' });
    var andel = b.budget ? b.utfall / b.budget : 0, borde = b.dagar ? b.dagarGatt / b.dagar : 0;
    HubTema.krans(h, andel);
    var rader = [];
    if (b.kvarPerDag != null && !over && b.dagar > b.dagarGatt) radObj(rader, 'ins-bra', 'Per dag', kr0(b.kvarPerDag) + ' kvar att använda per dag', (b.dagar - b.dagarGatt) + ' dagar kvar av månaden');
    if (prognos && b.budget) {
      var land = Math.round(prognos.kr), mot = land - b.budget;
      radObj(rader, mot > 0 ? 'ins-varning' : 'ins-bra', 'Takt', 'I nuvarande takt landar månaden på ' + kr0(land), mot > 0 ? kr0(mot) + ' över budgeten' : 'Inom budgeten');
    } else if (b.budget) radObj(rader, '', 'Takt', 'Prognosen kommer när fem dagar finns med i kontoutdragen');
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

  /* ---------- Elräkningen (Niklas 2026-12-27) ---------- */
  function manadNamn(ym, medAr) { return new Date(ym + '-15T12:00').toLocaleDateString('sv-SE', medAr ? { month: 'long', year: 'numeric' } : { month: 'long' }); }
  /** Tibber och elnätet tillsammans, räknat i backend/Elrakning.js. Solcellsinstallationen ingår inte. */
  function ritaElrakning(h) {
    var e = data && data.el, r = e && e.rakning;
    if (!data || (!e && !(data.fel && data.fel.el))) return tomt(h, 'Hämtar elräkningen …');
    if (!r) return tomt(h, e ? 'Prognosen kommer när det finns en hel dag med förbrukning.' : data.fel.el + '.');
    var kr0 = function (x) { return C.nf(0).format(x) + ' kr'; };
    var varde = kr0(r.kr), under = 'ungefär för hela ' + manadNamn(e.manad), rader = [];
    function mot(x, namn) {
      if (!x) return;
      var d = r.kr - x.kr, mer = d > 0;
      radObj(rader, mer && d > x.kr * 0.05 ? 'ins-varning' : mer ? '' : 'ins-bra', mer ? 'Mer' : 'Mindre', kr0(Math.abs(d)) + (mer ? ' mer' : ' mindre') + ' än ' + namn,
        namn.charAt(0).toUpperCase() + namn.slice(1) + (x.betald ? ' kostade ' : ' väntas kosta ') + kr0(x.kr));
    }
    if (r.forra) mot(r.forra, manadNamn(r.forra.manad));
    if (r.ifjol) mot(r.ifjol, manadNamn(r.ifjol.manad, true));
    radObj(rader, '', 'Hittills', kr0(r.hittillsKr) + ' efter ' + e.helaDagar + (e.helaDagar === 1 ? ' dag' : ' dagar'), e.dagar - e.helaDagar + ' dagar kvar att räkna');
    if (r.natKr == null) radObj(rader, 'ins-varning', 'Obs', 'Bara elen från Tibber', 'Ingen betald räkning från elnätet hittades i Ekonomi, så nätavgiften ingår inte');
    else radObj(rader, '', 'Ingår', 'Tibber ' + kr0(r.elKr) + ', Vattenfall ' + kr0(r.natKr), 'Vattenfall räknas ur den senast betalda räkningen');
    var delar = [{ namn: 'Tibber', v: r.elKr, text: kr0(r.elKr), cls: 'f1' }];
    if (r.natKr != null) delar.push({ namn: 'Vattenfall', v: r.natKr, text: kr0(r.natKr), cls: 'f0' });
    var andel = r.kr ? r.hittillsKr / r.kr : 0, borde = e.helaDagar / e.dagar;
    HubTema.krans(h, andel);
    if (visning(h, { varde: varde, under: under, rader: rader, delar: delar, matare: { andel: Math.min(1, andel), borde: borde } })) return;
    h.replaceChildren();
    stort(h, varde, under);
    var m = el('div', 'eko-matare'), fyll = el('div', 'eko-matare-fyll');
    fyll.style.width = Math.min(100, andel * 100) + '%';
    m.appendChild(fyll);
    h.appendChild(m);
    if (!liten(h)) ritaRader(h, rader);
  }

  function rita() {
    var r = host('ronny'), f = host('familj'), b = host('budget'), x = host('elrakning');
    if (r) ritaRonny(r);
    if (f) ritaFamilj(f);
    if (b) ritaBudget(b);
    if (x) ritaElrakning(x);
  }

  function hamta(c) {
    if (hamtar || Date.now() - senastForsok < 60000) return;
    hamtar = true; senastForsok = Date.now();
    c.api('oversikt').then(function (d) {
      data = d; felet = '';
      try { localStorage.setItem(NYCKEL, JSON.stringify(d)); } catch (e) { /* fullt */ }
    }).catch(function (e) { felet = e && e.message || 'Hubben svarar inte'; /* visar det som finns sparat */ }).then(function () {
      hamtar = false;
      rita();
    });
  }

  function render(c) {
    C = c;
    if (!['ronny', 'familj', 'budget', 'elrakning'].some(host)) return;
    rita();
    if (!data || Date.now() - (data.t || 0) > MAX_ALDER) hamta(c);
  }
  // Rensas vid utloggning (app.js tar bort hub:-nycklar); håll minnet i takt
  window.addEventListener('storage', function (e) { if (e.key === NYCKEL && !e.newValue) data = null; });

  /* ---------- Samlad info bakom kortens ikon (kortinfo.js) ---------- */
  function info(id, kallan, fn) {
    HubKortInfo.reg(['now.' + id], function () {
      var del = data && data[id === 'elrakning' ? 'el' : id], m = del && fn(del) || {};
      m.kallor = [HubKortInfo.kalla(kallan, data && data.t, felet || data && data.fel && data.fel[id === 'elrakning' ? 'el' : id])];
      return m;
    });
  }
  function kr0(x) { return C.nf(0).format(x) + ' kr'; }
  info('ronny', 'Ronnys hub', function (r) {
    if (r.tom) return { rader: [['Användning', 'Inget registrerat ännu']] };
    var v = (r.vecka || []).map(function (d) { return d.sek; }).slice(0, -1), timmar = (r.timmar || []).filter(function (s) { return s > 0; }).length;
    return {
      tal: [[minuter(r.sek), 'senaste dygnet'], [r.senast ? tid(r.senast) : '–', 'senast aktiv']],
      rader: [v.length ? ['Snitt per dag', minuter(v.reduce(function (a, b) { return a + b; }, 0) / v.length)] : null, ['Aktiva timmar', timmar + ' av 24']]
        .concat((r.saker || []).slice(0, 4).map(function (s) { return [s.namn, minuter(s.sek)]; }), (r.reakt || []).length ? [['Gillade', r.reakt.length + (r.reakt.length === 1 ? ' sak' : ' saker')]] : [])
    };
  });
  info('familj', 'Ronnys hub', function (f) {
    var s = f.skapat || [], m = f.meddelanden || [], b = f.besok || [], utkast = s.filter(function (x) { return !x.live; }).length, per = {};
    s.concat(m).forEach(function (x) { per[x.vem] = (per[x.vem] || 0) + 1; });
    return {
      tal: [[String(s.length), 'inlägg senaste veckan'], [String(m.length), 'hälsningar'], [String(b.length), 'besök inlagda']],
      rader: [utkast ? ['Utkast som inte syns än', String(utkast), 'obs'] : null, b[0] ? ['Nästa besök', (b[0].vilka || b[0].vem) + ', ' + datumText(b[0].datum)] : null]
        .concat(Object.keys(per).sort(function (x, y) { return per[y] - per[x]; }).slice(0, 4).map(function (v) { return [v, per[v] + (per[v] === 1 ? ' sak' : ' saker')]; }))
    };
  });
  info('budget', 'Ekonomi', function (b) {
    var over = b.over || [];
    return {
      tal: [[kr0(b.kvar), 'kvar', b.kvar < 0 ? 'fel' : ''], [kr0(b.utfall), 'använt av ' + kr0(b.budget)], [String(b.dagar - b.dagarGatt), 'dagar kvar']],
      rader: [b.kvarPerDag != null && b.kvar > 0 ? ['Kvar per dag', kr0(b.kvarPerDag)] : null, b.takt != null ? ['Borde vara använt i dag', kr0(b.takt), b.utfall > b.takt ? 'obs' : 'bra'] : null, landar(b) ? ['Månaden landar på', kr0(landar(b).kr), landar(b).kr > b.budget ? 'obs' : 'bra'] : null,
        b.fasta && b.fasta.budget ? ['Fasta kostnader', kr0(b.fasta.utfall) + ' av ' + kr0(b.fasta.budget)] : null, ['Kategorier över budget', over.length ? over.map(function (o) { return o.k; }).join(', ') : 'Ingen', over.length ? 'obs' : 'bra'],
        b.senastData ? ['Kontoutdrag till och med', new Date(b.senastData + 'T12:00').toLocaleDateString('sv-SE', { day: 'numeric', month: 'long' })] : null]
    };
  });
  info('elrakning', 'Tibber och Ekonomi', function (e) {
    var r = e.rakning;
    if (!r) return { rader: [['Prognos', 'Kommer efter en hel dag med förbrukning']] };
    return {
      tal: [[kr0(r.kr), 'väntas hela ' + manadNamn(e.manad)], [kr0(r.hittillsKr), 'hittills'], [String(e.dagar - e.helaDagar), 'dagar kvar']],
      rader: [['Tibber', kr0(r.elKr)], ['Vattenfall', r.natKr == null ? 'Ingen betald räkning hittad' : kr0(r.natKr), r.natKr == null ? 'obs' : ''], e.helaDagar ? ['Snitt per dag', kr0(r.hittillsKr / e.helaDagar)] : null,
        r.forra ? [versalForst(manadNamn(r.forra.manad)), kr0(r.forra.kr)] : null, r.ifjol ? [versalForst(manadNamn(r.ifjol.manad, true)), kr0(r.ifjol.kr)] : null]
    };
  });
  function versalForst(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  window.HubOversikt = { render: render };
})();
