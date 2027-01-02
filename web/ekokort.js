/* Savidden Hub – ekonomikorten som finns både i avdelningen Ekonomi (ekonomi.js) och på hubbens flik Ekonomi (ekoflik.js):
 * nyckeltal, utgifter per månad, kategorier, inköpsställen och månadens budget. Ritar bara, hämtar ingenting.
 * Korten hittas på sina id (eo-…), som är samma på båda sidorna. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- Hjälp ---------- */
  var NF = {};
  function nf(d) { return NF[d] || (NF[d] = new Intl.NumberFormat('sv-SE', { minimumFractionDigits: d, maximumFractionDigits: d })); }
  function kr(v, d) { return v == null || isNaN(v) ? '–' : nf(d || 0).format(v) + ' kr'; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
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
    }), { fmt: function (v) { return nf(0).format(v); }, stor: fmt, nyckel: nyckel || 'summa', title: titel, typ: typ || 'staplar', ljus: 'var(--grid)' });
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

  /** Byter kortets synliga rubrik (kort.js flyttar den från h2 till .kort-rub). */
  function rubrik(id, text) {
    var k = $(id).closest('.kort'), r = k && k.querySelector('.kort-rub, h2');
    if (r && r.textContent !== text) r.textContent = text;
  }

  /* ---------- Data ---------- */
  // Rad: [datum, beskrivning, företag, kategori, typ, belopp, egenKat, egenBeskr, anteckning, egetFtg, räknasInte, källa]
  /** Alla rader för vald person (vem: 'alla', person-id eller 'gem'). */
  function radLista(t, vem) {
    if (!t) return [];
    var out = [];
    t.personer.forEach(function (p) {
      if (vem !== 'alla' && vem !== p.id) return;
      p.rader.forEach(function (r) { out.push({ r: r, vem: p.namn, pid: p.id }); });
    });
    if (vem === 'alla' || vem === 'gem') t.gemensam.forEach(function (r) { out.push({ r: r, vem: 'Gemensamt', pid: 'gem' }); });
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

  /* ---------- Korten för ett år ---------- */
  function oversikt(trans, vem, ar) {
    var alla = radLista(trans, vem), rader = alla.filter(function (x) { return x.r[0].slice(0, 4) === ar; }), s = summa(rader);
    var fjol = String(+ar - 1), sf = summa(alla.filter(function (x) { return x.r[0].slice(0, 4) === fjol; }));
    function jmf(nu, da) { return da ? (nu >= da ? '+' : '−') + kr(Math.abs(nu - da)) + ' mot ' + fjol : null; }
    function serie(typ, tecken) {
      var M = {};
      rader.forEach(function (x) { var r = x.r; if (r[10] || r[4] !== typ) return; var k = r[0].slice(0, 7); M[k] = (M[k] || 0) + tecken * r[5]; });
      return Object.keys(M).sort().map(function (k) { return { v: Math.max(0, M[k]), title: manNamn(k) + ': ' + kr(M[k]) }; });
    }
    // Gemensamt: lönerna kommer in på era egna konton, så där visas det ni satt in (Niklas 2026-12-29).
    var insatt = vem === 'gem' && trans.insatt, inkSerie = serie('Inkomst', 1);
    if (insatt) {
      var I = {};
      insatt.concat(alla.filter(function (x) { return !x.r[10] && x.r[4] === 'Inkomst'; }).map(function (x) { return [x.r[0], x.r[1], x.r[5]]; }))
        .forEach(function (r) { var k = r[0].slice(0, 7); I[k] = (I[k] || 0) + r[2]; });
      var arSumma = function (y) { return Object.keys(I).reduce(function (a, k) { return k.slice(0, 4) === y ? a + I[k] : a; }, 0); };
      s.ink = arSumma(ar); sf.ink = arSumma(fjol);
      inkSerie = Object.keys(I).filter(function (k) { return k.slice(0, 4) === ar; }).sort().map(function (k) { return { v: I[k], title: manNamn(k) + ': ' + kr(I[k]) }; });
    }
    rubrik('eo-ink', insatt ? 'Insatt' : 'Inkomster');
    kpiSerie('eo-ink', kr(s.ink), jmf(s.ink, sf.ink), null, inkSerie);
    kpiSerie('eo-utg', kr(s.utg), jmf(s.utg, sf.utg), null, serie('Utgift', -1));
    kpiSerie('eo-spar', kr(s.spar), jmf(s.spar, sf.spar), null, serie('Sparande', -1));
    var netto = s.ink - s.utg - s.spar;
    kpiSerie('eo-netto', kr(netto), insatt && !s.spar ? 'insatt − utgifter' : 'inkomster − utgifter − sparande', netto < 0 ? 'bad' : null);
    var M = {};
    rader.forEach(function (x) { var r = x.r; if (r[10] || r[4] !== 'Utgift') return; var k = r[0].slice(0, 7); M[k] = (M[k] || 0) - r[5]; });
    var items = [];
    for (var m = 1; m <= 12; m++) {
      var key = ar + '-' + ('0' + m).slice(-2);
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
  function budget(b) {
    if (!b) return;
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
      var ljus = el('i', 'lj lj-spets' + (andel > 1 ? ' over' : andel > b.dagarGatt / b.dagar ? ' varm' : '')); ljus.style.left = bredd; ljus.hidden = !(andel > 0);
      var takt = el('div', 'eko-matare-takt'); takt.style.left = (b.dagarGatt / b.dagar * 100).toFixed(1) + '%'; takt.title = 'Takt idag';
      mat.replaceChildren(fyll, takt, ljus);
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

  /* ---------- Val av år och person ---------- */
  function filterKnappar(id, val, lista) {
    var h = $(id), rub = h.querySelector('.filter-rub');
    var btns = lista.map(function (x) { var b = el('button', x[0] === val ? 'aktiv' : null, x[1]); b.type = 'button'; b.dataset.v = x[0]; return b; });
    h.replaceChildren.apply(h, [rub].concat(btns));
  }
  /** alla: { vald } ger knappen Alla år och hela historiken i stället för de fyra senaste åren. */
  function arsKnappar(id, trans, vem, ar, alla) {
    var finns = {};
    finns[new Date().getFullYear()] = 1;
    radLista(trans, vem).forEach(function (x) { finns[x.r[0].slice(0, 4)] = 1; });
    var ys = Object.keys(finns).sort().slice(alla ? -8 : -4).map(function (y) { return [y, y]; });
    filterKnappar(id, alla && alla.vald ? 'alla' : ar, alla ? [['alla', 'Alla']].concat(ys) : ys);
  }
  function vemKnappar(id, personer, vem) {
    filterKnappar(id, vem, [['alla', 'Alla']].concat((personer || []).map(function (p) { return [p.id, p.namn]; })).concat([['gem', 'Gemensamt']]));
  }

  window.HubEkoKort = {
    nf: nf, kr: kr, el: el, tabell: tabell, MAN: MAN, manNamn: manNamn, datum: datum,
    rader: radLista, summa: summa, oversikt: oversikt, budget: budget, arsKnappar: arsKnappar, vemKnappar: vemKnappar, rubrik: rubrik
  };
})();
