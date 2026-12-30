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
 */
var DATOR_SORTER_ = Object.freeze(['tid', 'ko', 'claude']);
var DATOR_SLUT_ = Object.freeze(['avbruten', 'gav upp', 'fel', 'prov klart', 'stänger av']);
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
  if (p.slut && p.sort && Date.now() - p.slutTid < 3600000) return { sort: p.sort, tid: p.tid, skapad: p.skapad, lage: p.slut, text: p.slutText || '', sedd: p.slutTid, slut: true };
  if (!datorAktiv_(p)) return null;
  var d = JSON.parse(CacheService.getScriptCache().get('dator:lage') || 'null'), har = d && d.id === p.id;
  return { sort: p.sort, tid: p.tid, skapad: p.skapad, lage: har ? d.lage : null, text: har ? d.text : '', sedd: har ? d.tid : 0, slut: false };
}

/** Action "datorAv". params: { gor: 'las' | 'satt' | 'avbryt', sort, tid: ms }. Svarar som datorAvLage_. */
function apiDatorAv_(session, params) {
  requireOwner_(session);
  var gor = String(params.gor || 'las'), nu = Date.now(), sort = '', tid = 0;
  if (gor === 'las') return datorAvLage_();
  if (gor === 'satt') {
    sort = String(params.sort || '');
    if (DATOR_SORTER_.indexOf(sort) < 0) throw httpError_(400, 'Okänt val');
    if (sort === 'tid') {
      tid = Math.round(Number(params.tid));
      if (!(tid > nu + 60000 && tid < nu + 24 * 3600000 + 60000)) throw httpError_(400, 'Välj en tid inom det närmaste dygnet');
    }
  } else if (gor !== 'avbryt') throw httpError_(400, 'Okänd åtgärd');
  hjalpAndra_('DATOR_AV', {}, function (o) {
    Object.keys(o).forEach(function (k) { delete o[k]; });
    Object.assign(o, { id: Utilities.getUuid(), sort: sort, tid: tid, skapad: nu });
    datorKopia_(o);
  });
  logJob_('dator', 'OK', sort ? 'Nedstängning beställd: ' + sort : 'Nedstängning ångrad');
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

/**
 * Action "datorvakt". req: { hemlig, params: { id, lage, text } } där id, lage och text är hur det går med beställningen vakten arbetar med.
 * Svarar { best: null | { id, sort, tid, alder: ms, klart } }. klart = Claude har lagt sitt klartecken för just den.
 */
function feedDatorvakt_(req) {
  if (!datorVaktOk_(String(req.hemlig || ''))) throw httpError_(401, 'Vakten är inte kopplad');
  feedRateLimit_('datorvakt', 500);   // efter kontrollen, så att ingen annan kan äta upp vaktens tak
  var r = req.params && typeof req.params === 'object' ? req.params : {}, p = hjalpLas_('DATOR_AV', {}), nu = Date.now();
  if (!datorAktiv_(p)) return { best: null };
  if (r.lage && r.id === p.id) {
    var lage = hjalpText_(r.lage, 20), text = hjalpText_(r.text, 160);
    if (DATOR_SLUT_.indexOf(lage) >= 0) {
      hjalpAndra_('DATOR_AV', {}, function (o) {
        if (o.id !== p.id) return;
        o.slut = lage; o.slutText = text; o.slutTid = nu;
        datorKopia_(o);
      });
      logJob_('dator', 'OK', 'Nedstängning: ' + lage);
      return { best: null };
    }
    CacheService.getScriptCache().put('dator:lage', JSON.stringify({ id: p.id, lage: lage, text: text, tid: nu }), 21600);
  }
  return { best: { id: p.id, sort: p.sort, tid: p.tid, alder: nu - p.skapad, klart: p.sort === 'claude' && !!datorFil_('klart-' + p.id + '.json') } };
}
