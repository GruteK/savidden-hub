/**
 * Favoriterna i Smarta hem (Niklas 2027-01-02): vilka enheter var och en har valt till kortet Favoriter, i sin egen ordning. De följer
 * inloggningen, så att det man väljer på datorn också ligger framme på plattan och telefonen.
 *
 * data/delat/favoriter.json: { v, u: { användare: [id, …] } }. Bara enheternas id sparas. Vad man får se och styra avgörs som förut av
 * nedisDevices, hogtalare och nedisSet, aldrig av den här listan.
 */
var FAV_MAX_ = 60;

/** Action "smartFavoriter". params: { gor: 'las' } eller { gor: 'satt', ids }. Vem det gäller kommer ur inloggningen, aldrig ur anropet. */
function apiSmartFavoriter_(params, session) {
  var vem = 'u_' + session.user, o;
  if (String(params.gor || 'las') === 'satt') {
    var ids = Array.isArray(params.ids) ? params.ids.map(String) : null;
    if (!ids || ids.length > FAV_MAX_) throw httpError_(400, 'Högst ' + FAV_MAX_ + ' favoriter');
    ids = ids.filter(function (id, i) { return ids.indexOf(id) === i; });
    if (ids.some(function (id) { return !/^[\w:.-]{1,80}$/.test(id); })) throw httpError_(400, 'Ogiltigt enhets-id');
    o = delatAndra_('favoriter', '', function (d) {
      d.u = d.u || {};
      if (JSON.stringify(d.u[vem]) === JSON.stringify(ids)) return false;
      d.u[vem] = ids;
    }, true);
  } else o = delatLas_('favoriter');
  return { ids: o.u && o.u[vem] || [] };
}
