/* Avdelningen Experiment (Niklas 2026-12-27): ny data som ännu inte fått sin plats, bara för ägaren. Vanliga kort (experiment.html).
 * Hämtningen ligger i oppnadata.js. Ska ett kort flytta ut till hubben: flytta dess article till index.html,
 * ladda filen med ritfunktionen där, och ta bort requireOwner_ på källan i backend/Main.js om fler än ägaren ska se kortet. */
(function () {
  'use strict';
  var FLIK = 'experiment';
  /* [kort, källa, ritar] */
  var KORT = [['jobbvag', 'trafik', jobbvag], ['trafik', 'trafik', trafik], ['vaglag', 'trafik', vaglag], ['vma', 'kris', vma], ['krisnytt', 'kris', krisnytt], ['solprognos', 'solprognos', solprognos],
    ['pollen', 'pollen', pollen], ['polisen', 'polisen', polisen]];
  var NAMN = { trafik: 'Trafikverket', kris: 'Krisinformation', solprognos: 'Open-Meteo', pollen: 'Pollenrapporten', polisen: 'Polisen' };
  var C, timer = null;

  function el(tag, cls, text) { return C.el(tag, cls, text); }
  function dagText(iso, kort) {
    var d = new Date(iso + 'T12:00'), n = Math.round((d - new Date().setHours(12, 0, 0, 0)) / 864e5);
    return n === 0 ? 'I dag' : n === 1 ? 'I morgon' : stor(d.toLocaleDateString('sv-SE', kort ? { weekday: 'long' } : { weekday: 'long', day: 'numeric', month: 'long' }));
  }
  function stor(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function nar(ms) {
    var d = new Date(ms);
    return d.toDateString() === new Date().toDateString() ? 'i dag ' + C.hhmm(ms) : d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' }) + ' ' + C.hhmm(ms);
  }
  function rad(cls, tagg, text, detaljer, lank) { return { cls: cls, tagg: tagg, text: text, detalj: detaljer.filter(Boolean).join(' · '), lank: lank }; }
  function flera(n, en, manga) { return n + ' ' + (n === 1 ? en : manga); }

  /* ---------- Modellerna: { varde, under, cls, rader, delar, tomt } ---------- */
  function trafikHinder(d) {
    if (d.konfigurerad === false) return 'Trafikverket är inte kopplat än. Ägaren lägger in nyckeln i hubben under Inställningar, i listan Nycklar.';
    if (d.saknarPlats) return 'Hemmets läge är inte känt. Ägaren fyller i det i hubben under Inställningar, i listan Nycklar.';
    return null;
  }
  function handelseRad(x) {
    return rad(x.grad >= 4 || /olycka/i.test(x.typ) ? 'ins-varning' : '', x.typ, x.rubrik === x.typ && x.text ? x.text : x.rubrik,
      [x.km + ' km bort', x.plats || x.vag, x.gradText, x.slut ? 'till ' + nar(x.slut) : 'tills vidare']);
  }
  function vaglagRad(x) {
    return rad(x.kod > 1 ? 'ins-varning' : 'ins-bra', x.vag || 'Väg', x.info || x.text || 'Okänt', [x.plats, x.km + ' km bort', x.orsak, x.varning]);
  }
  /** Nästa resa till eller från jobbet: en rad per person, sedan det som ligger på sträckan. Lediga dagar är personen inte med. */
  function jobbvag(d) {
    if (trafikHinder(d)) return { tomt: trafikHinder(d) };
    var alla = d.resor || [], resor = alla.filter(function (r) { return r.resa; });
    if (!alla.length) return { tomt: 'Resan till jobbet är inte inlagd. Ägaren fyller i den i hubben under Inställningar, i listan Nycklar.' };
    var sedda = {}, hinder = [], halt = [], vet = resor.every(function (r) { return r.handelser && r.vaglag && r.vaglag.length; });
    var rader = resor.map(function (r) {
      var h = r.handelser || [], v = (r.vaglag || []).filter(function (x) { return x.kod > 1; }), dag = new Date(r.kl).toDateString() === new Date().toDateString() ? 'i dag ' : 'i morgon ';
      h.forEach(function (x) { if (!sedda[x.id]) { sedda[x.id] = 1; hinder.push(x); } });
      v.forEach(function (x) { if (!sedda[x.id]) { sedda[x.id] = 1; halt.push(x); } });
      return rad(h.length || v.length ? 'ins-varning' : vet ? 'ins-bra' : '', r.namn,
        (r.resa === 'dit' ? 'Till jobbet, börjar ' : 'Hem från jobbet, slutar ') + dag + C.hhmm(r.kl),
        [!r.handelser ? 'Trafikläget är okänt' : h.length ? flera(h.length, 'händelse', 'händelser') + ' på vägen' : 'Inga händelser på vägen',
          !r.vaglag || !r.vaglag.length ? 'väglaget är okänt' : 'väglag just nu: ' + (v.length ? v[0] : r.vaglag[0]).text.toLowerCase()]);
    });
    alla.forEach(function (r) { if (r.fel) rader.push(rad('', r.namn, 'Kalendern med arbetspassen är inte kopplad', ['Ägaren lägger in den i hubben under Inställningar, i listan Nycklar'])); });
    var n = hinder.length + halt.length;
    if (!resor.length) return { varde: 'Ingen resa', under: 'de närmaste timmarna', rader: rader };
    return {
      varde: n ? String(n) : vet ? 'Fri väg' : 'Okänt', cls: n ? 'lv-exp' : vet ? 'lv-cheap' : '',
      under: n ? 'att se upp med på vägen' : vet ? 'och normalt väglag' : d.delfel || 'väglag på sträckan',
      rader: rader.concat(hinder.map(handelseRad), halt.map(vaglagRad)), max: 8
    };
  }
  function trafik(d) {
    var h = d.handelser;
    if (trafikHinder(d)) return { tomt: trafikHinder(d) };
    if (!h) return { tomt: 'Trafikläget gick inte att hämta. ' + (d.delfel || '') };
    var grupper = {};
    h.forEach(function (x) { grupper[x.typ] = (grupper[x.typ] || 0) + 1; });
    return {
      varde: String(h.length), under: (h.length === 1 ? 'händelse' : 'händelser') + ' inom ' + d.radie + ' km',
      rader: h.map(handelseRad),
      delar: Object.keys(grupper).sort(function (a, b) { return grupper[b] - grupper[a]; }).map(function (k) { return { namn: k, v: grupper[k], text: String(grupper[k]) }; })
    };
  }
  function vaglag(d) {
    var v = d.vaglag;
    if (trafikHinder(d)) return { tomt: trafikHinder(d) };
    if (!v) return { tomt: 'Väglaget gick inte att hämta. ' + (d.delfel || '') };
    if (!v.length) return { tomt: 'Trafikverket rapporterar inget väglag inom ' + d.radie + ' km just nu.' };
    var svara = v.filter(function (x) { return x.kod > 1; }), varst = v[0], grupper = {};
    v.forEach(function (x) { var k = x.text || 'Okänt'; grupper[k] = (grupper[k] || 0) + 1; });
    return {
      varde: varst.text || 'Okänt', cls: varst.kod > 1 ? 'lv-exp' : 'lv-cheap',
      under: svara.length ? flera(svara.length, 'vägsträcka', 'vägsträckor') + ' av ' + v.length + ' med sämre väglag' : 'på alla ' + v.length + ' vägsträckor inom ' + d.radie + ' km',
      rader: (svara.length ? svara : v).map(vaglagRad),
      delar: Object.keys(grupper).map(function (k) { return { namn: k, v: grupper[k], text: String(grupper[k]) }; })
    };
  }
  function krisRad(p, tagg, cls) {
    var var_ = p.lan.length ? p.lan.slice(0, 3).join(', ') + (p.lan.length > 3 ? ' med flera' : '') : 'Hela landet';
    return rad(cls, tagg, p.rubrik, [p.t && nar(p.t), var_, p.text], p.lank);
  }
  function vma(d) {
    var nara = d.vma.filter(function (p) { return p.nara; }), ovriga = d.vma.filter(function (p) { return !p.nara; });
    var hos = d.lan ? 'i ' + d.lan : 'som gäller hela landet';
    return {
      varde: nara.length ? String(nara.length) : 'Inga VMA', cls: nara.length ? 'lv-exp' : 'lv-cheap',
      under: (nara.length ? 'viktigt meddelande ' : 'just nu ') + hos + (ovriga.length ? ', ' + flera(ovriga.length, 'annat', 'andra') + ' i landet' : ''),
      rader: nara.map(function (p) { return krisRad(p, 'VMA', 'ins-varning'); }).concat(ovriga.map(function (p) { return krisRad(p, 'Annan ort', ''); }))
    };
  }
  function krisnytt(d) {
    var n = d.nyheter;
    if (!n.length) return { tomt: 'Inga krisnyheter de senaste 30 dagarna.' };
    return {
      varde: String(n.length), under: 'nyheter de senaste 30 dagarna', rader: n.map(function (p) { return krisRad(p, !p.lan.length ? 'Sverige' : p.nara ? 'Hos er' : 'Övriga', p.nara && p.lan.length ? 'ins-bra' : ''); }), max: 6
    };
  }
  function solprognos(d) {
    if (d.saknarPlats) return { tomt: trafikHinder(d) };
    var dagar = d.dagar.filter(function (x) { return x.d >= new Date().toLocaleDateString('sv-SE'); });
    if (!dagar.length) return { tomt: 'Prognosen är för gammal, en ny hämtas.' };
    var kwh = dagar[0].kwh != null, matt = function (x) { return kwh ? C.kwh(x.kwh, 1) : C.nf(1).format(x.mj) + ' MJ/m²'; };
    var v = function (x) { return kwh ? x.kwh : x.mj; }, bast = dagar.reduce(function (a, b) { return v(b) > v(a) ? b : a; }), sum = dagar.reduce(function (a, x) { return a + v(x); }, 0);
    var sol = function (x) { return x.solH == null ? '' : C.nf(1).format(x.solH) + ' soltimmar'; };
    var rader = [];
    if (dagar[1]) rader.push(rad('', 'I morgon', matt(dagar[1]), [sol(dagar[1])]));
    rader.push(rad('ins-bra', 'Bäst', dagText(bast.d) + ': ' + matt(bast), [sol(bast)]));
    rader.push(rad('', 'Totalt', (kwh ? C.kwh(sum, 1) : C.nf(1).format(sum) + ' MJ/m²') + ' på ' + flera(dagar.length, 'dag', 'dagar'),
      [kwh ? 'Räknat på vad solcellerna gett i förhållande till solen de senaste ' + d.underlag + ' dagarna' : 'Solstrålning. Det finns för få dagar med mätt sol för att räkna ut kWh.']));
    return {
      varde: matt(dagar[0]), under: 'väntas i dag' + (sol(dagar[0]) ? ', ' + sol(dagar[0]) : ''), rader: rader, staplar: true,   // i morgon står redan bland staplarna
     
      delar: dagar.map(function (x) { return { namn: dagText(x.d, true), v: v(x), text: matt(x) + (x.solH == null ? '' : ' · ' + C.nf(1).format(x.solH) + ' h sol'), cls: 'f1' }; })
    };
  }
  /** Källans villkor: dess namn ska stå med, och text och värden får inte ändras. Texten visas därför hel. */
  function pollen(d) {
    if (d.saknarPlats) return { tomt: trafikHinder(d) };
    var i = new Date().toLocaleDateString('sv-SE'), dagar = d.dagar.filter(function (x) { return x.d >= i; }), idag = dagar[0] && dagar[0].d === i ? dagar[0] : null;
    var finns = function (x) { return x.pollen.filter(function (p) { return p.niva > 0; }); };
    var text = d.text ? [rad('', 'Prognos', d.text, ['Palynologiska laboratoriet, Naturhistoriska riksmuseet'], 'https://pollenrapporten.se')] : [];
    if (!dagar.length) return { varde: 'Ingen prognos', under: d.slut ? 'pollensäsongen är slut' : 'för ' + d.station + ' just nu', rader: text, delar: [] };
    var varst = idag && finns(idag)[0];
    return {
      varde: !idag ? 'Ingen prognos' : idag.pollen[0].ord, cls: !idag ? '' : idag.pollen[0].niva >= 3 ? 'lv-exp' : 'lv-cheap',
      under: (varst ? varst.namn.toLowerCase() + ' ' : '') + 'i dag, mätstation ' + d.station,
      rader: dagar.map(function (x) {
        var f = finns(x);
        return rad(f.length && f[0].niva >= 3 ? 'ins-varning' : 'ins-bra', dagText(x.d, true), f.map(function (p) { return p.namn + ': ' + p.ord.toLowerCase(); }).join(', ') || 'Inga halter', []);
      }).concat(text), max: 6,
      delar: idag ? finns(idag).map(function (p) { return { namn: p.namn, v: p.niva, text: p.ord, cls: 'f1' }; }) : []
    };
  }
  function polisen(d) {
    var h = d.handelser, grupper = {};
    if (!h.length) return { tomt: 'Polisen har inte lagt ut några händelser i ' + d.kommun + ' de senaste ' + d.dagar + ' dagarna.' };
    h.forEach(function (x) { grupper[x.typ] = (grupper[x.typ] || 0) + 1; });
    return {
      varde: String(h.length), under: (h.length === 1 ? 'händelse' : 'händelser') + ' i ' + d.kommun + ' de senaste ' + d.dagar + ' dagarna',
      rader: h.map(function (x) { return rad('', x.typ, x.text || x.typ, [x.nar], x.lank); }),
      delar: Object.keys(grupper).sort(function (a, b) { return grupper[b] - grupper[a]; }).map(function (k) { return { namn: k, v: grupper[k], text: String(grupper[k]) }; })
    };
  }

  /* ---------- Ritar ---------- */
  function rita() {
    KORT.forEach(function (x) {
      var k = HubKort.visad(FLIK, x[0]), h = k && k.querySelector('.ovs');
      if (!h) return;
      var s = HubOppnaData.las(x[1]), m = s.data ? x[2](s.data) : { tomt: s.fel ? (s.fel.indexOf(NAMN[x[1]]) === 0 ? s.fel : NAMN[x[1]] + ' svarar inte just nu. ' + s.fel) : 'Hämtar …' };
      // Samma innehåll och visning som sist: låt kortet vara, annars rullar en öppen lista tillbaka upp
      var nyckel = JSON.stringify([m, s.fel, k.dataset.vald, k.dataset.storlek]);
      if (h._nyckel === nyckel && h.firstChild) return;
      h._nyckel = nyckel;
      if (m.tomt) { HubDiagram.stoppaVaxla(h); h.replaceChildren(el('p', 'muted', m.tomt)); return; }
      if (!HubVisning.rita(h, m)) {
        HubVisning.rita(h, m, 'nyckeltal');
        if (k.dataset.storlek !== 'liten') {
          if (m.staplar) HubVisning.staplar(h, m.delar);
          HubVisning.lista(h, m.staplar ? m.rader.slice(1) : m.rader, m.max || 5);
        }
      }
      if (s.fel) h.appendChild(el('p', 'muted small', 'Visar det som hämtades ' + nar(s.data.t) + '. ' + s.fel));
    });
  }
  function hamta() {
    KORT.forEach(function (x) { if (HubKort.visad(FLIK, x[0])) HubOppnaData.hamta(C, x[1], klar); });
  }
  function klar() { if (HubKort.syns(FLIK)) { rita(); HubKort.layout(FLIK); } }

  window.HubExperiment = {
    render: function (core) {
      C = core;
      clearInterval(timer); timer = null;
      if (!HubKort.syns(FLIK)) return;
      rita(); hamta();
      timer = setInterval(function () { if (!document.hidden) hamta(); }, 60000);
    }
  };
})();
