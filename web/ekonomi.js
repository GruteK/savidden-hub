/* Savidden Hub – avdelningen Ekonomi. Samma inloggning och design som resten av hubben.
 * Ekonomidata sparas aldrig i webbläsaren (ingen localStorage), bara i minnet medan sidan är öppen. */
(function () {
  'use strict';

  var CFG = window.HUB_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var TOKEN_KEY = 'hub:token';
  var token = localStorage.getItem(TOKEN_KEY);
  if (!token) { location.replace('./?till=ekonomi'); return; }

  var state = { view: 'eo', ar: String(new Date().getFullYear()), vem: 'alla', start: null, d: {}, visa: 200, konto: null, arAlla: false };

  /* ---------- Visningsläge (samma som hubben) ---------- */
  function pickMode() {
    var forced = localStorage.getItem('hub:mode'), w = window.innerWidth;
    if (forced === 'desktop' && w < 700) forced = 'mobile'; // datorläget får inte låsa en telefon
    if (forced === 'desktop' || forced === 'tablet' || forced === 'mobile') return forced;
    return w < 700 ? 'mobile' : w < 1200 && matchMedia('(pointer: coarse)').matches ? 'tablet' : 'desktop';
  }
  document.documentElement.dataset.mode = pickMode();
  var rt;
  window.addEventListener('resize', function () {
    document.documentElement.dataset.mode = pickMode();
    clearTimeout(rt); rt = setTimeout(renderAll, 200);
  });

  /* ---------- API ---------- */
  function api(action, params) {
    return HubLaddar.folj(fetch(CFG.apiUrl, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, params: params || {}, token: token }), redirect: 'follow', credentials: 'omit'
    }).then(function (r) { return r.json(); }), action).then(function (res) {
      if (res.ok) return res.data;
      // "Fel nyckel" kommer från launcherns väg: hubbens kod är äldre än sidan. Det säger inget om inloggningen, så ingen loggas ut (2026-12-29).
      if (res.status === 401 && res.error === 'Fel nyckel') throw new Error('Hubben håller på att uppdateras. Försök igen om några minuter.');
      if (res.status === 401) { localStorage.removeItem(TOKEN_KEY); location.replace('./?till=ekonomi'); }
      var e = new Error(res.error || 'Fel från servern'); e.status = res.status; throw e;
    });
  }

  /* ---------- Hjälp (delas med hubbens flik Ekonomi, ekokort.js) ---------- */
  var K = window.HubEkoRakna, V = window.HubEkoVyer, FTG = window.HubEkoFtg, SKRIV = window.HubEkoSkriv, INST = window.HubEkoInst;
  var E = window.HubEkoKort, nf = E.nf, kr = E.kr, el = E.el, tabell = E.tabell, MAN = E.MAN, manNamn = E.manNamn, datum = E.datum, summa = E.summa;
  function card(label, value, sub, cls) {
    var c = el('div', 'card'); c.appendChild(el('div', 'label', label));
    c.appendChild(el('div', 'value' + (cls ? ' ' + cls : ''), value)); if (sub) c.appendChild(el('div', 'sub', sub)); return c;
  }
  function fill(id, nodes) { var h = $(id); h.replaceChildren.apply(h, nodes); }
  /* ---------- Data ---------- */
  function allaRader() { return E.rader(state.d.trans, state.vem); }
  function personNamn(id) { var p = (state.start.personer || []).filter(function (x) { return x.id === id; })[0]; return p ? p.namn : id; }
  /** Rader som ingen regel träffat: standardkategorin eller standardstället, och inget eget val. */
  function utanRegel(x) {
    var r = x.r, d = (state.d.trans.standard || {})[x.pid] || {};
    if (r[4] === 'Utgift') return (!!d.exp && r[3] === d.exp && !r[6]) || (!!d.place && r[2] === d.place && !r[9]);
    return r[4] === 'Inkomst' && !!d.inc && r[3] === d.inc && !r[6];
  }
  /* ---------- Transaktioner ---------- */
  function renderTrans() {
    var t = state.d.trans; if (!t) return;
    var kats = {};
    allaRader().forEach(function (x) { if (x.r[3]) kats[x.r[3]] = 1; });
    var sel = $('et-kat'), cur = sel.value;
    var opts = [el('option', null, 'Alla kategorier')]; opts[0].value = '';
    Object.keys(kats).sort(function (a, b) { return a.localeCompare(b, 'sv'); }).forEach(function (k) { var o = el('option', null, k); o.value = k; opts.push(o); });
    sel.replaceChildren.apply(sel, opts); sel.value = cur;
    var q = $('et-sok').value.trim().toLowerCase(), kat = sel.value, typ = $('et-typ').value, fr = $('et-fran').value, ti = $('et-till').value, minst = parseKr($('et-min').value) || 0, utan = $('et-utan').checked;
    var rader = allaRader().filter(function (x) {
      var r = x.r;
      if (minst && Math.abs(r[5]) < minst) return false;
      if (utan && !utanRegel(x)) return false;
      if (kat && r[3] !== kat) return false;
      if (typ && r[4] !== typ) return false;
      if (fr && r[0] < fr) return false;
      if (ti && r[0] > ti) return false;
      if (!fr && !ti && !q && state.ar && r[0].slice(0, 4) !== state.ar) return false;
      if (q && (r[1] + ' ' + r[2] + ' ' + r[3] + ' ' + (r[7] || '') + ' ' + (r[8] || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(function (a, b) { return a.r[0] < b.r[0] ? 1 : a.r[0] > b.r[0] ? -1 : 0; });
    var s = summa(rader);
    fill('et-cards', [card('Träffar', nf(0).format(rader.length)), card('Utgifter', kr(s.utg)), card('Inkomster', kr(s.ink)),
      card('Netto', kr(s.ink - s.utg), 'inkomster minus utgifter', s.ink - s.utg < 0 ? 'bad' : 'good')]);
    $('et-info').textContent = (!fr && !ti && !q ? state.ar + ', ' : '') + 'nyast först';
    tabell('et-tabell', ['Datum', 'Företag', 'Beskrivning', 'Kategori', 'Vem', 'Typ', 'Belopp'], rader.slice(0, state.visa).map(function (x) {
      var r = x.r; return [r[0], r[2], r[7] || r[1], r[3], x.vem, r[10] && r[4] !== 'Företaget' ? 'Överföring' : r[4], kr(r[5], 2)];
    }), [6]);
    $('et-fler').hidden = rader.length <= state.visa;
    state.etRader = rader.slice(0, state.visa);
    $('et-tabell').querySelectorAll('tr').forEach(function (tr, i) { if (i && state.etRader[i - 1]) { tr.className = 'klick'; tr.tabIndex = 0; tr.title = 'Klicka för att ändra'; } });
  }
  $('et-tabell').addEventListener('click', function (e) {
    var tr = e.target.closest('tr.klick'); if (!tr) return;
    var i = Array.prototype.indexOf.call(tr.parentNode.children, tr) - 1; if (state.etRader[i]) oppnaTx(state.etRader[i]);
  });
  $('et-tabell').addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('tr.klick')) { e.preventDefault(); e.target.click(); } });
  var sokTimer;
  $('et-form').addEventListener('input', function () { clearTimeout(sokTimer); sokTimer = setTimeout(function () { state.visa = 200; renderTrans(); relayout(); }, 150); });
  $('et-form').addEventListener('submit', function (e) { e.preventDefault(); });
  $('et-fler').addEventListener('click', function () { state.visa += 500; renderTrans(); relayout(); });

  /* ---------- Konton ---------- */
  function renderKonton() {
    var k = state.d.konton; if (!k) return;
    var lista = k.konton.filter(function (x) { return state.vem === 'alla' || x.agare === state.vem; });
    fill('ek-cards', lista.map(function (x) {
      return card(x.namn + ' · ' + (x.agare === 'gem' ? 'Gemensamt' : personNamn(x.agare)), x.senast && x.senast.saldo != null ? kr(x.senast.saldo) : nf(0).format(x.antal) + ' rader',
        x.senast ? 'senast ' + datum(x.senast.d) : 'ingen data');
    }));
    if (!state.konto || !lista.some(function (x) { return x.id === state.konto; })) state.konto = lista[0] && lista[0].id;
    fill('ek-val', lista.map(function (x) { var b = el('button', x.id === state.konto ? 'active' : null, x.namn); b.type = 'button'; b.dataset.konto = x.id; return b; }));
    var vald = lista.filter(function (x) { return x.id === state.konto; })[0];
    $('ek-man-info').textContent = vald ? vald.namn + ', senaste 24 månaderna' : '';
    tabell('ek-tabell', ['Månad', 'In', 'Ut', 'Antal', 'Saldo vid månadens slut'], vald ? vald.manader.slice().reverse().map(function (m) {
      return [manNamn(m.m), kr(m.inn), kr(m.ut), m.n, m.saldo == null ? '–' : kr(m.saldo)];
    }) : [], [1, 2, 3, 4]);
  }
  $('ek-val').addEventListener('click', function (e) { var b = e.target.closest('button[data-konto]'); if (b) { state.konto = b.dataset.konto; renderKonton(); relayout(); } });

  /* ---------- Skatt ---------- */
  function renderSkatt() {
    var s = state.d.skatt; if (!s) return;
    var host = $('ex-innehall'), delar = [];
    s.personer.filter(function (p) { return state.vem === 'alla' || p.id === state.vem; }).forEach(function (p) {
      var Y = p.ar[state.ar];
      delar.push(el('h3', null, p.namn));
      if (!Y) { delar.push(el('p', 'dov', 'Inga Avanza-transaktioner ' + state.ar + '.')); return; }
      var w = el('div', 'table-wrap'), t = el('table'); t.id = 'ex-' + p.id; w.appendChild(t); delar.push(w);
      var w2 = el('div', 'table-wrap'), t2 = el('table'); t2.id = 'ex2-' + p.id; w2.appendChild(t2); delar.push(w2);
    });
    host.replaceChildren.apply(host, delar.length ? delar : [el('p', 'dov', 'Ingen har Avanza-data.')]);
    s.personer.forEach(function (p) {
      var Y = p.ar[state.ar]; if (!Y || !$('ex-' + p.id)) return;
      tabell('ex-' + p.id, ['Konto', 'Insättningar', 'Uttag', 'Ränta', 'Skatt', 'Resultat sälj', 'Rader'], Object.keys(Y.konton).sort().map(function (k) {
        var A = Y.konton[k]; return [k, kr(A.inn), kr(A.ut), kr(A.ranta, 2), kr(A.skatt, 2), kr(A.res, 2), A.n];
      }), [1, 2, 3, 4, 5, 6]);
      tabell('ex2-' + p.id, ['Typ', 'Summa', 'Antal'], Object.keys(Y.typer).sort().map(function (k) { return [k, kr(Y.typer[k].s, 2), Y.typer[k].n]; }), [1, 2]);
    });
  }

  /* ---------- Flytt (bara ägaren) ---------- */
  function renderFlytt() {
    var s = state.start;
    $('ey-status').textContent = !s ? '' : s.flyttad ? 'Flyttad ' + new Date(s.flyttadTid).toLocaleString('sv-SE') + '.'
      : s.konfigurerad ? 'Inte flyttad än. Allt är förberett.' : 'Lägg först in EKO_KONFIG i hubbens Script Properties.';
    $('ey-kontroll').disabled = !s || !s.flyttad;
  }
  function visaResultat(nodes) { fill('ey-resultat', nodes); relayout(); }
  $('ey-kontroll').addEventListener('click', function () {
    var b = $('ey-kontroll'); b.disabled = true; visaResultat([el('p', 'dov', 'Jämför…')]);
    api('ekoKontroll').then(function (lista) {
      b.disabled = false;
      var nodes = [];
      lista.forEach(function (p) {
        var ok = !p.olika && !p.saknasIArket && !p.saknasIHubben;
        nodes.push(el('h3', ok ? 'good' : 'bad', p.person + (ok ? ': allt stämmer' : ': skillnader')));
        nodes.push(el('div', 'small', p.raderArk + ' rader i arket, ' + p.raderHubben + ' i hubben. Olika kategorisering: ' + p.olika +
          '. Förklarade (regel som arket hoppar över): ' + (p.forklarade || 0) + '. Bara i hubben: ' + p.saknasIArket + '. Bara i arket: ' + p.saknasIHubben + '.'));
        p.exempel.forEach(function (x) {
          nodes.push(el('div', 'small dov', x.datum + ' ' + x.beskrivning + ' ' + kr(x.belopp, 2) + ': arket ' + x.ark.join(' / ') + ', hubben ' + x.hubben.join(' / ')));
        });
        (p.bara || []).forEach(function (x) {
          nodes.push(el('div', 'small dov', x['var'] + ': ' + (x.nyckel || (x.datum + ' ' + x.beskrivning + ' ' + kr(x.belopp, 2)))));
        });
      });
      visaResultat(nodes);
    }).catch(function (e) { b.disabled = false; visaResultat([el('p', 'error', e.message)]); });
  });

  /* ---------- Importera kontoutdrag (samma tolkning som gamla appen) ---------- */
  function iso(v) {
    function p2(n) { return ('0' + n).slice(-2); }
    if (v instanceof Date) { var d = new Date(v.getTime() + 12 * 3600e3); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }
    if (typeof v === 'number' && v > 20000 && v < 80000) { var d2 = new Date(Math.round((v - 25569) * 864e5)); return d2.getUTCFullYear() + '-' + p2(d2.getUTCMonth() + 1) + '-' + p2(d2.getUTCDate()); }
    var s = String(v == null ? '' : v).trim(), m = s.match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0];
    m = s.match(/^(\d{4})(\d{2})(\d{2})$/); if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = s.match(/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/); if (m) return m[3] + '-' + p2(m[2]) + '-' + p2(m[1]);
    return '';
  }
  function tal(v) {
    if (typeof v === 'number') return v;
    var s = String(v == null ? '' : v).replace(/[−–]/g, '-').replace(/[\s ]/g, '').replace(/kr$/i, '');
    if (s === '') return null;
    if (s.indexOf(',') > -1 && s.indexOf('.') > -1) s = s.replace(/\./g, '');
    s = s.replace(',', '.'); var n = parseFloat(s); return isNaN(n) ? null : n;
  }
  function txt(v) { return String(v == null ? '' : v).trim(); }
  function tolkaCsv(text) {
    text = text.replace(/^﻿/, '');
    var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); }).slice(0, 15), best = ';', bc = -1;
    [';', '\t', ','].forEach(function (d) { var c = lines.reduce(function (a, l) { return a + l.split(d).length - 1; }, 0); if (c > bc) { bc = c; best = d; } });
    var rows = [], row = [], cur = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === best) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; rows.push(row); row = []; }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }
  var xlsxLaddar = null;
  function laddaXlsx() {
    if (window.XLSX) return Promise.resolve();
    if (!xlsxLaddar) xlsxLaddar = new Promise(function (ok) {
      var s = document.createElement('script'); s.src = 'vendor/xlsx.full.min.js'; s.onload = ok; s.onerror = function () { xlsxLaddar = null; ok(); }; document.head.appendChild(s);
    });
    return xlsxLaddar;
  }
  function lasRader(fil) {
    return fil.arrayBuffer().then(function (buf) {
      if (/\.xlsx?$/i.test(fil.name)) {
        return laddaXlsx().then(function () {
          if (!window.XLSX) throw new Error('Excel-läsaren kunde inte laddas. Spara filen som CSV och försök igen.');
          var wb = XLSX.read(buf, { type: 'array', cellDates: true }), blad = wb.Sheets[wb.SheetNames[0]];
          // Swedbank skriver alltid storleken A1:L9 i filen, så storleken räknas ur cellerna (annars läses bara första raden)
          var max = { c: 0, r: 0 };
          Object.keys(blad).forEach(function (a) { if (a[0] === '!') return; var p = XLSX.utils.decode_cell(a); max.c = Math.max(max.c, p.c); max.r = Math.max(max.r, p.r); });
          blad['!ref'] = XLSX.utils.encode_range({ s: { c: 0, r: 0 }, e: max });
          return XLSX.utils.sheet_to_json(blad, { header: 1, raw: true, defval: '' });
        });
      }
      var t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { t = new TextDecoder('windows-1252').decode(buf); }
      return tolkaCsv(t);
    });
  }
  function hittaRubrik(rows, test) {
    for (var i = 0; i < Math.min(rows.length, 40); i++) { var low = (rows[i] || []).map(function (c) { return txt(c).toLowerCase(); }); if (test(low)) return i; }
    return -1;
  }
  function kolumn(low, re) { for (var i = 0; i < low.length; i++) if (re.test(low[i])) return i; return -1; }
  var ARTER = {
    avanza: function (l) { return l.some(function (c) { return c.indexOf('typ av transaktion') > -1; }) && l.indexOf('belopp') > -1; },
    swed: function (l) { return l.some(function (c) { return c.indexOf('bokföringsdag') > -1; }) && l.indexOf('belopp') > -1; },
    ica: function (l) { return l.some(function (c) { return /^(datum|bokf)/.test(c); }) && l.indexOf('belopp') > -1 && l.some(function (c) { return /^(text|beskrivning|transaktion)/.test(c); }) && l.some(function (c) { return /^typ$/.test(c); }); },
    bank: function (l) { return l.some(function (c) { return /^(bokf|datum)/.test(c); }) && l.indexOf('belopp') > -1 && !ARTER.avanza(l) && !ARTER.swed(l); }
  };
  function kannIgen(rows, typ) {
    var ordning = typ ? [typ] : ['avanza', 'swed', 'ica', 'bank'];
    for (var i = 0; i < ordning.length; i++) { var h = hittaRubrik(rows, ARTER[ordning[i]]); if (h > -1) return { typ: ordning[i], rubrik: h }; }
    if (typ === 'ica') { var h2 = hittaRubrik(rows, ARTER.bank); if (h2 > -1) return { typ: 'ica', rubrik: h2 }; }
    return null;
  }
  function byggRader(typ, rows, rubrik) {
    var low = rows[rubrik].map(function (c) { return txt(c).toLowerCase(); }), out = [], data = rows.slice(rubrik + 1);
    if (typ === 'bank') {
      var d = kolumn(low, /^bokf/); if (d < 0) d = kolumn(low, /^datum/);
      var b = kolumn(low, /beskrivning|^text|transaktion|meddelande/), a = kolumn(low, /^belopp/), s = kolumn(low, /^saldo/);
      if (d < 0 || b < 0 || a < 0) throw new Error('Hittar inte kolumnerna Datum, Beskrivning och Belopp i filen.');
      data.forEach(function (r) { var dt = iso(r[d]), am = tal(r[a]); if (!dt || am === null) return; out.push([dt, txt(r[b]), am, s < 0 ? '' : (tal(r[s]) === null ? '' : tal(r[s]))]); });
    } else if (typ === 'ica') {
      var di = kolumn(low, /^datum/); if (di < 0) di = kolumn(low, /^bokf/);
      var bi = kolumn(low, /^(text|beskrivning|transaktion)/), ti = kolumn(low, /^typ/), ai = kolumn(low, /^belopp/), si = kolumn(low, /^saldo/);
      if (di < 0 || bi < 0 || ai < 0) throw new Error('Hittar inte kolumnerna Datum, Text och Belopp i ICA-filen.');
      data.forEach(function (r) { var dt = iso(r[di]), am = tal(r[ai]); if (!dt || am === null) return; out.push([dt, txt(r[bi]), ti < 0 ? '' : txt(r[ti]), am, si < 0 || tal(r[si]) === null ? '' : tal(r[si])]); });
    } else if (typ === 'swed') {
      var ix = ['radnummer', 'bokföringsdag', 'transaktionsdag', 'valutadag', 'referens', 'beskrivning', 'belopp', 'bokfört saldo'].map(function (n) { return kolumn(low, new RegExp('^' + n)); });
      if (ix[1] < 0 || ix[5] < 0 || ix[6] < 0) throw new Error('Hittar inte kolumnerna Bokföringsdag, Beskrivning och Belopp i filen.');
      data.forEach(function (r) { var dt = iso(r[ix[1]]), am = tal(r[ix[6]]); if (!dt || am === null) return; out.push(['', dt, iso(r[ix[2]]) || dt, iso(r[ix[3]]) || dt, ix[4] < 0 ? '' : txt(r[ix[4]]), txt(r[ix[5]]), am, ix[7] < 0 || tal(r[ix[7]]) === null ? '' : tal(r[ix[7]])]); });
    } else {
      var namn = ['datum', 'konto', 'typ av transaktion', 'värdepapper', 'antal', 'kurs', 'belopp', 'transaktionsvaluta', 'courtage', 'valutakurs', 'instrumentvaluta', 'isin', 'resultat'];
      var ix2 = namn.map(function (n) { return kolumn(low, new RegExp('^' + n)); }), talKol = { 4: 1, 5: 1, 6: 1, 8: 1, 9: 1, 12: 1 };
      if (ix2[0] < 0 || ix2[6] < 0) throw new Error('Hittar inte kolumnerna Datum och Belopp i Avanza-filen.');
      data.forEach(function (r) { var dt = iso(r[ix2[0]]), am = tal(r[ix2[6]]); if (!dt || am === null) return;
        out.push(ix2.map(function (c, k) { if (k === 0) return dt; if (c < 0) return ''; var v = r[c]; if (talKol[k]) { var n = tal(v); return n === null ? '' : n; } return txt(v); })); });
    }
    return out;
  }
  var TYPNAMN = { bank: 'bankexport', swed: 'Swedbank-utdrag', ica: 'ICA Banken-utdrag', avanza: 'Avanza-export' };
  function importKonton() { return ((state.d.konton && state.d.konton.konton) || []).filter(function (k) { return TYPNAMN[k.typ]; }); }
  function kontoEtikett(k) { return k.namn + ' · ' + (k.agare === 'gem' ? 'Gemensamt' : personNamn(k.agare)); }
  function gissaKonto(typ, rows, filnamn) {
    var lista = importKonton().filter(function (k) { return k.typ === typ; });
    if (lista.length === 1) return lista[0].id;
    var blob = (rows.slice(0, 8).map(function (r) { return r.join(' '); }).join(' ') + ' ' + filnamn).toLowerCase();
    var traff = lista.filter(function (k) { return blob.indexOf(k.namn.toLowerCase()) > -1 || blob.indexOf(k.id.split('.').pop().replace(/-/g, ' ')) > -1; });
    if (traff.length === 1) return traff[0].id;
    if (typ === 'ica') {
      var r = /räkning|rakning/.test(blob), m = /ica.?konto|matkonto|matpeng/.test(blob), roll = r !== m ? (r ? 'rak' : 'ica') : '';
      if (!roll) {
        var h = hittaRubrik(rows, ARTER.ica), ti = h < 0 ? -1 : kolumn(rows[h].map(function (c) { return txt(c).toLowerCase(); }), /^typ/), kort = 0, rak = 0;
        if (ti > -1) rows.slice(h + 1).forEach(function (x) { var t = txt(x[ti]).toLowerCase(); if (/korttransaktion/.test(t)) kort++; else if (/autogiro|e-faktura|pg\/bg/.test(t)) rak++; });
        roll = kort && !rak ? 'ica' : rak && !kort ? 'rak' : '';
      }
      var k2 = lista.filter(function (k) { return k.roll === roll; })[0]; if (k2) return k2.id;
    }
    return '';
  }
  var imp = null;
  // Banken kan bokföra på nästa vardag, alltså ett datum framåt i tiden: räknas som idag
  function dagarSedan(d) { return Math.max(0, Math.floor((Date.now() - new Date(d + 'T12:00:00').getTime()) / 864e5)); }
  /* Status per konto, i en ruta per person och en för det gemensamma (Niklas 2026-12-29).
   * Klart = rader från senaste veckan, eller en lyckad import senaste veckan även om banken inte hade något nytt. */
  var IMPORT_DAGAR = 7, BOCK = { good: 'M5 12.5l4.5 4.5L19 7.5', bad: 'M12 6.5v7M12 17.2v.3', dov: 'M7 12h10' };
  function bock(cls, text) {
    var h = el('span', 'eko-bock ' + cls), ns = 'http://www.w3.org/2000/svg', g = document.createElementNS(ns, 'svg'), v = document.createElementNS(ns, 'path');
    g.setAttribute('viewBox', '0 0 24 24'); v.setAttribute('d', BOCK[cls]); g.appendChild(v); h.appendChild(g);
    h.setAttribute('role', 'img'); h.setAttribute('aria-label', text); return h;
  }
  function importAgare() { return ((state.start && state.start.personer) || []).concat([{ id: 'gem', namn: 'Gemensamt' }]); }
  function sedanText(n) { return n === 0 ? 'idag' : n === 1 ? 'igår' : n + ' dagar sedan'; }
  function importStatus(k) {
    var d = k.senast && k.senast.d, n = d ? dagarSedan(d) : null;
    var l = ((logg.x && logg.x.logg) || []).filter(function (r) { return r.konto === k.namn && r.agare === k.agare && !r.fel; })[0];
    var ln = l ? Math.max(0, Math.floor((Date.now() - Date.parse(l.tid)) / 864e5)) : null;
    if (n === null) return { cls: 'dov', lage: 'Ingen import än', text: 'Lägg in första filen' };
    if (n <= IMPORT_DAGAR) return { cls: 'good', lage: 'Klart', text: 'Rader till och med ' + d + ', ' + sedanText(n) };
    if (ln !== null && ln <= IMPORT_DAGAR) return { cls: 'good', lage: 'Klart', text: 'Importerat ' + loggTid(l.tid) + ', sista raden är från ' + d };
    return { cls: 'bad', lage: 'Importera från ' + d, text: 'Sista raden är ' + sedanText(n) };
  }
  function importGrupp(namn, huvud, under, rader) {
    var g = el('section', 'eko-grupp'), h = el('div', 'eko-grupp-huv');
    h.appendChild(el('h3', null, namn)); if (huvud) h.appendChild(huvud);
    g.appendChild(h); if (under) g.appendChild(el('p', 'dov', under));
    rader.forEach(function (r) { g.appendChild(r); }); return g;
  }
  function renderImportSenast() {
    var x = logg.x;
    fill('ei-senast', importAgare().map(function (p) {
      var konton = importKonton().filter(function (k) { return k.agare === p.id; }), klara = 0;
      if (!konton.length) return null;
      var rader = konton.map(function (k) {
        var s = importStatus(k), rad = el('div', 'eko-senast-rad'), v = el('div'); if (s.cls === 'good') klara++;
        v.append(el('b', null, k.namn), el('div', 'dov', s.text));
        rad.append(bock(s.cls, s.cls === 'good' ? 'Klart' : 'Inte klart'), v, el('b', 'eko-lage ' + s.cls, s.lage)); return rad;
      });
      var mejl = x && x.mejl && x.logg.some(function (r) { return r.kalla === 'mejl' && r.vem === p.id; });
      return importGrupp(p.namn, el('span', 'eko-antal ' + (klara === konton.length ? 'good' : 'bad'), klara === konton.length ? 'Allt klart' : klara + ' av ' + konton.length + ' klara'),
        mejl ? 'Hämtas från mejlen varje kväll från kl. ' + x.klockan : 'Importeras för hand', rader);
    }).filter(Boolean));
  }
  /* Importloggen: mejlade och egna importer, med det som hoppades över och filer som inte gick att läsa. */
  var logg = { hamtad: false, alla: false, x: null };
  function loggTid(t) { return new Date(t).toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  function loggRad(r) {
    var rad = el('div', 'eko-senast-rad'), v = el('div'), h = el('div', 'eko-lage');
    v.append(el('b', null, r.konto || r.fil || 'Okänd fil'), el('div', 'dov', loggTid(r.tid) + ', ' + (r.kalla === 'mejl' ? 'från mejlen' : 'för hand') + (r.vem ? ' av ' + personNamn(r.vem) : '')));
    if (r.fel) v.appendChild(el('div', 'bad', r.fel));
    if (r.konto) {
      h.appendChild(el('b', r.nya ? 'good' : 'dov', r.nya ? r.nya + (r.nya === 1 ? ' ny rad' : ' nya rader') : 'Inget nytt'));
      if (r.fanns) h.appendChild(el('div', 'dov', r.fanns + ' fanns redan'));
    }
    rad.append(bock(r.fel ? 'bad' : 'good', r.fel ? 'Fel' : 'Klart'), v, h); return rad;
  }
  function renderLogg() {
    var x = logg.x; if (!x) return;
    $('ei-logg-mejl').textContent = x.mejl ? 'Mejlen läses varje kväll från kl. ' + x.klockan + (x.mejlSenast ? ', senast ' + loggTid(x.mejlSenast) : '') + '.' : '';
    $('ei-logg-nu').hidden = !x.mejl;
    var nya = x.logg.filter(function (r) { return r.nya; }), sist = nya.length ? nya.filter(function (r) { return Date.parse(nya[0].tid) - Date.parse(r.tid) < 6e5; }) : [], konton = {};
    sist.forEach(function (r) { konton[r.konto + r.agare] = 1; });
    var n = sist.reduce(function (a, r) { return a + r.nya; }, 0), k = Object.keys(konton).length;
    $('ei-logg-sist').textContent = n ? 'Senaste importen: ' + loggTid(nya[0].tid) + ', ' + n + (n === 1 ? ' ny rad' : ' nya rader') + ' i ' + k + (k === 1 ? ' konto.' : ' konton.') : 'Inget importerat än.';
    var max = logg.alla ? 200 : 5, fler = false;
    fill('ei-logg', importAgare().map(function (p) {
      var egna = x.logg.filter(function (r) { return (r.konto ? r.agare : r.vem) === p.id; });
      if (egna.length > max) fler = true;
      return importGrupp(p.namn, null, egna.length ? '' : 'Inga importer i loggen än.', egna.slice(0, max).map(loggRad));
    }));
    $('ei-logg-fler').hidden = !fler;
    renderImportSenast();
    relayout();
  }
  function hamtaLogg(kor) {
    var b = $('ei-logg-nu'); logg.hamtad = true;
    if (kor) { b.disabled = true; b.textContent = 'Hämtar…'; }
    return api('ekoImportlogg', kor ? { kor: true } : {}).then(function (x) { logg.x = x; renderLogg(); if (kor) laddaAllt(true); })
      .catch(function (e) { $('ei-logg-sist').textContent = e.message; })
      .then(function () { b.disabled = false; b.textContent = 'Hämta från mejlen nu'; });
  }
  $('ei-logg-nu').addEventListener('click', function () { hamtaLogg(true); });
  $('ei-logg-fler').addEventListener('click', function () { logg.alla = true; renderLogg(); });
  function importUt(nodes) { fill('ei-ut', nodes); relayout(); }
  function laesFil(fil) {
    if (!fil) return;
    importUt([el('p', 'dov', 'Läser ' + fil.name + '…')]); imp = null;
    lasRader(fil).then(function (rows) {
      var k = kannIgen(rows);
      if (!k) throw new Error('Filen liknar inget kontoutdrag. Den behöver kolumnerna Datum (eller Bokföringsdag), Beskrivning och Belopp.');
      imp = { rows: rows, typ: k.typ, rubrik: k.rubrik, fil: fil.name, konto: gissaKonto(k.typ, rows, fil.name) };
      return forhandsgranska();
    }).catch(function (e) { importUt([el('p', 'error', e.message)]); api('ekoImportFel', { fil: fil.name, fel: e.message }).then(function () { hamtaLogg(false); }).catch(function () {}); });
  }
  function forhandsgranska() {
    var sel = el('select'); sel.setAttribute('aria-label', 'Konto');
    var o0 = el('option', null, 'Välj konto…'); o0.value = ''; sel.appendChild(o0);
    importKonton().forEach(function (k) { var o = el('option', null, kontoEtikett(k) + (k.typ !== imp.typ ? ' (' + TYPNAMN[k.typ] + ')' : '')); o.value = k.id; if (k.id === imp.konto) o.selected = true; sel.appendChild(o); });
    sel.addEventListener('change', function () { imp.konto = sel.value; forhandsgranska(); });
    var rad = el('div', 'calc'); rad.appendChild(el('span', 'dov small', imp.fil + ' ser ut som ' + TYPNAMN[imp.typ] + '. Konto:')); rad.appendChild(sel);
    if (!imp.konto) { importUt([rad, el('p', 'dov', 'Välj vilket konto filen hör till.')]); return Promise.resolve(); }
    var konto = importKonton().filter(function (k) { return k.id === imp.konto; })[0], typ = konto.typ, rader;
    try {
      var k = typ === imp.typ ? { rubrik: imp.rubrik } : kannIgen(imp.rows, typ);
      if (!k) throw new Error('Filen passar inte kontot ' + konto.namn + ' (' + TYPNAMN[typ] + ').');
      rader = byggRader(typ, imp.rows, k.rubrik);
    } catch (e) { importUt([rad, el('p', 'error', e.message)]); return Promise.resolve(); }
    if (!rader.length) { importUt([rad, el('p', 'error', 'Inga transaktioner hittades i filen.')]); return Promise.resolve(); }
    imp.rader = rader;
    importUt([rad, el('p', 'dov', 'Jämför med det som redan finns i ' + konto.namn + '…')]);
    return api('ekoImport', { konto: konto.id, typ: typ, rader: rader }).then(function (r) {
      var nodes = [rad, el('div', 'cards')];
      nodes[1].append(card('Nya rader', nf(0).format(r.nya)), card('Finns redan', nf(0).format(r.dubbletter)), card('Period för nya', r.fran ? r.fran + ' – ' + r.till : '–'), card('Senast i kontot', r.senast || '–'));
      if (r.nya && r.senast && r.till < r.senast) nodes.push(el('p', 'bad small', 'Alla nya rader är äldre än senaste transaktionen i kontot (' + r.senast + '). Kontrollera att du valt rätt konto.'));
      if (!r.nya) { nodes.push(el('p', 'good', 'Allt i filen finns redan i ' + konto.namn + '. Inget att lägga till.')); importUt(nodes); api('ekoImport', { konto: konto.id, typ: typ, rader: rader, fil: imp.fil, skriv: true }).then(function () { hamtaLogg(false); }).catch(function () {}); return; }
      var t = el('table'), hr = el('tr'), vis = typ === 'swed' ? [1, 5, 6, 7] : typ === 'ica' ? [0, 1, 3, 4] : typ === 'bank' ? [0, 1, 2, 3] : [0, 2, 3, 6];
      ['Datum', 'Beskrivning', 'Belopp', typ === 'avanza' ? 'Belopp' : 'Saldo'].slice(0, 4).forEach(function (h, i) { hr.appendChild(el('th', i >= 2 ? 'num' : null, typ === 'avanza' && i === 2 ? 'Värdepapper' : h)); });
      t.appendChild(hr);
      r.exempel.forEach(function (x) { var tr = el('tr'); vis.forEach(function (c, i) { var v = x[c]; tr.appendChild(el('td', i >= 2 ? 'num' : null, typeof v === 'number' ? kr(v, 2) : v == null ? '' : String(v))); }); t.appendChild(tr); });
      var wrap = el('div', 'table-wrap'); wrap.appendChild(t); nodes.push(wrap);
      if (r.nya > 8) nodes.push(el('p', 'dov small', 'Visar 8 av ' + r.nya + ' nya rader.'));
      var go = el('button', 'knapp prim', 'Lägg till ' + r.nya + ' rader i ' + konto.namn), av = el('button', 'knapp', 'Avbryt'), kn = el('div', 'calc');
      go.type = av.type = 'button'; kn.append(go, av); nodes.push(kn);
      av.addEventListener('click', function () { imp = null; importUt([]); });
      go.addEventListener('click', function () {
        go.disabled = true; go.textContent = 'Skriver…';
        api('ekoImport', { konto: konto.id, typ: typ, rader: imp.rader, fil: imp.fil, skriv: true }).then(function (s) {
          hamtaLogg(false);
          imp = null; importUt([el('p', 'good', 'Lade till ' + s.tillagda + ' rader i ' + konto.namn + '. Senaste transaktion är nu ' + s.senast + '. Reglerna och era egna ändringar gäller direkt.')]);
          laddaAllt(true);
        }).catch(function (e) { go.disabled = false; go.textContent = 'Försök igen'; importUt(nodes.concat([el('p', 'error', e.message)])); });
      });
      importUt(nodes);
    }).catch(function (e) { importUt([rad, el('p', 'error', e.message)]); });
  }
  $('ei-fil').addEventListener('change', function () { laesFil(this.files[0]); this.value = ''; });
  var drop = $('ei-drop');
  ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function () { drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { e.preventDefault(); laesFil(e.dataTransfer.files[0]); });

  /** Knappen i transaktionsrutan som flyttar raden till företaget, eller tillbaka till det privata. */
  var flyttVal = null;
  function ritaFlyttknapp(x) {
    var f = FTG.flyttad(x); flyttVal = f;
    $('tx-foretag').hidden = !(f || (state.d.foretag && x.pid !== 'gem' && (x.r[4] === 'Utgift' || x.r[4] === 'Inkomst')));
    $('tx-foretag').disabled = false; $('tx-foretag').textContent = f ? 'Flytta tillbaka till privat' : 'Flytta till företaget';
  }
  $('tx-foretag').addEventListener('click', function () {
    if (!flyttVal) { $('tx-dlg').close(); FTG.flyttaEn(tx.x); return; }
    this.disabled = true;
    FTG.taBort(flyttVal).then(function () { $('tx-dlg').close(); laddaAllt(true); }).catch(function (e) { $('tx-foretag').disabled = false; $('tx-status').textContent = e.message; $('tx-status').className = 'small error'; });
  });

  /* ---------- Ändra en transaktion (gamla appens dialog) ---------- */
  function foreslaRegel(d) { var s = String(d || '').replace(/^\d{4}-\d{2}-\d{2}\s+/, '').replace(/^kontaktlös\s+/i, ''); return s.split(',')[0].trim().slice(0, 60); }
  var tx = null;
  function oppnaTx(x) {
    var r = x.r, pid = x.pid, t = state.d.trans, def = (t.standard && t.standard[pid === 'gem' ? (state.start.personer.slice(-1)[0] || {}).id : pid]) || {};
    tx = { x: x, r: r, pid: pid, def: def };
    var kv = [['Datum', r[0]], ['Vem', x.vem], ['Företag', r[2] || '–'], ['Typ', r[4]], ['Belopp', kr(r[5], 2)], ['Originaltext', r[1]]], nodes = [];
    kv.forEach(function (p) { nodes.push(el('dt', null, p[0]), el('dd', null, p[1])); });
    fill('tx-kv', nodes);
    var kats = {}; ((t.kategorier && t.kategorier[pid]) || []).forEach(function (k) { kats[k] = 1; });
    if (pid === 'gem') t.personer.forEach(function (p) { (t.kategorier[p.id] || []).forEach(function (k) { kats[k] = 1; }); });
    if (r[3]) kats[r[3]] = 1; kats['Intern överföring'] = 1;
    fill('tx-kat', Object.keys(kats).sort(function (a, b) { return a.localeCompare(b, 'sv'); }).map(function (k) { var o = el('option', null, k); o.value = k; return o; }));
    $('tx-kat').value = r[3];
    var ftg = {}; allaRaderAlla().forEach(function (y) { if (y.r[2] && y.r[2] !== 'Övriga inköp') ftg[y.r[2]] = 1; });
    fill('tx-ftg-lista', Object.keys(ftg).sort(function (a, b) { return a.localeCompare(b, 'sv'); }).slice(0, 800).map(function (n) { var o = el('option'); o.value = n; return o; }));
    $('tx-ftg').value = r[2] || '';
    $('tx-egen').value = r[7] || ''; $('tx-egen').placeholder = r[1];
    $('tx-not').value = K.utanBekr(r[8]);
    ritaInkomstFraga(x);
    $('tx-regel-ck').checked = false; $('tx-regel').hidden = true; $('tx-regel-text').value = foreslaRegel(r[1]); $('tx-regel-info').textContent = '';
    ritaFlyttknapp(x);
    $('tx-status').textContent = ''; $('tx-status').className = 'small';
    $('tx-aterstall').hidden = !(r[6] || r[7] || r[8] || r[9]);
    [$('tx-spara'), $('tx-avbryt'), $('tx-aterstall')].forEach(function (b) { b.disabled = false; });
    $('tx-dlg').showModal();
  }
  function allaRaderAlla() { var v = state.vem; state.vem = 'alla'; try { return allaRader(); } finally { state.vem = v; } }
  function regelPlan() {
    var r = tx.r, def = tx.def, nco = $('tx-ftg').value.trim(), kat = $('tx-kat').value, standard = r[4] === 'Inkomst' ? def.inc : def.exp;
    return { stalle: nco && nco !== (def.place || 'Övriga inköp') && (nco !== r[2] || r[9]) ? nco : '',
      kategori: kat && (kat !== r[3] || r[6]) && kat !== standard && (tx.pid === 'gem' || r[4] === 'Utgift' || r[4] === 'Inkomst') ? kat : '' };
  }
  var regelTimer;
  function testaRegel() {
    var t = $('tx-regel-text').value.trim(), info = $('tx-regel-info'), q = regelPlan(), a = [];
    if (q.kategori) a.push('kategori ' + q.kategori); if (q.stalle) a.push('företag ' + q.stalle);
    var vad = a.length ? 'Skapar regler överst: ' + a.join(' och ') + '.' : 'Ändra kategori eller företag ovan, så vet regeln vad den ska göra.';
    if (t.length < 3) { info.textContent = 'Skriv minst 3 tecken.'; return; }
    info.textContent = 'Kollar…';
    api('ekoTestaRegel', { agare: tx.pid, monster: t }).then(function (r) {
      info.textContent = vad + ' Matchar ' + r.antal + ' transaktioner' + (r.exempel.length ? ', till exempel: ' + r.exempel.join(' · ') : '') + '.';
    }).catch(function (e) { info.textContent = e.message; });
  }
  $('tx-regel-ck').addEventListener('change', function () { $('tx-regel').hidden = !this.checked; if (this.checked) testaRegel(); });
  ['tx-kat', 'tx-ftg'].forEach(function (id) { $(id).addEventListener('change', function () { if ($('tx-regel-ck').checked) testaRegel(); }); });
  $('tx-regel-text').addEventListener('input', function () { clearTimeout(regelTimer); regelTimer = setTimeout(testaRegel, 400); });
  function txStatus(t, cls) { $('tx-status').textContent = t; $('tx-status').className = 'small ' + (cls || 'dov'); }
  function sparaTx(bort) {
    var r = tx.r, kat = $('tx-kat').value, egen = $('tx-egen').value.trim(), not = K.medBekr(K.utanBekr($('tx-not').value.trim()), K.bekraftad(tx.r[8])), nco = $('tx-ftg').value.trim();
    if (egen === r[1]) egen = '';
    var katArg = kat !== r[3] ? kat : (r[6] ? r[3] : ''), ftgArg = nco && nco !== r[2] ? nco : (nco && r[9] ? r[2] : '');
    var regel = !bort && $('tx-regel-ck').checked, spec = null;
    if (regel) {
      var q = regelPlan();
      if (!q.stalle && !q.kategori) { txStatus('Ändra kategori eller företag först, så vet regeln vad den ska göra.', 'error'); return; }
      spec = { agare: tx.pid, monster: $('tx-regel-text').value.trim(), stalle: q.stalle, kategori: q.kategori, typ: r[4] };
      if (q.kategori && !r[6]) katArg = ''; if (q.stalle && !r[9]) ftgArg = '';
    }
    var andra = bort || katArg || egen || not || ftgArg || r[6] || r[7] || r[8] || r[9];
    if (!regel && !andra) { $('tx-dlg').close(); return; }
    [$('tx-spara'), $('tx-avbryt'), $('tx-aterstall')].forEach(function (b) { b.disabled = true; });
    txStatus(bort ? 'Återställer…' : 'Sparar…');
    var p = andra ? api('ekoSparaEgen', { agare: tx.pid, tx: { datum: r[0], beskrivning: r[1], foretag: r[2], typ: r[4], belopp: r[5],
      kategori: bort ? '' : katArg, egen: bort ? '' : egen, anteckning: bort ? '' : not, nyttForetag: bort ? '' : ftgArg, ta_bort: !!bort } }) : Promise.resolve();
    p.then(function () { return spec ? api('ekoSkapaRegel', spec) : null; }).then(function (s) {
      $('tx-dlg').close();
      if (s) { regler.data = null; meddelaKort('Regeln "' + s.monster + '" är skapad och gäller ' + s.antal + ' transaktioner.'); }
      laddaAllt(true);
    }).catch(function (e) { [$('tx-spara'), $('tx-avbryt'), $('tx-aterstall')].forEach(function (b) { b.disabled = false; }); txStatus(e.message, 'error'); });
  }
  /* Stämmer inkomsten? Ja sparas som en bekräftelse först i anteckningen, som i gamla sidan. Nej gör den till en intern överföring. */
  function ritaInkomstFraga(x) {
    var ink = x.r[4] === 'Inkomst', ja = K.bekraftad(x.r[8]), f = ink && V.redo() ? V.R().ovanliga().filter(function (o) { return o.x.r === x.r; })[0] : null;
    $('tx-ink').hidden = !ink;
    $('tx-ink-info').textContent = f ? f.text : ja ? 'Du har bekräftat att den här inkomsten stämmer.' : 'Pengar som skickas vidare eller bara flyttas mellan konton ska vara en intern överföring.';
    $('tx-ink-ja').disabled = ja; $('tx-ink-ja').textContent = ja ? 'Bekräftad' : 'Ja, riktig inkomst'; $('tx-ink-nej').disabled = false;
  }
  function svaraInkomst(intern) {
    var r = tx.r, egen = $('tx-egen').value.trim(), not = K.utanBekr($('tx-not').value.trim());
    $('tx-ink-ja').disabled = $('tx-ink-nej').disabled = true; txStatus('Sparar…');
    api('ekoSparaEgen', { agare: tx.pid, tx: { datum: r[0], beskrivning: r[1], foretag: r[2], typ: r[4], belopp: r[5], kategori: intern ? 'Intern överföring' : r[6] ? r[3] : '', egen: egen === r[1] ? '' : egen,
      anteckning: K.medBekr(not, !intern), nyttForetag: r[9] ? r[2] : '', ta_bort: false } }).then(function () { $('tx-dlg').close(); laddaAllt(true); })
      .catch(function (e) { $('tx-ink-ja').disabled = K.bekraftad(r[8]); $('tx-ink-nej').disabled = false; txStatus(e.message, 'error'); });
  }
  $('tx-ink-ja').addEventListener('click', function () { svaraInkomst(false); });
  $('tx-ink-nej').addEventListener('click', function () { svaraInkomst(true); });
  function meddelaKort(t) { meddela(t); setTimeout(function () { if ($('eko-meddelande').textContent === t) meddela(''); }, 6000); }
  $('tx-spara').addEventListener('click', function () { sparaTx(false); });
  $('tx-aterstall').addEventListener('click', function () { sparaTx(true); });
  $('tx-avbryt').addEventListener('click', function () { $('tx-dlg').close(); });
  $('tx-egen').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sparaTx(false); } });
  $('tx-dlg').addEventListener('click', function (e) { if (e.target === this) this.close(); });

  /* ---------- Regler ---------- */
  var regler = { vem: null, lista: 'utgift', data: null, andrad: false, laddar: false };
  var LISTOR = [['utgift', 'Utgifter', ['Mönster', 'Kategori']], ['inkomst', 'Inkomster', ['Mönster', 'Kategori']], ['stallen', 'Inköpsställen', ['Mönster', 'Företag']], ['standard', 'Övrigt', null]];
  function laddaRegler() {
    if (regler.laddar) return Promise.resolve();
    regler.laddar = true;
    return api('ekoRegler').then(function (d) { regler.laddar = false; regler.data = d; regler.andrad = false; if (!regler.vem) regler.vem = d.personer[0] && d.personer[0].id; renderRegler(); relayout(); },
      function (e) { regler.laddar = false; throw e; });
  }
  function reglerAv(id) { var d = regler.data; return id === 'gem' ? d.gemensam : d.personer.filter(function (p) { return p.id === id; })[0]; }
  function renderRegler() {
    var d = regler.data;
    if (!d) { fill('er-innehall', [el('p', 'dov', 'Hämtar regler…')]); if (state.start && state.start.flyttad) laddaRegler().catch(function (e) { fill('er-innehall', [el('p', 'error', e.message)]); }); return; }
    var vem = d.personer.map(function (p) { return [p.id, p.namn]; }).concat([['gem', 'Gemensamt']]);
    fill('er-vem', vem.map(function (v) { var b = el('button', v[0] === regler.vem ? 'active' : null, v[1]); b.type = 'button'; b.dataset.v = v[0]; return b; }));
    var listor = regler.vem === 'gem' ? [['regler', 'Regler', ['Mönster', 'Företag', 'Kategori']]] : LISTOR;
    if (!listor.some(function (l) { return l[0] === regler.lista; })) regler.lista = listor[0][0];
    fill('er-lista', listor.map(function (l) { var b = el('button', l[0] === regler.lista ? 'active' : null, l[1]); b.type = 'button'; b.dataset.v = l[0]; return b; }));
    var p = reglerAv(regler.vem), lista = listor.filter(function (l) { return l[0] === regler.lista; })[0], nodes = [];
    if (lista[0] === 'standard') {
      var falt = [['defUtg', 'Utgift utan träff'], ['defInk', 'Inkomst utan träff'], ['defStalle', 'Inköpsställe utan träff'], ['sparande', 'Sparande (konton), mönster'], ['interna', 'Interna överföringar (egna konton), mönster']];
      var f = el('div', 'eko-regel-std');
      falt.forEach(function (x) { var l = el('label', null, x[1]), i = el('input'); i.value = p[x[0]] || ''; i.dataset.f = x[0]; i.maxLength = 1000; l.appendChild(i); f.appendChild(l); });
      nodes.push(f);
    } else {
      var t = el('table', 'eko-regler'), hr = el('tr');
      lista[2].concat(['']).forEach(function (h) { hr.appendChild(el('th', null, h)); });
      t.appendChild(hr);
      (p[lista[0]] || []).forEach(function (rad, i) { t.appendChild(regelRad(rad, lista[2].length, i)); });
      nodes.push(el('p', 'dov small', 'Flera sökord skrivs med | emellan. Skiftläget spelar ingen roll. Reglerna läses uppifrån och första träffen gäller.'));
      var w = el('div', 'table-wrap'); w.appendChild(t); nodes.push(w);
      var ny = el('button', 'knapp', 'Ny regel överst'); ny.type = 'button'; ny.dataset.g = 'ny'; nodes.push(ny);
    }
    var spara = el('button', 'knapp prim', 'Spara reglerna'); spara.type = 'button'; spara.dataset.g = 'spara'; spara.disabled = !regler.andrad;
    var kn = el('div', 'calc'); kn.append(spara, el('span', 'small', '')); kn.lastChild.id = 'er-status';
    nodes.push(kn);
    fill('er-innehall', nodes);
  }
  function regelRad(rad, n, i) {
    var tr = el('tr');
    for (var k = 0; k < n; k++) { var td = el('td'), inp = el('input'); inp.value = rad[k] || ''; inp.maxLength = k ? 80 : 400; inp.dataset.k = k; td.appendChild(inp); tr.appendChild(td); }
    var tdk = el('td', 'eko-regel-knappar'), upp = el('button', 'knapp', '↑'), bort = el('button', 'knapp fara', '✕');
    upp.type = bort.type = 'button'; upp.dataset.g = 'upp'; bort.dataset.g = 'bort'; upp.title = 'Flytta upp'; bort.title = 'Ta bort';
    if (i === 0) upp.disabled = true;
    tdk.append(upp, bort); tr.appendChild(tdk);
    return tr;
  }
  function lasRegelTabell() {
    var p = reglerAv(regler.vem);
    if (regler.lista === 'standard') { $('er-innehall').querySelectorAll('input[data-f]').forEach(function (i) { p[i.dataset.f] = i.value; }); return; }
    var rader = [];
    $('er-innehall').querySelectorAll('table.eko-regler tr').forEach(function (tr) {
      var ins = tr.querySelectorAll('input'); if (!ins.length) return;
      rader.push(Array.prototype.map.call(ins, function (i) { return i.value; }));
    });
    p[regler.lista] = rader;
  }
  $('er-vem').addEventListener('click', function (e) { var b = e.target.closest('button[data-v]'); if (!b) return; if (regler.andrad) lasRegelTabell(); regler.vem = b.dataset.v; renderRegler(); relayout(); });
  $('er-lista').addEventListener('click', function (e) { var b = e.target.closest('button[data-v]'); if (!b) return; if (regler.andrad) lasRegelTabell(); regler.lista = b.dataset.v; renderRegler(); relayout(); });
  $('er-innehall').addEventListener('input', function () { regler.andrad = true; var s = $('er-innehall').querySelector('[data-g="spara"]'); if (s) s.disabled = false; });
  $('er-innehall').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-g]'); if (!b) return;
    var g = b.dataset.g, p = reglerAv(regler.vem);
    if (g === 'spara') {
      lasRegelTabell(); b.disabled = true; $('er-status').textContent = 'Sparar…'; $('er-status').className = 'small dov';
      var arg = { agare: regler.vem, lista: regler.lista };
      if (regler.lista === 'standard') arg.varden = { defUtg: p.defUtg, defInk: p.defInk, defStalle: p.defStalle, sparande: p.sparande, interna: p.interna };
      else arg.rader = p[regler.lista];
      api('ekoSparaRegler', arg).then(function () { regler.andrad = false; $('er-status').textContent = 'Sparat. Transaktionerna räknas om.'; $('er-status').className = 'small good'; laddaAllt(true); })
        .catch(function (e2) { b.disabled = false; $('er-status').textContent = e2.message; $('er-status').className = 'small error'; });
      return;
    }
    lasRegelTabell();
    var l = p[regler.lista], tr = b.closest('tr'), i = tr ? Array.prototype.indexOf.call(tr.parentNode.children, tr) - 1 : -1;
    if (g === 'ny') l.unshift([]);
    else if (g === 'bort') l.splice(i, 1);
    else if (g === 'upp' && i > 0) { var x = l[i]; l[i] = l[i - 1]; l[i - 1] = x; }
    regler.andrad = true; renderRegler(); relayout();
    if (g === 'ny') { var f = $('er-innehall').querySelector('table.eko-regler input'); if (f) f.focus(); }
  });

  /* ---------- Budget och plan (gamla appens flik Budget) ---------- */
  var bud = { inst: null, manad: null, andrad: false, laddar: false };
  function ymAdd(ym, n) { var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + ('0' + (m + 1)).slice(-2); }
  function parseKr(t) { var x = String(t || '').replace(/kr/gi, '').replace(/[\s\u00a0]/g, '').replace(/[\u2212\u2013]/g, '-').replace(',', '.'); return /^-?\d+(\.\d+)?$/.test(x) ? parseFloat(x) : null; }
  function hushallRader() { var t = state.d.trans, out = []; if (!t) return out; t.personer.forEach(function (p) { out = out.concat(p.rader); }); return out.concat(t.gemensam); }
  function budgetData(manad) {
    var rader = hushallRader(), senast = rader.reduce(function (a, r) { return r[0] > a ? r[0] : a; }, ''), nu = senast.slice(0, 7) || new Date().toISOString().slice(0, 7);
    var ankare = manad > nu ? nu : manad, forra = [ymAdd(ankare, -1), ymAdd(ankare, -2), ymAdd(ankare, -3)];
    var spent = {}, snitt = {}, ink = {};
    rader.forEach(function (r) {
      if (r[10]) return;
      var m = r[0].slice(0, 7);
      if (r[4] === 'Inkomst' && forra.indexOf(m) >= 0) ink[m] = (ink[m] || 0) + r[5];
      if (r[4] !== 'Utgift') return;
      if (m === manad) spent[r[3]] = (spent[r[3]] || 0) - r[5];
      if (forra.indexOf(m) >= 0) snitt[r[3]] = (snitt[r[3]] || 0) - r[5] / 3;
    });
    var im = Object.keys(ink);
    return { spent: spent, snitt: snitt, ink: im.length ? im.reduce(function (a, m) { return a + ink[m]; }, 0) / im.length : 0, inkN: im.length, nu: nu };
  }
  function laddaBudget() {
    if (bud.laddar) return; bud.laddar = true;
    api('ekoBudgetInst').then(function (b) { bud.laddar = false; bud.inst = b; bud.andrad = false; renderBudgetPlan(); relayout(); })
      .catch(function (e) { bud.laddar = false; fill('eb-kpi', [el('p', 'error', e.message)]); });
  }
  function extraRad(n, v) {
    var r = el('div', 'eb-extra-rad'), ni = el('input', 'eb-ex-n'), vi = el('input', 'eb-ex-v'), x = el('button', 'knapp fara', '✕');
    ni.maxLength = 60; ni.placeholder = 't.ex. Julklappar'; ni.value = n || ''; vi.inputMode = 'decimal'; vi.placeholder = 'belopp'; vi.value = v ? nf(0).format(v) : '';
    x.type = 'button'; x.title = 'Ta bort'; x.dataset.g = 'bort-extra'; r.append(ni, vi, x); return r;
  }
  function renderBudgetPlan() {
    if (!state.d.trans) return;
    if (!bud.inst) { fill('eb-kpi', [el('p', 'dov', 'Hämtar budgeten…')]); laddaBudget(); return; }
    var d0 = budgetData('0000-00'), nu = d0.nu;
    if (!bud.manad) bud.manad = nu;
    var sel = $('eb-manad'), man = [];
    for (var i = -11; i <= 3; i++) man.push(ymAdd(nu, i));
    sel.replaceChildren.apply(sel, man.reverse().map(function (m) { var o = el('option', null, manNamn(m) + (m > nu ? ' (planering)' : '')); o.value = m; return o; }));
    sel.value = bud.manad;
    var B = bud.inst, D = budgetData(bud.manad);
    $('eb-spar').value = B.sparMal ? nf(0).format(B.sparMal) : '';
    $('eb-el').value = B.el[bud.manad] ? nf(0).format(B.el[bud.manad]) : '';
    $('eb-plan-info').textContent = manNamn(bud.manad);
    fill('eb-extra', (B.extra[bud.manad] || []).map(function (x) { return extraRad(x.n, x.v); }));
    var kats = {};
    Object.keys(B.kat).concat(Object.keys(D.spent), Object.keys(D.snitt)).forEach(function (k) { if (k && k !== 'Intern överföring') kats[k] = 1; });
    var fasta = {}; B.fasta.forEach(function (k) { fasta[k] = 1; });
    var lista = Object.keys(kats).map(function (k) { return { k: k, lim: B.kat[k] || 0, spent: D.spent[k] || 0, snitt: D.snitt[k] || 0 }; })
      .sort(function (a, b) { var pa = a.lim ? a.spent / a.lim : -1, pb = b.lim ? b.spent / b.lim : -1; return (pb - pa) || (b.spent - a.spent); });
    var hr = el('tr');
    ['Kategori', 'Förbrukat', '', 'Av budget', 'Budget (kr)', 'Kvar', 'Snitt 3 mån'].forEach(function (h, i) { hr.appendChild(el('th', i === 1 || i >= 3 ? 'num' : null, h)); });
    var rows = [hr];
    lista.forEach(function (x) {
      var tr = el('tr'), inp = el('input', 'eb-lim');
      inp.inputMode = 'decimal'; inp.placeholder = 'ingen'; inp.value = x.lim ? nf(0).format(x.lim) : ''; inp.dataset.k = x.k;
      inp.dataset.spent = x.spent; inp.dataset.snitt = x.snitt; inp.setAttribute('aria-label', 'Budget ' + x.k);
      var namn = el('td', null, x.k); if (fasta[x.k]) namn.appendChild(el('span', 'dov small', ' fast'));
      var bar = el('td', 'eb-bar-td'), stapel = el('div', 'eb-bar'); stapel.append(el('i'), el('u', 'lj lj-spets')); bar.appendChild(stapel);
      var tdIn = el('td', 'num'); tdIn.appendChild(inp);
      tr.append(namn, el('td', 'num', kr(x.spent)), bar, el('td', 'num eb-pct'), tdIn, el('td', 'num eb-kvar'), el('td', 'num', x.snitt ? kr(x.snitt) : '–'));
      rows.push(tr);
    });
    $('eb-kat').replaceChildren.apply($('eb-kat'), rows);
    $('eb-tabell-info').textContent = manNamn(bud.manad) + (bud.manad > nu ? ', planering' : '') + ', mest använt först';
    bud.D = D; uppdateraBudget();
    $('eb-spara').disabled = !bud.andrad;
  }
  function uppdateraBudget() {
    var D = bud.D; if (!D) return;
    var lim = 0, n = 0, spAll = 0, ifyllt = false;
    $('eb-kat').querySelectorAll('input.eb-lim').forEach(function (inp) {
      var tr = inp.closest('tr'), v = parseKr(inp.value), l = v > 0 ? v : 0, s = +inp.dataset.spent, p = l ? s / l * 100 : 0;
      if (inp.value.trim()) ifyllt = true;
      if (l) { lim += l; n++; }
      var i = tr.querySelector('.eb-bar i'); i.style.width = Math.min(100, p) + '%'; i.className = p > 100 ? 'over' : p >= 80 ? 'nara' : '';
      var ls = i.nextElementSibling; ls.style.left = i.style.width; ls.hidden = !(p > 0); ls.className = 'lj lj-spets ' + i.className;
      tr.querySelector('.eb-pct').textContent = l ? Math.round(p) + ' %' : '–';
      var k = tr.querySelector('.eb-kvar'); k.textContent = l ? kr(l - s) : '–'; k.className = 'num eb-kvar' + (l && l - s < 0 ? ' bad' : '');
    });
    $('eb-rensa').disabled = !ifyllt;
    Object.keys(D.spent).forEach(function (k) { if (k !== 'Intern överföring') spAll += D.spent[k]; });
    var ex = 0, exn = 0;
    $('eb-extra').querySelectorAll('.eb-ex-v').forEach(function (i) { var v = parseKr(i.value); if (v > 0) { ex += v; exn++; } });
    var elb = parseKr($('eb-el').value) || 0, sv = parseKr($('eb-spar').value) || 0, rest = D.ink - sv - lim - ex - elb, kvar = D.ink - sv - spAll;
    fill('eb-kpi', [
      card('Snittinkomst per månad', kr(D.ink), D.inkN ? 'snitt över ' + D.inkN + ' månader' : 'inga inkomster hittades', 'good'),
      card('Budgeterat', kr(lim + elb), (n ? n + ' kategorier med gräns' : 'ingen gräns satt') + (elb ? ' + el ' + kr(elb) : '')),
      card('Extra utgifter', kr(ex), exn ? exn + (exn === 1 ? ' post' : ' poster') : 'inga extra utgifter'),
      card('Kvar att fördela', kr(rest), rest < 0 ? 'planen är större än inkomsten' : 'efter sparmål, budget och extra', rest < 0 ? 'bad' : 'good'),
      card(bud.manad > D.nu ? 'Förbrukat hittills' : 'Förbrukat i ' + manNamn(bud.manad).split(' ')[0], kr(spAll), (kvar < 0 ? 'över ' : 'kvar ') + kr(Math.abs(kvar)) + ' mot inkomst minus sparmål', kvar < 0 ? 'bad' : null)
    ]);
  }
  function budgetAndrad() { bud.andrad = true; $('eb-spara').disabled = false; $('eb-status').textContent = ''; uppdateraBudget(); }
  $('eb-manad').addEventListener('change', function () {
    if (bud.andrad && !confirm('Du har osparade ändringar. Byta månad ändå?')) { this.value = bud.manad; return; }
    bud.manad = this.value; bud.andrad = false; renderBudgetPlan(); relayout();
  });
  ['eb-kat', 'eb-extra', 'eb-spar', 'eb-el'].forEach(function (id) { $(id).addEventListener('input', budgetAndrad); });
  $('eb-extra-ny').addEventListener('click', function () { var r = extraRad(); $('eb-extra').appendChild(r); r.firstChild.focus(); relayout(); });
  $('eb-extra').addEventListener('click', function (e) { var b = e.target.closest('[data-g="bort-extra"]'); if (b) { b.parentNode.remove(); budgetAndrad(); relayout(); } });
  $('eb-forslag').addEventListener('click', function () {
    $('eb-kat').querySelectorAll('input.eb-lim').forEach(function (i) { var a = +i.dataset.snitt; if (!i.value.trim() && a > 0) i.value = nf(0).format(Math.ceil(a / 100) * 100); });
    budgetAndrad();
  });
  function skalaAlla(dir) {
    // Den här månadens gränser sänks inte under det som redan gått åt (som gamla sidan)
    var f = 1 + dir * (+$('eb-pct').value) / 100, kvar = [], nu = bud.manad === new Date().toLocaleDateString('sv-SE').slice(0, 7);
    $('eb-kat').querySelectorAll('input.eb-lim').forEach(function (i) {
      var v = parseKr(i.value); if (!(v > 0)) return;
      var r = Math.max(10, Math.round(v * f / 10) * 10); if (r === v) r = Math.max(10, v + dir * 10);
      var golv = dir < 0 && nu ? Math.ceil((+i.dataset.spent || 0) / 10) * 10 : 0;
      if (golv > 0) { if (v <= golv) { kvar.push(i.dataset.k); return; } r = Math.max(r, golv); }
      i.value = nf(0).format(r);
    });
    budgetAndrad();
    if (kvar.length) { $('eb-status').textContent = 'Sänktes inte under det som redan gått åt: ' + kvar.join(', ') + '.'; $('eb-status').className = 'small dov'; }
  }
  $('eb-skriv').addEventListener('click', function () { if (!V.redo()) return; SKRIV.visa(SKRIV.rapporter.utfall(bud.manad)); });
  $('eb-sank').addEventListener('click', function () { skalaAlla(-1); });
  $('eb-hoj').addEventListener('click', function () { skalaAlla(1); });
  // Rensa (Niklas 2026-12-29): tömmer kategoriernas gränser. Frågan står i själva knappen, och inget sparas förrän Spara budget.
  $('eb-rensa').addEventListener('click', function () {
    var b = this, start = Date.now(), ja = el('button', 'knapp mk-ja'), t = setTimeout(ater, 10000);
    function ater() { clearTimeout(t); var fokus = document.activeElement === ja; ja.remove(); b.hidden = false; if (fokus) b.focus({ preventScroll: true }); relayout(); }
    ja.type = 'button'; ja.append(el('strong', null, 'Ja, rensa alla'), el('span', null, 'Sparmål, el och extra blir kvar'));
    ja.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); ater(); } });
    ja.addEventListener('click', function () {
      if (Date.now() - start < 500) return; // dubbelklick
      $('eb-kat').querySelectorAll('input.eb-lim').forEach(function (i) { i.value = ''; });
      budgetAndrad(); ater();
      $('eb-status').textContent = 'Rensat, men inte sparat än.'; $('eb-status').className = 'small dov';
    });
    b.before(ja); b.hidden = true; ja.focus({ preventScroll: true }); relayout();
  });
  $('eb-spara').addEventListener('click', function () {
    var kat = {}, fel = '';
    $('eb-kat').querySelectorAll('input.eb-lim').forEach(function (i) { var t = i.value.trim(); if (!t) return; var v = parseKr(t); if (v === null || v < 0) fel = i.dataset.k; else if (v > 0) kat[i.dataset.k] = Math.round(v); });
    // kategorier med budget som inte syns denna månad behålls
    Object.keys(bud.inst.kat).forEach(function (k) { if (!$('eb-kat').querySelector('input.eb-lim[data-k="' + CSS.escape(k) + '"]')) kat[k] = bud.inst.kat[k]; });
    var sv = $('eb-spar').value.trim(), elv = $('eb-el').value.trim();
    if (!fel && sv && !(parseKr(sv) >= 0)) fel = 'Månadssparmål';
    if (!fel && elv && !(parseKr(elv) >= 0)) fel = 'Planerad elkostnad';
    if (fel) { $('eb-status').textContent = 'Ogiltigt belopp för ' + fel + '.'; $('eb-status').className = 'small error'; return; }
    var extra = [];
    $('eb-extra').querySelectorAll('.eb-extra-rad').forEach(function (r) { var v = parseKr(r.querySelector('.eb-ex-v').value); if (v > 0) extra.push({ n: r.querySelector('.eb-ex-n').value.trim() || 'Extra', v: Math.round(v) }); });
    var b = $('eb-spara'); b.disabled = true; $('eb-status').textContent = 'Sparar…'; $('eb-status').className = 'small dov';
    api('ekoSparaBudget', { manad: bud.manad, kat: kat, sparMal: parseKr(sv) || 0, el: parseKr(elv) || 0, extra: extra }).then(function (ny) {
      bud.inst = ny; bud.andrad = false; $('eb-status').textContent = 'Sparat ✓'; $('eb-status').className = 'small good';
      api('ekoBudget', { force: true }).then(function (x) { state.d.budget = x; }).catch(function () {});
      api('ekoInstallningar').then(function (x) { state.d.inst = x; }).catch(function () {});
    }).catch(function (e) { b.disabled = false; $('eb-status').textContent = e.message; $('eb-status').className = 'small error'; });
  });

  /* ---------- Navigering och filter ---------- */
  var TITLAR = { eo: 'Ekonomi', ev: 'Varningar', ed: 'Månaden', em: 'Månad för månad', ea: 'Analys', eb: 'Budget', eu: 'Kommande kostnader', et: 'Transaktioner', ec: 'Räkningar', eh: 'Matkostnader', ew: 'Elkostnad', ei: 'Importera kontoutdrag', ek: 'Konton', es: 'Sparande och skatt', ef: 'Företaget', fl: 'Produkter och lager', ff: 'Fakturor', fm: 'Moms och deklaration', eq: 'Utskrifter', en: 'Inställningar', ey: 'Flytt' };
  // Vyer där hela historiken går att välja, och vyer där valen år och person inte betyder något
  var ALLA_AR = { em: 1, ec: 1, eh: 1, ew: 1, ef: 1 }, UTAN_AR = { ed: 1, fl: 1, ff: 1, eq: 1, en: 1, ev: 1, ea: 1, eu: 1, ek: 1, eb: 1, ei: 1, ey: 1 }, UTAN_VEM = { fl: 1, ff: 1, fm: 1, eq: 1, en: 1, ev: 1, ea: 1, ew: 1, eb: 1, ei: 1, ey: 1, ef: 1 };
  function sektion(vy) { return document.querySelector('main .view[data-view="' + vy + '"]'); }
  /** Underflikar (data-under) hör till sin flik i menyn, som i hubben. */
  function flikFor(vy) { var s = sektion(vy); return s && s.dataset.under || vy; }
  function ritaUnderflikar() {
    var flik = flikFor(state.view), under = document.querySelectorAll('main .view[data-under="' + flik + '"]'), h = $('underflikar');
    h.hidden = !under.length;
    h.replaceChildren.apply(h, !under.length ? [] : [sektion(flik)].concat(Array.prototype.slice.call(under)).map(function (s) {
      var vy = s.dataset.view, b = el('button', vy === state.view ? 'active aktiv' : null, s.dataset.namn || 'Översikt');
      b.type = 'button'; b.dataset.vy = vy; b.setAttribute('aria-pressed', String(vy === state.view)); return b;
    }));
  }
  $('underflikar').addEventListener('click', function (e) { var b = e.target.closest('button[data-vy]'); if (b) visaFlik(b.dataset.vy); });
  function visaFlik(vy) {
    var b = document.querySelector('button[data-view="' + flikFor(vy) + '"]'); if (!b || !sektion(vy)) return;
    state.view = vy; HubLaddar.ny();
    ritaUnderflikar();
    $('page-title').textContent = TITLAR[vy];
    document.querySelectorAll('#side button[data-view]').forEach(function (x) { x.classList.toggle('active', x === b); x.classList.toggle('aktiv', x === b); });
    document.querySelectorAll('main .view').forEach(function (v) { v.hidden = v.dataset.view !== vy; });
    // Fliken sparas i adressen så att F5 stannar kvar på samma sida (Niklas 2026-12-18)
    try { history.replaceState(null, '', vy === 'eo' ? location.pathname + location.search : '#' + vy); } catch (e) { /* file:// m.m. */ }
    renderAll();
  }
  $('side').addEventListener('click', function (e) { var b = e.target.closest('button[data-view]'); if (b) visaFlik(b.dataset.view); });
  $('eo-import-knapp').addEventListener('click', function () { visaFlik('ei'); });
  function renderImportPuff() {
    var k = importKonton().filter(function (x) { return x.senast && x.senast.d; }), aldst = k.reduce(function (a, x) { return !a || x.senast.d < a.senast.d ? x : a; }, null);
    $('eo-import-text').textContent = aldst ? 'Äldst importerade konto är ' + kontoEtikett(aldst) + ', senast ' + datum(aldst.senast.d) + '.' : 'Lägg in kontoutdrag från banken.';
  }
  function ritaFilter() {
    E.arsKnappar('ar-filter', state.d.trans, state.vem, state.ar, ALLA_AR[state.view] ? { vald: state.arAlla } : null);
    $('ar-filter').hidden = !!UTAN_AR[state.view]; $('vem-filter').hidden = !!UTAN_VEM[state.view];
    E.vemKnappar('vem-filter', state.start && state.start.personer, state.vem);
  }
  $('ar-filter').addEventListener('click', function (e) { var b = e.target.closest('button[data-v]'); if (b) { state.arAlla = b.dataset.v === 'alla'; if (!state.arAlla) state.ar = b.dataset.v; state.visa = 200; renderAll(); } });
  $('vem-filter').addEventListener('click', function (e) { var b = e.target.closest('button[data-v]'); if (b) { state.vem = b.dataset.v; state.visa = 200; renderAll(); } });

  function relayout() { if (window.HubKort) HubKort.layout(state.view); }
  var ritar = false;
  function renderAll() {
    if (ritar) return; ritar = true;
    try {
      ritaFilter();
      var v = state.view;
      V.rita(v); FTG.rita(v); SKRIV.rita(v); INST.rita(v);
      if (v === 'eo' && state.d.trans) { V.ritaVarnKort(); E.oversikt(state.d.trans, state.vem, state.ar); E.budget(state.d.budget); renderImportPuff(); }
      else if (v === 'et') { renderTrans(); renderRegler(); }
      else if (v === 'eb') { if (!bud.andrad) renderBudgetPlan(); }
      else if (v === 'ek') { renderKonton(); V.ritaKontoLage(); }
      else if (v === 'ei') { renderImportSenast(); if (!logg.hamtad && state.start && state.start.flyttad) hamtaLogg(false); }
      else if (v === 'es') renderSkatt();
      else if (v === 'ey') renderFlytt();
      relayout();
      $('ts-nu').textContent = (window.HubKort ? HubKort.textSidaNu(v) : 100) + ' %';
    } finally { ritar = false; }
  }

  /* ---------- Meny ---------- */
  $('mer').addEventListener('click', function () { var ut = !$('side').classList.contains('ikon-ut'); $('side').classList.toggle('ikon-ut', ut); $('mer').setAttribute('aria-expanded', String(ut)); });
  $('avd-knapp').addEventListener('click', function (e) { e.stopPropagation(); var g = $('avd-knapp').parentElement, ut = !g.classList.contains('oppen'); g.classList.toggle('oppen', ut); $('avd-knapp').setAttribute('aria-expanded', String(ut)); });
  document.addEventListener('click', function (e) { if (!e.target.closest('.avdgrupp')) { $('avd-knapp').parentElement.classList.remove('oppen'); } });
  document.querySelectorAll('main .view.rut').forEach(function (sek) { HubKort.init(sek.dataset.view, sek); });
  HubKort.onAndrad(function () { renderAll(); });
  $('ts-minus').addEventListener('click', function () { HubKort.textSida(state.view, -1); });
  $('ts-plus').addEventListener('click', function () { HubKort.textSida(state.view, 1); });
  HubLayout.start(api);
  HubTema.start(api);
  $('layout-knapp').addEventListener('click', function () { HubLayout.oppna(state.view); });
  $('uppdatera').addEventListener('click', function () { HubLaddar.ny(); laddaAllt(true); });
  var d = new Date().toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
  $('page-date').textContent = d.charAt(0).toUpperCase() + d.slice(1);

  /* ---------- Start ---------- */
  function meddela(t) { $('eko-meddelande').hidden = !t; $('eko-meddelande').textContent = t || ''; }
  function laddaAllt(force) {
    $('sync-status').textContent = 'Hämtar…';
    return api('ekoStart').then(function (s) {
      state.start = s;
      $('tab-flytt').hidden = !s.agare;
      if (window.HubAvdelningar) HubAvdelningar.visaAgare(!!s.agare);
      if (!s.flyttad) {
        meddela(s.agare ? 'Ekonomin är inte flyttad till hubben än. Gå till fliken Flytt.' : 'Ekonomin är inte flyttad till hubben än.');
        if (s.agare) visaFlik('ey'); else renderAll();
        $('sync-status').textContent = '';
        return;
      }
      meddela('');
      var p = { force: !!force };
      // Bara till för jämförelsen med elräkningens prognos, så det gör inget om den inte går att hämta
      api('ekoElrakning').then(function (x) { state.d.elrakning = x; renderAll(); }).catch(function () {});
      return Promise.all([
        api('ekoInstallningar').then(function (x) { state.d.inst = x; FTG.glom(); renderAll(); }),
        api('ekoTransaktioner', p).then(function (x) { state.d.trans = x; renderAll(); }),
        api('ekoKonton', p).then(function (x) { state.d.konton = x; renderAll(); }),
        api('ekoSparande', p).then(function (x) { state.d.sparande = x; renderAll(); }),
        api('ekoSkatt', p).then(function (x) { state.d.skatt = x; renderAll(); }),
        api('ekoForetag', p).then(function (x) { state.d.foretag = x; FTG.glom(); renderAll(); }),
        api('ekoBudget', p).then(function (x) { state.d.budget = x; renderAll(); })
      ]).then(function () {
        $('sync-status').textContent = 'Hämtad ' + new Date().toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
      });
    }).catch(function (e) { meddela(e.message); $('sync-status').textContent = ''; });
  }
  var delat = { state: state, api: api, oppnaTx: oppnaTx, visaFlik: visaFlik, renderAll: renderAll, laddaAllt: laddaAllt, meddela: meddela, meddelaKort: meddelaKort, parseKr: parseKr, rubrik: E.rubrik, relayout: relayout, oppnaInst: function () { visaFlik('en'); } };
  [V, SKRIV, FTG, INST].forEach(function (m) { m.start(delat); });
  (function () {
    var start = location.hash.slice(1);
    if (TITLAR[start] && start !== 'eo' && start !== 'ey') visaFlik(start);
  })();
  renderAll();
  laddaAllt(false);
})();
