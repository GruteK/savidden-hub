/**
 * Ronnys användning av plattan (Niklas 2026-12-17), för GK Launchers widget "Ronnys platta" (feed include "ronny").
 *
 * Läser BARA fliken "Analys" i Ronnyhubs kalkylark "Ronnys Hub – data" (samma Google-konto). Ronnyhub ändras aldrig:
 * arket öppnas bara för läsning och ingenting skrivs dit. Arkets id letas upp via namnet första gången och sparas i
 * Script Property RONNY_ARK (kan också sättas för hand). Svaret cachas fem minuter.
 *
 * Analysrader: id, tid (ms), typ (tid|oppna|tryck|reakt|klar), sida, detalj, sek. Se Ronnyhubs Analys.gs.
 */

var RONNY_NAMN_ = { meddLista: 'Meddelanden', Aviseringar: 'Aviseringar', 'Idag-rutan': 'Idag', Spelmenyn: 'Spel', Quizlistan: 'Quiz' };

function ronnyArkId_() {
  var id = prop_('RONNY_ARK');
  if (id) return id;
  var it = DriveApp.getFilesByName('Ronnys Hub – data');
  while (it.hasNext()) {
    var f = it.next();
    if (f.getMimeType() === MimeType.GOOGLE_SHEETS && !f.isTrashed()) { id = f.getId(); break; }
  }
  if (!id) return '';
  PropertiesService.getScriptProperties().setProperty('RONNY_ARK', id);
  return id;
}

function ronnyNamn_(sida) { return RONNY_NAMN_[sida] || sida || 'Annat'; }

/** Sammanställning med fokus på senaste dygnet, plus en vecka bakåt per dag. */
function feedRonny_() {
  return cached_('feed:ronny', 300, function () {
    var id = ronnyArkId_();
    if (!id) return null;
    var sh = SpreadsheetApp.openById(id).getSheetByName('Analys');
    if (!sh || sh.getLastRow() < 2) return { tom: true };
    // Bara de senaste raderna behövs (raderna läggs till i tidsordning, ungefär).
    var n = sh.getLastRow() - 1, start = Math.max(0, n - 4000);
    var rader = sh.getRange(2 + start, 2, n - start, 5).getValues();   // tid, typ, sida, detalj, sek
    var nu = Date.now(), dygn = nu - 864e5, tz = 'Europe/Stockholm';
    var timmar = []; for (var i = 0; i < 24; i++) timmar.push(0);
    var dagar = {}, dagKey = function (t) { return Utilities.formatDate(new Date(t), tz, 'yyyy-MM-dd'); };
    for (var d = 6; d >= 0; d--) dagar[dagKey(nu - d * 864e5)] = 0;
    var saker = {}, reakt = [], klar = [], sek = 0, ggr = 0, senast = 0, oppnat = 0;
    rader.forEach(function (r) {
      var t = Number(r[0]), typ = String(r[1]), sida = ronnyNamn_(String(r[2] || '')), det = String(r[3] || ''), s = Number(r[4]) || 0;
      if (!t || t > nu + 6e4) return;
      if (typ === 'tid') { var dk = dagKey(t); if (dk in dagar) dagar[dk] += s; }
      if (t < dygn) return;
      if (t > senast) senast = t;
      if (typ === 'tid') {
        sek += s;
        // Fördela tiden bakåt från händelsen (den loggas när Ronny lämnar delen), timme för timme.
        var slut = t, kvar = s;
        while (kvar > 0 && slut > dygn) {
          var h = Math.floor((slut - dygn) / 36e5), timStart = dygn + h * 36e5;
          var del = Math.min(kvar, Math.max(1, (slut - timStart) / 1000));
          if (h >= 0 && h < 24) timmar[h] += del;
          kvar -= del; slut = timStart - 1;
        }
        var x = saker[sida] || (saker[sida] = { namn: sida, sek: 0, ggr: 0, detalj: {} });
        x.sek += s;
        if (det) x.detalj[det] = (x.detalj[det] || 0) + s;
      } else {
        ggr++;
        if (typ === 'oppna') { oppnat++; var y = saker[sida] || (saker[sida] = { namn: sida, sek: 0, ggr: 0, detalj: {} }); y.ggr++; }
        if (typ === 'reakt' && !/^Öppnade /.test(det)) reakt.push({ t: t, text: det.replace(/^👍 /, 'Gillade ') , sida: sida });
        if (typ === 'klar') klar.push({ t: t, text: sida + (det ? ': ' + det : '') });
      }
    });
    var lista = Object.keys(saker).map(function (k) {
      var x = saker[k], top = Object.keys(x.detalj).sort(function (a, b) { return x.detalj[b] - x.detalj[a]; })[0] || '';
      return { namn: x.namn, sek: Math.round(x.sek), ggr: x.ggr, mest: top };
    }).filter(function (x) { return x.sek > 0 || x.ggr > 0; })
      .sort(function (a, b) { return (b.sek - a.sek) || (b.ggr - a.ggr); }).slice(0, 8);
    reakt.sort(function (a, b) { return b.t - a.t; });
    klar.sort(function (a, b) { return b.t - a.t; });
    return {
      sek: Math.round(sek), handelser: ggr, oppnat: oppnat, senast: senast || null,
      timmar: timmar.map(function (v) { return Math.round(v); }),          // 24 timmar, äldst först, sista = timmen som pågår
      saker: lista,
      reakt: reakt.slice(0, 5).map(function (r) { return { t: r.t, text: r.text }; }),
      klar: klar.slice(0, 5),
      vecka: Object.keys(dagar).map(function (k) { return { d: k, sek: Math.round(dagar[k]) }; })
    };
  });
}

/**
 * Vad familjen har gjort för Ronny senaste veckan (Niklas 2026-12-17, Översiktens insiktskort).
 * Läser BARA flikarna Innehall, Meddelanden, Besok och Anvandare i Ronnyhubs ark; ingenting skrivs dit.
 * Meddelandenas text och ljud skickas aldrig vidare, bara vem och när.
 */
function ronnyFamilj_() {
  return cached_('oversikt:ronnyFamilj', 300, function () {
    var id = ronnyArkId_();
    if (!id) return null;
    var ss = SpreadsheetApp.openById(id), nu = Date.now(), vecka = nu - 7 * 864e5, tz = 'Europe/Stockholm';
    function flik(namn, kol) {
      var sh = ss.getSheetByName(namn);
      if (!sh || sh.getLastRow() < 2) return [];
      var n = sh.getLastRow() - 1, start = Math.max(0, n - 1500);
      return sh.getRange(2 + start, 1, n - start, kol).getValues();
    }
    var namn = {};
    flik('Anvandare', 2).forEach(function (r) { if (r[0]) namn[String(r[0])] = String(r[1] || r[0]); });
    var vem = function (x) { return namn[String(x)] || 'Någon'; };
    var TYP = { quiz: 'ett quiz', bildspel: 'ett bildspel', minne: 'ett minnesspel', veckans: 'veckans fråga' };
    // Innehall: id, typ, titel, ikon, skapare, status, dold, fast, prio, skapad, andrad
    var skapat = flik('Innehall', 11).filter(function (r) {
      return r[0] && String(r[4]) !== 'ronny' && Math.max(Number(r[9]) || 0, Number(r[10]) || 0) >= vecka && r[6] !== true;
    }).map(function (r) {
      var ny = (Number(r[9]) || 0) >= vecka;
      return { vem: vem(r[4]), vad: TYP[String(r[1])] || String(r[1]), titel: String(r[2] || '').slice(0, 80), t: Math.max(Number(r[9]) || 0, Number(r[10]) || 0), ny: ny, live: String(r[5]) === 'live' };
    }).sort(function (a, b) { return b.t - a.t; });
    // Meddelanden: id, vem, text, skapad (texten läses inte)
    var medd = flik('Meddelanden', 4).filter(function (r) { return r[0] && Number(r[3]) >= vecka && String(r[1]) !== 'ronny'; })
      .map(function (r) { return { vem: vem(r[1]), t: Number(r[3]) }; }).sort(function (a, b) { return b.t - a.t; });
    // Besok: id, vem, vilka, datum, tid, text, skapad. Kommande besök de närmaste två veckorna.
    var idag = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd'), sen = Utilities.formatDate(new Date(nu + 14 * 864e5), tz, 'yyyy-MM-dd');
    var besok = flik('Besok', 5).filter(function (r) {
      var d = String(r[3]).replace(/^'/, '');
      return r[0] && d >= idag && d <= sen;
    }).map(function (r) {
      return { vem: vem(r[1]), vilka: String(r[2] || '').slice(0, 60), datum: String(r[3]).replace(/^'/, ''), tid: String(r[4] || '').replace(/^'/, '') };
    }).sort(function (a, b) { return a.datum < b.datum ? -1 : a.datum > b.datum ? 1 : 0; });
    return { skapat: skapat.slice(0, 12), meddelanden: medd.slice(0, 20), besok: besok.slice(0, 6) };
  });
}
