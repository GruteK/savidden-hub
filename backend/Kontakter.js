/**
 * Niklas egna Google-kontakter på hubben (Niklas 2027-01-01, web/kontakter.js). Telefonen får ändringarna genom Googles vanliga synk.
 *
 * Bara ägaren, och det kontrolleras här för varje anrop. Det som visas hämtas från Google varje gång. Kontakterna loggas aldrig och följer inte
 * med i launcher-feeden. Utanför Google finns de bara i data/kontakter/ i ägarens Drive:
 *  - andringar.json: det som fanns innan, för Ångra (KONTAKT_DAGAR_ dagar), och papperskorgen (tills Niklas tömmer den, 2027-01-01).
 *  - kopia.json och bild-*.txt: en kopia av alla kontakter en gång per dygn, så att även det som tas bort i telefonen går att få tillbaka (kontaktKoll_).
 *
 * Behörigheten är en egen Google-koppling (OAuth) som bara gäller kontakter. Den ligger medvetet INTE i appsscript.json: en ny rättighet där
 * stoppar hela hubben, även självuppdateringen, tills den är godkänd. Kopplingen går att ta bort här eller i Google-kontot utan att något annat märker det.
 *
 * Script Properties: GOOGLE_KONTAKT_ID och GOOGLE_KONTAKT_HEMLIG (OAuth-klienten, sätts på sidan), KONTAKT_GOOGLE { r: förnyelsenyckel, e: kontots adress, t, fel },
 * KONTAKT_KOPIA { koll: senaste jämförelsen, t: kopian, antal, stopp }.
 */
var KONTAKT_API_ = 'https://people.googleapis.com/v1/', KONTAKT_SIDA_ = 'https://grutek.github.io/savidden-hub/';
var KONTAKT_RATT_ = 'https://www.googleapis.com/auth/contacts';
var KONTAKT_DAGAR_ = 30, KONTAKT_LOGG_MAX_ = 200, KONTAKT_STJARNA_ = 'contactGroups/starred', KONTAKT_MINA_ = 'contactGroups/myContacts';
/** Det som visas och går att ändra. */
var KONTAKT_FALT_ = ['names', 'nicknames', 'phoneNumbers', 'emailAddresses', 'addresses', 'organizations', 'birthdays', 'urls', 'biographies', 'memberships'];
/** Det som dessutom sparas innan en kontakt tas bort, så att den går att skapa igen. */
var KONTAKT_OVRIGT_ = ['calendarUrls', 'clientData', 'events', 'externalIds', 'genders', 'imClients', 'interests', 'locales', 'locations', 'miscKeywords', 'occupations', 'relations', 'sipAddresses', 'userDefined'];
/** Delarna i kontaktVy_ och Googles fält för dem. */
var KONTAKT_DELAR_ = { namn: 'names', smek: 'nicknames', tel: 'phoneNumbers', mejl: 'emailAddresses', adr: 'addresses', jobb: 'organizations', fodd: 'birthdays', lank: 'urls', ant: 'biographies', stj: 'memberships' };

/** Action "hubbKontakter". params.gor: lage | start | klar | franka | las | en | spara | bort | logg | angra | koll | rensa | listor | placera. */
function apiHubbKontakter_(params, session) {
  requireOwner_(session);
  var gor = String(params.gor || '');
  if (gor === 'lage') return kontaktLage_();
  if (gor === 'start') return kontaktStart_(session);
  if (gor === 'klar') return kontaktKlar_(params, session);
  if (gor === 'franka') return kontaktFranka_(session);
  if (gor === 'las') return { kontakter: kontaktAlla_(), konto: kontaktKoppling_().e || '', listor: kontaktListorForsok_() };
  if (gor === 'listor') return { listor: kontaktListor_() };
  if (gor === 'placera') return { listor: kontaktListorAndra_('', params.andrat) };
  if (gor === 'en') return { kontakt: kontaktVy_(kontaktHamta_(params.id)) };
  if (gor === 'logg') return kontaktLoggSvar_();
  // En ändring i taget: Google vill ha dem i följd, och loggen ska inte skrivas av två samtidigt
  var lock = LockService.getUserLock(), svar;
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    if (gor === 'spara') return params.id ? kontaktAndra_(params) : kontaktNy_(params);
    if (gor === 'bort') return kontaktBort_(params);
    if (gor === 'angra') svar = kontaktAngra_(params);
    if (gor === 'koll') return kontaktKoll_({ anda: !!params.anda });
    if (gor === 'rensa') return kontaktRensa_(params);
  } finally { lock.releaseLock(); }
  if (svar) return kontaktListorFlytta_(svar);   // efter låset, listorna har samma
  throw httpError_(400, 'Okänd åtgärd för kontakterna');
}

/* ---------- Kopplingen till Google ---------- */
function kontaktKoppling_() { return hjalpLas_('KONTAKT_GOOGLE', {}); }
function kontaktKopplingSpara_(k) {
  var p = PropertiesService.getScriptProperties();
  if (k) p.setProperty('KONTAKT_GOOGLE', JSON.stringify(k)); else p.deleteProperty('KONTAKT_GOOGLE');
  CacheService.getScriptCache().remove('kontakt:token');
}

function kontaktLage_() {
  var k = kontaktKoppling_(), ut = { klient: !!(prop_('GOOGLE_KONTAKT_ID') && prop_('GOOGLE_KONTAKT_HEMLIG')), kopplad: !!k.r && !k.fel, konto: k.e || '', fel: k.fel || '', sida: KONTAKT_SIDA_ };
  if (!ut.kopplad) ut.projekt = kontaktProjekt_();
  return ut;
}

/** Numret på Google-projektet som skriptet redan använder, så att länkarna i vägledningen öppnar rätt projekt. Tomt om det inte går att få fram. */
function kontaktProjekt_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('kontakt:projekt');
  if (hit != null) return hit;
  var nr = '';
  try {
    var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo', { method: 'post', payload: { access_token: ScriptApp.getOAuthToken() }, muteHttpExceptions: true });
    nr = (/^(\d+)-/.exec(JSON.parse(res.getContentText()).azp || '') || [])[1] || '';
  } catch (e) { /* länkarna fungerar ändå */ }
  cache.put('kontakt:projekt', nr, 21600);
  return nr;
}

/** Adressen till Googles godkännande. Koden som kommer tillbaka gäller bara ihop med state, en gång, för samma inloggning och i tio minuter. */
function kontaktStart_(session) {
  if (!kontaktLage_().klient) throw httpError_(400, 'Klient-id och klienthemlighet saknas');
  var state = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('kontakt:state', sha256Hex_(state + '|' + session.key), 600);
  var q = {
    client_id: prop_('GOOGLE_KONTAKT_ID'), redirect_uri: KONTAKT_SIDA_, response_type: 'code', scope: 'openid email ' + KONTAKT_RATT_,
    access_type: 'offline', prompt: 'consent', state: state
  };
  if (kontaktKoppling_().e) q.login_hint = kontaktKoppling_().e;
  return { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + Object.keys(q).map(function (k) { return k + '=' + encodeURIComponent(q[k]); }).join('&') };
}

function kontaktKlar_(params, session) {
  var cache = CacheService.getScriptCache(), vantat = cache.get('kontakt:state');
  cache.remove('kontakt:state');
  if (!vantat || !constantTimeEquals_(vantat, sha256Hex_(String(params.state || '') + '|' + session.key))) throw httpError_(400, 'Godkännandet hann bli för gammalt. Tryck på Koppla igen.');
  var svar = kontaktTokenAnrop_({ grant_type: 'authorization_code', code: String(params.kod || ''), redirect_uri: KONTAKT_SIDA_ });
  if (!svar.ok) throw httpError_(502, 'Google godtog inte kopplingen (' + svar.fel + '). Kontrollera klient-id och hemlighet, och försök igen.');
  if (String(svar.d.scope || '').split(' ').indexOf(KONTAKT_RATT_) < 0) throw httpError_(400, 'Rutan för kontakter var inte ikryssad hos Google. Koppla igen och kryssa i den.');
  if (!svar.d.refresh_token) throw httpError_(502, 'Google lämnade ingen varaktig nyckel. Koppla igen.');
  var adress = '';
  try { adress = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(svar.d.id_token.split('.')[1])).getDataAsString('UTF-8')).email || ''; } catch (e) { /* visas bara */ }
  kontaktKopplingSpara_({ r: svar.d.refresh_token, e: adress, t: Date.now() });
  cache.put('kontakt:token', svar.d.access_token, Math.max(60, (svar.d.expires_in || 3600) - 180));
  logJob_('admin', 'ÄNDRING', session.user + ': kopplade Google-kontakterna');
  return kontaktLage_();
}

function kontaktFranka_(session) {
  var k = kontaktKoppling_();
  // Nyckeln dras in hos Google också. Går det inte glöms den här i alla fall.
  if (k.r) try { UrlFetchApp.fetch('https://oauth2.googleapis.com/revoke', { method: 'post', payload: { token: k.r }, muteHttpExceptions: true }); } catch (e) { /* glöms nedan */ }
  kontaktKopplingSpara_(null);
  logJob_('admin', 'ÄNDRING', session.user + ': kopplade från Google-kontakterna');
  return kontaktLage_();
}

function kontaktTokenAnrop_(falt) {
  falt.client_id = prop_('GOOGLE_KONTAKT_ID'); falt.client_secret = prop_('GOOGLE_KONTAKT_HEMLIG');
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', { method: 'post', payload: falt, muteHttpExceptions: true }), d = {};
  try { d = JSON.parse(res.getContentText()); } catch (e) { /* inte JSON */ }
  return { ok: res.getResponseCode() === 200 && !!d.access_token, fel: String(d.error || res.getResponseCode()).slice(0, 60), d: d };
}

function kontaktToken_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('kontakt:token');
  if (hit) return hit;
  var k = kontaktKoppling_();
  if (!k.r || k.fel) throw httpError_(409, 'Kontakterna är inte kopplade till Google');
  var svar = kontaktTokenAnrop_({ grant_type: 'refresh_token', refresh_token: k.r });
  if (!svar.ok) {
    if (svar.fel === 'invalid_grant') { k.fel = 'Google har avslutat kopplingen. Koppla igen.'; kontaktKopplingSpara_(k); throw httpError_(409, k.fel); }
    throw httpError_(502, 'Google lämnade ingen nyckel till kontakterna (' + svar.fel + ')');
  }
  cache.put('kontakt:token', svar.d.access_token, Math.max(60, (svar.d.expires_in || 3600) - 180));
  return svar.d.access_token;
}

/** Ett anrop till Googles People API. Felet bär Googles orsak i .orsak, aldrig innehållet i kontakten. */
function kontaktAnrop_(metod, vag, kropp, igen) {
  var opts = { method: metod, headers: { Authorization: 'Bearer ' + kontaktToken_() }, muteHttpExceptions: true };
  if (kropp) { opts.contentType = 'application/json'; opts.payload = JSON.stringify(kropp); }
  var res = UrlFetchApp.fetch(KONTAKT_API_ + vag, opts), kod = res.getResponseCode(), d = {};
  try { d = JSON.parse(res.getContentText('UTF-8') || '{}'); } catch (e) { /* inte JSON */ }
  if (kod >= 200 && kod < 300) return d;
  if (kod === 401 && !igen) { CacheService.getScriptCache().remove('kontakt:token'); return kontaktAnrop_(metod, vag, kropp, true); }
  var f = d.error || {}, text = JSON.stringify(f), fel;
  if (kod === 403 && /SERVICE_DISABLED|has not been used|accessNotConfigured/.test(text)) fel = httpError_(502, 'People API är inte påslaget i Google-projektet än. Slå på det, vänta ett par minuter och försök igen.');
  else if (kod === 404) fel = httpError_(404, 'Kontakten finns inte längre hos Google');
  else if (kod === 429) fel = httpError_(503, 'Google vill ha en paus. Försök igen om en minut.');
  else fel = httpError_(502, 'Google svarade ' + kod + ' för kontakterna');
  fel.orsak = f.status || ''; fel.kod = kod;
  return (function () { throw fel; })();
}

/* ---------- Läsa ---------- */
function kontaktFraga_(extra) { return 'personFields=' + KONTAKT_FALT_.concat(['photos', 'metadata'], extra || []).join(',') + '&sources=READ_SOURCE_TYPE_CONTACT'; }

function kontaktAlla_() { return kontaktPersoner_().map(kontaktVy_); }
function kontaktPersoner_(extra) {
  var ut = [], sida = '', varv = 0;
  do {
    if (++varv > 20) throw httpError_(502, 'Google lämnade aldrig hela listan med kontakter');
    var d = kontaktAnrop_('get', 'people/me/connections?pageSize=1000&' + kontaktFraga_(extra) + (sida ? '&pageToken=' + encodeURIComponent(sida) : ''));
    ut = ut.concat((d.connections || []).filter(kontaktKalla_));
    sida = d.nextPageToken;
  } while (sida);
  return ut;
}

function kontaktRn_(id) {
  if (!/^c\d{1,30}$/.test(String(id || ''))) throw httpError_(400, 'Ogiltig kontakt');
  return 'people/' + id;
}
function kontaktHamta_(id, allt) {
  var p = kontaktAnrop_('get', kontaktRn_(id) + '?' + kontaktFraga_(allt ? KONTAKT_OVRIGT_ : []));
  if (!kontaktKalla_(p)) throw httpError_(404, 'Kontakten finns inte längre hos Google');
  return p;
}
/** Källan CONTACT: id och etag för just kontakten. */
function kontaktKalla_(p) { return ((p.metadata && p.metadata.sources) || []).filter(function (s) { return s.type === 'CONTACT'; })[0] || null; }

/** Det webben visar. i = platsen i Googles lista, så att etiketter och annat som inte visas kan behållas när raden ändras. */
function kontaktVy_(p) {
  function lista(falt, fn) { return (p[falt] || []).map(function (x, i) { var o = fn(x); o.i = i; o.t = x.type || ''; return o; }); }
  var n = (p.names || [])[0] || {}, o = (p.organizations || [])[0] || {}, f = (p.birthdays || [])[0] || {}, bild = (p.photos || []).filter(function (x) { return !x.default && x.url; })[0];
  return {
    id: String(p.resourceName).slice(7), h: kontaktHex_((kontaktKalla_(p) || {}).id), e: (kontaktKalla_(p) || {}).etag || '',
    namn: { f: n.givenName || '', m: n.middleName || '', e: n.familyName || '' }, smek: ((p.nicknames || [])[0] || {}).value || '',
    tel: lista('phoneNumbers', function (x) { return { v: x.value || '' }; }), mejl: lista('emailAddresses', function (x) { return { v: x.value || '' }; }),
    adr: lista('addresses', function (x) { return { g: x.streetAddress || (x.postalCode || x.city ? '' : x.formattedValue || ''), p: x.postalCode || '', o: x.city || '', l: x.country || '' }; }),
    jobb: { f: o.name || '', b: o.title || '' }, fodd: f.date && f.date.month && f.date.day ? [f.date.year || 0, f.date.month, f.date.day].join('-') : '',
    lank: lista('urls', function (x) { return { v: x.value || '' }; }), ant: ((p.biographies || [])[0] || {}).value || '',
    stj: kontaktGrupper_(p).indexOf(KONTAKT_STJARNA_) >= 0, bild: bild ? bild.url : ''
  };
}
function kontaktGrupper_(p) {
  return (p.memberships || []).map(function (m) { return m.contactGroupMembership && m.contactGroupMembership.contactGroupResourceName; }).filter(Boolean);
}
function kontaktMed_(g) { return { contactGroupMembership: { contactGroupResourceName: g } }; }

/* ---------- Ändra ---------- */
/** För lång text avvisas i stället för att kortas, så att inget försvinner utan att det märks. */
function kontaktText_(v, max) {
  var t = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  if (t.length > max) throw httpError_(400, 'Texten är för lång: ' + t.slice(0, 30) + '…');
  return t;
}
function kontaktTvatta_(k) {
  k = k || {};
  function rader(l, fn) {
    if (l != null && !Array.isArray(l) || l && l.length > 100) throw httpError_(400, 'Ogiltig kontakt');
    return (l || []).map(function (x) {
      var o = fn(x || {});
      o.t = kontaktText_(x.t, 200);
      if (typeof x.i === 'number' && x.i >= 0) o.i = Math.floor(x.i);
      return o;
    }).filter(function (o) { return o.v || o.g || o.p || o.o || o.l; });
  }
  function varde(max) { return function (x) { return { v: kontaktText_(x.v, max) }; }; }
  var n = k.namn || {}, j = k.jobb || {}, fodd = kontaktText_(k.fodd, 12), d = /^(\d{1,4})-(\d{1,2})-(\d{1,2})$/.exec(fodd);
  if (fodd && !(d && +d[2] >= 1 && +d[2] <= 12 && +d[3] >= 1 && +d[3] <= new Date(+d[1] || 2000, +d[2], 0).getDate())) throw httpError_(400, 'Födelsedagen ser inte rätt ut');
  return {
    namn: { f: kontaktText_(n.f, 200), m: kontaktText_(n.m, 200), e: kontaktText_(n.e, 200) }, smek: kontaktText_(k.smek, 200),
    tel: rader(k.tel, varde(200)), mejl: rader(k.mejl, varde(320)), lank: rader(k.lank, varde(2000)),
    adr: rader(k.adr, function (x) { return { g: kontaktText_(x.g, 500), p: kontaktText_(x.p, 40), o: kontaktText_(x.o, 200), l: kontaktText_(x.l, 100) }; }),
    jobb: { f: kontaktText_(j.f, 300), b: kontaktText_(j.b, 300) }, fodd: d ? [+d[1], +d[2], +d[3]].join('-') : '', ant: kontaktText_(k.ant, 45000), stj: !!k.stj
  };
}

/** En del av kontakten som text att jämföra, utan i. */
function kontaktLika_(a, b) {
  function platt(v) { return Array.isArray(v) ? v.map(function (x) { return [x.v, x.g, x.p, x.o, x.l, x.t].map(function (y) { return y || ''; }); }) : v; }
  return JSON.stringify(platt(a)) === JSON.stringify(platt(b));
}

/** Kopia utan det som Google räknar ut själv. */
function kontaktRen_(x) {
  var o = JSON.parse(JSON.stringify(x || {})), forst = o.metadata && o.metadata.sourcePrimary;
  ['metadata', 'formattedType', 'canonicalForm', 'displayName', 'displayNameLastFirst', 'unstructuredName'].forEach(function (k) { delete o[k]; });
  if (forst) o.metadata = { sourcePrimary: true };
  return o;
}

/** Googles fält för de delar som skiljer sig mellan personen p och det önskade k. Allt annat i fälten behålls. */
function kontaktSkillnad_(p, k) {
  var nu = kontaktTvatta_(kontaktVy_(p)), ut = { delar: [], falt: {} };   // blanksteg i kanterna är ingen ändring
  function rader(falt, fn) {
    return function (l) {
      return l.map(function (x) {
        var gammal = (p[falt] || [])[x.i], o = kontaktRen_(gammal);
        fn(o, x, gammal);
        if (x.t) o.type = x.t; else delete o.type;
        return o;
      });
    };
  }
  function varde(o, x) { if (String(o.value || '').trim() !== x.v) o.value = x.v; }
  function forsta(falt, varden, tomt) {
    var l = (p[falt] || []).map(kontaktRen_), o = l[0] || {};
    Object.keys(varden).forEach(function (n) { if (varden[n]) o[n] = varden[n]; else delete o[n]; });
    l[0] = o;
    return tomt(o) ? l.slice(1) : l;
  }
  var bygg = {
    namn: function (v) { return forsta('names', { givenName: v.f, middleName: v.m, familyName: v.e }, function (o) { return !o.givenName && !o.middleName && !o.familyName; }).slice(0, 1); },
    smek: function (v) { return forsta('nicknames', { value: v }, function (o) { return !o.value; }); },
    tel: rader('phoneNumbers', varde), mejl: rader('emailAddresses', varde), lank: rader('urls', varde),
    adr: rader('addresses', function (o, x, gammal) {
      var fore = gammal && kontaktTvatta_({ adr: [kontaktVy_({ resourceName: '', addresses: [gammal] }).adr[0]] }).adr[0];
      if (fore && ['g', 'p', 'o', 'l'].every(function (n) { return fore[n] === x[n]; })) return;
      delete o.formattedValue; delete o.countryCode;
      [['streetAddress', x.g], ['postalCode', x.p], ['city', x.o], ['country', x.l]].forEach(function (y) { if (y[1]) o[y[0]] = y[1]; else delete o[y[0]]; });
    }),
    jobb: function (v) { return forsta('organizations', { name: v.f, title: v.b }, function (o) { return !o.name && !o.title && !o.department; }); },
    fodd: function (v) {
      if (!v) return [];
      var d = v.split('-').map(Number), datum = { month: d[1], day: d[2] };
      if (d[0]) datum.year = d[0];
      return [{ date: datum }];
    },
    ant: function (v) { return v ? [{ value: v, contentType: 'TEXT_PLAIN' }] : []; },
    stj: function (v) {
      var g = kontaktGrupper_(p).filter(function (x) { return x !== KONTAKT_STJARNA_; });
      if (g.indexOf(KONTAKT_MINA_) < 0) g.push(KONTAKT_MINA_);   // Google kräver att kontakten ligger i minst en grupp
      return g.concat(v ? [KONTAKT_STJARNA_] : []).map(kontaktMed_);
    }
  };
  Object.keys(KONTAKT_DELAR_).forEach(function (del) {
    if (kontaktLika_(nu[del], k[del])) return;
    ut.delar.push(del);
    ut.falt[KONTAKT_DELAR_[del]] = bygg[del](k[del]);
  });
  return ut;
}

function kontaktSkriv_(p, falt) {
  var kalla = kontaktKalla_(p), kropp = Object.assign({ resourceName: p.resourceName, etag: p.etag, metadata: { sources: [{ type: 'CONTACT', id: kalla.id, etag: kalla.etag }] } }, falt);
  return kontaktAnrop_('patch', p.resourceName + ':updateContact?updatePersonFields=' + Object.keys(falt).join(',') + '&' + kontaktFraga_(), kropp);
}
/** Google nekar när kontakten hunnit ändras. Då skrivs inget, och webben får kontakten som den är nu. */
function kontaktKrock_(e) { return e && e.kod === 400 && e.orsak === 'FAILED_PRECONDITION'; }

function kontaktAndra_(params) {
  var k = kontaktTvatta_(params.kontakt), p = kontaktHamta_(params.id);
  if (!params.e || kontaktKalla_(p).etag !== params.e) return { krock: kontaktVy_(p) };
  var s = kontaktSkillnad_(p, k), ny;
  if (!s.delar.length) return { kontakt: kontaktVy_(p), delar: [] };
  try { ny = kontaktSkriv_(p, s.falt); } catch (e) {
    if (kontaktKrock_(e)) return { krock: kontaktVy_(kontaktHamta_(params.id)) };
    throw e;
  }
  var fore = {}, efter = kontaktVy_(ny);
  Object.keys(s.falt).forEach(function (f) { fore[f] = f === 'memberships' ? kontaktGrupper_(p).map(kontaktMed_) : (p[f] || []).map(kontaktRen_); });
  var rad = { id: kontaktNr_(), t: Date.now(), gor: 'andra', k: params.id, namn: kontaktNamn_(efter), delar: s.delar, fore: fore, efter: kontaktDelar_(efter, s.delar) };
  return { kontakt: efter, delar: s.delar, logg: kontaktLoggForsok_(rad) };
}

function kontaktNy_(params) {
  var k = kontaktTvatta_(params.kontakt), s = kontaktSkillnad_({ resourceName: 'people/' }, k);
  if (!s.delar.filter(function (d) { return d !== 'stj'; }).length) throw httpError_(400, 'Fyll i något först');
  var ny = kontaktVy_(kontaktAnrop_('post', 'people:createContact?' + kontaktFraga_(), s.falt));
  return { kontakt: ny, logg: kontaktLoggForsok_({ id: kontaktNr_(), t: Date.now(), gor: 'ny', k: ny.id, namn: kontaktNamn_(ny), e: ny.e }) };
}

/** Allt i kontakten, så att den går att skapa igen. */
function kontaktFore_(p) {
  var ut = {};
  KONTAKT_FALT_.concat(KONTAKT_OVRIGT_).forEach(function (f) { if (p[f] && p[f].length) ut[f] = p[f].map(kontaktRen_); });
  if (ut.memberships) ut.memberships = kontaktGrupper_(p).map(kontaktMed_);
  return ut;
}

/** Allt i kontakten sparas först. Går det inte att spara tas den inte bort. */
function kontaktBort_(params) {
  var p = kontaktHamta_(params.id, true), vy = kontaktVy_(p);
  if (!params.e || vy.e !== params.e) return { krock: vy };
  var rad = { id: kontaktNr_(), t: Date.now(), gor: 'bort', k: params.id, namn: kontaktNamn_(vy), fore: kontaktFore_(p) };
  if (vy.bild) { rad.bild = kontaktBildUndan_(rad.id, vy.bild); rad.utanBild = !rad.bild; }
  kontaktLoggSpara_(rad);
  try { kontaktAnrop_('delete', kontaktRn_(params.id) + ':deleteContact'); } catch (e) {
    kontaktLoggAndra_(function (l) { return l.filter(function (x) { return x.id !== rad.id; }); });
    throw e;
  }
  return { borta: params.id, logg: kontaktLoggRad_(rad) };
}

function kontaktNamn_(v) { return [v.namn.f, v.namn.m, v.namn.e].filter(Boolean).join(' ') || v.smek || v.jobb.f || (v.tel[0] || v.mejl[0] || {}).v || 'Utan namn'; }
function kontaktDelar_(v, delar) { var o = {}; delar.forEach(function (d) { o[d] = v[d]; }); return o; }

/* ---------- Loggen och Ångra ---------- */
function kontaktNr_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 12); }
function kontaktLoggFil_() { return partFile_({ cacheKey: 'kontakter:logg', dir: 'kontakter', name: 'andringar.json' }); }
/** Papperskorgen: borttagna som inte är återställda. De ligger kvar tills de rensas, allt annat i loggen i KONTAKT_DAGAR_ dagar. */
function kontaktKorg_(x) { return x.gor === 'bort' && !x.angrad; }
function kontaktKvar_(l) { var fran = Date.now() - KONTAKT_DAGAR_ * 86400000; return l.filter(function (x) { return kontaktKorg_(x) || x.t > fran; }); }
function kontaktLogg_() { return kontaktKvar_(driveJson_(kontaktLoggFil_()).logg || []); }
function kontaktLoggSvar_() { return { logg: kontaktLogg_().map(kontaktLoggRad_), kopia: hjalpLas_('KONTAKT_KOPIA', {}) }; }
/** fn får raderna, nyast först, och svarar med de som ska vara kvar. Av det som inte ligger i papperskorgen sparas de senaste. Bilder till rader som faller bort slängs. */
function kontaktLoggAndra_(fn) {
  var n = 0, fil = kontaktLoggFil_(), alla = driveJson_(fil).logg || [];
  var kvar = kontaktKvar_(fn(alla.slice())).filter(function (x) { return kontaktKorg_(x) || ++n <= KONTAKT_LOGG_MAX_; }), text = JSON.stringify({ logg: kvar });
  if (fil) fil.setContent(text); else dataFolder_('kontakter').createFile('andringar.json', text, 'application/json');
  alla.forEach(function (x) {
    if (x.bild && !kvar.some(function (y) { return y.id === x.id; })) kontaktSlang_(x.bild);
  });
}
function kontaktSlang_(fil) { try { DriveApp.getFileById(fil).setTrashed(true); } catch (e) { /* redan borta */ } }
function kontaktLoggSpara_(rad) { kontaktLoggAndra_(function (l) { return [rad].concat(l); }); }
/** Kontakten är redan sparad hos Google: går loggen inte att skriva svarar den null, och webben säger att ändringen inte går att ångra här. */
function kontaktLoggForsok_(rad) {
  try { kontaktLoggSpara_(rad); return kontaktLoggRad_(rad); } catch (e) { console.error('Kontakter: loggen kunde inte skrivas'); return null; }
}
function kontaktLoggRad_(x) {
  var ut = { id: x.id, t: x.t, gor: x.gor, k: x.k, namn: x.namn, delar: x.delar || [], angrad: !!x.angrad };
  if (x.gor === 'bort') {   // det papperskorgen visar
    ut.utanBild = !!x.utanBild; ut.annan = !!x.annan;
    ut.info = [(x.fore.phoneNumbers || [])[0], (x.fore.emailAddresses || [])[0]].map(function (y) { return y && y.value; }).filter(Boolean);
  }
  return ut;
}

function kontaktBildUndan_(id, url) {
  try {
    var res = UrlFetchApp.fetch(url.replace(/=s\d+[^\/]*$/, '=s720'), { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return '';
    return dataFolder_('kontakter').createFile('bild-' + id + '.txt', Utilities.base64Encode(res.getContent()), 'text/plain').getId();
  } catch (e) { return ''; }
}

/** En egen grupp kan ha tagits bort sedan dess, och då nekar Google allt. Då skapas kontakten utan de egna grupperna. */
function kontaktSkapaIgen_(fore) {
  var vag = 'people:createContact?' + kontaktFraga_();
  try { return kontaktAnrop_('post', vag, fore); } catch (e) {
    var g = kontaktGrupper_(fore), kvar = g.filter(function (x) { return x === KONTAKT_MINA_ || x === KONTAKT_STJARNA_; });
    if (e.kod !== 400 && e.kod !== 404 || kvar.length === g.length) throw e;
    return kontaktAnrop_('post', vag, Object.assign({}, fore, { memberships: kvar.map(kontaktMed_) }));
  }
}

/** Ångrar en rad i loggen. Har samma uppgifter ändrats igen sedan dess svarar den { nyare } och gör inget, om inte params.anda är satt. */
function kontaktAngra_(params) {
  var rad = kontaktLogg_().filter(function (x) { return x.id === params.id; })[0], svar;
  if (!rad || rad.angrad) throw httpError_(404, 'Ändringen går inte att ångra längre');
  if (rad.gor === 'bort') {
    // Den kan vara tillbaka redan, ur Googles egen papperskorg: då ska det inte bli två. Googles svar släpar en stund efter en borttagning.
    var finns = null;
    if (Date.now() - rad.t > 600000) try { finns = kontaktHamta_(rad.k); } catch (e) { if (e.status !== 404) throw e; }
    if (finns && finns.resourceName !== 'people/' + rad.k) finns = null;   // hopslagen med en annan kontakt
    svar = finns ? { kontakt: kontaktVy_(finns), fanns: true } : { kontakt: kontaktVy_(kontaktSkapaIgen_(rad.fore)), gammalt: rad.k };
    if (rad.bild && !finns) try {
      var b = kontaktAnrop_('patch', kontaktRn_(svar.kontakt.id) + ':updateContactPhoto', { photoBytes: DriveApp.getFileById(rad.bild).getBlob().getDataAsString(), personFields: KONTAKT_FALT_.concat(['photos', 'metadata']).join(',') });
      if (b.person && kontaktKalla_(b.person)) svar.kontakt = kontaktVy_(b.person);
    } catch (e) { svar.utanBild = true; }
  } else {
    var p = kontaktHamta_(rad.k), vy = kontaktVy_(p);
    if (rad.gor === 'ny') {
      if (vy.e !== rad.e && !params.anda) return { nyare: true };
      svar = kontaktBort_({ id: rad.k, e: vy.e });   // får en egen rad i loggen, så att även det går att ångra
      if (svar.krock) return { nyare: true };
    } else {
      if (!params.anda && rad.delar.some(function (d) { return !kontaktLika_(vy[d], rad.efter[d]); })) return { nyare: true };
      try { svar = { kontakt: kontaktVy_(kontaktSkriv_(p, rad.fore)) }; } catch (e) {
        if (kontaktKrock_(e)) return { nyare: true };
        throw e;
      }
    }
  }
  kontaktLoggAndra_(function (l) { l.forEach(function (x) { if (x.id === rad.id) x.angrad = true; }); return l; });
  return Object.assign(svar, kontaktLoggSvar_());
}

/* ---------- Kopian av alla kontakter (Niklas 2027-01-01) ---------- */
function kontaktKopiaFil_() { return partFile_({ cacheKey: 'kontakter:kopia', dir: 'kontakter', name: 'kopia.json' }); }
function kontaktKopiaSpara_(fil, d) { if (fil) fil.setContent(JSON.stringify(d)); else dataFolder_('kontakter').createFile('kopia.json', JSON.stringify(d), 'application/json'); }

/** En gång per dygn, från jobImport. Går det inte försöker den igen nästa timme. */
function kontaktNatt_() {
  var k = kontaktKoppling_();
  if (!k.r || k.fel || Date.now() - (hjalpLas_('KONTAKT_KOPIA', {}).koll || 0) < 23 * 3600000) return;
  var lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) return;
  try { kontaktKoll_({ natt: true }); } finally { lock.releaseLock(); }
}

/**
 * Jämför Googles kontakter med kopian från förra gången. Det som försvunnit läggs i papperskorgen ur kopian, och sedan tas en ny kopia.
 *
 * En misslyckad eller ofullständig hämtning betyder aldrig att något är borttaget: varje kontakt som saknas i listan frågas det efter för sig, och bara
 * Googles besked att just den inte finns räknas. Är listan tom eller saknas ovanligt många rörs varken kopian eller papperskorgen förrän Niklas säger till (anda).
 */
function kontaktKoll_(p) {
  var nu = Date.now(), lage = hjalpLas_('KONTAKT_KOPIA', {});
  if (!p.natt && !p.anda && nu - (lage.koll || 0) < 600000) return kontaktLoggSvar_();
  var fil = kontaktKopiaFil_(), gammal = driveJson_(fil), ny = { konto: kontaktKoppling_().e || '', t: nu, k: {}, b: {}, glom: {} }, slang = [], nya = [];
  var fore = gammal.k || {}, bilder = gammal.b || {}, glom = gammal.glom || {};
  if (gammal.konto && ny.konto && gammal.konto !== ny.konto) fore = {};   // ett annat Google-konto: inget är borttaget
  Object.keys(glom).forEach(function (id) { if (nu - glom[id] < 3 * 86400000) ny.glom[id] = glom[id]; });
  kontaktPersoner_(KONTAKT_OVRIGT_).forEach(function (x) {
    var id = String(x.resourceName).slice(7), url = kontaktVy_(x).bild, b = bilder[id];
    if (ny.glom[id]) return;
    ny.k[id] = kontaktFore_(x);
    if (url) ny.b[id] = b && b.u === url ? b : { u: url, f: b ? b.f : '' };
  });
  var hanterade = {}, antal = Object.keys(fore).length;
  kontaktLogg_().forEach(function (x) { if (x.gor === 'bort' && (!x.angrad || nu - x.t < 86400000)) hanterade[x.k] = true; });
  var saknas = Object.keys(fore).filter(function (id) { return !ny.k[id] && !hanterade[id] && !ny.glom[id]; });
  if (!p.anda && saknas.length && (!Object.keys(ny.k).length || saknas.length >= 10 && saknas.length > antal / 4)) {
    lage.koll = nu; lage.stopp = saknas.length; kontaktKopiaLage_(lage);
    return kontaktLoggSvar_();
  }
  var paus = false, rader = [];
  saknas.forEach(function (id, i) {
    var borta = false, x = null;
    if (i >= 100) paus = true;
    if (!paus) try { x = kontaktAnrop_('get', kontaktRn_(id) + '?' + kontaktFraga_()); } catch (e) { if (e.kod === 404) borta = true; else paus = true; }
    if (x && x.resourceName !== 'people/' + id) return;   // hopslagen med en annan kontakt
    if (!borta) { ny.k[id] = fore[id]; if (bilder[id]) ny.b[id] = bilder[id]; return; }   // kvar i kopian, prövas igen nästa gång
    var b = bilder[id], rad = { id: kontaktNr_(), t: nu, gor: 'bort', annan: true, k: id, namn: kontaktNamn_(kontaktVy_(Object.assign({ resourceName: 'people/' + id }, fore[id]))), fore: fore[id] };
    if (b) { rad.bild = b.f || kontaktBildUndan_(rad.id, b.u); rad.utanBild = !rad.bild; }
    rader.push(rad); nya.push(id);
  });
  if (rader.length) kontaktLoggAndra_(function (l) { return rader.concat(l); });
  // Bilderna tas några i taget på natten. En som inte går att hämta prövas tre gånger.
  var n = 0;
  if (p.natt) Object.keys(ny.b).forEach(function (id) {
    var b = ny.b[id];
    if (b.ok || (b.n || 0) >= 3 || n >= 15) return;
    n++;
    var f = kontaktBildUndan_(id, b.u);
    if (!f) { b.n = (b.n || 0) + 1; return; }
    if (b.f) slang.push(b.f);
    ny.b[id] = { u: b.u, f: f, ok: 1 };
  });
  Object.keys(bilder).forEach(function (id) { if (bilder[id].f && !ny.b[id] && !rader.some(function (r) { return r.bild === bilder[id].f; })) slang.push(bilder[id].f); });
  kontaktKopiaSpara_(fil, ny);
  kontaktKopiaLage_({ koll: nu, t: nu, antal: Object.keys(ny.k).length });
  slang.forEach(kontaktSlang_);
  return Object.assign(kontaktLoggSvar_(), { nya: nya });
}
function kontaktKopiaLage_(l) { PropertiesService.getScriptProperties().setProperty('KONTAKT_KOPIA', JSON.stringify(l)); }

/** Tar bort poster ur papperskorgen för gott, också ur kopian. De glöms i tre dygn, eftersom Googles lista kan visa dem en stund till. */
function kontaktRensa_(params) {
  var ids = Array.isArray(params.ids) ? params.ids.map(String) : [], valda = {}, fil = kontaktKopiaFil_(), d = driveJson_(fil), slang = [];
  kontaktLogg_().forEach(function (x) { if (kontaktKorg_(x) && ids.indexOf(x.id) >= 0) valda[x.id] = x.k; });
  if (fil && Object.keys(valda).length) {
    d.glom = d.glom || {};
    Object.keys(valda).forEach(function (rid) {
      var id = valda[rid];
      if (d.b && d.b[id]) { if (d.b[id].f) slang.push(d.b[id].f); delete d.b[id]; }
      if (d.k) delete d.k[id];
      d.glom[id] = Date.now();
    });
    kontaktKopiaSpara_(fil, d);
  }
  kontaktLoggAndra_(function (l) { return l.filter(function (x) { return !valda[x.id]; }); });
  slang.forEach(kontaktSlang_);
  return kontaktLoggSvar_();
}

/* ---------- Niklas listor (Niklas 2027-01-01: "att jag enkelt kan placera folk i mina egna listor") ----------
 * Samma listor som i telefonappen Samtal: kategorierna Privat, Jobb, BRF och Bud, där en kontakt ligger i högst en, och egna listor. Övrigt är de som
 * inte ligger i någon kategori. Googles egna grupper används inte. Ämnet listorNiklas i Delat.js: { v, listor: [{ id, namn }], med: { lista: [id] } }.
 * id är Googles id för kontakten, hexadecimalt som i telefonen (RawContacts.SOURCE_ID). Inga namn eller nummer sparas här.
 */
var KONTAKT_KAT_ = ['privat', 'jobb', 'brf', 'bud'], KONTAKT_LISTOR_MAX_ = 40, KONTAKT_MED_MAX_ = 5000;

function kontaktHex_(id) { return String(id || '').toLowerCase().replace(/^0+/, ''); }
function kontaktListorSvar_(o) { return { v: Number(o.v) || 0, listor: o.listor || [], med: o.med || {} }; }
function kontaktListor_() { return kontaktListorSvar_(delatLas_('listorNiklas')); }
/** Går listorna inte att läsa visas kontakterna ändå. */
function kontaktListorForsok_() { try { return kontaktListor_(); } catch (e) { return null; } }

/** Action "kontaktListor" från launchern. params: { enhet, andrat }. Tål att skickas igen. */
function feedKontaktListor_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var id = delatEnhetId_(params, enhet);
  if (appomVila_(id)) throw httpError_(409, 'Samtal är nyss inlagd utan inställningar på telefonen, så listorna väntar');
  var niklas = niklasEnhet_(id);
  if (niklas === null) throw httpError_(503, 'Hubben vet inte än vems telefonen är, så listorna väntar');
  // Någon annans telefon: inget läses eller skrivs, och Samtal tar bort det som kommit härifrån (Niklas 2027-01-02: "hon ska naturligtvis ha sina egna").
  if (!niklas) return { v: Number(delatLas_('listorNiklas').v) || 0, egna: true };
  return kontaktListorAndra_(id, params.andrat);
}

/**
 * Hör enheten till Niklas? Namnet i Mobilkontroll avgör, inte vad launchern själv tror. false bara när en annan telefon säkert är Niklas,
 * eftersom svaret gör att Samtal tömmer det som kommit härifrån. null = går inte att avgöra just nu.
 */
function niklasEnhet_(id) {
  var alla;
  try { alla = hjalpByggen_().enheter; } catch (e) { return null; }
  var e = alla.filter(function (x) { return x.id === id; })[0];
  if (!e) return null;
  if (/niklas/i.test(e.namn)) return true;
  return alla.some(function (x) { return x.id !== id && niklasMobil_({ name: x.namn }); }) ? false : null;
}

/**
 * andrat: { listor: [{ id, namn }] nya eller omdöpta, bort: [lista], till: { lista: [id] }, fran: { lista: [id] } }. Den som läggs i en kategori lämnar den
 * förra. Något som inte ser rätt ut ger ett fel och ändrar inget, så att telefonen aldrig tror att det kom fram.
 */
function kontaktListorAndra_(enhet, andrat) {
  var a = andrat && typeof andrat === 'object' ? andrat : {};
  function fel() { throw httpError_(400, 'Listorna ser inte rätt ut'); }
  function lista(id) { id = String(id || ''); if (!/^[\w-]{1,40}$/.test(id) || id === 'ovrigt' || id === '__proto__') fel(); return id; }
  function ids(m) {
    if (m == null) return [];
    if (typeof m !== 'object' || Array.isArray(m)) fel();
    return Object.keys(m).map(function (l) {
      if (!Array.isArray(m[l]) || m[l].length > KONTAKT_MED_MAX_) fel();
      return [lista(l), m[l].map(function (x) { var h = kontaktHex_(x); if (!/^[0-9a-f]{1,16}$/.test(h)) fel(); return h; })];
    });
  }
  function rad(x) { return Array.isArray(x) ? x : x == null ? [] : fel(); }
  var till = ids(a.till), fran = ids(a.fran), bort = rad(a.bort).map(lista);
  var nya = rad(a.listor).map(function (x) {
    var id = lista(x && x.id), namn = kontaktText_(x.namn, 60);
    if (KONTAKT_KAT_.indexOf(id) >= 0 || !namn) fel();
    return { id: id, namn: namn };
  });
  if (!till.length && !fran.length && !bort.length && !nya.length) return kontaktListor_();
  return kontaktListorSvar_(delatAndra_('listorNiklas', enhet, function (o) {
    var fore = JSON.stringify([o.listor || [], o.med || {}]), l = (o.listor || []).filter(function (x) { return bort.indexOf(x.id) < 0; }), med = o.med || {};
    nya.forEach(function (x) { var f = l.filter(function (y) { return y.id === x.id; })[0]; if (f) f.namn = x.namn; else l.push(x); });
    if (l.length > KONTAKT_LISTOR_MAX_) throw httpError_(400, 'Det blir för många listor');
    function utan(id, bortIds) { var s = {}; bortIds.forEach(function (h) { s[h] = 1; }); med[id] = (med[id] || []).filter(function (h) { return !s[h]; }); }
    bort.forEach(function (id) { if (KONTAKT_KAT_.indexOf(id) < 0) delete med[id]; });
    fran.forEach(function (x) { if (med[x[0]]) utan(x[0], x[1]); });
    till.forEach(function (x) {
      var kat = KONTAKT_KAT_.indexOf(x[0]) >= 0;
      if (!kat && !l.some(function (y) { return y.id === x[0]; })) return;   // listan har tagits bort på det andra stället
      if (kat) KONTAKT_KAT_.forEach(function (k) { if (k !== x[0] && med[k]) utan(k, x[1]); });
      var har = {}; (med[x[0]] || []).concat(x[1]).forEach(function (h) { har[h] = 1; });
      med[x[0]] = Object.keys(har);
    });
    Object.keys(med).forEach(function (k) { if (!med[k].length) delete med[k]; });
    if (JSON.stringify([l, med]) === fore) return false;
    o.listor = l; o.med = med;
  }, true));
}

/** En återställd kontakt har fått ett nytt id hos Google: den läggs i listorna den låg i. */
function kontaktListorFlytta_(svar) {
  var gammal = svar.gammalt;
  delete svar.gammalt;
  if (gammal && svar.kontakt) try {
    var h = BigInt(String(gammal).slice(1)).toString(16), l = kontaktListor_(), till = {};
    Object.keys(l.med).forEach(function (k) { if (l.med[k].indexOf(h) >= 0) till[k] = [svar.kontakt.h]; });
    if (Object.keys(till).length) svar.listor = kontaktListorAndra_('', { till: till });
  } catch (e) { console.error('Kontakter: listorna följde inte med'); }
  return svar;
}
