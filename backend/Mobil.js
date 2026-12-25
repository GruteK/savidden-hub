/**
 * Mobilkontroll (Niklas 2026-12-25): uppdateringar, säkerhetskopior, egna widgetar och nya telefoner. Bara ägaren.
 * Allt om telefonerna ligger kvar i launcherns admin-backend och går via bygg-kroken (Launcher.js), så GK Admin
 * fungerar som förut bredvid. Hubben sparar bara anmälningar från nya telefoner.
 *
 * Ny telefon: launchern anmäler sig (doPost 'parkoppla', utan nyckel) med en egen slumpad hemlighet. Hubben sparar
 * hemlighetens SHA-256, aldrig hemligheten. Samma kod räknas fram ur den här och på telefonen. Först när ägaren
 * godkänt just den raden får den som kan visa hemligheten launcherns adress och app-nyckel.
 */
var PAR_TECKEN_ = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';   // samma alfabet som Parkoppling.kt
var PAR_MAX_ = 12;
var PAR_TID_MS_ = 24 * 3600 * 1000;

/** Koden på telefonen och i Mobilkontroll, t.ex. "K7M-2QX". */
function parKod_(hash) {
  var ut = '';
  for (var i = 0; i < 6; i++) ut += PAR_TECKEN_.charAt(parseInt(hash.substr(i * 2, 2), 16) % PAR_TECKEN_.length);
  return ut.slice(0, 3) + '-' + ut.slice(3);
}

function parLas_() {
  var l = [];
  try { l = JSON.parse(prop_('PARKOPPLA') || '[]'); } catch (e) { l = []; }
  var nu = Date.now();
  return l.filter(function (r) { return r && nu - r.sedd < PAR_TID_MS_; });
}

/** Läser, ändrar och sparar listan utan att två anrop skriver över varandra. */
function parAndra_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(8000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var l = parLas_(), ut = fn(l);
    PropertiesService.getScriptProperties().setProperty('PARKOPPLA', JSON.stringify(l));
    return ut;
  } finally { lock.releaseLock(); }
}

/** Telefonens anmälan och fråga (Parkoppling.kt). Svaret innehåller nycklar bara för en godkänd anmälan. */
function feedParkoppla_(req) {
  var hemlig = String(req.hemlig || '');
  if (!/^[0-9a-f]{64}$/.test(hemlig)) throw httpError_(400, 'Ogiltig anmälan');
  var hash = sha256Hex_(hemlig);
  if (req.klar) {
    parAndra_(function (l) { for (var i = l.length - 1; i >= 0; i--) if (l[i].hash === hash && l[i].status === 'godkand') l.splice(i, 1); });
    return { status: 'klar' };
  }
  var nu = Date.now(), rad = parLas_().filter(function (r) { return r.hash === hash; })[0];
  if (!rad || nu - rad.sedd > 60000) {
    var id = String(req.id || '');
    if (!/^[0-9a-fA-F-]{36}$/.test(id)) throw httpError_(400, 'Ogiltig anmälan');
    rad = parAndra_(function (l) {
      var r = l.filter(function (x) { return x.hash === hash; })[0];
      if (!r) {
        if (l.length >= PAR_MAX_) {
          // Nekade rader ger plats åt nya. Väntande trängs aldrig undan av någon annan.
          var n = -1;
          l.forEach(function (x, i) { if (n < 0 && x.status === 'nekad') n = i; });
          if (n < 0) throw httpError_(429, 'För många telefoner väntar redan i Mobilkontroll');
          l.splice(n, 1);
        }
        r = { hash: hash, id: id, status: 'vantar', skapad: nu };
        l.push(r);
      }
      r.sedd = nu;
      r.modell = String(req.modell || 'Okänd enhet').replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 60);
      r.platta = !!req.platta;
      r.bygge = Number(req.bygge) || null;
      return r;
    });
  }
  if (rad.status !== 'godkand') return { status: rad.status };
  // Nyckeln hämtas först nu och sparas aldrig i hubben.
  var nyckel = mobilHook_('mobilAppKey').appKey;
  if (!nyckel) throw httpError_(502, 'Launcherns backend har ingen app-nyckel');
  return { status: 'godkand', adminUrl: prop_('LAUNCHER_ADMIN_URL'), adminKey: nyckel };
}

function mobilHook_(op, extra) {
  var body = launcherHookRaw_(op, extra);
  if (!body.ok) throw httpError_(502, launcherFel_(body.error));
  return body;
}

/** Webbens åtgärd → op i launcherns bygg-krok och fälten som får följa med. */
var MOBIL_OPS_ = Object.freeze({
  las: ['mobil', []],
  stabil: ['mobilStable', ['versionCode']],
  enhet: ['mobilPhone', ['device', 'name', 'channel', 'update', 'ownWidgets']],
  policy: ['mobilPolicy', ['update']],
  kopia: ['mobilBackup', ['device']],
  aterstall: ['mobilRestore', ['device', 'id']],
  avbryt: ['mobilCancel', ['device']],
  kopiaNamn: ['mobilBackupName', ['id', 'name']],
  kopiaTaBort: ['mobilBackupDelete', ['id']],
  visning: ['mobilPreview', ['device']],
  backend: ['mobilBackend', []],
  backendPublicera: ['mobilBackendPublish', []]
});

function apiMobil_(session, params) {
  requireOwner_(session);
  params = params || {};
  if (!prop_('LAUNCHER_ADMIN_URL') || !prop_('LAUNCHER_BUILD_KEY')) return { configured: false, nya: [] };
  var gor = String(params.gor || 'las');
  if (gor === 'nya') return { nya: parVy_() };
  if (gor === 'godkann' || gor === 'neka') return mobilSvaraNy_(session, gor, params);
  if (!Object.prototype.hasOwnProperty.call(MOBIL_OPS_, gor)) throw httpError_(400, 'Okänd åtgärd');
  var def = MOBIL_OPS_[gor], extra = {};
  def[1].forEach(function (k) { if (params[k] !== undefined) extra[k] = params[k]; });
  var svar = mobilHook_(def[0], extra);
  if (gor !== 'las' && gor !== 'visning' && gor !== 'backend') logJob_('mobil', 'OK', gor + ' (' + session.user + ')');
  return { configured: true, mobil: svar.mobil || null, visning: svar.preview || null, backend: svar.backend || null, nya: parVy_() };
}

function parVy_() {
  return parLas_().filter(function (r) { return r.status !== 'nekad'; }).map(function (r) {
    return { ref: r.hash.slice(0, 16), kod: parKod_(r.hash), modell: r.modell, platta: r.platta, bygge: r.bygge, status: r.status, skapad: r.skapad, sedd: r.sedd };
  });
}

function mobilSvaraNy_(session, gor, params) {
  var ref = String(params.ref || '');
  if (!/^[0-9a-f]{16}$/.test(ref)) throw httpError_(400, 'Okänd anmälan');
  // Är backenden för gammal för att lämna ut nyckeln ska det synas här och inte på telefonen.
  if (gor === 'godkann') mobilHook_('mobilAppKey');
  var rad = parAndra_(function (l) {
    var r = l.filter(function (x) { return x.hash.slice(0, 16) === ref; })[0];
    if (!r) throw httpError_(404, 'Anmälan finns inte kvar');
    if (gor === 'godkann' && r.status === 'nekad') throw httpError_(400, 'Anmälan är redan nekad');
    r.status = gor === 'godkann' ? 'godkand' : 'nekad';
    return r;
  });
  logJob_('mobil', 'OK', (gor === 'godkann' ? 'Ny enhet godkänd: ' : 'Ny enhet nekad: ') + rad.modell + ' ' + parKod_(rad.hash) + ' (' + session.user + ')');
  var namn = String(params.name || '').trim().slice(0, 60), out = { configured: true, nya: parVy_() };
  if (gor === 'godkann' && namn) out.mobil = mobilHook_('mobilPhone', { device: rad.id, name: namn, create: true }).mobil;
  return out;
}
