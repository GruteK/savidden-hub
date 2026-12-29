/**
 * Ekonomi: det som gamla ekonomisidan kunde ändra och hubben inte hade (Niklas 2026-12-29: "Allt som saknas").
 *
 *   Sparandet    levande saldon: basvärde + det som importerats efter datumet, i stället för stillbilden från flytten
 *   Inställningar sparmål, räkningskategorier, varningsgränser, väntade kostnader, dolda varningar, överföringar, namn
 *   Företaget    försäljning, kostnader, produkter, produktion och fakturor, flytt från och till privat
 *
 * Filer i data/eko/: sparkonton-<agare>.json { konton: [{ id, n, t, bas, per, kalla }] }. kalla.typ är
 * 'hand' (uppdateras för hand), 'avanza' (monster = kontonamn i Avanzas export, * = vad som helst),
 * 'rader' (alla rader i kontot konto efter datumet) eller 'saldo' (bankens eget saldo i kontot konto).
 * Saknas filen räknas den ut ur stillbilden (sparande-<agare>.json) och sparas vid första ändringen.
 */

function ekoLast_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw httpError_(429, 'En annan ändring pågår, försök igen.');
  try { return fn(); } finally { lock.releaseLock(); }
}
function ekoNyttId_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 10); }
function ekoIdag_() { return Utilities.formatDate(new Date(), 'Europe/Stockholm', 'yyyy-MM-dd'); }
function ekoOre_(v) { return Math.round(v * 100) / 100; }

/* ---------- sparkonton ---------- */
function ekoKontoId_(agare, flik) { return (agare + '.' + flik).toLowerCase().replace(/[^a-z0-9åäö]+/g, '-'); }

/* Vad kolumnen "Matchar kontonamn" i arket betydde. */
function ekoSparKalla_(konfig, agare, hur, auto) {
  var h = ekoTxt_(hur), egna = konfig.konton.filter(function (k) { return k.agare === agare; }), hitta = function (f) { return egna.filter(f)[0]; }, k;
  if (/bank import/i.test(h)) { k = hitta(function (x) { return x.typ === 'bank'; }); return k ? { typ: 'rader', konto: k.id } : { typ: 'hand' }; }
  if (/ica räkningar/i.test(h)) { k = hitta(function (x) { return x.roll === 'rak'; }); return k ? { typ: 'rader', konto: k.id } : { typ: 'hand' }; }
  if (/ica konto/i.test(h)) { k = hitta(function (x) { return x.roll === 'ica'; }); return k ? { typ: 'rader', konto: k.id } : { typ: 'hand' }; }
  if (auto) {
    k = hitta(function (x) { return x.id === ekoKontoId_(agare, h) || x.namn.toLowerCase() === h.toLowerCase(); });
    if (k) return { typ: 'saldo', konto: k.id };
  }
  if (h && h !== '-' && !/för hand/i.test(h) && hitta(function (x) { return x.typ === 'avanza'; })) return { typ: 'avanza', monster: h.slice(0, 80) };
  return { typ: 'hand' };
}
function ekoSparKonton_(konfig, agare) {
  var fil = ekoLas_('sparkonton-' + agare);
  if (fil && Array.isArray(fil.konton)) return fil.konton;
  var snap = ekoLas_('sparande-' + agare), ut = [];
  if (!snap || !snap.varden) return ut;
  var v = snap.varden, d = snap.visas, fm = snap.formler, h = -1, i;
  for (i = 0; i < d.length; i++) { if (d[i][1] === 'Konto') { h = i; break; } }
  if (h < 0) return ut;
  for (i = h + 1; i < d.length && d[i][1] !== 'Totalt'; i++) {
    if (!d[i][1]) continue;
    var bas = ekoNum_(v[i][3]);
    ut.push({ id: 'k' + (i + 1), n: ekoTxt_(d[i][1]), t: ekoTxt_(d[i][2]), bas: bas === null ? 0 : ekoOre_(bas), per: ekoIso_(v[i][4]) || ekoIso_(d[i][4]),
      kalla: ekoSparKalla_(konfig, agare, d[i][9], !!fm[i][3]) });
  }
  return ut;
}

/* Ett kontos rader som { d, a, s, c (Avanzakontots namn), t (Avanzas typ) }. */
function ekoKontoRader_(k) {
  var kol = { swed: [1, 6, 7], avanza: [0, 6, -1], ica: [0, 3, 4], bank: [0, 2, 3] }[k.typ] || [0, 2, 3], ut = [];
  (ekoLas_('tx-' + k.id, { rader: [] }).rader || []).forEach(function (r) {
    var d = ekoIso_(r[kol[0]]), a = ekoNum_(r[kol[1]]);
    if (!d || a === null) return;
    ut.push({ d: d, a: a, s: kol[2] < 0 ? null : ekoNum_(r[kol[2]]), c: k.typ === 'avanza' ? ekoTxt_(r[1]).toLowerCase() : '', t: k.typ === 'avanza' ? ekoTxt_(r[2]) : '' });
  });
  return ut;
}
function ekoJoker_(m) { return new RegExp('^' + ekoTxt_(m).toLowerCase().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'); }

/* Värdet just nu för ett konto, med månadernas in och ut när importerna har dem. */
function ekoSparVarde_(k, radlista) {
  var o = { id: k.id, n: k.n, t: k.t, bas: k.bas, per: k.per, kalla: k.kalla.typ, auto: k.kalla.typ === 'saldo', v: k.bas, nya: 0, senast: '', manader: [] };
  var rader = k.kalla.typ === 'hand' ? [] : k.kalla.typ === 'avanza' ? (function () { var rx = ekoJoker_(k.kalla.monster); return radlista('avanza').filter(function (r) { return rx.test(r.c); }); })() : radlista(k.kalla.konto);
  if (!rader.length) return o;
  o.senast = rader.reduce(function (m, r) { return r.d > m ? r.d : m; }, '');
  // Köp och sälj i Avanza flyttar bara pengar mellan saldo och fonder: bara insättningar, uttag och överföringar är in och ut
  var flode = k.kalla.typ === 'avanza' ? rader.filter(function (r) { return /ins[aä]ttning|uttag|överföring/i.test(r.t); }) : rader;
  o.manader = ekoKontoManader_(flode).slice(-24).map(function (m) { return { m: m.m, inn: m.inn, ut: m.ut, n: m.n }; });
  if (k.kalla.typ === 'saldo') {
    var man = ekoKontoManader_(rader), sist = man[man.length - 1];
    if (sist && sist.saldo !== null) { o.v = sist.saldo; o.per = sist.sist; }
    return o;
  }
  rader.forEach(function (r) { if (r.d > k.per && !(k.kalla.typ === 'avanza' && r.t === 'Köp')) o.nya += r.a; });
  o.nya = ekoOre_(o.nya); o.v = ekoOre_(k.bas + o.nya);
  return o;
}

/* Avanza per år: nysparande (insättningar och överföringar utifrån, flyttar mellan egna konton tar ut varandra) och ränta minus skatt. */
function ekoAvanzaAr_(rader) {
  var ar = {}, sist = '', ranta12 = 0;
  rader.forEach(function (r) {
    var y = r.d.slice(0, 4), o = ar[y] || (ar[y] = { ar: y, nytt: 0, netto: 0 });
    if (r.d > sist) sist = r.d;
    if (/^ins[aä]ttning/i.test(r.t) || r.t === 'Intern överföring') o.nytt += r.a;
    else if (/^inlåningsränta|^preliminärskatt/i.test(r.t)) o.netto += r.a;
  });
  if (sist) {
    var fran = (+sist.slice(0, 4) - 1) + sist.slice(4);
    rader.forEach(function (r) { if (r.d > fran && /^inlåningsränta/i.test(r.t)) ranta12 += r.a; });
  }
  return { ar: Object.keys(ar).sort().map(function (y) { var o = ar[y]; return { ar: y, nytt: ekoOre_(o.nytt), netto: ekoOre_(o.netto) }; }), ranta12: ekoOre_(ranta12), sist: sist };
}

function ekoSparande_(params) {
  return ekoCached_('sparande2', params, function () {
    var konfig = ekoKonfigJson_(), minne = {};
    function en(agare, namn) {
      function rader(vad) {
        var nyckel = vad === 'avanza' ? agare + ':avanza' : vad;
        if (!minne[nyckel]) {
          minne[nyckel] = [];
          konfig.konton.filter(function (k) { return vad === 'avanza' ? k.agare === agare && k.typ === 'avanza' : k.id === vad; })
            .forEach(function (k) { minne[nyckel] = minne[nyckel].concat(ekoKontoRader_(k)); });
        }
        return minne[nyckel];
      }
      var o = { id: agare, namn: namn, konton: ekoSparKonton_(konfig, agare).map(function (k) { return ekoSparVarde_(k, rader); }), totalt: 0, avanza: null };
      o.konton.forEach(function (k) { o.totalt += k.v; });
      o.totalt = ekoOre_(o.totalt);
      if (rader('avanza').length) o.avanza = ekoAvanzaAr_(rader('avanza'));
      return o;
    }
    return { personer: konfig.personer.map(function (p) { return en(p.id, p.namn); }), gemensam: en('gem', 'Gemensamt') };
  });
}

/* Justera saldo, byta namn på, lägga till eller ta bort ett sparkonto. */
function ekoSparaSaldo_(params) {
  var konfig = ekoKonfigJson_(), agare = ekoAgare_(konfig, params.agare);
  return ekoLast_(function () {
    var lista = ekoSparKonton_(konfig, agare), k = lista.filter(function (x) { return x.id === params.id; })[0];
    if (params.ta_bort) {
      if (!k) throw httpError_(404, 'Kontot finns inte.');
      lista = lista.filter(function (x) { return x !== k; });
    } else {
      var saldo = ekoNum_(params.saldo), per = ekoIso_(params.per);
      if (params.id && !k) throw httpError_(404, 'Kontot finns inte. Hämta om sidan och försök igen.');
      if (!k) {
        k = { id: ekoNyttId_(), n: '', t: '', bas: 0, per: '', kalla: { typ: 'hand' } };
        if (!ekoTxt_(params.namn)) throw httpError_(400, 'Skriv vad kontot heter.');
        if (lista.length >= 60) throw httpError_(400, 'För många konton.');
        lista.push(k);
      }
      if (params.namn !== undefined && ekoTxt_(params.namn)) k.n = ekoTxt_(params.namn).slice(0, 60);
      if (params.typ !== undefined) k.t = ekoTxt_(params.typ).slice(0, 60);
      if (k.kalla.typ !== 'saldo') {
        if (saldo === null || Math.abs(saldo) > 1e9) throw httpError_(400, 'Skriv saldot som ett tal.');
        if (!per || per > ekoIdag_()) throw httpError_(400, 'Välj dagen då saldot lästes av.');
        k.bas = ekoOre_(saldo); k.per = per;
      }
    }
    ekoSkriv_('sparkonton-' + agare, { konton: lista });
    return { ok: true };
  });
}

/* ---------- inställningar ---------- */
var EKO_ET_VANTADE_ = 'Väntade kostnader (månad=kategori)';
var EKO_RAKN_STD_ = ['Räkningar', 'Avbetalningar', 'Telefon & Internet', 'Försäkring & Avgifter'];

function ekoExtRa_(inst) {
  try { return JSON.parse((inst.etiketter || {})[EKO_LABEL_EXT_] || '{}') || {}; } catch (e) { return {}; }
}
/* Samma fält, gränser och standardvärden som i gamla appen. */
function ekoExtRen_(x) {
  x = x || {};
  function n(v, lo, hi, d) { v = Math.round(+v); return isNaN(v) ? d : Math.max(lo, Math.min(hi, v)); }
  function proc(v, d) { v = parseFloat(String(v).replace(',', '.')); return isNaN(v) ? d : Math.max(0, Math.min(60, Math.round(v * 100) / 100)); }
  function t(s, m) { return ekoTxt_(s).replace(/\r/g, '').slice(0, m); }
  function nycklar(d, gemener) {
    var o = {};
    Object.keys(d || {}).slice(-300).forEach(function (k) { var kk = ekoTxt_(k).replace(/[\r\n]+/g, ' ').slice(0, 140); if (gemener) kk = kk.toLowerCase(); if (kk) o[kk] = 1; });
    return o;
  }
  var w = x.warn || {}, wi = w.ica || {}, wr = w.rak || {}, ex = x.external || {}, rm = x.remind || {}, m = x.tax || {}, v = x.inv || {};
  return {
    warn: { ica: { min: n(wi.min, 0, 1e7, 0), drop: n(wi.drop, 0, 1e7, 150) }, rak: { min: n(wr.min, 0, 1e7, 0), drop: n(wr.drop, 0, 1e7, 150) } },
    food: n(x.food, 0, 1e7, 0),
    external: { names: ekoTxt_(ex.names).replace(/[\r\n]+/g, '|').slice(0, 400), income: !!ex.income },
    remind: { late: n(rm.late, 0, 30, 0), days: n(rm.days, 7, 120, 35) },
    biz: t(x.biz, 1500),
    tax: { reg: !!m.reg, incl: m.incl !== false, rate: [25, 12, 6].indexOf(+m.rate) >= 0 ? +m.rate : 25, cr: [25, 12, 6, 0].indexOf(+m.cr) >= 0 ? +m.cr : 25,
      per: ['year', 'quarter', 'month'].indexOf(m.per) >= 0 ? m.per : 'year', nov: t(m.nov, 200), ea: proc(m.ea, 28.97), kom: proc(m.kom, 32) },
    inv: { name: t(v.name, 80), addr: t(v.addr, 200), org: t(v.org, 30), vat: t(v.vat, 30), ftax: !!v.ftax, pay: t(v.pay, 250), mail: t(v.mail, 80), phone: t(v.phone, 30),
      days: n(v.days, 0, 120, 30), note: t(v.note, 250) },
    merge: x.merge === undefined || x.merge === null ? EKO_DEF_MERGE_ : t(x.merge, 1500),
    norec: nycklar(x.norec, true), dis: nycklar(x.dis, false)
  };
}
function ekoVantade_(inst) {
  var ut = {};
  String((inst.etiketter || {})[EKO_ET_VANTADE_] || '').split('|').forEach(function (x) {
    var a = x.indexOf('='); if (a < 1) return;
    var m = ekoTxt_(x.slice(0, a)), c = ekoTxt_(x.slice(a + 1));
    if (/^\d{4}-\d{2}$/.test(m) && c) (ut[m] = ut[m] || []).push(c);
  });
  return ut;
}
function ekoInstallningar_() {
  var konfig = ekoKonfigJson_(), inst = ekoInst_(), et = inst.etiketter || {}, c = inst.celler || {}, B = ekoBudgetKonfig_(inst), ut = {
    budget: { kat: B.kat, extra: B.extra, el: B.el, sparMal: B.sparMal || 0 }, vantade: ekoVantade_(inst), ext: ekoExtRen_(ekoExtRa_(inst)),
    mal: {}, rakn: {}, overforing: { pa: ekoTxt_(c.C10).toLowerCase() === 'ja', sokord: {} } };
  konfig.personer.forEach(function (p, i) {
    var kr = ekoNum_(et['Sparmål ' + p.namn + ' (kr)']), rk = String(et['Räkningskategorier ' + p.namn] || '').split('|').map(ekoTxt_).filter(Boolean);
    ut.mal[p.id] = { kr: kr > 0 ? kr : 0, datum: ekoIso_(et['Måldatum ' + p.namn]) };
    ut.rakn[p.id] = rk.length ? rk : EKO_RAKN_STD_.slice();
    if (i < 2) ut.overforing.sokord[p.id] = ekoTxt_(c[i ? 'C12' : 'C11']);
  });
  return ut;
}
/* Bara det som skickas med ändras. dis, norec och vantade skickas som { nyckel: true|false } så att två enheter inte skriver över varandra. */
function ekoSparaInst_(params) {
  var konfig = ekoKonfigJson_();
  ekoLast_(function () {
    var inst = ekoInst_(), et = inst.etiketter = inst.etiketter || {}, c = inst.celler = inst.celler || {}, ra = ekoExtRa_(inst);
    konfig.personer.forEach(function (p, i) {
      var m = params.mal && params.mal[p.id];
      if (m) {
        var tom = m.kr === '' || m.kr === null || m.kr === undefined, kr = tom ? 0 : ekoNum_(m.kr), datum = ekoIso_(m.datum);
        if (kr === null || kr < 0 || kr > 1e9) throw httpError_(400, 'Ogiltigt sparmål för ' + p.namn + '.');
        if (m.datum && !datum) throw httpError_(400, 'Ogiltigt måldatum för ' + p.namn + '.');
        et['Sparmål ' + p.namn + ' (kr)'] = kr > 0 ? String(Math.round(kr)) : ''; et['Måldatum ' + p.namn] = datum;
      }
      var r = params.rakn && params.rakn[p.id];
      if (Array.isArray(r)) et['Räkningskategorier ' + p.namn] = r.slice(0, 80).map(ekoRensaNamn_).filter(Boolean).join('|');
      var s = params.overforing && params.overforing.sokord && params.overforing.sokord[p.id];
      if (s !== undefined && i < 2) {
        try { new RegExp(String(s || ''), 'i'); } catch (e) { throw httpError_(400, 'Sökorden för ' + p.namn + ' går inte att använda. Skilj dem åt med |.'); }
        c[i ? 'C12' : 'C11'] = ekoTxt_(s).slice(0, 400);
      }
    });
    if (params.overforing && params.overforing.pa !== undefined) c.C10 = params.overforing.pa ? 'Ja' : 'Nej';
    var x = params.ext || {};
    ['warn', 'food', 'external', 'remind', 'biz', 'tax', 'inv', 'merge'].forEach(function (k) { if (x[k] !== undefined) ra[k] = x[k]; });
    ['dis', 'norec'].forEach(function (k) {
      if (!params[k]) return;
      var o = ra[k] = ra[k] || {};
      Object.keys(params[k]).slice(0, 300).forEach(function (n) { var nn = k === 'norec' ? n.toLowerCase() : n; delete o[nn]; if (params[k][n]) o[nn] = 1; });
    });
    et[EKO_LABEL_EXT_] = JSON.stringify(ekoExtRen_(ra));
    if (params.vantade) {
      var V = ekoVantade_(inst), rad = [];
      Object.keys(params.vantade).forEach(function (nyckel) {
        var a = nyckel.indexOf('|'), m = nyckel.slice(0, a), k = ekoRensaNamn_(nyckel.slice(a + 1));
        if (!/^\d{4}-\d{2}$/.test(m) || !k) return;
        V[m] = (V[m] || []).filter(function (z) { return z !== k; });
        if (params.vantade[nyckel]) V[m].push(k);
      });
      Object.keys(V).sort().forEach(function (m) { V[m].forEach(function (k) { rad.push(m + '=' + k); }); });
      et[EKO_ET_VANTADE_] = rad.slice(-120).join('|');
    }
    ekoSkriv_('installningar', inst);
  });
  return ekoInstallningar_();
}

/* ---------- företaget ---------- */
var EKO_FTG_SLAG_ = ['sales', 'costs', 'made', 'inv', 'prods'];
var EKO_FTG_STATUS_ = ['utkast', 'skickad', 'betald', 'makulerad'];

/* Raderna i en form: tal som tal, ja/nej som sant/falskt, fakturarader som lista (arket hade text). */
function ekoFtgLas_() {
  var f = ekoLas_('foretag', {}), ut = {};
  EKO_FTG_SLAG_.forEach(function (slag) {
    ut[slag] = (f[slag] || []).map(function (r) {
      var o = {};
      Object.keys(r).forEach(function (k) { o[k] = r[k]; });
      ['q', 'pr', 'c', 'f', 'fee', 'a', 'vr'].forEach(function (k) { if (k in o) o[k] = ekoNum_(o[k]) || 0; });
      ['d', 'due', 'pd'].forEach(function (k) { if (k in o) o[k] = ekoIso_(o[k]); });
      if (slag === 'inv') {
        o['in'] = o['in'] === true || String(o['in']).toLowerCase() === 'ja';
        if (!Array.isArray(o.li)) { try { o.li = JSON.parse(o.li || '[]'); } catch (e) { o.li = []; } }
        o.st = EKO_FTG_STATUS_.indexOf(String(o.st).toLowerCase()) >= 0 ? String(o.st).toLowerCase() : 'utkast';
      }
      if (slag === 'prods') o.act = !(o.act === false || String(o.act).toLowerCase() === 'nej');
      return o;
    });
  });
  return ut;
}
function ekoForetag_() { var f = ekoFtgLas_(); f.version = ekoVersion_(); return f; }
/* Företaget hör till den person vars rader redan finns där, annars den sista personen. */
function ekoFtgAgare_(f, konfig) {
  for (var i = 0; i < EKO_FTG_SLAG_.length; i++) { var r = f[EKO_FTG_SLAG_[i]][0]; if (r && r.agare) return r.agare; }
  return konfig.personer[konfig.personer.length - 1].id;
}
function ekoFtgRen_(slag, r) {
  r = r || {};
  function tal(v, namn, krav) {
    var x = v === '' || v === null || v === undefined ? 0 : ekoNum_(v);
    if (x === null || x < 0 || x > 1e8) throw httpError_(400, 'Ogiltigt värde för ' + namn + '.');
    if (krav && !(x > 0)) throw httpError_(400, namn + ' måste vara större än noll.');
    return ekoOre_(x);
  }
  function text(v, max, fel) { var t = ekoTxt_(v).slice(0, max); if (!t && fel) throw httpError_(400, fel); return t; }
  var o = {};
  if (slag !== 'prods') { o.d = ekoIso_(r.d); if (!o.d) throw httpError_(400, 'Välj ett datum.'); }
  if (slag === 'sales') {
    o.p = text(r.p, 80, 'Ange produkt.'); o.q = tal(r.q, 'Antal', true); o.pr = tal(r.pr, 'Styckpris'); o.c = tal(r.c, 'Styckkostnad');
    o.f = tal(r.f, 'Frakt'); o.fee = tal(r.fee, 'Avgifter'); o.ch = text(r.ch, 80); o.n = text(r.n, 300);
  } else if (slag === 'costs') {
    o.t = text(r.t, 120, 'Ange beskrivning.'); o.k = text(r.k, 60); o.a = tal(r.a, 'Belopp', true); o.n = text(r.n, 300);
  } else if (slag === 'made') {
    o.p = text(r.p, 80, 'Ange produkt.'); o.q = tal(r.q, 'Antal', true); o.n = text(r.n, 300);
  } else if (slag === 'prods') {
    o.p = text(r.p, 80, 'Ange produktnamn.'); o.pr = tal(r.pr, 'Pris'); o.c = tal(r.c, 'Kostnad'); o.act = r.act !== false; o.n = text(r.n, 300);
    if (r.img !== undefined) {
      var im = String(r.img || '');
      if (im && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/=]+$/.test(im)) throw httpError_(400, 'Bilden går inte att använda.');
      if (im.length > 46000) throw httpError_(413, 'Bilden är för stor.');
      o.img = im;
    }
  } else if (slag === 'inv') {
    o.due = ekoIso_(r.due); o.cu = text(r.cu, 120, 'Ange kund.'); o.ci = text(r.ci, 400); o.n = text(r.n, 400);
    o.vr = [0, 6, 12, 25].indexOf(+r.vr) >= 0 ? +r.vr : 0; o['in'] = !!r['in'];
    var li = Array.isArray(r.li) ? r.li : [];
    if (!li.length || li.length > 30) throw httpError_(400, 'Lägg till 1–30 fakturarader.');
    o.li = li.map(function (x) { return { p: text(x && x.p, 100, 'Alla fakturarader behöver en beskrivning.'), q: tal(x.q, 'Antal', true), pr: tal(x.pr, 'Pris') }; });
  } else throw httpError_(400, 'Okänd lista.');
  return o;
}
/* Fakturanummer: år och löpnummer, 2026-001. */
function ekoFakturaNr_(inv, datum) {
  var ar = datum.slice(0, 4), max = 0;
  inv.forEach(function (x) { var m = ekoTxt_(x.no).match(/^(\d{4})-(\d+)$/); if (m && m[1] === ar) max = Math.max(max, +m[2]); });
  return ar + '-' + ('00' + (max + 1)).slice(max + 1 > 999 ? -String(max + 1).length : -3);
}
function ekoFtgAndra_(fn) {
  var konfig = ekoKonfigJson_();
  return ekoLast_(function () {
    var f = ekoFtgLas_();
    fn(f, ekoFtgAgare_(f, konfig), konfig);
    ekoSkriv_('foretag', f);
    f.version = ekoVersion_();
    return f;
  });
}
function ekoFtgNy_(f, slag, agare, o, src) { o.id = ekoNyttId_(); o.agare = agare; if (slag === 'sales' || slag === 'costs') o.src = src || ''; f[slag].push(o); return o; }

/* rader: en eller flera (snabbinmatningen). nyProdukt: { pr, c } när en ny produkt läggs upp samtidigt som produktionen. */
function ekoForetagSpara_(params) {
  var slag = ekoTxt_(params.slag), rader = (Array.isArray(params.rader) ? params.rader : [params.rad]).slice(0, 40);
  if (EKO_FTG_SLAG_.indexOf(slag) < 0) throw httpError_(400, 'Okänd lista.');
  return ekoFtgAndra_(function (f, agare) {
    rader.forEach(function (r) {
      var o = ekoFtgRen_(slag, r), id = ekoTxt_(r && r.id), fanns = id ? f[slag].filter(function (x) { return x.id === id; })[0] : null;
      if (id && !fanns) throw httpError_(404, 'Raden finns inte längre. Hämta om sidan.');
      if (slag === 'prods' && f.prods.some(function (p) { return p !== fanns && p.p.toLowerCase() === o.p.toLowerCase(); })) throw httpError_(409, 'Det finns redan en produkt som heter ' + o.p + '.');
      if (fanns) {
        if (slag === 'inv' && fanns.st === 'betald') throw httpError_(409, 'Fakturan är betald. Ändra statusen innan du ändrar den.');
        Object.keys(o).forEach(function (k) { fanns[k] = o[k]; });
        return;
      }
      if (slag === 'inv') { o.no = ekoFakturaNr_(f.inv, o.d); o.st = 'utkast'; o.pd = ''; }
      if (slag === 'made' && params.nyProdukt && !f.prods.some(function (p) { return p.p.toLowerCase() === o.p.toLowerCase(); })) {
        ekoFtgNy_(f, 'prods', agare, ekoFtgRen_('prods', { p: o.p, pr: params.nyProdukt.pr, c: params.nyProdukt.c, img: params.nyProdukt.img }));
      }
      ekoFtgNy_(f, slag, agare, o);
    });
  });
}
function ekoForetagTaBort_(params) {
  var slag = ekoTxt_(params.slag), id = ekoTxt_(params.id);
  if (EKO_FTG_SLAG_.indexOf(slag) < 0) throw httpError_(400, 'Okänd lista.');
  return ekoFtgAndra_(function (f) {
    f[slag] = f[slag].filter(function (x) { return x.id !== id; });
    if (slag === 'inv') f.sales = f.sales.filter(function (x) { return x.src !== 'faktura:' + id; });
  });
}
/* Betald bokför försäljningen, alla andra lägen tar bort den igen. */
function ekoFakturaStatus_(params) {
  var id = ekoTxt_(params.id), st = ekoTxt_(params.status);
  if (EKO_FTG_STATUS_.indexOf(st) < 0) throw httpError_(400, 'Okänd status.');
  return ekoFtgAndra_(function (f, agare) {
    var x = f.inv.filter(function (r) { return r.id === id; })[0], src = 'faktura:' + id;
    if (!x) throw httpError_(404, 'Fakturan finns inte.');
    x.st = st; x.pd = st === 'betald' ? (ekoIso_(params.betald) || ekoIdag_()) : '';
    f.sales = f.sales.filter(function (r) { return r.src !== src; });
    if (st !== 'betald') return;
    x.li.forEach(function (l) {
      var p = f.prods.filter(function (q) { return q.p.toLowerCase() === ekoTxt_(l.p).toLowerCase(); })[0];
      ekoFtgNy_(f, 'sales', agare, ekoFtgRen_('sales', { d: x.pd, p: l.p, q: l.q, pr: l.pr, c: p ? p.c : 0, ch: 'Faktura ' + x.no, n: ('Faktura ' + x.no + ' · ' + x.cu).slice(0, 290) }), src);
    });
  });
}
/* Flytta privata transaktioner till företaget. tx: { pid, datum, beskrivning, belopp, typ, foretag, spec }. Nyckeln i src gör
 * att raden inte längre räknas som privat (ekoForetagNycklar_). */
function ekoForetagFlytta_(params) {
  var lista = Array.isArray(params.tx) ? params.tx : [], flyttade = 0, hoppade = 0;
  if (!lista.length || lista.length > 1000) throw httpError_(400, 'Inget att flytta.');
  var f = ekoFtgAndra_(function (f, agare, konfig) {
    var finns = {};
    f.sales.concat(f.costs).forEach(function (r) { if (r.src) finns[r.src] = 1; });
    lista.forEach(function (tx) {
      var p = konfig.personer.filter(function (x) { return x.id === tx.pid; })[0], belopp = ekoNum_(tx.belopp), dt = ekoIso_(tx.datum), s = tx.spec || {};
      var nyckel = p && p.id + ':' + ekoOvKey_(dt, tx.beskrivning, belopp);
      if (!p || !dt || !belopp || finns[nyckel]) { hoppade++; return; }
      var a = Math.abs(belopp), kort = ekoTxt_(tx.foretag) || ekoTxt_(tx.beskrivning), not = ('Flyttad från ' + p.namn + 's transaktioner: ' + ekoTxt_(tx.beskrivning)).slice(0, 290), o;
      if (tx.typ === 'Inkomst') {
        var q = ekoNum_(s.q) > 0 ? ekoNum_(s.q) : 1;
        o = ekoFtgRen_('sales', { d: dt, p: ekoTxt_(s.p) || 'Övrig försäljning', q: q, pr: a / q, ch: ekoTxt_(s.ch) || kort, n: not });
      } else if (tx.typ === 'Utgift') o = ekoFtgRen_('costs', { d: dt, t: (ekoTxt_(s.t) || kort).slice(0, 100), k: s.k, a: a, n: not });
      else { hoppade++; return; }
      finns[nyckel] = 1; flyttade++;
      ekoFtgNy_(f, tx.typ === 'Inkomst' ? 'sales' : 'costs', agare, o, nyckel);
    });
  });
  f.flyttade = flyttade; f.hoppade = hoppade;
  return f;
}
