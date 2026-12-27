/**
 * Appar på enheterna (Niklas 2026-12-26). På Ronnys platta: Fjärrhjälp håller reda på vilka appar som är installerade och hubben säger till när en ny
 * dyker upp eller en gammal får en känslig rätt. Bara namn, datum, varifrån appen kom och vilka rätter den har, aldrig vad som görs i den.
 *
 * Våra egna enheter har samma lista, så att appar går att ta bort på håll. Där märks nya appar bara om det är valt för enheten (vakta), men
 * alltid i ett annat konto på enheten (Jessis). Ett sådant konto har en egen lista med nyckeln "<enhet>.<konto>". Appen skickar listan när den skiljer sig från den hubben har. Första listan räknas som känd.
 * Listan ligger i data/ronny-appar.json i Drive: { enhet: { d, tid, appar: [{ p, n, t, v, r }], ok: { paket: rätter }, borta: [{ p, n, v, tid }] } }.
 * Script Property APPAR_LAGE: { enhet: { d, nya } }, så att varken appens frågor eller launcherns feed behöver läsa filen.
 */
var APPAR_FIL_ = 'ronny-appar.json', APPAR_MAX_ = 400, APPAR_RATT_ = ['over', 'admin', 'tillg', 'notis', 'inst'];
var APPAR_VARA_ = ['se.ronnyhub.launcher', 'se.grutek.launcher', 'se.grutek.hjalp'];

function apparLage_() { return hjalpLas_('APPAR_LAGE', {}); }
function apparVakta_(nyckel) {
  var d = String(nyckel).split('.'), e = hjalpLas_('HJALP_ENHETER', {})[d[0]] || {};
  if (d[1]) return e.grupp !== 'ovriga';   // andra konton på någon annans telefon rör inte oss
  return e.vakta === undefined ? e.grupp === 'ronny' : e.vakta;
}
function apparNya_() { var l = apparLage_(); return Object.keys(l).reduce(function (s, id) { return s + (l[id].nya && apparVakta_(id) ? l[id].nya : 0); }, 0); }

function apparFil_() { var it = dataFolder_('').getFilesByName(APPAR_FIL_); return it.hasNext() ? it.next() : null; }
function apparLas_() { return driveJson_(apparFil_()); }
function apparAndra_(id, fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var alla = apparLas_(), e = alla[id] || null, lage = apparLage_(), godkanda = hjalpLas_('HJALP_ENHETER', {});
    alla[id] = e = fn(e);
    // En enhet som kopplats från ska inte fortsätta varna
    Object.keys(alla).forEach(function (k) { if (!godkanda[k.split('.')[0]]) { delete alla[k]; delete lage[k]; } });
    lage[id] = { d: e.d, nya: e.appar.filter(function (a) { return apparNy_(e, a); }).length };
    var text = JSON.stringify(alla), f = apparFil_();
    if (f) f.setContent(text); else dataFolder_('').createFile(APPAR_FIL_, text, 'application/json');
    PropertiesService.getScriptProperties().setProperty('APPAR_LAGE', JSON.stringify(lage));
    return e;
  } finally { lock.releaseLock(); }
}

/** Ny: inte godkänd, eller har fått en rätt som den inte hade när den godkändes. */
function apparNy_(e, a) {
  if (APPAR_VARA_.indexOf(a.p) >= 0) return false;
  var ok = e.ok[a.p];
  return !ok || a.r.some(function (r) { return ok.indexOf(r) < 0; });
}

/** Till appen (fjarrhjalp_): avtrycket av listan som hubben har. */
function apparHar_(id, lage) { return (lage[id] || {}).d || ''; }
function apparHarAndra_(id, lage) {
  var ut = {};
  Object.keys(lage).forEach(function (k) { if (k.indexOf(id + '.') === 0) ut[k.split('.')[1]] = lage[k].d; });
  return ut;
}
/** Listorna från enhetens andra konton. */
function apparTaAndra_(id, listor) {
  if (Array.isArray(listor)) listor.slice(0, 4).forEach(function (x) {
    var k = Number(x && x.konto);
    if (k > 0 && k < 1000 && k % 1 === 0) apparTa_(id + '.' + k, x);
  });
}

/** Listan från appen. */
function apparTa_(id, x) {
  var d = String(x.d || ''), sett = {};
  if (!/^[0-9a-f]{16}$/.test(d) || !Array.isArray(x.appar) || x.appar.length > APPAR_MAX_) return;
  var appar = x.appar.map(function (a) {
    return { p: String(a.p || ''), n: hjalpText_(a.n, 60), t: Number(a.t) || 0, v: hjalpText_(a.v, 80), r: APPAR_RATT_.filter(function (r) { return (a.r || []).indexOf(r) >= 0; }) };
  }).filter(function (a) { return /^[A-Za-z][\w.]{2,150}$/.test(a.p) && !sett[a.p] && (sett[a.p] = true); });
  var fore = 0, vakta = apparVakta_(id), e = apparAndra_(id, function (g) {
    var ny = { d: d, tid: Date.now(), appar: appar, ok: {}, borta: [] };
    if (x.namn) ny.namn = hjalpText_(x.namn, 40);
    if (!g || !vakta) appar.forEach(function (a) { ny.ok[a.p] = a.r; });
    if (!g) return ny;
    fore = g.appar.filter(function (a) { return apparNy_(g, a); }).length;
    // En borttagen app som kommer tillbaka ska varna igen
    if (vakta) appar.forEach(function (a) { if (g.ok[a.p]) ny.ok[a.p] = g.ok[a.p]; });
    ny.borta = g.appar.filter(function (a) { return !sett[a.p]; }).map(function (a) { return { p: a.p, n: a.n, v: a.v, tid: Date.now() }; })
      .concat(g.borta.filter(function (b) { return !sett[b.p]; })).slice(0, 20);
    return ny;
  });
  var nya = e.appar.filter(function (a) { return apparNy_(e, a); }).length;
  if (nya > fore) logJob_('ronnyappar', 'VARNING', (nya - fore) + ' att se över på ' + id);   // namnen står bara i hubben
}

/** Till webben. */
function apparVy_(id, alla, logg) {
  var e = (alla || apparLas_())[id], vakta = apparVakta_(id), konto = Number(id.split('.')[1]) || 0;
  if (!e) return { konto: konto, tid: 0, vakta: vakta, appar: [], borta: [], logg: [] };
  return { konto: konto, namn: e.namn || '', vakta: vakta, tid: e.tid, borta: e.borta, logg: borttagVy_(id, e, logg || borttagLas_()), appar: e.appar.map(function (a) {
    return { p: a.p, n: a.n, t: a.t, v: a.v, r: a.r, ny: vakta && apparNy_(e, a), vara: APPAR_VARA_.indexOf(a.p) >= 0 };
  }).sort(function (a, b) { return b.ny - a.ny || b.t - a.t; }) };
}

function apiAppar_(gor, id, params) {
  if ((hjalpLas_('HJALP_ENHETER', {})[id] || {}).status !== 'godkand') throw httpError_(404, 'Enheten är inte godkänd');
  if (gor === 'apparOk') {
    var vilka = [].concat(params.paket || []).map(String);
    var nyckel = Number(params.konto) > 0 ? id + '.' + Number(params.konto) : id;
    if (!apparLas_()[nyckel]) throw httpError_(404, 'Ingen applista än');
    apparAndra_(nyckel, function (e) { e.appar.forEach(function (a) { if (vilka.indexOf(a.p) >= 0) e.ok[a.p] = a.r; }); return e; });
  }
  if (gor === 'apparVakta') {
    hjalpAndra_('HJALP_ENHETER', {}, function (alla) { alla[id].vakta = params.pa === true; });
    // Det som redan finns när bevakningen slås på räknas som känt
    if (params.pa === true && apparLas_()[id]) apparAndra_(id, function (e) { e.appar.forEach(function (a) { e.ok[a.p] = a.r; }); return e; });
  }
  var fil = apparLas_(), logg = borttagLas_();
  return { applista: { id: id, listor: [apparVy_(id, fil, logg)].concat(Object.keys(fil).filter(function (k) { return k.indexOf(id + '.') === 0; }).sort().map(function (k) { return apparVy_(k, fil, logg); })) } };
}

/* ---------- Loggen över appar som tagits bort via Fjärrhjälp (Niklas 2026-12-27: ifall man tar bort något felaktigt) ----------
 * Skrivs innan uppdraget läggs i kön, så att inget tas bort utan att stå här, och får resultatet när enheten svarar. Raderna ligger kvar
 * även om appen installeras igen eller enheten kopplas från. data/borttagna-appar.json i Drive, nyast först:
 * { rader: [{ id, konto, enhet, p, n, v, t: när appen kom, nr: uppdraget, tid, till: uppdraget gäller till, s, klar, text }] }
 * s: '' = inget svar än, borta, redan (fanns inte), kvar (gick inte), oklart (svaret säger inget om just den appen).
 */
var BORTTAG_FIL_ = 'borttagna-appar.json', BORTTAG_MAX_ = 500;

function borttagFil_() { var it = dataFolder_('').getFilesByName(BORTTAG_FIL_); return it.hasNext() ? it.next() : null; }
function borttagLas_() { return driveJson_(borttagFil_()).rader || []; }
function borttagAndra_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var f = borttagFil_(), rader = fn(driveJson_(f).rader || []);
    if (!rader) return;
    var text = JSON.stringify({ rader: rader.slice(0, BORTTAG_MAX_) });
    if (f) f.setContent(text); else dataFolder_('').createFile(BORTTAG_FIL_, text, 'application/json');
  } finally { lock.releaseLock(); }
}

/** Uppdraget o är på väg till enheten e. */
function borttagSkickas_(id, e, o) {
  var a = o.a || {}, konto = Number(a.konto) || 0, kanda = {}, nu = Date.now();
  ((apparLas_()[konto ? id + '.' + konto : id] || {}).appar || []).forEach(function (x) { kanda[x.p] = x; });
  var nya = (Array.isArray(a.paket) ? a.paket : []).slice(0, 50).map(String).filter(function (p) { return /^[A-Za-z][\w.]{2,150}$/.test(p); }).map(function (p) {
    var x = kanda[p] || {};
    return { id: id, konto: konto, enhet: e.namn || e.modell || '', p: p, n: x.n || p, v: x.v || '', t: x.t || 0, nr: o.n, tid: nu, till: o.t, s: '' };
  });
  if (nya.length) borttagAndra_(function (rader) { return nya.concat(rader); });
}

/** Enhetens svar, en rad per app: "Namn är borttagen.", "Namn gick inte att ta bort: …" eller att den redan var borta (Appar.java). */
function borttagSvar_(id, nr, svar) {
  var text = String(svar.text || '').split('\n').map(function (r) { return hjalpText_(r, 300); });
  borttagAndra_(function (rader) {
    var mina = rader.filter(function (r) { return r.id === id && r.nr === nr && !r.s; });
    if (!mina.length) return null;
    mina.forEach(function (r) {
      var i = -1;
      text.some(function (t, j) { if (t.indexOf(r.n + ' ') === 0 || t.indexOf(r.p + ' ') === 0) i = j; return i >= 0; });
      var t = i < 0 ? '' : text.splice(i, 1)[0];   // två appar kan heta lika
      r.s = / är borttagen\.$/.test(t) ? 'borta' : / redan borta/.test(t) ? 'redan' : / gick inte att ta bort/.test(t) ? 'kvar' : 'oklart';
      r.klar = Date.now();
      if (r.s === 'kvar') r.text = 'Orsak: ' + (t.split(' gick inte att ta bort: ')[1] || 'okänd'); else if (r.s === 'oklart') r.text = text.join(' ').trim().slice(0, 300);
    });
    return rader;
  });
}

/** Raderna för en lista. Kom inget svar avgör listan från enheten om appen är borta. En enhet som kopplats om har nytt id men samma namn. */
function borttagVy_(nyckel, e, rader) {
  var d = nyckel.split('.'), konto = Number(d[1]) || 0, alla = hjalpLas_('HJALP_ENHETER', {}), jag = alla[d[0]] || {}, finns = {}, nu = Date.now();
  e.appar.forEach(function (a) { finns[a.p] = true; });
  return rader.filter(function (r) { return r.konto === konto && (r.id === d[0] || !alla[r.id] && r.enhet === (jag.namn || jag.modell)); }).map(function (r) {
    var s = r.s, farsk = e.tid >= (r.klar || r.tid);   // listan kom efter försöket
    if (!s || s === 'oklart') s = farsk && !finns[r.p] ? 'borta' : !s && nu < r.till ? 'vantar' : finns[r.p] ? 'kvar' : 'oklart';
    return { p: r.p, n: r.n, v: r.v, t: r.t, tid: r.tid, s: s, text: s === 'kvar' || s === 'oklart' ? r.text || '' : '', igen: s === 'borta' && farsk && !!finns[r.p] };
  });
}
