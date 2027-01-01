/* Kontakter, underflik i Mobilkontroll (Niklas 2027-01-01): Niklas egna Google-kontakter, att söka, ändra, lägga till och ta bort från datorn.
 *
 * Bara ägaren, och servern kontrollerar det (backend/Kontakter.js). Kontakterna finns bara i minnet här: de sparas aldrig i webbläsaren och glöms
 * vid utloggning. Innan något sparas står det vad som ändras, och allt går att ångra i Ändringar i trettio dagar. Borttagna ligger i papperskorgen tills den töms.
 * Har kontakten ändrats på telefonen under tiden skrivs inget över: det nya läggs ihop med det man skrivit, och man sparar en gång till. */
(function () {
  'use strict';
  var C = null, lage = null, lista = null, hamtad = 0, fel = '', hamtar = false, sok = '', bara = false, v = null, not = '', notFel = false, upptagen = false, R = null, farska = {}, flik = 'alla', papper = null, papperFel = '', papperNot = '', tar = '', kopian = {};
  var L = null, listFel = '', oppen = 'ovrigt', valda = {}, sokL = '', notL = '', angraL = null, sist = '', koL = Promise.resolve(), vantL = 0, hamtadL = 0;
  var GAMMAL = 10 * 60000, TROG = 15 * 60000;   // Googles lista kan visa det gamla en stund efter en ändring: då gäller det vi just fick tillbaka
  var DELAR = { namn: 'Namn', smek: 'Smeknamn', tel: 'Telefon', mejl: 'E-post', adr: 'Adress', jobb: 'Arbete', fodd: 'Födelsedag', lank: 'Webbplats', ant: 'Anteckning', stj: 'Favorit' };
  var ETIKETT = {
    tel: [['mobile', 'Mobil'], ['home', 'Hem'], ['work', 'Arbete'], ['main', 'Växel'], ['workMobile', 'Arbetsmobil'], ['homeFax', 'Fax hem'], ['workFax', 'Fax arbete'], ['other', 'Övrigt']],
    mejl: [['home', 'Hem'], ['work', 'Arbete'], ['other', 'Övrigt']], adr: [['home', 'Hem'], ['work', 'Arbete'], ['other', 'Övrigt']],
    lank: [['homePage', 'Hemsida'], ['home', 'Hem'], ['work', 'Arbete'], ['blog', 'Blogg'], ['profile', 'Profil'], ['other', 'Övrigt']]
  };
  var MANADER = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'];
  var IK = {
    stj: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/>', ny: '<path d="M12 5v14M5 12h14"/>', bort: '<path d="M6 6l12 12M18 6 6 18"/>',
    sok: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', bak: '<path d="M15 5l-7 7 7 7"/>'
  };

  /* Tillbaka från Googles godkännande: koden tas ur adressen direkt, innan något annat hinner läsa eller spara den. */
  var retur = (function () {
    var q = new URLSearchParams(location.search), r = { kod: q.get('code'), state: q.get('state'), fel: q.get('error') };
    if (!r.state || !r.kod && !r.fel) return null;
    try { history.replaceState(null, '', location.pathname + '#kontakter'); } catch (e) { /* visas i alla fall */ }
    return r;
  })();

  function nod(tag, cls, barn) {
    var e = document.createElement(tag); if (cls) e.className = cls;
    [].concat(barn == null ? [] : barn).forEach(function (b) { if (b != null && b !== false && b !== '') e.append(b); });
    return e;
  }
  function ikon(n) { var s = nod('span', 'ko-ik'); s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + IK[n] + '</svg>'; return s; }
  function knapp(barn, cls, fn, namn) {
    var b = nod('button', cls == null ? 'knapp' : cls, barn); b.type = 'button';
    if (namn) { b.setAttribute('aria-label', namn); b.title = namn; }
    b.addEventListener('click', fn); return b;
  }
  function kopia(o) { return JSON.parse(JSON.stringify(o)); }
  function host() { var k = window.HubKort && HubKort.visad('kontakter', 'kontakter'); return k && k.querySelector('.ko'); }
  function layout() { var h = host(); if (h) HubKort.layout(h.closest('[data-view]').dataset.view); }
  function text(e) { return /Okänd åtgärd/.test(e.message) ? 'Hubben håller på att uppdateras. Försök igen om några minuter.' : e.message; }
  function api(p) { return C.api('hubbKontakter', p); }

  /* ---------- Uppgifterna ---------- */
  function heter(k) { return [k.namn.f, k.namn.m, k.namn.e].filter(Boolean).join(' ') || k.smek || k.jobb.f || (k.tel[0] || k.mejl[0] || {}).v || 'Utan namn'; }
  function tom() { return { id: '', e: '', namn: { f: '', m: '', e: '' }, smek: '', tel: [{ v: '', t: 'mobile' }], mejl: [], adr: [], jobb: { f: '', b: '' }, fodd: '', lank: [], ant: '', stj: false, bild: '' }; }
  function siffror(s) { return String(s).replace(/^\s*(\+|00)46\s*(\(0\))?/, '0').replace(/\D/g, ''); }
  function sokbar(k) {
    if (!k._s) Object.defineProperty(k, '_s', { value: [heter(k), k.smek, k.jobb.f, k.jobb.b, k.mejl.map(function (x) { return x.v; }).join(' '), k.adr.map(function (x) { return x.g + ' ' + x.o; }).join(' '), k.ant].join(' ').toLowerCase() });
    return k._s;
  }
  function traffar() {
    var ord = sok.toLowerCase().split(/\s+/).filter(Boolean), nr = /^[\d\s+()-]{2,}$/.test(sok.trim()) ? siffror(sok) : '';
    return lista.filter(function (k) {
      if (bara && !k.stj) return false;
      if (nr) return k.tel.some(function (t) { return siffror(t.v).indexOf(nr) >= 0; });
      return ord.every(function (o) { return sokbar(k).indexOf(o) >= 0; });
    });
  }
  function sortera() { lista.sort(function (a, b) { return heter(a).localeCompare(heter(b), 'sv'); }); }
  function satt(k) {
    farska[k.id] = { k: k, t: Date.now() };
    lista = (lista || []).filter(function (x) { return x.id !== k.id; }); lista.push(k); sortera();
  }
  function taUr(id) { farska[id] = { k: null, t: Date.now() }; lista = (lista || []).filter(function (x) { return x.id !== id; }); }

  /** Delen som den blir när den sparas: utan tomma rader och blanksteg i kanterna, som servern gör. */
  function ren(del, x) {
    if (typeof x === 'string') return x.trim();
    if (Array.isArray(x)) return x.map(function (r) { var o = {}; Object.keys(r).forEach(function (n) { o[n] = typeof r[n] === 'string' ? r[n].trim() : r[n]; }); return o; }).filter(function (r) { return r.v || r.g || r.p || r.o || r.l; });
    if (x && typeof x === 'object') { var ut = {}; Object.keys(x).forEach(function (n) { ut[n] = x[n].trim(); }); return ut; }
    return x;
  }
  function jamfor(del, x) { x = ren(del, x); return JSON.stringify(Array.isArray(x) ? x.map(function (r) { return [r.v, r.g, r.p, r.o, r.l, r.t].map(function (y) { return y || ''; }); }) : x); }
  function lika(del, a, b) { return jamfor(del, a[del]) === jamfor(del, b[del]); }
  function andrade() { return v ? Object.keys(DELAR).filter(function (d) { return !lika(d, v.f, v.bas); }) : []; }
  function etikett(del, t) { var x = (ETIKETT[del] || []).filter(function (e) { return e[0] === t; })[0]; return x ? x[1] : t; }
  function datum(f) { var d = f.split('-').map(Number); return d[2] + ' ' + MANADER[d[1] - 1] + (d[0] ? ' ' + d[0] : ''); }
  function radtext(del, r) { return [etikett(del, r.t), r.v || [r.g.replace(/\s*\n\s*/g, ', '), [r.p, r.o].filter(Boolean).join(' '), r.l].filter(Boolean).join(', ')].filter(Boolean).join(' '); }
  function visa(del, x) {
    if (!x) return '';
    return del === 'namn' ? [x.f, x.m, x.e].filter(Boolean).join(' ') : del === 'jobb' ? [x.b, x.f].filter(Boolean).join(', ') : del === 'fodd' ? datum(x) : String(x);
  }
  /** Rader om vad som ändras: [del, det som försvinner, det som kommer till]. */
  function skillnader() {
    var ut = [];
    andrade().forEach(function (d) {
      var a = ren(d, v.bas[d]), b = ren(d, v.f[d]);
      if (d === 'stj') ut.push([d, '', b ? 'Blir favorit' : 'Inte längre favorit']);
      else if (d === 'ant') ut.push([d, '', !b ? 'Tas bort' : a ? 'Texten ändras' : 'Läggs till']);
      else if (Array.isArray(a)) {
        var fore = a.map(function (r) { return radtext(d, r); }), efter = b.map(function (r) { return radtext(d, r); });
        var bort = fore.filter(function (t) { var i = efter.indexOf(t); if (i >= 0) efter.splice(i, 1); return i < 0; });
        for (var i = 0; i < Math.max(bort.length, efter.length); i++) ut.push([d, bort[i] || '', efter[i] || '']);
        if (!bort.length && !efter.length) ut.push([d, '', 'Ny ordning']);
      } else ut.push([d, visa(d, a), visa(d, b)]);
    });
    return ut;
  }
  /** Kontakten har kommit i en nyare version: det man inte själv har rört byts, det man skrivit ligger kvar. Svarar med delarna som ändrats på annat håll. */
  function laggIhop(ny) {
    var andra = Object.keys(DELAR).filter(function (d) { return !lika(d, v.bas, ny); });
    Object.keys(DELAR).forEach(function (d) {
      var min = !lika(d, v.f, v.bas);
      if (!min) v.f[d] = kopia(ny[d]);
      else if (andra.indexOf(d) >= 0 && Array.isArray(v.f[d])) v.f[d].forEach(function (r) { delete r.i; });   // raderna pekar inte längre på rätt plats hos Google
    });
    v.bas = kopia(ny); v.f.bild = ny.bild;
    return andra;
  }

  /* ---------- Hämta ---------- */
  function start() {
    if (retur) {
      var r = retur; retur = null;
      if (r.fel) { kopplaFel(r.fel === 'access_denied' ? 'Du avbröt hos Google, så inget är kopplat.' : 'Google svarade: ' + r.fel); hamtaLage(); return; }
      hamtar = true; rita();
      api({ gor: 'klar', kod: r.kod, state: r.state }).then(function (l) { lage = l; fel = ''; }, function (e) { kopplaFel(text(e)); }).then(function () { hamtar = false; if (lage && lage.kopplad) hamta(); else hamtaLage(); });
      return;
    }
    if (!lista || Date.now() - hamtad > GAMMAL) hamta();
  }
  function kopplaFel(t) { fel = t; }
  function hamtaLage(tyst) {
    return api({ gor: 'lage' }).then(function (l) { lage = l; if (l.fel && !fel) fel = l.fel; }, function (e) { if (!tyst) fel = text(e); }).then(rita);
  }
  function hamta() {
    if (hamtar) return;
    hamtar = true; rita();
    api({ gor: 'las' }).then(function (d) {
      var nu = Date.now();
      lista = d.kontakter; hamtad = nu; fel = ''; lage = { kopplad: true, konto: d.konto };
      if (d.listor && !vantL) { sattL(d.listor); hamtadL = nu; }
      Object.keys(farska).forEach(function (id) {
        var x = farska[id];
        if (nu - x.t > TROG) { delete farska[id]; return; }
        lista = lista.filter(function (k) { return k.id !== id; }); if (x.k) lista.push(x.k);
      });
      sortera();
    }, function (e) {
      // Inte kopplad än är inget fel, då visas vägledningen
      if (!/inte kopplade/.test(e.message)) fel = text(e);
      if (/inte kopplade|Koppla igen/.test(e.message)) { lista = null; return hamtaLage(true); }
    }).then(function () { hamtar = false; rita(); });
  }

  /* ---------- Öppna, spara och ta bort ---------- */
  function oppna(k) {
    v = { id: k.id, bas: kopia(k), f: kopia(k) }; not = ''; notFel = false; ritaVald(); ritaLista();
    var detta = v;
    // Listan kan vara några minuter gammal
    if (k.id) api({ gor: 'en', id: k.id }).then(function (d) {
      if (v !== detta || upptagen || d.kontakt.e === v.bas.e) return;
      satt(d.kontakt);
      if (laggIhop(d.kontakt).length) ritaVald();
      ritaLista();
    }, function (e) { if (v === detta && !upptagen && /finns inte längre/.test(e.message)) { sag(e.message, true); } });
  }
  function byt(fn) {
    if (upptagen) return;
    if (!andrade().length) { fn(); return; }
    var d = nod('dialog', 'rc-dlg mk-dlg ba-dlg ko-dlg'), x = stang(d);
    d.append(nod('div', 'mk-dlg-topp', [nod('strong', '', 'Ändringarna är inte sparade'), x]), nod('div', 'mk-dlg-kropp', [nod('p', '', 'Det du har ändrat på ' + heter(v.f) + ' försvinner om du går vidare.'),
      nod('div', 'ko-knappar', [knapp('Fortsätt redigera', 'knapp prim', function () { d.close(); }), knapp('Släng ändringarna', 'knapp', function () { d.close(); fn(); })])]));
    visaDlg(d);
  }
  function stang(d) { var x = knapp('×', 'kp-stang', function () { d.close(); }); x.setAttribute('aria-label', 'Stäng'); return x; }
  function visaDlg(d) {
    var utanfor = false;
    d.addEventListener('pointerdown', function (e) { utanfor = e.target === d; });
    d.addEventListener('click', function (e) { if (utanfor && e.target === d) d.close(); });
    d.addEventListener('close', function () { d.remove(); });
    document.body.append(d); d.showModal();
  }
  function sag(t, f) { not = t; notFel = !!f; ritaRad(); }
  function gor(vanta, p, klart) {
    if (upptagen) return;
    upptagen = true; sag(vanta);
    api(p).then(function (d) { upptagen = false; klart(d); }, function (e) { upptagen = false; sag(text(e), true); });
  }
  function krock(ny) {
    satt(ny);
    var mina = andrade(), andra = laggIhop(ny), bada = andra.filter(function (d) { return mina.indexOf(d) >= 0; });
    ritaVald(); ritaLista();
    sag('Kontakten har ändrats på annat håll' + (andra.length ? ' (' + andra.map(function (d) { return DELAR[d].toLowerCase(); }).join(', ') + ')' : '') + ', så inget är sparat än. ' +
      (bada.length ? 'Du har ändrat samma sak: ' + bada.map(function (d) { return DELAR[d].toLowerCase(); }).join(', ') + '. Det du skrev ersätter det nya om du sparar.' : 'Dina ändringar ligger kvar. Se efter att det stämmer och spara igen.'), true);
  }
  function spara() {
    var f = {}, ny = !v.id;
    Object.keys(DELAR).forEach(function (d) { f[d] = ren(d, v.f[d]); });
    gor('Sparar hos Google…', { gor: 'spara', id: v.id, e: v.bas.e, kontakt: f }, function (d) {
      if (d.krock) { krock(d.krock); return; }
      satt(d.kontakt);
      v = { id: d.kontakt.id, bas: kopia(d.kontakt), f: kopia(d.kontakt) };
      ritaVald(); ritaLista();
      sag((ny ? 'Kontakten är skapad.' : 'Sparat.') + ' Telefonen får det vid nästa synk.' + (d.logg === null ? ' Ändringen kom inte med i listan Ändringar, så den går inte att ångra där.' : ''));
    });
  }
  function taBort() {
    var id = v.id, namn = heter(v.bas);
    gor('Tar bort…', { gor: 'bort', id: id, e: v.bas.e }, function (d) {
      if (d.krock) { krock(d.krock); return; }
      if (papper) papper.unshift(d.logg);
      taUr(id); v = null; ritaVald(); ritaLista(); ritaFlikar();
      sag(namn + ' är borttagen och ligger i papperskorgen.');
    });
  }

  /* ---------- Listorna (Niklas 2027-01-01) ---------- */
  /* Samma listor som i telefonappen Samtal. En kontakt ligger i högst en av kategorierna, och i hur många egna listor som helst. Övrigt är de utan kategori.
     L = serverns svar. Ett val syns direkt och skickas i tur och ordning. Går det inte fram hämtas listorna om, så att det som visas alltid är sant. */
  var KAT = [['privat', 'Privat'], ['jobb', 'Jobb'], ['brf', 'BRF'], ['bud', 'Bud']];
  function arKat(id) { return KAT.some(function (x) { return x[0] === id; }); }
  function egna() { return L ? L.listor.map(function (x) { return [x.id, x.namn]; }) : []; }
  function allaListor() { return KAT.concat(egna(), [['ovrigt', 'Övrigt']]); }
  function listnamn(id) { return (allaListor().filter(function (x) { return x[0] === id; })[0] || [])[1] || ''; }
  function sattL(l) {
    L = l; L.i = {};
    Object.keys(L.med).forEach(function (id) { var s = L.i[id] = {}; L.med[id].forEach(function (h) { s[h] = 1; }); });
    if (!listnamn(oppen)) oppen = 'ovrigt';
  }
  function kategori(k) { return (KAT.filter(function (x) { return L.i[x[0]] && L.i[x[0]][k.h]; })[0] || ['ovrigt'])[0]; }
  function ligger(k, id) { return id === 'ovrigt' ? kategori(k) === id : !!(L.i[id] && L.i[id][k.h]); }
  function hamtaL() {
    return api({ gor: 'listor' }).then(function (d) { listFel = ''; hamtadL = Date.now(); if (!vantL) sattL(d.listor); }, function (e) { listFel = text(e); }).then(function () { ritaListor(); if (v && v.id) ritaVemLista(); });
  }
  /** Samma regler som kontaktListorAndra_ i servern. */
  function laggPa(a) {
    var med = {}, l = L.listor.filter(function (x) { return (a.bort || []).indexOf(x.id) < 0; }).map(function (x) { return { id: x.id, namn: x.namn }; });
    Object.keys(L.med).forEach(function (id) { if ((a.bort || []).indexOf(id) < 0) med[id] = L.med[id].slice(); });
    (a.listor || []).forEach(function (x) { var f = l.filter(function (y) { return y.id === x.id; })[0]; if (f) f.namn = x.namn; else l.push(x); });
    function utan(id, hs) { if (med[id]) med[id] = med[id].filter(function (h) { return hs.indexOf(h) < 0; }); }
    Object.keys(a.fran || {}).forEach(function (id) { utan(id, a.fran[id]); });
    Object.keys(a.till || {}).forEach(function (id) {
      if (arKat(id)) KAT.forEach(function (x) { utan(x[0], a.till[id]); }); else utan(id, a.till[id]);
      med[id] = (med[id] || []).concat(a.till[id]);
    });
    sattL({ v: L.v, listor: l, med: med });
  }
  function andraL(a) {
    laggPa(a); vantL++; listFel = '';
    koL = koL.then(function () { return api({ gor: 'placera', andrat: a }); }).then(function (d) { vantL--; if (!vantL) { sattL(d.listor); hamtadL = Date.now(); } }, function (e) {
      vantL--; notL = ''; angraL = null;
      return hamtaL().then(function () { listFel = 'Det sista sparades inte. ' + text(e); ritaListor(); });
    }).then(function () { if (!vantL) { ritaChips(); ritaVemLista(); } });
    ritaListor(); ritaVemLista();
  }
  function placera(ks, id, pa) {
    ks = ks.filter(function (k) { return k.h && ligger(k, id) !== pa; });
    if (!ks.length) return;
    var a = { till: {}, fran: {} }, till = {}, fran = {};
    function plus(o, l, h) { (o[l] = o[l] || []).push(h); }
    ks.forEach(function (k) {
      var fore = kategori(k);
      if (id === 'ovrigt' || !pa) { plus(a.fran, id === 'ovrigt' ? fore : id, k.h); plus(till, id === 'ovrigt' ? fore : id, k.h); return; }
      plus(a.till, id, k.h);
      if (!arKat(id) || fore === 'ovrigt') plus(fran, id, k.h); else plus(till, fore, k.h);
    });
    notL = (ks.length === 1 ? heter(ks[0]) : ks.length + ' kontakter') + (pa ? ' ligger nu i ' : ' ligger inte längre i ') + listnamn(id) + '.';
    angraL = { till: till, fran: fran };
    valda = {}; sist = '';
    andraL(a);
  }
  function valdaKontakter() { return lista.filter(function (k) { return valda[k.id]; }); }
  function synligaL() {
    if (!sokL) return lista.filter(function (k) { return ligger(k, oppen); });
    var s = sok, b = bara, t; sok = sokL; bara = false; t = traffar(); sok = s; bara = b; return t;
  }
  function byggListor() {
    var s = document.createElement('input');
    s.type = 'search'; s.placeholder = 'Sök bland alla kontakter …'; s.setAttribute('aria-label', s.placeholder); s.autocomplete = 'off'; s.value = sokL;
    s.addEventListener('input', function () { sokL = s.value.trim(); R.lrut.scrollTop = 0; ritaListor(); });
    R.lsok = s; R.chips = nod('div', 'ko-chips'); R.lrut = nod('div', 'ko-rutor'); R.lrad = nod('div', 'ko-placera'); R.linf = nod('p', 'small muted');
    R.chips.setAttribute('role', 'group'); R.chips.setAttribute('aria-label', 'Listor'); R.linf.setAttribute('role', 'status');
    R.listor.replaceChildren(R.chips, nod('div', 'ko-sok', [nod('label', 'ko-sokf', [ikon('sok'), s]), R.lverk = nod('div', 'ko-lverk')]), R.linf, R.lrut, R.lrad);
  }
  function ritaChips() {
    if (!R || !R.chips || !L) return;
    R.chips.replaceChildren.apply(R.chips, allaListor().map(function (x) {
      var id = x[0], n = lista.filter(function (k) { return ligger(k, id); }).length;
      var b = knapp([x[1], nod('span', '', String(n))], 'ko-chip', function () { oppen = id; sokL = R.lsok.value = ''; valda = {}; sist = notL = ''; angraL = null; R.lrut.scrollTop = 0; ritaListor(); });
      b.setAttribute('aria-pressed', String(!sokL && oppen === id));
      b.addEventListener('dragover', function (e) { e.preventDefault(); b.classList.add('over'); });
      b.addEventListener('dragleave', function () { b.classList.remove('over'); });
      b.addEventListener('drop', function (e) { e.preventDefault(); b.classList.remove('over'); placera(valdaKontakter(), id, true); });
      return b;
    }).concat(knapp([ikon('ny'), 'Ny lista'], 'ko-ny', function () { namnge(null); })));
  }
  function ritaListor() {
    if (!R || flik !== 'listor') return;
    if (!L) {
      R.lsok = R.chips = null;
      R.listor.replaceChildren(nod('p', listFel ? 'small error' : 'muted', listFel || 'Hämtar listorna…'), listFel ? knapp('Försök igen', 'knapp', function () { listFel = ''; ritaListor(); hamtaL(); }) : ''); layout(); return;
    }
    if (!R.chips) byggListor();
    ritaChips();
    var l = synligaL(), egen = !sokL && egna().some(function (x) { return x[0] === oppen; }), kanda = {}, sorterade = Object.keys(L.med).some(function (id) { return L.med[id].length; });
    lista.forEach(function (k) { kanda[k.h] = 1; });
    Object.keys(valda).forEach(function (id) { if (!l.some(function (k) { return k.id === id; })) delete valda[id]; });
    var okant = sorterade && !Object.keys(L.med).some(function (id) { return L.med[id].some(function (h) { return kanda[h]; }); });
    R.linf.className = 'small ' + (listFel || okant ? 'error' : 'muted');
    R.linf.replaceChildren(listFel || (okant ? 'Listorna innehåller kontakter, men ingen av dem finns hos Google-kontot här. Kontrollera att telefonen synkar samma konto.' : notL || (!L.v ? 'Det du har sorterat i Samtal på telefonen har inte kommit hit än.' : '')),
      !listFel && notL && angraL ? knapp('Ångra', 'ko-lank', function () { var a = angraL; angraL = null; notL = 'Ångrat.'; andraL(a); }) : '');
    R.linf.hidden = !R.linf.textContent;
    R.lverk.replaceChildren(egen ? knapp('Byt namn', 'knapp', function () { namnge(oppen); }) : '', egen ? knapp('Ta bort listan…', 'knapp fara', function () {
      var id = oppen; window.HubMobil.bekrafta(this, 'Ja, ta bort listan ' + listnamn(id), 'Kontakterna i den ligger kvar, också i sina kategorier.', function () { notL = listnamn(id) + ' är borttagen.'; angraL = null; valda = {}; andraL({ bort: [id] }); });
    }) : '');
    var y = R.lrut.scrollTop;
    R.lrut.replaceChildren.apply(R.lrut, l.length ? l.map(function (k) {
      var under = sokL ? [listnamn(kategori(k))].concat(egna().filter(function (x) { return ligger(k, x[0]); }).map(function (x) { return x[1]; })).join(', ') : (k.tel[0] || k.mejl[0] || {}).v || k.jobb.f;
      var b = knapp([bild(k), nod('span', 'ko-vem', [nod('b', '', heter(k)), nod('span', '', under)])], 'ko-ruta', function (e) {
        var i = l.indexOf(k), j = e.shiftKey && sist ? l.findIndex(function (x) { return x.id === sist; }) : -1, pa = !valda[k.id];
        (j < 0 ? [k] : l.slice(Math.min(i, j), Math.max(i, j) + 1)).forEach(function (x) { if (j >= 0 || pa) valda[x.id] = 1; else delete valda[x.id]; });
        sist = k.id; markera();
      });
      b.dataset.id = k.id; b.draggable = true;
      b.addEventListener('dragstart', function (e) {
        valda[k.id] = 1; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', 'x');
        setTimeout(function () { if (R && R.chips) { R.chips.classList.add('tar'); markera(); } });   // ändras sidan i samma stund avbryter Chrome draget
      });
      b.addEventListener('dragend', function () { if (R && R.chips) R.chips.classList.remove('tar'); });
      return b;
    }) : [nod('p', 'muted small', sokL ? 'Ingen kontakt stämmer med "' + sokL + '".' : oppen === 'ovrigt' ? 'Alla kontakter ligger i en kategori.' : 'Listan är tom. Välj kontakter i Övrigt, eller sök, och lägg dem här.')]);
    R.lrut.scrollTop = y;
    markera();
  }
  /** Raden under rutorna: vart de valda ska. */
  function markera() {
    var n = Object.keys(valda).length, ar = !sokL && oppen !== 'ovrigt';
    R.lrut.querySelectorAll('.ko-ruta').forEach(function (b) { b.setAttribute('aria-pressed', String(!!valda[b.dataset.id])); });
    R.lrad.replaceChildren.apply(R.lrad, n ? [nod('strong', '', n + (n === 1 ? ' vald' : ' valda')), nod('span', 'muted small', 'Lägg i')].concat(
      allaListor().filter(function (x) { return x[0] !== 'ovrigt' && (sokL || x[0] !== oppen); }).map(function (x) { return knapp(x[1], 'knapp', function () { placera(valdaKontakter(), x[0], true); }); }),
      ar ? knapp('Ta ur ' + listnamn(oppen), 'knapp', function () { placera(valdaKontakter(), oppen, false); }) : sokL ? knapp('Övrigt', 'knapp', function () { placera(valdaKontakter(), 'ovrigt', true); }) : [],
      knapp('Avmarkera', 'ko-lank', function () { valda = {}; sist = ''; markera(); }))
      : [nod('span', 'muted small', 'Tryck på dem du vill placera, eller dra dem till en lista.'), R.lrut.querySelector('.ko-ruta') ? knapp('Markera alla', 'ko-lank', function () { synligaL().forEach(function (k) { valda[k.id] = 1; }); markera(); }) : '']);
    layout();
  }
  function namnge(id) {
    var d = nod('dialog', 'rc-dlg mk-dlg ba-dlg ko-dlg'), namn = id ? listnamn(id) : '', fel1 = nod('p', 'small error'), f = nod('form', '', [falt('Namn', namn, function (x) { namn = x; }), fel1, nod('div', 'ko-knappar', nod('button', 'knapp prim', id ? 'Byt namn' : 'Skapa listan'))]);
    f.querySelector('input').maxLength = 60;
    f.addEventListener('submit', function (e) {
      e.preventDefault(); namn = namn.trim();
      if (!namn || allaListor().some(function (x) { return x[0] !== id && x[1].toLowerCase() === namn.toLowerCase(); })) { fel1.textContent = namn ? 'Det finns redan en lista som heter så.' : 'Skriv ett namn.'; return; }
      d.close();
      // Är några valda läggs de i den nya listan direkt
      var ny = id || crypto.randomUUID(), ks = id ? [] : valdaKontakter();
      notL = id ? 'Listan heter nu ' + namn + '.' : namn + ' är skapad.'; angraL = null; andraL({ listor: [{ id: ny, namn: namn }] });
      if (ks.length) placera(ks, ny, true); else if (!id) { oppen = ny; sokL = R.lsok.value = ''; ritaListor(); }
    });
    d.append(nod('div', 'mk-dlg-topp', [nod('strong', '', id ? 'Byt namn på listan' : 'Ny lista'), stang(d)]), nod('div', 'mk-dlg-kropp', f));
    visaDlg(d); f.querySelector('input').focus();
  }
  /** Listorna på den öppna kontakten. Gäller direkt, utan Spara. */
  function ritaVemLista() {
    if (!R || !R.vemlista) return;
    var k = L && v && v.id && lista.filter(function (x) { return x.id === v.id; })[0];
    R.vemlista.hidden = !k;
    if (!k) return;
    R.vemlista.replaceChildren(nod('h3', '', 'Lista'), nod('div', 'ko-chips', KAT.concat([['ovrigt', 'Övrigt']], egna()).map(function (x) {
      var pa = ligger(k, x[0]), b = knapp(x[1], 'ko-chip', function () { if (!arKat(x[0]) && x[0] !== 'ovrigt') placera([k], x[0], !pa); else if (!pa) placera([k], x[0], true); });
      b.setAttribute('aria-pressed', String(pa)); return b;
    })), listFel ? nod('p', 'small error', listFel) : '');
  }

  /* ---------- Papperskorgen (Niklas 2027-01-01) ---------- */
  /* Borttagna kontakter ligger i Niklas egen Drive tills han rensar dem. Det som tas bort i telefonen hittas när servern jämför Google med sin kopia:
     en gång per dygn, och när fliken öppnas. */
  function bytFlik(f) { flik = f; papperNot = ''; ritaFlikar(); if (f === 'papper') hamtaPapper(); if (f === 'listor') { valda = {}; notL = ''; angraL = null; if (!L || Date.now() - hamtadL > 20000) hamtaL(); } ritaPapper(); ritaListor(); layout(); }
  function hamtaPapper() {
    api({ gor: 'logg' }).then(function (d) { sattPapper(d); papperFel = ''; ritaFlikar(); ritaPapper(); jamforKopian(); }, function (e) { papperFel = text(e); ritaPapper(); });
  }
  function jamforKopian(anda) {
    if (tar || !anda && Date.now() - (kopian.koll || 0) < GAMMAL) return;
    if (anda) tar = 'koll';
    papperNot = 'Jämför med Google…'; ritaPapper();
    api({ gor: 'koll', anda: !!anda }).then(function (d) { (d.nya || []).forEach(taUr); sattPapper(d); if (d.nya && d.nya.length) ritaLista(); }, function (e) { papperFel = text(e); })
      .then(function () { if (anda) tar = ''; if (/^Jämför/.test(papperNot)) papperNot = ''; ritaFlikar(); ritaPapper(); });
  }
  function sattPapper(d) { papper = d.logg.filter(function (x) { return x.gor === 'bort' && !x.angrad; }); kopian = d.kopia || {}; }
  function rensa(l, sagt) {
    if (tar) return;
    tar = 'rensa'; papperFel = ''; papperNot = 'Tar bort…'; ritaPapper();
    api({ gor: 'rensa', ids: l.map(function (x) { return x.id; }) }).then(function (d) { sattPapper(d); papperNot = sagt; }, function (e) { papperNot = ''; papperFel = text(e); })
      .then(function () { tar = ''; ritaFlikar(); ritaPapper(); });
  }
  function nar(t) { return new Date(t).toLocaleString('sv-SE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); }
  function aterstall(x) {
    if (tar) return;
    tar = x.id; papperFel = ''; papperNot = 'Återställer ' + x.namn + '…'; ritaPapper();
    api({ gor: 'angra', id: x.id }).then(function (s) {
      tar = ''; satt(s.kontakt); sattPapper(s); if (s.listor) sattL(s.listor);
      papperNot = s.fanns ? x.namn + ' fanns redan hos Google igen, så ingen ny skapades.' : x.namn + ' är tillbaka bland kontakterna, och i telefonen vid nästa synk.' + (s.utanBild || x.utanBild ? ' Bilden gick inte att få tillbaka.' : '');
      ritaLista(); ritaFlikar(); ritaPapper();
    }, function (e) { tar = ''; papperNot = ''; papperFel = text(e); ritaPapper(); });
  }
  function ritaFlikar() {
    if (!R) return;
    R.flikar.replaceChildren.apply(R.flikar, [['alla', 'Kontakter'], ['listor', 'Listor'], ['papper', 'Papperskorg' + (papper && papper.length ? ' ' + papper.length : '')]].map(function (x) {
      var b = knapp(x[1], flik === x[0] ? 'active' : '', function () { bytFlik(x[0]); }); b.setAttribute('aria-pressed', String(flik === x[0])); return b;
    }));
    R.rot.hidden = flik !== 'alla'; R.listor.hidden = flik !== 'listor'; R.papper.hidden = flik !== 'papper';
  }
  function ritaPapper() {
    if (!R || flik !== 'papper') return;
    var inf = nod('p', 'small ' + (papperFel ? 'error' : 'muted'), papperFel || papperNot); inf.setAttribute('role', 'status');
    var tomma = knapp('Töm papperskorgen…', 'knapp fara', function () { var l = papper.slice(); window.HubMobil.bekrafta(tomma, l.length === 1 ? 'Ja, ta bort den för gott' : 'Ja, ta bort alla ' + l.length + ' för gott', 'Hubbens kopior försvinner också.', function () { rensa(l, 'Papperskorgen är tömd.'); }); });
    tomma.disabled = !!tar;
    R.papper.replaceChildren(
      nod('p', 'muted small', 'Kontakter som tagits bort här på sidan eller i telefonen. De ligger i din egen Drive tills du tar bort dem här.'),
      nod('p', 'muted small', kopian.t ? 'Senaste kopian av alla kontakter: ' + nar(kopian.t) + ', ' + kopian.antal + ' stycken.' : 'Ingen kopia av alla kontakter är tagen än. Det som tas bort i telefonen syns här först när den finns.'),
      kopian.stopp ? nod('div', 'ko-stopp', [nod('p', 'small error', kopian.stopp + ' kontakter saknas i Googles svar. Det kan vara ett tillfälligt fel, så kopian är orörd och inget är flyttat hit.'),
        knapp('Jämför igen och lägg de borttagna här', 'knapp', function () { papperFel = ''; jamforKopian(true); })]) : '',
      inf.textContent ? inf : '',
      !papper ? papperFel ? knapp('Försök igen', 'knapp', hamtaPapper) : nod('p', 'muted', 'Hämtar…')
        : !papper.length ? nod('p', 'muted', 'Papperskorgen är tom.')
          : nod('ul', 'ko-papper', papper.map(function (x) {
            var ord = x.namn.split(' '), b = knapp('Återställ', 'knapp', function () { aterstall(x); }, 'Återställ ' + x.namn);
            var g = knapp(ikon('bort'), 'ko-x', function () { window.HubMobil.bekrafta(g, 'Ja, ta bort för gott', x.namn + ' går inte att få tillbaka sedan.', function () { rensa([x], x.namn + ' är borttagen för gott.'); }); }, 'Ta bort ' + x.namn + ' för gott');
            b.disabled = g.disabled = !!tar;
            return nod('li', '', [bild({ namn: { f: ord[0], e: ord.length > 1 ? ord[ord.length - 1] : '' } }), nod('span', 'ko-vem', [nod('b', '', x.namn), nod('span', '', (x.info || []).filter(function (y) { return y !== x.namn; }).join(', '))]),
              nod('span', 'ko-nar', [nod('span', '', x.annan ? 'Borttagen i telefonen eller hos Google' : 'Borttagen här på sidan'), nod('span', '', (x.annan ? 'Upptäckt ' : '') + nar(x.t))]), b, g]);
          })), papper && papper.length ? tomma : '');
    layout();
  }

  /* ---------- Ändringar ---------- */
  function visaLogg() {
    var d = nod('dialog', 'rc-dlg mk-dlg ba-dlg ko-dlg'), kropp = nod('div', 'mk-dlg-kropp', nod('p', 'muted', 'Hämtar…')), info = nod('p', 'muted small', ''), kor = false;
    info.setAttribute('role', 'status');
    d.append(nod('div', 'mk-dlg-topp', [nod('div', '', [nod('strong', '', 'Ändringar'), nod('div', 'muted small', 'Gjorda på den här sidan, senaste 30 dagarna')]), stang(d), info]), kropp);
    function rita2(l) {
      l = l.filter(function (x) { return !x.annan && Date.now() - x.t < 30 * 864e5; });
      kropp.replaceChildren(!l.length ? nod('p', 'muted', 'Inget är ändrat härifrån än.') : nod('ul', 'ba-lista', l.map(function (x) {
        var vad = x.gor === 'bort' ? 'Togs bort' : x.gor === 'ny' ? 'Lades till' : 'Ändrat: ' + x.delar.map(function (y) { return DELAR[y].toLowerCase(); }).join(', ');
        var b = x.angrad ? nod('span', 'muted small', 'Ångrad') : knapp(x.gor === 'bort' ? 'Ta tillbaka' : 'Ångra', 'knapp', function () {
          if (x.gor === 'ny') window.HubMobil.bekrafta(b, 'Ja, ta bort ' + x.namn, 'Kontakten tas bort igen.', function () { angra(x); }); else angra(x);
        });
        return nod('li', 'ko-logg', [nod('div', '', [nod('strong', '', x.namn), nod('div', 'muted small', vad + ', ' + new Date(x.t).toLocaleString('sv-SE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))]), b]);
      })));
    }
    function angra(x, anda) {
      if (kor) return;
      kor = true; info.className = 'muted small'; info.textContent = 'Ångrar…';
      api({ gor: 'angra', id: x.id, anda: !!anda }).then(function (s) {
        kor = false;
        if (s.nyare) {
          info.replaceChildren('Samma uppgifter på ' + x.namn + ' har ändrats igen efteråt. ', knapp('Ångra ändå', 'knapp', function () { angra(x, true); }));
          return;
        }
        info.textContent = (x.gor === 'bort' ? x.namn + ' är tillbaka.' : 'Ångrat.') + (s.utanBild ? ' Bilden gick inte att få tillbaka.' : '');
        if (s.borta) { taUr(s.borta); if (v && v.id === s.borta) v = null; }
        if (s.listor) sattL(s.listor);
        if (s.kontakt) { satt(s.kontakt); if (v && v.id === s.kontakt.id) laggIhop(s.kontakt); }
        rita2(s.logg); sattPapper(s); not = ''; ritaVald(); ritaLista(); ritaFlikar(); ritaPapper();
      }, function (e) { kor = false; info.className = 'small error'; info.textContent = text(e); });
    }
    visaDlg(d);
    api({ gor: 'logg' }).then(function (s) { rita2(s.logg); }, function (e) { kropp.replaceChildren(nod('p', 'error', text(e))); });
  }

  /* ---------- Rita ---------- */
  function bild(k, cls) {
    var b = nod('span', 'ko-bild' + (cls ? ' ' + cls : ''), ((k.namn.f || heter(k))[0] + (k.namn.f && k.namn.e ? k.namn.e[0] : '')).toUpperCase());
    b.setAttribute('aria-hidden', 'true');
    if (k.bild && /^https:\/\/[\w-]+\.googleusercontent\.com\//.test(k.bild)) {
      var i = new Image(); i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; i.src = k.bild;
      i.addEventListener('error', function () { i.remove(); });
      b.append(i);
    }
    return b;
  }
  function ritaLista() {
    if (!R || !lista) return;
    var t = traffar(), forra = '', barn = [];
    t.forEach(function (k) {
      var namn = heter(k), b = namn[0].toUpperCase();
      if (!/[A-ZÅÄÖ]/.test(b)) b = b.normalize('NFD')[0]; if (!/[A-ZÅÄÖ]/.test(b)) b = '#';
      if (!sok && b !== forra) { barn.push(nod('div', 'ko-bokstav', b)); forra = b; }
      var r = knapp([bild(k), nod('span', 'ko-vem', [nod('b', '', namn), nod('span', '', (k.tel[0] || k.mejl[0] || {}).v || k.jobb.f)]), k.stj ? ikon('stj') : null], 'ko-rad', function () { if (v && v.id === k.id) { ritaVald(); R.rot.classList.add('en'); return; } byt(function () { oppna(k); }); });
      if (v && v.id === k.id) r.setAttribute('aria-current', 'true');
      barn.push(r);
    });
    if (!t.length) barn.push(nod('p', 'muted small', sok ? 'Ingen kontakt stämmer med "' + sok + '".' : bara ? 'Inga favoriter än.' : 'Inga kontakter.'));
    var y = R.lista.scrollTop;
    R.lista.replaceChildren.apply(R.lista, barn); R.lista.scrollTop = y;
    R.antal.textContent = (t.length === lista.length ? '' : t.length + ' av ') + lista.length + (lista.length === 1 ? ' kontakt' : ' kontakter');
  }

  function falt(namn, varde, satt_, extra) {
    extra = extra || {};
    var i = document.createElement(extra.rader ? 'textarea' : 'input');
    if (extra.rader) i.rows = extra.rader; else i.type = extra.typ || 'text';
    i.value = varde; i.autocomplete = 'off'; i.spellcheck = false;
    if (extra.lage) i.inputMode = extra.lage;
    i.addEventListener('input', function () { satt_(i.value); ritaRad(); });
    if (!extra.rader) i.addEventListener('keydown', function (e) { if (e.key === 'Enter' && andrade().length) { e.preventDefault(); spara(); } });
    if (extra.ensam) { i.setAttribute('aria-label', namn); i.placeholder = namn; return i; }
    return nod('label', 'ko-falt' + (extra.cls ? ' ' + extra.cls : ''), [nod('span', '', namn), i]);
  }
  function typval(del, r) {
    var s = nod('select'), kanda = ETIKETT[del].slice();
    s.setAttribute('aria-label', 'Etikett');
    if (r.t && !kanda.some(function (x) { return x[0] === r.t; })) kanda.push([r.t, r.t]);
    if (!r.t) kanda.unshift(['', 'Ingen etikett']);
    kanda.concat([['\u0000', 'Egen…']]).forEach(function (x) { var o = nod('option', '', x[1]); o.value = x[0]; s.append(o); });
    s.value = r.t;
    s.addEventListener('change', function () {
      if (s.value !== '\u0000') { r.t = s.value; ritaRad(); return; }
      r.t = '';
      var i = falt('Egen etikett', '', function (x) { r.t = x; }, { ensam: true });
      s.replaceWith(i); i.focus(); ritaRad();
    });
    return s;
  }
  function grupp(del, ny, rad) {
    var rot = nod('section', 'ko-del'), rader = nod('div', 'ko-rader');
    function rita1() {
      rader.replaceChildren.apply(rader, v.f[del].map(function (r) {
        return nod('div', 'ko-post' + (del === 'adr' ? ' adr' : ''), [typval(del, r), rad(r), knapp(ikon('bort'), 'ko-x', function () { v.f[del].splice(v.f[del].indexOf(r), 1); rita1(); ritaRad(); layout(); }, 'Ta bort raden')]);
      }));
    }
    rita1();
    rot.append(nod('h3', '', DELAR[del]), rader, knapp([ikon('ny'), ny], 'ko-ny', function () {
      var t = ETIKETT[del].map(function (x) { return x[0]; }).filter(function (x) { return !v.f[del].some(function (r) { return r.t === x; }); })[0] || 'other';
      v.f[del].push(del === 'adr' ? { g: '', p: '', o: '', l: '', t: t } : { v: '', t: t });
      rita1(); ritaRad(); layout();
      var l = rader.lastElementChild.querySelector('input, textarea'); if (l) l.focus({ preventScroll: true });
    }));
    return rot;
  }
  function enkel(del, namn, typ, lageIn) { return grupp(del, namn, function (r) { return falt(DELAR[del], r.v, function (x) { r.v = x; }, { ensam: true, typ: typ, lage: lageIn }); }); }
  function fodelsedag() {
    var d = (v.f.fodd || '0-0-0').split('-').map(Number), rot = nod('section', 'ko-del'), dag, man = nod('select'), ar;
    function andra() {
      var x = Number(dag.value), m = Number(man.value), a = Number(ar.value);
      v.f.fodd = x || m || a ? [a || 0, m || 0, x || 0].join('-') : ''; ritaRad();
    }
    function f(namn, x) { var i = falt(namn, x || '', function () { andra(); }, { ensam: true, lage: 'numeric' }); i.maxLength = namn === 'År' ? 4 : 2; return i; }
    dag = f('Dag', d[2]); ar = f('År', d[0]);
    [''].concat(MANADER).forEach(function (m, i) { var o = nod('option', '', m || 'Månad'); o.value = i; man.append(o); });
    man.value = d[1]; man.setAttribute('aria-label', 'Månad'); man.addEventListener('change', andra);
    rot.append(nod('h3', '', 'Födelsedag'), nod('div', 'ko-fodd', [dag, man, ar]));
    return rot;
  }
  function foddOk() {
    if (!v.f.fodd) return true;
    var d = v.f.fodd.split('-').map(Number);
    return d[1] > 0 && d[2] > 0 && d[2] <= new Date(d[0] > 99 ? d[0] : 2000, d[1], 0).getDate() && (!d[0] || d[0] > 1000);
  }

  function ritaVald() {
    if (!R) return;
    R.rot.classList.toggle('en', !!v);
    if (!v) {
      R.form.replaceChildren(nod('div', 'ko-tom', [nod('p', 'muted', 'Välj en kontakt i listan, eller lägg till en ny.'), knapp([ikon('ny'), 'Ny kontakt'], 'knapp', function () { oppna(tom()); fokusNamn(); })])); R.vemlista = null;
      ritaRad(); layout(); return;
    }
    var f = v.f, rub = nod('strong', '', v.id ? heter(f) : 'Ny kontakt'), stj = knapp(ikon('stj'), 'ko-stj', function () { f.stj = !f.stj; stj.setAttribute('aria-pressed', String(f.stj)); ritaRad(); }, 'Favorit');
    stj.setAttribute('aria-pressed', String(f.stj));
    R.rubrik = rub; R.vemlista = nod('section', 'ko-del ko-vemlista');
    R.form.replaceChildren(
      nod('div', 'ko-huv', [knapp(ikon('bak'), 'ko-bak', function () { byt(function () { v = null; not = ''; ritaVald(); ritaLista(); }); }, 'Tillbaka till listan'), bild(f, 'stor'), rub, stj,
        v.id ? knapp('Ta bort…', 'knapp fara', function () { window.HubMobil.bekrafta(this, 'Ja, ta bort ' + heter(v.bas), 'Den försvinner från telefonen också, men går att återställa från papperskorgen.', taBort); }) : null]),
      nod('section', 'ko-del ko-namn', [
        falt('Förnamn', f.namn.f, function (x) { f.namn.f = x; }), falt('Efternamn', f.namn.e, function (x) { f.namn.e = x; }),
        falt('Mellannamn', f.namn.m, function (x) { f.namn.m = x; }), falt('Smeknamn', f.smek, function (x) { f.smek = x; })]),
      R.vemlista,
      nod('div', 'ko-delar', [
        enkel('tel', 'Lägg till nummer', 'tel'), enkel('mejl', 'Lägg till e-post', 'text', 'email'),
        grupp('adr', 'Lägg till adress', function (r) {
          return nod('div', 'ko-adr', [falt('Gata', r.g, function (x) { r.g = x; }, { ensam: true, rader: r.g.indexOf('\n') >= 0 ? 3 : 1 }), falt('Postnummer', r.p, function (x) { r.p = x; }, { ensam: true }),
            falt('Ort', r.o, function (x) { r.o = x; }, { ensam: true }), falt('Land', r.l, function (x) { r.l = x; }, { ensam: true })]);
        }),
        nod('section', 'ko-del', [nod('h3', '', 'Arbete'), nod('div', 'ko-tva', [falt('Företag', f.jobb.f, function (x) { f.jobb.f = x; }, { ensam: true }), falt('Titel', f.jobb.b, function (x) { f.jobb.b = x; }, { ensam: true })])]),
        fodelsedag(), enkel('lank', 'Lägg till webbplats', 'text', 'url'),
        nod('section', 'ko-del ko-bred', [nod('h3', '', 'Anteckning'), falt('Anteckning', f.ant, function (x) { f.ant = x; }, { ensam: true, rader: 3 })])]));
    ritaVemLista(); ritaRad(); layout();
  }
  function fokusNamn() { var i = R && R.form.querySelector('.ko-namn input'); if (i) i.focus({ preventScroll: true }); }

  /** Raden under kontakten: vad som ändras, och knapparna. */
  function ritaRad() {
    if (!R) return;
    var s = v ? skillnader() : [], barn = [];
    if (v && R.rubrik && v.id) R.rubrik.textContent = heter(v.f);
    if (s.length && !upptagen) {
      barn.push(nod('div', 'ko-skillnad', [nod('h3', '', v.id ? 'Det här ändras' : 'Det här läggs till'), nod('dl', '', s.map(function (x) {
        return nod('div', '', [nod('dt', '', DELAR[x[0]]), nod('dd', '', [x[1] ? nod('del', '', x[1]) : null, x[2] ? nod('ins', '', x[2]) : x[1] ? nod('span', 'muted', 'tas bort') : null])]);
      }))]));
      var ok = foddOk(), b = knapp(v.id ? 'Spara' : 'Skapa kontakten', 'knapp prim', spara);
      b.disabled = !ok;
      barn.push(nod('div', 'ko-knappar', [b, knapp(v.id ? 'Släng ändringarna' : 'Avbryt', 'knapp', function () {
        if (v.id) { v.f = kopia(v.bas); not = ''; ritaVald(); } else { v = null; not = ''; ritaVald(); ritaLista(); }
      }), ok ? null : nod('span', 'small error', 'Födelsedagen behöver en dag och en månad som finns.')]));
    }
    if (not) { var p = nod('p', 'small ' + (notFel ? 'error' : 'muted'), not); barn.unshift(p); }
    R.rad.hidden = !barn.length;
    R.rad.replaceChildren.apply(R.rad, barn);
    layout();
  }

  function bygg(h) {
    var s = document.createElement('input');
    s.type = 'search'; s.placeholder = 'Sök namn, nummer, företag …'; s.setAttribute('aria-label', 'Sök kontakt'); s.autocomplete = 'off'; s.value = sok;
    s.addEventListener('input', function () { sok = s.value.trim(); R.lista.scrollTop = 0; ritaLista(); });
    s.addEventListener('keydown', function (e) { if (e.key === 'Enter') { var f = R.lista.querySelector('.ko-rad'); if (f) f.click(); } });
    var st = knapp(ikon('stj'), 'ko-stj', function () { bara = !bara; st.setAttribute('aria-pressed', String(bara)); ritaLista(); }, 'Visa bara favoriter');
    st.setAttribute('aria-pressed', String(bara));
    R = { rot: nod('div', 'ko-yta'), lista: nod('div', 'ko-lista'), antal: nod('span', 'muted small'), form: nod('div', 'ko-form'), rad: nod('div', 'ko-spara'), flikar: nod('div', 'seg ko-flikar'), papper: nod('div', 'ko-korg'), listor: nod('div', 'ko-listor'), info: nod('p', 'small error') };
    R.rad.setAttribute('role', 'status'); R.info.hidden = true;
    R.rot.append(
      nod('div', 'ko-vanster', [nod('div', 'ko-sok', [nod('label', 'ko-sokf', [ikon('sok'), s]), st, knapp([ikon('ny'), 'Ny'], 'knapp', function () { byt(function () { oppna(tom()); fokusNamn(); }); }, 'Ny kontakt')]),
        R.lista, nod('div', 'ko-fot', [R.antal, knapp('Ändringar', 'ko-lank', visaLogg), knapp('Hämta igen', 'ko-lank', hamta), knapp('Koppling', 'ko-lank', visaKoppling)])]),
      nod('div', 'ko-hoger', [R.form, R.rad]));
    R.flikar.setAttribute('role', 'group'); R.flikar.setAttribute('aria-label', 'Visa');
    h.replaceChildren(R.info, R.flikar, R.rot, R.listor, R.papper);
    ritaFlikar(); ritaLista(); ritaVald(); if (flik === 'papper') ritaPapper(); ritaListor();
  }
  function visaKoppling() {
    var d = nod('dialog', 'rc-dlg mk-dlg ba-dlg ko-dlg');
    d.append(nod('div', 'mk-dlg-topp', [nod('strong', '', 'Kopplingen till Google'), stang(d)]), nod('div', 'mk-dlg-kropp', [
      nod('p', '', lage && lage.konto ? 'Kontakterna kommer från ' + lage.konto + '.' : 'Kontakterna är kopplade.'),
      nod('p', 'muted small', 'Kopplar du från tas hubbens tillgång till kontakterna bort hos Google. Kontakterna och telefonen påverkas inte.'),
      nod('div', 'ko-knappar', knapp('Koppla från', 'knapp fara', function () {
        api({ gor: 'franka' }).then(function (l) { d.close(); glom(); lage = l; rita(); }, function (e) { sag(text(e), true); d.close(); });
      }))]));
    visaDlg(d);
  }

  /* ---------- Vägledningen innan kontakterna är kopplade ---------- */
  function lank(t, sida) { var a = nod('a', '', t); a.href = 'https://console.cloud.google.com/' + sida + (lage.projekt ? '?project=' + lage.projekt : ''); a.target = '_blank'; a.rel = 'noopener noreferrer'; return a; }
  function vagledning(h) {
    R = null;
    var inf = nod('p', 'small ' + (fel ? 'error' : 'muted'), fel), barn = [inf];
    inf.setAttribute('role', 'status');
    function koppla() {
      inf.className = 'small muted'; inf.textContent = 'Öppnar Google…';
      api({ gor: 'start' }).then(function (d) { if (/^https:\/\/accounts\.google\.com\//.test(d.url)) location.assign(d.url); }, function (e) { inf.className = 'small error'; inf.textContent = text(e); });
    }
    if (window.HubAppen) { barn.push(nod('p', '', 'Kontakterna kopplas från datorn: öppna hubben i webbläsaren och gå till Mobilkontroll, Kontakter.')); h.replaceChildren.apply(h, barn); layout(); return; }
    barn.push(nod('p', '', 'Koppla dina Google-kontakter, så går de att ändra här. Telefonen får ändringarna genom sin vanliga synk. Bara du ser sidan.'));
    if (lage.klient) {
      var om = knapp('Byt klient', 'ko-lank', function () { api({ gor: 'lage' }).then(function (l) { lage = l; lage.klient = false; fel = ''; rita(); }); });
      barn.push(nod('div', 'ko-knappar', [knapp('Koppla Google-kontakterna', 'knapp prim', koppla), om]),
        nod('p', 'muted small', 'Välj kontot som telefonen synkar med. Google varnar för att appen inte är verifierad, eftersom den bara är din: tryck Avancerat och fortsätt. Kryssa i rutan för kontakter.'));
    } else {
      var id = falt('Klient-id', '', function () {}, { }), hem = falt('Klienthemlighet', '', function () {}, { typ: 'password' });
      var adr = nod('code', '', lage.sida || ''), kop = knapp('Kopiera', 'knapp', function () { navigator.clipboard.writeText(lage.sida).then(function () { kop.textContent = 'Kopierad'; }, function () { kop.textContent = 'Markera och kopiera själv'; }); });
      barn.push(nod('ol', 'ko-steg', [
        nod('li', '', [lank('Slå på People API', 'apis/library/people.googleapis.com'), ' i projektet hubben redan använder. Tryck Aktivera.']),
        nod('li', '', [lank('Skapa en klient', 'auth/clients/create'), '. Välj Webbapplikation och lägg in den här adressen under Auktoriserade omdirigerings-URI:er:', nod('div', 'ko-adress', [adr, kop])]),
        nod('li', '', ['Se efter att ', lank('appen står som I produktion', 'auth/audience'), '. Står det Test slutar kopplingen gälla efter sju dagar.']),
        nod('li', '', ['Klistra in det du fick i steg 2:', nod('form', 'ko-nyckel', [id, hem, nod('button', 'knapp prim', 'Spara och koppla')])])]));
      var form = barn[barn.length - 1].querySelector('form');
      form.autocomplete = 'off';
      form.addEventListener('submit', function (e) {
        e.preventDefault(); inf.className = 'small muted'; inf.textContent = 'Sparar…';
        C.api('adminSetKey', { key: 'GOOGLE_KONTAKT_ID', value: id.querySelector('input').value }).then(function () { return C.api('adminSetKey', { key: 'GOOGLE_KONTAKT_HEMLIG', value: hem.querySelector('input').value }); })
          .then(koppla, function (x) { inf.className = 'small error'; inf.textContent = text(x); });
      });
    }
    h.replaceChildren.apply(h, barn); layout();
  }

  function rita() {
    var h = host();
    if (!h) return;
    if (lista) {
      if (!R || !h.contains(R.rot)) bygg(h); else { ritaLista(); ritaListor(); ritaVemLista(); }
      R.info.hidden = !fel; R.info.textContent = fel; R.rot.classList.toggle('hamtar', hamtar);
      layout();
    } else if (lage && !lage.kopplad && !hamtar) vagledning(h);
    else { R = null; h.replaceChildren(nod('p', fel && !hamtar ? 'small error' : 'muted small', fel && !hamtar ? [fel + ' ', knapp('Försök igen', 'knapp', hamta)] : 'Hämtar kontakterna …')); layout(); }
  }
  function glom() { lista = lage = v = R = null; hamtad = 0; fel = not = sok = ''; bara = upptagen = hamtar = false; farska = {}; flik = 'alla'; papper = null; papperFel = papperNot = tar = ''; kopian = {}; L = angraL = null; valda = {}; oppen = 'ovrigt'; sokL = notL = listFel = sist = ''; hamtadL = 0; var h = document.querySelector('.ko'); if (h) h.replaceChildren(); document.querySelectorAll('.ko-dlg').forEach(function (d) { d.close(); }); }

  window.addEventListener('beforeunload', function (e) { if (andrade().length) e.preventDefault(); });

  HubKortInfo.reg(['kontakter.kontakter'], function () {
    var l = lista || [];
    function med(del) { return String(l.filter(function (k) { return k[del].length; }).length); }
    return {
      tal: lista ? [[String(l.length), 'kontakter'], [String(l.filter(function (k) { return k.stj; }).length), 'favoriter']] : [],
      rader: lista ? [['Med telefonnummer', med('tel')], ['Med e-post', med('mejl')], ['Med adress', med('adr')], ['Med födelsedag', med('fodd')], lage && lage.konto ? ['Konto', lage.konto] : null] : [],
      kallor: [HubKortInfo.kalla('Google-kontakter', hamtad, fel)]
    };
  });

  window.HubKontakter = { load: function (core) { C = core; rita(); start(); }, glom: glom };
})();
