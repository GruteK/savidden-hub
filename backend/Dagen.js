/**
 * Kortet Dagen på hubbens sida Jessis grejer (web/dagen.js, Niklas 2026-12-29), efter launcherns widget Dagen.
 * Det mesta har webben redan egna åtgärder för. Här finns bara kalendern (Kalender.js), som annars bara går till launchern.
 * Bara de två som skriver lappar till varandra får den. Titlar och platser loggas aldrig.
 */

/** Action "hubbDagen": { kalender: [{ b, e, h: heldag, titel, plats, namn: kalendern }] } för i dag och i morgon. */
function apiHubbDagen_(session) {
  var jag = lappVem_(session);
  if (!jag) return { kalender: [] };
  var k = feedKalender_(), ut = [];
  if (!k) return { kalender: [] };
  function dag(ms, tz) { return Utilities.formatDate(new Date(ms), tz, 'yyyy-MM-dd'); }
  var idag = dag(Date.now(), KALENDER_TZ_), imorgon = dag(Date.parse(idag + 'T12:00:00Z') + 864e5, 'UTC');
  (k.kalendrar || []).forEach(function (kal) {
    (kal.handelser || []).forEach(function (h) {
      // Heldagar räknas i UTC-midnatt och slutar vid nästa midnatt
      var tz = h.h ? 'UTC' : KALENDER_TZ_, fran = dag(h.b, tz), till = dag(Math.max(h.b, h.e - 1), tz);
      if (till < idag || fran > imorgon) return;
      ut.push({ b: h.b, e: h.e, h: !!h.h, titel: kalJobb_(kal) ? kalTitel_(kal, h, jag) : h.titel, plats: h.plats, namn: kal.namn || '', dagar: [fran <= idag && till >= idag, fran <= imorgon && till >= imorgon] });
    });
  });
  return { kalender: ut.sort(function (a, b) { return a.b - b.b; }).slice(0, 30), fel: k.fel || null };
}
