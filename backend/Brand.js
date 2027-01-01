/**
 * Brandlarm som notis i Savidden-appen (Niklas 2026-12-27, för både honom och Jessi). Ett komplement till brandvarnarna, aldrig en ersättning.
 *
 * Kedjan: varnaren -> Smart Life -> hubben läser enheterna -> Googles push (Firebase Cloud Messaging, hög prioritet) -> appen, även när telefonen vilar.
 * Triggern jobRegler läser enheterna varje minut så länge någon telefon har brandlarmet på. Dessutom kollas varje färsk enhetslista
 * som hubben ändå hämtar (webben, launcherna), eftersom brandKolla_ ropas från nedisDevices_.
 *
 * Script Properties:
 *   FIREBASE_NYCKEL   tjänstkontots JSON-fil, hemlig. Sätts under Inställningar, Nycklar.
 *   FIREBASE_APP      google-services.json. Inte hemlig, appen får värdena härifrån så att APK:n inte behöver bytas.
 *   BRAND_TELEFONER   { appens id: { u: användare, s: inloggningen, f: push-adress, el: 1 när ägaren även vill ha notisen från Elvakt.js } }
 *   BRAND_LAGE        { larm: { varnare: { t, n: namn, ok: [telefoner som fått det] } }, prov: { telefon: tid }, tyst, tystSagt }
 */
var BRAND_MAX_ = 8, BRAND_TYST_MS_ = 3600000, BRAND_FORSOK_MS_ = 3600000;

function brandLas_(nyckel) { try { return JSON.parse(prop_(nyckel) || '{}') || {}; } catch (e) { return {}; } }
/** Telefonerna som ska larmas. En borttagen användares telefoner räknas inte. */
function brandTelefoner_() {
  var alla = brandLas_('BRAND_TELEFONER'), finns = {};
  Object.keys(alla).forEach(function (id) {
    var u = alla[id].u;
    if (finns[u] === undefined) finns[u] = !!prop_('HUB_HASH_' + u);
    if (!finns[u]) delete alla[id];
  });
  return alla;
}
function brandPa_() { return prop_('BRAND_TELEFONER').length > 2; }

/** Läser, ändrar och sparar läget. Hela ändringen görs under lås, så att två körningar inte skriver över varandra. */
function brandAndra_(nyckel, fn) { return hjalpAndra_(nyckel, {}, fn); }

/* ---------- Från appen ---------- */

/** Det appen behöver för att kunna ta emot push, eller null när Firebase inte är inställt. */
function brandKonfig_() {
  try {
    var g = JSON.parse(prop_('FIREBASE_APP') || 'null');
    if (!g || !prop_('FIREBASE_NYCKEL')) return null;
    var c = g.client.filter(function (k) { return k.client_info.android_client_info.package_name === SAVIDDEN_APP_; })[0];
    return { projekt: g.project_info.project_id, avsandare: g.project_info.project_number, app: c.client_info.mobilesdk_app_id, nyckel: c.api_key[0].current_key };
  } catch (e) { return null; }
}

/** Appen anmäler sig när valet ändras och därefter vid varje vanlig koll, så att en tappad anmälan rättar sig själv. params: { id, pa, f, prov, el } */
function apiBrand_(params, session) {
  var id = String(params.id || ''), f = String(params.f || '');
  if (!/^[0-9a-f]{32}$/.test(id)) throw httpError_(400, 'Ogiltig telefon');
  if (params.pa === true && f) {
    if (!/^[\w:.-]{60,400}$/.test(f)) throw httpError_(400, 'Ogiltig push-adress');
    var har = brandLas_('BRAND_TELEFONER'), jag = har[id], el = params.el === true && session.user === hubOwner_() ? 1 : 0, forsta = !Object.keys(har).length;
    if (!jag || jag.f !== f || jag.u !== session.user || jag.s !== session.key || (jag.el || 0) !== el) {
      brandAndra_('BRAND_TELEFONER', function (alla) {
        if (!alla[id] && Object.keys(alla).length >= BRAND_MAX_) throw httpError_(429, 'För många telefoner har brandlarmet på');
        Object.keys(alla).forEach(function (k) { if (alla[k].f === f) delete alla[k]; });
        alla[id] = { u: session.user, s: session.key, f: f };
        if (el) alla[id].el = 1;
      });
      if (!jag) logJob_('brand', 'OK', 'brandlarm på i en telefon (' + session.user + ')');
    }
    if (forsta) reglerSchema_();
  } else if (params.pa === false) brandTaBort_(function (t, k) { return k === id; });
  if (params.prov === true) {
    if (!brandLas_('BRAND_TELEFONER')[id]) throw httpError_(400, 'Slå på brandlarmet först');
    brandAndra_('BRAND_LAGE', function (l) { l.prov = l.prov || {}; l.prov[id] = Date.now(); });
  }
  return brandVy_(session);
}

/** Läget som appen visar, och pågående larm som reserv om en push skulle ha kommit bort. */
function brandVy_(session) {
  var l = brandLas_('BRAND_LAGE'), larm = l.larm || {}, el = session.user === hubOwner_() ? elvaktLage_().lage : null;
  return {
    konfig: brandKonfig_(), senast: Number(cacheText_('brand:last')) || 0, antal: Number(cacheText_('brand:antal')) || 0,
    larm: Object.keys(larm).map(function (id) { return { id: id, t: larm[id].t, namn: larm[id].n }; }),
    el: el ? elvaktNotis_(el) : null
  };
}

/** Tar bort telefoner: valet stängt av, utloggning eller en adress som inte finns längre. */
function brandTaBort_(vilka) {
  var alla = brandLas_('BRAND_TELEFONER'), bort = Object.keys(alla).filter(function (k) { return vilka(alla[k], k); });
  if (!bort.length) return;
  var kvar = brandAndra_('BRAND_TELEFONER', function (a) { bort.forEach(function (k) { delete a[k]; }); return Object.keys(a).length; });
  logJob_('brand', 'OK', 'brandlarm av i ' + bort.length + ' telefon' + (bort.length > 1 ? 'er' : ''));
  if (!kvar) reglerSchema_();
}

/* ---------- Kollen ---------- */

/** Ropas med varje färsk enhetslista. Får aldrig stoppa den som hämtade listan. */
function brandKolla_(enheter) {
  if (!brandPa_()) return;
  try { brandKollaNu_(enheter); }
  catch (e) { console.error('Brandlarm: ' + e.message); }
}

function brandKollaNu_(enheter) {
  var nu = Date.now(), varnare = enheter.filter(reglerArBrand_), larmar = varnare.filter(reglerBrandLarm_), cache = CacheService.getScriptCache();
  cache.putAll({ 'brand:last': String(nu), 'brand:antal': String(varnare.length) }, 21600);
  var l = brandLas_('BRAND_LAGE'), fore = l.larm || {}, prov = l.prov || {};
  if (!larmar.length && !Object.keys(fore).length && !Object.keys(prov).length && !l.tyst) return;

  var telefoner = brandTelefoner_(), alla = Object.keys(telefoner), ut = [], pagar = {}, over = [];
  larmar.forEach(function (d) {
    // Samma larm: skicka bara till dem som inte fått det. Nya försök i en timme.
    var a = fore[d.id] || { t: nu, n: d.name, ok: [] };
    pagar[d.id] = a;
    if (nu - a.t > BRAND_FORSOK_MS_) return;
    alla.forEach(function (tel) { if (a.ok.indexOf(tel) === -1) ut.push({ tel: tel, larm: d.id, data: { typ: 'brand', id: d.id, namn: a.n, t: a.t } }); });
  });
  Object.keys(fore).forEach(function (id) {
    // En varnare som försvunnit ur listan kan ha brunnit upp: då är larmet inte över
    if (pagar[id]) return;
    if (!varnare.some(function (d) { return d.id === id; }) && nu - fore[id].t < 24 * 3600000) { pagar[id] = fore[id]; return; }
    over.push(id);
    fore[id].ok.forEach(function (tel) { if (telefoner[tel]) ut.push({ tel: tel, data: { typ: 'over', id: id, namn: fore[id].n, t: nu } }); });
  });
  Object.keys(prov).forEach(function (tel) { if (telefoner[tel] && nu - prov[tel] < 600000) ut.push({ tel: tel, prov: true, data: { typ: 'prov', id: 'prov', namn: '', t: prov[tel] } }); });
  if (l.tystSagt) alla.forEach(function (tel) { ut.push({ tel: tel, data: { typ: 'kontakt', id: 'kontakt', namn: '', t: nu } }); });

  var gick = brandSkicka_(ut, telefoner);
  brandAndra_('BRAND_LAGE', function (s) {
    var nyss = s.larm || {}, nya = {};
    Object.keys(pagar).forEach(function (id) {
      var a = nyss[id] || pagar[id];
      ut.forEach(function (m, i) { if (m.larm === id && gick[i] && a.ok.indexOf(m.tel) === -1) a.ok.push(m.tel); });
      nya[id] = a;
    });
    // Ett larm som en annan körning just har sett ska inte försvinna
    Object.keys(nyss).forEach(function (id) { if (!nya[id] && over.indexOf(id) === -1) nya[id] = nyss[id]; });
    s.larm = nya;
    Object.keys(s.prov || {}).forEach(function (tel) { if (prov[tel] === s.prov[tel] && ut.some(function (m, i) { return m.prov && m.tel === tel && gick[i]; }) || nu - s.prov[tel] >= 600000) delete s.prov[tel]; });
    delete s.tyst;
    delete s.tystSagt;
  });
  larmar.forEach(function (d) { if (!fore[d.id]) logJob_('brand', 'LARM', d.name + ' larmar, notis till ' + ut.filter(function (m, i) { return m.larm === d.id && gick[i]; }).length + ' av ' + alla.length + ' telefoner'); });
  over.forEach(function (id) { logJob_('brand', 'OK', fore[id].n + ' larmar inte längre'); });
}

/** Triggern kunde inte läsa varnarna. Efter en timme får telefonerna veta det, en gång. */
function brandTyst_(fel) {
  try {
    var nu = Date.now(), l = brandLas_('BRAND_LAGE');
    if (!l.tyst) { brandAndra_('BRAND_LAGE', function (s) { s.tyst = s.tyst || nu; }); return; }
    if (l.tystSagt || nu - l.tyst < BRAND_TYST_MS_) return;
    var telefoner = brandTelefoner_(), ut = Object.keys(telefoner).map(function (tel) { return { tel: tel, data: { typ: 'tyst', id: 'kontakt', namn: '', t: l.tyst } }; });
    if (!brandSkicka_(ut, telefoner).some(Boolean)) return;
    brandAndra_('BRAND_LAGE', function (s) { s.tystSagt = 1; });
    logJob_('brand', 'FEL', 'når inte brandvarnarna sedan ' + fmtTime_(l.tyst) + ': ' + fel);
  } catch (e) { console.error('Brandlarm: ' + e.message); }
}

/** Enhetslistan till triggern: alltid färsk när någon telefon har brandlarmet på, annars null. */
function brandVakt_() {
  if (!brandPa_()) return null;
  try {
    CacheService.getScriptCache().remove('nedis:devices');
    return nedisDevices_();
  } catch (e) { brandTyst_(e.message); return null; }
}

/* ---------- Push ---------- */

/** Tjänstkontots tillfälliga nyckel, sparad i 50 minuter. */
function brandToken_(k) {
  var cache = CacheService.getScriptCache(), har = cache.get('brand:token');
  if (har) return har;
  var nu = Math.floor(Date.now() / 1000), b64 = function (v) { return Utilities.base64EncodeWebSafe(v).replace(/=+$/, ''); };
  var del = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64(JSON.stringify({
    iss: k.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: nu, exp: nu + 3600 }));
  var svar = fetchJson_('https://oauth2.googleapis.com/token', { method: 'post', payload: {
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: del + '.' + b64(Utilities.computeRsaSha256Signature(del, k.private_key)) } }, 'Firebase');
  cache.put('brand:token', svar.access_token, 3000);
  return svar.access_token;
}

/** Skickar till Google (lugn = får vänta tills telefonen ändå vaknar). Returnerar vilka som togs emot. En adress som inte finns längre tas bort, resten försöker nästa minut igen. */
function brandSkicka_(ut, telefoner) {
  if (!ut.length) return [];
  var gick = ut.map(function () { return false; }), doda = [];
  try {
    var k = JSON.parse(prop_('FIREBASE_NYCKEL', true)), token = brandToken_(k);
    UrlFetchApp.fetchAll(ut.map(function (m) {
      var data = {};
      Object.keys(m.data).forEach(function (n) { data[n] = String(m.data[n]); });
      return {
        url: 'https://fcm.googleapis.com/v1/projects/' + encodeURIComponent(k.project_id) + '/messages:send', method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: { Authorization: 'Bearer ' + token },
        payload: JSON.stringify({ message: { token: telefoner[m.tel].f, data: data, android: { priority: m.lugn ? 'NORMAL' : 'HIGH', ttl: m.prov ? '600s' : '3600s' } } })
      };
    })).forEach(function (r, i) {
      var kod = r.getResponseCode();
      gick[i] = kod === 200;
      if (gick[i]) return;
      if (kod === 401) CacheService.getScriptCache().remove('brand:token');
      if (kod === 404 && /UNREGISTERED/.test(r.getContentText())) doda.push(ut[i].tel);
      else brandFel_('push svarade ' + kod);
    });
  } catch (e) { brandFel_(e.message); }
  if (doda.length) brandTaBort_(function (t, id) { return doda.indexOf(id) !== -1 && t.f === telefoner[id].f; });
  return gick;
}

function brandFel_(text) {
  var cache = CacheService.getScriptCache();
  if (cache.get('brand:fel')) return;
  cache.put('brand:fel', '1', 600);
  logJob_('brand', 'FEL', text);
}
