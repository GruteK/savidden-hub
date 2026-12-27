/**
 * Var hemmet ligger, för tjänster som svarar för en plats (Trafik.js, Solprognos.js, Pollen.js). Läget står aldrig i repot och
 * skickas aldrig till webbsidan: det kommer ur inställningen HEM_PLATS, annars ur adressen hos Tibber.
 */
var PLATS_CACHE_ = ['plats:hem'];

/** { lat, lon } avrundat till två decimaler (ungefär en kilometer), eller null när läget inte är känt. */
function hemPlats_() {
  var m = /^(\d{2}(?:\.\d+)?)\s*,\s*(\d{1,2}(?:\.\d+)?)$/.exec(prop_('HEM_PLATS'));
  if (m) return { lat: roundTo_(Number(m[1]), 2), lon: roundTo_(Number(m[2]), 2) };
  var a = hemAdress_();
  return a.lat ? { lat: a.lat, lon: a.lon } : null;
}

/** Länets namn ("Stockholms län"), eller null. HEM_LAN går före postnumret hos Tibber. */
function hemLan_() {
  return prop_('HEM_LAN') || hemAdress_().lan || null;
}

/** Läge och län ur adressen hos Tibber. Sparas sex timmar. Bara det avrundade läget och länet sparas, inte adressen. */
function hemAdress_() {
  return cached_('plats:hem', 21600, function () {
    var a = tibberQuery_('query($id: ID!) { viewer { home(id: $id) { address { postalCode latitude longitude } } } }',
      { id: tibberHomeId_() }, true).viewer.home.address || {};
    var lat = Number(a.latitude), lon = Number(a.longitude), nr = Number(String(a.postalCode || '').replace(/\D/g, '').slice(0, 2));
    return {
      lat: lat ? roundTo_(lat, 2) : null, lon: lon ? roundTo_(lon, 2) : null,
      // Postnummer följer inte länen överallt. Bara de som säkert gör det räknas, för övriga sätts HEM_LAN.
      lan: (nr >= 10 && nr <= 19) || nr === 76 ? 'Stockholms län' : null
    };
  });
}
