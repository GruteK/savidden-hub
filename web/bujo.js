/* Bujosidor i A5 att skriva ut (Niklas 2026-12-29): dagarna, bildlisterna och själva sidorna. Allt räknas ut här, inget hämtas.
 * Används av utskrift.html, som både är förhandsvisningen i kortet Utskrifter (jessi.js) och sidan som skrivs ut.
 * Varje sida är en egen SVG i millimeter, så att strecken blir skarpa och måtten rätta. Klockan i webbläsaren spelar ingen roll:
 * datum är alltid UTC kl 12. */
(function () {
  'use strict';
  var DYGN = 864e5, B = 148, H = 210;
  var DAGAR = ['Måndag', 'Tisdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lördag', 'Söndag'];
  var MAN = ['Januari', 'Februari', 'Mars', 'April', 'Maj', 'Juni', 'Juli', 'Augusti', 'September', 'Oktober', 'November', 'December'];
  /* Almanackans namnlängd med de sex namnen som är nya från 2027. En rad per månad, en ruta per dag. Listan utan de nya: hdjarv/dagens-namn (MIT). */
  var NAMN = [
    '|Svea|Alfred, Alfrida|Rut|Hanna, Hannele|Kasper, Melker, Baltsar|August, Augusta|Erland|Gunnar, Gunder|Sigurd, Sigbritt|Jan, Jannike|Frideborg, Fridolf|Knut|Felix, Felicia|Laura, Lorentz|Hjalmar, Helmer|Anton, Tony|Hilda, Hildur|Henrik|Fabian, Sebastian|Agnes, Agneta|Vincent, Viktor|Frej, Freja|Erika, Eira|Paul, Pål|Bodil, Boel|Göte, Göta|Karl, Karla|Diana|Gunilla, Gunhild|Ivar, Joar',
    'Max, Maximilian||Disa, Hjördis|Ansgar, Anselm|Agata, Agda|Dorotea, Doris|Rikard, Dick|Berta, Bert|Fanny, Franciska|Iris|Yngve, Inge|Evelina, Evy|Agne, Ove|Valentin|Sigfrid|Julia, Julius|Alexandra, Sandra|Frida, Fritiof|Gabriella, Ella|Vivianne|Hilding|Pia|Torsten, Torun|Mattias, Mats|Sigvard, Sivert|Torgny, Torkel|Lage|Maria|',
    'Albin, Elvira|Ernst, Erna|Gunborg, Gunvor|Adrian, Adriana|Tora, Tove|Ebba, Ebbe|Camilla|Siv|Torbjörn, Torleif|Edla, Ada|Edvin, Egon|Viktoria|Greger|Matilda, Maud|Kristoffer, Christel|Herbert, Gilbert|Gertrud|Edvard, Edmund|Josef, Josefina|Joakim, Kim|Bengt|Kennet, Kent|Gerda, Gerd|Gabriel, Rafael||Emanuel|Rudolf, Ralf|Malkolm, Morgan|Jonas, Jens|Holger, Holmfrid|Ester',
    'Harald, Hervor|Gudmund, Ingemund|Ferdinand, Nanna|Marianne, Marlene|Irene, Irja|Vilhelm, William|Irma, Irmelin|Nadja, Tanja|Otto, Ottilia|Ingvar, Ingvor|Ulf, Ylva|Liv|Artur, Douglas|Tiburtius|Olivia, Oliver|Patrik, Patricia|Elias, Elis|Valdemar, Volmar|Olaus, Ola|Amalia, Amelie|Anneli, Annika|Allan, Glenn|Georg, Göran|Vega|Markus|Teresia, Terese|Engelbrekt|Ture, Tyra|Tyko|Mariana',
    'Valborg|Filip, Filippa|John, Jane|Monika, Mona|Gotthard, Erhard|Marit, Rita|Carina, Carita|Åke|Reidar, Reidun|Esbjörn, Styrbjörn|Märta, Märit|Charlotta, Lotta|Linnea, Linn|Halvard, Halvar|Sofia, Sonja|Ronald, Ronny|Rebecka, Ruben|Erik|Maj, Majken|Karolina, Carola|Konstantin, Conny|Hemming, Henning|Desideria, Desirée|Ivan, Vanja|Urban|Vilhelmina, Vilma|Beda, Blenda|Ingeborg, Borghild|Yvonne, Jeanette|Vera, Veronika|Petronella, Pernilla',
    'Gun, Gunnel|Rutger, Roger|Ingemar, Gudmar|Solbritt, Solveig|Bo, Mio|Gustav, Gösta|Robert, Robin|Eivor, Majvor|Börje, Birger|Svante, Boris|Bertil, Berthold|Eskil|Aina, Aino|Håkan, Hakon|Margit, Margot|Axel, Axelina|Torborg, Torvald|Björn, Bjarne|Germund, Görel|Linda|Alf, Alvar|Paulina, Paula|Adolf, Alice||David, Salomon|Rakel, Lea|Selma, Fingal|Leo|Peter, Petra|Elof, Leif',
    'Aron, Mirjam|Rosa, Rosita|Aurora|Ulrika, Ulla|Laila, Ritva|Esaias, Jessika|Klas|Kjell|Jörgen, Örjan|André, Andrea|Eleonora, Ellinor|Herman, Hermine|Joel, Judit|Folke|Ragnhild, Ragnvald|Reinhold, Reine|Bruno|Fredrik, Fritz|Sara|Margareta, Greta|Johanna|Magdalena, Madeleine|Emma|Kristina, Kerstin|Jakob|Jesper|Marta|Botvid, Seved|Olof|Algot, Vilgot|Helena, Elin',
    'Per|Karin, Kajsa|Tage|Arne, Arnold|Ulrik, Alrik|Alfons, Inez|Dennis, Denise|Silvia, Sylvia|Roland|Lars|Susanna|Klara|Kaj|Uno|Stella, Estelle|Brynolf|Verner, Valter|Ellen, Lena|Magnus, Måns|Bernhard, Bernt|Jon, Jonna|Henrietta, Henrika|Signe, Signhild|Bartolomeus|Lovisa, Louise|Östen|Rolf, Raoul|Fatima, Leila|Hans, Hampus|Albert, Albertina|Arvid, Vidar',
    'Sam, Samuel|Justus, Justina|Alfhild, Alva|Gisela|Adela, Heidi|Lilian, Lilly|Kevin, Roy|Alma, Hulda|Anita, Annette|Tord, Turid|Dagny, Helny|Åsa, Åslög|Sture|Ida|Sigrid, Siri|Dag, Daga|Hildegard, Magnhild|Orvar|Fredrika|Elise, Lisa|Matteus|Maurits, Moritz|Tekla, Tea|Gerhard, Gert|Tryggve|Enar, Einar|Dagmar, Rigmor|Lennart, Leonard|Mikael, Mikaela|Helge',
    'Ragnar, Ragna|Ludvig, Love|Evald, Osvald|Frans, Frank|Bror|Jenny, Jennifer|Birgitta, Britta|Nils|Ingrid, Inger|Harry, Harriet|Erling, Jarl|Valfrid, Manfred|Berit, Birgit|Stellan|Hedvig, Hillevi|Finn|Antonia, Toini|Lukas|Tore, Tor|Sibylla, Cassandra|Ursula, Yrsa|Marika, Marita|Severin, Sören|Evert, Eilert|Inga, Ingalill|Amanda, Rasmus|Sabina|Simon, Simone|Viola, Flora|Elsa, Isabella|Edit, Edgar',
    '|Tobias|Hubert, Hugo|Sverker|Eugen, Eugenia|Gustav Adolf|Ingegerd, Ingela|Vendela|Teodor, Teodora|Martin, Martina|Mårten|Konrad, Kurt|Kristian, Krister|Emil, Emilia|Leopold|Vibeke, Viveka|Naemi, Naima|Lillemor, Moa|Elisabet, Lisbet|Pontus, Marina|Helga, Olga|Cecilia, Sissela|Klemens|Gudrun, Rune|Katarina, Katja|Linus|Astrid, Asta|Malte|Sune|Andreas, Anders',
    'Oskar, Ossian|Beata, Beatrice|Lydia|Barbara, Barbro|Sven|Nikolaus, Niklas|Angela, Angelika|Virginia|Anna|Malin, Malena|Daniel, Daniela|Alexander, Alexis|Lucia|Sten, Sixten|Gottfrid|Assar|Stig|Abraham|Isak, Zackarias|Israel, Moses|Tomas|Natanael, Jonatan|Adam|Eva||Stefan, Staffan|Johannes, Johan|Benjamin|Natalia, Natalie|Abel, Set|Sylvester'
  ].map(function (r) { return r.split('|'); });

  /* ---------- Datum ---------- */
  function dag(ar, man, d) { return Date.UTC(ar, man - 1, d, 12); }
  function del(t) { var x = new Date(t); return { ar: x.getUTCFullYear(), man: x.getUTCMonth() + 1, d: x.getUTCDate(), v: (x.getUTCDay() + 6) % 7 }; }
  function mandag(t) { return t - del(t).v * DYGN; }
  function vecka(t) { var tor = mandag(t) + 3 * DYGN; return 1 + Math.floor((tor - dag(del(tor).ar, 1, 1)) / (7 * DYGN)); }
  function dagNr(t) { return Math.round((t - dag(del(t).ar, 1, 1)) / DYGN) + 1; }
  function pask(ar) {
    var a = ar % 19, b = Math.floor(ar / 100), c = ar % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    var h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
    return dag(ar, Math.floor(n / 31), n % 31 + 1);
  }
  /** Första veckodagen v (0 = måndag) från och med t. */
  function fran(t, v) { return t + (v - del(t).v + 7) % 7 * DYGN; }
  function sista(ar, man, v) { return fran(dag(ar, man + 1, 1) - 7 * DYGN, v); }

  /* ---------- Röda dagar, aftnar och temadagar ---------- */
  /* Samma datum varje år. Matdagarna: takemetosweden.com/swedish-festive-days-for-food */
  var TEMA = {
    '1-12': 'Marsipanens dag', '1-13': 'Tjugondag Knut', '2-3': 'Morotskakans dag', '2-14': 'Alla hjärtans dag', '2-29': 'Skottdagen', '3-7': 'Punschrullens dag', '3-8': 'Internationella kvinnodagen',
    '3-14': 'Pi-dagen', '3-20': 'Lyckodagen', '3-22': 'Världsvattendagen', '3-25': 'Våffeldagen', '4-1': 'Aprilskämt', '4-12': 'Lakritsdagen', '4-22': 'Jordens dag', '4-23': 'Världsbokdagen',
    '5-4': 'Star Wars-dagen', '5-11': 'Chokladbollens dag', '5-27': 'Muffinsens dag', '6-5': 'Världsmiljödagen', '6-21': 'Yogadagen', '7-30': 'Vänskapsdagen', '8-8': 'Kattens dag', '8-9': 'Rulltårtans dag',
    '8-23': 'Köttbullens dag', '8-26': 'Hundens dag', '9-3': 'Svampens dag', '9-28': 'Kebabens dag', '10-1': 'Kaffets dag', '10-4': 'Kanelbullens dag', '10-6': 'Gräddtårtans dag', '10-14': 'Räkmackans dag',
    '10-24': 'FN-dagen', '10-31': 'Halloween', '11-6': 'Gustav Adolfsdagen', '11-7': 'Kladdkakans dag', '11-11': 'Chokladens dag', '11-14': 'Ostkakans dag', '11-19': 'Internationella mansdagen',
    '11-20': 'Barnkonventionens dag', '11-22': 'Wienerbrödets dag', '12-1': 'Glöggens dag', '12-9': 'Pepparkakans dag', '12-13': 'Lucia', '12-18': 'Småkakans dag'
  };
  var ar_ = {};
  /** Årets dagar: { tid: { rod: bool, helg: [text], tema: [text] } } */
  function aret(ar) {
    if (ar_[ar]) return ar_[ar];
    var ut = {}, P = pask(ar), midsommar = fran(dag(ar, 6, 20), 5), helgon = fran(dag(ar, 10, 31), 5), advent = fran(dag(ar, 11, 27), 6);
    function rad(t) { return ut[t] || (ut[t] = { rod: false, helg: [], tema: [] }); }
    function rod(t, n) { rad(t).rod = true; rad(t).helg.push(n); }
    function helg(t, n) { rad(t).helg.push(n); }
    function tema(t, n) { rad(t).tema.push(n); }
    rod(dag(ar, 1, 1), 'Nyårsdagen'); helg(dag(ar, 1, 5), 'Trettondagsafton'); rod(dag(ar, 1, 6), 'Trettondedag jul');
    helg(P - 3 * DYGN, 'Skärtorsdagen'); rod(P - 2 * DYGN, 'Långfredagen'); helg(P - DYGN, 'Påskafton'); rod(P, 'Påskdagen'); rod(P + DYGN, 'Annandag påsk');
    helg(dag(ar, 4, 30), 'Valborgsmässoafton'); rod(dag(ar, 5, 1), 'Första maj'); rod(P + 39 * DYGN, 'Kristi himmelsfärdsdag'); helg(P + 48 * DYGN, 'Pingstafton'); rod(P + 49 * DYGN, 'Pingstdagen');
    rod(dag(ar, 6, 6), 'Sveriges nationaldag'); helg(midsommar - DYGN, 'Midsommarafton'); rod(midsommar, 'Midsommardagen'); rod(helgon, 'Alla helgons dag');
    helg(dag(ar, 12, 24), 'Julafton'); rod(dag(ar, 12, 25), 'Juldagen'); rod(dag(ar, 12, 26), 'Annandag jul'); helg(dag(ar, 12, 31), 'Nyårsafton');
    tema(P - 47 * DYGN, 'Fettisdagen, semlans dag'); tema(sista(ar, 5, 6), 'Mors dag'); tema(fran(dag(ar, 11, 8), 6), 'Fars dag');
    tema(sista(ar, 3, 6), 'Sommartid börjar'); tema(sista(ar, 10, 6), 'Vintertid börjar'); tema(fran(dag(ar, 9, 22), 5), 'Kaninens dag');
    ['Första', 'Andra', 'Tredje', 'Fjärde'].forEach(function (n, i) { tema(advent + i * 7 * DYGN, n + ' advent'); });
    Object.keys(TEMA).forEach(function (k) { var a = k.split('-'), t = dag(ar, +a[0], +a[1]); if (del(t).d === +a[1]) tema(t, TEMA[k]); });
    return (ar_[ar] = ut);
  }
  function dagen(t) {
    var x = del(t), a = aret(x.ar)[t] || { rod: false, helg: [], tema: [] };
    return { t: t, ar: x.ar, man: x.man, d: x.d, v: x.v, rod: a.rod || x.v === 6, helg: a.helg, tema: a.tema, namn: NAMN[x.man - 1][x.d - 1] };
  }

  /* ---------- Månens faser (Meeus, Astronomical Algorithms kap 49, de största termerna: fel under en halvtimme) ---------- */
  function fas(k) {
    var T = k / 1236.85, r = Math.PI / 180, q = Math.round((k - Math.floor(k)) * 4) % 4;
    var jd = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T, E = 1 - 0.002516 * T;
    var M = (2.5534 + 29.1053567 * k) * r, N = (201.5643 + 385.81693528 * k + 0.0107582 * T * T) * r, F = (160.7108 + 390.67050284 * k - 0.0016118 * T * T) * r, O = (124.7746 - 1.56375588 * k) * r, s = Math.sin, c = Math.cos;
    if (q % 2 === 0) jd += (q ? -0.40614 : -0.4072) * s(N) + (q ? 0.17302 : 0.17241) * E * s(M) + 0.0161 * s(2 * N) + 0.0104 * s(2 * F) + 0.0074 * E * s(N - M) - 0.00515 * E * s(N + M) + 0.0021 * E * E * s(2 * M) - 0.0011 * s(N - 2 * F) - 0.00057 * s(N + 2 * F) - 0.00017 * s(O);
    else {
      jd += -0.62801 * s(N) + 0.17172 * E * s(M) - 0.01183 * E * s(N + M) + 0.00862 * s(2 * N) + 0.00804 * s(2 * F) + 0.00454 * E * s(N - M) + 0.00204 * E * E * s(2 * M) - 0.0018 * s(N - 2 * F) - 0.0007 * s(N + 2 * F) - 0.00017 * s(O);
      var W = 0.00306 - 0.00038 * E * c(M) + 0.00026 * c(N) - 0.00002 * c(N - M) + 0.00002 * c(N + M) + 0.00002 * c(2 * F);
      jd += q === 1 ? W : -W;
    }
    return (jd - 2440587.5) * DYGN - 69000;   // från dynamisk tid till UTC
  }
  function svenskDag(ms) {
    var ar = new Date(ms).getUTCFullYear(), S = sista(ar, 3, 6) - 11 * 36e5, V = sista(ar, 10, 6) - 11 * 36e5, x = new Date(ms + (ms >= S && ms < V ? 2 : 1) * 36e5);
    return dag(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate());
  }
  /** { tid: 0 ny, 1 första kvarteret, 2 full, 3 sista kvarteret } */
  function manen(fr, till) {
    var ut = {}, k = Math.floor((fr / DYGN + 2440587.5 - 2451550.1) / 29.530588861) - 1;
    for (var t = 0; t <= till + 2 * DYGN; k += 0.25) { t = fas(k); ut[svenskDag(t)] = Math.round((k - Math.floor(k)) * 4) % 4; }
    return ut;
  }

  /* ---------- Bildlisterna: 128 x 15 mm, egna motiv ---------- */
  var LB = 128, LH = 15;
  function n(x) { return Math.round(x * 100) / 100; }
  function slump(fro) { var s = fro; return function (a, b) { s = (s * 16807) % 2147483647; return a + (b - a) * s / 2147483647; }; }
  function blad(x, y, l, w, v, f, extra) { return '<path d="M0 0Q' + n(l * .4) + ' ' + n(-w) + ' ' + n(l) + ' 0Q' + n(l * .4) + ' ' + n(w) + ' 0 0Z" transform="translate(' + n(x) + ' ' + n(y) + ') rotate(' + n(v) + ')" fill="' + f + '"' + (extra || '') + '/>'; }
  function ring(x, y, r, f, extra) { return '<circle cx="' + n(x) + '" cy="' + n(y) + '" r="' + n(r) + '" fill="' + f + '"' + (extra || '') + '/>'; }
  function streck(d, f, w) { return '<path d="' + d + '" fill="none" stroke="' + f + '" stroke-width="' + w + '" stroke-linecap="round"/>'; }
  function grupp(x, y, v, s, inne) { return '<g transform="translate(' + n(x) + ' ' + n(y) + ') rotate(' + n(v) + ') scale(' + s + ')">' + inne + '</g>'; }
  /** Båda hörnen: samma motiv spegelvänt till höger. */
  function horn(inne) { return inne + '<g transform="translate(' + LB + ' 0) scale(-1 1)">' + inne + '</g>'; }
  /** Kvist med blad på båda sidor. */
  function kvist(langd, antal, bl, bw, vinkel, f, stam) {
    var s = streck('M0 0H' + langd, stam || f, .22);
    for (var i = 0; i < antal; i++) { var x = langd * (i + .6) / antal, k = 1 - .55 * i / antal; s += blad(x, 0, bl * k, bw * k, -vinkel, f) + blad(x + .4, 0, bl * k, bw * k, vinkel, f); }
    return s + blad(langd, 0, bl * .45, bw * .45, 0, f);
  }
  function blomma(r, f, mitt, antal, bredd) {
    var s = ''; for (var i = 0; i < antal; i++) s += '<ellipse cx="' + n(r * .58) + '" rx="' + n(r * .5) + '" ry="' + n(r * bredd) + '" fill="' + f + '" transform="rotate(' + n(i * 360 / antal - 90) + ')"/>';
    return s + ring(0, 0, r * .26, mitt);
  }
  function kulle(y, hojd, steg, fro, f) {
    var r = slump(fro), d = 'M0 ' + LH + 'V' + n(y), x = 0;
    while (x < LB) { var x2 = x + steg, y2 = y + r(-hojd, hojd); d += 'Q' + n(x + steg / 2) + ' ' + n(y + r(-hojd * 1.6, hojd * .4)) + ' ' + n(x2) + ' ' + n(y2); x = x2; }
    return '<path d="' + d + 'V' + LH + 'Z" fill="' + f + '"/>';
  }
  function kanin(f) {   // sittande, vänd åt höger, fötterna vid 0
    return '<ellipse cx="-.6" cy="-2.1" rx="2.5" ry="2.1" fill="' + f + '"/><circle cx="1.7" cy="-4.1" r="1.35" fill="' + f + '"/><ellipse cx=".9" cy="-6.6" rx=".5" ry="1.9" fill="' + f + '" transform="rotate(-12 .9 -6.6)"/>' +
      '<ellipse cx="2" cy="-6.6" rx=".5" ry="1.9" fill="' + f + '" transform="rotate(8 2 -6.6)"/><ellipse cx="1.2" cy="-.4" rx="1.5" ry=".45" fill="' + f + '"/>' + ring(-3, -1.6, .75, '#fff', ' opacity=".9"') + ring(2.15, -4.3, .18, '#222');
  }
  function gran(h, f) { return '<path d="M0 ' + n(-h) + 'L' + n(h * .2) + ' ' + n(-h * .6) + 'H' + n(h * .1) + 'L' + n(h * .28) + ' ' + n(-h * .3) + 'H' + n(h * .14) + 'L' + n(h * .36) + ' 0H' + n(-h * .36) + 'L' + n(-h * .14) + ' ' + n(-h * .3) + 'H' + n(-h * .28) + 'L' + n(-h * .1) + ' ' + n(-h * .6) + 'H' + n(-h * .2) + 'Z" fill="' + f + '"/>'; }
  function flinga(r) { var s = ''; for (var i = 0; i < 6; i++) s += '<path d="M0 0V' + n(-r) + 'M0 ' + n(-r * .62) + 'l' + n(r * .24) + ' ' + n(-r * .22) + 'M0 ' + n(-r * .62) + 'l' + n(-r * .24) + ' ' + n(-r * .22) + '" transform="rotate(' + i * 60 + ')"/>'; return '<g fill="none" stroke="#fff" stroke-width=".28" stroke-linecap="round">' + s + '</g>'; }
  function stjarna(x, y, r, f) { return '<path d="M0 ' + -r + 'Q' + n(r * .15) + ' ' + n(-r * .15) + ' ' + r + ' 0Q' + n(r * .15) + ' ' + n(r * .15) + ' 0 ' + r + 'Q' + n(-r * .15) + ' ' + n(r * .15) + ' ' + -r + ' 0Q' + n(-r * .15) + ' ' + n(-r * .15) + ' 0 ' + -r + 'Z" transform="translate(' + n(x) + ' ' + n(y) + ')" fill="' + f + '"/>'; }

  /* Djuren står med fötterna vid 0 och tittar åt höger */
  function hare(f, bak) { return '<ellipse cx="-.4" cy="-1.9" rx="2.7" ry="1.75" fill="' + f + '"/><circle cx="2.3" cy="-3.5" r="1.15" fill="' + f + '"/><ellipse cx="1.4" cy="-6" rx=".42" ry="2" fill="' + f + '" transform="rotate(-20 1.4 -6)"/><ellipse cx="2.4" cy="-6" rx=".42" ry="2" fill="' + f + '" transform="rotate(-4 2.4 -6)"/><ellipse cx="-1.6" cy="-.4" rx="1.4" ry=".42" fill="' + f + '"/><ellipse cx="1.7" cy="-.4" rx=".9" ry=".38" fill="' + f + '"/>' + ring(-3, -2, .65, bak || '#fff') + ring(2.7, -3.7, .17, '#222'); }
  function rav() {
    return '<path d="M-2.2 -1.4C-5.6 -.2 -7.6 -1.6 -8 -3.6C-6.4 -2.8 -4.6 -4.2 -2.2 -3Z" fill="#d9692b"/><path d="M-8 -3.6C-7.9 -2.3 -7.2 -1.5 -6.2 -1.1L-6 -3Z" fill="#fff"/><path d="M-2.8 0V-2.2C-2.8 -4 1.6 -4.2 2.4 -3.2L2.6 0H1.8L1.4 -1.6H-1.4L-1.9 0Z" fill="#d9692b"/>' +
      '<path d="M1.2 -6.4L2 -4.9L3.4 -4.9L4.3 -6.4L4.6 -3.9L6 -2.9C5 -2 2.4 -1.8 1.6 -3Z" fill="#d9692b"/><path d="M3 -2.6C3.8 -3.3 5 -3.2 6 -2.9C5.2 -2.1 3.8 -1.9 3 -2.6Z" fill="#fff"/>' + ring(6, -2.95, .26, '#222') + ring(3.9, -3.9, .2, '#222') + '<path d="M1.8 0l-.1 -.8h.8l.1 .8ZM-2.8 0v-.8h.8l-.1 .8Z" fill="#5a2d18"/>';
  }
  function igelkott() { var s = '', i; for (i = 0; i < 13; i++) s += '<path d="M0 -2.2L.45 -4L.9 -2.2Z" transform="rotate(' + (i * 13 - 88) + ' 0 -1) translate(-.45 0)" fill="#6b4a35"/>'; return s + '<path d="M-3 0C-3.4 -3.6 2 -4.4 2.6 -1.2V0Z" fill="#7d5840"/><path d="M1.5 0C1.2 -2 2.4 -2.4 4.5 -.8L4.4 -.2L3.6 0Z" fill="#e2bd98"/>' + ring(4.5, -.7, .28, '#222') + ring(2.8, -1.25, .18, '#222'); }
  function ekorre() { return '<path d="M-1.2 -.2C-4.8 .2 -5.2 -4 -3.6 -5.6C-2.4 -6.8 -.6 -6 -1.2 -4.6C-2.4 -4.4 -2 -2.4 -.8 -1.6Z" fill="#b5522a"/><path d="M-1.4 0C-2 -2.8 0 -4 1 -4L1.8 0Z" fill="#c8622f"/><circle cx="1.4" cy="-4.6" r="1.15" fill="#c8622f"/><path d="M.6 -5.4L.7 -6.9L1.5 -5.6Z" fill="#c8622f"/><path d="M.7 -2.2L2.3 -2.6L2.2 -2Z" fill="#c8622f"/><ellipse cx="2.7" cy="-2.5" rx=".5" ry=".62" fill="#6b4426"/>' + ring(1.8, -4.8, .18, '#222') + '<ellipse cx=".6" cy="-1.6" rx=".6" ry="1.2" fill="#f6dfc8"/>'; }
  function hjort(f) { return '<path d="M-3.2 0V-3.4C-3.4 -5 1 -4.8 1.8 -4.8L2.6 -7H4.3L5 -6.2L3.6 -5.6L2.8 -3.2L2.6 0H2L1.6 -2.6H-1.8L-2.6 0Z" fill="' + f + '"/><path d="M-3.2 -3.9l-.8 -.5l.6 1.2Z" fill="' + f + '"/>' + streck('M3 -7C2.4 -8 1.6 -8.2 1.4 -9.6M2.4 -8.1C2.6 -8.8 2.4 -9.2 2.6 -9.8M3.6 -7C3.8 -8 4.8 -8.2 5 -9.4M4 -8C3.8 -8.8 4 -9.2 3.9 -9.8', f, .3); }
  function fagel(kropp, brost) { return '<path d="M-3 -.9L-1 -2.2C-.6 -3.6 2 -3.8 2.2 -2C2.3 0 -.6 .6 -1.6 -.6Z" fill="' + kropp + '"/><path d="M2.15 -1.7C2 .2 0 .5 -1 -.2C.4 -.6 1 -1.8 2.15 -1.7Z" fill="' + brost + '"/><path d="M2.1 -2.4L3 -2.1L2.1 -1.8Z" fill="#e39b2d"/>' + ring(1.5, -2.5, .17, '#222') + streck('M.2 .1V.7M.8 .1V.7', '#6b4a35', .14); }
  function kyckling() { return ring(0, -1.7, 1.7, '#ffd84d') + ring(1.1, -3.6, 1.15, '#ffd84d') + '<path d="M2.1 -3.9L3 -3.5L2.1 -3.2Z" fill="#ef8a2b"/><path d="M-1 -2.2Q-.2 -.6 1 -1.8Q.2 -2.6 -1 -2.2Z" fill="#f3bd2c"/>' + ring(1.5, -3.8, .17, '#222') + streck('M-.4 -.1V.5M.5 -.1V.5', '#ef8a2b', .18); }
  function uggla() { return '<path d="M-2 0C-2.8 -3 -2.2 -5.4 -1.9 -6.2L-.9 -5.4H.9L1.9 -6.2C2.2 -5.4 2.8 -3 2 0Z" fill="#8a6a55"/><ellipse cy="-1.7" rx="1.2" ry="1.6" fill="#d9bfa0"/>' + ring(-.8, -4, .85, '#fff') + ring(.8, -4, .85, '#fff') + ring(-.7, -4, .4, '#222') + ring(.7, -4, .4, '#222') + '<path d="M-.3 -3.5H.3L0 -2.8Z" fill="#e39b2d"/>'; }
  function fjaril(f, g) { return '<g fill="' + f + '"><ellipse cx="-1" cy="-.7" rx="1.1" ry=".8" transform="rotate(35 -1 -.7)"/><ellipse cx="1" cy="-.7" rx="1.1" ry=".8" transform="rotate(-35 1 -.7)"/></g><g fill="' + g + '"><ellipse cx="-.75" cy=".6" rx=".75" ry=".55" transform="rotate(-35 -.75 .6)"/><ellipse cx=".75" cy=".6" rx=".75" ry=".55" transform="rotate(35 .75 .6)"/></g>' + streck('M0 -1V1M0 -1L-.5 -1.7M0 -1L.5 -1.7', '#4a3a30', .2); }
  function bi() { return '<ellipse cx="-.1" cy="-.8" rx=".5" ry=".8" fill="#fff" opacity=".85" transform="rotate(-20)"/><ellipse rx="1.05" ry=".7" fill="#f7b92a"/><path d="M-.35 -.65V.65M.25 -.65V.65" stroke="#3a2a18" stroke-width=".3"/>' + ring(1.05, -.05, .4, '#3a2a18'); }
  function svamp(h) { return '<path d="M' + n(-h * .16) + ' 0C' + n(-h * .1) + ' ' + n(-h * .4) + ' ' + n(-h * .12) + ' ' + n(-h * .5) + ' ' + n(-h * .12) + ' ' + n(-h * .6) + 'H' + n(h * .12) + 'C' + n(h * .12) + ' ' + n(-h * .5) + ' ' + n(h * .1) + ' ' + n(-h * .4) + ' ' + n(h * .16) + ' 0Z" fill="#fbf1e2"/><path d="M' + n(-h * .52) + ' ' + n(-h * .5) + 'C' + n(-h * .5) + ' ' + n(-h * 1.15) + ' ' + n(h * .5) + ' ' + n(-h * 1.15) + ' ' + n(h * .52) + ' ' + n(-h * .5) + 'Z" fill="#cf3a32"/>' + [[-.26, -.66, .06], [.02, -.84, .07], [.27, -.64, .055], [-.02, -.6, .045]].map(function (p) { return ring(p[0] * h, p[1] * h, p[2] * h, '#fff'); }).join(''); }
  function ballong(f, v) { return '<g transform="rotate(' + v + ')">' + streck('M0 0Q.7 -2.6 0 -5', '#8a8a8a', .13) + '<ellipse cy="-7.2" rx="1.75" ry="2.1" fill="' + f + '"/><path d="M-.4 -4.7L0 -5.3L.4 -4.7Z" fill="' + f + '"/><ellipse cx="-.6" cy="-8" rx=".35" ry=".6" fill="#fff" opacity=".65"/></g>'; }
  function tarta() { return '<rect x="-4.6" y="-.5" width="9.2" height=".6" rx=".3" fill="#c9b7e8"/><rect x="-3.9" y="-3.4" width="7.8" height="3" rx=".5" fill="#f7b6cf"/><path d="M-3.9 -2.9q.65 1.2 1.3 0t1.3 0t1.3 0t1.3 0t1.3 0t1.3 0V-3.4H-3.9Z" fill="#fff"/><rect x="-2.6" y="-5.6" width="5.2" height="2.3" rx=".4" fill="#a77be0"/><path d="M-2.6 -5.1q.52 .9 1.04 0t1.04 0t1.04 0t1.04 0t1.04 0V-5.6H-2.6Z" fill="#fff"/>' +
    [-1.6, 0, 1.6].map(function (x, i) { return '<rect x="' + (x - .16) + '" y="-7.3" width=".32" height="1.7" fill="' + ['#2fb3a5', '#f2b52a', '#e0457b'][i] + '"/><path d="M' + x + ' -8.6q.55 .7 0 1.2q-.55 -.5 0 -1.2Z" fill="#ffb01f"/>'; }).join(''); }
  function konfetti(fro, w, h, antal) { var r = slump(fro), s = '', f = ['#e0457b', '#f2b52a', '#2fb3a5', '#8a5bd6', '#4c8fe0']; for (var i = 0; i < antal; i++) { var x = n(r(1, w - 1)), y = n(r(1, h)), v = Math.round(r(0, 180)); s += i % 3 ? '<rect x="' + x + '" y="' + y + '" width="1.1" height=".45" rx=".1" fill="' + f[i % 5] + '" transform="rotate(' + v + ' ' + x + ' ' + y + ')"/>' : ring(x, y, .32, f[i % 5]); } return s; }
  /** Banderoll, 40 mm bred med mitten i 0. f = färg, m = den mörka baksidan. Långa namn får mindre stil så att de ryms. */
  function banderoll(t, f, m) {
    return '<path d="M-20 -1.6L-14 -2.6V3.6L-20 4.6L-18.2 1.4Z" fill="' + m + '"/><path d="M20 -1.6L14 -2.6V3.6L20 4.6L18.2 1.4Z" fill="' + m + '"/><path d="M-16.5 -3.4Q0 -5.4 16.5 -3.4V3Q0 1 -16.5 3Z" fill="' + f + '"/><path d="M-16.1 -2.8Q0 -4.8 16.1 -2.8M-16.1 2.4Q0 .4 16.1 2.4" fill="none" stroke="#fff" stroke-width=".18" opacity=".8"/>' +
      text(0, .7, t, n(Math.min(6.4, 106 / t.length)), { s: 1, f: '#fff', a: 'middle' });
  }
  function femudd(r, f) { var p = []; for (var i = 0; i < 10; i++) { var v = i * Math.PI / 5, q = i % 2 ? r * .45 : r; p.push(n(Math.sin(v) * q) + ' ' + n(-Math.cos(v) * q)); } return '<path d="M' + p.join('L') + 'Z" fill="' + f + '" stroke="' + f + '" stroke-width="' + n(r * .15) + '" stroke-linejoin="round"/>'; }
  function parhjartan() { return pa(-1.7, -4.4, 1, hjarta(3.2, '#e0457b')) + pa(2, -3.1, 1, hjarta(2.5, '#f58fb0')); }
  function parringar() { return '<circle cx="-1.8" cy="-3" r="2.6" fill="none" stroke="#d9a520" stroke-width=".8"/><circle cx="1.8" cy="-3" r="2.6" fill="none" stroke="#eec24a" stroke-width=".8"/><path d="M-1.8 -5.5L-3 -7L-2.4 -7.8H-1.2L-.6 -7Z" fill="#a9dcee" stroke="#5fb0cc" stroke-width=".15"/>'; }
  function stjarnor() { return pa(0, -4.2, 1, femudd(3.6, '#f2b52a')) + pa(-4.2, -2, 1, femudd(1.6, '#8a5bd6')) + pa(4.2, -2, 1, femudd(1.6, '#2fb3a5')); }
  function minnesljus() { return '<path d="M0 -10.2Q1.5 -8.2 0 -6.9Q-1.5 -8.2 0 -10.2Z" fill="#ffb01f"/><path d="M0 -8.9Q.6 -7.9 0 -7.2Q-.6 -7.9 0 -8.9Z" fill="#fff3c4"/><path d="M0 -7.1V-6.3" stroke="#555" stroke-width=".2"/><rect x="-1.3" y="-6.4" width="2.6" height="5.8" rx=".4" fill="#f6efe0" stroke="#d9ccb0" stroke-width=".15"/><rect x="-2.6" y="-.7" width="5.2" height=".7" rx=".35" fill="#8fa3b5"/>' + [-1, 1].map(function (v) { return '<path d="M' + v * 1.9 + ' -.8Q' + v * 4.6 + ' -.9 ' + v * 5 + ' -3Q' + v * 2.6 + ' -3.1 ' + v * 1.9 + ' -.8Z" fill="#8db596"/>'; }).join(''); }
  /** Det som strös ut i festrutan när det inte är konfetti. */
  function stro(fro, w, h, antal, fig) { var r = slump(fro), s = ''; for (var i = 0; i < antal; i++) s += pa(n(r(1.5, w - 1.5)), n(r(1, h)), n(r(.6, 1.2)), fig[i % fig.length]); return s; }
  /** Motiven: fest = födelsedagar, resten väljs på egna högtidsdagar (Dagar.js). kant, prick, botten och band är färger, sidor = figurerna bredvid på de höga rutorna. */
  var MOTIV = {
    fest: { ord: 'Grattis!', kant: '#e0457b', prick: '#f2b52a', botten: '#fff6fa', text: '#c2246a', mork: '#b22a5e', figur: tarta, stro: konfetti, sidor: function () { return [ballong('#8a5bd6', -8) + ballong('#f2b52a', 9), ballong('#2fb3a5', 8) + ballong('#e0457b', -9)]; } },
    hjarta: { namn: 'Hjärtan', ord: 'Vår dag', kant: '#d8315f', prick: '#f58fb0', botten: '#fff4f6', text: '#c01f4b', mork: '#a51d44', figur: parhjartan, stro: function (f, w, h, a) { return stro(f, w, h, a * .6, [hjarta(.7, '#f58fb0'), hjarta(.6, '#e0457b'), hjarta(.55, '#f9c3d3')]); }, sidor: function () { var h = pa(0, -2.5, 1, hjarta(1.7, '#f58fb0')) + pa(1.4, -5.6, 1, hjarta(1, '#e0457b')); return [h, h]; } },
    ringar: { namn: 'Ringar', ord: 'Vår dag', kant: '#c9962a', prick: '#e9c96a', botten: '#fffaf0', text: '#96690f', mork: '#8f6512', figur: parringar, stro: function (f, w, h, a) { return stro(f, w, h, a * .6, [ring(0, 0, .35, '#e9c96a'), hjarta(.6, '#f0b8c6'), ring(0, 0, .25, '#c9962a')]); }, sidor: function () { var h = pa(0, -2.8, 1, hjarta(1.6, '#f0b8c6')); return [h, h]; } },
    stjarnor: { namn: 'Stjärnor', ord: 'Hurra!', kant: '#7a4fc9', prick: '#f2b52a', botten: '#f8f5ff', text: '#6a3fb8', mork: '#5a35a0', figur: stjarnor, stro: function (f, w, h, a) { return stro(f, w, h, a * .6, [femudd(.7, '#f2b52a'), femudd(.55, '#8a5bd6'), ring(0, 0, .3, '#2fb3a5')]); }, sidor: function () { return [ballong('#8a5bd6', -8) + ballong('#f2b52a', 9), ballong('#2fb3a5', 8) + ballong('#8a5bd6', -9)]; } },
    ljus: { namn: 'Ljus, för en minnesdag', ord: 'I minnet', kant: '#8fa3b5', prick: '#c5d0da', botten: '#f7f9fb', text: '#4d6478', mork: '#5d7385', band: '#7f95a8', figur: minnesljus, stro: function (f, w, h, a) { return stro(f, w, h, a * .3, [ring(0, 0, .25, '#f2d58a'), ring(0, 0, .3, '#c5d0da')]); }, sidor: function () { return ['', '']; } }
  };
  function tomte(f) { return '<path d="M-2.3 0C-2.5 -2.6 -1.6 -4.2 0 -4.2S2.5 -2.6 2.3 0Z" fill="#7c8088"/><path d="M-1.5 -4C-1.7 -1.8 -.6 -.7 0 -.4C.6 -.7 1.7 -1.8 1.5 -4Z" fill="#fff"/><path d="M-2.1 -4C-1.6 -6.4 -.6 -8.4 1.4 -9.8C1.2 -8.4 1.6 -6 2.1 -4C.8 -4.5 -.8 -4.5 -2.1 -4Z" fill="' + f + '"/>' + ring(0, -3.7, .52, '#f0b79a') + ring(1.4, -9.8, .5, '#fff') + '<ellipse cx="-1" cy="-.1" rx="1" ry=".45" fill="#4a3a30"/><ellipse cx="1" cy="-.1" rx="1" ry=".45" fill="#4a3a30"/>'; }
  function agg(f, g) { return '<ellipse cy="-1.5" rx="1.2" ry="1.6" fill="' + f + '"/><path d="M-1.17 -1.8q.4 -.6 .78 0t.78 0t.78 0" fill="none" stroke="' + g + '" stroke-width=".35"/>' + ring(-.5, -.8, .2, g) + ring(.4, -.8, .2, g); }
  function hjarta(r, f) { return '<path d="M0 ' + n(r) + 'C' + n(-r * 1.9) + ' ' + n(-r * .2) + ' ' + n(-r * .9) + ' ' + n(-r * 1.3) + ' 0 ' + n(-r * .35) + 'C' + n(r * .9) + ' ' + n(-r * 1.3) + ' ' + n(r * 1.9) + ' ' + n(-r * .2) + ' 0 ' + n(r) + 'Z" fill="' + f + '"/>'; }
  function pa(x, y, s, inne) { return '<g transform="translate(' + n(x) + ' ' + n(y) + ') scale(' + s + ')">' + inne + '</g>'; }
  function spegel(x, y, s, inne) { return '<g transform="translate(' + n(x) + ' ' + n(y) + ') scale(' + -s + ' ' + s + ')">' + inne + '</g>'; }
  function sno(fro, antal, h) { var r = slump(fro), s = ''; for (var i = 0; i < antal; i++) s += ring(r(0, LB), r(0, h), r(.14, .38), '#fff'); return s; }
  function gras(y, fro, f, antal) { var r = slump(fro), d = ''; for (var i = 0; i < antal; i++) { var x = r(0, LB); d += 'M' + n(x) + ' ' + y + 'l' + n(r(-.5, .5)) + ' ' + n(r(-2.2, -1)); } return streck(d, f, .25); }
  function liten(x, y, h, f, mitt, st) { return streck('M' + x + ' ' + y + 'v' + -h, st || '#5f8f4e', .22) + grupp(x, y - h, 0, 1, blomma(1.15, f, mitt || '#ffd55e', 6, .3)); }

  /* farg = [vänster, höger] på toningen, text = textens färg, rita = motivet */
  var TEMAN = [
    /* En list per månad, med djur och natur efter årstiden (Niklas 2026-12-29: tomte och snö i december, Jessi gillar kaniner) */
    { id: 'm1', namn: 'Januari, harar i snön', farg: ['#a9c9e2', '#cfe0ee'], text: '#17384f', rita: function () {
      var s = '', f = ['#4f7d86', '#3d6872', '#648f97'];
      [1, 5.4, 9.4, 14, 18].forEach(function (x, i) { [x, LB - x].forEach(function (y) { s += grupp(y, 14, 0, 1, gran(12 - i * 1.1 + (i % 2) * 1.6, f[i % 3])); }); });
      return s + kulle(12.6, .5, 18, 5, '#fff') + sno(77, 60, 12) + pa(27, 13.6, 1.05, hare('#f4f1ee', '#fff')) + streck('M23 13.9H31', '#cddbe6', .2) + spegel(98, 13.7, 1.05, hare('#b9a48f', '#fff')) + spegel(106, 14, .7, hare('#a08a76', '#fff')) + grupp(37, 4, 0, 1, flinga(2)) + grupp(91, 4, 14, 1, flinga(1.7));
    } },
    { id: 'm2', namn: 'Februari, domherrar och hjärtan', farg: ['#fbe4ea', '#f6cfda'], text: '#7d2340', rita: function () {
      var g = streck('M-1 11Q10 7 20 9T38 7', '#6b4a3a', .8) + streck('M10 8Q15 4 21 3.4M24 8.8Q28 12 33 12.4', '#6b4a3a', .4) + streck('M0 10.6Q10 6.6 20 8.6', '#fff', .45);
      return horn(g + pa(8, 7.3, 1.35, fagel('#5d636e', '#d8453f')) + pa(16.5, 7.7, 1.1, fagel('#7a7470', '#c9a58e')) + grupp(23, 3.4, 0, 1, hjarta(1.3, '#d8453f')) + grupp(28.5, 5, 12, 1, hjarta(.9, '#ee8fa6')) + grupp(34.4, 12, -10, 1, hjarta(1.1, '#d8557a')) + grupp(3, 3, -12, 1, hjarta(1, '#ee8fa6'))) + sno(9, 26, 14);
    } },
    { id: 'm3', namn: 'Mars, vårblommor och kanin', farg: ['#e6f1f7', '#e3eed9'], text: '#30506b', rita: function () {
      var s = kulle(12, .6, 20, 3, '#b7cf9d'), r = slump(5);
      [2, 5, 8, 11.4, 22, 25, 28.6, 33, 38, 92, 96, 99.6, 103, 114, 117, 120.4, 124, 127].forEach(function (x, i) {
        var h = r(4, 7.5), y = 14.6;
        s += i % 3 === 0 ? streck('M' + x + ' ' + y + 'q-.2 ' + n(-h) + ' 1 ' + n(-h), '#5f8f4e', .28) + '<path d="M' + n(x + 1) + ' ' + n(y - h) + 'c-1.3 1 -1.2 2 -.9 2.6h1.8c.3 -.6 .4 -1.6 -.9 -2.6Z" fill="#fff" stroke="#c9d8c2" stroke-width=".1"/>' + blad(x, y, 3.4, .6, -70, '#6fa05c') : liten(x, y, h * .7, i % 3 === 1 ? '#6d7fd6' : '#9a7bd8', '#fff');
      });
      return s + pa(17, 14, 1.25, kanin('#a98a74')) + spegel(109, 14, 1.15, kanin('#8a7a72')) + grupp(40, 5, 10, .9, fjaril('#f6d255', '#f0b93a'));
    } },
    { id: 'm4', namn: 'April, kaniner och kycklingar', farg: ['#fff6cf', '#e3f3d3'], text: '#5a5216', rita: function () {
      return kulle(11.8, .6, 19, 11, '#a9d18a') + gras(13.4, 8, '#7fb264', 70) + pa(8, 13.6, 1.3, kanin('#c2a084')) + pa(16, 14.2, .8, agg('#f29bb8', '#fff')) + pa(19.4, 14.4, .9, agg('#8fb8e8', '#ffe08a')) + pa(25.4, 13.6, 1, kyckling()) + pa(31.4, 14.2, .75, kyckling()) + liten(36, 14, 3.4, '#ffd24a', '#ef9a2b') + liten(3, 14.4, 3, '#ffd24a', '#ef9a2b') +
        spegel(119, 13.6, 1.3, kanin('#8a6a55')) + spegel(110, 14.2, .85, kanin('#c7a78d')) + pa(104, 14.3, .85, agg('#b18be0', '#ffe08a')) + spegel(98, 14, .9, kyckling()) + liten(93, 14, 3.2, '#ffd24a', '#ef9a2b') + liten(126, 14.2, 3.4, '#ffd24a', '#ef9a2b');
    } },
    { id: 'm5', namn: 'Maj, fågelsång och körsbärsblom', farg: ['#fde9f0', '#e2f0f7'], text: '#7d3357', rita: function () {
      var g = streck('M-1 5Q12 3 20 7T37 5.4', '#7b5548', .7) + streck('M12 4.6Q17 10 25 11.6', '#7b5548', .45);
      g += [[3, 5, 2.8], [11, 3, 2.2], [24.6, 11.6, 2.5], [28.4, 6.2, 2.1], [35, 5, 1.6], [6, 12, 2.4], [17.4, 11.4, 1.6]].map(function (a, i) { return grupp(a[0], a[1], i * 23, 1, blomma(a[2], i % 2 ? '#f6a5c0' : '#fff', '#d9587f', 5, .4)); }).join('');
      return horn(g + pa(19, 6, 1.25, fagel('#4f86b8', '#f4c95d')) + blad(8, 4, 3.4, 1, 40, '#8dbb72') + blad(31, 6.4, 3, .9, 60, '#8dbb72')) + grupp(39.5, 11.4, -14, .95, fjaril('#c39be8', '#a878d6')) + grupp(91, 11, 14, .95, fjaril('#f6b04f', '#ef9433'));
    } },
    { id: 'm6', namn: 'Juni, midsommaräng', farg: ['#d9effb', '#eaf6dd'], text: '#23506b', rita: function () {
      var r = slump(21), s = kulle(11.6, .6, 20, 15, '#a5d083') + gras(13.8, 4, '#74aa55', 110), f = ['#fff', '#5f8fe0', '#f2789b', '#ffd24a', '#b18be0'];
      for (var i = 0; i < 26; i++) { var x = i % 2 ? r(1, 40) : r(88, 127); s += liten(n(x), 14.8, r(1.4, 3.6), f[i % 5], i % 5 === 3 ? '#ef9a2b' : '#ffd55e'); }
      s += '<g transform="translate(24 13.6)">' + streck('M0 0V-12.4M-3.6 -9.2H3.6', '#4f8a3f', .7) + '<g fill="none" stroke="#4f8a3f" stroke-width=".6"><circle cx="-3" cy="-7.4" r="1.4"/><circle cx="3" cy="-7.4" r="1.4"/></g>' + [[0, -12.4], [-3.6, -9.2], [3.6, -9.2], [-3, -6], [3, -6], [0, -9.2]].map(function (p, i) { return ring(p[0], p[1], .5, f[i % 5]); }).join('') + '</g>';
      return s + pa(10, 14, 1.2, kanin('#a98a74')) + spegel(33, 14.2, .9, kanin('#7d6a5e')) + spegel(116, 14, 1.2, kanin('#c2a084')) + pa(103, 14.2, .8, kanin('#8a6a55')) + grupp(108, 5, 12, 1, fjaril('#f6b04f', '#ef9433')) + grupp(96, 7, -12, .8, fjaril('#fff', '#dfe8f5'));
    } },
    { id: 'm7', namn: 'Juli, havet och säl', farg: ['#d8f0f6', '#b5e0ec'], text: '#0f4a5e', rita: function () {
      function vag(y, a, l, f) { var d = 'M' + -l + ' ' + y; for (var x = -l; x < LB + l; x += l) d += 'q' + l / 4 + ' ' + -a + ' ' + l / 2 + ' 0t' + l / 2 + ' 0'; return '<path d="' + d + 'V20H' + -l + 'Z" fill="' + f + '"/>'; }
      return ring(9, 4.6, 2.8, '#ffe08a') + streck('M98 4.4q1.4 -1.6 2.6 0q1.2 -1.6 2.6 0M107 3q1 -1.2 1.9 0q.9 -1.2 1.9 0M30 4q1 -1.2 1.9 0q.9 -1.2 1.9 0', '#3f7f93', .3) + vag(10.6, 1.6, 16, '#8ccbdc') +
        '<path d="M12 13.4C13 10 17 9.6 20 10.4C23 8.8 26 9.4 27.6 12L29 13.4Z" fill="#9c9a97"/><path d="M14.4 10.8C16.4 9.4 19 9.6 21 9.4C22.4 9 22.8 7.4 24.2 7.2C25.8 7.1 26.4 8.6 25.4 9.4C24.2 10.4 23 11.4 20 11.5C17.4 11.7 15.6 11.4 14.4 10.8ZL12.6 9.6L12.9 11.2Z" fill="#5f6670"/>' + ring(24.9, 8, .2, '#fff') +
        vag(12, 1.5, 13, '#5fb0c6') + grupp(108, 11.6, -4, 1.15, '<path d="M-3.4 0H3.4L2.4 1.6H-2.4Z" fill="#7a4a32"/><path d="M.2 -.5V-6.4L4 -.5Z" fill="#fff"/><path d="M-.3 -.5V-5.4L-3 -.5Z" fill="#f3d9c8"/>') + vag(13.6, 1.3, 10, '#3a8fa8');
    } },
    { id: 'm8', namn: 'Augusti, solrosor och bin', farg: ['#fff3cf', '#ffe49b'], text: '#6b4306', rita: function () {
      function sol(x, y, r, v) { return grupp(x, y, v, 1, blomma(r, '#e59a12', '#5a3614', 16, .13) + '<g transform="rotate(11)">' + blomma(r * .88, '#f8bd2c', '#5a3614', 14, .13) + '</g>' + ring(0, 0, r * .36, '#5a3614') + ring(0, 0, r * .2, '#7a4b1e')); }
      return horn(blad(8, 14, 13, 3, -30, '#6f9650') + blad(17, 12, 11, 2.6, 8, '#83a95f') + blad(10, 5, 14, 2.6, -18, '#83a95f') + sol(5, 8, 7.4, 0) + sol(16.5, 11.5, 5.4, 20) + sol(24, 4.5, 3.8, 8) + streck('M30 11Q33 13 35 10T38 6', '#b98a2a', .15) + grupp(38.4, 5.4, -30, .95, bi()) + grupp(31, 9.6, 10, .75, bi()));
    } },
    { id: 'm9', namn: 'September, igelkott i svampskogen', farg: ['#f6ead2', '#e6e3c4'], text: '#5a3d1e', rita: function () {
      var s = kulle(12.2, .5, 18, 9, '#a8a464') + gras(13.8, 6, '#7f8a45', 80);
      s += pa(4, 14.2, 1, svamp(8.6)) + pa(9.4, 14.6, 1, svamp(5)) + pa(19, 14, 1.35, igelkott()) + pa(28, 14.4, 1, svamp(6)) + pa(32, 14.6, 1, svamp(3.6)) + spegel(110, 14, 1.35, igelkott()) + spegel(101, 14.3, .8, igelkott()) + pa(119, 14.2, 1, svamp(9)) + pa(125, 14.6, 1, svamp(5.6)) + pa(94, 14.6, 1, svamp(4));
      return s + blad(36, 5, 3.4, 1.4, 30, '#d98a2b') + blad(92, 4, 3.2, 1.3, 150, '#b8562a') + blad(14, 3, 3, 1.2, 60, '#c9a13a') + blad(107, 3.4, 2.8, 1.2, 20, '#d98a2b');
    } },
    { id: 'm10', namn: 'Oktober, räv och ekorre', farg: ['#fbe7cd', '#f3cfa3'], text: '#6b2f12', rita: function () {
      var f = ['#c4511f', '#e08a24', '#a83a22', '#d9a52e', '#8c5a2b'], r = slump(63), s = kulle(12.4, .5, 18, 13, '#c98f4a'), i;
      function lov(x, y, l, v, i) { return grupp(x, y, v, 1, '<path d="M0 0C' + l * .2 + ' ' + -l * .5 + ' ' + l * .7 + ' ' + -l * .4 + ' ' + l + ' 0C' + l * .7 + ' ' + l * .4 + ' ' + l * .2 + ' ' + l * .5 + ' 0 0Z" fill="' + f[i % 5] + '"/>' + streck('M' + -l * .25 + ' 0H' + l * .8, '#fbe7cd', .16)); }
      for (i = 0; i < 30; i++) s += lov(n(r(0, LB)), n(r(13, 14.8)), n(r(1.6, 2.8)), Math.round(r(-40, 40)), i);
      [[2, 4, 5, 20], [22, 3, 4.4, 50], [31, 6, 4, -30], [38, 3, 3, 15], [90, 4, 3.6, 40], [98, 7, 3.4, -20], [121, 3, 5, 150], [126, 8, 4, 110]].forEach(function (a, i) { s += lov(a[0], a[1], a[2], a[3], i); });
      return s + pa(15, 13.8, 1.25, rav()) + pa(29, 14, .95, ekorre()) + spegel(113, 13.8, 1.15, rav()) + spegel(100, 14, 1, ekorre());
    } },
    { id: 'm11', namn: 'November, hjort och uggla', farg: ['#3a3562', '#5b4a80'], text: '#ffffff', rita: function () {
      var r = slump(1234), s = '', i, f = ['#262245', '#2f2a54']; for (i = 0; i < 70; i++) s += ring(r(0, LB), r(0, 10), r(.08, .24), '#fff', ' opacity="' + n(r(.4, 1)) + '"');
      s += ring(100, 4.6, 2.9, '#ffe9b8');
      [1, 6, 11, 122, 117.4, 127].forEach(function (x, i) { s += grupp(x, 14.4, 0, 1, gran(12 - (i % 3) * 1.8, f[i % 2])); });
      s += kulle(12.8, .5, 19, 17, '#1f1b3a') + pa(20, 13.7, .98, hjort('#c79a72')) + spegel(32, 13.9, .62, hjort('#b58a66')) + streck('M104 9.6Q112 8.4 120 9', '#1f1b3a', .7) + pa(110, 9, .95, uggla());
      return s + spegel(97, 14, .8, hare('#cbb6a2'));
    } },
    { id: 'm12', namn: 'December, tomte och snö', farg: ['#a32633', '#8b1c2b'], text: '#ffffff', rita: function () {
      var s = '', f = ['#2f6b45', '#26593a', '#3f8056'];
      [1, 6, 22.4, 27, 105, 101, 122, 127].forEach(function (x, i) { s += grupp(x, 14.2, 0, 1, gran([12.4, 9.6, 10.6, 8, 10.4, 7.6, 12.6, 10][i], f[i % 3])); });
      return s + kulle(12.7, .5, 18, 23, '#fff') + sno(31, 80, 12.4) + pa(14, 13.7, 1.18, tomte('#e8483f')) + pa(33, 14, 1, kanin('#cdbba9')) + pa(38.4, 14.2, .7, kanin('#a98a74')) + spegel(113.6, 13.7, 1.18, tomte('#e8483f')) + spegel(95, 14, 1, kanin('#8a7a72'));
    } },
    { id: 'lavendel', namn: 'Lavendel', farg: ['#d9c6f7', '#c3a6f0'], text: '#47286f', rita: function () {
      function stjalk(h, v, x) { var s = streck('M0 0Q.4 ' + -h / 2 + ' 0 ' + -h, '#6f8f6a', .25) + blad(0, -h * .25, 3, .7, -50, '#7fa078') + blad(0, -h * .2, 3, .7, -130, '#7fa078'); for (var i = 0; i < 7; i++) { var y = -h + i * 1.05; s += ring(-.6, y, .62, '#7a4fc0') + ring(.6, y + .3, .62, '#9467d6') + ring(0, y - .3, .55, '#5f38a3'); } return grupp(x, 16, v, 1, s); }
      return horn([[3, -8, 12.5], [6.5, 4, 14], [10, -3, 11.5], [14, 9, 13], [18.5, 2, 10], [23, 12, 11.5]].map(function (a) { return stjalk(a[2], a[1], a[0]); }).join(''));
    } },
    { id: 'djungel', namn: 'Djungel', farg: ['#f3b6d3', '#e79ac2'], text: '#5b1c3f', rita: function () {
      return horn(grupp(-2, 15, -38, 1, kvist(25, 11, 8, 1.1, 48, '#3d5a4c')) + grupp(-2, 4, 6, 1, kvist(24, 10, 7, 1, 42, '#5d8570')) + grupp(6, 17, -14, .9, kvist(24, 10, 7, 1.2, 50, '#2f4539')));
    } },
    { id: 'eukalyptus', namn: 'Eukalyptus', farg: ['#eef3ec', '#dbe7dc'], text: '#2f4a3d', rita: function () {
      function gren(l, m, f) { var s = streck('M0 0Q' + l / 2 + ' -2 ' + l + ' 0', '#8a7763', .25); for (var i = 0; i < m; i++) { var x = l * (i + .7) / m, r = 2 - 1.1 * i / m; s += ring(x, -r - .6, r, f[i % f.length], ' opacity=".92"') + ring(x + .8, r - .5, r, f[(i + 1) % f.length], ' opacity=".92"'); } return s; }
      var f = ['#8fb3a0', '#a9c6b4', '#749a88'];
      return horn(grupp(-2, 13, -24, 1, gren(30, 9, f)) + grupp(-2, 3, 10, .85, gren(30, 9, f)) + grupp(8, 16, -8, .7, gren(28, 8, f)));
    } },
    { id: 'fjall', namn: 'Fjällen', farg: ['#fbe3d6', '#e6d3e6'], text: '#46355c', rita: function () {
      return ring(100, 6, 3.4, '#fff', ' opacity=".8"') + '<path d="M0 15V9L9 3L17 9L26 4L38 11L52 8L66 12L80 7L92 11L104 5L114 10L122 6L128 9V15Z" fill="#b9a5c9"/><path d="M0 15V12L12 7L24 12L40 9L56 13L74 10.6L90 13L108 8.6L120 12L128 10V15Z" fill="#8f7cab"/>' +
        [2, 5, 7.4, 11, 14, 18, 110, 113.5, 117, 120, 123, 126].map(function (x, i) { return grupp(x, 15.2, 0, 1, gran(4.2 + (i * 7 % 5) * .6, '#54446f')); }).join('');
    } },
    { id: 'smultron', namn: 'Smultron', farg: ['#eef6e3', '#dcecc8'], text: '#35501f', rita: function () {
      function bar(x, y, s, v) { return grupp(x, y, v, s, '<path d="M0 -1.8C2.6 -2.4 2.9 .4 0 3.2C-2.9 .4 -2.6 -2.4 0 -1.8Z" fill="#d63a40"/>' + [[-.9, -.6], [.9, -.6], [0, .5], [0, -1], [-.6, 1.3], [.6, 1.3]].map(function (p) { return ring(p[0], p[1], .16, '#ffe08a'); }).join('') + [-60, -90, -120, -20, -160].map(function (w) { return blad(0, -1.7, 1.5, .35, w + 90 + 90, '#5c8a3c'); }).join('')); }
      function tre(x, y, s, v) { return grupp(x, y, v, s, blad(0, 0, 6, 2.4, -90, '#6a9a48') + blad(0, 0, 5.4, 2.2, -20, '#7dab58') + blad(0, 0, 5.4, 2.2, -160, '#7dab58')); }
      return horn(streck('M0 14Q8 2 18 5M10 14Q14 8 25 9', '#5c8a3c', .3) + tre(5, 13, 1.15, -8) + tre(15, 15, .95, 14) + tre(27, 14.6, .8, 10) + bar(18, 7, 1.15, 8) + bar(11.4, 5.4, 1, -10) + bar(25.4, 10.4, .95, 6) + grupp(5, 4, 0, 1, blomma(2.3, '#fff', '#f2c230', 5, .42)) + grupp(31, 6, 20, 1, blomma(1.7, '#fff', '#f2c230', 5, .42)));
    } },
    { id: 'kaniner', namn: 'Kaniner', farg: ['#e4f3fb', '#f7eaf6'], text: '#4a3f63', rita: function () {
      var r = slump(41), s = ring(104, 4.6, 2.4, '#ffe39b') + kulle(11, .8, 21, 7, '#bcdba4') + kulle(12.6, .6, 16, 19, '#93bf7a');
      for (var i = 0; i < 34; i++) { var x = r(1, 127), y = r(12.4, 14.5); s += ring(x, y, .32, ['#fff', '#f29bb8', '#b18be0', '#ffd55e'][i % 4]); }
      return s + grupp(10, 13, 0, 1.15, kanin('#8a6a55')) + grupp(19, 13.6, 0, .8, kanin('#c7a78d')) + '<g transform="translate(116 13.1) scale(-1.15 1.15)">' + kanin('#7d7a86') + '</g><g transform="translate(107 13.8) scale(-.75 .75)">' + kanin('#a98a74') + '</g>';
    } },
    { id: 'natt', namn: 'Stjärnhimmel', farg: ['#2d2358', '#54357f'], text: '#ffffff', rita: function () {
      var r = slump(1234), s = ''; for (var i = 0; i < 90; i++) s += ring(r(0, LB), r(0, LH), r(.08, .26), '#fff', ' opacity="' + n(r(.4, 1)) + '"');
      return s + '<path d="M16 3.2A4.6 4.6 0 1 0 19.4 10.6A3.8 3.8 0 1 1 16 3.2Z" fill="#ffe6a6"/>' + [[6, 4, 1.3], [27, 4.2, 1.6], [31, 11, 1], [98, 4, 1.1], [106, 10, 1.7], [114, 4, 1.3], [122, 9.6, 1.5]].map(function (a) { return stjarna(a[0], a[1], a[2], '#ffe6a6'); }).join('');
    } },
    { id: 'jul', namn: 'Jul', farg: ['#a32633', '#8b1c2b'], text: '#ffffff', rita: function () {
      function kula(x, y, r, f) { return streck('M' + x + ' -1V' + n(y - r), '#f1d48a', .18) + ring(x, y, r, f) + '<rect x="' + n(x - .5) + '" y="' + n(y - r - .7) + '" width="1" height=".9" fill="#f1d48a"/>' + ring(x - r * .35, y - r * .35, r * .22, '#fff', ' opacity=".6"'); }
      var g = grupp(-1, 0, 8, 1, kvist(30, 16, 5, .55, 40, '#2f6b45', '#5a3d28')) + grupp(-1, 0, 44, 1, kvist(18, 11, 4.6, .55, 42, '#3f8056', '#5a3d28')) + grupp(12, -1, 22, .9, kvist(22, 13, 4.4, .55, 40, '#26593a', '#5a3d28'));
      return horn(g + kula(8, 10, 2.5, '#e8b84a') + kula(17.5, 8, 2, '#f4ede0') + kula(26, 10.4, 1.7, '#e8b84a') + stjarna(36, 9, 1.2, '#f1d48a') + stjarna(41, 4, .8, '#f1d48a'));
    } },
    { id: 'enkel', namn: 'Utan bild', farg: ['#ffffff', '#ffffff'], text: '#222222', rita: function () { return ''; } }
  ];
  var ARSTID = MAN.map(function (m, i) { return 'm' + (i + 1); });
  function temat(id) { return TEMAN.filter(function (t) { return t.id === id; })[0] || TEMAN[0]; }
  function motiv(t) {
    return '<linearGradient id="bt-' + t.id + '"><stop offset="0" stop-color="' + t.farg[0] + '"/><stop offset="1" stop-color="' + t.farg[1] + '"/></linearGradient>' +
      '<symbol id="bl-' + t.id + '" viewBox="0 0 ' + LB + ' ' + LH + '" width="' + LB + '" height="' + LH + '"><rect width="' + LB + '" height="' + LH + '" fill="url(#bt-' + t.id + ')"/>' + t.rita() + '</symbol>';
  }

  /* ---------- Sidorna ---------- */
  var X = { v: 6, h: 14 }, Y0 = 6, Y1 = 204, INNER = Y0 + LH, SVART = '#222', ROD = '#c8102e', GRA = '#777';
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function text(x, y, s, stl, o) {
    o = o || {};
    return '<text x="' + n(x) + '" y="' + n(y) + '" font-size="' + stl + '" fill="' + (o.f || SVART) + '"' + (o.a ? ' text-anchor="' + o.a + '"' : '') + (o.w ? ' font-weight="' + o.w + '"' : '') + ' font-family="' + (o.s ? 'Allison' : 'Inter') + '"' + (o.l ? ' letter-spacing="' + o.l + '"' : '') + (o.c ? ' class="' + o.c + '"' : '') + '>' + esc(s) + '</text>';
  }
  function linjer(d, w, f, prick) { return '<path d="' + d + '" fill="none" stroke="' + (f || SVART) + '" stroke-width="' + w + '"' + (prick ? ' stroke-dasharray=".25 .55"' : '') + '/>'; }
  /** sida: 'v' = vänster (hålen till höger) eller 'h'. */
  function ark(sida, o, inne) {
    var hal = '';
    if (o.hal) [-73, -54, -35, 35, 54, 73].forEach(function (y) { hal += '<circle cx="' + (sida === 'v' ? B - 6.5 : 6.5) + '" cy="' + (H / 2 + y) + '" r="2.6"/>'; });
    return '<svg xmlns="http://www.w3.org/2000/svg" class="blad" viewBox="0 0 ' + B + ' ' + H + '">' + (hal ? '<g fill="none" stroke="#bbb" stroke-width=".15">' + hal + '</g>' : '') + inne + '</svg>';
  }
  /** Månadens tema: eget för månaden (o.sidor.t1 till t12) går före det som gäller alla. */
  function valtTema(o, man) { var id = (o.sidor || {})['t' + man] || o.tema; return id === 'arstid' ? ARSTID[man - 1] : id; }
  function list(sida, o, man, vanster, hoger) {
    var id = valtTema(o, man), x = X[sida], egen = id === 'egen' && o.bild, t = temat(id), f = egen ? '#fff' : t.text;
    var s = egen ? '<image x="' + x + '" y="' + Y0 + '" width="' + LB + '" height="' + LH + '" preserveAspectRatio="xMidYMid slice" href="' + esc(o.bild) + '"/><rect x="' + (x + 34) + '" y="' + (Y0 + 2) + '" width="60" height="11" rx="5.5" fill="#000" opacity=".38"/>'
      : '<use href="#bl-' + t.id + '" x="' + x + '" y="' + Y0 + '" width="' + LB + '" height="' + LH + '"/>';
    return s + text(x + LB / 2, Y0 + 10.4, vanster, hoger && vanster.length > 16 ? 7.2 : 10.5, { s: 1, f: f, a: 'middle', c: 'smal60' }) + linjer('M' + x + ' ' + Y0 + 'h' + LB + 'v' + (Y1 - Y0) + 'h' + -LB + 'Z M' + x + ' ' + INNER + 'h' + LB, .25);
  }
  function manadsnamn(man) { var a = del(man), b = del(man + 6 * DYGN), A = MAN[a.man - 1], B_ = MAN[b.man - 1].toLowerCase(); return a.man === b.man ? A + ' ' + a.ar : a.ar === b.ar ? A + ' – ' + B_ + ' ' + a.ar : A.slice(0, 3) + ' ' + a.ar + ' – ' + B_.slice(0, 3) + ' ' + b.ar; }
  /** Listens tema följer månaden där veckan har flest dagar. */
  function listman(man) { return del(man + 3 * DYGN).man; }

  /* ---------- Sidorna man väljer själv (Niklas 2026-12-29: olika sorter efter behov och månad) ----------
     Varje sort ritar ytan under bildlisten. x = vänsterkant, c = { ar, man, v (veckosida?), farg (prickarnas färg) } */
  var R = 5.7;
  function rad(x, y, w) { return 'M' + n(x) + ' ' + n(y) + 'H' + n(x + w); }
  function bock(x, y) { return 'M' + n(x) + ' ' + n(y - 3.3) + 'h3.2v3.2h-3.2Z'; }
  function prickat(d) { return linjer(d, .18, '#555', true); }
  /** Rader med bockruta, antal st från y och nedåt. */
  function bockar(x, y, w, antal) { var p = '', r = ''; for (var i = 0; i < antal; i++) { p += rad(x + 6, y + i * R, w - 6); r += bock(x, y + i * R); } return prickat(p) + linjer(r, .2); }
  function rader(x, y, w, antal) { var p = ''; for (var i = 0; i < antal; i++) p += rad(x, y + i * R, w); return prickat(p); }
  function prickrad(d) { return d ? '<path d="' + d + '" fill="none" stroke="#888" stroke-width=".45" stroke-linecap="round" stroke-dasharray="0 5"/>' : ''; }
  function rubrik(x, y, t, w) { return text(x, y, t, 8, { s: 1 }) + (w ? linjer(rad(x, y + 2, w) + 'm-1.8 -1l1.8 1l-1.8 1', .25) : ''); }
  /** Tabell: kolumner [rubrik, bredd] där bredd 0 = bockruta. */
  function tabell(x, kol, y, antal) {
    var s = '', d = '', r = '', X_ = x + 3, fri = LB - 6 - kol.reduce(function (a, k) { return a + (k[1] || 13); }, 0);
    kol.forEach(function (k, i) {
      var w = (k[1] || 13) + (i ? 0 : fri); s += text(k[1] ? X_ + .5 : X_ + w / 2, y - 7.4, k[0], 2.4, { w: 650, a: k[1] ? '' : 'middle' });
      for (var j = 0; j < antal; j++) { if (k[1]) d += rad(X_, y + j * R, w - 2.5); else r += bock(X_ + w / 2 - 1.6, y + j * R); } X_ += w;
    });
    return s + linjer(rad(x + 3, y - 5.6, LB - 6), .25) + prickat(d) + linjer(r, .2);
  }
  /** Bröllopet för sidan: nästa högtidsdag med årtal som heter något med bröllop, gifta eller vigsel, annars en med motivet ringar.
     Datumet kommer bara från o.fest (hubbens privata data) och får aldrig stå här. kvar = dagar från den första i sidans månad. */
  function brollop(c) {
    var fr = dag(c.ar, c.man, 1), l = (c.o && c.o.fest || []).filter(function (f) { return f.m !== 'fest' && f.ar; }).map(function (f) { return { t: dag(f.ar, f.man, f.d), namn: /bröllop|gift|vigsel/i.test(f.namn), ring: f.m === 'ringar' }; })
      .filter(function (f) { return f.t >= fr && (f.namn || f.ring); }).sort(function (a, b) { return b.namn - a.namn || a.t - b.t; })[0];
    if (!l) return null;
    var q = del(l.t); q.t = l.t; q.kvar = Math.round((l.t - fr) / DYGN); return q;
  }
  var SORTER = [
    { id: 'original', namn: 'Listor som i Jessis bujo', rita: function (x, c) {
      var x2 = x + 84, s = rubrik(x + 5, 29.6, 'Att göra', 40) + bockar(x + 3, 37, 78, 17) + rader(x2 + 8.5, 27.4, 32.5, 19) + rader(x + 3, 143, 78, 11) + bockar(x2 + 3, 143, 38, 11), i;
      for (i = 0; i < 19; i++) s += ring(x2 + 5, 26.2 + i * R, 1.25, c.farg);
      return s + linjer('M' + x2 + ' ' + INNER + 'V' + Y1, .25) + linjer(rad(x, 136, LB), .4);
    } },
    { id: 'rutor', namn: 'Bara bockrutor', rita: function (x) { return rubrik(x + 5, 29.6, 'Att göra', 40) + bockar(x + 3, 38, 58, 29) + bockar(x + 67, 38, 58, 29) + linjer('M' + (x + 64) + ' 34V' + Y1, .25); } },
    { id: 'fyra', namn: 'Fyra listor med egna rubriker', rita: function (x) {
      var s = ''; [0, 1].forEach(function (r) { [0, 1].forEach(function (k) { var a = x + 3 + k * 64, y = INNER + r * 91.5; s += linjer(rad(a, y + 9, 58), .3) + bockar(a, y + 17, 58, 13); }); });
      return s + linjer('M' + (x + 64) + ' ' + INNER + 'V' + Y1 + rad(x, INNER + 91.5, LB), .25);
    } },
    { id: 'sex', namn: 'Sex små listor med egna rubriker', rita: function (x) {
      var s = ''; [0, 1, 2].forEach(function (r) { [0, 1].forEach(function (k) { var a = x + 3 + k * 64, y = INNER + r * 61; s += linjer(rad(a, y + 8, 58), .3) + bockar(a, y + 15.5, 58, 8); }); });
      return s + linjer('M' + (x + 64) + ' ' + INNER + 'V' + Y1 + rad(x, INNER + 61, LB) + rad(x, INNER + 122, LB), .25);
    } },
    { id: 'kalkom', namn: 'Kalender och Kom ihåg', manad: true, rita: function (x, c) { return manadsrut(c.ar, c.man, x + 2, INNER + 2, LB - 4, 128, true, c.o) + rubrik(x + 4, 161, 'Kom ihåg') + rader(x + 4, 168, LB - 8, 7); } },
    { id: 'kalrutor', namn: 'Kalender och bockrutor', manad: true, rita: function (x, c) { return manadsrut(c.ar, c.man, x + 2, INNER + 2, LB - 4, 112, true, c.o) + rubrik(x + 4, 142, 'Att göra', 40) + bockar(x + 4, 151, 57, 10) + bockar(x + 67, 151, 57, 10); } },
    { id: 'kallistor', namn: 'Liten kalender och listor', manad: true, rita: function (x, c) {
      return manadsrut(c.ar, c.man, x + 66, INNER + 3, 58, 56, false) + rubrik(x + 4, 29.6, 'Viktigt', 40) + bockar(x + 3, 38, 57, 8) + linjer(rad(x, 82, LB), .4) +
        rubrik(x + 4, 90.5, 'Att göra', 40) + bockar(x + 3, 99, 57, 19) + rubrik(x + 68, 90.5, 'Handla', 40) + bockar(x + 67, 99, 57, 19) + linjer('M' + (x + 64) + ' ' + INNER + 'V' + Y1, .25);
    } },
    { id: 'vanor', namn: 'Vanor att bocka av', rita: function (x, c) {
      var antal = c.v ? 7 : new Date(Date.UTC(c.ar, c.man, 0)).getUTCDate(), namn = c.v ? 58 : 32, w = (LB - 6 - namn) / antal, r = 7.2, m = 19, y0 = 44, s = rubrik(x + 5, 29.6, 'Vanor', 40), d = '', i, j;
      for (i = 0; i < antal; i++) {
        var q = c.v ? i : dagen(dag(c.ar, c.man, i + 1)).v; s += text(x + 3 + namn + w * (i + .5), y0 - 1.6, c.v ? DAGAR[i].slice(0, 3) : i + 1, c.v ? 2.5 : 1.8, { a: 'middle', w: 600, f: q === 6 ? ROD : SVART });
        for (j = 0; j < m; j++) d += 'M' + n(x + 3 + namn + w * i) + ' ' + n(y0 + j * r + (c.v ? .6 : 2)) + 'h' + n(c.v ? w - .8 : w) + 'v' + n(c.v ? r - 1.2 : w) + 'h' + n(-(c.v ? w - .8 : w)) + 'Z';
      }
      for (j = 0; j < m; j++) i = 0, s += prickat(rad(x + 3, y0 + j * r + 5.2, namn - 3));
      return s + linjer(d, .18) + rubrik(x + 5, 190, 'Hur gick det?') + rader(x + 5, 197, LB - 10, 1);
    } },
    { id: 'mat', namn: 'Veckans mat och handla', rita: function (x) {
      var s = '', h = (Y1 - INNER) / 7; DAGAR.forEach(function (t, i) { var y = INNER + i * h; s += text(x + 3, y + 7, t, 7, { s: 1, f: i === 6 ? ROD : SVART }) + rader(x + 3, y + 12.8, 70, 3) + (i ? linjer(rad(x, y, 76), .25) : ''); });
      return s + rubrik(x + 80, 29.6, 'Handla', 40) + bockar(x + 79, 38, 46, 29) + linjer('M' + (x + 76) + ' ' + INNER + 'V' + Y1, .25);
    } },
    { id: 'sysslor', namn: 'Sysslor dag för dag', rita: function (x) {
      var s = '', h = (Y1 - INNER) / 4; DAGAR.concat('När det passar').forEach(function (t, i) { var a = x + (i % 2) * 64, y = INNER + Math.floor(i / 2) * h; s += text(a + 3, y + 7, t, 7, { s: 1, f: i === 6 ? ROD : SVART }) + bockar(a + 3, y + 14.5, 58, 5) + (i % 2 || !i ? '' : linjer(rad(x, y, LB), .25)); });
      return s + linjer('M' + (x + 64) + ' ' + INNER + 'V' + Y1, .25);
    } },
    { id: 'presenter', namn: 'Presenter', rita: function (x) { return rubrik(x + 5, 29.6, 'Presenter', 40) + tabell(x, [['Till', 34], ['Present', 48], ['Köpt', 0], ['Inslagen', 0]], 45, 28); } },
    { id: 'rakningar', namn: 'Räkningar', rita: function (x) { return rubrik(x + 5, 29.6, 'Räkningar', 40) + tabell(x, [['Vad', 48], ['Belopp', 25], ['Förfaller', 25], ['Betald', 0]], 45, 28); } },
    { id: 'humor', namn: 'Humör och sömn', rita: function (x, c) {
      var antal = c.v ? 7 : new Date(Date.UTC(c.ar, c.man, 0)).getUTCDate(), r = c.v ? 12 : 5.05, b = c.v ? 6.6 : 4.2, y0 = 45, s = rubrik(x + 5, 29.6, 'Humör', 34) + rubrik(x + 69, 29.6, 'Sömn, timmar', 40), d = '', i, j;
      ['Toppen', 'Bra', 'Okej', 'Trött', 'Låg'].forEach(function (t, k) { s += text(x + 21 + k * 9.4, y0 - 4.4, t, 1.9, { a: 'middle', w: 600 }); });
      for (j = 0; j < 7; j++) s += text(x + 73 + j * 7.8, y0 - 4.4, j ? j + 4 + (j === 6 ? '+' : '') : '4', 2.2, { a: 'middle', w: 600 });
      for (i = 0; i < antal; i++) {
        var g = c.v ? i : dagen(dag(c.ar, c.man, i + 1)).v, y = y0 + i * r;
        s += text(x + 4, y + .8, c.v ? DAGAR[i].slice(0, 3) : i + 1, c.v ? 3 : 2.4, { w: 600, f: g === 6 ? ROD : SVART }) + (c.v ? '' : text(x + 9.4, y + .8, DAGAR[g].slice(0, 3), 1.8, { f: g === 6 ? ROD : GRA }));
        for (j = 0; j < 12; j++) d += 'M' + n(j < 5 ? x + 21 + j * 9.4 - b / 2 : x + 73 + (j - 5) * 7.8 - b / 2) + ' ' + n(y - b / 2) + 'h' + b + 'v' + b + 'h-' + b + 'Z';
      }
      return s + linjer(d, .2) + (c.v ? rubrik(x + 5, 140, 'Tankar', 40) + rader(x + 4, 150, LB - 8, 9) : '') + linjer('M' + (x + 65) + ' ' + INNER + 'V' + (c.v ? 131 : Y1) + (c.v ? rad(x, 131, LB) : ''), .25);
    } },
    { id: 'stad', namn: 'Städschema, rum för rum', manad: true, rita: function (x) {
      var s = rubrik(x + 5, 29.6, 'Städschema', 40), p = '', r = '', k = '';
      [['Varje vecka', 80], ['Varannan', 104.5], ['Månad', 119.5]].forEach(function (t) { s += text(x + t[1], 31.5, t[0], 2.1, { a: 'middle', w: 650 }); });
      ['Kök', 'Badrum', 'Sovrum', 'Vardagsrum', 'Hall och tvätt', ''].forEach(function (t, i) {
        var y = 35 + i * 28.1; k += rad(x, y, LB); s += t ? text(x + 4, y + 7, t, 6.6, { s: 1 }) : ''; if (!t) p += rad(x + 4, y + 7, 34);
        for (var j = 0; j < 3; j++) { var yy = y + 13.6 + j * 6; p += rad(x + 4, yy, 58); [67, 72.6, 78.2, 83.8, 89.4, 99, 106.6, 118].forEach(function (a) { r += bock(x + a, yy); }); }
      });
      return s + linjer(k, .25) + prickat(p) + linjer(r, .2) + linjer('M' + (x + 95.5) + ' 35V' + Y1 + 'M' + (x + 113) + ' 35V' + Y1, .13, '#aaa');
    } },
    { id: 'spar', namn: 'Sparmål', rita: function (x, c) {
      var s = rubrik(x + 5, 29.6, 'Sparmål', 40), i, d = '', bx = x + 8, bw = 48;
      s += text(x + 5, 42, 'Vi sparar till', 2.6, { w: 600 }) + text(x + 5, 50, 'Summa', 2.6, { w: 600 }) + text(x + 66, 50, 'Klart senast', 2.6, { w: 600 }) + prickat(rad(x + 25, 42.4, LB - 30) + rad(x + 16, 50.4, 44) + rad(x + 84, 50.4, 39));
      s += '<path d="M' + (bx + 6) + ' 66h' + (bw - 12) + 'v4q6 1.5 6 8V190q0 8 -8 8h-' + (bw - 16) + 'q-8 0 -8 -8V78q0 -6.5 6 -8Z" fill="#fbfdff" stroke="' + SVART + '" stroke-width=".5"/><rect x="' + (bx + 4) + '" y="59.5" width="' + (bw - 8) + '" height="6.5" rx="1.6" fill="' + c.farg + '" stroke="' + SVART + '" stroke-width=".4"/>';
      for (i = 0; i < 10; i++) { var y = 198 - i * 11.6; if (i) d += rad(bx, y, bw); s += text(bx + bw / 2, y - 4.4, (i + 1) * 10 + ' %', 3, { a: 'middle', f: GRA }); }
      return s + linjer(d, .2, '#999') + rubrik(x + 66, 66, 'Insatt', 40) + text(x + 66.5, 73.5, 'Datum', 2.4, { w: 650 }) + text(x + 92, 73.5, 'Belopp', 2.4, { w: 650 }) + rader(x + 66, 81, 22, 21) + rader(x + 92, 81, 31, 21);
    } },
    { id: 'kaninsida', namn: 'Kaninsidan', rita: function (x, c) {
      var antal = c.v ? 7 : new Date(Date.UTC(c.ar, c.man, 0)).getUTCDate(), w = (LB - 26) / antal, b = Math.min(w - .4, 5), s = rubrik(x + 5, 29.6, 'Kaninerna', 40) + pa(x + 104, 34, 1.05, kanin('#a58266')) + pa(x + 116, 34, .75, kanin('#8f8a93')), d = '', i;
      for (i = 0; i < antal; i++) { var g = c.v ? i : dagen(dag(c.ar, c.man, i + 1)).v; s += text(x + 22 + (i + .5) * w, 40, c.v ? DAGAR[i].slice(0, 3) : i + 1, c.v ? 2.4 : 1.7, { a: 'middle', w: 600, f: g === 6 ? ROD : SVART }); }
      ['Hö', 'Foder', 'Vatten', 'Grönt', 'Motion'].forEach(function (t, j) { var y = 42 + j * 6.4; s += text(x + 4, y + b / 2 + 1, t, 2.7, { w: 500 }); for (i = 0; i < antal; i++) d += 'M' + n(x + 22 + (i + .5) * w - b / 2) + ' ' + n(y) + 'h' + n(b) + 'v' + n(b) + 'h' + n(-b) + 'Z'; });
      return s + linjer(d, .18) + rubrik(x + 4, 85, 'Burstädning', 40) + bockar(x + 3, 94, 57, 6) + rubrik(x + 68, 85, 'Klor och päls', 40) + bockar(x + 67, 94, 57, 6) +
        rubrik(x + 4, 137, 'Vikt', 40) + text(x + 3.5, 143.6, 'Datum', 2.4, { w: 650 }) + text(x + 26, 143.6, 'Vem och gram', 2.4, { w: 650 }) + rader(x + 3, 151, 20, 9) + rader(x + 26, 151, 34, 9) +
        rubrik(x + 68, 137, 'Veterinär', 40) + text(x + 67.5, 143.6, 'Datum', 2.4, { w: 650 }) + text(x + 90, 143.6, 'Vad', 2.4, { w: 650 }) + rader(x + 67, 151, 20, 9) + rader(x + 90, 151, 34, 9) +
        linjer(rad(x, 76, LB) + rad(x, 128, LB) + 'M' + (x + 64) + ' 76V' + Y1, .25);
    } },
    { id: 'brollop', namn: 'Bröllop: nedräkning och att göra', rita: function (x, c) {
      var B = brollop(c), s = rubrik(x + 5, 29.6, 'Bröllopet', 40) + pa(x + 112, 37, 1.5, parringar()), i, y = 53, delar, d = '';
      if (B) {
        s += text(x + 5, 39, DAGAR[B.v] + ' ' + B.d + ' ' + MAN[B.man - 1].toLowerCase() + ' ' + B.ar, 3.6, { w: 650 }) + text(x + 5, 46, B.kvar ? B.kvar + (B.kvar === 1 ? ' dag' : ' dagar') + ' kvar den 1 ' + MAN[c.man - 1].toLowerCase() : 'Idag är det dags!', 3.2);
        var v = Math.ceil(B.kvar / 7);
        if (v && v <= 48) {   // en ruta per vecka att kryssa, den sista är bröllopsveckan
          s += text(x + 5, 53, 'Veckor kvar, kryssa en i taget', 2.4, { f: GRA });
          for (i = 0; i < v; i++) { var a = x + 5 + i % 16 * 7.4, b = 55 + Math.floor(i / 16) * 7.4; d += 'M' + n(a) + ' ' + n(b) + 'h6.4v6.4h-6.4Z'; s += text(a + 3.2, b + 4.2, v - i, 2.6, { a: 'middle', f: '#96690f' }); }
          y = 57 + Math.ceil(v / 16) * 7.4;
        }
        delar = manader(dag(c.ar, c.man, 1), B.t).map(function (q) { return MAN[q[1] - 1]; });
        if (delar.length > 4) delar = delar.slice(0, 3).concat('Sedan, fram till dagen');
        if (delar.length < 4) delar.push('Dagen före');
        if (delar.length % 2) delar.push('Efteråt');
      } else { s += text(x + 5, 40, 'Dagen', 2.8, { w: 600 }) + text(x + 5, 47.5, 'Dagar kvar', 2.8, { w: 600 }) + prickat(rad(x + 17, 40.4, 50) + rad(x + 23, 47.9, 44)); delar = ['Först', 'Sedan', 'Sista månaden', 'Dagen före']; }
      var rh = (Y1 - y) / (delar.length / 2), k = '';
      delar.forEach(function (t, j) { var a = x + j % 2 * 64, yy = y + (j >> 1) * rh; if (j % 2 === 0) k += rad(x, yy, LB); s += rubrik(a + 4, yy + 8, t, 40) + bockar(a + 3, yy + 17, 58, Math.floor((rh - 19) / R) + 1); });
      return s + linjer(d, .2) + linjer(k + 'M' + (x + 64) + ' ' + n(y) + 'V' + Y1, .25);
    } },
    { id: 'brollopgast', namn: 'Bröllop: gästlista och budget', rita: function (x) {
      return rubrik(x + 5, 29.6, 'Gästlista', 40) + tabell(x, [['Namn', 50], ['Mat och allergi', 40], ['Bjuden', 0], ['Kommer', 0]], 45, 15) + linjer(rad(x, 130, LB), .25) + rubrik(x + 5, 139, 'Budget', 40) + tabell(x, [['Vad', 50], ['Budget', 24], ['Kostade', 24], ['Betald', 0]], 154, 9);
    } },
    { id: 'linjer', namn: 'Linjerad', rita: function (x) { return rader(x + 4, INNER + 9, LB - 8, 31); } },
    { id: 'prickar', namn: 'Prickat papper', rita: function (x) {
      var d = ''; for (var y = INNER + 4; y < Y1 - 1; y += 5) d += 'M' + (x + 4) + ' ' + y + 'h120.1';
      return prickrad(d);
    } }
  ];
  /* Platserna: ls = listan bredvid veckan, ms = månadens sida, es = månadens extrasida. o.sidor = { ls: id, ls12: id, ... } */
  /** Veckosidans upplägg (Niklas 2026-12-29). bock = bockruta på varje rad, tom = inga linjer, form = var dagarna ligger. */
  var VECKOR = [
    { id: 'sex', namn: 'Sex rutor, som i Jessis bujo' },
    { id: 'sexbock', namn: 'Sex rutor med bockrutor', bock: true },
    { id: 'sextom', namn: 'Sex rutor utan linjer', tom: true },
    { id: 'atta', namn: 'Lika stora dagar och Kom ihåg', form: 'atta' },
    { id: 'attabock', namn: 'Lika stora dagar med bockrutor', form: 'atta', bock: true },
    { id: 'rader', namn: 'En dag per rad', form: 'rader' },
    { id: 'tider', namn: 'Tidslinje med klockslag', form: 'tider' },
    { id: 'tredelat', namn: 'Morgon, dag och kväll', form: 'rader', falt: ['Morgon', 'Dag', 'Kväll'] },
    { id: 'tvakol', namn: 'Två kolumner: Jessi och vi båda', form: 'rader', falt: ['Jessi', 'Vi båda'] },
    { id: 'sexprick', namn: 'Sex rutor med prickat papper', prick: true },
    { id: 'uppslag', namn: 'Veckan över hela uppslaget', form: 'uppslag' }
  ];
  var FORVAL = { vs: 'sex', ls: 'original', ms: 'kalrutor', es: 'rutor' };
  function sort(plats, man, o) {
    var v = o.sidor || {};
    function finns(id) { return (plats === 'vs' ? VECKOR : SORTER).filter(function (q) { return q.id === id && !(plats === 'ls' && q.manad); })[0]; }
    return finns(v[plats + man]) || finns(v[plats]) || finns(FORVAL[plats]);
  }
  function valfri(sida, plats, ar, man, rubr, o) {
    var id = valtTema(o, man), t = temat(id), farg = id === 'egen' ? '#d9d9d9' : t.farg[1] === '#ffffff' ? '#dddddd' : t.farg[1];
    return ark(sida, o, list(sida, o, man, rubr, true) + sort(plats, man, o).rita(X[sida], { ar: ar, man: man, v: plats === 'ls', farg: farg, o: o }));
  }
  function listsida(man, o, manar) {
    var a = del(man + 3 * DYGN), S = sort('vs', a.man, o);
    if (S.form === 'uppslag') return ark('v', o, list('v', o, a.man, manadsnamn(man)) + halvvecka(X.v, man, 0, 4, o, manar, S));
    return valfri('v', 'ls', a.ar, a.man, manadsnamn(man), o);
  }

  /** Födelsedagarna och högtidsdagarna (o.fest) en viss dag: [{ namn, ar, m: motivet }]. Aldrig före året det händer. Den 29 februari firas den 28 när det inte är skottår. */
  function fester(d, o) { return (o.fest || []).filter(function (f) { return !(f.ar > d.ar) && f.man === d.man && (f.d === d.d || f.man === 2 && f.d === 29 && d.d === 28 && del(d.t + DYGN).man === 3); }); }
  /** Högst tre banderoller i en ruta. Fler fester än så skrivs som vanliga rader. */
  var BAND = 3;
  var FB = 43;
  function festram(x, y, w, h, m) {
    return '<rect x="' + n(x + .7) + '" y="' + n(y + .7) + '" width="' + n(w - 1.4) + '" height="' + n(h - 1.4) + '" rx="1.2" fill="none" stroke="' + m.kant + '" stroke-width=".6"/><rect x="' + n(x + 1.5) + '" y="' + n(y + 1.5) + '" width="' + n(w - 3) + '" height="' + n(h - 3) + '" rx=".8" fill="none" stroke="' + m.prick + '" stroke-width=".25" stroke-dasharray=".1 1.1" stroke-linecap="round"/>';
  }
  function festhojd(h, antal) { return antal && h >= 35 ? (h < 60 ? 18.5 : 45) + (Math.min(antal, BAND) - 1) * 8.4 : 0; }
  /** Festen i dagens ruta: namnen på banderoller så att ytan ovanför är fri att skriva på (Jessi 2026-12-29), och motivet på den första. I de låga rutorna på helgen utan ord och figurer på sidorna. */
  function festruta(x, y, w, h, fest, ar) {
    if (h < 35) {   // en dag per rad: festen ligger till höger, FB bred
      var q0 = MOTIV[fest[0].m], antal = Math.min(fest.length, BAND), fx = x + w - FB, steg = antal > 2 ? 7.4 : 8.4;
      return festram(x, y, w, h, q0) + '<g transform="translate(' + n(fx) + ' ' + n(y + 1.6) + ')"><rect width="' + n(FB - 1.6) + '" height="' + n(h - 3.2) + '" fill="' + q0.botten + '"/>' + q0.stro(70 + antal, FB - 1.6, h - 5, 26) + '</g>' +
        (antal > 2 ? '' : pa(fx + FB / 2 - .8, y + h - 2.2, antal > 1 ? .6 : .95, q0.figur())) +
        fest.slice(0, BAND).map(function (f, i) { var q = MOTIV[f.m]; return pa(fx + FB / 2 - .8, y + (antal > 1 ? 6 : 7.4) + i * steg, antal > 1 ? .9 : 1, banderoll(festnamn(f, ar), q.band || q.kant, q.mork)); }).join('');
    }
    var lag = h < 60, hojd = festhojd(h, fest.length), topp = h - hojd, m = MOTIV[fest[0].m], sidor = m.sidor(), b = y + topp + (lag ? 5.3 : 6.2), sista = b + (Math.min(fest.length, BAND) - 1) * 8.4;
    return festram(x, y, w, h, m) +
      '<g transform="translate(' + n(x + 1.6) + ' ' + n(y + topp) + ')"><rect y="-.8" width="' + n(w - 3.2) + '" height="' + n(hojd - 1) + '" fill="' + m.botten + '"/>' + m.stro(70 + fest.length, w - 3.2, hojd - 3, lag ? 26 : 60) + '</g>' +
      (lag ? pa(x + w / 2, y + h - 2.4, .82, m.figur()) :
        pa(x + 7.5, y + h - 13, 1.45, sidor[0]) + pa(x + w - 7.5, y + h - 13, 1.45, sidor[1]) + pa(x + w / 2, y + h - 3, 1.65, m.figur()) + text(x + w / 2, sista + 11, m.ord, 7, { s: 1, f: m.text, a: 'middle' })) +
      fest.slice(0, BAND).map(function (f, i) { var q = MOTIV[f.m]; return pa(x + w / 2, b + i * 8.4, 1, banderoll(festnamn(f, ar), q.band || q.kant, q.mork)); }).join('');
  }
  /** Festen när dagen är delad i fält: banderollen under dagens namn, så att fälten är fria. Flera namn delar på den. */
  function festhuvud(x, y, w, h, fest, ar) {
    var q = MOTIV[fest[0].m];
    return festram(x, y, w, h, q) + pa(x + 33.4, y + 14.6, .5, q.figur()) + pa(x + 20.5, y + h - 4.8, .9, banderoll(fest.map(function (f) { return festnamn(f, ar); }).join(', '), q.band || q.kant, q.mork));
  }
  function festnamn(f, ar) { return f.namn + (f.ar && ar > f.ar ? ' ' + (ar - f.ar) + ' år' : ''); }
  function manfas(cx, cy, m) { return '<circle cx="' + n(cx) + '" cy="' + cy + '" r="1.25" fill="' + (m === 0 ? SVART : '#fff') + '" stroke="' + SVART + '" stroke-width=".2"/>' + (m === 1 || m === 3 ? '<path d="M' + n(cx) + ' ' + n(cy - 1.25) + 'a1.25 1.25 0 0 ' + (m === 1 ? 0 : 1) + ' 0 2.5Z" fill="' + SVART + '"/>' : ''); }
  /** En dag. S = upplägget (VECKOR). I låga rader ligger linjerna till höger om dagens namn. */
  function ruta(d, x, y, w, h, o, manar, S) {
    var f = d.rod ? ROD : SVART, s = '<text x="' + n(x + 1.6) + '" y="' + n(y + 7) + '" fill="' + f + '"><tspan font-family="Inter" font-size="6">' + d.d + '</tspan><tspan font-family="Allison" font-size="8.8" dx="1.3">' + DAGAR[d.v] + '</tspan></text>', rader = [], r = 5.3, start = y + 16.4, i, linje = '', bockad = '', prickar = '', smal = h < 35, hx = smal ? x + 40 : x + w, fest = fester(d, o), bild = festhojd(h, fest.length);
    if (fest.length) s = (S.falt ? festhuvud : festruta)(x, y, w, h, fest, d.ar) + s;
    s += text(hx - 1.2, y + 2.8, dagNr(d.t), 1.7, { a: 'end', f: GRA });
    if (o.namn && d.namn) s += text(x + 1.7, y + 11, d.namn.toUpperCase(), 1.75, { f: GRA, l: .08 });
    if (manar && manar[d.t] !== undefined) {
      var m = manar[d.t], cx = hx - 2.6, cy = y + 5.6;   // ny = fylld, full = tom ring, som i almanackan
      s += manfas(cx, cy, m);
    }
    if (!S.falt) fest.slice(BAND).forEach(function (f) { rader.push([festnamn(f, d.ar), MOTIV[f.m].text, 0]); });   // 0 = handstil
    d.helg.forEach(function (t) { rader.push([t, d.rod && d.helg.length ? ROD : SVART, 650]); });
    if (o.temadagar) d.tema.forEach(function (t) { rader.push([t, SVART, 450]); });
    var lx = smal ? hx + 1 : x + 1.2, lslut = x + w - (smal && fest.length ? FB + 1 : 1.2), forsta = smal ? y + 6.6 : start, hopp = smal ? 0 : rader.length;   // helgdagens rad får ingen bockruta
    if (S.falt) {
      var fw = (w - 40) / S.falt.length;
      for (i = 0; i < 4; i++) for (var j = 0; j < S.falt.length; j++) linje += rad(hx + j * fw + 1.4, forsta + i * r, fw - 2.8);
    } else if (S.prick) {
      for (i = Math.max(0, hopp - 1); start + i * 5 < y + h - 2 - bild; i++) prickar += 'M' + n(x + 3.8) + ' ' + n(start + i * 5) + 'h' + (Math.floor((w - 6) / 5) * 5 + .1);
    } else if (!S.tom) for (i = 0; forsta + i * r < y + h - 1.5 - bild; i++) { var b = S.bock && i >= hopp; linje += 'M' + n(lx + (b ? 5 : 0)) + ' ' + n(forsta + i * r) + 'H' + n(lslut); if (b) bockad += bock(lx + .5, forsta + i * r); }
    if (smal) { start = y + 15.6; r = 3.6; if (S.falt && fest.length) { start = y + 15; r = 2.7; rader = rader.slice(0, 2); } }
    rader.forEach(function (a, j) { s += a[2] ? text(x + 1.7, start + j * r - 1.3, a[0], 2.7, { f: a[1], w: a[2], c: 'smal' }) : text(x + 2, start + j * r - .6, a[0], n(Math.min(5.8, 125 / a[0].length)), { s: 1, f: a[1], c: 'smal' }); });
    return s + linjer(linje, .13, '#aaa') + (bockad ? linjer(bockad, .2) : '') + prickrad(prickar);
  }
  /** Halva veckan på en sida, två dagar i bredd: måndag till torsdag till vänster, resten och Kom ihåg till höger. */
  function halvvecka(x, man, fran, antal, o, manar, S) {
    var s = '', w = LB / 2, h = (Y1 - INNER) / 2, i;
    for (i = 0; i < antal; i++) s += ruta(dagen(man + (fran + i) * DYGN), x + i % 2 * w, INNER + (i >> 1) * h, w, h, o, manar, S);
    if (antal < 4) s += rubrik(x + w + 3, INNER + h + 8, 'Kom ihåg', 40) + bockar(x + w + 2, INNER + h + 17, w - 5, 13);
    return s + linjer('M' + (x + w) + ' ' + INNER + 'V' + Y1 + rad(x, INNER + h, LB), .25);
  }
  /** Delar en text i rader med högst max tecken, bara mellan orden. */
  function bryt(t, max) { var ut = ['']; t.split(' ').forEach(function (o) { var i = ut.length - 1; if (ut[i] && (ut[i] + ' ' + o).length > max) ut.push(o); else ut[i] += (ut[i] ? ' ' : '') + o; }); return ut; }
  /** Sju kolumner med klockslag 06 till 22. Festen ligger längst ner i kolumnen, med banderollen på högkant. */
  function tidslinje(x, man, o, manar) {
    var tb = 8, w = (LB - tb) / 7, y1 = INNER + 27.5, rh = 7.6, y2 = y1 + 17 * rh, s = '', d = '', tunn = '', i, k;
    for (k = 0; k < 17; k++) { s += text(x + tb - 1.2, y1 + k * rh + 2.9, ('0' + (k + 6)).slice(-2), 2.3, { a: 'end', f: GRA }); tunn += rad(x, y1 + k * rh, LB); }
    for (i = 0; i < 7; i++) {
      var g = dagen(man + i * DYGN), a = x + tb + i * w, f = g.rod ? ROD : SVART, fest = fester(g, o), yy = INNER + 14.4;
      if (fest.length) {
        var m = MOTIV[fest[0].m], b = fest.slice(0, 3), bred = b.length * 5.6;
        s += festram(a, INNER, w, Y1 - INNER, m) + '<rect x="' + n(a + 1.6) + '" y="' + n(y2 + .3) + '" width="' + n(w - 3.2) + '" height="' + n(Y1 - y2 - 2) + '" fill="' + m.botten + '"/>' +
          b.map(function (q, j) { var M = MOTIV[q.m]; return '<g transform="translate(' + n(a + (b.length > 2 ? 4.3 : 4.6) + j * 4.6) + ' ' + n((y2 + Y1) / 2 - .4) + ') rotate(-90) scale(' + (b.length > 2 ? .53 : .6) + ')">' + banderoll(festnamn(q, g.ar), M.band || M.kant, M.mork) + '</g>'; }).join('') +
          (b.length < 3 ? pa(a + (w - 1.6 + bred + 1.4) / 2, Y1 - 6, b.length > 1 ? .42 : .8, m.figur()) : '');
      }
      s += text(a + 1.8, INNER + 6.4, g.d, 5, { f: f }) + text(a + 1.8, INNER + 12, DAGAR[i], 5.2, { s: 1, f: f });
      if (manar && manar[g.t] !== undefined) s += manfas(a + w - 3.4, INNER + 4.8, manar[g.t]);
      if (o.namn && g.namn) g.namn.toUpperCase().split(', ').slice(0, 3).forEach(function (t) { s += text(a + 1.8, yy, t, 1.55, { f: GRA, l: .05 }); yy += 2; });
      yy = Math.max(yy + .3, INNER + 18.9);
      var rader = []; g.helg.forEach(function (t) { bryt(t, 15).forEach(function (q) { rader.push([q, f, 650]); }); });
      if (o.temadagar) g.tema.forEach(function (t) { bryt(t, 15).forEach(function (q) { rader.push([q, SVART, 450]); }); });
      rader.slice(0, 4).forEach(function (q) { s += text(a + 1.8, yy, q[0], n(Math.min(1.8, 26 / q[0].length)), { f: q[1], w: q[2] }); yy += 2.1; });
      d += 'M' + n(a) + ' ' + INNER + 'V' + Y1;
    }
    return s + linjer(tunn, .13, '#aaa') + linjer(d + rad(x, y1, LB) + rad(x, y2, LB), .25);
  }
  function veckosida(man, o, manar) {
    var q = del(man + 3 * DYGN), S = sort('vs', q.man, o), x = X.h, s = list('h', o, q.man, 'Vecka ' + vecka(man)), kant = '', w, h, i;
    function en(i, a, y, w, h) { s += ruta(dagen(man + i * DYGN), a, y, w, h, o, manar, S); }
    if (S.form === 'rader') {
      var F = S.falt, t = INNER + (F ? 6.5 : 0);
      h = (Y1 - t) / 7; for (i = 0; i < 7; i++) { en(i, x, t + i * h, LB, h); if (i || F) kant += rad(x, t + i * h, LB); }
      if (F) F.forEach(function (namn, j) { var fw = (LB - 40) / F.length; s += text(x + 40 + (j + .5) * fw, INNER + 5, namn, 6, { s: 1, a: 'middle' }); kant += 'M' + n(x + 40 + j * fw) + ' ' + INNER + 'V' + Y1; });
    } else if (S.form === 'tider') { s += tidslinje(x, man, o, manar);
    } else if (S.form === 'uppslag') { s += halvvecka(x, man, 4, 3, o, manar, S);
    } else if (S.form === 'atta') {
      h = (Y1 - INNER) / 4; w = LB / 2; for (i = 0; i < 7; i++) { en(i, x + i % 2 * w, INNER + (i >> 1) * h, w, h); if (i > 1 && i % 2 === 0) kant += rad(x, INNER + (i >> 1) * h, LB); }
      s += rubrik(x + w + 3, INNER + 3 * h + 8, 'Kom ihåg') + bockar(x + w + 2, INNER + 3 * h + 15.5, w - 5, 5); kant += 'M' + n(x + w) + ' ' + INNER + 'V' + Y1;
    } else {
      w = LB / 3; h = (Y1 - INNER) / 2; for (i = 0; i < 5; i++) en(i, x + i % 3 * w, INNER + (i > 2 ? h : 0), w, h);
      en(5, x + 2 * w, INNER + h, w, h / 2); en(6, x + 2 * w, INNER + h * 1.5, w, h / 2);
      kant = 'M' + n(x + w) + ' ' + INNER + 'V' + Y1 + 'M' + n(x + 2 * w) + ' ' + INNER + 'V' + Y1 + rad(x, INNER + h, LB) + rad(x + 2 * w, INNER + h * 1.5, w);
    }
    return ark('h', o, s + (kant ? linjer(kant, .25) : ''));
  }
  /** Månad i rutnät. stor = en ruta per dag att skriva i. */
  function manadsrut(ar, man, x, y, w, h, stor, o) {
    var t0 = mandag(dag(ar, man, 1)), kol = (w - (stor ? 7 : 4)) / 7, vk = stor ? 7 : 4, huv = stor ? 6 : 9, rad = (h - huv) / 6, s = '', c, r;
    if (!stor) s += text(x + w / 2, y + 3.6, MAN[man - 1], 6.4, { s: 1, a: 'middle' });
    for (c = 0; c < 7; c++) s += text(x + vk + kol * (c + .5), y + huv - 1.6, stor ? DAGAR[c].slice(0, 3) : DAGAR[c][0], stor ? 2.7 : 1.9, { a: 'middle', w: 650, f: c === 6 ? ROD : SVART });
    var d = '';
    for (r = 0; r < 6; r++) {
      var forsta = t0 + r * 7 * DYGN;
      if (del(forsta).man !== man && del(forsta + 6 * DYGN).man !== man) break;
      s += text(x + vk / 2, y + huv + rad * r + (stor ? 4 : rad * .68), vecka(forsta), stor ? 2.2 : 1.5, { a: 'middle', f: GRA });
      for (c = 0; c < 7; c++) {
        var g = dagen(forsta + c * DYGN); if (g.man !== man) continue;
        if (stor) {
          var rx = x + vk + kol * c, ry = y + huv + rad * r;
          s += text(rx + 1.2, ry + 4, g.d, 3.4, { f: g.rod ? ROD : SVART, w: 500 }); d += 'M' + n(rx) + ' ' + n(ry) + 'h' + n(kol) + 'v' + n(rad) + 'h' + n(-kol) + 'Z';
          fester(g, o || {}).slice(0, 1).forEach(function (f) { s += pa(rx + kol - 4.4, ry + 6.4, .62, MOTIV[f.m].figur()) + text(rx + 1, ry + rad - (g.helg.length ? 6 : 1.8), f.namn, n(Math.min(4.2, 38 / f.namn.length)), { s: 1, f: MOTIV[f.m].text, c: 'smalr' }); });
          g.helg.slice(0, 1).forEach(function (q) {   // långa namn på två rader, annars går de ut ur rutan
            var i = q.length > 16 ? q.lastIndexOf(' ') : -1;
            (i > 0 ? [q.slice(0, i), q.slice(i + 1)] : [q]).forEach(function (del_, j, l) { s += text(rx + 1, ry + rad - 1.4 - (l.length - 1 - j) * 2.3, del_, del_.length > 16 ? 1.55 : 1.75, { f: g.rod ? ROD : SVART, c: 'smalr' }); });
          });
        } else s += text(x + vk + kol * (c + .5), y + huv + rad * (r + .68), g.d, 2.3, { a: 'middle', f: g.rod ? ROD : SVART, w: g.rod ? 650 : 400 });
      }
    }
    return s + (stor ? linjer(d, .18) : '');
  }
  function oversikt(fr, till, o) {
    var a = del(fr), b = del(till), m = manader(fr, till).slice(0, 12), x = X.h, s = list('h', o, a.man, a.ar === b.ar ? String(a.ar) : a.ar + ' och ' + b.ar);
    var kol = m.length > 4 ? 3 : 2, w = (LB - 4) / kol, h = (Y1 - INNER - 4) / Math.max(m.length > 9 ? 4 : 3, Math.ceil(m.length / kol));
    m.forEach(function (q, j) { s += manadsrut(q[0], q[1], x + 2 + j % kol * w + 1.5, INNER + 3 + Math.floor(j / kol) * h, w - 3, h - 3, false); });
    return ark('h', o, s);
  }
  function anteckningar(o, man) { return ark('v', o, list('v', o, man, 'Anteckningar') + rader(X.v + 4, INNER + 9, LB - 8, 31)); }
  function manader(fr, till) { var a = del(fr), b = del(till), ut = [], i; for (i = a.ar * 12 + a.man - 1; i <= b.ar * 12 + b.man - 1; i++) ut.push([Math.floor(i / 12), i % 12 + 1]); return ut; }
  /** Vilka sidor det blir, i den ordning de sitter i pärmen: höger, vänster, höger ... Antalet är alltid jämnt.
     En månad: månadens sida först och extrasidan på sista baksidan, där den hamnar mot nästa månad.
     Flera: årskalendern först, och före den vecka där månaden börjar ett uppslag med extrasidan och månadens sida. */
  function plan(o) {
    var M = manader(o.fran, o.till), en = M.length === 1, i = 0, ut = [en ? ['ms', M[0]] : ['ar']];
    veckor(o.fran, o.till).forEach(function (t) {
      if (!en && o.manader) for (var s = del(t + 6 * DYGN); i < M.length && M[i][0] * 12 + M[i][1] <= s.ar * 12 + s.man; i++) ut.push(['es', M[i]], ['ms', M[i]]);
      ut.push(['ls', t], ['vecka', t]);
    });
    ut.push(en ? ['es', M[0]] : ['slut', M[M.length - 1]]);
    return ut;
  }

  /** Alla veckor som har någon dag i intervallet, hela veckor. */
  function veckor(fr, till) { var ut = [], t = mandag(fr); for (; t <= till; t += 7 * DYGN) ut.push(t); return ut; }
  function tid(s) { var a = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ''); if (!a) return null; var t = dag(+a[1], +a[2], +a[3]); return del(t).d === +a[3] ? t : null; }

  /** Så gör man, steg för steg (Niklas 2026-12-29). Visas i kortet och på sidan som skrivs ut. sidor = antalet A5-sidor. */
  function steg(papper, sidor) {
    var blad = sidor / 2, ark = papper === 'a5' ? blad : papper === 'enkel' ? blad : Math.ceil(blad / 2), alla = ark === 1 ? 'arket' : 'alla ' + ark + ' ark';
    if (papper === 'a5') return { ark: ark, steg: ['Välj i skrivarens ruta: papper A5, dubbelsidigt, vänd längs långsidan, skala 100\u00a0%.', 'Skriv ut ' + alla + '. Veckorna kommer i rätt ordning och inget behöver klippas.', 'Gör hål och sätt in bladen i pärmen.'], info: '' };
    if (papper === 'enkel') return { ark: ark, steg: ['Välj i skrivarens ruta: papper A4, liggande, enkelsidigt, skala 100\u00a0%.', 'Skriv ut ' + alla + '. Varje ark är ett uppslag, med listan till vänster och veckan till höger.', 'Klipp varje ark i mitten, vid de små strecken i kanten.', 'Gör hål och sätt in bladen i pärmen.'], info: '' };
    return { ark: ark, steg: [
      'Välj i skrivarens ruta: papper A4, liggande, dubbelsidigt, vänd längs kortsidan, skala 100\u00a0%.',
      'Skriv ut ' + alla + ' och låt dem ligga kvar i ordning.',
      'Klipp hela bunten i mitten, vid de små strecken i kanten. Då blir det två högar.',
      'Lägg den vänstra högen ovanpå den högra. Nu ligger alla veckor i rätt ordning.',
      'Gör hål och sätt in bladen i pärmen.'
    ], info: 'Det är meningen att två veckor som inte följer på varandra ligger på samma ark. Skriver du ut hela året ligger till exempel en vecka i januari ihop med en i juli. Den vänstra högen är första halvan av tiden och den högra är resten, så du slipper sortera efter klippningen.' };
  }

  window.Bujo = { MOTIV: MOTIV, 
    steg: steg,
    TEMAN: TEMAN, ARSTID: ARSTID, MAN: MAN, tid: tid, veckor: veckor, dagen: dagen, vecka: vecka, manen: manen, del: del, temat: temat,
    /** Färgerna och motiven, en gång per sida. Sidorna hänvisar till dem. */
    motiv: function (id) { return '<svg xmlns="http://www.w3.org/2000/svg" class="motiv" aria-hidden="true">' + TEMAN.filter(function (t) { return !id || t.id === id || id === 'arstid'; }).map(motiv).join('') + '</svg>'; },
    /** En bildlist för sig, till temavalet. */
    prov: function (id) { return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + LB + ' ' + LH + '" aria-hidden="true">' + motiv(temat(id)).replace(/(id="|#)(b[tl])-/g, '$1p$2-').replace(/<symbol[^>]*>/, '<g>').replace('</symbol>', '</g>') + '</svg>'; },
    SORTER: SORTER, VECKOR: VECKOR, FORVAL: FORVAL, plan: plan,
    sidor: function (o, p) {
      var manar = o.manen ? manen(mandag(o.fran), o.till + 7 * DYGN) : null;
      return (p || plan(o)).map(function (s) {
        var q = s[1];
        return s[0] === 'ar' ? oversikt(o.fran, o.till, o) : s[0] === 'slut' ? anteckningar(o, q[1]) : s[0] === 'vecka' ? veckosida(q, o, manar) : s[0] === 'ls' ? listsida(q, o, manar) :
          valfri(s[0] === 'ms' ? 'h' : 'v', s[0], q[0], q[1], MAN[q[1] - 1] + ' ' + q[0], o);
      });
    }
  };
})();
