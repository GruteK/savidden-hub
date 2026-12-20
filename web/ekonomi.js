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
      p.rader.forEach(function (r) { out.push({ r: r, vem: p.namn, pid: p.id }); });
    });
    if (state.vem === 'alla' || state.vem === 'gem') t.gemensam.forEach(function (r) { out.push({ r: r, vem: 'Gemensamt', pid: 'gem' }); });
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

  /* ---------- Sparande ---------- */
  function renderSparande() {
    var s = state.d.sparande; if (!s) return;
    var lista = s.personer.concat([s.gemensam]).filter(function (p) { return state.vem === 'alla' || p.id === state.vem || (state.vem === 'gem' && p === s.gemensam); });
    var kort = [], konton = [], mal = [], ar = [];
    lista.forEach(function (p) {
      var grupp = el('div', 'eko-sp-grupp'), rad = el('div', 'cards eko-sp');
      grupp.append(el('h3', null, p.namn), rad); kort.push(grupp);
      if (p.fel) { rad.appendChild(card('Sparande', '–', p.fel)); return; }
      if (!p.rutor.some(function (r) { return /totalt/i.test(r.l); })) rad.appendChild(card('Totalt', kr(p.totalt)));
      p.rutor.forEach(function (r) {
        var c = card(r.l, r.v, r.s), v = c.querySelector('.value');
        if (!/^[−\-–+]?[\d\s\u00a0,.%]+(kr)?$/.test(String(r.v).trim())) v.classList.add('txt');
        v.title = r.v; rad.appendChild(c);
      });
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
          var wb = XLSX.read(buf, { type: 'array', cellDates: true });
          return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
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
  function dagarSedan(d) { return Math.floor((Date.now() - new Date(d + 'T12:00:00').getTime()) / 864e5); }
  function renderImportSenast() {
    var nodes = importKonton().map(function (k) {
      var d = k.senast && k.senast.d, n = d ? dagarSedan(d) : null, rad = el('div', 'eko-senast-rad');
      rad.appendChild(el('span', null, kontoEtikett(k)));
      rad.appendChild(el('b', n === null ? 'dov' : n > 7 ? 'bad' : 'good', d ? 'importera från ' + d + (n === 0 ? ' (idag)' : ' (' + n + ' d sedan)') : 'ingen import än'));
      return rad;
    });
    fill('ei-senast', nodes);
  }
  function importUt(nodes) { fill('ei-ut', nodes); relayout(); }
  function laesFil(fil) {
    if (!fil) return;
    importUt([el('p', 'dov', 'Läser ' + fil.name + '…')]); imp = null;
    lasRader(fil).then(function (rows) {
      var k = kannIgen(rows);
      if (!k) throw new Error('Filen liknar inget kontoutdrag. Den behöver kolumnerna Datum (eller Bokföringsdag), Beskrivning och Belopp.');
      imp = { rows: rows, typ: k.typ, rubrik: k.rubrik, fil: fil.name, konto: gissaKonto(k.typ, rows, fil.name) };
      return forhandsgranska();
    }).catch(function (e) { importUt([el('p', 'error', e.message)]); });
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
      if (!r.nya) { nodes.push(el('p', 'good', 'Allt i filen finns redan i ' + konto.namn + '. Inget att lägga till.')); importUt(nodes); return; }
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
        api('ekoImport', { konto: konto.id, typ: typ, rader: imp.rader, skriv: true }).then(function (s) {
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
    $('tx-not').value = r[8] || '';
    $('tx-regel-ck').checked = false; $('tx-regel').hidden = true; $('tx-regel-text').value = foreslaRegel(r[1]); $('tx-regel-info').textContent = '';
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
    var r = tx.r, kat = $('tx-kat').value, egen = $('tx-egen').value.trim(), not = $('tx-not').value.trim(), nco = $('tx-ftg').value.trim();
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
      var bar = el('td', 'eb-bar-td'), stapel = el('div', 'eb-bar'); stapel.appendChild(el('i')); bar.appendChild(stapel);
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
    var lim = 0, n = 0, spAll = 0;
    $('eb-kat').querySelectorAll('input.eb-lim').forEach(function (inp) {
      var tr = inp.closest('tr'), v = parseKr(inp.value), l = v > 0 ? v : 0, s = +inp.dataset.spent, p = l ? s / l * 100 : 0;
      if (l) { lim += l; n++; }
      var i = tr.querySelector('.eb-bar i'); i.style.width = Math.min(100, p) + '%'; i.className = p > 100 ? 'over' : p >= 80 ? 'nara' : '';
      tr.querySelector('.eb-pct').textContent = l ? Math.round(p) + ' %' : '–';
      var k = tr.querySelector('.eb-kvar'); k.textContent = l ? kr(l - s) : '–'; k.className = 'num eb-kvar' + (l && l - s < 0 ? ' bad' : '');
    });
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
    var f = 1 + dir * (+$('eb-pct').value) / 100;
    $('eb-kat').querySelectorAll('input.eb-lim').forEach(function (i) {
      var v = parseKr(i.value); if (!(v > 0)) return;
      var r = Math.max(10, Math.round(v * f / 10) * 10); if (r === v) r = Math.max(10, v + dir * 10);
      i.value = nf(0).format(r);
    });
    budgetAndrad();
  }
  $('eb-sank').addEventListener('click', function () { skalaAlla(-1); });
  $('eb-hoj').addEventListener('click', function () { skalaAlla(1); });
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
    }).catch(function (e) { b.disabled = false; $('eb-status').textContent = e.message; $('eb-status').className = 'small error'; });
  });

  /* ---------- Navigering och filter ---------- */
  var TITLAR = { eo: 'Ekonomi', eb: 'Budget', et: 'Transaktioner', ei: 'Importera kontoutdrag', ek: 'Konton', es: 'Sparande och skatt', ef: 'Företaget', ey: 'Flytt' };
  function visaFlik(vy) {
    var b = document.querySelector('button[data-view="' + vy + '"]'); if (!b) return;
    state.view = vy;
    $('page-title').textContent = TITLAR[vy];
    document.querySelectorAll('#tabs button[data-view]').forEach(function (x) { x.classList.toggle('active', x === b); x.classList.toggle('aktiv', x === b); });
    document.querySelectorAll('main .view').forEach(function (v) { v.hidden = v.dataset.view !== vy; });
    // Fliken sparas i adressen så att F5 stannar kvar på samma sida (Niklas 2026-12-18)
    try { history.replaceState(null, '', vy === 'eo' ? location.pathname + location.search : '#' + vy); } catch (e) { /* file:// m.m. */ }
    renderAll();
  }
  $('tabs').addEventListener('click', function (e) { var b = e.target.closest('button[data-view]'); if (b) visaFlik(b.dataset.view); });
  $('tab-flytt').addEventListener('click', function () { visaFlik('ey'); });
  $('eo-import-knapp').addEventListener('click', function () { visaFlik('ei'); });
  function renderImportPuff() {
    var k = importKonton().filter(function (x) { return x.senast && x.senast.d; }), aldst = k.reduce(function (a, x) { return !a || x.senast.d < a.senast.d ? x : a; }, null);
    $('eo-import-text').textContent = aldst ? 'Äldst importerade konto är ' + kontoEtikett(aldst) + ', senast ' + datum(aldst.senast.d) + '.' : 'Lägg in kontoutdrag från banken.';
  }
  (function () {
    var start = location.hash.slice(1);
    if (TITLAR[start] && start !== 'eo' && start !== 'ey') visaFlik(start);
  })();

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
      if (v === 'eo' && state.d.trans) { renderOversikt(); renderBudget(); renderImportPuff(); }
      else if (v === 'et') { renderTrans(); renderRegler(); }
      else if (v === 'eb') { if (!bud.andrad) renderBudgetPlan(); }
      else if (v === 'ek') renderKonton();
      else if (v === 'ei') renderImportSenast();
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
      if (window.HubAvdelningar) HubAvdelningar.visaAgare(!!s.agare);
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
