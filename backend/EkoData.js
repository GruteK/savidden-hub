/**
 * Ekonomi: lagring i hubbens egna JSON-filer och regelmotorn som ersätter kalkylarkens formler.
 *
 * Filer i Drive-mappen data/eko/ (bara ägarens Drive, aldrig i repot):
 *   konfig.json               { personer: [{id, namn, overforing}], konton: [{id, agare, namn, typ}] }
 *   tx-<konto>.json           { rader: [[...kolumner som i banken...]] }  hela historiken per konto
 *   regler-<agare>.json       personer: { sparande, defInk, defUtg, defStalle, inkomst:[[m,k]], utgift:[[m,k]], stallen:[[m,n]] }
 *                             gem:      { regler: [[mönster, inköpsställe, kategori]] }
 *   egna-<agare>.json         { rader: [[datum, företag, beskrivning, kategori, typ, belopp, egen beskr, anteckning, nytt företag]] }
 *   installningar.json        { celler: {C10, C11, C12}, etiketter: {etikett: värde} }  (gemensamma inställningar)
 *   sparande-<agare>.json     ögonblicksbild av fliken Sparande (fas 1)
 *   foretag.json              { sales, costs, made, inv, prods } listor med objekt
 *
 * <agare> är en persons id (hubbens användarnamn) eller "gem" för de gemensamma kontona.
 *
 * Flytten (ekoMigrera_) läser kalkylarken EN gång och rör dem inte. Arkens id:n behövs bara då och läses
 * från Script Property EKO_KONFIG (se Ekonomi.js), aldrig från koden.
 */

var EKO_NAMN_RE_ = /^[a-z0-9åäö._ -]{1,60}$/;

/* ---------- lagring ---------- */
function ekoMapp_() { return dataFolder_('eko'); }
function ekoFilId_(namn) {
  var ck = 'id:eko:' + namn, cache = CacheService.getScriptCache(), id = cache.get(ck);
  if (id) { try { return DriveApp.getFileById(id); } catch (e) { cache.remove(ck); } }
  var it = ekoMapp_().getFilesByName(namn + '.json');
  if (!it.hasNext()) return null;
  var f = it.next();
  cache.put(ck, f.getId(), 21600);
  return f;
}
function ekoLas_(namn, standard) {
  if (!EKO_NAMN_RE_.test(namn)) throw httpError_(400, 'Ogiltigt filnamn');
  var f = ekoFilId_(namn);
  if (!f) return standard === undefined ? null : standard;
  return JSON.parse(f.getBlob().getDataAsString('UTF-8'));
}
function ekoSkriv_(namn, obj) {
  if (!EKO_NAMN_RE_.test(namn)) throw httpError_(400, 'Ogiltigt filnamn');
  var text = JSON.stringify(obj), f = ekoFilId_(namn);
  if (f) f.setContent(text);
  else ekoMapp_().createFile(namn + '.json', text, 'application/json');
  ekoNyVersion_();
}
/* Versionen ändras vid varje skrivning och styr cachen för beräknade svar. */
function ekoVersion_() { return PropertiesService.getScriptProperties().getProperty('EKO_VERSION') || '0'; }
function ekoNyVersion_() { PropertiesService.getScriptProperties().setProperty('EKO_VERSION', String(Date.now())); }

/* ---------- regelmotorn (samma resultat som formlerna i fliken AI) ---------- */
/* Mönster som i arket: flera sökord med |, * är ett vanligt tecken, skiftlägesokänsligt. Tomt mönster träffar inget. */
function ekoMonster_(p) {
  var c = ekoTxt_(p).replace(/\s*\|\s*/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, '').replace(/(^|[^\\])\*/g, '$1[*]');
  if (!c) return null;
  try { return new RegExp(c, 'i'); } catch (e) { return null; }
}
function ekoTraff_(rx, text) { return !!(rx && rx.test(String(text))); }

function ekoKompileraRegler_(r) {
  r = r || {};
  function lista(l) { return (l || []).map(function (x) { return { rx: ekoMonster_(x[0]), v: ekoTxt_(x[1]) }; }).filter(function (x) { return x.rx; }); }
  return {
    sparande: ekoMonster_(r.sparande), interna: ekoMonster_(r.interna),
    defInk: ekoTxt_(r.defInk) || 'Övriga inkomster', defUtg: ekoTxt_(r.defUtg) || 'Övrigt', defStalle: ekoTxt_(r.defStalle) || 'Övriga inköp',
    inkomst: lista(r.inkomst), utgift: lista(r.utgift), stallen: lista(r.stallen)
  };
}
function ekoForsta_(lista, text) {
  for (var i = 0; i < lista.length; i++) { if (ekoTraff_(lista[i].rx, text)) return lista[i].v; }
  return null;
}

/* Egna ändringar per nyckel datum|beskrivning|belopp. Som i arket gäller den FÖRSTA raden med samma nyckel,
 * för kategori bland rader med kategori och för nytt företag bland rader med nytt företag. */
function ekoEgnaKarta_(agare) {
  var map = {};
  (ekoLas_('egna-' + agare, { rader: [] }).rader || []).forEach(function (v) {
    var key = ekoOvKey_(v[0], v[2], v[5]), o = map[key] || (map[key] = { co: ekoTxt_(v[1]), cat: '', own: ekoTxt_(v[6]), note: ekoTxt_(v[7]), newco: '', intern: false, harKat: false });
    var cat = ekoTxt_(v[3]), newco = ekoTxt_(v[8]);
    if (cat && !o.harKat) { o.cat = cat; o.harKat = true; }
    if (newco && !o.newco) o.newco = newco;
    if (cat === 'Intern överföring') o.intern = true; // räcker att någon rad säger intern överföring
  });
  return map;
}

/* En persons transaktioner i den form fliken AI hade: [datum, beskrivning, belopp, saldo, konto].
 * Beskrivningen får enkla mellanslag, som TRIM i arkets formler. */
function ekoPersonKallor_(konfig, pid) {
  var out = [];
  konfig.konton.filter(function (k) { return k.agare === pid && (k.typ === 'bank' || k.typ === 'swed'); }).forEach(function (k) {
    (ekoLas_('tx-' + k.id, { rader: [] }).rader || []).forEach(function (r) {
      if (k.typ === 'bank') {
        if (ekoIso_(r[0])) out.push([ekoIso_(r[0]), ekoTxt_(r[1]).replace(/\s+/g, ' '), ekoNum_(r[2]) || 0, ekoNum_(r[3]), k.namn]);
      } else {
        var dt = ekoIso_(r[1]);
        if (!dt) return;
        var b = ekoTxt_(r[5]), e = ekoTxt_(r[4]);
        out.push([dt, (b + (e === '' || b.indexOf(e) >= 0 ? '' : ' ' + e)).replace(/\s+/g, ' ').trim(), ekoNum_(r[6]) || 0, ekoNum_(r[7]), k.namn]);
      }
    });
  });
  // Nyast först, och i samma ordning som banken inom samma dag
  return out.map(function (r, i) { return { r: r, i: i }; })
    .sort(function (a, b) { return a.r[0] < b.r[0] ? 1 : a.r[0] > b.r[0] ? -1 : a.i - b.i; })
    .map(function (x) { return x.r; });
}

/* Kategoriserade rader för en person:
 * [datum, beskrivning, företag, kategori, typ, belopp, egenKat(0/1), egenBeskr, anteckning, egetFtg(0/1)] */
function ekoKategorisera_(konfig, pid, hoppaForstaRegeln) {
  var R = ekoKompileraRegler_(ekoLas_('regler-' + pid, {})), ov = ekoEgnaKarta_(pid), cats = {}, rows = [];
  if (hoppaForstaRegeln) { R.inkomst = R.inkomst.slice(1); R.utgift = R.utgift.slice(1); } // bara för jämförelsen med arket
  ekoPersonKallor_(konfig, pid).forEach(function (s) {
    var dt = s[0], d = s[1], b = s[2], o = ov[ekoOvKey_(dt, d, b)];
    // Egna konton (Regler: Interna överföringar) är överföringar, utom Farens-rader som fått en egen kategori
    var intern = ekoTraff_(R.interna, d) && !(/\bFaren/i.test(d) && o && o.harKat);
    var typ = intern || (o && o.intern) ? 'Överföring' : ekoTraff_(R.sparande, d) ? 'Sparande' : b < 0 ? 'Utgift' : 'Inkomst';
    var kat = ekoTraff_(R.interna, d) ? 'Intern överföring' : b > 0 ? (ekoForsta_(R.inkomst, d) || R.defInk) : ekoTraff_(R.sparande, d) ? 'Sparande' : (ekoForsta_(R.utgift, d) || R.defUtg);
    if (o && o.cat) kat = o.cat;
    var stalle = o && o.newco ? o.newco : (ekoForsta_(R.stallen, d) || R.defStalle);
    if (kat) cats[kat] = 1;
    rows.push([dt, d, stalle, kat, typ, b, o && o.cat ? 1 : 0, o ? o.own : '', o ? o.note : '', o && o.newco ? 1 : 0]);
  });
  return { rows: rows, cats: Object.keys(cats).sort(function (x, y) { return x.localeCompare(y, 'sv'); }), defs: { inc: R.defInk, exp: R.defUtg, place: R.defStalle } };
}

/* ---------- flytten från kalkylarken (en gång, ändrar inget i arken) ---------- */
var EKO_LAYOUT_ = { bank: { forsta: 2, kol: 4, nyckel: 1 }, swed: { forsta: 9, kol: 8, nyckel: 2 }, avanza: { forsta: 2, kol: 13, nyckel: 1 }, ica: { forsta: 2, kol: 5, nyckel: 1 } };

function ekoCell_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Stockholm', 'yyyy-MM-dd');
  return v === '' ? null : v;
}
function ekoLasKonto_(ss, flik, typ) {
  var L = EKO_LAYOUT_[typ], sh = ss.getSheetByName(flik);
  if (!sh) throw new Error('Fliken ' + flik + ' saknas.');
  var last = sh.getLastRow();
  if (last < L.forsta) return [];
  return sh.getRange(L.forsta, 1, last - L.forsta + 1, L.kol).getValues()
    .filter(function (r) { return r[L.nyckel - 1] !== '' && r[L.nyckel - 1] !== null; })
    .map(function (r) { return r.map(ekoCell_); });
}
function ekoRegelLista_(sh, kol, bredd) {
  var h = sh.getRange(1, kol, sh.getMaxRows(), 1).getValues(), start = 0;
  for (var i = 0; i < h.length; i++) { if (ekoTxt_(h[i][0]) === 'Mönster') { start = i + 2; break; } }
  if (!start || sh.getLastRow() < start) return [];
  return sh.getRange(start, kol, sh.getLastRow() - start + 1, bredd).getValues()
    .filter(function (r) { return ekoTxt_(r[0]); }).map(function (r) { return r.map(ekoTxt_); });
}
function ekoLasEgna_(ss) {
  var sh = ss.getSheetByName(EKO_OV_.flik);
  if (!sh) return [];
  return sh.getRange(EKO_OV_.forsta, 2, EKO_OV_.sista - EKO_OV_.forsta + 1, 9).getValues()
    .filter(function (r) { return r[0] !== '' && r[0] !== null; }).map(function (r) { return r.map(ekoCell_); });
}
function ekoLasSparandeFlik_(ss) {
  var sh = ss.getSheetByName('Sparande');
  if (!sh) return null;
  var n = Math.min(sh.getLastRow(), 90), rng = sh.getRange(1, 1, n, 11);
  return { varden: rng.getValues().map(function (r) { return r.map(ekoCell_); }), visas: rng.getDisplayValues(), formler: rng.getFormulas().map(function (r) { return r.map(function (f) { return f ? 1 : 0; }); }) };
}
var EKO_FORETAG_ = {
  sales: { flik: 'Företag Försäljning', keys: ['id', 'd', 'p', 'q', 'pr', 'c', 'f', 'fee', 'ch', 'n', 'src'] },
  costs: { flik: 'Företag Kostnader', keys: ['id', 'd', 't', 'k', 'a', 'n', 'src'] },
  made: { flik: 'Företag Produktion', keys: ['id', 'd', 'p', 'q', 'n'] },
  inv: { flik: 'Företag Fakturor', keys: ['id', 'no', 'd', 'due', 'cu', 'ci', 'li', 'vr', 'in', 'st', 'pd', 'n'] },
  prods: { flik: 'Företag Produkter', keys: ['id', 'p', 'pr', 'c', 'act', 'n', 'img'] }
};

function ekoMigrera_(session) {
  if (session.user !== hubOwner_()) throw httpError_(403, 'Bara ägaren kan flytta ekonomin.');
  // Importerna görs i hubben sedan flytten, en ny flytt skulle skriva över dem
  if (ekoLas_('konfig')) throw httpError_(409, 'Ekonomin är redan flyttad till hubben.');
  var k = ekoKonfig_(), lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw httpError_(429, 'En flytt pågår redan.');
  try {
    var konfig = { personer: [], konton: [], flyttad: new Date().toISOString() }, rapport = [];
    function konton(ss, agare, lista) {
      lista.forEach(function (t) {
        var id = (agare + '.' + t.flik).toLowerCase().replace(/[^a-z0-9åäö]+/g, '-');
        var rader = ekoLasKonto_(ss, t.flik, t.typ);
        ekoSkriv_('tx-' + id, { rader: rader });
        konfig.konton.push({ id: id, agare: agare, namn: t.namn || t.flik, typ: t.typ, roll: t.roll || '' });
        rapport.push(t.namn + ': ' + rader.length + ' rader');
      });
    }
    k.personer.forEach(function (p) {
      var ss = SpreadsheetApp.openById(p.ark);
      konfig.personer.push({ id: p.id, namn: p.namn, overforing: p.overforing || '' });
      konton(ss, p.id, p.konton.map(function (t) { return { flik: t.flik, typ: t.typ, namn: t.namn }; }));
      var rs = ss.getSheetByName('Regler'), d = rs.getRange('C5:C8').getDisplayValues();
      var etik = rs.getRange(1, 2, Math.min(rs.getLastRow(), 20), 2).getDisplayValues(), interna = '';
      etik.forEach(function (r) { if (/^Interna överföringar/i.test(ekoTxt_(r[0]))) interna = r[1]; });
      ekoSkriv_('regler-' + p.id, {
        sparande: d[0][0], defInk: d[1][0], defUtg: d[2][0], defStalle: d[3][0], interna: interna,
        inkomst: ekoRegelLista_(rs, 2, 2), utgift: ekoRegelLista_(rs, 5, 2), stallen: ekoRegelLista_(rs, 8, 2)
      });
      var egna = ekoLasEgna_(ss);
      ekoSkriv_('egna-' + p.id, { rader: egna });
      ekoSkriv_('sparande-' + p.id, ekoLasSparandeFlik_(ss));
      rapport.push(p.namn + ': regler och ' + egna.length + ' egna ändringar');
    });
    var gem = SpreadsheetApp.openById(k.gemensam);
    konton(gem, 'gem', [{ flik: 'ICA Konto', typ: 'ica', namn: 'ICA-kontot', roll: 'ica' }, { flik: 'ICA Räkningar', typ: 'ica', namn: 'Räkningskontot', roll: 'rak' }]);
    var gr = gem.getSheetByName('Regler'), gregler = [];
    if (gr && gr.getLastRow() >= 5) gregler = gr.getRange(5, 2, gr.getLastRow() - 4, 3).getValues().filter(function (r) { return ekoTxt_(r[0]); }).map(function (r) { return r.map(ekoTxt_); });
    ekoSkriv_('regler-gem', { regler: gregler });
    ekoSkriv_('egna-gem', { rader: ekoLasEgna_(gem) });
    ekoSkriv_('sparande-gem', ekoLasSparandeFlik_(gem));
    var inst = gem.getSheetByName('Inställningar'), iv = inst.getRange(1, 2, Math.max(inst.getLastRow(), 12), 2).getDisplayValues(), et = {};
    iv.forEach(function (r) { if (ekoTxt_(r[0])) et[ekoTxt_(r[0])] = r[1]; });
    ekoSkriv_('installningar', { celler: { C10: iv[9][1], C11: iv[10][1], C12: iv[11][1] }, etiketter: et });
    var ftg = {};
    k.personer.forEach(function (p) {
      var ss = SpreadsheetApp.openById(p.ark);
      Object.keys(EKO_FORETAG_).forEach(function (kind) {
        var d = EKO_FORETAG_[kind], sh = ss.getSheetByName(d.flik);
        if (!sh || sh.getLastRow() < 2) return;
        var v = sh.getRange(2, 1, sh.getLastRow() - 1, d.keys.length).getValues();
        ftg[kind] = (ftg[kind] || []).concat(v.filter(function (r) { return ekoTxt_(r[0]); }).map(function (r) {
          var o = { agare: p.id }; d.keys.forEach(function (key, i) { o[key] = ekoCell_(r[i]); }); return o;
        }));
      });
    });
    ekoSkriv_('foretag', ftg);
    Object.keys(ftg).forEach(function (kind) { rapport.push('Företag ' + kind + ': ' + ftg[kind].length); });
    ekoSkriv_('konfig', konfig);
    logJob_('ekonomi', 'OK', 'Flyttad till JSON: ' + rapport.join(', '));
    return { ok: true, rapport: rapport };
  } finally {
    lock.releaseLock();
  }
}

/* Jämför regelmotorn med fliken AI i varje persons ark. Rör inget. */
function ekoKontroll_(session, max) {
  max = max || 15;
  if (session.user !== hubOwner_()) throw httpError_(403, 'Bara ägaren kan köra kontrollen.');
  var k = ekoKonfig_(), konfig = ekoLas_('konfig');
  if (!konfig) throw httpError_(409, 'Ekonomin är inte flyttad än.');
  return k.personer.map(function (p) {
    var sh = SpreadsheetApp.openById(p.ark).getSheetByName('AI'), last = sh.getLastRow(), forv = {};
    if (last >= 2) sh.getRange(2, 1, last - 1, 7).getValues().forEach(function (v) {
      var dt = ekoIso_(v[0]); if (!dt) return;
      var key = ekoOvKey_(dt, v[1], ekoNum_(v[2]) || 0);
      (forv[key] = forv[key] || []).push([ekoTxt_(v[4]), ekoTxt_(v[5]), ekoTxt_(v[6])]);
    });
    var vara = ekoKategorisera_(konfig, p.id).rows, fel = [], saknas = 0, antalArk = 0, bara = [], forklarade = 0;
    // Arkets formler hoppar över första inkomst- och utgiftsregeln i vissa ark (fel radnummer). Hubben använder alla
    // regler; skillnader som bara beror på det räknas som förklarade.
    var utan = ekoKategorisera_(konfig, p.id, true).rows;
    Object.keys(forv).forEach(function (key) { antalArk += forv[key].length; });
    vara.forEach(function (r, idx) {
      var key = ekoOvKey_(r[0], r[1], r[5]), lista = forv[key];
      if (!lista || !lista.length) { saknas++; if (bara.length < Math.max(5, max)) bara.push({ var: 'bara i hubben', datum: r[0], beskrivning: r[1], belopp: r[5] }); return; }
      var f = lista.shift(), u = utan[idx];
      if (f[0] !== r[4] || f[1] !== r[3] || f[2] !== r[2]) {
        if (u && f[0] === u[4] && f[1] === u[3] && f[2] === u[2]) { forklarade++; return; }
        if (fel.length < max) fel.push({ datum: r[0], beskrivning: r[1], belopp: r[5], ark: f, hubben: [r[4], r[3], r[2]] });
        else fel.push(null);
      }
    });
    var over = 0;
    Object.keys(forv).forEach(function (key) {
      over += forv[key].length;
      if (forv[key].length && bara.length < Math.max(10, max * 2)) bara.push({ var: 'bara i arket', nyckel: key });
    });
    return { person: p.namn, raderArk: antalArk, raderHubben: vara.length, saknasIArket: saknas, saknasIHubben: over, olika: fel.length, forklarade: forklarade, exempel: fel.filter(Boolean), bara: bara };
  });
}

/* ---------- automatisk flytt och jämförelse (Niklas 2026-12-16: "kör tills du är klar") ----------
 * Körs en gång per värde på EKO_AUTOKORNING_ från jobGithubUpdate, alltså några minuter efter att en ny
 * version installerats. Resultatet skrivs till data/eko/kontroll-logg.json i ägarens Drive (aldrig till repot).
 * Ändra värdet i en ny commit för att köra igen. Tomt värde = av. */
var EKO_AUTOKORNING_ = '2026-12-16-2';
var EKO_AUTOFLYTT_ = false; // flytten får köras om så länge inget importerats i hubben
function ekoAutoKorning_() {
  if (!EKO_AUTOKORNING_) return;
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('EKO_AUTOKORNING') === EKO_AUTOKORNING_ || !props.getProperty('EKO_KONFIG')) return;
  props.setProperty('EKO_AUTOKORNING', EKO_AUTOKORNING_); // bara ett försök per värde, även vid fel
  var agare = { user: hubOwner_() }, logg = { id: EKO_AUTOKORNING_, start: new Date().toISOString() };
  if (EKO_AUTOFLYTT_) { try { logg.flytt = ekoMigrera_(agare).rapport; } catch (e) { logg.flyttFel = String(e && e.message || e); } }
  try { logg.kontroll = ekoKontroll_(agare, 200); } catch (e) { logg.kontrollFel = String(e && e.message || e); }
  logg.klar = new Date().toISOString();
  ekoSkriv_('kontroll-logg', logg);
  logJob_('ekonomi', logg.flyttFel || logg.kontrollFel ? 'FEL' : 'OK', 'Automatisk flytt och jämförelse ' + EKO_AUTOKORNING_ +
    (logg.kontroll ? ': ' + logg.kontroll.map(function (p) { return p.person + ' ' + p.olika + ' olika, ' + p.saknasIArket + '/' + p.saknasIHubben + ' bara på ena sidan'; }).join(', ') : ''));
}
