/**
 * Ekonomi: det som ändrar data, som i gamla appen.
 *  - Import av kontoutdrag: raderna tolkas i webbläsaren (CSV/Excel) till samma kolumner som kontot har,
 *    och hubben lägger bara till de som inte redan finns (samma nyckel och räkning som gamla appens import).
 *    Nya rader kategoriseras direkt av reglerna och de egna ändringarna, eftersom kategoriseringen görs vid läsning.
 *  - Egna ändringar för en transaktion (kategori, företag, egen beskrivning, anteckning), nyckel datum|beskrivning|belopp.
 *  - Nya regler överst i listan ("gäller alla liknande köp"), och förhandsvisning av hur många rader ett mönster träffar.
 * Alla inloggade hubbanvändare får göra detta (Niklas 2026-12-16: båda ser och hjälper till med allt).
 */

var EKO_IMPORT_MAX_ = 5000;

/* Samma nyckel för rader från filen och rader som redan finns (gamla appens keyOf_). */
function ekoRadNyckel_(typ, r) {
  if (typ === 'bank') return [ekoIso_(r[0]), ekoTxt_(r[1]), ekoN2_(r[2]), ekoN2_(r[3])].join('|');
  if (typ === 'swed') return [ekoIso_(r[1]), ekoTxt_(r[5]), ekoN2_(r[6]), ekoN2_(r[7])].join('|');
  if (typ === 'ica') return [ekoIso_(r[0]), ekoTxt_(r[1]), ekoTxt_(r[2]), ekoN2_(r[3]), ekoN2_(r[4])].join('|');
  return [ekoIso_(r[0]), ekoTxt_(r[1]), ekoTxt_(r[2]), ekoTxt_(r[3]), ekoN2_(r[4]), ekoN2_(r[6])].join('|');
}
var EKO_DATUMKOL_ = { bank: 0, swed: 1, avanza: 0, ica: 0 };
var EKO_TALKOL_ = { bank: [2, 3], swed: [6, 7], ica: [3, 4], avanza: [4, 5, 6, 8, 9, 12] };

function ekoKontoAv_(konfig, id) {
  var k = konfig.konton.filter(function (x) { return x.id === id; })[0];
  if (!k) throw httpError_(404, 'Okänt konto.');
  return k;
}

/* Städar en rad från webbläsaren: rätt antal kolumner, datum som ÅÅÅÅ-MM-DD, tal som tal, text kapad. */
function ekoStadaRad_(typ, r) {
  var L = EKO_LAYOUT_[typ], tal = EKO_TALKOL_[typ], dk = EKO_DATUMKOL_[typ], out = [];
  if (!Array.isArray(r)) return null;
  for (var i = 0; i < L.kol; i++) {
    var v = r[i];
    if (tal.indexOf(i) >= 0) { var n = ekoNum_(v); out.push(n === null ? null : Math.round(n * 100) / 100); }
    else if (i === dk || (typ === 'swed' && (i === 2 || i === 3))) out.push(ekoIso_(v) || null);
    else { var t = ekoTxt_(v).slice(0, 300); out.push(t === '' ? null : t); }
  }
  var belopp = typ === 'bank' ? 2 : typ === 'swed' ? 6 : typ === 'ica' ? 3 : 6;
  if (!out[dk] || out[belopp] === null) return null;
  return out;
}

/* Importloggen (Niklas 2026-12-27): när, hur, vilket konto och hur många rader. Nyast först, i data/eko/importlogg.json.
 * Rad: { tid, kalla: 'mejl'|'hand', vem, fil, konto, agare, nya, fanns, fran, till, fel }. Inga transaktioner sparas här. */
var EKO_LOGG_MAX_ = 200;
function ekoLoggaImport_(rader) {
  if (!rader.length) return;
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;   // loggen får aldrig stoppa en import
  try {
    var tid = new Date().toISOString(), l = ekoLas_('importlogg', { rader: [] });
    rader.forEach(function (r) { r.tid = tid; });
    l.rader = rader.concat(l.rader).slice(0, EKO_LOGG_MAX_);
    ekoSkriv_('importlogg', l);
  } finally { lock.releaseLock(); }
}
/* Import för hand från webben: samma import, med en rad i loggen. */
function ekoImportHand_(params, session) {
  var s = ekoImport_(params);
  if (params.skriv) {
    ekoLoggaImport_([{ kalla: 'hand', vem: session.user, fil: ekoTxt_(params.fil).slice(0, 100), konto: s.namn, agare: s.agare, nya: s.nya, fanns: s.dubbletter,
      fran: s.fran, till: s.till, fel: s.ogiltiga ? s.ogiltiga + ' rader gick inte att läsa.' : undefined }]);
  }
  return s;
}
/* En fil som webbläsaren inte kunde läsa. */
function ekoImportFel_(params, session) {
  ekoLoggaImport_([{ kalla: 'hand', vem: session.user, fil: ekoTxt_(params.fil).slice(0, 100), fel: ekoTxt_(params.fel).slice(0, 200) || 'Filen gick inte att läsa.' }]);
  return { ok: true };
}

function ekoImport_(params) {
  var konfig = ekoKonfigJson_(), k = ekoKontoAv_(konfig, ekoTxt_(params.konto));
  var typ = k.typ, rader = Array.isArray(params.rader) ? params.rader : [];
  if (!EKO_LAYOUT_[typ]) throw httpError_(400, 'Kontot går inte att importera till.');
  if (params.typ && params.typ !== typ) throw httpError_(400, 'Filen är av typen ' + params.typ + ' men kontot ' + k.namn + ' är ' + typ + '.');
  if (rader.length > EKO_IMPORT_MAX_) throw httpError_(413, 'För många rader i en fil (max ' + EKO_IMPORT_MAX_ + ').');
  var rena = rader.map(function (r) { return ekoStadaRad_(typ, r); }).filter(Boolean);
  var lock = LockService.getScriptLock();
  if (params.skriv && !lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try {
    var fil = ekoLas_('tx-' + k.id, { rader: [] }), finns = fil.rader || [], sedda = {}, nya = [], dubbletter = 0;
    var dk = EKO_DATUMKOL_[typ], senast = '';
    finns.forEach(function (r) {
      var key = ekoRadNyckel_(typ, r); sedda[key] = (sedda[key] || 0) + 1;
      var d = ekoIso_(r[dk]); if (d > senast) senast = d;
    });
    rena.forEach(function (r) {
      var key = ekoRadNyckel_(typ, r);
      if (sedda[key] > 0) { sedda[key]--; dubbletter++; } else nya.push(r);
    });
    var datum = nya.map(function (r) { return r[dk]; }).sort();
    var svar = { konto: k.id, namn: k.namn, agare: k.agare, typ: typ, nya: nya.length, dubbletter: dubbletter, ogiltiga: rader.length - rena.length,
      fran: datum[0] || '', till: datum[datum.length - 1] || '', senast: senast, exempel: nya.slice(0, 8) };
    if (!params.skriv || !nya.length) return svar;
    fil.rader = finns.concat(nya);
    ekoSkriv_('tx-' + k.id, fil);
    logJob_('ekonomi', 'OK', 'Import ' + k.namn + ': ' + nya.length + ' nya rader');
    svar.tillagda = nya.length;
    svar.senast = datum[datum.length - 1] > senast ? datum[datum.length - 1] : senast;
    return svar;
  } finally {
    if (params.skriv) lock.releaseLock();
  }
}

/* ---------- egna ändringar för en transaktion (gamla saveOverride) ----------
 * tx = { datum, beskrivning, foretag, typ, belopp, kategori, egen, anteckning, nyttForetag, ta_bort }
 * kategori = '' betyder ingen kategoriändring. Raden i egna-<agare>: [datum, företag, beskrivning, kategori, typ,
 * belopp, egen beskrivning, anteckning, nytt företag]. Alla rader med samma nyckel ersätts av en. */
function ekoAgare_(konfig, agare) {
  agare = ekoTxt_(agare);
  if (agare !== 'gem' && !konfig.personer.some(function (p) { return p.id === agare; })) throw httpError_(400, 'Okänd person.');
  return agare;
}
function ekoSparaEgen_(params) {
  var konfig = ekoKonfigJson_(), agare = ekoAgare_(konfig, params.agare), tx = params.tx || {};
  var dt = ekoIso_(tx.datum), belopp = ekoNum_(tx.belopp);
  if (!dt || belopp === null) throw httpError_(400, 'Ogiltig transaktion.');
  var kat = ekoTxt_(tx.kategori).slice(0, 60), egen = ekoTxt_(tx.egen).slice(0, 200), not = ekoTxt_(tx.anteckning).slice(0, 500);
  var nytt = ekoTxt_(tx.nyttForetag).slice(0, 80), beskr = ekoTxt_(tx.beskrivning);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try {
    var fil = ekoLas_('egna-' + agare, { rader: [] }), key = ekoOvKey_(dt, beskr, belopp), forra = null;
    fil.rader = (fil.rader || []).filter(function (v) {
      if (ekoOvKey_(v[0], v[2], v[5]) !== key) return true;
      if (!forra) forra = v;
      return false;
    });
    var bort = !!tx.ta_bort || (!kat && !egen && !not && !nytt);
    if (!bort) fil.rader.push([dt, forra ? ekoTxt_(forra[1]) : ekoTxt_(tx.foretag).slice(0, 80), beskr, kat, ekoTxt_(tx.typ).slice(0, 30), Math.round(belopp * 100) / 100, egen, not, nytt]);
    ekoSkriv_('egna-' + agare, fil);
    return { ok: true, borttagen: bort };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- regler (gamla createRules / previewPlaceRule) ---------- */
/* Texten blir ett bokstavligt mönster: | blir mellanslag, specialtecken skyddas. */
function ekoRegelText_(s) {
  return ekoTxt_(s).replace(/\|/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.*+?^${}()[\]\\]/g, '\\$&');
}
function ekoBeskrivningar_(konfig, agare) {
  if (agare === 'gem') {
    var out = [];
    konfig.konton.filter(function (k) { return k.agare === 'gem'; }).forEach(function (k) { ekoIcaRader_(k).forEach(function (r) { out.push(r[1]); }); });
    return out;
  }
  return ekoPersonKallor_(konfig, agare).map(function (r) { return r[1]; });
}
function ekoRegelTraffar_(konfig, agare, rx) {
  var n = 0, sedda = {}, ex = [];
  ekoBeskrivningar_(konfig, agare).forEach(function (t) {
    if (t && rx.test(t)) { n++; if (!sedda[t] && ex.length < 5) { sedda[t] = 1; ex.push(t); } }
  });
  return { antal: n, exempel: ex };
}
function ekoTestaRegel_(params) {
  var konfig = ekoKonfigJson_(), agare = ekoAgare_(konfig, params.agare), m = ekoRegelText_(params.monster);
  if (m.length < 3) throw httpError_(400, 'Texten är för kort (minst 3 tecken).');
  var rx = agare === 'gem' ? new RegExp(m, 'i') : ekoMonster_(m);
  return ekoRegelTraffar_(konfig, agare, rx);
}
/* Lägger regeln överst, så den går före mer allmänna regler. Samma mönster längre ned tas bort. */
function ekoOverst_(lista, monster, varden) {
  var l = monster.toLowerCase();
  return [[monster].concat(varden)].concat((lista || []).filter(function (r) { return ekoTxt_(r[0]).toLowerCase() !== l; }));
}
function ekoSkapaRegel_(params) {
  var konfig = ekoKonfigJson_(), agare = ekoAgare_(konfig, params.agare), m = ekoRegelText_(params.monster);
  var stalle = ekoTxt_(params.stalle).slice(0, 60), kat = ekoTxt_(params.kategori).slice(0, 60), typ = ekoTxt_(params.typ);
  if (m.length < 3) throw httpError_(400, 'Texten är för kort (minst 3 tecken).');
  if (!stalle && !kat) throw httpError_(400, 'Inget att skapa en regel för.');
  if (agare !== 'gem' && kat && typ !== 'Utgift' && typ !== 'Inkomst') throw httpError_(400, 'Kategoriregler kan bara skapas för utgifter och inkomster.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try {
    var r = ekoLas_('regler-' + agare, {});
    if (agare === 'gem') r.regler = ekoOverst_(r.regler, m, [stalle, kat]);
    else {
      if (stalle) r.stallen = ekoOverst_(r.stallen, m, [stalle]);
      if (kat && typ === 'Utgift') r.utgift = ekoOverst_(r.utgift, m, [kat]);
      if (kat && typ === 'Inkomst') r.inkomst = ekoOverst_(r.inkomst, m, [kat]);
    }
    ekoSkriv_('regler-' + agare, r);
  } finally {
    lock.releaseLock();
  }
  var rx = agare === 'gem' ? new RegExp(m, 'i') : ekoMonster_(m);
  return { ok: true, monster: m, stalle: stalle, kategori: kat, antal: ekoRegelTraffar_(konfig, agare, rx).antal };
}

/* ---------- reglerna som lista, för fliken Regler ---------- */
function ekoRegler_() {
  var konfig = ekoKonfigJson_(), out = { personer: [] };
  konfig.personer.forEach(function (p) {
    var r = ekoLas_('regler-' + p.id, {});
    out.personer.push({ id: p.id, namn: p.namn, sparande: r.sparande || '', interna: r.interna || '', defInk: r.defInk || '', defUtg: r.defUtg || '',
      defStalle: r.defStalle || '', inkomst: r.inkomst || [], utgift: r.utgift || [], stallen: r.stallen || [] });
  });
  out.gemensam = { id: 'gem', namn: 'Gemensamt', regler: (ekoLas_('regler-gem', { regler: [] }).regler) || [] };
  return out;
}
/* Sparar en hel lista (efter redigering i fliken Regler). lista: inkomst|utgift|stallen|regler|standard. */
function ekoSparaRegler_(params) {
  var konfig = ekoKonfigJson_(), agare = ekoAgare_(konfig, params.agare), lista = ekoTxt_(params.lista);
  var falt = agare === 'gem' ? { regler: 3 } : { inkomst: 2, utgift: 2, stallen: 2 };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try {
    var r = ekoLas_('regler-' + agare, {});
    if (lista === 'standard' && agare !== 'gem') {
      var s = params.varden || {};
      ['sparande', 'interna', 'defInk', 'defUtg', 'defStalle'].forEach(function (f) { if (s[f] !== undefined) r[f] = ekoTxt_(s[f]).slice(0, 1000); });
    } else if (falt[lista]) {
      var rader = Array.isArray(params.rader) ? params.rader : [];
      if (rader.length > 2000) throw httpError_(413, 'För många regler.');
      r[lista] = rader.map(function (x) {
        var o = []; for (var i = 0; i < falt[lista]; i++) o.push(ekoTxt_(x && x[i]).slice(0, i ? 80 : 400)); return o;
      }).filter(function (x) { return x[0]; });
      var fel = r[lista].filter(function (x) { try { new RegExp(x[0]); return false; } catch (e) { return true; } });
      if (fel.length) throw httpError_(400, 'Ogiltigt mönster: ' + fel[0][0]);
    } else throw httpError_(400, 'Okänd lista.');
    ekoSkriv_('regler-' + agare, r);
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

/* ---------- budgeten och planen (gamla appens flik Budget, saveSettings) ----------
 * Allt ligger i installningar.json under samma etiketter som i Gemensam Ekonomi > Inställningar. */
var EKO_ET_BUDGET_ = 'Budget per månad (kategori=belopp)', EKO_ET_SPAR_ = 'Månadssparmål (kr)',
  EKO_ET_EXTRA_ = 'Extra utgifter per månad (månad=namn=belopp)', EKO_ET_EL_ = 'Planerad elkostnad per månad (månad=belopp)';
function ekoBudgetInst_() {
  var B = ekoBudgetKonfig_(ekoInst_());
  return { kat: B.kat, extra: B.extra, el: B.el, sparMal: B.sparMal || 0, fasta: Object.keys(B.fasta) };
}
function ekoRensaNamn_(s) { return ekoTxt_(s).replace(/[|=\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
function ekoSparaBudget_(params) {
  var manad = ekoTxt_(params.manad);
  if (!/^\d{4}-\d{2}$/.test(manad)) throw httpError_(400, 'Ogiltig månad.');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try {
    var inst = ekoInst_(), et = inst.etiketter = inst.etiketter || {}, B = ekoBudgetKonfig_(inst);
    if (params.kat && typeof params.kat === 'object') {
      var delar = [];
      Object.keys(params.kat).slice(0, 200).forEach(function (k) {
        var n = Math.round(ekoNum_(params.kat[k])), nm = ekoRensaNamn_(k);
        if (nm && n > 0 && n < 1e8) delar.push(nm + '=' + n);
      });
      et[EKO_ET_BUDGET_] = delar.join('|');
    }
    if (params.sparMal !== undefined) { var s = Math.round(ekoNum_(params.sparMal) || 0); et[EKO_ET_SPAR_] = s > 0 && s < 1e8 ? String(s) : ''; }
    if (Array.isArray(params.extra)) {
      B.extra[manad] = params.extra.slice(0, 50).map(function (x) { return { n: ekoRensaNamn_(x && x.n) || 'Extra', v: Math.round(ekoNum_(x && x.v) || 0) }; })
        .filter(function (x) { return x.v > 0 && x.v < 1e8; });
      var xs = [];
      Object.keys(B.extra).sort().slice(-60).forEach(function (m) { B.extra[m].forEach(function (x) { xs.push(m + '=' + x.n + '=' + Math.round(x.v)); }); });
      et[EKO_ET_EXTRA_] = xs.join('|');
    }
    if (params.el !== undefined) {
      var e = Math.round(ekoNum_(params.el) || 0);
      if (e > 0 && e < 1e8) B.el[manad] = e; else delete B.el[manad];
      et[EKO_ET_EL_] = Object.keys(B.el).sort().slice(-36).map(function (m) { return m + '=' + B.el[m]; }).join('|');
    }
    ekoSkriv_('installningar', inst);
  } finally {
    lock.releaseLock();
  }
  return ekoBudgetInst_();
}
