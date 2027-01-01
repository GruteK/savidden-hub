/* Savidden Hub – knappen Layout på alla sidor (Niklas 2026-12-27). Spara sin layout, och som ägare skicka ut den till alla.
 *
 * Layouten = vilka kort som syns, plats, storlek, staplar och visning på alla flikar, även avdelningarna Ekonomi och Experiment. Kortmotorn (kort.js)
 * har den i localStorage per webbläsare. Här görs den till ett paket som sparas i hubben (backend/Layout.js):
 *   { v: 1, kol: 6, val: { flik: hub:kortval }, plats: { "flik[:version]": hub:kort2 för kol kolumner } }
 * Textstorlek och tema följer aldrig med. Platserna gäller skärmbredden de gjordes på. För andra bredder räknas de om: 4 och 6
 * kolumner i proportion, bredare skärmar får korten i samma ordning och storlek på fler kolumner, telefonen får korten i läsordning (val._ordning) i sina vanliga mobilstorlekar.
 *
 * Utskick: "me" och "sync" talar om numret på den senaste utskickade layouten. Är det nyare än webbläsarens byts layouten en gång,
 * och det som fanns innan sparas i hub:layout:lage, så att ett ångrat utskick ger tillbaka var och ens egen.
 */
(function () {
  'use strict';

  var LAGE = 'hub:layout:lage', STANDARD = 'hub:layout:standard';
  // Bredare skärmar (8 till 16 kolumner) härleder kortmotorn själv ur den layout som finns
  var BREDDER = [1, 2, 4, 6];
  // Hubbens, Ekonomins och Experiments flikar: layouten sparas och byts för alla sidorna oavsett vilken man står på.
  // GK Admin har samma adress och egna flikar i samma localStorage, därför en lista och inte alla nycklar.
  var FLIKAR = ['now', 'el', 'elanalys', 'solceller', 'ekonomi', 'ekoanalys', 'smart', 'kameror', 'regler', 'recept', 'inkop', 'jessi', 'bujobok', 'bujo', 'experiment', 'launcher', 'fjarrhjalp', 'kontakter', 'samtalsappen', 'savidden', 'installningar',
    'eo', 'et', 'eb', 'ei', 'ek', 'es', 'ef', 'ey'];
  // Niklas grejer och Jessis grejer (Niklas 2026-12-29) är samma sidor, men var och en har sina egna kort: ett utskick rör dem aldrig
  var PERSONLIGA = ['jessi', 'bujobok', 'bujo'], JAG = 'hub:jag', UNDAN = 'hub:undan:';
  var api = null, haller = false;

  function json(k) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } }
  function kopia(o) { return JSON.parse(JSON.stringify(o)); }
  function agare() { return localStorage.getItem('hub:agare') === '1'; }
  function sidans() { var ut = {}; HubKort.sidans().forEach(function (x) { ut[x.vy] = x; }); return ut; }
  function flikar() { return FLIKAR.concat(Object.keys(sidans()).filter(function (vy) { return FLIKAR.indexOf(vy) < 0; })); }
  /** Localstorage-nycklarna som hör till en flik. */
  function nycklar(vy) {
    return Object.keys(localStorage).filter(function (k) {
      return k === 'hub:kortval:' + vy || k.indexOf('hub:kort2:' + vy + ':') === 0 || k.indexOf('hub:kort:' + vy + ':') === 0;
    });
  }

  /* ---------- Paketet ---------- */
  function paket() {
    var kol = HubKort.kol(), ut = { v: 1, kol: kol, val: {}, plats: {} }, har = sidans();
    if (!kol) throw new Error('Layouten gick inte att läsa, ladda om sidan');
    flikar().forEach(function (vy) {
      var nk = nycklar(vy), val = {}, g = json('hub:kortval:' + vy), fore = 'hub:kort2:' + vy, platser = {};
      nk.forEach(function (k) {
        var m = k.indexOf(fore + ':') === 0 && /^((?::\d+)?):(\d+)$/.exec(k.slice(fore.length));
        if (m && Number(m[2]) === kol && (!har[vy] || har[vy].lv === m[1])) platser[vy + m[1]] = json(k);
      });
      Object.keys(g).forEach(function (id) {
        if (id === '_sida') return;
        if (id[0] === '_') { val[id] = g[id]; return; }
        var c = {};
        ['rub', 'lay', 'bort'].forEach(function (f) { if (g[id][f]) c[f] = g[id][f]; });
        if (Object.keys(c).length) val[id] = c;
      });
      // Den breda skärmen har lagt ut fliken själv, ur en layout från en smalare: skicka med korten som de ligger
      if (kol > 6 && har[vy] && !platser[vy + har[vy].lv]) {
        var auto = HubKort.las(vy, kol);
        if (Object.keys(auto).length > 1) platser[vy + har[vy].lv] = auto;
      }
      if (!Object.keys(val).length && !Object.keys(platser).length) return;   // fliken är orörd
      var lagda = HubKort.utlagt(vy), s = platser[vy + (har[vy] ? har[vy].lv : '')];
      if (lagda) {
        // Bredden skrivs ut även för kort som har kvar sin vanliga, annars går den inte att räkna om till andra skärmar
        if (s) lagda.forEach(function (p) { if (p.w) (s[p.id] = s[p.id] || {}).w = p.w; });
      } else {
        s = platser[Object.keys(platser)[0]] || {};
        lagda = Object.keys(s).filter(function (id) { return s[id].x != null; }).sort(function (a, b) { return s[a].y - s[b].y || s[a].x - s[b].x; }).map(function (id) {
          var st = (g._staplar || []).filter(function (x) { return x.id === id; })[0];
          return { kort: st ? st.kort : [id] };
        });
      }
      val._ordning = lagda.reduce(function (l, p) { return l.concat(p.kort); }, []);
      ut.val[vy] = val;
      Object.keys(platser).forEach(function (k) { delete platser[k]._packa; ut.plats[k] = platser[k]; });
    });
    return ut;
  }

  /** Platserna från en skärm med `fran` kolumner till en med `till`. */
  function raknaOm(s, fran, till, staplar) {
    var ut = {};
    if (till <= 2 || fran <= 2) {
      // Till eller från en telefon: bara ordningen följer med. En stapel får hela telefonens bredd, så att alla kort i den går att läsa.
      staplar.forEach(function (st) {
        var h = (s[st.id] || {}).h;
        ut[st.id] = till <= 2 ? { w: till, h: h } : { h: h };
      });
      return ut;
    }
    return HubKort.raknaOm(s, fran, till);
  }

  /** Tar bort ett kort ur platserna. Korten till höger om det på samma höjd flyttar in i hålet, om de får plats. */
  function taBort(s, id) {
    var b = s[id];
    delete s[id];
    if (!b || b.x == null || !b.w) return;
    function hojd(c) { return typeof c.h === 'number' ? c.h : 4; }
    function krock(a, c) { return a.x < c.x + (c.w || 1) && c.x < a.x + (a.w || 1) && a.y < c.y + hojd(c) && c.y < a.y + hojd(a); }
    Object.keys(s).filter(function (x) {
      return s[x].x > b.x && s[x].y < b.y + hojd(b) && b.y < s[x].y + hojd(s[x]);
    }).sort(function (x, y) { return s[x].x - s[y].x; }).forEach(function (x) {
      var c = s[x], prov = { x: c.x - b.w, y: c.y, w: c.w, h: c.h };
      if (prov.x >= b.x && !Object.keys(s).some(function (y) { return y !== x && s[y].x != null && krock(prov, s[y]); })) c.x = prov.x;
    });
  }

  /** Byter ut layouten i den här webbläsaren mot paketet (lista: bara de flikarna). Flikar som inte finns i paketet blir som från början. */
  function anvand(l, lista) {
    var har = sidans();
    (lista || flikar()).forEach(function (vy) {
      var gammalt = json('hub:kortval:' + vy), val = kopia(l.val[vy] || {}), borta = {}, tappat = false;
      HubKort.rensaVal(vy);
      // Kort som den inloggade inte har något i eller inte får se tas bort, så att det inte blir hål efter dem
      if (har[vy] && !agare()) har[vy].agarkort.forEach(function (id) { borta[id] = true; tappat = true; (val[id] = val[id] || {}).bort = true; });
      if (val._gaster) val._gaster = val._gaster.filter(function (gid) {
        if (HubKort.far(gid.split('.')[0])) return true;
        borta[gid] = tappat = true;
        return false;
      });
      var platser = {};
      Object.keys(l.plats).forEach(function (k) { if (k.split(':')[0] === vy) platser[k] = kopia(l.plats[k]); });
      if (val._staplar) val._staplar = val._staplar.filter(function (st) {
        st.kort = st.kort.filter(function (id) { return !borta[id]; });
        if (st.kort.length > 1) return true;
        // Ett ensamt kort som blir kvar tar över stapelns plats
        Object.keys(platser).forEach(function (k) {
          var s = platser[k], c = s[st.id];
          if (c && st.kort.length) s[st.kort[0]] = { x: c.x, y: c.y, w: c.w, h: c.h };
          if (st.kort.length) delete s[st.id]; else taBort(s, st.id);
        });
        return false;
      });
      Object.keys(platser).forEach(function (k) {
        Object.keys(borta).forEach(function (id) { taBort(platser[k], id); });
        (l.kol > 6 ? [1, 2, l.kol] : BREDDER).forEach(function (kol) {
          var s = kol === l.kol ? platser[k] : raknaOm(platser[k], l.kol, kol, val._staplar || []);
          if (tappat && Object.keys(s).length) s._packa = true;
          if (Object.keys(s).length) localStorage.setItem('hub:kort2:' + k + ':' + kol, JSON.stringify(s));
        });
      });
      // Textstorleken är personlig
      Object.keys(gammalt).forEach(function (id) { if (id[0] !== '_' && gammalt[id].ts) (val[id] = val[id] || {}).ts = gammalt[id].ts; });
      if (gammalt._sida) {
        val._sida = gammalt._sida;
        (val._gaster || []).forEach(function (id) { val[id] = val[id] || {}; val[id].ts = val[id].ts || gammalt._sida; });
      }
      if (Object.keys(val).length) localStorage.setItem('hub:kortval:' + vy, JSON.stringify(val));
    });
  }

  /* ---------- Utskick från ägaren ---------- */
  function sparaStandard(l) { if (l) localStorage.setItem(STANDARD, JSON.stringify(l)); else localStorage.removeItem(STANDARD); }
  function allt() {
    var ut = {};
    flikar().forEach(function (vy) { nycklar(vy).forEach(function (k) { ut[k] = localStorage.getItem(k); }); });
    return ut;
  }
  function laggTillbaka(gamla, lista) {
    (lista || flikar()).forEach(function (vy) { HubKort.rensaVal(vy); });
    Object.keys(gamla).forEach(function (k) { if (!lista || lista.indexOf(k.split(':')[2]) >= 0) localStorage.setItem(k, gamla[k]); });
  }
  /** Flikarna som ett utskick byter. */
  function delade() { return flikar().filter(function (vy) { return PERSONLIGA.indexOf(vy) < 0; }); }

  /* ---------- Två som använder samma webbläsare ---------- */
  /** Byter den egna sidans kort och valen till utskrifterna när någon annan än sist har loggat in. Den andras läggs undan tills de loggar in igen. */
  function person(namn) {
    var fore = localStorage.getItem(JAG);
    if (fore === namn || document.documentElement.classList.contains('appvy')) return false;   // förhandsvisningen är ägarens
    localStorage.setItem(JAG, namn);
    if (!fore) return false;
    var undan = {}, mina = json(UNDAN + namn);
    Object.keys(localStorage).filter(function (k) { return /^hub:bujo(bok)?(:|$)/.test(k); }).concat(PERSONLIGA.reduce(function (l, vy) { return l.concat(nycklar(vy)); }, [])).forEach(function (k) {
      undan[k] = localStorage.getItem(k);
      localStorage.removeItem(k);
    });
    PERSONLIGA.forEach(function (vy) { HubKort.rensaVal(vy); });
    localStorage.removeItem(UNDAN + namn);
    try { localStorage.setItem(UNDAN + fore, JSON.stringify(undan)); } catch (e) {   // fullt lager: den egna bilden till utskrifterna är det enda stora
      delete undan['hub:bujo:bild'];
      try { localStorage.setItem(UNDAN + fore, JSON.stringify(undan)); } catch (e2) { console.warn(e2); }
    }
    Object.keys(mina).forEach(function (k) { try { localStorage.setItem(k, mina[k]); } catch (e) { console.warn(e); } });
    return true;
  }
  /** lv: numret på den utskickade layouten enligt servern (saknas i en äldre backend). */
  function kolla(lv, appLv) {
    if (window.HubAppen) { kollaAppen(appLv); return; }   // appen har egna kort, som inte ska bytas mot datorns (Niklas 2026-12-27)
    if (lv == null || haller || lv === (json(LAGE).lv || 0)) return;
    haller = true;
    api('layout', { gor: 'las' }).then(function (d) {
      var lage = json(LAGE), nu = lage.lv || 0;
      // Mitt i en flytt eller med en ruta öppen: nästa synk tar det
      if (d.lv === nu || document.querySelector('.kp-bg') || document.body.classList.contains('kort-drar')) return;
      var fore = lage.fore, gamla = allt(), nytt = { lv: d.lv };
      try {
        if (d.lv > nu) {
          nytt.fore = { lv: nu, nycklar: gamla };
          anvand(d.layout, delade());
        } else if (fore) {
          // Ångrat: tillbaka till det man hade, eller till förra utskicket om man aldrig hann få det
          if (fore.lv >= d.lv || !d.layout) laggTillbaka(fore.nycklar, delade()); else anvand(d.layout, delade());
        }
        sparaStandard(d.layout);
        localStorage.setItem(LAGE, JSON.stringify(nytt));
      } catch (e) { laggTillbaka(gamla); throw e; /* fullt lager: behåll det gamla */ }
      HubKort.omrita();
    }).catch(function (e) { console.warn(e); }).then(function () { haller = false; });
  }

  /* ---------- Androidappen: utskick från Mobilkontroll, Savidden-appen (Niklas 2026-12-29) ---------- */
  /** Korten och appens egna val (raden, startsidan, loggan, maskinerna) i ett paket. */
  function appPaket() { var l = paket(); l.app = window.HubAppen.val(); return l; }
  function appAnvand(l) {
    anvand(l, delade());
    window.HubAppen.sattVal(l.app || null);
    // Layouten har redan appens egna kort på sina platser: de ska inte läggas först igen (plats i appen.js)
    ['now', 'el', 'smart', 'kameror'].forEach(function (f) { localStorage.setItem('hub:app:egna:' + f, '1'); });
  }
  /* En ny installation får standarden, en gång. De andra byter när ägaren skickar ut, och får tillbaka sin egen om utskicket ångras.
     Förhandsvisningen är ägarens arbetsyta: den hämtar standarden när den är tom, men byts aldrig av ett utskick. */
  function kollaAppen(lv) {
    var ny = localStorage.getItem('hub:app:ny') === '1', nu = json(LAGE).lv || 0;
    if (lv == null || haller || !ny && (lv === nu || document.documentElement.classList.contains('appvy'))) return;
    haller = true;
    api('layout', { gor: 'appLas' }).then(function (d) {
      if (!ny && d.lv === nu || document.querySelector('.kp-bg') || document.body.classList.contains('kort-drar')) return;
      var fore = json(LAGE).fore, gamla = allt(), val = window.HubAppen.val(), nytt = { lv: d.lv };
      function tillbaka(g, v) { laggTillbaka(g, delade()); window.HubAppen.sattVal(v); }
      try {
        if (ny) { if (d.ny) appAnvand(d.ny); }
        else if (d.lv > nu) { nytt.fore = { lv: nu, nycklar: gamla, val: val }; appAnvand(d.layout); }
        else if (fore) { if (fore.lv >= d.lv || !d.layout) tillbaka(fore.nycklar, fore.val); else appAnvand(d.layout); }
        sparaStandard(d.ny || d.layout);
        localStorage.setItem(LAGE, JSON.stringify(nytt));
        localStorage.removeItem('hub:app:ny');
      } catch (e) { tillbaka(gamla, val); throw e; }
      HubKort.omrita();
    }).catch(function (e) { console.warn(e); }).then(function () { haller = false; });
  }

  /* ---------- Rutan ---------- */
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }
  function nar(iso) { return new Date(iso).toLocaleString('sv-SE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); }

  function oppna(vy) {
    var nod = el('div', 'kp-layout'), lage = null, not = '', fel = false, fraga = null, upptagen = false;
    function knapp(text, cls, fn) {
      var b = el('button', 'knapp' + (cls ? ' ' + cls : ''), text);
      b.type = 'button'; b.disabled = upptagen;
      b.addEventListener('click', fn);
      return b;
    }
    function gor(params, klart, efter) {
      upptagen = true; fel = false; not = 'Vänta…'; rita();
      Promise.resolve().then(function () { return api('layout', params()); }).then(function (d) {
        return efter(d);
      }).then(function () { not = klart; }).catch(function (e) {
        fel = true;
        not = /Okänd åtgärd/.test(e.message) ? 'Hubben håller på att uppdateras. Försök igen om en stund.' : e.message;
      }).then(function () { upptagen = false; fraga = null; rita(); });
    }
    function spara() {
      gor(function () { return { gor: 'spara', layout: paket() }; }, 'Layouten är sparad.', function (d) { lage = d; });
    }
    function hamta() {
      gor(function () { return { gor: 'min' }; }, 'Din sparade layout visas nu.', function (d) {
        if (!d.layout) throw new Error('Det finns ingen sparad layout');
        var gamla = allt();
        try { anvand(d.layout); } catch (e) { laggTillbaka(gamla); throw e; }
        HubKort.omrita();
      });
    }
    function skicka() {
      var l;
      gor(function () { l = paket(); return { gor: 'skickaUt', layout: l }; }, 'Utskickad. Alla får den när de öppnar hubben.', function (d) {
        lage = d;
        // Den här webbläsaren har den redan
        localStorage.setItem(LAGE, JSON.stringify({ lv: d.lv }));
        sparaStandard(l);
      });
    }
    function angra() {
      gor(function () { return { gor: 'angra' }; }, 'Utskicket är ångrat. Din egen layout är kvar.', function (d) {
        lage = d;
        // Den som skickade behåller sin. Har den här webbläsaren bytt på grund av utskicket får den tillbaka sin gamla.
        if (json(LAGE).fore) return;
        localStorage.setItem(LAGE, JSON.stringify({ lv: d.lv }));
        sparaStandard(null);
        if (d.lv) return api('layout', { gor: 'las' }).then(function (f) { sparaStandard(f.layout); });
      });
    }
    function rita() {
      var kids = [el('div', 'kp-del', 'Min layout'), el('p', 'dov small', 'Kortens plats, storlek, staplar och visning på alla flikar. Textstorlek och tema ingår inte.')];
      var rad = el('div', 'kp-knappar');
      if (fraga) {
        kids.push(el('p', null, fraga.text));
        rad.append(knapp(fraga.ja, 'prim', fraga.fn), knapp('Avbryt', '', function () { fraga = null; rita(); }));
      } else {
        rad.append(knapp('Spara min layout', 'prim', spara));
        if (lage && lage.sparad) rad.append(knapp('Byt till min sparade', '', function () {
          fraga = { text: 'Det du ser nu byts mot layouten du sparade ' + nar(lage.sparad) + '.', ja: 'Byt', fn: hamta }; not = ''; rita();
        }));
        if (agare()) {
          rad.append(knapp('Skicka ut som standard', '', function () {
            fraga = { text: 'Layouten du ser nu sparas och blir standard hos alla, även på dina andra enheter. Den ersätter det de har i dag en gång, sedan kan var och en ändra sin egen. Era egna sidor, Niklas grejer och Jessis grejer, ändras inte. Du kan ångra utskicket.' +
              (HubKort.kol() < 4 ? ' Du är på en smal skärm. Skicka hellre från datorn, annars följer bara kortens ordning med dit.' : ''), ja: 'Skicka ut till alla', fn: skicka };
            not = ''; rita();
          }));
          if (lage && lage.kanAngra) rad.append(knapp('Ångra utskicket', '', function () {
            fraga = { text: 'Alla får tillbaka den layout de hade före utskicket. Det de har ändrat sedan dess försvinner.', ja: 'Ångra utskicket', fn: angra }; not = ''; rita();
          }));
        }
      }
      kids.push(rad);
      var info = lage ? [lage.sparad ? 'Sparad ' + nar(lage.sparad) : 'Inte sparad än', agare() && lage.utskickad ? 'utskickad ' + nar(lage.utskickad) : ''].filter(Boolean).join(', ') + '.' : '';
      var p = el('p', 'small ' + (fel ? 'error' : 'dov'), [not, not === 'Vänta…' ? '' : info].filter(Boolean).join(' '));
      p.setAttribute('role', 'status');
      kids.push(p);
      nod.replaceChildren.apply(nod, kids);
    }
    rita();
    HubKort.laggTill(vy, { rubrik: 'Layout', nod: nod });
    api('layout', { gor: 'lage' }).then(function (d) { if (!lage) { lage = d; if (!fraga) rita(); } }).catch(function () { /* knapparna säger till */ });
  }

  window.HubLayout = {
    start: function (fn) {
      api = fn;
      // "Återställ flikens layout" går till den utskickade standarden när det finns en
      HubKort.standardlayout(function (vy) { var l = json(STANDARD); if (l.val && PERSONLIGA.indexOf(vy) < 0) anvand(l, [vy]); });
    },
    oppna: oppna, kolla: kolla, person: person, appPaket: appPaket
  };
})();
