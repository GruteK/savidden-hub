/**
 * Stäng av byggdatorn från datorkortet i Mobilkontroll (Niklas 2026-12-30): vid ett klockslag, när byggkön är klar eller när Claude är
 * klar med allt. Bara ägaren.
 *
 * Hubben når inte datorn, den lämnar bara en beställning i Drive som datorn har synkad. Vakten på datorn (gk-launcher,
 * tools/stang-av-nar-klart.ps1) läser den, väntar in det som pågår, visar en nedräkning med Ångra och skriver tillbaka hur det går.
 * Filerna kan bara leda till en sak: att datorn stängs av. Inget annat i dem körs.
 *
 * data/dator/bestallning.json  hubben skriver: { id, sort: 'tid' | 'ko' | 'claude' | '', tid: ms eller 0, skapad: ms }. Tom sort = ångrad.
 * data/dator/lage.json         datorn skriver: { id, lage, text, tid: ms }
 * data/dator/klart-<id>.json   klartecknet när Claude är klar med allt. Läggs dit av Claude, gäller bara den beställningen, och tas bort
 *                              om nytt arbete kommer. Utan en beställning från ägaren betyder filen ingenting.
 * Script Property DATOR_AV: beställningen, och slut = hur den slutade.
 */
var DATOR_SORTER_ = Object.freeze(['tid', 'ko', 'claude']);
var DATOR_SLUT_ = Object.freeze(['avbruten', 'gav upp', 'fel', 'prov klart', 'stänger av']);
var DATOR_GLOM_MS_ = 40 * 3600000;   // längre än den längsta väntan: 24 timmar till klockslaget och tre på ett bygge

function datorFil_(namn) {
  var it = dataFolder_('dator').getFilesByName(namn), ny = null;
  while (it.hasNext()) { var f = it.next(); if (!ny || f.getLastUpdated() > ny.getLastUpdated()) ny = f; }
  return ny;
}

/** Beställningen som gäller nu med datorns eget svar, eller null när ingen finns. */
function datorAvLage_() {
  var p = hjalpLas_('DATOR_AV', {}), nu = Date.now();
  if (!p.id || !p.sort || p.slut && nu - p.slutTid > 3600000 || nu - p.skapad > DATOR_GLOM_MS_) return null;
  var ut = { sort: p.sort, tid: p.tid, skapad: p.skapad, lage: p.slut || null, text: p.slutText || '', slut: !!p.slut };
  if (p.slut) { ut.sedd = p.slutTid; return ut; }
  var cache = CacheService.getScriptCache(), hit = cache.get('dator:lage'), d = null;
  if (hit) d = JSON.parse(hit);
  else {
    try { var fil = datorFil_('lage.json'); d = fil ? JSON.parse(fil.getBlob().getDataAsString('UTF-8').replace(/^\uFEFF/, '')) : {}; } catch (e) { d = {}; }   // mitt i en skrivning
    cache.put('dator:lage', JSON.stringify(d || {}), 10);
  }
  if (!d || d.id !== p.id) return ut;
  ut.lage = hjalpText_(d.lage, 20); ut.text = hjalpText_(d.text, 160); ut.sedd = Number(d.tid) || 0;
  if (DATOR_SLUT_.indexOf(ut.lage) >= 0) {
    ut.slut = true;
    hjalpAndra_('DATOR_AV', {}, function (o) { if (o.id === p.id) { o.slut = ut.lage; o.slutText = ut.text; o.slutTid = nu; } });
    logJob_('dator', 'OK', 'Nedstängning: ' + ut.lage);
  }
  return ut;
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
    // Filen skrivs under samma lås. Går det inte sparas beställningen inte heller, så att hubben aldrig visar något datorn inte får veta.
    var text = JSON.stringify(o), fil = datorFil_('bestallning.json');
    if (fil) fil.setContent(text); else dataFolder_('dator').createFile('bestallning.json', text, 'text/plain');
  });
  CacheService.getScriptCache().remove('dator:lage');
  logJob_('dator', 'OK', sort ? 'Nedstängning beställd: ' + sort : 'Nedstängning ångrad');
  return datorAvLage_();
}
