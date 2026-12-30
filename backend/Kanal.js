/**
 * Beta på alla enheter i fem timmar, sedan tillbaka till varje enhets standard (Niklas 2026-12-30). Standarden är valet som gäller
 * när ingen tid löper. Script Property KANAL_TID: { till, ids }, där ids är enheterna med Stabil som standard. Bara de byts, och bara
 * de byts tillbaka. jobGithubUpdate kollar var femte minut, så bytet sker även när ingen har hubben öppen.
 */
var KANAL_MS_ = 5 * 3600 * 1000;

function kanalByt_(id, kanal) { return mobilHook_('mobilPhone', { device: id, channel: kanal }).mobil; }

/** Startar tiden, eller räknar om den från nu. Listan sparas först: avbryts bytet halvvägs går det ändå tillbaka. */
function kanalStart_() {
  var mobil = mobilHook_('mobil').mobil;
  var stabila = (mobil.phones || []).filter(function (p) { return !p.franko && p.channel === 'stabil'; }).map(function (p) { return p.id; });
  hjalpAndra_('KANAL_TID', {}, function (v) {
    v.ids = (v.ids || []).concat(stabila).filter(function (id, i, l) { return l.indexOf(id) === i; });
    v.till = Date.now() + KANAL_MS_;
  });
  stabila.forEach(function (id) { mobil = kanalByt_(id, 'beta') || mobil; });
  return mobil;
}

/** Byter tillbaka. En enhet som inte går att spara ligger kvar i listan och provas igen vid nästa körning. */
function kanalSlut_() {
  var start = hjalpLas_('KANAL_TID', {}), mobil = mobilHook_('mobil').mobil, klara = [], fel = null;
  (start.ids || []).forEach(function (id) {
    var p = (mobil.phones || []).filter(function (x) { return x.id === id; })[0];
    try { if (p && p.channel !== 'stabil') mobil = kanalByt_(id, 'stabil') || mobil; klara.push(id); } catch (e) { fel = e; }
  });
  hjalpAndra_('KANAL_TID', {}, function (v) {
    if (v.till !== start.till) return;   // startades om under tiden
    v.ids = (v.ids || []).filter(function (id) { return klara.indexOf(id) < 0; });
    v.till = v.ids.length ? Math.min(v.till, Date.now()) : 0;
  });
  hjalpByggen_(mobil);   // Fjärrhjälp ska inte lämna ut en beta till efter bytet
  if (fel) throw fel;
  return mobil;
}

/** Från jobGithubUpdate. */
function kanalKolla_() {
  var till = hjalpLas_('KANAL_TID', {}).till;
  if (!till || till > Date.now()) return;
  try { kanalSlut_(); logJob_('mobil', 'OK', 'Beta-tiden är slut, enheterna har sin standard igen'); } catch (e) {
    var cache = CacheService.getScriptCache();
    if (!cache.get('kanal:fel')) { cache.put('kanal:fel', '1', 3600); logJob_('mobil', 'FEL', 'Tillbaka till standard: ' + e.message); }
  }
}

/** Ett val på en enhet medan tiden löper ändrar standarden, inte det som gäller just nu. false = ingen tid löper. */
function kanalStandard_(id, kanal) {
  if (!hjalpLas_('KANAL_TID', {}).till) return false;
  return hjalpAndra_('KANAL_TID', {}, function (v) {
    if (!v.till) return false;
    v.ids = (v.ids || []).filter(function (x) { return x !== id; });
    if (kanal === 'stabil') v.ids.push(id);
    return true;
  });
}

/** Lägger tiden och varje enhets standard i svaret till Mobilkontroll. */
function kanalMarkera_(mobil) {
  var v = hjalpLas_('KANAL_TID', {});
  mobil.betaTill = v.till || 0;
  (mobil.phones || []).forEach(function (p) { p.standard = v.till && (v.ids || []).indexOf(p.id) >= 0 ? 'stabil' : p.channel === 'stabil' ? 'stabil' : 'beta'; });
  return mobil;
}
