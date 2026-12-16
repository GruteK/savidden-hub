/* Savidden Hub – avdelningen Ekonomi. Samma inloggning och design som resten av hubben.
 * Ekonomidata sparas aldrig i webbläsaren (ingen localStorage), bara i minnet medan sidan är öppen. */
(function () {
  'use strict';

  var CFG = window.HUB_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var TOKEN_KEY = 'hub:token';
  var token = localStorage.getItem(TOKEN_KEY);
  if (!token) { location.replace('./?till=ekonomi'); return; }

  var state = { view: 'eo', ar: String(new Date().getFullYear()), vem: 'alla', start: null, d: {}, visa: 200, konto: null };

  /* ---------- Visningsläge (samma som hubben) ---------- */
  function pickMode() {
    var forced = localStorage.getItem('hub:mode');
    if (forced === 'desktop' || forced === 'tablet' || forced === 'mobile') return forced;
    var w = window.innerWidth;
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
    return fetch(CFG.apiUrl, {
      method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, params: params || {}, token: token }), redirect: 'follow', credentials: 'omit'
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (res.ok) return res.data;
      if (res.status === 401) { localStorage.removeItem(TOKEN_KEY); location.replace('./?till=ekonomi'); }
      var e = new Error(res.error || 'Fel från servern'); e.status = res.status; throw e;
    });
  }

  /* ---------- Hjälp ---------- */
  var NF = {};
  function nf(d) { return NF[d] || (NF[d] = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: d, maximumFractionDigits: d })); }
  function kr(v, d) { return v == null || isNaN(v) ? '–' : nf(d || 0).format(v) + ' kr'; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function card(label, value, sub, cls) {
    var c = el('div', 'card'); c.appendChild(el('div', 'label', label));
    c.appendChild(el('div', 'value' + (cls ? ' ' + cls : ''), value)); if (sub) c.appendChild(el('div', 'sub', sub)); return c;
  }
  function kpi(id, value, sub, cls) {
    var h = $(id); h.replaceChildren(el('div', 'kpi-v' + (cls ? ' ' + cls : ''), value)); if (sub) h.appendChild(el('div', 'kpi-s', sub));
  }
  function fill(id, nodes) { var h = $(id); h.replaceChildren.apply(h, nodes); }
  function tabell(id, head, rows, numCols) {
    var t = $(id), tr = el('tr');
    head.forEach(function (h, i) { var th = el('th', numCols && numCols.indexOf(i) >= 0 ? 'num' : null, h); tr.appendChild(th); });
    var out = [tr];
    rows.forEach(function (r) {
      var x = el('tr');
      r.forEach(function (v, i) { x.appendChild(el('td', numCols && numCols.indexOf(i) >= 0 ? 'num' : null, v == null ? '' : String(v))); });
      out.push(x);
    });
    if (!rows.length) { var e = el('tr'), td = el('td', 'dov', 'Inget att visa.'); td.colSpan = head.length; e.appendChild(td); out.push(e); }
    t.replaceChildren.apply(t, out);
  }
  var MAN = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  function manNamn(ym) { return MAN[+ym.slice(5, 7) - 1] + ' ' + ym.slice(0, 4); }
  function datum(iso) { if (!iso) return '–'; var d = new Date(iso + 'T12:00:00'); return d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'long', year: 'numeric' }); }

  /* Diagram i kort: staplar, linje, yta, tabell eller nyckeltal efter kortets val och storlek (diagram.js). */
  function barChart(hostId, items, fmt, titel, nyckel, typ) {
    window.HubDiagram.rita($(hostId), items.map(function (it) {
      return { v: it.v, label: it.kort, cls: it.cls || 'buy', title: it.namn + ': ' + fmt(it.v) };
    }), { fmt: function (v) { return nf(0).format(v); }, stor: fmt, nyckel: nyckel || 'summa', title: titel, typ: typ || 'staplar' });
  }
  /* Nyckeltal som räknar upp när värdet ändras, med en liten kurva när kortet är större än 1×1. */
  function kpiSerie(id, value, sub, cls, serie) {
    var host = $(id), v = el('div', 'kpi-v' + (cls ? ' ' + cls : ''), value), nodes = [v];
    if (sub) nodes.push(el('div', 'kpi-s', sub));
    var kort = host.closest('.kort'), st = kort ? kort.dataset.storlek : '';
    var g = serie && serie.length > 1 && st !== 'liten' ? el('div', 'kpi-graf') : null;
    if (g) nodes.push(g);
    host.classList.toggle('med-graf', !!g);
    var forra = host.dataset.tal ? Number(host.dataset.tal) : null;
    host.replaceChildren.apply(host, nodes);
    var nytt = window.HubDiagram.tal(value);
    if (nytt != null && nytt !== forra) { window.HubDiagram.rakna(v, forra); host.dataset.tal = nytt; }
    if (g) window.HubDiagram.spark(g, serie, 'staplar');
  }

  /* ---------- Data ---------- */
  // Rad: [datum, beskrivning, företag, kategori, typ, belopp, egenKat, egenBeskr, anteckning, egetFtg, räknasInte, källa]
  function personNamn(id) { var p = (state.start.personer || []).filter(function (x) { return x.id === id; })[0]; return p ? p.namn : id; }
  function allaRader() {
    var t = state.d.trans; if (!t) return [];
    var out = [];
    t.personer.forEach(function (p) {
      if (state.vem !== 'alla' && state.vem !== p.id) return;
      p.rader.forEach(function (r) { out.push({ r: r, vem: p.namn }); });
    });
    if (state.vem === 'alla' || state.vem === 'gem') t.gemensam.forEach(function (r) { out.push({ r: r, vem: 'Gemensamt' }); });
    return out;
  }
  function summa(rader) {
    var s = { ink: 0, utg: 0, spar: 0, n: 0 };
    rader.forEach(function (x) {
      var r = x.r; if (r[10]) return;
      if (r[4] === 'Utgift') s.utg += -r[5]; else if (r[4] === 'Inkomst') s.ink += r[5]; else if (r[4] === 'Sparande') s.spar += -r[5];
      s.n++;
    });
    return s;
  }
  function arsRader() { return allaRader().filter(function (x) { return x.r[0].slice(0, 4) === state.ar; }); }

  /* ---------- Översikt ---------- */
  function renderOversikt() {
    var rader = arsRader(), s = summa(rader);
    var fjol = String(+state.ar - 1), sf = summa(allaRader().filter(function (x) { return x.r[0].slice(0, 4) === fjol; }));
    function jmf(nu, da) { return da ? (nu >= da ? '+' : '−') + kr(Math.abs(nu - da)) + ' mot ' + fjol : null; }
    function serie(typ, tecken) {
      var M = {};
      rader.forEach(function (x) { var r = x.r; if (r[10] || r[4] !== typ) return; var k = r[0].slice(0, 7); M[k] = (M[k] || 0) + tecken * r[5]; });
      return Object.keys(M).sort().map(function (k) { return { v: Math.max(0, M[k]), title: manNamn(k) + ': ' + kr(M[k]) }; });
    }
    kpiSerie('eo-ink', kr(s.ink), jmf(s.ink, sf.ink), null, serie('Inkomst', 1));
    kpiSerie('eo-utg', kr(s.utg), jmf(s.utg, sf.utg), null, serie('Utgift', -1));
    kpiSerie('eo-spar', kr(s.spar), jmf(s.spar, sf.spar), null, serie('Sparande', -1));
    var netto = s.ink - s.utg - s.spar;
    kpiSerie('eo-netto', kr(netto), 'inkomster − utgifter − sparande', netto < 0 ? 'bad' : null);
    var M = {};
    rader.forEach(function (x) { var r = x.r; if (r[10] || r[4] !== 'Utgift') return; var k = r[0].slice(0, 7); M[k] = (M[k] || 0) - r[5]; });
    var items = [];
    for (var m = 1; m <= 12; m++) {
      var key = state.ar + '-' + ('0' + m).slice(-2);
      if (key > new Date().toISOString().slice(0, 7)) break;
      items.push({ namn: manNamn(key), kort: MAN[m - 1], v: Math.round(M[key] || 0) });
    }
    var snitt = items.length ? items.reduce(function (a, b) { return a + b.v; }, 0) / items.length : 0;
    $('eo-man-info').textContent = items.length ? 'snitt ' + kr(snitt) + ' per månad' : '';
    barChart('eo-man-chart', items, function (v) { return kr(v); }, 'Utgifter', 'snitt');
    var K = {}, S = {};
    rader.forEach(function (x) {
      var r = x.r; if (r[10] || r[4] !== 'Utgift') return;
      K[r[3]] = (K[r[3]] || 0) - r[5];
      var st = S[r[2]] || (S[r[2]] = { v: 0, n: 0 }); st.v -= r[5]; st.n++;
    });
    var tot = s.utg || 1;
    tabell('eo-kat', ['Kategori', 'Belopp', 'Andel'], Object.keys(K).sort(function (a, b) { return K[b] - K[a]; }).slice(0, 15)
      .map(function (k) { return [k || '–', kr(K[k]), nf(0).format(K[k] / tot * 100) + ' %']; }), [1, 2]);
    tabell('eo-stalle', ['Inköpsställe', 'Antal', 'Belopp'], Object.keys(S).sort(function (a, b) { return S[b].v - S[a].v; }).slice(0, 15)
      .map(function (k) { return [k || '–', S[k].n, kr(S[k].v)]; }), [1, 2]);
  }

  /* ---------- Budget (alltid innevarande månad, hela hushållet) ---------- */
  function renderBudget() {
    var b = state.d.budget; if (!b || !$('eo-budget')) return;
    var r = b.rorlig, andel = r.budget ? r.utfall / r.budget : 0, fore = r.takt - r.utfall;
    kpiSerie('eo-budget', kr(r.kvar), (fore >= 0 ? kr(fore) + ' under takten' : kr(-fore) + ' över takten') +
      (r.kvarPerDag != null ? ' · ' + kr(r.kvarPerDag) + ' per dag' : ''), r.kvar < 0 ? 'bad' : null,
      b.kurva.map(function (v, i) { return { v: v, title: (i + 1) + ' ' + MAN[+b.manad.slice(5, 7) - 1] + ': ' + kr(v) }; }));
    $('eo-budget-info').textContent = manNamn(b.manad) + ', dag ' + b.dagarGatt + ' av ' + b.dagar + (b.senastData ? ' · data t.o.m. ' + datum(b.senastData) : '');
    var mat = $('eo-budget-matare');
    if (mat) {
      var fyll = el('div', 'eko-matare-fyll' + (andel > 1 ? ' over' : andel > b.dagarGatt / b.dagar ? ' varm' : ''));
      var bredd = Math.min(100, andel * 100).toFixed(1) + '%', forra = mat.dataset.bredd;
      fyll.style.width = forra || '0%';
      if (forra !== bredd) requestAnimationFrame(function () { requestAnimationFrame(function () { fyll.style.width = bredd; }); });
      else fyll.style.width = bredd;
      mat.dataset.bredd = bredd;
      var takt = el('div', 'eko-matare-takt'); takt.style.left = (b.dagarGatt / b.dagar * 100).toFixed(1) + '%'; takt.title = 'Takt idag';
      mat.replaceChildren(fyll, takt);
      $('eo-budget-text').textContent = kr(r.utfall) + ' av ' + kr(r.budget) + ' i rörliga utgifter. Fasta räkningar: ' + kr(b.fasta.utfall) + ' av ' + kr(b.fasta.budget) + '.' +
        (b.extra.length ? ' Extra denna månad: ' + b.extra.map(function (x) { return x.n + ' ' + kr(x.v); }).join(', ') + '.' : '');
    }
    tabell('eo-budget-kat', ['Kategori', 'Budget', 'Utfall', 'Kvar'], b.kategorier.filter(function (k) { return k.budget || k.utfall; }).map(function (k) {
      return [k.k + (k.fast ? ' (fast)' : ''), k.budget ? kr(k.budget) : '–', kr(k.utfall), k.budget ? kr(k.budget - k.utfall) : '–'];
    }), [1, 2, 3]);
    Array.prototype.forEach.call($('eo-budget-kat').querySelectorAll('tr'), function (tr) {
      var c = tr.lastChild; if (c && /^[−-]/.test(c.textContent)) c.classList.add('bad');
    });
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
    var q = $('et-sok').value.trim().toLowerCase(), kat = sel.value, typ = $('et-typ').value, fr = $('et-fran').value, ti = $('et-till').value;
    var rader = allaRader().filter(function (x) {
      var r = x.r;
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
  }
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

  /* ---------- Sparande ---------- */
  function renderSparande() {
    var s = state.d.sparande; if (!s) return;
    var lista = s.personer.concat([s.gemensam]).filter(function (p) { return state.vem === 'alla' || p.id === state.vem || (state.vem === 'gem' && p === s.gemensam); });
    var kort = [], konton = [], mal = [], ar = [];
    lista.forEach(function (p) {
      if (p.fel) { kort.push(card(p.namn, '–', p.fel)); return; }
      kort.push(card(p.namn + ' totalt', kr(p.totalt)));
      p.rutor.forEach(function (r) { kort.push(card(p.namn + ' · ' + r.l, r.v, r.s)); });
      p.konton.forEach(function (k) { konton.push([p.namn, k.n, k.t, kr(k.v), k.andel, k.senast || k.per]); });
      p.mal.forEach(function (m) { mal.push([p.namn + ' · ' + m.l, m.v]); });
      p.ar.forEach(function (r) { ar.push([p.namn].concat(r)); });
    });
    $('es-info').textContent = s.ogonblick ? 'som det såg ut vid flytten ' + datum(s.ogonblick.slice(0, 10)) : '';
    fill('es-cards', kort);
    tabell('es-konton', ['Vem', 'Konto', 'Typ', 'Värde', 'Andel', 'Senast'], konton, [3]);
    fill('es-mal', mal.reduce(function (a, m) { a.push(el('dt', null, m[0])); a.push(el('dd', null, m[1])); return a; }, []));
    var rub = (lista[0] && lista[0].arRubrik) || ['År', '', '', ''];
    tabell('es-ar', ['Vem'].concat(rub), ar, [2, 3, 4]);
  }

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

  /* ---------- Företaget ---------- */
  function renderForetag() {
    var f = state.d.foretag; if (!f) return;
    function iAr(x) { return String(x.d || '').slice(0, 4) === state.ar; }
    var salj = (f.sales || []).filter(iAr), kost = (f.costs || []).filter(iAr), fakt = (f.inv || []).filter(iAr);
    var oms = salj.reduce(function (a, x) { return a + (+x.q || 0) * (+x.pr || 0); }, 0);
    var vk = salj.reduce(function (a, x) { return a + (+x.q || 0) * (+x.c || 0) + (+x.f || 0) + (+x.fee || 0); }, 0);
    var k = kost.reduce(function (a, x) { return a + Math.abs(+x.a || 0); }, 0);
    fill('ef-cards', [card('Försäljning', kr(oms), salj.length + ' rader'), card('Kostnad sålda varor', kr(vk), 'material, frakt och avgifter'),
      card('Övriga kostnader', kr(k), kost.length + ' rader'), card('Resultat', kr(oms - vk - k), null, oms - vk - k < 0 ? 'bad' : 'good'),
      card('Obetalda fakturor', String(fakt.filter(function (x) { return x.st !== 'Betald' && !x.pd; }).length))]);
    function srt(a, b) { return String(b.d).localeCompare(String(a.d)); }
    tabell('ef-salj', ['Datum', 'Produkt', 'Antal', 'Pris', 'Kanal'], salj.sort(srt).map(function (x) { return [x.d, x.p, x.q, kr(+x.pr, 2), x.ch]; }), [2, 3]);
    tabell('ef-kost', ['Datum', 'Beskrivning', 'Kategori', 'Belopp'], kost.sort(srt).map(function (x) { return [x.d, x.t, x.k, kr(+x.a, 2)]; }), [3]);
    tabell('ef-fakt', ['Nr', 'Datum', 'Förfaller', 'Kund', 'Belopp inkl moms', 'Status', 'Betald'], fakt.sort(srt).map(function (x) {
      return [x.no, x.d, x.due, x.cu, kr(+x['in'], 2), x.st, x.pd];
    }), [4]);
  }

  /* ---------- Flytt (bara ägaren) ---------- */
  function renderFlytt() {
    var s = state.start;
    $('ey-status').textContent = !s ? '' : s.flyttad ? 'Flyttad ' + new Date(s.flyttadTid).toLocaleString('sv-SE') + '.'
      : s.konfigurerad ? 'Inte flyttad än. Allt är förberett.' : 'Lägg först in EKO_KONFIG i hubbens Script Properties.';
    $('ey-kontroll').disabled = !s || !s.flyttad;
  }
  function visaResultat(nodes) { fill('ey-resultat', nodes); relayout(); }
  $('ey-migrera').addEventListener('click', function () {
    var b = $('ey-migrera'); b.disabled = true; visaResultat([el('p', 'dov', 'Flyttar… det kan ta en minut.')]);
    api('ekoMigrera').then(function (r) {
      b.disabled = false; visaResultat([el('p', 'good', 'Klart.')].concat(r.rapport.map(function (x) { return el('div', 'small', x); })));
      laddaAllt(true);
    }).catch(function (e) { b.disabled = false; visaResultat([el('p', 'error', e.message)]); });
  });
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

  /* ---------- Navigering och filter ---------- */
  var TITLAR = { eo: 'Ekonomi', et: 'Transaktioner', ek: 'Konton', es: 'Sparande och skatt', ef: 'Företaget', ey: 'Flytt' };
  function visaFlik(vy) {
    var b = document.querySelector('button[data-view="' + vy + '"]'); if (!b) return;
    state.view = vy;
    $('page-title').textContent = TITLAR[vy];
    document.querySelectorAll('#tabs button[data-view]').forEach(function (x) { x.classList.toggle('active', x === b); x.classList.toggle('aktiv', x === b); });
    document.querySelectorAll('main .view').forEach(function (v) { v.hidden = v.dataset.view !== vy; });
    renderAll();
  }
  $('tabs').addEventListener('click', function (e) { var b = e.target.closest('button[data-view]'); if (b) visaFlik(b.dataset.view); });
  $('tab-flytt').addEventListener('click', function () { visaFlik('ey'); });

  function filterKnappar(id, val, lista) {
    var h = $(id), rub = h.querySelector('.filter-rub');
    var btns = lista.map(function (x) { var b = el('button', x[0] === val ? 'aktiv' : null, x[1]); b.type = 'button'; b.dataset.v = x[0]; return b; });
    h.replaceChildren.apply(h, [rub].concat(btns));
  }
  function ritaFilter() {
    var ar = {}, nu = new Date().getFullYear();
    ar[nu] = 1;
    if (state.d.trans) allaRader().forEach(function (x) { ar[x.r[0].slice(0, 4)] = 1; });
    filterKnappar('ar-filter', state.ar, Object.keys(ar).sort().reverse().slice(0, 4).reverse().map(function (y) { return [y, y]; }));
    var vem = [['alla', 'Alla']].concat(((state.start && state.start.personer) || []).map(function (p) { return [p.id, p.namn]; })).concat([['gem', 'Gemensamt']]);
    filterKnappar('vem-filter', state.vem, vem);
  }
  $('ar-filter').addEventListener('click', function (e) { var b = e.target.closest('button[data-v]'); if (b) { state.ar = b.dataset.v; state.visa = 200; renderAll(); } });
  $('vem-filter').addEventListener('click', function (e) { var b = e.target.closest('button[data-v]'); if (b) { state.vem = b.dataset.v; state.visa = 200; renderAll(); } });

  function relayout() { if (window.HubKort) HubKort.layout(state.view); }
  var ritar = false;
  function renderAll() {
    if (ritar) return; ritar = true;
    try {
      ritaFilter();
      var v = state.view;
      if (v === 'eo' && state.d.trans) { renderOversikt(); renderBudget(); }
      else if (v === 'et') renderTrans();
      else if (v === 'ek') renderKonton();
      else if (v === 'es') { renderSparande(); renderSkatt(); }
      else if (v === 'ef') renderForetag();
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
  $('layout-knapp').addEventListener('click', function () { HubKort.laggTill(state.view); });
  $('uppdatera').addEventListener('click', function () { laddaAllt(true); });
  var d = new Date().toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
  $('page-date').textContent = d.charAt(0).toUpperCase() + d.slice(1);

  /* ---------- Start ---------- */
  function meddela(t) { $('eko-meddelande').hidden = !t; $('eko-meddelande').textContent = t || ''; }
  function laddaAllt(force) {
    $('sync-status').textContent = 'Hämtar…';
    return api('ekoStart').then(function (s) {
      state.start = s;
      $('tab-flytt').hidden = !s.agare;
      if (!s.flyttad) {
        meddela(s.agare ? 'Ekonomin är inte flyttad till hubben än. Gå till fliken Flytt.' : 'Ekonomin är inte flyttad till hubben än.');
        if (s.agare) visaFlik('ey'); else renderAll();
        $('sync-status').textContent = '';
        return;
      }
      meddela('');
      var p = { force: !!force };
      return Promise.all([
        api('ekoTransaktioner', p).then(function (x) { state.d.trans = x; renderAll(); }),
        api('ekoKonton', p).then(function (x) { state.d.konton = x; renderAll(); }),
        api('ekoSparande', p).then(function (x) { state.d.sparande = x; renderAll(); }),
        api('ekoSkatt', p).then(function (x) { state.d.skatt = x; renderAll(); }),
        api('ekoForetag', p).then(function (x) { state.d.foretag = x; renderAll(); }),
        api('ekoBudget', p).then(function (x) { state.d.budget = x; renderAll(); })
      ]).then(function () {
        $('sync-status').textContent = 'Hämtad ' + new Date().toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
      });
    }).catch(function (e) { meddela(e.message); $('sync-status').textContent = ''; });
  }
  renderAll();
  laddaAllt(false);
})();
