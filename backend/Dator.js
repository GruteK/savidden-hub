/**
 * Stäng av byggdatorn från datorkortet i Mobilkontroll (Niklas 2026-12-30): vid ett klockslag, när byggkön är klar eller när Claude är
 * klar med allt. Bara ägaren.
 *
 * Hubben når inte datorn. Vakten på datorn (gk-launcher, tools/stang-av-nar-klart.ps1) frågar hubben en gång i minuten, och var 15:e
 * sekund medan något är beställt (action "datorvakt"). Den väntar in det som pågår, visar en nedräkning med Ångra och berättar hur det går.
 * Frågorna går inte via Drive-synken på datorn: den kan ligga 40 minuter efter, och då kommer Ångra för sent (sågs 2026-12-30).
 *
 * Vakten har en egen hemlighet som den skapar själv. Bara dess SHA-256 lämnas, i data/dator/nyckel.json i ägarens Drive, dit bara ägaren
 * kan skriva. Med den går det bara att läsa beställningen och berätta läget, inte att beställa något.
 *
 * data/dator/bestallning.json  kopia av beställningen, så att Claude kan se den: { id, sort: 'tid' | 'ko' | 'claude' | '', tid, skapad, slut }
 * data/dator/klart-<id>.json   klartecknet när Claude är klar med allt. Läggs dit av Claude, gäller bara den beställningen, och tas bort
 *                              om nytt arbete kommer. Utan en beställning från ägaren betyder filen ingenting.
 * Script Properties: DATOR_AV (beställningen, och slut = hur den slutade), DATOR_VAKT (vaktens SHA-256).
 *
 * Strömsparläge och väckning (Niklas 2026-12-31): beställningen kan också försätta datorn i strömsparläge (hur: 'vila'). Det kräver att vakten
 * är minst version 2, för en äldre hade stängt av i stället. Knappen Väck datorn: hubben når inte hemmanätet, så någon av våra egna enheter som
 * är hemma får datorns nätverksadress i svaret till Fjärrhjälp och skickar väckningssignalen (datorWol_). Niklas väcker den med knappen, eller
 * ber Claude göra det för ett bygge (Niklas 2026-12-31). Ett bygge väcker aldrig datorn av sig själv.
 * Den väcks bara ur ett strömsparläge som är beställt i hubben, aldrig när den är avstängd (Niklas 2026-12-31: "bara väcka från strömsparläge").
 * Signalen kan bara väcka datorn, inte logga in eller köra något.
 * data/dator/vack-<vad som helst>.json  Claude lägger filen här när Niklas har bett om det. Hubben tittar bara när datorn sover, och tar bort filen.
 * Script Properties: DATOR_PC { v, mac } från vakten, DATOR_VACK { tid, av: enheten som fick uppdraget, klar: när datorn svarade }.
 */
var DATOR_SORTER_ = Object.freeze(['tid', 'ko', 'claude']);
var DATOR_SLUT_ = Object.freeze(['avbruten', 'gav upp', 'fel', 'prov klart', 'stänger av', 'sover']);
var DATOR_VACK_MS_ = 10 * 60000;   // så länge försöker enheterna väcka datorn
var DATOR_VACK_APP_ = 25;   // Fjärrhjälp som kan skicka väckningssignalen
var DATOR_GLOM_MS_ = 40 * 3600000;   // längre än den längsta väntan: 24 timmar till klockslaget och tre på ett bygge

/** Filer i papperskorgen räknas inte: så tar Claude tillbaka ett klartecken. */
function datorFil_(namn) {
  var it = dataFolder_('dator').getFilesByName(namn);
  while (it.hasNext()) { var f = it.next(); if (!f.isTrashed()) return f; }
  return null;
}

/** Kopian till Claude. Ägarens val gäller även om Drive krånglar, utom när Claude måste kunna läsa det. */
function datorKopia_(p) {
  try {
    var text = JSON.stringify(p), fil = datorFil_('bestallning.json');
    if (fil) fil.setContent(text); else dataFolder_('dator').createFile('bestallning.json', text, 'text/plain');
  } catch (e) { if (p.sort === 'claude' && !p.slut) throw e; console.error('Dator: ' + e.message); }
}

/** Beställningen när den fortfarande gäller, annars null. */
function datorAktiv_(p) { return p.id && p.sort && !p.slut && Date.now() - p.skapad < DATOR_GLOM_MS_ ? p : null; }

/** Beställningen med datorns eget svar, eller null när ingen finns. Hur den slutade visas en timme. */
function datorAvLage_() {
  var p = hjalpLas_('DATOR_AV', {});
  if (p.vaknat) return null;
  if (p.slut && p.sort && Date.now() - p.slutTid < 3600000) return { sort: p.sort, hur: p.hur || 'av', tid: p.tid, skapad: p.skapad, lage: p.slut, text: p.slutText || '', sedd: p.slutTid, slut: true };
  if (!datorAktiv_(p)) return null;
  var d = JSON.parse(CacheService.getScriptCache().get('dator:lage') || 'null'), har = d && d.id === p.id;
  return { sort: p.sort, hur: p.hur || 'av', tid: p.tid, skapad: p.skapad, lage: har ? d.lage : null, text: har ? d.text : '', sedd: har ? d.tid : 0, slut: false };
}

/** Sover datorn, så vitt hubben vet? vaknat sätts när vakten hörs av igen (datorSedd_). */
function datorSover_(p) { return p.slut === 'sover' && !p.vaknat; }

/** Vad datorn klarar och om den väcks just nu: { vila, vack, sover: sedan när, 0 = nej, vackt: null | { tid, av, nej: vad som hindrade en enhet, klar } }. */
function datorPc_() {
  var pc = hjalpLas_('DATOR_PC', {}), v = hjalpLas_('DATOR_VACK', {}), p = hjalpLas_('DATOR_AV', {});
  return { vila: pc.v >= 2, vack: !!pc.mac && datorSover_(p), sover: datorSover_(p) ? p.slutTid : 0,
    vackt: v.tid && Date.now() - v.tid < 2 * DATOR_VACK_MS_ ? { tid: v.tid, av: v.av || '', nej: v.nej || '', klar: v.klar || 0 } : null };
}

/** Knappen Väck datorn. Våra enheter väcks via Firebase så att de frågar hubben nu, annars tar det upp till tre minuter. */
function datorVack_(vem) {
  if (!hjalpLas_('DATOR_PC', {}).mac) throw httpError_(400, 'Datorn har inte lämnat sin nätverksadress än. Den behöver vara på en gång först.');
  if (!datorSover_(hjalpLas_('DATOR_AV', {}))) throw httpError_(400, 'Datorn går bara att väcka ur strömsparläge');
  var alla = hjalpLas_('HJALP_ENHETER', {}), vara = Object.keys(alla).filter(function (id) { return alla[id].grupp === 'vara' && alla[id].status === 'godkand' && !alla[id].av; });
  if (!vara.length) throw httpError_(400, 'Ingen enhet hemma kan skicka väckningen');
  hjalpAndra_('DATOR_VACK', {}, function (v) { v.tid = Date.now(); delete v.av; delete v.klar; delete v.sett; delete v.nej; });
  vara.forEach(function (id) { fbVack_(id, true); });
  logJob_('dator', 'OK', 'Väckning beställd' + (vem ? ' av ' + vem : ''));
  return datorPc_();
}

/** Har Claude bett om en väckning? Mappen läses högst varannan minut, bara när datorn sover, och en fil äldre än en halvtimme gäller inte. */
function datorVackFil_(nu) {
  var cache = CacheService.getScriptCache();
  if (cache.get('dator:vackkoll')) return false;
  cache.put('dator:vackkoll', '1', 110);
  try {
    var it = dataFolder_('dator').searchFiles("title contains 'vack-' and trashed = false"), ja = false;
    while (it.hasNext()) {
      var f = it.next();
      if (!/^vack-[\w-]*\.json$/.test(f.getName())) continue;
      if (nu - f.getDateCreated().getTime() < 30 * 60000) ja = true;
      f.setTrashed(true);
    }
    return ja;
  } catch (e) { console.error('Dator: ' + e.message); return false; }
}

/** Delen av svaret till Fjärrhjälp när datorn ska väckas: { mac } eller null. las = hjalpLasAlla_. Hubben ser inte vilket wifi enheten är på, så alla våra försöker. */
function datorWol_(e, req, las, nu) {
  var v = las('DATOR_VACK', {}), pc = las('DATOR_PC', {});
  if (!pc.mac || e.grupp !== 'vara') return null;
  var app = Number((req.appar || {})[HJALP_APP_]) || 0, hinder = !req.wifi ? 'är inte på wifi' : !(app >= DATOR_VACK_APP_) ? 'har Fjärrhjälp 1.' + app + ', 1.' + DATOR_VACK_APP_ + ' behövs' : '';
  var pagar = v.tid && !v.klar && nu - v.tid <= DATOR_VACK_MS_;
  if (!pagar && !hinder && datorSover_(las('DATOR_AV', {})) && datorVackFil_(nu)) { datorVack_('Claude'); v = hjalpLas_('DATOR_VACK', {}); pagar = true; }
  if (!pagar) return null;
  datorVackSvar_(v, hjalpText_(e.namn || e.modell || 'En enhet', 60), hinder);
  return hinder ? null : { mac: pc.mac };
}

/** Sparar och loggar en gång per väckning vilken enhet som hämtade signalen, eller vad som hindrade den. Utan det gick det inte att se varför datorn sov vidare (2026-12-31). */
function datorVackSvar_(v, namn, hinder) {
  var rad = namn + ' ' + (hinder || 'hämtade signalen'), ny = false;
  if ((v.sett || []).indexOf(rad) >= 0) return;
  hjalpAndra_('DATOR_VACK', {}, function (o) {
    if (o.tid !== v.tid || (o.sett || []).indexOf(rad) >= 0) return;
    ny = true;
    o.sett = (o.sett || []).concat(rad).slice(-8);
    if (hinder) o.nej = rad; else if (!o.av) o.av = namn;
  });
  if (ny) logJob_('dator', hinder ? 'INFO' : 'OK', 'Väckning: ' + rad);
}

/** Action "datorAv". params: { gor: 'las' | 'satt' | 'avbryt', sort, hur: 'av' | 'vila', tid: ms }. Svarar som datorAvLage_. gor 'pc' och 'vack' svarar som datorPc_. */
function apiDatorAv_(session, params) {
  requireOwner_(session);
  var gor = String(params.gor || 'las'), nu = Date.now(), sort = '', tid = 0;
  if (gor === 'las') return datorAvLage_();
  if (gor === 'pc') return datorPc_();
  if (gor === 'vack') return datorVack_();
  var hur = params.hur === 'vila' ? 'vila' : 'av';
  if (gor === 'satt') {
    sort = String(params.sort || '');
    if (DATOR_SORTER_.indexOf(sort) < 0) throw httpError_(400, 'Okänt val');
    if (hur === 'vila' && !(hjalpLas_('DATOR_PC', {}).v >= 2)) throw httpError_(400, 'Vakten på datorn behöver uppdateras först');
    if (sort === 'tid') {
      tid = Math.round(Number(params.tid));
      if (!(tid > nu + 60000 && tid < nu + 24 * 3600000 + 60000)) throw httpError_(400, 'Välj en tid inom det närmaste dygnet');
    }
  } else if (gor !== 'avbryt') throw httpError_(400, 'Okänd åtgärd');
  hjalpAndra_('DATOR_AV', {}, function (o) {
    Object.keys(o).forEach(function (k) { delete o[k]; });
    Object.assign(o, { id: Utilities.getUuid(), sort: sort, hur: hur, tid: tid, skapad: nu });
    datorKopia_(o);
  });
  logJob_('dator', 'OK', sort ? (hur === 'vila' ? 'Strömsparläge beställt: ' : 'Nedstängning beställd: ') + sort : 'Nedstängning ångrad');
  return datorAvLage_();
}

/** Är det vakten som frågar? Ny hemlighet (ny installation) hämtas ur ägarens Drive, högst en gång i minuten. */
function datorVaktOk_(hemlig) {
  if (!/^[0-9a-f]{64}$/.test(hemlig)) return false;
  var hash = sha256Hex_(hemlig), cache = CacheService.getScriptCache();
  if (prop_('DATOR_VAKT') === hash) return true;
  if (cache.get('dator:nyckel')) return false;
  cache.put('dator:nyckel', '1', 60);
  var fil = datorFil_('nyckel.json'), ny = '';
  try { ny = fil ? String(JSON.parse(fil.getBlob().getDataAsString('UTF-8').replace(/^\uFEFF/, '')).sha256 || '') : ''; } catch (e) { return false; }
  if (ny !== hash) return false;
  PropertiesService.getScriptProperties().setProperty('DATOR_VAKT', hash);
  logJob_('dator', 'OK', 'Vakten på datorn är kopplad');
  return true;
}

/** Datorn är vaken och frågar: minns vad den klarar och om det var vi som väckte den. Svarar om den ska hållas vaken. */
function datorSedd_(r, nu) {
  // Den hinner fråga en sista gång innan den somnar
  var a = hjalpLas_('DATOR_AV', {});
  if (datorSover_(a) && nu - a.slutTid > 60000) hjalpAndra_('DATOR_AV', {}, function (o) { if (o.id === a.id) o.vaknat = nu; });
  var pc = hjalpLas_('DATOR_PC', {}), mac = String(r.mac || '').toUpperCase(), ver = Math.floor(Number(r.v)) || 1;
  if (!/^([0-9A-F]{2}-){5}[0-9A-F]{2}$/.test(mac)) mac = pc.mac || '';
  if (pc.v !== ver || (pc.mac || '') !== mac) PropertiesService.getScriptProperties().setProperty('DATOR_PC', JSON.stringify({ v: ver, mac: mac }));
  var v = hjalpLas_('DATOR_VACK', {});
  if (v.tid && !v.klar && nu - v.tid < 2 * DATOR_VACK_MS_) {
    hjalpAndra_('DATOR_VACK', {}, function (o) { if (o.tid === v.tid) o.klar = nu; });
    v.klar = nu;
    logJob_('dator', 'OK', 'Datorn vaknade efter ' + Math.round((nu - v.tid) / 1000) + ' s');
  }
  return !!v.klar && nu - v.klar < 24 * 3600000;
}

/**
 * Action "datorvakt". req: { hemlig, params: { id, lage, text, v, mac } } där id, lage och text är hur det går med beställningen vakten arbetar med,
 * v vaktens version och mac datorns nätverksadress. Svarar { best: null | { id, sort, hur, tid, alder: ms, klart }, hall }. hall = Niklas har väckt den, så den ska inte somna om av sig själv. klart = Claude har lagt sitt klartecken för just den.
 */
function feedDatorvakt_(req) {
  if (!datorVaktOk_(String(req.hemlig || ''))) throw httpError_(401, 'Vakten är inte kopplad');
  feedRateLimit_('datorvakt', 500);   // efter kontrollen, så att ingen annan kan äta upp vaktens tak
  var r = req.params && typeof req.params === 'object' ? req.params : {}, p = hjalpLas_('DATOR_AV', {}), nu = Date.now();
  var hall = datorSedd_(r, nu);
  if (!datorAktiv_(p)) return { best: null, hall: hall };
  if (r.lage && r.id === p.id) {
    var lage = hjalpText_(r.lage, 20), text = hjalpText_(r.text, 160);
    if (DATOR_SLUT_.indexOf(lage) >= 0) {
      hjalpAndra_('DATOR_AV', {}, function (o) {
        if (o.id !== p.id) return;
        o.slut = lage; o.slutText = text; o.slutTid = nu;
        datorKopia_(o);
      });
      logJob_('dator', 'OK', 'Nedstängning: ' + lage);
      if (lage === 'sover' || lage === 'stänger av') { PropertiesService.getScriptProperties().deleteProperty('DATOR_VACK'); hall = false; }
      return { best: null, hall: hall };
    }
    CacheService.getScriptCache().put('dator:lage', JSON.stringify({ id: p.id, lage: lage, text: text, tid: nu }), 21600);
  }
  return { hall: hall, best: { id: p.id, sort: p.sort, hur: p.hur || 'av', tid: p.tid, alder: nu - p.skapad, klart: p.sort === 'claude' && !!datorFil_('klart-' + p.id + '.json') } };
}
