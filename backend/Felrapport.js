/**
 * Rapportera fel (Niklas 2026-12-26): Ronny trycker på "Rapportera fel" på sin sida. Ronnyhub sparar rapporten i fliken Felrapporter
 * i sitt kalkylark. Hubben läser fliken, ber Fjärrhjälp på plattan om felloggen och visar allt i fliken Fjärrhjälp (web/hjalp.js).
 *
 * Arket läses när Ronnyhub säger till (action "ronnyrapport", utan innehåll), när ägaren öppnar fliken och annars en gång i timmen.
 * Hubben skriver aldrig i arket. Att be om loggen är inget uppdrag: hubben skickar bara rapportens id, och appen kör då en samling som
 * är inbyggd i den (Rapport.java). Hubben kan alltså inte välja vad som körs eller läses.
 *
 * Rapporterna ligger i data/ronny-rapporter.json i Drive. Script Property RAPPORT_LAGE: { nya, be: { enhet: { id, tid } } }.
 */
var RAPPORT_MAX_ = 30, RAPPORT_LOGG_MAX_ = 60000, RAPPORT_VANTA_ = 24 * 3600000, RAPPORT_FIL_ = 'ronny-rapporter.json';

function rapportLage_() { return hjalpLas_('RAPPORT_LAGE', {}); }

function rapportFil_() {
  var it = dataFolder_('').getFilesByName(RAPPORT_FIL_);
  return it.hasNext() ? it.next() : null;
}
function rapportLas_() {
  var v = driveJson_(rapportFil_());
  return { rapporter: v.rapporter || [], kanda: v.kanda || [] };
}
/** fn(data, lage) ändrar på plats och svarar false om inget ska sparas. */
function rapportAndra_(fn) {
  var lock = LockService.getUserLock();
  if (!lock.tryLock(15000)) throw httpError_(503, 'Upptaget, försök igen');
  try {
    var d = rapportLas_(), lage = rapportLage_();
    if (fn(d, lage) === false) return;
    var text = JSON.stringify(d), f = rapportFil_();
    if (f) f.setContent(text); else dataFolder_('').createFile(RAPPORT_FIL_, text, 'application/json');
    PropertiesService.getScriptProperties().setProperty('RAPPORT_LAGE', JSON.stringify(lage));
  } finally { lock.releaseLock(); }
}

/** Enheten som rapporten kom från: samma modell i första hand. Från betasidan är det oftast våra egna, annars Ronnys. */
function rapportEnhet_(modell, beta) {
  var alla = hjalpLas_('HJALP_ENHETER', {}), vill = beta ? 'vara' : 'ronny', m = String(modell || '').toLowerCase();
  var kod = m.split(' ').pop();   // "OnePlus OPD2304" från launchern, "OPD2304" från webbläsaren
  var ids = Object.keys(alla).filter(function (id) { return alla[id].status === 'godkand' && !alla[id].av && alla[id].grupp !== 'ovriga'; });
  var lika = kod.length > 2 ? ids.filter(function (id) { return String(alla[id].modell || '').toLowerCase().split(' ').pop() === kod; }) : [];
  var iGrupp = function (l, g) { return l.filter(function (id) { return alla[id].grupp === g; })[0]; };
  return iGrupp(lika, vill) || lika[0] || (beta ? '' : iGrupp(ids, 'ronny')) || '';
}

/** Läser nya rader ur Ronnyhubs ark. Svarar antalet nya. */
function rapportHamta_() {
  var ark = ronnyArkId_(), sh = ark && SpreadsheetApp.openById(ark).getSheetByName('Felrapporter'), n = sh ? sh.getLastRow() - 1 : 0, nya = 0;
  if (n < 1) return 0;
  var antal = Math.min(n, 40), rader = sh.getRange(n + 2 - antal, 1, antal, 7).getValues();
  rapportAndra_(function (d, lage) {
    rader.forEach(function (r) {
      var id = String(r[0]);
      if (!/^[a-z0-9]{8,24}$/.test(id) || d.kanda.indexOf(id) >= 0) return;
      var info = {}, tid = Number(r[1]) || Date.now(); try { info = JSON.parse(r[4]) || {}; } catch (e) { /* visas utan */ }
      var enhet = Date.now() - tid < RAPPORT_VANTA_ ? rapportEnhet_(info.modell, r[6] === 'beta') : '';   // en gammal rapport har ingen nytta av dagens logg
      d.kanda.push(id); nya++;
      d.rapporter.push({ id: id, tid: tid, val: String(r[2] || '').slice(0, 1000), text: String(r[3] || '').slice(0, 1500), info: info, fel: String(r[5] || '').slice(0, 8000), beta: r[6] === 'beta', enhet: enhet });
      if (enhet) { lage.be = lage.be || {}; lage.be[enhet] = { id: id, tid: Date.now() }; }
    });
    if (!nya) return false;
    d.kanda = d.kanda.slice(-200);
    d.rapporter = d.rapporter.sort(function (a, b) { return a.tid - b.tid; }).slice(-RAPPORT_MAX_);
    lage.nya = (lage.nya || 0) + nya;
  });
  if (nya) logJob_('felrapport', 'OK', nya + ' från Ronnys sida');   // aldrig innehållet
  return nya;
}

/** Till appen (fjarrhjalp_): rapporten som väntar på logg från enheten, eller ''. */
function rapportBe_(enhet, lage) {
  var b = ((lage || rapportLage_()).be || {})[enhet];
  return b && Date.now() - b.tid < RAPPORT_VANTA_ ? b.id : '';
}
/** Appens logg. Alla rapporter från enheten som väntar får samma. */
function rapportTaLogg_(enhet, x) {
  var id = String(x.id || ''), text = String(x.text || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, RAPPORT_LOGG_MAX_);
  if (rapportBe_(enhet) !== id || !text) return;
  rapportAndra_(function (d, lage) {
    d.rapporter.forEach(function (r) { if (r.enhet === enhet && !r.logg) { r.logg = text; r.loggTid = Date.now(); } });
    if (lage.be && lage.be[enhet] && lage.be[enhet].id === id) delete lage.be[enhet];
  });
}

/** Listan till webben, nyast först. Loggen hämtas när rapporten öppnas. */
function rapportVy_() {
  var enheter = hjalpLas_('HJALP_ENHETER', {}), be = rapportLage_().be || {}, nu = Date.now();
  return rapportLas_().rapporter.reverse().map(function (r) {
    var e = enheter[r.enhet];
    return { id: r.id, tid: r.tid, val: r.val, text: r.text, beta: r.beta, last: !!r.last, enhet: e ? e.namn || e.modell : '',
      logg: r.logg ? 'klar' : e && be[r.enhet] && nu - be[r.enhet].tid < RAPPORT_VANTA_ ? 'vantar' : 'ingen' };
  });
}

function apiRapport_(gor, params) {
  var rid = String(params.rid || '');
  if (gor === 'rapporter') { if (params.hamta === true) rapportHamta_(); return { rapporter: rapportVy_() }; }
  if (gor === 'rapportBort') {
    rapportAndra_(function (d, lage) {
      var kvar = d.rapporter.filter(function (r) { return r.id !== rid; });
      if (kvar.length === d.rapporter.length) return false;   // redan borttagen
      d.rapporter = kvar;
      lage.nya = d.rapporter.filter(function (r) { return !r.last; }).length;
    });
    return { rapporter: rapportVy_() };
  }
  var hel = null;
  rapportAndra_(function (d, lage) {
    hel = d.rapporter.filter(function (r) { return r.id === rid; })[0] || null;
    if (!hel || hel.last) return false;
    hel.last = true;
    lage.nya = d.rapporter.filter(function (r) { return !r.last; }).length;
  });
  if (!hel) throw httpError_(404, 'Rapporten finns inte kvar');
  return { rapport: hel, rapporter: rapportVy_() };
}

/** Ronnyhub säger till att det finns en ny rapport. Vem som helst kan anropa: inget tas emot och inget lämnas ut. */
function rapportVack_() {
  feedRateLimit_('ronnyrapport', 30);
  rapportHamta_();
  return true;
}
