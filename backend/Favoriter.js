/**
 * Favoriterna i Smarta hem (Niklas 2027-01-02): vilka enheter var och en har valt till kortet Favoriter, i sin egen ordning. De följer
 * inloggningen, så att det man väljer på datorn också ligger framme på plattan och telefonen.
 *
 * data/delat/favoriter.json: { v, u: { användare: [id, …] } }. Bara enheternas id sparas. Vad man får se och styra avgörs som förut av
 * nedisDevices, hogtalare och nedisSet, aldrig av den här listan.
 */
var FAV_MAX_ = 60;

/** Sparar listan för en person. enhet = launchern som ändrade, tomt från hubbens sida: den väcks inte själv. */
function favSatt_(nyckel, lista, enhet) {
  var ids = Array.isArray(lista) ? lista.map(String) : null;
  if (!ids || ids.length > FAV_MAX_) throw httpError_(400, 'Högst ' + FAV_MAX_ + ' favoriter');
  ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
  if (ids.some(function (id) { return !/^[\w:.-]{1,80}$/.test(id); })) throw httpError_(400, 'Ogiltigt enhets-id');
  return delatAndra_('favoriter', enhet, function (d) {
    d.u = d.u || {};
    if (JSON.stringify(d.u[nyckel]) === JSON.stringify(ids)) return false;
    d.u[nyckel] = ids;
  }, true);
}

/** Action "smartFavoriter". params: { gor: 'las' } eller { gor: 'satt', ids }. Vem det gäller kommer ur inloggningen, aldrig ur anropet. */
function apiSmartFavoriter_(params, session) {
  var vem = 'u_' + session.user, o = String(params.gor || 'las') === 'satt' ? favSatt_(vem, params.ids, '') : delatLas_('favoriter');
  return { ids: o.u && o.u[vem] || [] };
}

/** Nyckeln i filen för launcherns "niklas" eller "jessi". Inloggningens namn är det som gäller, samma som hubbens sida använder. */
function favNyckel_(vem) {
  if (vem === 'niklas') return 'u_' + hubOwner_();
  var namn = Object.keys(PropertiesService.getScriptProperties().getProperties()).filter(function (k) { return /^HUB_HASH_jess/.test(k); }).sort()[0];
  if (!namn) throw httpError_(404, 'Personen har ingen inloggning');
  return 'u_' + namn.slice('HUB_HASH_'.length);
}

/**
 * Action "favoriter" från launchern (Niklas 2027-01-02: samma favoriter som widget på telefonen och kort på plattan).
 * params: { enhet, vem: 'niklas' | 'jessi', gor: 'las' | 'satt' | 'hogtalare' | 'styr', ids }. Svarar med ämnets nummer och personens val.
 * 'hogtalare' ger också högtalarnas läge (och väcker plattan, se hogtSe_). 'styr' ändrar en högtalare { id, g, v } och får bara komma
 * från ägarens egna enheter: de som har Enheternas status ikryssad, vilket aldrig ingår i "allt" (MOBIL_VALJS_).
 */
function feedFavoriter_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  var vem = String(params.vem || ''), gor = String(params.gor || 'las'), far = !!(enhet && enhet.delar && enhet.delar.indexOf('enheter') >= 0);
  if (LAPP_VEM_.indexOf(vem) < 0) throw httpError_(400, 'Okänd person');
  if (gor === 'styr') {
    if (!far) throw httpError_(403, 'Högtalarna styrs bara från Niklas enheter');
    return hogtStyr_({ id: params.id, g: params.g, v: params.v });
  }
  if (gor === 'hogtalare') { var h = hogtSe_(); return { t: h.t, styr: far, enheter: h.enheter }; }
  var o = gor === 'satt' ? favSatt_(favNyckel_(vem), params.ids, delatEnhetId_(params, enhet)) : delatLas_('favoriter');
  return { v: Number(o.v) || 0, ids: o.u && o.u[favNyckel_(vem)] || [] };
}
