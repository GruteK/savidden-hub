/**
 * Niklas missade samtal i launcherns Dagen, från telefonen till Niklas konto på plattan (Niklas 2027-01-01: "ja skicka det dit").
 * Det som svepts bort på den ena enheten släcks på den andra.
 *
 * Telefonen skickar namn, kategori och tid, ALDRIG numret. Allt som ser ut som ett nummer tas bort även här. Samtalen slängs så fort de
 * är sedda, och annars efter sju dagar. data/delat/missadeNiklas.json: { v, sett: ms, lista: [{ id, tid, antal, namn, slag }] }.
 * sett = alla samtal till och med den tiden är sedda.
 */
var MISSADE_AMNE_ = 'missadeNiklas', MISSADE_MAX_ = 20, MISSADE_MS_ = 7 * 86400000;

function missadeRad_(r) {
  r = r && typeof r === 'object' ? r : {};
  var id = Number(r.id), tid = Number(r.tid), antal = Number(r.antal);
  if (!(id >= 0 && id % 1 === 0 && tid > 0 && tid % 1 === 0)) return null;
  var namn = typeof r.namn === 'string' ? r.namn.trim().slice(0, 80) : '';
  if (!namn || namn.replace(/\D/g, '').length >= 5) namn = null;
  return { id: id, tid: tid, antal: antal >= 1 && antal <= 999 ? Math.floor(antal) : 1, namn: namn, slag: String(r.slag || '').replace(/\d/g, '').slice(0, 30) || 'Okänt nummer' };
}

function missadeKvar_(lista, sett) {
  var fran = Math.max(sett, Date.now() - MISSADE_MS_);
  return (lista || []).filter(function (r) { return r.tid > fran; });
}

/**
 * Action "missade" från launchern. params: { enhet, sett: ms, lista: [...] }. Utan sett och lista läses det bara. lista ersätter den förra.
 * Tiden går aldrig bakåt, så det gör inget om ett gammalt anrop kommer fram sent eller två gånger.
 */
function feedMissade_(params, enhet) {
  params = params && typeof params === 'object' ? params : {};
  // En annan persons telefon med Samtal: hennes samtal ska inte hit, och det hon sett ska inte släcka Niklas (2027-01-02).
  if ((params.sett || params.lista) && niklasEnhet_(delatEnhetId_(params, enhet)) === false) return { v: Number(delatLas_(MISSADE_AMNE_).v) || 0, sett: 0, lista: [] };
  var sett = Number(params.sett) || 0, ny = Array.isArray(params.lista) ? params.lista.slice(0, MISSADE_MAX_).map(missadeRad_).filter(Boolean) : null, o;
  // En tid långt fram skulle dölja alla kommande samtal.
  if (sett < 0 || sett % 1 || sett > Date.now() + 600000) throw httpError_(400, 'Ogiltig tid');
  if (!sett && !ny) o = delatLas_(MISSADE_AMNE_);
  else o = delatAndra_(MISSADE_AMNE_, delatEnhetId_(params, enhet), function (o) {
    var fore = JSON.stringify([Number(o.sett) || 0, o.lista || []]);
    var tid = Math.max(Number(o.sett) || 0, sett), lista = missadeKvar_(ny || o.lista, tid);
    if (JSON.stringify([tid, lista]) === fore) return false;
    o.sett = tid; o.lista = lista;
  }, true);
  return { v: Number(o.v) || 0, sett: Number(o.sett) || 0, lista: missadeKvar_(o.lista, Number(o.sett) || 0) };
}
