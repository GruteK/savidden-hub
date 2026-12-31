/* Kortet Dagen (Niklas 2026-12-29), efter widgeten Dagen i GK Launcher: det viktigaste i dag på ett ställe. Ligger på Jessis grejer och går att välja
 * till Översikten. Det mesta kommer från hubbens andra delar (elpris, lappar, inköpslista, väder, nyheter), kalendern från backend Dagen.js.
 * En rad utan något att berätta visas inte alls, aldrig texter som "Inga varningar". Kalendern och födelsedagarna finns bara i minnet, aldrig i webbläsarens lager.
 * Nya rader lyser och ligger överst, de som inte fått något nytt på tre timmar blir gråa (Niklas 2026-12-31, samma regler som launcherns ui/DagNytt.kt).
 * Går att stänga av i kugghjulet: Fast ordning, som är förvalet för andra än Niklas.
 * Ny rad = en funktion i RADER som ger { ikon, text, under, ga, m } eller null. m = märkena för det raden innehåller: ett märke som inte setts förut gör raden
 * ny. Sådant som ändras jämt (temperaturen, priset just nu) ska inte vara med. 'dag:…' = en ny dag gör raden färsk utan att den lyser. */
(function () {
  'use strict';
  var MIN = 60000, DYGN = 864e5, C = null, timer = null, varv = 0, sist = '';
  var egna = {};   // åtgärd -> { data, tid: senaste försöket, hamtar }
  var ALDER = { hubbDagen: 10 * MIN, hubbDagar: 60 * MIN };
  var IK = {
    varning: '<path d="M12 4 2.5 20h19zM12 10v4.5M12 17v.5"/>', tarta: '<path d="M4 20v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7M3 20h18M4 15c2 2 3 2 4 0 1 2 3 2 4 0 1 2 3 2 4 0 1 2 2 2 4 0M12 11V7M12 4v.5"/>',
    hjarta: '<path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z"/>', kalender: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    lapp: '<path d="M4 4h16v11l-5 5H4zM15 20v-5h5M8 9h8M8 13h4"/>', sol: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    bok: '<path d="M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6zM9 3v18M4 7h3M4 12h3M4 17h3"/>',
    blixt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>', lista: '<path d="M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1"/>', tidning: '<path d="M4 5h13v13a2 2 0 0 0 2 2H6a2 2 0 0 1-2-2zM17 9h3v9a2 2 0 0 1-4 0M7 9h7M7 13h7M7 16h4"/>'
  };
  var NIVA = { RED: 'Röd varning', ORANGE: 'Orange varning', YELLOW: 'Gul varning', MESSAGE: 'Meddelande' };

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function kortet() { return window.HubKort && HubKort.visad('jessi', 'dagen'); }
  function versal(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function dagnyckel(t) { return new Date(t).toLocaleDateString('sv-SE'); }
  function idag() { return Bujo.tid(dagnyckel(Date.now())); }
  function uppraknat(l) { return l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' och ' + l[l.length - 1]; }
  function grader(v) { v = Math.round(v); return (v < 0 ? '\u2212' + -v : v) + '°'; }

  /* ---------- Nytt och gammalt ---------- */
  var NYTT = 'hub:dagen:nytt', NYTT_MS = 3 * 60 * MIN, minne = null;   // { start, l: { rad: { m: [märken], t: senast något nytt, s: sett } } }. Bara kontrollsummor, aldrig texten.
  function summa(s) { var a = 5381, b = 52711, i, c; for (i = 0; i < s.length; i++) { c = s.charCodeAt(i); a = Math.imul(a, 33) ^ c; b = Math.imul(b, 31) ^ c; } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }
  function lasNytt() {
    if (minne) return minne;
    try { minne = JSON.parse(localStorage.getItem(NYTT) || 'null'); } catch (e) { minne = null; }
    if (!minne || !minne.l) { minne = { start: Date.now(), l: {} }; sparaNytt(); }
    return minne;
  }
  function sparaNytt() { try { localStorage.setItem(NYTT, JSON.stringify(minne)); } catch (e) { /* fullt */ } }
  /** Sätter ny och gammal på raderna och minns vad de innehåller. De första tio minuterna är allt okänt, och då är inget nytt. */
  function marka(rader) {
    var M = lasNytt(), nu = Date.now(), forst = nu - M.start < 10 * MIN, andrat = false;
    rader.forEach(function (r) {
      var f = M.l[r.k], n = r.m.map(function (x) { return x.indexOf('dag:') === 0 ? x : summa(x); }), dag = n.filter(function (x) { return x.indexOf('dag:') === 0; })[0];
      var nyDag = !!f && !!dag && f.m.indexOf(dag) < 0, nytt = !forst && !nyDag && n.some(function (x) { return x !== dag && !(f && f.m.indexOf(x) >= 0); });
      var m = !f || nyDag ? n : n.concat(f.m.filter(function (x) { return n.indexOf(x) < 0; })).slice(0, 80);
      if (!f || nytt || nyDag || m.length !== f.m.length) { M.l[r.k] = f = { m: m, t: !f || nytt || nyDag ? nu : f.t, s: nytt ? 0 : nyDag || !f ? 1 : f.s }; andrat = true; }
      r.ny = !f.s && nu - f.t < NYTT_MS; r.gammal = !r.ny && !r.cls && nu - f.t >= NYTT_MS; r.t = r.ny ? f.t : 0;
    });
    // Rader som inte kommit tillbaka på en månad (en gammal varning, en passerad födelsedag)
    Object.keys(M.l).forEach(function (k) { if (nu - M.l[k].t > 30 * DYGN && !rader.some(function (r) { return r.k === k; })) { delete M.l[k]; andrat = true; } });
    if (andrat) sparaNytt();
    function plats(r) { return r.ny ? 0 : r.cls ? 1 : r.gammal ? 3 : 2; }
    return rader.map(function (r, i) { return [r, i]; }).sort(function (a, b) { return plats(a[0]) - plats(b[0]) || b[0].t - a[0].t || a[1] - b[1]; }).map(function (x) { return x[0]; });
  }
  function sett(k) { var f = lasNytt().l[k]; if (f && !f.s) { f.s = 1; sparaNytt(); setTimeout(rita, 0); } }
  /** Niklas bad om det. För andra är den fasta ordningen kvar som förval tills de väljer själva. */
  function nyaForst(k) {
    var val = localStorage.getItem('hub:agare') === '1' ? ['Nya överst', 'Fast ordning'] : ['Fast ordning', 'Nya överst'], l = val.join('|');
    if (k.dataset.layouter !== l) k.dataset.layouter = l;
    return (k.hubVy && HubKort.layoutVal(k.hubVy.vy, k.dataset.id) || val[0]).toLowerCase() === 'nya överst';
  }

  /* ---------- Hämtningen ---------- */
  function hamta() {
    var mitt = varv;
    Object.keys(ALDER).forEach(function (a) {
      var p = egna[a] || (egna[a] = { data: null, tid: 0 });
      if (p.hamtar || Date.now() - p.tid < (p.data ? ALDER[a] : 5 * MIN)) return;
      p.hamtar = true; p.tid = Date.now();
      C.api(a, a === 'hubbDagar' ? { gor: 'las' } : {}).then(function (d) { if (mitt === varv) p.data = d; }, function () { /* visar det som finns, och försöker igen */ })
        .then(function () { p.hamtar = false; if (mitt === varv) rita(); });
    });
    ['varningar', 'vader'].forEach(function (k) { HubOppnaData.hamta(C, k, rita); });
    HubLappar.hamta(C, rita);
    if (window.HubBujobok) HubBujobok.hamtaDag(C, dagnyckel(Date.now()));
    HubInkop.hamta(C);
    HubNyheter.hamta(C, rita);
  }
  function ur(a) { return (egna[a] || {}).data || {}; }

  /* ---------- Raderna, i ordning ---------- */
  var RADER = [
    function varningar() {
      var l = ((HubOppnaData.las('varningar').data || {}).varningar || []).filter(function (v) { return !v.slut || v.slut > Date.now(); });
      return l.map(function (v) {
        var tid = v.start > Date.now() ? 'från ' + nar(v.start) : v.slut ? 'till ' + nar(v.slut) : '';
        return { ikon: 'varning', cls: v.niva === 'RED' || v.niva === 'ORANGE' ? 'dg-illa' : 'dg-varna', text: (NIVA[v.niva] || 'Varning') + ': ' + v.namn, under: [v.omrade, tid].filter(Boolean).join(', '), eget: 1, m: [v.niva + v.namn + v.omrade] };
      });
    },
    function lappar() {
      var l = HubLappar.olasta();
      return l.length ? { ikon: 'lapp', text: l.length === 1 ? 'Lapp från ' + l[0].fran : l.length + ' olästa lappar', under: l[0].text.replace(/\s+/g, ' '), ga: ['now', 'lappar'], m: l.map(function (x) { return x.id + x.text; }) } : null;
    },
    function hogtider() {
      var nu = idag(), x = Bujo.del(nu);
      return (ur('hubbDagar').dagar || []).map(function (f) {
        var t = Date.UTC(x.ar, f.man - 1, f.d, 12); if (t < nu) t = Date.UTC(x.ar + 1, f.man - 1, f.d, 12);
        return { f: f, om: Math.round((t - nu) / DYGN), ar: f.ar ? Bujo.del(t).ar - f.ar : null };
      }).filter(function (h) { return h.om <= 7 && !(h.f.motiv && h.ar < 0); }).sort(function (a, b) { return a.om - b.om; }).map(function (h) {
        var dag = h.om === 0 ? 'i dag' : h.om === 1 ? 'i morgon' : 'om ' + h.om + ' dagar', ar = h.ar > 0 ? ' ' + h.ar + ' år' : '';
        return { ikon: h.f.motiv ? 'hjarta' : 'tarta', text: h.f.motiv ? h.f.namn + ar + ' ' + dag : h.f.namn + ' fyller' + (ar || ' år') + ' ' + dag, eget: 1, m: [h.f.namn + h.f.man + '-' + h.f.d] };
      });
    },
    function kalender() {
      var l = ur('hubbDagen').kalender || [], nu = Date.now();
      function rad(h) { return (h.h ? '' : C.hhmm(h.b) + '\u2013' + C.hhmm(h.e) + ' ') + (h.titel || h.namn || 'Upptaget'); }
      var i = l.filter(function (h) { return h.dagar[0] && (h.h || h.e > nu); }).map(rad), m = l.filter(function (h) { return h.dagar[1]; }).map(rad);
      if (!i.length && !m.length) return null;
      return { ikon: 'kalender', text: i.length ? i.join(', ') : 'I morgon: ' + m.join(', '), under: i.length && m.length ? 'I morgon: ' + m.join(', ') : '', m: ['dag:' + dagnyckel(nu)].concat(l.map(function (h) { return h.b + h.titel; })) };
    },
    function bujon() {
      if (!window.HubBujobok) return null;
      var l = HubBujobok.dagen(dagnyckel(Date.now()));
      return l.length ? { ikon: 'bok', text: l.slice(0, 3).join(', ') + (l.length > 3 ? ' med mera' : ''), under: l.length === 1 ? 'I bujon i dag' : l.length + ' saker i bujon i dag', ga: ['bujobok', 'boken'], m: ['dag:' + dagnyckel(Date.now())].concat(l) } : null;
    },
    function vader() {
      var d = HubOppnaData.las('vader').data, nu = Date.now();
      if (!d || !d.timmar) return null;
      var t = d.timmar.filter(function (x) { return x.t <= nu && x.t > nu - 60 * MIN; })[0], dagar = (d.dagar || []).filter(function (x) { return x.d >= dagnyckel(nu); }), i = dagar[0], m = dagar[1];
      if (!t || !i || i.d !== dagnyckel(nu)) return null;
      function regn(x) { return x.regn >= 0.5 ? ', ' + C.nf(0).format(Math.max(1, x.regn)) + ' mm' : ''; }
      return { ikon: 'sol', text: grader(t.temp) + ' och ' + ord(t.kod, t.ljust) + ' nu', under: 'I dag ' + grader(i.min) + ' till ' + grader(i.max) + regn(i) + (m ? '. I morgon ' + grader(m.min) + ' till ' + grader(m.max) + ', ' + ord(m.kod, true) + regn(m) : ''), m: ['dag:' + i.d] };
    },
    function elpris() {
      var alla = C.prices(), nu = C.currentSlot(alla), i = dagnyckel(Date.now()), m = dagnyckel(Date.now() + DYGN);
      if (!nu || Date.now() - Date.parse(nu.t) > 60 * MIN) return null;
      function pa(d) { return timmar(alla).filter(function (x) { return dagnyckel(x.t) === d; }); }
      function billigast(l) { return l.slice().sort(function (a, b) { return a.p - b.p; })[0]; }
      var kvar = pa(i).filter(function (x) { return x.t + 60 * MIN > Date.now(); }), b = billigast(kvar), im = pa(m), bm = billigast(im), under = [];
      if (kvar.length > 1) under.push(b.t <= Date.now() ? 'Billigast i dag är nu' : 'Billigast i dag kl ' + C.hhmm(b.t) + ', ' + C.ore(b.p) + ' öre');
      if (im.length > 20) under.push('I morgon ' + C.ore(im.reduce(function (s, x) { return s + x.p; }, 0) / im.length) + ' öre i snitt, billigast kl ' + C.hhmm(bm.t));
      return { ikon: 'blixt', text: 'Elen kostar ' + C.ore(nu.p) + ' öre nu', under: under.join('. '), ga: ['el', 'prisdiagram'], m: ['dag:' + i].concat(im.length > 20 ? 'priser' + m : []) };
    },
    function inkop() {
      var l = HubInkop.lista();
      return l.length ? { ikon: 'lista', text: l.length + (l.length === 1 ? ' sak' : ' saker') + ' att handla', under: l.slice(0, 5).join(', ') + (l.length > 5 ? ' med mera' : ''), ga: ['inkop', 'inkoplista'], m: l.slice() } : null;
    },
    function nyheter() {
      var n = ((HubNyheter.las() || {}).lista || [])[0];
      return n ? { ikon: 'tidning', text: n.titel, under: 'Senaste nyheten', lank: n.lank, m: [n.lank || n.titel] } : null;
    }
  ];
  function nar(t) { var d = dagnyckel(t); return (d === dagnyckel(Date.now()) ? '' : d === dagnyckel(Date.now() + DYGN) ? 'i morgon ' : new Date(t).toLocaleDateString('sv-SE', { weekday: 'long' }) + ' ') + 'kl ' + C.hhmm(t); }
  function ord(k, ljust) {
    return k === 0 ? (ljust ? 'sol' : 'klart') : k === 1 ? 'mest klart' : k === 2 ? 'halvklart' : k === 45 || k === 48 ? 'dimma' : k >= 95 ? 'åska' : k === 56 || k === 57 || k === 66 || k === 67 ? 'underkylt regn' :
      k >= 71 && k <= 77 ? 'snö' : k === 85 || k === 86 ? 'snöbyar' : k >= 80 ? 'regnskurar' : k >= 61 ? 'regn' : k >= 51 ? 'duggregn' : 'mulet';
  }
  /** Priserna kan vara kvartsvisa: snittet per timme. */
  function timmar(slots) {
    var ut = [], per = {};
    slots.forEach(function (s) { var t = Math.floor(Date.parse(s.t) / (60 * MIN)) * 60 * MIN; if (!per[t]) ut.push(per[t] = { t: t, s: 0, n: 0 }); per[t].s += s.p; per[t].n++; });
    return ut.map(function (x) { return { t: x.t, p: x.s / x.n }; });
  }

  /* ---------- Kortet ---------- */
  /** Ligger kortet på sidan man är på rullar den dit, annars öppnas fliken det hör till. */
  function ga(m) {
    var k = HubKort.visad(m[0], m[1]);
    if (k && !k.hidden) k.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); else location.hash = m[0];
  }
  function rad(r) {
    var tag = r.lank ? 'a' : r.ga ? 'button' : 'div', b = el(tag, 'dg-rad' + (r.cls ? ' ' + r.cls : '') + (r.ny ? ' dg-ny' : r.gammal ? ' dg-gammal' : '')), ik = el('span', 'dg-ik'), t = el('span', 'dg-txt');
    if (r.lank) { if (!/^https:\/\//.test(r.lank)) return null; b.href = r.lank; b.target = '_blank'; b.rel = 'noopener noreferrer'; }
    if (r.ga) { b.type = 'button'; b.addEventListener('click', function () { ga(r.ga); }); }
    if (r.ny) { b.title = 'Nytt'; b.addEventListener('click', function () { sett(r.k); }); }
    ik.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + IK[r.ikon] + '</svg>';
    t.appendChild(el('b', null, r.text)); if (r.under) t.appendChild(el('small', null, r.under));
    b.append(ik, t);
    return b;
  }
  function rita() {
    var k = kortet(), h = k && k.querySelector('.dg');
    if (!h || !C) return;
    var d = Bujo.dagen(idag()), rader = [];
    RADER.forEach(function (f) { [].concat(f() || []).forEach(function (r) { r.k = f.name + (r.eget ? ':' + summa(r.m[0]) : ''); rader.push(r); }); });
    if (nyaForst(k)) rader = marka(rader);
    var om = [d.helg.concat(d.tema).join(', '), d.namn && 'Namnsdag: ' + uppraknat(d.namn.split(', ')), 'Vecka ' + Bujo.vecka(d.t)].filter(Boolean);
    var nytt = JSON.stringify([d.t, om, rader]);
    if (nytt === sist && h.firstChild) return;   // inget nytt: låt raderna vara, så att fokus och markering ligger kvar
    sist = nytt;
    var topp = el('div', 'dg-topp' + (d.rod ? ' dg-rod' : ''));
    topp.append(el('b', null, versal(C.dayName(Date.now()))), el('small', null, om.join(' · ')));
    h.replaceChildren.apply(h, [topp].concat(rader.map(rad).filter(Boolean)));
  }

  window.HubDagen = {
    render: function (core) {
      C = core;
      if (!kortet()) return;
      rita(); hamta();
      if (!timer) timer = setInterval(function () { if (!kortet()) { clearInterval(timer); timer = null; } else if (!document.hidden) { rita(); hamta(); } }, MIN);
    },
    /** Utloggad: nästa som loggar in får inte se något av det som stod här. */
    glom: function () { varv++; egna = {}; sist = ''; minne = null; localStorage.removeItem(NYTT); var h = document.querySelector('.dg'); if (h) h.replaceChildren(); }
  };
  if (window.HubBujobok) HubBujobok.andrad(function () { rita(); });
  if (window.HubInkop) HubInkop.andrad(function () { rita(); });
})();
