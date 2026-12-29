/**
 * Avdelningen Ekonomi: läs-API som bygger på hubbens egna JSON-filer (se EkoData.js).
 *
 * Kalkylarken används bara vid flytten. Deras id:n ligger i Script Property EKO_KONFIG (JSON) och
 * finns aldrig i koden:
 *   {
 *     "gemensam": "<ark-id>",
 *     "personer": [
 *       { "id": "<hubbens användarnamn>", "namn": "<visningsnamn>", "ark": "<ark-id>",
 *         "overforing": "<regex: överföring till de gemensamma kontona>",
 *         "konton": [ { "flik": "<flik>", "typ": "bank|swed|avanza", "namn": "<visningsnamn>" } ] }
 *     ]
 *   }
 * Personernas ordning följer gemensamma inställningarna C11 (första) och C12 (andra).
 * Alla inloggade hubbanvändare ser hela ekonomin (Niklas 2026-12-16).
 */

var EKO_CACHE_TTL_ = 21600;
var EKO_OV_ = { flik: 'Egna kategorier', forsta: 7, sista: 300 };
var EKO_LABEL_EXT_ = 'Utökade inställningar (JSON)';
var EKO_DEF_MERGE_ = 'youtube* = YouTube';

/* Arkens id:n, bara för flytten och kontrollen. */
function ekoKonfig_() {
  var raw = PropertiesService.getScriptProperties().getProperty('EKO_KONFIG');
  if (!raw) throw httpError_(503, 'Lägg in EKO_KONFIG i hubbens Script Properties först.');
  var k;
  try { k = JSON.parse(raw); } catch (e) { throw httpError_(503, 'EKO_KONFIG är inte giltig JSON.'); }
  if (!k || !k.gemensam || !Array.isArray(k.personer) || !k.personer.length) throw httpError_(503, 'EKO_KONFIG saknar gemensam eller personer.');
  k.personer.forEach(function (p) { p.id = normalizeUser_(p.id); p.konton = Array.isArray(p.konton) ? p.konton : []; });
  return k;
}
/* Personer och konton efter flytten. */
function ekoKonfigJson_() {
  var k = ekoLas_('konfig');
  if (!k) throw httpError_(409, 'Ekonomin är inte flyttad till hubben än.');
  return k;
}

/* ---------- hjälpare (samma tolkning som gamla appen) ---------- */
function ekoIso_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Stockholm', 'yyyy-MM-dd');
  var m = String(v == null ? '' : v).trim().match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : '';
}
function ekoNum_(v) {
  if (typeof v === 'number') return v;
  var s = String(v == null ? '' : v).replace(/[−–]/g, '-').replace(/[\s ]/g, '').replace(/kr$/i, '');
  if (s === '') return null;
  if (s.indexOf(',') > -1 && s.indexOf('.') > -1) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  var n = parseFloat(s);
  return isNaN(n) ? null : n;
}
function ekoTxt_(v) { return String(v == null ? '' : v).trim(); }
function ekoN2_(v) { var x = ekoNum_(v); return x === null ? '' : Math.round(x * 100) / 100; }
function ekoOvKey_(date, desc, amt) { return ekoIso_(date) + '|' + ekoTxt_(desc) + '|' + ekoN2_(amt); }
function ekoEsc_(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/* Gzippad JSON i skriptcachen, i bitar under 100 kB, nyckel med datans version. */
function ekoCachePut_(name, obj) {
  try {
    var z = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(obj), 'application/octet-stream', 'x')).getBytes());
    var n = Math.ceil(z.length / 90000), m = {};
    m['eko:' + name + ':n'] = String(n);
    for (var i = 0; i < n; i++) m['eko:' + name + ':' + i] = z.substr(i * 90000, 90000);
    CacheService.getScriptCache().putAll(m, EKO_CACHE_TTL_);
  } catch (e) { /* för stort eller cachen nere: räkna om nästa gång */ }
}
function ekoCacheGet_(name) {
  try {
    var c = CacheService.getScriptCache(), n = +c.get('eko:' + name + ':n');
    if (!n) return null;
    var keys = [];
    for (var i = 0; i < n; i++) keys.push('eko:' + name + ':' + i);
    var got = c.getAll(keys), z = '';
    for (var j = 0; j < n; j++) { var p = got['eko:' + name + ':' + j]; if (p == null) return null; z += p; }
    return JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(z), 'application/x-gzip', 'x')).getDataAsString());
  } catch (e) { return null; }
}
function ekoCached_(name, params, fn) {
  var key = name + ':' + ekoVersion_();
  if (!params.force) { var hit = ekoCacheGet_(key); if (hit) return hit; }
  var res = fn();
  res.version = ekoVersion_();
  ekoCachePut_(key, res);
  return res;
}

/* ---------- inställningar ---------- */
function ekoInst_() { return ekoLas_('installningar', { celler: {}, etiketter: {} }); }
function ekoExt_(inst) {
  var o = {};
  try { var s = (inst.etiketter || {})[EKO_LABEL_EXT_]; if (s) o = JSON.parse(s); } catch (e) { o = {}; }
  var ex = o.external || {};
  return {
    external: { names: ekoTxt_(ex.names).replace(/[\r\n]+/g, '|').slice(0, 400), income: !!ex.income },
    merge: o.merge === undefined || o.merge === null ? EKO_DEF_MERGE_ : ekoTxt_(o.merge).replace(/\r/g, '').slice(0, 1500)
  };
}
function ekoMergeRegler_(s) {
  var out = [];
  String(s || '').split(/\n+/).forEach(function (l) {
    var i = l.indexOf('='); if (i < 1) return;
    var f = ekoTxt_(l.slice(0, i)).toLowerCase(), t = ekoTxt_(l.slice(i + 1)); if (!f || !t) return;
    var pre = f.charAt(f.length - 1) === '*'; if (pre) f = f.slice(0, -1);
    if (f) out.push({ f: f, pre: pre, t: t });
  });
  return out;
}
function ekoMergeNamn_(rules, v) {
  var l = String(v || '').toLowerCase();
  for (var i = 0; i < rules.length; i++) { if (rules[i].pre ? l.indexOf(rules[i].f) === 0 : l === rules[i].f) return rules[i].t; }
  return v;
}

/* ---------- gemensamma kontona ---------- */
function ekoKontoRoll_(konfig, roll) {
  return konfig.konton.filter(function (k) { return k.agare === 'gem' && k.roll === roll; })[0] || null;
}
function ekoIcaRader_(konto) {
  if (!konto) return [];
  var out = [];
  (ekoLas_('tx-' + konto.id, { rader: [] }).rader || []).forEach(function (r) {
    var dt = ekoIso_(r[0]), a = ekoNum_(r[3]);
    if (dt && a !== null) out.push([dt, ekoTxt_(r[1]).replace(/\s+/g, ' '), ekoTxt_(r[2]), a]);
  });
  return out;
}

/* Köp och avgifter på det gemensamma kontot blir utgifter. Kategori och inköpsställe lånas från hur liknande köp
 * kategoriserats hos personerna. */
function ekoIcaUtgifter_(ica, personal, defCat, src, ext) {
  var memo = {}, rows = [];
  function guess(text) {
    var key = text.toLowerCase().slice(0, 11);
    if (memo[key]) return memo[key];
    var votes = {}, best = null;
    personal.forEach(function (r) {
      if (r[4] !== 'Utgift' || String(r[1]).toLowerCase().indexOf(key) < 0) return;
      var k = r[3] + '|' + r[2];
      votes[k] = (votes[k] || 0) + 1;
      if (!best || votes[k] > votes[best]) best = k;
    });
    var res = best ? { cat: best.split('|')[0], co: best.split('|').slice(1).join('|') } : { cat: defCat, co: text };
    memo[key] = res;
    return res;
  }
  ica.forEach(function (r) {
    var typ = r[2], a = r[3];
    if (src === 'rak') {
      if (a < 0) { var gr = guess(r[1]); rows.push([r[0], r[1], gr.co, gr.cat, 'Utgift', a, 0, '', '', 0, 0, 'rak']); }
    } else if (ext && a > 0 && ext.rx.test(r[1])) rows.push([r[0], r[1], r[1], ext.cat, 'Inkomst', a, 0, '', '', 0, 0, 'ica']);
    else if (typ === 'Korttransaktion' && a < 0) { var g = guess(r[1]); rows.push([r[0], r[1], g.co, g.cat, 'Utgift', a, 0, '', '', 0, 0, 'ica']); }
    else if (/^avgift/i.test(r[1]) && a < 0) rows.push([r[0], r[1], 'ICA Banken', 'Försäkring & Avgifter', 'Utgift', a, 0, '', '', 0, 0, 'ica']);
  });
  return rows;
}

/* Insättningar på de gemensamma kontona: [datum, beskrivning, belopp]. Räknas inte som inkomst (pengarna är redan
 * räknade hos den som satte in dem), men visas som Insatt när Gemensamt är valt (Niklas 2026-12-29).
 * Flyttar mellan de två kontona, återköp i butik och utomståendes betalningar som redan är inkomster hoppas över. */
function ekoInsatt_(ica, rak, extRx) {
  function dag(d) { return Date.parse(d + 'T12:00:00Z') / 864e5; }
  function fran(konto, andra, hoppa) {
    var ut = andra.filter(function (r) { return r[3] < 0; }), tagen = {}, butik = {};
    konto.forEach(function (r) { if (r[2] === 'Korttransaktion') butik[r[1].toLowerCase()] = 1; });
    return konto.filter(function (r) {
      if (r[3] <= 0 || butik[r[1].toLowerCase()] || (hoppa && hoppa.test(r[1]))) return false;
      for (var i = 0; i < ut.length; i++) {
        if (!tagen[i] && Math.abs(ut[i][3] + r[3]) < 0.005 && Math.abs(dag(ut[i][0]) - dag(r[0])) <= 3) { tagen[i] = 1; return false; }
      }
      return true;
    });
  }
  return fran(ica, rak, extRx).concat(fran(rak, ica, null)).map(function (r) { return [r[0], r[1], r[3]]; });
}

function ekoGemAndringar_(rows) {
  if (!rows.length) return;
  var rules = [];
  (ekoLas_('regler-gem', { regler: [] }).regler || []).forEach(function (r) {
    if (ekoTxt_(r[0])) { try { rules.push({ rx: new RegExp(ekoTxt_(r[0]), 'i'), co: ekoTxt_(r[1]), cat: ekoTxt_(r[2]) }); } catch (e) { /* ogiltigt mönster */ } }
  });
  var ov = ekoEgnaKarta_('gem');
  rows.forEach(function (r) {
    for (var i = 0; i < rules.length; i++) {
      if (rules[i].rx.test(r[1])) { if (rules[i].co) r[2] = rules[i].co; if (rules[i].cat) r[3] = rules[i].cat; break; }
    }
    var o = ov[ekoOvKey_(r[0], r[1], r[5])];
    if (!o) return;
    if (o.cat) { r[3] = o.cat; r[6] = 1; if (o.cat === 'Intern överföring') { r[10] = 1; r[4] = 'Överföring'; } }
    if (o.newco) { r[2] = o.newco; r[9] = 1; }
    r[7] = o.own; r[8] = o.note;
  });
}

/* Transaktioner som flyttats till företaget (Källa = "<person>:<nyckel>") räknas inte som privata. */
function ekoForetagNycklar_() {
  var out = {}, f = ekoLas_('foretag', {});
  ['sales', 'costs'].forEach(function (kind) { (f[kind] || []).forEach(function (r) { var x = ekoTxt_(r.src); if (x) out[x] = 1; }); });
  return out;
}

/* ---------- Transaktioner ----------
 * Rad: [datum, beskrivning, företag, kategori, typ, belopp, egenKategori(0/1), egenBeskrivning, anteckning,
 *       egetFöretag(0/1), räknasInte(0/1: intern överföring eller företaget), källa ('ica'|'rak' för gemensamma)]
 */
function ekoTransaktioner_(params) {
  return ekoCached_('trans2', params, function () {
    var konfig = ekoKonfigJson_(), inst = ekoInst_(), c = inst.celler || {};
    var on = ekoTxt_(c.C10).toLowerCase() === 'ja';
    var rx = [c.C11, c.C12].map(function (p) {
      try { return (on && p) ? new RegExp(String(p), 'i') : null; } catch (e) { return null; }
    });
    var ext = ekoExt_(inst), extRx = null;
    if (ext.external.income && ext.external.names) {
      var nm = ext.external.names.split('|').map(function (z) { return ekoEsc_(ekoTxt_(z)); }).filter(function (z) { return z.length >= 2; });
      if (nm.length) try { extRx = new RegExp(nm.join('|'), 'i'); } catch (e) { extRx = null; }
    }
    var ica = ekoIcaRader_(ekoKontoRoll_(konfig, 'ica')), rak = ekoIcaRader_(ekoKontoRoll_(konfig, 'rak'));
    var start = ica.length ? ica.reduce(function (m, r) { return r[0] < m ? r[0] : m; }, '9999-99-99') : '';
    var bizKeys = ekoForetagNycklar_();
    var out = { personer: [], gemensam: [], kategorier: {}, standard: {} }, alla = [];
    konfig.personer.forEach(function (p, i) {
      var t = ekoKategorisera_(konfig, p.id), over = null;
      try { over = p.overforing ? new RegExp(String(p.overforing), 'i') : null; } catch (e) { over = null; }
      t.rows.forEach(function (r) {
        var food = start && r[0] >= start && over && over.test(r[1]);
        var isBiz = bizKeys[p.id + ':' + ekoOvKey_(r[0], r[1], r[5])];
        if (isBiz) r[4] = 'Företaget';
        r.push((rx[i] && rx[i].test(r[1])) || food || isBiz ? 1 : 0);
      });
      out.personer.push({ id: p.id, namn: p.namn, rader: t.rows });
      out.kategorier[p.id] = t.cats;
      out.standard[p.id] = t.defs;
      alla = alla.concat(t.rows);
    });
    var sist = konfig.personer[konfig.personer.length - 1].id, forst = konfig.personer[0].id;
    var defExp = out.standard[sist].exp || out.standard[forst].exp || 'Övrigt';
    var defInc = out.standard[sist].inc || out.standard[forst].inc || 'Övriga inkomster';
    out.gemensam = ekoIcaUtgifter_(ica, alla, defExp, 'ica', extRx ? { rx: extRx, cat: defInc } : null)
      .concat(ekoIcaUtgifter_(rak, alla, 'Räkningar', 'rak'));
    ekoGemAndringar_(out.gemensam);
    out.insatt = ekoInsatt_(ica, rak, extRx);
    var mr = ekoMergeRegler_(ext.merge);
    if (mr.length) {
      out.personer.concat([{ id: '_gem', rader: out.gemensam }]).forEach(function (p) {
        p.rader.forEach(function (r) { r[2] = ekoMergeNamn_(mr, r[2]); r[3] = ekoMergeNamn_(mr, r[3]); });
        if (out.kategorier[p.id]) {
          var cs = {}; out.kategorier[p.id].forEach(function (n) { cs[ekoMergeNamn_(mr, n)] = 1; });
          out.kategorier[p.id] = Object.keys(cs).sort();
        }
      });
    }
    var gc = {}; alla.forEach(function (r) { if (r[3]) gc[r[3]] = 1; });
    out.kategorier.gemensam = Object.keys(gc).sort();
    return out;
  });
}

/* ---------- Konton: senaste datum, saldo och per månad för varje konto ---------- */
function ekoKontoManader_(rows) {
  // rows: {d, a, s}
  var M = {};
  rows.forEach(function (r) {
    var key = r.d.slice(0, 7), m = M[key] || (M[key] = { inn: 0, ut: 0, n: 0, last: '', rs: [] });
    if (r.a >= 0) m.inn += r.a; else m.ut += -r.a;
    m.n++;
    if (r.d > m.last) { m.last = r.d; m.rs = []; }
    if (r.d === m.last) m.rs.push(r);
  });
  return Object.keys(M).sort().map(function (key) {
    var m = M[key], rs = m.rs.filter(function (r) { return r.s !== null; });
    // sista raden den dagen = raden vars saldo inte är utgångssaldo för någon annan rad samma dag
    var prev = {}; rs.forEach(function (r) { prev[Math.round((r.s - r.a) * 100)] = 1; });
    var fin = rs.filter(function (r) { return !prev[Math.round(r.s * 100)]; })[0] || rs[0];
    return { m: key, inn: Math.round(m.inn * 100) / 100, ut: Math.round(m.ut * 100) / 100, n: m.n, saldo: fin ? fin.s : null, sist: m.last };
  });
}
function ekoKonton_(params) {
  return ekoCached_('konton', params, function () {
    var konfig = ekoKonfigJson_(), out = { konton: [] };
    konfig.konton.forEach(function (k) {
      var rows = [];
      (ekoLas_('tx-' + k.id, { rader: [] }).rader || []).forEach(function (r) {
        var dt, a, s;
        if (k.typ === 'swed') { dt = ekoIso_(r[1]); a = ekoNum_(r[6]); s = ekoNum_(r[7]); }
        else if (k.typ === 'avanza') { dt = ekoIso_(r[0]); a = ekoNum_(r[6]); s = null; }
        else if (k.typ === 'ica') { dt = ekoIso_(r[0]); a = ekoNum_(r[3]); s = ekoNum_(r[4]); }
        else { dt = ekoIso_(r[0]); a = ekoNum_(r[2]); s = ekoNum_(r[3]); }
        if (dt && a !== null) rows.push({ d: dt, a: a, s: s });
      });
      var man = ekoKontoManader_(rows), lm = man[man.length - 1];
      out.konton.push({ id: k.id, agare: k.agare, namn: k.namn, typ: k.typ, roll: k.roll || '', antal: rows.length,
        senast: lm ? { d: lm.sist, saldo: lm.saldo } : null, manader: man.slice(-24) });
    });
    return out;
  });
}

/* ---------- Sparande: ögonblicksbilden av fliken Sparande (fas 1) ---------- */
function ekoSparandeTolka_(snap) {
  var o = { rutor: [], konton: [], totalt: 0, mal: [], ar: [], fel: '' };
  if (!snap) { o.fel = 'Inget sparande sparat.'; return o; }
  var v = snap.varden, d = snap.visas, fm = snap.formler, n = d.length, i;
  if (n >= 6) [1, 3, 5, 7].forEach(function (c) { if (d[3][c]) o.rutor.push({ l: d[3][c], v: d[4][c], s: d[5][c] }); });
  var h = -1;
  for (i = 0; i < n; i++) { if (d[i][1] === 'Konto') { h = i; break; } }
  if (h >= 0) {
    for (i = h + 1; i < n; i++) {
      if (d[i][1] === 'Totalt') { o.totalt = ekoNum_(v[i][6]) || 0; break; }
      if (!d[i][1]) continue;
      var val = typeof v[i][6] === 'number' ? v[i][6] : (ekoNum_(d[i][6]) || 0);
      o.konton.push({ rad: i + 1, auto: !!fm[i][3], n: d[i][1], t: d[i][2], v: val, andel: d[i][7], senast: d[i][8], per: d[i][4], dagar: d[i][10], hur: d[i][9] });
    }
  }
  var g = -1;
  for (i = 0; i < n; i++) { if (d[i][1] === 'Sparmål') { g = i; break; } }
  if (g >= 0) for (i = g + 1; i < n; i++) { if (/^Takten bygger/.test(d[i][1])) break; if (d[i][1] && d[i][2]) o.mal.push({ l: d[i][1], v: d[i][2] }); }
  var y = -1;
  for (i = 0; i < n; i++) { if (d[i][1] === 'Värdeökning år för år') { y = i; break; } }
  if (y >= 0 && y + 1 < n) {
    o.arRubrik = [d[y + 1][1], d[y + 1][2], d[y + 1][3], d[y + 1][4]];
    for (i = y + 2; i < n; i++) {
      if (!d[i][1]) { if (o.ar.length) break; else continue; }
      o.ar.push([d[i][1], d[i][2], d[i][3], d[i][4]]);
      if (d[i][1] === 'Totalt') break;
    }
  }
  return o;
}
function ekoSparande_(params) {
  return ekoCached_('sparande', params, function () {
    var konfig = ekoKonfigJson_(), out = { personer: [] };
    konfig.personer.forEach(function (p) { var o = ekoSparandeTolka_(ekoLas_('sparande-' + p.id)); o.id = p.id; o.namn = p.namn; out.personer.push(o); });
    out.gemensam = ekoSparandeTolka_(ekoLas_('sparande-gem'));
    out.gemensam.namn = 'Gemensamt';
    out.ogonblick = konfig.flyttad;
    return out;
  });
}

/* ---------- Skatt: Avanza-transaktioner per år och konto ---------- */
function ekoSkatt_(params) {
  return ekoCached_('skatt', params, function () {
    var konfig = ekoKonfigJson_(), out = { personer: [] };
    konfig.personer.forEach(function (p) {
      var konton = konfig.konton.filter(function (k) { return k.agare === p.id && k.typ === 'avanza'; });
      if (!konton.length) return;
      var o = { id: p.id, namn: p.namn, ar: {} };
      konton.forEach(function (k) {
        (ekoLas_('tx-' + k.id, { rader: [] }).rader || []).forEach(function (r) {
          var dt = ekoIso_(r[0]), am = ekoNum_(r[6]);
          if (!dt || am === null) return;
          var y = dt.slice(0, 4), typ = ekoTxt_(r[2]) || 'Okänd', ko = ekoTxt_(r[1]) || 'Okänt konto';
          var Y = o.ar[y] || (o.ar[y] = { typer: {}, konton: {} });
          var T = Y.typer[typ] || (Y.typer[typ] = { s: 0, n: 0 }); T.s += am; T.n++;
          var A = Y.konton[ko] || (Y.konton[ko] = { inn: 0, ut: 0, ranta: 0, skatt: 0, res: 0, n: 0 }); A.n++;
          if (/ins[aä]ttning/i.test(typ)) A.inn += am;
          else if (/uttag/i.test(typ)) A.ut += Math.abs(am);
          else if (/ränta/i.test(typ) && !/skatt/i.test(typ)) A.ranta += am;
          else if (/skatt/i.test(typ)) A.skatt += am;
          var rs = ekoNum_(r[12]); if (rs !== null && /s[äa]lj/i.test(typ)) A.res += rs;
        });
      });
      out.personer.push(o);
    });
    return out;
  });
}

/* ---------- Företaget ---------- */
function ekoForetag_() { var f = ekoLas_('foretag', {}); f.version = ekoVersion_(); return f; }

/* Vem som är inloggad och vilka personer som finns, för att visa "dina" siffror först. */
function ekoStart_(session) {
  var konfig = ekoLas_('konfig');
  if (!konfig) return { flyttad: false, agare: session.user === hubOwner_(), konfigurerad: !!prop_('EKO_KONFIG') };
  return { flyttad: true, flyttadTid: konfig.flyttad, jag: session.user, agare: session.user === hubOwner_(), version: ekoVersion_(),
    personer: konfig.personer.map(function (p) { return { id: p.id, namn: p.namn }; }) };
}

/* ---------- Budget: månadens utfall mot budgeten i gemensamma inställningarna ----------
 * Rörliga kategorier = budgetkategorier som inte är räkningskategorier (fasta). "Kvar" och "takt" gäller
 * de rörliga plus månadens extra utgifter. Utfall = hushållets utgifter (båda + gemensamma kontona) utan
 * interna överföringar och företagsrader.
 */
function ekoBudgetKonfig_(inst) {
  var et = inst.etiketter || {}, out = { kat: {}, extra: {}, el: {}, fasta: {}, sparMal: null };
  String(et['Budget per månad (kategori=belopp)'] || '').split('|').forEach(function (x) {
    var i = x.lastIndexOf('='); if (i <= 0) return;
    var n = ekoNum_(x.slice(i + 1)); if (n > 0) out.kat[ekoTxt_(x.slice(0, i))] = n;
  });
  String(et['Extra utgifter per månad (månad=namn=belopp)'] || '').split('|').forEach(function (x) {
    var a = x.indexOf('='), z = x.lastIndexOf('=');
    if (a > 0 && z > a) {
      var m = ekoTxt_(x.slice(0, a)), v = ekoNum_(x.slice(z + 1));
      if (/^\d{4}-\d{2}$/.test(m) && v > 0) (out.extra[m] = out.extra[m] || []).push({ n: ekoTxt_(x.slice(a + 1, z)), v: v });
    }
  });
  String(et['Planerad elkostnad per månad (månad=belopp)'] || '').split('|').forEach(function (x) {
    var a = x.indexOf('='); if (a < 1) return;
    var m = ekoTxt_(x.slice(0, a)), v = ekoNum_(x.slice(a + 1));
    if (/^\d{4}-\d{2}$/.test(m) && v > 0) out.el[m] = Math.round(v);
  });
  Object.keys(et).forEach(function (k) {
    if (/^Räkningskategorier /.test(k)) String(et[k] || '').split('|').forEach(function (c) { c = ekoTxt_(c); if (c) out.fasta[c] = 1; });
  });
  var sm = ekoNum_(et['Månadssparmål (kr)']); if (sm > 0) out.sparMal = sm;
  return out;
}

function ekoBudget_(params) {
  var manad = /^\d{4}-\d{2}$/.test(String(params.manad || '')) ? params.manad : Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM');
  return ekoCached_('budget:' + manad + ':' + Utilities.formatDate(new Date(), 'Europe/Stockholm', 'dd'), params, function () {
    var t = ekoTransaktioner_({}), B = ekoBudgetKonfig_(ekoInst_());
    var y = +manad.slice(0, 4), m = +manad.slice(5, 7), dagar = new Date(y, m, 0).getDate();
    var idag = Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd');
    var gatt = idag.slice(0, 7) > manad ? dagar : idag.slice(0, 7) < manad ? 0 : +idag.slice(8, 10);
    var utfall = {}, perDag = [], senast = '';
    for (var d = 0; d < dagar; d++) perDag.push(0);
    var rader = [];
    t.personer.forEach(function (p) { rader = rader.concat(p.rader); });
    rader = rader.concat(t.gemensam);
    rader.forEach(function (r) {
      if (r[0] > senast) senast = r[0];
      if (r[0].slice(0, 7) !== manad || r[10] || r[4] !== 'Utgift') return;
      utfall[r[3]] = (utfall[r[3]] || 0) - r[5];
      if (!B.fasta[r[3]]) perDag[+r[0].slice(8, 10) - 1] += -r[5];
    });
    var kat = {}, rorlig = { budget: 0, utfall: 0 }, fast = { budget: 0, utfall: 0 };
    Object.keys(B.kat).concat(Object.keys(utfall)).forEach(function (k) { kat[k] = 1; });
    var lista = Object.keys(kat).map(function (k) {
      var b = B.kat[k] || 0, u = Math.round((utfall[k] || 0) * 100) / 100, f = !!B.fasta[k];
      var g = f ? fast : rorlig; g.budget += b; g.utfall += u;
      return { k: k, budget: b, utfall: u, fast: f };
    }).sort(function (a, b) { return (b.utfall - b.budget) - (a.utfall - a.budget); });
    var extra = B.extra[manad] || [];
    extra.forEach(function (x) { rorlig.budget += x.v; });
    var takt = gatt ? rorlig.budget * gatt / dagar : 0, kvar = rorlig.budget - rorlig.utfall, dagarKvar = dagar - gatt;
    var acc = 0;
    return {
      manad: manad, dagar: dagar, dagarGatt: gatt, senastData: senast,
      rorlig: { budget: Math.round(rorlig.budget), utfall: Math.round(rorlig.utfall), kvar: Math.round(kvar), takt: Math.round(takt),
        kvarPerDag: dagarKvar > 0 ? Math.round(kvar / dagarKvar) : null },
      fasta: { budget: Math.round(fast.budget), utfall: Math.round(fast.utfall) },
      extra: extra, elPlan: B.el[manad] || null, sparMal: B.sparMal,
      kategorier: lista,
      kurva: perDag.map(function (v) { acc += v; return Math.round(acc); }).slice(0, gatt || 0)
    };
  });
}

/* Litet block till launcher-feeden: bara summor och högst tre kategorinamn. */
function ekoBudgetFeed_() {
  var b = ekoBudget_({});
  var over = b.kategorier.filter(function (k) { return !k.fast && k.budget > 0 && k.utfall > k.budget; }).slice(0, 3)
    .map(function (k) { return { k: k.k, over: Math.round(k.utfall - k.budget) }; });
  return {
    manad: b.manad, dagar: b.dagar, dagarGatt: b.dagarGatt, senastData: b.senastData,
    budget: b.rorlig.budget, utfall: b.rorlig.utfall, kvar: b.rorlig.kvar, takt: b.rorlig.takt, kvarPerDag: b.rorlig.kvarPerDag,
    fasta: b.fasta, over: over, kurva: b.kurva,
    // Alla kategorier (plattans budgetpopup, Niklas 2026-12-19): namn, budget, utfall, fast eller rörlig.
    kat: b.kategorier.filter(function (k) { return k.budget > 0 || k.utfall > 0; })
      .map(function (k) { return { k: k.k, b: Math.round(k.budget), u: Math.round(k.utfall), f: !!k.fast }; }),
    // Plattans ekonomikort (Niklas 2026-12-19): största utgifterna, in/ut per månad, vanligaste ställena
    tid: ekoTidFeed_()
  };
}

/* Största utgifter senaste 30 dagarna, inkomster och utgifter per månad (6 mån) och vanligaste ställena (90 dagar).
 * Samma urval som budgeten: bara Utgift/Inkomst, inte överföringar, sparande eller bortfiltrerade rader. */
function ekoTidFeed_() {
  var t = ekoTransaktioner_({}), rader = [];
  t.personer.forEach(function (p) { rader = rader.concat(p.rader); });
  rader = rader.concat(t.gemensam);
  var nu = new Date(), dag = function (n) { return Utilities.formatDate(new Date(nu.getTime() - n * 864e5), 'Europe/Stockholm', 'yyyy-MM-dd'); };
  var d30 = dag(30), d90 = dag(90), m6 = dag(186).slice(0, 7);
  var stora = [], manad = {}, stallen = {};
  rader.forEach(function (r) {
    if (r[10]) return;
    var ut = r[4] === 'Utgift', ink = r[4] === 'Inkomst';
    if (!ut && !ink) return;
    var m = r[0].slice(0, 7);
    if (m >= m6) {
      var x = manad[m] || (manad[m] = { m: m, in: 0, ut: 0 });
      if (ut) x.ut += -r[5]; else x.in += r[5];
    }
    if (!ut) return;
    var namn = ekoTxt_(r[2]) || ekoTxt_(r[1]);
    if (r[0] >= d30) stora.push({ d: r[0], s: namn, k: r[3] || '', b: Math.round(-r[5]) });
    if (r[0] >= d90 && namn) {
      var st = stallen[namn] || (stallen[namn] = { s: namn, b: 0, n: 0 });
      st.b += -r[5]; st.n++;
    }
  });
  stora.sort(function (a, b) { return b.b - a.b; });
  return {
    stora: stora.slice(0, 10),
    flode: Object.keys(manad).sort().map(function (k) { var x = manad[k]; return { m: x.m, in: Math.round(x.in), ut: Math.round(x.ut) }; }),
    stallen: Object.keys(stallen).map(function (k) { return stallen[k]; }).sort(function (a, b) { return b.b - a.b; }).slice(0, 10)
      .map(function (x) { return { s: x.s, b: Math.round(x.b), n: x.n }; })
  };
}
