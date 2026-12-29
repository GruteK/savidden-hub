/**
 * Lappar till varandra (Niklas 2026-12-29): Niklas och Jessi skriver post-it-lappar i GK Launcher, som en lapp på kylskåpet.
 * Alla enheter med delen "lappar" ser alla lappar. Läst sätts av den lappen är till, och vem som helst av dem kan slänga en lapp.
 * En läst lapp ligger kvar i launcherns arkiv (Niklas 2026-12-29), de LAPP_ARKIV_ senast lästa sparas.
 * Texterna finns bara i data/delat/lappar.json i Drive (Delat.js). De loggas aldrig och går aldrig med i en push.
 *
 * { v, lappar: [{ id, fran, text, farg, t: skriven, last: tiden den lästes eller null }] }, nyast först.
 */
var LAPP_VEM_ = ['niklas', 'jessi'], LAPP_MAX_ = 40, LAPP_ARKIV_ = 150, LAPP_TEXT_ = 240, LAPP_FARGER_ = 8;

/** Action "lappar" från launchern. params: { enhet, gor: 'las' | 'skriv' | 'last' | 'bort', ... }. Svarar alltid med alla lappar. */
function feedLappar_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  return lapparGor_(params, String(params.gor || 'las') === 'las' ? '' : delatEnhetId_(params, enhet));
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
  var ut = lapparGor_({ gor: gor, id: params.id, ids: params.ids, text: params.text, farg: params.farg, fran: jag }, '');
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
    var text = String(params.text || '').replace(/\r/g, '').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (!text) throw httpError_(400, 'Lappen är tom');
    if (text.length > LAPP_TEXT_) throw httpError_(400, 'Lappen är för lång');
    var lapp = { id: lappId_(params.id), fran: String(params.fran || ''), text: text, farg: Math.floor(Number(params.farg)) || 0, t: nu, last: null };
    if (LAPP_VEM_.indexOf(lapp.fran) < 0) throw httpError_(400, 'Vem skrev lappen?');
    if (lapp.farg < 0 || lapp.farg >= LAPP_FARGER_) lapp.farg = 0;
    fn = function (l) {
      if (l.some(function (x) { return x.id === lapp.id; })) return false;   // samma lapp skickad en gång till
      // En oläst försvinner aldrig av sig själv.
      if (l.filter(function (x) { return !x.last; }).length >= LAPP_MAX_) throw httpError_(400, 'Det finns för många olästa lappar. Släng någon först.');
      l.unshift(lapp);
    };
  } else if (gor === 'last') {
    var ids = (Array.isArray(params.ids) ? params.ids : []).map(String);
    fn = function (l) {
      var nya = l.filter(function (x) { return !x.last && ids.indexOf(x.id) >= 0; });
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
  return lapparUt_(delatAndra_('lappar', id, function (o) { return fn(o.lappar = o.lappar || []); }, gor !== 'skriv'));
}

function lappId_(v) {
  var id = String(v || '');
  if (!/^[0-9a-f]{16}$/.test(id)) throw httpError_(400, 'Ogiltig lapp');
  return id;
}
function lapparUt_(o) { return { v: Number(o.v) || 0, lappar: o.lappar || [] }; }
