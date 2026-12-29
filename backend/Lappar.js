/**
 * Lappar till varandra (Niklas 2026-12-29): Niklas och Jessi skriver post-it-lappar i GK Launcher, som en lapp på kylskåpet.
 * Alla enheter med delen "lappar" ser alla lappar. Läst sätts av den lappen är till, och vem som helst av dem kan slänga en lapp.
 * En läst lapp ligger kvar i launcherns arkiv (Niklas 2026-12-29), de LAPP_ARKIV_ senast lästa sparas.
 * Texterna finns bara i data/delat/lappar.json i Drive (Delat.js). De loggas aldrig och går aldrig med i en push.
 *
 * Ett svar läggs på samma lapp (Niklas 2026-12-29). Lappen är då oläst för den andra igen, även om den låg i arkivet.
 *
 * { v, lappar: [{ id, fran, text, farg, t: skriven, last: tiden den lästes eller null, svar: [{ id, fran, text, t }] }] }, senast skrivet först.
 * svar saknas tills någon svarat.
 */
var LAPP_VEM_ = ['niklas', 'jessi'], LAPP_MAX_ = 40, LAPP_ARKIV_ = 150, LAPP_TEXT_ = 240, LAPP_FARGER_ = 8, LAPP_SVAR_ = 30;

/** Action "lappar" från launchern. params: { enhet, gor: 'las' | 'skriv' | 'svara' | 'last' | 'bort', ... }. Svarar alltid med alla lappar. */
function feedLappar_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var ut = lapparGor_(params, String(params.gor || 'las') === 'las' ? '' : delatEnhetId_(params, enhet));
  // En launcher som inte kan svar (före bygge 345, skickar inte svar: 1) får det senaste svaret som lappens text, så att det ändå syns.
  if (!params.svar) ut.lappar = ut.lappar.map(function (l) {
    var s = l.svar && l.svar[l.svar.length - 1];
    return s ? { id: l.id, fran: s.fran, text: s.text, farg: l.farg, t: s.t, last: l.last } : l;
  });
  return ut;
}

/**
 * Action "hubbLappar": kortet på hubbens Översikt (web/lappar.js). Eget namn, så att en backend som är äldre än sidan svarar 400 och inte
 * launcherns 401 "Fel nyckel", som loggar ut webben. Vem som skriver kommer ur inloggningen, aldrig ur anropet. Är man varken Niklas eller
 * Jessi blir jag null och inga lappar följer med. v = numret webben redan har. Alla launchrar väcks, ingen av dem gjorde ändringen.
 */
function apiHubbLappar_(params, session) {
  var jag = lappVem_(session), gor = String(params.gor || 'las');
  if (!jag) return { v: 0, jag: null, lappar: [] };
  if (gor === 'las' && Number(params.v) === (Number(delatLas_('lappar').v) || 0)) return { notModified: true };
  var ut = lapparGor_({ gor: gor, id: params.id, sid: params.sid, ids: params.ids, antal: params.antal, text: params.text, farg: params.farg, fran: jag }, '');
  ut.jag = jag;
  return ut;
}
/** Ägaren är Niklas. Jessi känns igen på användarnamnet. */
function lappVem_(session) {
  if (session.user === hubOwner_()) return 'niklas';
  return /^jess/.test(String(session.user || '')) ? 'jessi' : null;
}

/** id = enheten som gör ändringen, tomt från hubbens sida. */
function lapparGor_(params, id) {
  var gor = String(params.gor || 'las'), nu = Date.now(), fn;
  if (gor === 'las') return lapparUt_(delatLas_('lappar'));
  if (gor === 'skriv') {
    var lapp = { id: lappId_(params.id), fran: lappFran_(params.fran), text: lappText_(params.text), farg: Math.floor(Number(params.farg)) || 0, t: nu, last: null };
    if (lapp.farg < 0 || lapp.farg >= LAPP_FARGER_) lapp.farg = 0;
    fn = function (l) {
      if (l.some(function (x) { return x.id === lapp.id; })) return false;   // samma lapp skickad en gång till
      // En oläst försvinner aldrig av sig själv.
      if (l.filter(function (x) { return !x.last; }).length >= LAPP_MAX_) throw httpError_(400, 'Det finns för många olästa lappar. Släng någon först.');
      l.unshift(lapp);
    };
  } else if (gor === 'svara') {
    var till = lappId_(params.id), svar = { id: lappId_(params.sid), fran: lappFran_(params.fran), text: lappText_(params.text), t: nu };
    fn = function (l) {
      var x = l.filter(function (y) { return y.id === till; })[0];
      if (!x) throw httpError_(400, 'Lappen är slängd, så svaret kom inte fram');
      x.svar = x.svar || [];
      if (x.svar.some(function (y) { return y.id === svar.id; })) return false;   // samma svar skickat en gång till
      if (x.svar.length >= LAPP_SVAR_) throw httpError_(400, 'Lappen är full. Skriv en ny');
      x.svar.push(svar); x.last = null;
      l.splice(l.indexOf(x), 1); l.unshift(x);
    };
  } else if (gor === 'last') {
    // antal = så många svar läsaren hade sett. Har det kommit ett till sedan dess är lappen fortfarande oläst.
    var antal = params.antal == null ? Infinity : Number(params.antal);
    var ids = (Array.isArray(params.ids) ? params.ids : []).map(String);
    fn = function (l) {
      var nya = l.filter(function (x) { return !x.last && ids.indexOf(x.id) >= 0 && !((x.svar || []).length > antal); });
      nya.forEach(function (x) { x.last = nu; });
      // Fullt arkiv: de som lästes för längst sedan ger plats.
      l.filter(function (x) { return x.last; }).sort(function (a, b) { return b.last - a.last; }).slice(LAPP_ARKIV_)
        .forEach(function (x) { l.splice(l.indexOf(x), 1); });
      return nya.length > 0;
    };
  } else if (gor === 'bort') {
    var bort = lappId_(params.id);
    fn = function (l) {
      for (var i = l.length - 1; i >= 0; i--) if (l[i].id === bort) { l.splice(i, 1); return true; }
      return false;
    };
  } else throw httpError_(400, 'Okänd åtgärd');
  return lapparUt_(delatAndra_('lappar', id, function (o) { return fn(o.lappar = o.lappar || []); }, gor !== 'skriv' && gor !== 'svara'));
}

function lappText_(v) {
  var text = String(v || '').replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw httpError_(400, 'Lappen är tom');
  if (text.length > LAPP_TEXT_) throw httpError_(400, 'Lappen är för lång');
  return text;
}
function lappFran_(v) {
  if (LAPP_VEM_.indexOf(String(v || '')) < 0) throw httpError_(400, 'Vem skrev lappen?');
  return String(v);
}
function lappId_(v) {
  var id = String(v || '');
  if (!/^[0-9a-f]{16}$/.test(id)) throw httpError_(400, 'Ogiltig lapp');
  return id;
}
function lapparUt_(o) { return { v: Number(o.v) || 0, lappar: o.lappar || [] }; }
