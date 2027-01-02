/* Kortet Din dag (Niklas 2026-12-31), efter sammanfattningen bakom ringen i launcherns Kalender: när man måste åka, högtider och födelsedagar, om det är
 * billigare att flytta storkoket eller tvätten, och tips. Kortet visar det viktigaste, resten ligger i rutan bakom Hela dagen.
 * Kalendern, restiderna och födelsedagarna kommer från backend Dagen.js (åtgärden dinDag) och finns bara i minnet, aldrig i webbläsarens lager.
 * Väder, elpris och Bujjo läses ur hubbens andra delar. Restiden är en uppskattning ur avståndet, utan trafik.
 * Bara Niklas och Jessi har kortet, var och en sin egen dag.
 * REGEL: inga eviga rörelser. Fyrverkeriet och de andra skenen spelar en stund när kortet kommer fram och när rutan öppnas, sedan är det stilla. */
(function () {
  'use strict';
  var MIN = 60000, H = 36e5, DYGN = 864e5, C = null, timer = null, varv = 0, sist = '', data = null, tid = 0, hamtar = false, fel = '', popup = null, spelat = '', inlagda = [], festTid = 0;
  var lugn = matchMedia('(prefers-reduced-motion: reduce)');
  var IK = {
    bil: '<path d="M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v2.5M17 16v2.5"/>', sno: '<path d="M12 2v20M4 6l16 12M20 6 4 18"/>', varning: '<path d="M12 4 2.5 20h19zM12 10v4.5M12 17v.5"/>',
    klocka: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', paraply: '<path d="M12 3v1M3 13a9 9 0 0 1 18 0zM12 13v6a2 2 0 0 1-4 0"/>', present: '<path d="M4 11h16v9H4zM3 7h18v4H3zM12 7v13M12 7c-5 0-5-4-2.5-4S12 7 12 7s0-4 2.5-4S17 7 12 7"/>',
    blixt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>', lista: '<path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/>', fyrverkeri: '<path d="M12 9V3M12 21v-6M15 12h6M3 12h6M14.2 9.800l4-4M5.8 18.200l4-4M14.2 14.200l4 4M5.8 5.800l4 4"/>',
    ljus: '<path d="M9 21V10h6v11zM7 21h10M12 10V8M12 3c2 2 2 4 0 5-2-1-2-3 0-5"/>', blomma: '<path d="M12 21v-9M12 18c-3 0-4.5-1.5-5-4 3 0 4.5 1.5 5 4"/><circle cx="12" cy="8" r="4"/>', flagga: '<path d="M5 21V4h14v9H5M10 4v9M5 8.500h14"/>',
    hjarta: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.800A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z"/>'
  };
  /* Högtiderna, med namnen som de står i bujo.js. [text, sken, ikon] */
  var FEST = {};
  function fest(sken, ikon, l) { Object.keys(l).forEach(function (n) { FEST[n] = { namn: n, text: l[n], sken: sken, ikon: ikon }; }); }
  fest('fyrverkeri', 'fyrverkeri', { 'Nyårsafton': 'Gott slut!', 'Nyårsdagen': 'Gott nytt år!' });
  fest('sno', 'present', { 'Julafton': 'God jul!' });
  fest('sno', 'sno', { 'Juldagen': 'God jul!', 'Annandag jul': 'God fortsättning!', 'Trettondagsafton': 'God fortsättning!', 'Trettondedag jul': 'God fortsättning!', 'Tjugondag Knut': 'Julen dansas ut.' });
  fest('gnistor', 'ljus', { 'Första advent': 'Tänd det första ljuset.', 'Andra advent': 'Tänd det andra ljuset.', 'Tredje advent': 'Tänd det tredje ljuset.', 'Fjärde advent': 'Tänd det fjärde ljuset.', 'Lucia': 'Ljus, sång och lussekatter.',
    'Alla helgons dag': 'Tänd ett ljus för någon du saknar.', 'Valborgsmässoafton': 'Vintern rasat ut.', 'Halloween': 'Bus eller godis?', 'Långfredagen': 'En stilla dag.' });
  fest('blad', 'blomma', { 'Skärtorsdagen': 'Glad påsk!', 'Påskafton': 'Glad påsk!', 'Påskdagen': 'Glad påsk!', 'Annandag påsk': 'Glad påsk!', 'Första maj': 'Välkommen maj.', 'Kristi himmelsfärdsdag': 'En ledig torsdag.', 'Pingstafton': 'Glad pingst!',
    'Pingstdagen': 'Glad pingst!', 'Midsommarafton': 'Glad midsommar!', 'Midsommardagen': 'Glad midsommar!' });
  fest('blad', 'flagga', { 'Sveriges nationaldag': 'Flaggan i topp.' });
  fest('hjartan', 'hjarta', { 'Alla hjärtans dag': 'Överraska någon du tycker om.', 'Mors dag': 'Fira en mamma lite extra.', 'Fars dag': 'Fira en pappa lite extra.' });
  /* Aftnar på en vardag då de flesta är lediga, utöver de röda dagarna */
  var AFTNAR = ['Julafton', 'Nyårsafton', 'Midsommarafton'];

  /* ---------- Smått ---------- */
  function el(tag, cls, barn) { var e = document.createElement(tag); if (cls) e.className = cls; [].concat(barn == null ? [] : barn).forEach(function (b) { if (b != null && b !== false) e.append(b); }); return e; }
  function ikon(n) { var s = el('span', 'dd-ik'); s.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + IK[n] + '</svg>'; return s; }
  function kortet() { return window.HubKort && HubKort.visad('now', 'dindag'); }
  function versal(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function dagnyckel(t) { return new Date(t).toLocaleDateString('sv-SE'); }
  function midnatt(n) { var d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + (n || 0)); return d.getTime(); }
  function kl(t) { return C.hhmm(t); }
  function grad(v) { v = Math.round(v); return (v < 0 ? '\u2212' + -v : v) + '°'; }
  function om(ms) { var m = Math.max(1, Math.round(ms / MIN)), h = Math.floor(m / 60); return (h ? h + '\u00a0h' + (m % 60 ? '\u00a0' : '') : '') + (m % 60 || !h ? m % 60 + '\u00a0min' : ''); }
  function pris(v) { return v >= 1 ? C.nf(2).format(v) + ' kr' : Math.round(v * 100) + ' öre'; }
  function antal(n) { return ['Noll', 'En', 'Två', 'Tre', 'Fyra', 'Fem', 'Sex', 'Sju', 'Åtta', 'Nio', 'Tio'][n] || String(n); }
  function agaren() { return localStorage.getItem('hub:agare') === '1' || localStorage.getItem('hub:jessi') === '1'; }

  /* ---------- Hämtningen ---------- */
  function hamta(nu) {
    ['varningar', 'vader'].forEach(function (k) { HubOppnaData.hamta(C, k, rita); });
    if (window.HubBujobok) { HubBujobok.hamtaDag(C, dagnyckel(Date.now())); HubBujobok.hamtaDag(C, dagnyckel(midnatt(1) + 12 * H)); }
    if (nu || Date.now() - festTid > H) {
      var mitt = varv; festTid = Date.now();
      C.api('hubbDagar', { gor: 'las' }).then(function (d) { if (mitt === varv) { inlagda = d.dagar || []; rita(); } }, function () { if (mitt === varv) festTid = Date.now() - H + 5 * MIN; });
    }
    if (hamtar || !nu && Date.now() - tid < (data ? 10 * MIN : MIN)) return;
    fraga({});
  }
  function fraga(p) {
    var mitt = varv; hamtar = true; tid = Date.now();
    return C.api('dinDag', p).then(function (d) { if (mitt === varv) { data = d; fel = ''; } }, function (e) { if (mitt === varv) fel = e && e.message || 'Hubben svarar inte'; })
      .then(function () { hamtar = false; if (mitt === varv) rita(); });
  }
  /** Sparar en egen restid, marginalen eller arbetstiden. Visas direkt, och skickas när man slutat trycka. */
  var vantar = {}, sparTimer = null;
  function spara(p) {
    var id = p.plats || (p.marginal != null ? 'marginal' : 'arbete'); vantar[id] = p;
    if (p.marginal != null) data.marginal = p.marginal;
    if (p.plats) data.handelser.forEach(function (h) { if (h.res && h.res.id === p.plats) { h.res.min = p.min; h.res.egen = true; } });
    clearTimeout(sparTimer); sparTimer = setTimeout(skicka, 700); rita();
  }
  function skicka() {
    var id = Object.keys(vantar)[0]; if (!id || !C) return;
    if (hamtar) { sparTimer = setTimeout(skicka, 400); return; }
    var p = vantar[id]; delete vantar[id];
    fraga(Object.assign({ gor: 'val' }, p)).then(skicka);
  }

  /* ---------- Räkningen, samma regler som ui/DagSamman.kt i launchern ---------- */
  function ledigDag(n) { var d = Bujo.dagen(Bujo.tid(dagnyckel(midnatt(n) + 12 * H))); return d.rod || d.helg.some(function (h) { return AFTNAR.indexOf(h) >= 0; }); }
  /** Dagens (0) eller morgondagens (1) punkter. Fasta arbetstider gäller inte på röda dagar. */
  function punkter(n) {
    var l = (data.handelser || []).filter(function (h) { return h.dagar[n]; });
    if (data.kalenderpass || !ledigDag(n)) return l;
    return l.filter(function (h) { return !(h.jobb && h.titel === 'Jobbet' && !h.under); }).map(function (h) { return h.jobb ? Object.assign({}, h, { jobb: false, res: h.res && h.res.id === 'jobbet' ? null : h.res }) : h; });
  }
  function timmarna() { var d = HubOppnaData.las('vader').data; return d && d.timmar || []; }
  /** Snö eller underkylt regn, eller minusgrader med nederbörd den timmen eller de tre före. */
  function halt(t) {
    return timmarna().filter(function (x) { return x.t <= t && x.t >= t - 3 * H; }).some(function (x) { return x.kod >= 71 && x.kod <= 77 || [85, 86, 56, 57, 66, 67].indexOf(x.kod) >= 0 || x.temp <= 0 && x.regn > 0; });
  }
  /** Resorna till det som inte börjat: { p, ak: när man ska åka eller null, extra: minuter för väglaget }. */
  function resor(l, nu) {
    return l.filter(function (p) { return p.res && !p.h && !p.annans && p.b > nu; }).map(function (p) {
      var m = p.res.min, extra = m > 0 && halt(p.b) ? Math.ceil(m * 0.2 / 5) * 5 : 0;
      return { p: p, till: p.jobb ? 'Jobbet' : p.titel, mal: p.jobb ? 'jobbet' : kortPlats(p.plats), extra: extra, ak: m > 0 ? p.b - (m + data.marginal + extra) * MIN : null };
    });
  }
  /** Första raden utan postnummer och land, så att den ryms. */
  function kortPlats(s) { var d = s.split(/[,\n]/).map(function (x) { return x.trim(); }).filter(Boolean); return d.filter(function (x) { return /[a-zåäö]/i.test(x); })[0] || d[0] || s; }

  /**
   * Det som står i Bujjo i dag (0) eller i morgon (1) och inte är klart, även det den andra delat (Niklas 2027-01-02). Det med klockslag räknas som en tid,
   * precis som i kalendern. Resten är att göra. Svar: { tider: [som punkterna], gor: [{ titel }] }.
   */
  function bujjo(n) {
    var ut = { tider: [], gor: [] }, dag = dagnyckel(midnatt(n) + 12 * H); if (!window.HubBujobok || !HubBujobok.poster) return ut;
    function ms(k) { var a = k.split('.'), d = new Date(midnatt(n)); d.setHours(+a[0], +a[1], 0, 0); return d.getTime(); }
    HubBujobok.poster(dag).forEach(function (p) {
      if (!p.kl) { ut.gor.push({ titel: p.t }); return; }
      var b = ms(p.kl), e = p.sl ? ms(p.sl) : b;
      ut.tider.push({ b: b, e: Math.max(b, e), h: false, titel: p.t, plats: '', under: p.vem ? p.vem + ' i Bujjo' : 'Bujjo', annans: false, jobb: false, dagar: [n === 0, n === 1] });
    });
    return ut;
  }
  /** Kalendern och Bujjo ihop. Det som står likadant på båda ställena räknas en gång. */
  function ihop(l, t) {
    return l.concat(t.filter(function (x) { return !l.some(function (p) { return !p.h && p.b === x.b && p.titel.trim().toLowerCase() === x.titel.trim().toLowerCase(); }); }))
      .sort(function (a, b) { return (b.h ? 1 : 0) - (a.h ? 1 : 0) || a.b - b.b; });
  }

  var ELPLAN = /(^|[^a-zåäöé])(storkok|kok|koka|kokar|lagar? (mat|middag|lunch)|matlagning|matlåd[a-zåäö]*|storbak|julbak|bak|baka|bakar|bakning|grytkok|ugn[a-zåäö]*|bastu|tvätt|tvätta|tvättar|tvättdag|torktumla[a-zåäö]*|diska|diskmaskin[a-zåäö]*|ladda (el)?bilen)(?![a-zåäöé])/i;
  function priser() {
    var l = C.prices().map(function (s) { return { t: Date.parse(s.t), p: s.p }; }).sort(function (a, b) { return a.t - b.t; }), steg = l.length > 1 ? l[1].t - l[0].t : H;
    l.steg = steg; return l;
  }
  /** Snittet mellan två tider, null när ett pris saknas. */
  function snitt(l, b, e) {
    var sum = 0, t = 0;
    l.forEach(function (x) { var d = Math.min(e, x.t + l.steg) - Math.max(b, x.t); if (d > 0) { sum += x.p * d; t += d; } });
    return e > b && t === e - b ? sum / t : null;
  }
  /**
   * Planer som drar mycket el, med priset då och en billigare start upp till två timmar åt vardera hållet. Under en krona är elen alltid billig och då
   * föreslås inget. En timmes flytt går före två när det nästan är lika bra. Aldrig före 7, efter 22 eller ovanpå något annat.
   */
  function elplaner(alla, res, L, nu) {
    var tider = alla.filter(function (p) { return !p.h && !p.annans; });
    var l = tider.filter(function (p) { return !p.jobb && p.b > nu && ELPLAN.test(p.titel) && !p.res; }).map(function (p) { return { titel: p.titel, b: p.b, langd: Math.min(5 * H, p.e > p.b ? p.e - p.b : 2 * H), p: p }; });
    var sedda = {};
    return l.sort(function (a, b) { return a.b - b.b; }).filter(function (x) { var n = x.titel.toLowerCase() + x.b; return sedda[n] ? false : (sedda[n] = true); }).map(function (x) {
      x.pris = snitt(L, x.b, x.b + x.langd); if (x.pris == null) return null;
      function minut(t) { var d = new Date(t); return d.getHours() * 60 + d.getMinutes(); }
      function ledigt(s) {
        var e = s + x.langd, dag = dagnyckel(x.b);
        if (s <= nu || dagnyckel(s) !== dag || dagnyckel(e) !== dag || minut(s) < 420 || minut(e) > 1320) return false;
        return !tider.some(function (p) { return p !== x.p && p.b < e && p.e > s && !(p.b < x.b + x.langd && p.e > x.b); }) && !res.some(function (r) { return r.ak && r.ak < e && r.p.b > s; });
      }
      function basta(h) { return h.map(function (n) { return x.b + n * H; }).filter(ledigt).map(function (s) { return { t: s, p: snitt(L, s, s + x.langd) }; }).filter(function (y) { return y.p != null; }).sort(function (a, b) { return a.p - b.p; })[0]; }
      if (x.pris >= C.BILLIGT) {
        var en = basta([-1, 1]), tva = basta([-2, 2]), v = en && (!tva || en.p <= tva.p + x.pris * 0.05) ? en : tva;
        if (v && v.p <= x.pris * 0.92) x.forslag = v;
      }
      return x;
    }).filter(Boolean);
  }
  /** Det billigaste fönstret på två timmar som är kvar i dag. */
  function billigast(L, nu) {
    var slut = midnatt(1), b = null;
    L.forEach(function (x) { if (x.t + L.steg <= nu || x.t + 2 * H > slut) return; var p = snitt(L, x.t, x.t + 2 * H); if (p != null && (!b || p < b.p - 0.0001)) b = { b: x.t, e: x.t + 2 * H, p: p }; });
    return b;
  }

  function vaderOrd(k) {
    return k === 0 ? 'Klart' : k === 1 ? 'Mest klart' : k === 2 ? 'Halvklart' : k === 45 || k === 48 ? 'Dimma' : k >= 95 ? 'Åska' : [56, 57, 66, 67].indexOf(k) >= 0 ? 'Underkylt regn' : k >= 71 && k <= 77 ? 'Snö' : k === 85 || k === 86 ? 'Snöbyar' :
      k >= 80 ? 'Regnskurar' : k >= 61 ? 'Regn' : k >= 51 ? 'Duggregn' : 'Mulet';
  }
  function vaderText(nu) {
    var l = timmarna().filter(function (x) { return x.t >= nu - H && x.t < midnatt(1); }); if (!l.length) return '';
    var blott = l.filter(function (x) { return x.kod >= 51 && x.regn >= 0.1; }), n = {}, kod;
    if (blott.length) kod = Math.max.apply(null, blott.map(function (x) { return x.kod; }));   // det som märks mest går före det vanligaste
    else { l.forEach(function (x) { n[x.kod] = (n[x.kod] || 0) + 1; }); kod = +Object.keys(n).sort(function (a, b) { return n[b] - n[a]; })[0]; }
    var t = l.map(function (x) { return x.temp; }), lo = grad(Math.min.apply(null, t)), hi = grad(Math.max.apply(null, t));
    return vaderOrd(kod) + ', ' + (lo === hi ? 'omkring ' + lo : 'mellan ' + lo + ' och ' + hi) + '.';
  }
  function upprakna(l) { return l.slice(0, 3).map(function (p) { return p.titel.trim().replace(/\.$/, ''); }).join(', ') + (l.length > 3 ? ' och ' + (l.length - 3) + ' till' : ''); }
  function iText(p) { return p.jobb && p.titel === 'Jobbet' ? 'jobbet' : p.titel; }
  function text(l, gor, nu) {
    var tider = l.filter(function (p) { return !p.h; }), kvar = tider.filter(function (p) { return p.b > nu; }), pagar = tider.filter(function (p) { return p.b <= nu && p.e > nu && !p.annans; })[0], hel = l.filter(function (p) { return p.h; });
    return [
      pagar && versal(iText(pagar)) + ' pågår till ' + kl(pagar.e) + '.',
      kvar.length ? (kvar.length > 1 ? antal(kvar.length) + ' tider kvar i dag, närmast ' : 'En tid kvar i dag, ') + iText(kvar[0]) + ' klockan ' + kl(kvar[0].b) + '.' : pagar ? 'Sedan är det inget mer på klockslag.' : tider.length ? 'Inga fler tider i dag.' : 'En lugn dag utan tider.',
      hel.length && hel.slice(0, 3).map(function (p) { return p.titel.trim().replace(/\.$/, ''); }).join(', ') + '.',
      vaderText(nu), gor.length && 'I Bujjo: ' + upprakna(gor) + '.'
    ].filter(Boolean).join(' ');
  }
  /** Den längsta stunden utan tider mellan 8 och 20, minst en timme. Resorna räknas som upptagna. */
  function lucka(l, res, nu) {
    var fran = Math.max(nu, midnatt() + 8 * H), till = midnatt() + 20 * H, b = null;
    function prova(s) { if (s - fran >= H && (!b || s - fran > b[1] - b[0])) b = [fran, s]; }
    l.filter(function (p) { return !p.h && !p.annans && p.e > nu; }).sort(function (a, c) { return a.b - c.b; }).forEach(function (p) {
      var r = res.filter(function (x) { return x.p === p && x.ak; })[0]; prova(Math.min(r ? r.ak : p.b, till)); fran = Math.max(fran, p.e);
    });
    prova(till); return b;
  }
  var NIVA = { RED: 'Röd varning', ORANGE: 'Orange varning', YELLOW: 'Gul varning' };
  function tips(l, res, gor, nu) {
    var ut = [], slut = midnatt(1), T = timmarna();
    ((HubOppnaData.las('varningar').data || {}).varningar || []).filter(function (v) { return NIVA[v.niva] && (v.start || 0) < slut && !(v.slut && v.slut <= nu); }).slice(0, 2).forEach(function (v) {
      ut.push({ ikon: 'varning', varnar: true, rubrik: NIVA[v.niva] + ' från SMHI', text: v.namn + (v.start > nu ? ' från ' + kl(v.start) : '') + (v.slut ? ' till ' + (v.slut < slut ? '' : new Date(v.slut).toLocaleDateString('sv-SE', { weekday: 'long' }) + ' ') + kl(v.slut) : '') + '.' });
    });
    var tider = l.filter(function (p) { return !p.h && !p.annans && p.e > nu; }).sort(function (a, b) { return a.b - b.b; }), krock = null, tajt = null;
    tider.forEach(function (a, i) {
      var b = tider[i + 1]; if (!b) return;
      if (!krock && b.b < a.e) krock = [a, b];
      var r = res.filter(function (x) { return x.p === b; })[0]; if (!tajt && r && r.ak && r.ak < a.e) tajt = [a, b, r.ak];
    });
    if (krock) ut.push({ ikon: 'klocka', varnar: true, rubrik: 'Två saker krockar', text: krock[1].titel + ' börjar ' + kl(krock[1].b) + ', men ' + iText(krock[0]) + ' slutar först ' + kl(krock[0].e) + '.' });
    else if (tajt) ut.push({ ikon: 'klocka', varnar: true, rubrik: 'Tajt mellan två tider', text: 'För att hinna till ' + iText(tajt[1]) + ' behöver du åka ' + kl(tajt[2]) + ', innan ' + iText(tajt[0]) + ' är slut ' + kl(tajt[0].e) + '.' });
    var r = res.filter(function (x) { return x.ak && x.p.b < slut; })[0];
    if (r) {
      var vid = T.filter(function (x) { return Math.abs(x.t - r.ak) <= H; }).sort(function (a, b) { return Math.abs(a.t - r.ak) - Math.abs(b.t - r.ak); })[0];
      if (r.extra) ut.push({ ikon: 'sno', rubrik: 'Det kan vara halt', text: r.extra + ' minuter extra är inräknade till ' + iText(r.p) + '. Håll avstånd och ta det lugnt.' });
      if (vid && vid.temp <= 0) ut.push({ ikon: 'bil', rubrik: grad(vid.temp) + ' när du åker', text: 'Gå ut några minuter före ' + kl(r.ak) + ' och skrapa rutorna.' });
    }
    var regn = T.filter(function (x) { return x.t >= nu - H && x.t < slut && x.regn >= 0.3 && x.temp > 0; });
    if (regn.length && (res.length || tider.length)) ut.push({ ikon: 'paraply', rubrik: 'Ta med paraply', text: regn[0].t <= nu ? 'Det väntas regn nu.' : 'Det väntas regn från ungefär ' + kl(regn[0].t) + '.' });
    l.filter(function (p) { return p.h && /fyller (år|\d+)|födelsedag|namnsdag/i.test(p.titel); }).forEach(function (p) { ut.push({ ikon: 'present', rubrik: p.titel, text: 'Ring eller skicka en hälsning.' }); });
    var lu = lucka(l, res, nu);
    if (lu && gor.length) ut.push({ ikon: 'lista', rubrik: 'Ledigt ' + kl(lu[0]) + '–' + kl(lu[1]), text: 'Passar för ' + upprakna(gor) + '.' });
    return ut;
  }
  var JOBBORD = /möte|meeting|(^|\s)apt(\s|$)|avstämning|planering|konferens|workshop|utbildning|skyddsrond|jobb|arbet|teams|zoom/i;
  /** Morgondagen utan jobbet när man är ledig i dag. Annat under passet, som en tandläkartid, visas. */
  function morgondagen(l, m) {
    m = m.filter(function (p) { return !p.annans && !(p.dagar[0] && !p.h && p.b < midnatt(1)); });
    if (l.some(function (p) { return p.jobb; })) return m;
    var pass = m.filter(function (p) { return p.jobb; });
    return m.filter(function (p) { return !(p.jobb || !p.h && pass.some(function (q) { return p.b < q.e && p.e > q.b; }) && JOBBORD.test(p.titel + ' ' + p.plats)); });
  }
  function hogtid(n) { var d = Bujo.dagen(Bujo.tid(dagnyckel(midnatt(n) + 12 * H))), h = d.helg.concat(d.tema).filter(function (x) { return FEST[x]; })[0]; return h ? Object.assign({ rod: d.rod }, FEST[h]) : null; }
  function fodda(n) {
    var l = (data.fodda || []).filter(function (f) { return f.om === n; }).sort(function (a, b) { return b.jag - a.jag; }).map(function (f) {
      var rad = (f.jag ? 'Du' : f.namn) + ' fyller ' + (f.ar ? f.ar + ' år' : 'år');
      return { ikon: 'present', rad: rad, namn: f.jag ? 'Grattis på födelsedagen!' : rad, text: f.jag ? (f.ar ? f.ar + ' år i dag. ' : '') + 'Ha en riktigt fin dag!' : 'Ring och gratta' + (f.ar && f.ar % 10 === 0 ? ', det är ett jämnt år.' : '.') };
    });
    // Födelsedagarna och högtidsdagarna som är inlagda i Bujjo. Den som redan firas står inte en gång till
    var d = new Date(midnatt(n) + 12 * H), har = (data.fodda || []).filter(function (f) { return f.om === n; }).map(function (f) { return ord1(f.namn); });
    return l.concat(inlagda.filter(function (f) { return f.man === d.getMonth() + 1 && f.d === d.getDate() && !(f.ar > d.getFullYear()) && (f.motiv || har.indexOf(ord1(f.namn)) < 0); }).map(function (f) {
      var ar = f.ar ? d.getFullYear() - f.ar : 0, rad = f.motiv ? f.namn + (ar ? ' ' + ar + ' år' : '') : f.namn + ' fyller ' + (ar ? ar + ' år' : 'år');
      return { ikon: f.motiv ? 'hjarta' : 'present', rad: rad, namn: rad, text: f.motiv ? 'En dag att fira.' : 'Ring och gratta' + (ar && ar % 10 === 0 ? ', det är ett jämnt år.' : '.') };
    }));
  }
  function ord1(s) { return String(s || '').trim().split(' ')[0].toLowerCase(); }

  /** Allt som visas, uträknat för den här minuten. */
  function rakna() {
    var nu = Date.now(), bi0 = bujjo(0), bi1 = bujjo(1), i = ihop(punkter(0), bi0.tider), m = ihop(punkter(1).filter(function (p) { return !p.dagar[0] || p.h || p.b >= midnatt(1); }), bi1.tider), gor = bi0.gor, L = priser(), res = resor(i, nu), resM = resor(m, nu), fd = fodda(0), fdM = fodda(1);
    // Den som redan firas står inte en gång till
    var firas = fd.map(function (f) { return f.rad.split(' ')[0].toLowerCase(); }), utan = i.filter(function (p) { return !(p.h && /fyller (år|\d+)|födelsedag/i.test(p.titel) && firas.indexOf(p.titel.trim().split(' ')[0].toLowerCase()) >= 0); });
    var h = hogtid(0), hM = hogtid(1), mm = morgondagen(i, m), nyar = h && h.namn === 'Nyårsafton';
    if (h) h.text = nyar ? 'Gott slut! ' + (new Date().getFullYear() + 1) + ' börjar om ' + om(midnatt(1) - nu) + '.' : h.namn === 'Nyårsdagen' ? 'Gott nytt år! Välkommen till ' + new Date().getFullYear() + '.' : h.text;
    var nasta = i.filter(function (p) { return !p.h && p.b > nu && !p.annans; })[0], pagar = i.filter(function (p) { return !p.h && p.b <= nu && p.e > nu && !p.annans; })[0], r1 = res.filter(function (r) { return r.ak; })[0], topp;
    if (r1 && (!nasta || nasta.b >= r1.p.b)) {
      var kv = r1.ak - nu;
      topp = { tal: kl(r1.ak), efter: 'åk', under: r1.till + ', börjar ' + kl(r1.p.b), chip: kv <= -MIN ? 'Åk nu, ' + om(-kv) + ' sent' : kv < 5 * MIN ? 'Åk nu' : 'Om ' + om(kv), varnar: kv < 30 * MIN };
    } else if (nasta) topp = { tal: kl(nasta.b), under: nasta.titel, chip: 'Om ' + om(nasta.b - nu) };
    else if (pagar) topp = { tal: kl(pagar.e), efter: 'slut', under: pagar.titel, chip: 'Pågår' };
    else topp = { tal: 'Ledigt', under: 'Inget mer på klockslag i dag' + (gor.length ? ', ' + (gor.length === 1 ? 'en sak' : antal(gor.length).toLowerCase() + ' saker') + ' i Bujjo' : '') };
    var v = timmarna().filter(function (x) { return x.t <= nu && x.t > nu - H; })[0], bi = billigast(L, nu);
    return {
      nu: nu, topp: topp, gatt: Math.round((nu - midnatt()) / DYGN * 200) / 200, kvar: i.filter(function (p) { return !p.h && p.e > nu; }).length, hogtid: h, fodda: fd, text: text(utan, gor, nu), resor: res,
      planer: elplaner(i.concat(m), res.concat(resM), L, nu).slice(0, 3), tips: tips(utan, res, gor, nu), ute: v && { t: grad(v.temp), o: vaderOrd(v.kod) }, billigast: bi && kl(bi.b) + '–' + kl(bi.e), billigastPris: bi && 'snitt ' + pris(bi.p),
      gang: gangen(i, res, nu), gor: gor, imorgon: { gor: bi1.gor.slice(0, 5), h: hM, fodda: fdM, l: mm.filter(function (p) { return !p.h || !hM || p.titel.trim().toLowerCase() !== hM.namn.toLowerCase(); }).slice(0, 5), res: resM.filter(function (r) { return r.ak && mm.indexOf(r.p) >= 0; })[0] },
      sken: h && h.sken === 'fyrverkeri' ? 'fyrverkeri' : fd.length ? (fd.some(function (f) { return f.ikon === 'present'; }) ? 'konfetti' : 'hjartan') : h ? h.sken : ''
    };
  }
  function gangen(l, res, nu) {
    return l.filter(function (p) { return !p.h; }).map(function (p) { return { t: p.b, e: p.e, titel: p.titel, under: [p.e > p.b ? 'till ' + kl(p.e) : '', p.under].filter(Boolean).join(' · ') }; })
      .concat(res.filter(function (r) { return r.ak; }).map(function (r) { return { t: r.ak, e: r.p.b, titel: 'Åk till ' + r.mal, under: r.p.res.min + ' min', resa: true }; }))
      .sort(function (a, b) { return a.t - b.t || (b.resa ? 1 : 0) - (a.resa ? 1 : 0); }).map(function (r) { r.varit = r.e <= nu && r.t < nu; return r; });
  }

  /* ---------- Delarna ---------- */
  var NS = 'http://www.w3.org/2000/svg';
  function sv(tag, a) { var e = document.createElementNS(NS, tag); for (var k in a) e.setAttribute(k, a[k]); return e; }
  function topp(d) {
    var s = sv('svg', { viewBox: '0 0 76 76', 'class': 'dd-ring', role: 'img', 'aria-label': d.kvar + (d.kvar === 1 ? ' tid' : ' tider') + ' kvar i dag' });
    s.append(sv('circle', { cx: 38, cy: 38, r: 33, 'class': 'dd-ring-bak' }), sv('circle', { cx: 38, cy: 38, r: 33, pathLength: 100, 'stroke-dasharray': (d.gatt * 100).toFixed(1) + ' 100', transform: 'rotate(-90 38 38)', 'class': 'dd-ring-fram' }));
    var t = sv('text', { x: 38, y: 38, 'text-anchor': 'middle', 'dominant-baseline': 'central' }); t.textContent = d.kvar; s.append(t);
    var x = d.topp;
    return el('div', 'dd-topp', [s, el('div', 'dd-hj', [el('div', 'dd-hj-rad', [el('b', 'dd-tal', x.tal), x.efter && el('span', 'dd-efter', x.efter), x.chip && el('span', 'dd-chip' + (x.varnar ? ' dd-varnar' : ''), x.chip)]), el('span', 'dd-under', x.under)])]);
  }
  function festrad(f) { return el('div', 'dd-fest', [ikon(f.ikon), el('span', 'dd-txt', [el('b', null, f.namn), el('small', null, f.text)]), f.rod && el('small', 'dd-rod', 'Röd dag')]); }
  function tipsrad(x) { return el('div', 'dd-tips' + (x.varnar ? ' dd-varnar' : ''), [ikon(x.ikon), el('span', 'dd-txt', [el('b', null, x.rubrik), el('small', null, x.text)])]); }
  function planTexter(p) {
    var nar = (p.b >= midnatt(1) ? 'i morgon ' : '') + kl(p.b), f = p.forslag;
    return f ? [p.titel + ': börja ' + kl(f.t) + ' i stället', 'Planerat ' + nar + ', då elen kostar i snitt ' + pris(p.pris) + '. Börjar du ' + om(Math.abs(f.t - p.b)) + (f.t < p.b ? ' tidigare' : ' senare') + ' blir det ' + pris(f.p) + ', ' + Math.round((p.pris - f.p) / p.pris * 100) + ' % billigare.']
      : [p.titel + ' ' + nar + ' är en bra tid', 'Elen kostar i snitt ' + pris(p.pris) + ' då' + (p.pris < C.BILLIGT ? ', så den är billig.' : '. Det blir inte mycket billigare av att flytta den någon timme.')];
  }
  function planrad(p) { var t = planTexter(p); return tipsrad({ ikon: 'blixt', rubrik: t[0], text: t[1] }); }
  /** Priset timme för timme runt planen: orange där den ligger, grönt där det är billigare. */
  function planbild(p) {
    var L = priser(), a = Math.min(p.b, p.forslag ? p.forslag.t : p.b) - 3 * H, b = Math.max(p.b, p.forslag ? p.forslag.t : p.b) + p.langd + 3 * H, l = [];
    for (var t = Math.floor(a / H) * H; t < b; t += H) { var v = snitt(L, t, t + H); if (v != null) l.push({ t: t, p: v }); }
    if (l.length < 3) return null;
    var max = Math.max.apply(null, l.map(function (x) { return x.p; })), start = p.forslag ? p.forslag.t : p.b, w = 100 / l.length, t0 = l[0].t, tot = l.length * H;
    var s = sv('svg', { viewBox: '0 0 100 40', preserveAspectRatio: 'none', 'class': 'dd-bild', role: 'img', 'aria-label': 'Elpriset runt planen' });
    l.forEach(function (x, i) { var h = Math.max(1, 34 * Math.max(0, x.p) / max), bra = x.t + H / 2 >= start && x.t + H / 2 < start + p.langd; s.append(sv('rect', { x: i * w + w * .1, y: 37 - h, width: w * .8, height: h, 'class': bra ? 'dd-bra' : 'dd-dov' })); });
    if (p.forslag) s.append(sv('rect', { x: (p.b - t0) / tot * 100, y: 38, width: p.langd / tot * 100, height: 2, 'class': 'dd-plan' }));
    return el('div', null, [s, el('div', 'dd-axel', [el('span', null, kl(l[0].t)), el('span', null, kl(l[l.length - 1].t + H))]),
      p.forslag && el('div', 'dd-forkl', [el('span', 'dd-f-plan', 'Planerat ' + kl(p.b) + '–' + kl(p.b + p.langd)), el('span', 'dd-f-bra', 'Förslag ' + kl(start) + '–' + kl(start + p.langd))])]);
  }
  function knapp(namn, etikett, id, fn) { var b = el('button', 'dd-steg', namn); b.type = 'button'; b.setAttribute('aria-label', etikett); b.dataset.k = id; b.addEventListener('click', fn); return b; }
  function stegare(namn, varde, id, mindre, mer) { return el('div', 'dd-stegare', [el('span', null, namn), knapp('\u2212', 'Kortare ' + namn.toLowerCase(), id + '-', mindre), el('b', null, varde), knapp('+', 'Längre ' + namn.toLowerCase(), id + '+', mer)]); }
  function resrad(r, nr) {
    var x = r.p.res, m = x.min, u = el('div', 'dd-resa', [el('div', 'dd-res-topp', [el('span', 'dd-txt', [el('b', null, r.till), el('small', null, ['Börjar ' + kl(r.p.b), r.ak && data.marginal ? data.marginal + ' min marginal' : '', r.extra ? r.extra + ' min för väglaget' : ''].filter(Boolean).join(' · '))]),
      el('b', 'dd-ak' + (r.ak && r.ak - Date.now() < 5 * MIN ? ' dd-varnar' : ''), r.ak ? 'Åk ' + kl(r.ak) : m === 0 ? 'Framme' : '–')])]);
    u.append(el('small', 'dov', m == null ? 'Hittade inte platsen. Ställ in restiden själv så räknas det ut när du ska åka.' : (x.fran ? 'Från ' + x.fran : 'Hemifrån') + (x.km ? ', ungefär ' + x.km + ' km' : '')));
    var id = 'r' + nr, rad = el('div', 'dd-knappar', stegare('Restid', m == null ? 'Okänd' : m + ' min', id, function () { spara({ plats: x.id, min: Math.max(0, (m == null ? 30 : m) - 5) }); }, function () { spara({ plats: x.id, min: Math.min(600, (m == null ? 25 : m) + 5) }); }));
    if (!r.p.jobb) { var a = el('a', 'knapp', 'Vägvisning'); a.href = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(r.p.plats.replace(/\s*\n\s*/g, ', ')); a.target = '_blank'; a.rel = 'noopener noreferrer'; rad.append(a); }
    u.append(rad); return u;
  }
  function sektion(rub, barn, info) { return el('section', 'dd-sek', [el('h3', null, [rub, info && el('small', null, info)])].concat(barn)); }
  function hela(d) {
    var ut = [topp(d)].concat([d.hogtid].concat(d.fodda).filter(Boolean).map(festrad), el('p', 'dd-text', d.text));
    if (d.resor.length) ut.push(sektion('Resan', d.resor.slice(0, 3).map(resrad).concat(stegare('Marginal', data.marginal + ' min', 'm', function () { spara({ marginal: Math.max(0, data.marginal - 5) }); }, function () { spara({ marginal: Math.min(60, data.marginal + 5) }); })), d.resor.length > 1 ? d.resor.length + ' resor' : ''));
    if (d.planer.length) ut.push(sektion('Elen och dina planer', d.planer.reduce(function (a, p) { return a.concat(planrad(p), planbild(p)); }, [])));
    if (d.tips.length) ut.push(sektion('Tips för dagen', d.tips.map(tipsrad)));
    if (d.ute || d.billigast) ut.push(el('div', 'dd-fakta', [d.ute && fakta('Ute nu', d.ute.t, d.ute.o), d.billigast && fakta('Billigast el', d.billigast, d.billigastPris)]));
    if (d.gang.length) ut.push(sektion('Dagens gång', el('ol', 'dd-gang', d.gang.map(function (r) { return el('li', (r.varit ? 'varit' : r.t <= d.nu ? 'nu' : '') + (r.resa ? ' resa' : ''), [el('span', 'dd-kl', kl(r.t)), el('span', 'dd-txt', [el('b', null, r.titel), r.under && el('small', null, r.under)])]); }))));
    if (d.gor.length) ut.push(sektion('I Bujjo utan klockslag', d.gor.map(function (p) { return el('div', 'dd-mrad', el('span', null, p.titel)); })));
    var m = d.imorgon, rader = [];
    if (m.h) rader.push([m.h.namn, m.h.rod ? 'Röd dag' : 'Högtid']);
    m.fodda.forEach(function (f) { rader.push([f.rad, f.ikon === 'present' ? 'Födelsedag' : 'Högtidsdag']); });
    m.l.forEach(function (p) { rader.push([p.titel, p.h ? 'Hela dagen' : kl(p.b)]); });
    m.gor.forEach(function (p) { rader.push([p.titel, 'Bujjo']); });
    if (rader.length) ut.push(sektion('I morgon', rader.map(function (r) { return el('div', 'dd-mrad', [el('span', null, r[0]), el('b', null, r[1])]); }).concat(m.res ? el('p', 'dov small', 'Åk ' + kl(m.res.ak) + ' för att vara framme ' + kl(m.res.p.b) + '.') : []), new Date(midnatt(1)).toLocaleDateString('sv-SE', { weekday: 'long' })));
    if (!data.kalenderpass) ut.push(arbetet());
    ut.push(el('p', 'dov small', (d.resor.some(function (r) { return !r.p.res.egen && r.p.res.min; }) ? 'Restiden är uppskattad efter avståndet, utan trafik. Ändra den med minus och plus, så minns hubben den för platsen. ' : '') + 'Väder: Open-Meteo eller SMHI. Elpris: Tibber, med skatt och moms, utan nätavgift.'));
    return ut;
  }
  function fakta(n, v, u) { return el('div', null, [el('small', null, n), el('b', null, v), el('small', null, u)]); }
  /** De fasta arbetstiderna, för den som inte har passen i kalendern. */
  function arbetet() {
    var a = data.arbete, f = el('input'), t = el('input');
    [[f, 'Börjar', 0], [t, 'Slutar', 1]].forEach(function (x) { x[0].type = 'time'; x[0].value = a ? a[x[2]] : ''; x[0].setAttribute('aria-label', x[1]); x[0].dataset.k = 'a' + x[2]; x[0].addEventListener('change', function () { if (f.value && t.value && f.value !== t.value) spara({ arbete: [f.value, t.value] }); }); });
    var rad = el('div', 'dd-arbete', [f, el('span', null, 'till'), t]);
    if (data.arbeteEget) { var b = el('button', 'knapp', 'Ta bort'); b.type = 'button'; b.addEventListener('click', function () { spara({ arbete: null }); }); rad.append(b); }
    return sektion('Arbetstid', [el('small', 'dov', a ? 'Måndag till fredag, utom röda dagar. Då räknas resan till jobbet med.' : 'Fyll i när du börjar och slutar, måndag till fredag, så räknas resan till jobbet med.'), rad]);
  }

  /* ---------- Kortet och rutan ---------- */
  function byt(h, barn) {
    var f = h.contains(document.activeElement) && document.activeElement.dataset.k, topp = h.scrollTop;
    h.replaceChildren.apply(h, barn); h.scrollTop = topp;
    if (f) { var x = h.querySelector('[data-k="' + f + '"]'); if (x) x.focus({ preventScroll: true }); }
  }
  function rita() {
    var art = document.querySelector('.kort[data-id$="dindag"]'); if (!art || !C) return;
    var dold = data ? !data.jag : !agaren();
    if (dold !== 'dold' in art.dataset) { if (dold) art.dataset.dold = ''; else { plats(); delete art.dataset.dold; } if (art.hubVy) HubKort.layout(art.hubVy.vy); }
    var k = kortet(), h = k && k.querySelector('.dd'); if (!h || dold) return;
    if (!data) { if (!h.firstChild || fel) h.replaceChildren(el('p', 'dov', fel ? 'Kunde inte hämta dagen: ' + fel : 'Läser kalendern …')); return; }
    var d = rakna(), nytt = JSON.stringify([d.topp, d.gatt, d.kvar, d.hogtid, d.fodda, d.text, d.planer, d.tips, d.ute, d.billigast, d.gang, d.gor, d.imorgon, d.resor, data.marginal, data.arbete, data.arbeteEget]);
    if (nytt !== sist || !h.firstChild) {
      sist = nytt;
      var b = el('button', 'knapp dd-hela', 'Hela dagen'); b.type = 'button'; b.dataset.k = 'hela'; b.addEventListener('click', oppna);
      byt(h, [topp(d)].concat([d.hogtid].concat(d.fodda).filter(Boolean).map(festrad), el('p', 'dd-text', d.text), d.planer.filter(function (p) { return p.forslag; }).slice(0, 2).map(planrad), d.tips.slice(0, 3).map(tipsrad), b));
      if (popup && (document.activeElement || {}).type !== 'time') byt(popup.kropp, hela(d));   // inte medan man skriver en arbetstid
    }
    var sp = dagnyckel(d.nu) + d.sken;
    if (d.sken && spelat !== sp && !document.hidden) { spelat = sp; spela(k, d.sken); }
  }
  /** Första gången i appen hos Niklas: kortet läggs högt upp, under Just nu, och de andra flyttas ner som de ligger. Sedan bestämmer han själv. */
  function plats() {
    if (!window.HubAppen || localStorage.getItem('hub:agare') !== '1' || localStorage.getItem('hub:app:dindag')) return;
    try {
      Object.keys(localStorage).forEach(function (k) {
        if (k.indexOf('hub:kort2:now:') !== 0) return;
        var s = JSON.parse(localStorage.getItem(k)) || {}, nu = s['ap-nu'];
        Object.keys(s).forEach(function (id) { if (s[id] && s[id].y != null && !(id === 'ap-nu' && nu.y === 0)) s[id].y += 100; });
        s._packa = true; localStorage.setItem(k, JSON.stringify(s));
      });
      var g = JSON.parse(localStorage.getItem('hub:kortval:now') || 'null');
      if (g && g._ordning && g._ordning.indexOf('dindag') < 0) { g._ordning.splice(g._ordning.indexOf('ap-nu') + 1, 0, 'dindag'); localStorage.setItem('hub:kortval:now', JSON.stringify(g)); }
      localStorage.setItem('hub:app:dindag', '1');
    } catch (e) { /* fullt eller trasigt: kortet hamnar där det är ledigt */ }
  }
  function oppna() {
    if (popup || !data) return;
    var bg = el('div', 'kp-bg'), x = el('button', 'kp-stang', '×'), kropp = el('div', 'dd'), d = rakna(), innan = document.activeElement;
    var ruta = el('div', 'kp dd-kp', [el('div', 'kp-huv', [el('div', null, [el('b', null, 'Din dag'), el('small', 'dov', versal(new Date().toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })))]), x]), kropp]);
    ruta.setAttribute('role', 'dialog'); ruta.setAttribute('aria-modal', 'true'); ruta.setAttribute('aria-label', 'Din dag'); x.type = 'button'; x.setAttribute('aria-label', 'Stäng');
    kropp.replaceChildren.apply(kropp, hela(d)); bg.append(ruta); document.body.append(bg);
    function esc(e) { if (e.key === 'Escape') stang(); }
    function stang() { bg.remove(); document.removeEventListener('keydown', esc); popup = null; if (innan && innan.isConnected) innan.focus({ preventScroll: true }); else { var h = document.querySelector('.dd-hela'); if (h) h.focus({ preventScroll: true }); } }
    x.addEventListener('click', stang); bg.addEventListener('click', function (e) { if (e.target === bg) stang(); }); document.addEventListener('keydown', esc);
    popup = { kropp: kropp, stang: stang }; x.focus({ preventScroll: true });
    if (d.sken) spela(ruta, d.sken);
  }

  /* ---------- Skenet i toppen: spelar en gång och tas bort ---------- */
  var FARGER = ['255,209,102', '255,107,139', '124,196,255', '123,224,176', '199,155,255', '255,164,92'];
  var SKOTT = [[.16, .30, 0, 1], [.85, .26, .07, 1.1], [.36, .18, .17, .7], [.70, .42, .24, .8], [.10, .50, .32, .85], [.90, .52, .39, .95], [.26, .26, .47, 1.1], [.62, .18, .53, .75], [.86, .32, .60, 1.1], [.14, .28, .66, 1]];
  function spela(host, sken) {
    if (lugn.matches) return;
    var c = el('canvas', 'dd-sken'), w = host.clientWidth, h = Math.min(240, host.clientHeight || 240), q = Math.min(2, devicePixelRatio || 1), g = c.getContext('2d'), t0 = 0, tid = sken === 'fyrverkeri' ? 9000 : 11000;
    if (!g || !w) return;
    c.width = w * q; c.height = h * q; c.style.height = h + 'px'; c.setAttribute('aria-hidden', 'true'); host.append(c); g.scale(q, q); g.lineCap = 'round';
    var bitar = []; for (var i = 0; i < 28; i++) bitar.push([Math.random(), Math.random(), 1 + Math.random(), .5 + Math.random() * .5, Math.random()]);
    function bild(t) {
      if (!c.isConnected) return;
      t0 = t0 || t; var v = (t - t0) / tid;
      if (v >= 1) { c.remove(); return; }
      g.clearRect(0, 0, w, h);
      if (sken === 'fyrverkeri') SKOTT.forEach(skott, v); else bitar.forEach(faller, v);
      requestAnimationFrame(bild);
    }
    function skott(k, i) {
      var lok = this - k[2], x = k[0] * w, y = k[1] * h, f = FARGER[i % 6], f2 = FARGER[(i + 2) % 6], a, n;
      if (lok > 0 && lok <= .05) { a = 1 - Math.pow(1 - lok / .05, 2); var yy = h + (y - h) * a; streck(x, yy + 3 + 16 * (1 - a), x, yy, f, .55 * a); return; }
      if (lok <= .05 || lok >= .28) return;
      var p = (lok - .05) / .23, slack = 1 - Math.pow(p, 2.2), R = 58 * k[3];
      function langs(z) { return 1 - Math.pow(1 - Math.max(0, z), 3); }
      var gl = g.createRadialGradient(x, y, 0, x, y, R * 1.3); gl.addColorStop(0, 'rgba(' + f + ',' + .3 * (1 - p) + ')'); gl.addColorStop(1, 'rgba(' + f + ',0)'); g.fillStyle = gl; g.fillRect(x - R * 1.3, y - R * 1.3, R * 2.6, R * 2.6);
      for (n = 0; n < 28; n++) {
        var inre = n % 2, L = R * (inre ? .58 : .9 + (n * 7 % 5) / 50), v2 = Math.PI * 2 * n / 28, r1 = L * langs(p - .13), r2 = L * langs(p), sx = x + Math.cos(v2) * r2, sy = y + Math.sin(v2) * r2 + 22 * p * p;
        streck(x + Math.cos(v2) * r1, y + Math.sin(v2) * r1 + 22 * Math.pow(Math.max(0, p - .13), 2), sx, sy, inre ? f2 : f, .9 * slack);
      }
    }
    function streck(x1, y1, x2, y2, f, a) { g.strokeStyle = 'rgba(' + f + ',' + a.toFixed(3) + ')'; g.lineWidth = 2; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); }
    function faller(b, i) {
      var v = this, del = (b[1] + v * b[2]) % 1, upp = sken === 'gnistor', y = (upp ? 1 - del : del) * h, x = b[0] * w + Math.sin(Math.PI * 2 * (v * b[2] + b[4])) * 10, r = b[3] * 4;
      var a = Math.min(1, del * 6) * Math.min(1, (1 - del) * 2.2) * Math.min(1, v * 8) * Math.min(1, (1 - v) * 5);   // hela skenet tonar in och ut
      g.save(); g.translate(x, y);
      if (sken === 'sno') { g.fillStyle = 'rgba(170,205,235,' + .7 * a + ')'; g.beginPath(); g.arc(0, 0, r * .6, 0, 7); g.fill(); }
      else if (upp) { var f = FARGER[i % 4 ? 0 : 5]; g.fillStyle = 'rgba(' + f + ',' + .18 * a + ')'; g.beginPath(); g.arc(0, 0, r * 1.8, 0, 7); g.fill(); g.fillStyle = 'rgba(' + f + ',' + .85 * a + ')'; g.beginPath(); g.arc(0, 0, r * .5, 0, 7); g.fill(); }
      else if (sken === 'konfetti') { g.rotate(Math.PI * 2 * (v * b[2] + b[4])); var bb = r * 1.4 * Math.max(.15, Math.abs(Math.cos(Math.PI * 2 * (v * b[2] * 4 + b[0])))); g.fillStyle = 'rgba(' + FARGER[i % 6] + ',' + .85 * a + ')'; g.fillRect(-bb, -r * .8, bb * 2, r * 1.6); }
      else {
        var s = r * 1.5; g.fillStyle = 'rgba(' + FARGER[sken === 'hjartan' ? 1 : 3] + ',' + .65 * a + ')'; g.beginPath();
        if (sken === 'hjartan') { g.moveTo(0, s); g.bezierCurveTo(-s * 1.7, -s * .1, -s * .8, -s * 1.3, 0, -s * .4); g.bezierCurveTo(s * .8, -s * 1.3, s * 1.7, -s * .1, 0, s); }
        else { g.rotate(Math.PI * 2 * (v * b[2] + b[4])); g.moveTo(-s, 0); g.quadraticCurveTo(0, -s * .9, s, 0); g.quadraticCurveTo(0, s * .9, -s, 0); }
        g.fill();
      }
      g.restore();
    }
    requestAnimationFrame(bild);
  }

  window.HubDinDag = {
    render: function (core) {
      C = core; rita();
      if (!kortet()) return;
      hamta();
      if (!timer) timer = setInterval(function () { if (!kortet() && !popup) { clearInterval(timer); timer = null; } else if (!document.hidden) { rita(); hamta(); } }, MIN);
    },
    /** Utloggad: nästa som loggar in får inte se något av det som stod här. */
    glom: function () { varv++; clearTimeout(sparTimer); vantar = {}; data = null; tid = 0; hamtar = false; sist = fel = spelat = ''; inlagda = []; festTid = 0; if (popup) popup.stang(); var h = document.querySelector('.kort .dd'); if (h) h.replaceChildren(); }
  };
  if (window.HubBujobok) HubBujobok.andrad(function () { rita(); });
})();
