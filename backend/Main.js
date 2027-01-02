/**
 * Savidden Hub backend. Ett JSON-API som läser data. Ägaren kan dessutom ändra användare och nycklar (Admin.js).
 *
 * Säkerhetsprinciper:
 *  - Varje anrop utom "login" och "summary" kräver en giltig enhetsnyckel (se Auth.js).
 *  - "summary" kräver FEED_KEY och returnerar bara en liten sammanfattning.
 *  - En enhets egen nyckel (Mobil.js) gäller i stället för FEED_KEY, men bara för de delar ägaren valt till enheten.
 *  - "jobb" kräver FEED_KEY och skriver bara rader i arket "Att göra – jobb" (Jobb.js).
 *  - "overtid" kräver FEED_KEY och skriver bara rader i fliken "Övertid – jobb" i samma ark (Jobb.js).
 *  - "recept" kräver FEED_KEY och läser/skriver bara arket "Recept" (Recept.js). FEED_RECEPT=0 stänger av.
 *  - "kamera" kräver FEED_KEY och ger bara en tillfällig videoadress för ikryssade kameror. FEED_KAMERA=0 stänger av.
 *  - "luftHistorik" kräver FEED_KEY och läser bara Airthings-historik (Airthings.js, cachad). Bara läsning.
 *  - "pollen" med FEED_KEY läser bara pollenprognosen (Pollen.js, cachad). Bara läsning.
 *  - "delat" kräver FEED_KEY och svarar bara med vilka delade listor som ändrats (Delat.js).
 *  - "lappar" kräver FEED_KEY och läser/skriver bara lapparna mellan Niklas och Jessi (Lappar.js).
 *  - "bujowidget" kräver FEED_KEY och dessutom widgetens egen nyckel till en enda bok (Bujon.js).
 *  - "kalenderDela" kräver FEED_KEY och skriver bara kalendern som en telefon delar med de andra (Kalender.js).
 *  - "nyhetLast" kräver FEED_KEY och läser/skriver bara vilka nyheter Niklas eller Jessi har läst (Nyheter.js).
 *  - "missade" kräver FEED_KEY och läser/skriver bara Niklas missade samtal, utan nummer (Missade.js).
 *  - "inkop" kräver FEED_KEY och läser/skriver bara den gemensamma inköpslistan (Inkop.js).
 *  - "styr" kräver FEED_KEY och styr bara Nedis-enheter som ägaren kryssat i (Nedis.js, feedStyr_). FEED_STYR=0 stänger av.
 *  - "fjarrhjalp" är hjälpappens brevlåda (Fjarrhjalp.js). Uppdragen signeras i ägarens webbläsare, inte här.
 *  - "datorvakt" är vakten på byggdatorn (Dator.js). Egen hemlighet, kan inte beställa något.
 *  - "ronnyrapport" får hubben att läsa Ronnys felrapporter ur hans ark (Felrapport.js). Öppen, men tar inte emot eller lämnar ut något.
 *  - Automationsregler (Regler.js) styr bara via nedisSet_; att stänga av en stickpropp kräver ägarens kryss per regel.
 *  - "hubbKontakter" (Kontakter.js) ändrar bara ägarens egna Google-kontakter, och bara ägaren kommer åt den. Har ingen feednyckel.
 *  - "kontaktListor" kräver FEED_KEY och läser/skriver bara vilka av Googles kontakt-id som ligger i Niklas listor (Kontakter.js).
 *  - Endast åtgärderna i OWNER_ACTIONS_ finns. Inget styr Victron eller Tibber.
 *  - Interna funktioner slutar på "_" så att de inte kan köras som publika funktioner.
 */

var OWNER_ACTIONS_ = Object.freeze({
  me: function (params, session) {
    return { user: session.user, device: session.device, owner: session.user === hubOwner_(), kameror: farSeKameror_(session), settings: clientSettings_(), layout: layoutLv_(), appLayout: appLayoutLv_(), tema: temaFor_(session) };
  },
  logout: function (params, session, req) { return logout_(req.token); },
  now: function () { return apiNow_(); },
  // layout: numret på den layout ägaren senast skickat ut (Layout.js), så att en öppen sida märker ett nytt utskick
  sync: function (params, session) { var r = apiSync_(params); r.layout = layoutLv_(); r.appLayout = appLayoutLv_(); r.tema = temaFor_(session); return r; },
  layout: function (params, session) { return apiLayout_(params, session); },
  archive: function (params) { return apiArchive_(params); },
  archiveIndex: function () { return apiArchiveIndex_(); },
  vrmCodes: function () { return vrmCodes_(); },
  // Sidan Solceller (Vrm.js, Niklas 2027-01-01): läget för varje enhet i solcellsinstallationen. Bara läsning.
  solNu: function () { return apiSolNu_(); },
  solDag: function () { return apiSolDag_(); },
  // Elen in från nätet (Elnat.js, Niklas 2027-01-01): spänning och frekvens vid solcellsinstallationen. Bara läsning.
  elnat: function (params) { return apiElnat_(params); },
  status: function () { return apiStatus_(); },
  // Översikten (Niklas 2026-12-17): Ronnys dag och månadens budget i ett anrop. Bara läsning; Ronnys data bara för ägaren.
  oversikt: function (params, session) { return apiOversikt_(session); },
  // Kortet AI-reflektioner (Reflektion.js, Niklas 2026-12-27). Bara ägaren, bara läsning.
  reflektion: function (params, session) { return apiReflektion_(session); },
  // Ett quiz, bildspel, minne eller veckans fråga från familjen till Ronny (Ronny.js). Bara läsning, bara ägaren.
  ronnyInnehall: function (params, session) { return apiRonnyInnehall_(session, params); },
  // Bygg APK till GK Launcher (bara ägaren, se Launcher.js). Styr ingen enhet.
  launcherBuildStatus: function (params, session) { return apiLauncherBuildStatus_(session); },
  launcherBygge: function (params, session) { return apiLauncherBygge_(session); },
  // Stäng av byggdatorn (Dator.js, Niklas 2026-12-30). Bara ägaren. Hubben lämnar bara en beställning som datorn själv hämtar.
  datorAv: function (params, session) { return apiDatorAv_(session, params); },
  launcherBuild: function (params, session) { return apiLauncherBuild_(session); },
  launcherPair: function (params, session) { return apiLauncherPair_(session, params); },
  // Mobilkontroll (Niklas 2026-12-25): uppdateringar, kopior och nya telefoner (Mobil.js). Bara ägaren.
  mobil: function (params, session) { return apiMobil_(session, params); },
  // Fjärrhjälp till Ronnys platta och kopior av Ronnys data (Fjarrhjalp.js, Niklas 2026-12-26). Bara ägaren.
  hjalpAgare: function (params, session) { return apiHjalp_(session, params); },
  // Avdelningen Ekonomi (Ekonomi.js, EkoData.js). Alla inloggade ser allt; flytt och kontroll bara ägaren.
  ekoStart: function (params, session) { return ekoStart_(session); },
  ekoTransaktioner: function (params) { return ekoTransaktioner_(params); },
  ekoKonton: function (params) { return ekoKonton_(params); },
  ekoSparande: function (params) { return ekoSparande_(params); },
  ekoSparaSaldo: function (params) { return ekoSparaSaldo_(params); },
  ekoInstallningar: function () { return ekoInstallningar_(); },
  ekoSparaInst: function (params) { return ekoSparaInst_(params); },
  ekoForetagSpara: function (params) { return ekoForetagSpara_(params); },
  ekoForetagTaBort: function (params) { return ekoForetagTaBort_(params); },
  ekoFakturaStatus: function (params) { return ekoFakturaStatus_(params); },
  ekoForetagFlytta: function (params) { return ekoForetagFlytta_(params); },
  ekoElrakning: function () { var e = elRakningOversikt_(); return e.rakning ? { manad: e.manad, kr: e.rakning.kr } : null; },
  ekoSkatt: function (params) { return ekoSkatt_(params); },
  ekoForetag: function () { return ekoForetag_(); },
  ekoBudget: function (params) { return ekoBudget_(params); },
  ekoImport: function (params, session) { return ekoImportHand_(params, session); },
  // Importloggen (Niklas 2026-12-27). kor: true läser in nya kontoutdrag från mejlen direkt (EkoMejl.js).
  ekoImportlogg: function (params) { return ekoImportlogg_(params); },
  ekoImportFel: function (params, session) { return ekoImportFel_(params, session); },
  ekoSparaEgen: function (params) { return ekoSparaEgen_(params); },
  ekoTestaRegel: function (params) { return ekoTestaRegel_(params); },
  ekoSkapaRegel: function (params) { return ekoSkapaRegel_(params); },
  ekoRegler: function () { return ekoRegler_(); },
  ekoSparaRegler: function (params) { return ekoSparaRegler_(params); },
  ekoBudgetInst: function () { return ekoBudgetInst_(); },
  ekoSparaBudget: function (params) { return ekoSparaBudget_(params); },
  ekoKontroll: function (params, session) { return ekoKontroll_(session); },
  // Inställningar: användare och nycklar (bara ägaren, se Admin.js)
  adminOverview: function (params, session) { return apiAdminOverview_(session); },
  adminSetUser: function (params, session) { return apiAdminSetUser_(session, params); },
  adminDeleteUser: function (params, session) { return apiAdminDeleteUser_(session, params); },
  adminLogoutUser: function (params, session) { return apiAdminLogoutUser_(session, params); },
  adminSetKey: function (params, session) { return apiAdminSetKey_(session, params); },
  adminSetSetting: function (params, session) { return apiAdminSetSetting_(session, params); },
  adminLog: function (params, session) { return apiAdminLog_(session); },
  // Nedis/Smart Life (Nedis.js). Styrning bara av enheter i NEDIS_TILLATNA.
  // Alla inloggade får se enheterna (Niklas 2026-12-18); styrning, kameror och inställningar är bara för ägaren
  nedisDevices: function (params, session) { return reglerMarkera_(nedisDevices_().slice()); },
  nedisSet: function (params, session) { requireOwner_(session); return nedisSet_(params); },
  nedisTillatna: function (params, session) { requireOwner_(session); return nedisTillatna_(); },
  nedisSattDolda: function (params, session) { requireOwner_(session); return nedisSattDolda_(params, session); },
  nedisSattTillatna: function (params, session) { requireOwner_(session); return nedisSattTillatna_(params, session); },
  nedisLoginStart: function (params, session) { requireOwner_(session); return nedisLoginStart_(params.userCode); },
  nedisLoginCheck: function (params, session) { requireOwner_(session); return nedisLoginCheck_(); },
  nedisKameraStream: function (params, session) { requireKameror_(session); return nedisKameraStream_(params, session); },
  kameraBild: function (params, session) { requireKameror_(session); return apiKameraBild_(params); },
  // Kameror från andra ställen (Kamerabild.js, Niklas 2026-12-25): bara namn och bildadress. Alla inloggade ser, ägaren ändrar.
  webbkameror: function () { return apiWebbkameror_(); },
  sattWebbkameror: function (params, session) { return apiSattWebbkameror_(params, session); },
  nedisSattKameror: function (params, session) { requireOwner_(session); return nedisSattKameror_(params, session); },
  // Airthings (Airthings.js, Niklas 2026-12-20): senaste luftvärdena. Bara läsning, alla inloggade.
  airthings: function () { return apiAirthings_(); },
  airthingsHistorik: function (params) { return apiAirthingsHistorik_(params); },
  // Google Home-högtalarna (Hogtalare.js, Niklas 2027-01-01). Alla inloggade ser dem, bara ägaren ändrar volym och pausar.
  hogtalare: function (params, session) { return apiHogtalare_(params, session); },
  // Kortet Favoriter i Smarta hem (Favoriter.js, Niklas 2027-01-02): vilka enheter var och en valt. Bara den egna listan, styr ingenting.
  smartFavoriter: function (params, session) { return apiSmartFavoriter_(params, session); },
  // Telefonappen Samtals inställningar (Samtalval.js, Niklas 2027-01-01). Bara ägaren.
  samtalval: function (params, session) { return apiSamtalval_(params, session); },
  // Nyhetskortet (Nyheter.js, Niklas 2026-12-20): SVT Nyheter och Norrtelje Tidning. Bara läsning, alla inloggade.
  nyheter: function () { return nyheter_(); },
  // Avdelningen Experiment (Niklas 2026-12-27): öppna data, en åtgärd per källa så att korten kan flyttas var för sig.
  // Trafik.js, Kris.js, Solprognos.js, Pollen.js och Polisen.js. Bara läsning, och bara ägaren tills ett kort flyttas ut till hubben.
  trafik: function (params, session) { requireOwner_(session); return apiTrafik_(); },
  kris: function (params, session) { requireOwner_(session); return apiKris_(); },
  solprognos: function (params, session) { requireOwner_(session); return apiSolprognos_(); },
  pollen: function (params, session) { requireOwner_(session); return apiPollen_(); },
  polisen: function (params, session) { requireOwner_(session); return apiPolisen_(); },
  // Vädret hemma till fliken Annat i Androidappen (Vader.js, Niklas 2026-12-27). Bara läsning, alla inloggade.
  vader: function () { return apiVader_(); },
  varningar: function () { return apiVarningar_(); },
  // Notiserna och rutan i Androidappen (Savidden.js, Niklas 2026-12-27). Bara läsning, alla inloggade. Felrapporterna följer bara med till ägaren.
  appnotis: function (params, session) { return apiAppnotis_(session); },
  // Brandlarmet i Androidappen (Brand.js, Niklas 2026-12-27): telefonen anmäler sig, eller beställer ett prov till sig själv. Alla inloggade.
  brand: function (params, session) { return apiBrand_(params, session); },
  // Recept (Niklas 2026-12-19): fliken Recept, samma ark och åtgärder som launcherns receptkort (Recept.js). Alla inloggade.
  recept: function (params, session) { return feedRecept_(params); },
  // Inköpslistan (Inkop.js, Niklas 2026-12-29): samma lista som launcherns widget. Alla inloggade. Alla enheter väcks, ingen av dem gjorde ändringen.
  inkop: function (params, session) { return feedInkop_(params, ''); },
  // Lapparna mellan Niklas och Jessi (Lappar.js, Niklas 2026-12-29) på Översikten. Heter inte "lappar": det är launcherns namn och kräver feednyckel.
  hubbLappar: function (params, session) { return apiHubbLappar_(params, session); },
  // Temat följer kontot (Tema.js, Niklas 2026-12-30). Alla inloggade, var och en bara sitt eget.
  hubbTema: function (params, session) { return apiHubbTema_(params, session); },
  // Födelsedagarna i utskrifterna på Jessis grejer (Dagar.js, Niklas 2026-12-29). Alla inloggade.
  hubbDagar: function (params, session) { return apiHubbDagar_(params, session); },
  // Kortet Dagen på Jessis grejer (Dagen.js, Niklas 2026-12-29): kalendern i dag och i morgon. Bara läsning, bara Niklas och Jessi.
  hubbDagen: function (params, session) { return apiHubbDagen_(session); },
  // Kortet Din dag på Översikt (Dagen.js, Niklas 2026-12-31): kalendern med restider, var och en sin egen. gor 'val' sparar egna restider och arbetstid.
  dinDag: function (params, session) { return apiDinDag_(params, session); },
  // Den interaktiva bujon (Bujon.js, Niklas 2026-12-29): var och en ser och ändrar bara sin egen bok.
  hubbBujo: function (params, session) { return apiHubbBujo_(params, session); },
  hubbBujoWidget: function (params, session) { return apiHubbBujoWidget_(params, session); },
  // Ägarens Google-kontakter (Kontakter.js, Niklas 2027-01-01): bara ägaren.
  hubbKontakter: function (params, session) { return apiHubbKontakter_(params, session); },
  // Automation (Regler.js, Niklas 2026-12-18): bara ägaren. Reglerna styr bara via nedisSet_ (ikryssade enheter).
  reglerLista: function (params, session) { requireOwner_(session); return reglerLista_(); },
  reglerSpara: function (params, session) { requireOwner_(session); return reglerSpara_(params, session); },
  reglerTesta: function (params, session) { requireOwner_(session); return reglerTesta_(params, session); },
  reglerSparaGrupper: function (params, session) { requireOwner_(session); return reglerSparaGrupper_(params, session); }
});

function doGet() {
  // Hälsokontroll. Avslöjar inga data.
  return json_({ ok: true, service: 'savidden-hub' });
}

function doPost(e) {
  try {
    var body = (e && e.postData && e.postData.contents) || '';
    // Bara import av kontoutdrag och reglerlistan får skicka mer (en hel fil med rader)
    if (body.length > 10000 && !(body.length <= 1500000 && /^\{"action":"eko(Import|SparaRegler|SparaBudget|SparaInst|ForetagSpara|ForetagFlytta)"/.test(body)) &&
      // 40 övertidspass med text i samma anrop (telefonens kö) blir mer än 10 000 tecken
      !(body.length <= 60000 && /^\{"action":"overtid"/.test(body)) &&
      // Hela hubbens layout, alla flikar (Layout.js)
      !(body.length <= 210000 && /^\{"action":"layout"/.test(body)) &&
      // En kontakt med långa anteckningar (Kontakter.js)
      !(body.length <= 60000 && /^\{"action":"hubbKontakter"/.test(body)) &&
      // Alla listor första gången telefonen skickar dem
      !(body.length <= 250000 && /^\{"action":"kontaktListor"/.test(body)) &&
      !(body.length <= 450000 && /^\{"action":"kameraBildUpp"/.test(body)) &&
      // Hjälpappens svar kan vara en skärmbild eller en logg
      !(body.length <= 700000 && /^\{"action":"fjarrhjalp"/.test(body))) throw httpError_(413, 'För stort anrop');
    var req = body ? JSON.parse(body) : {};
    var action = String(req.action || '');

    if (action === 'login') {
      return json_({ ok: true, data: login_(req.username, req.password, req.device) });
    }
    if (action === 'summary') {
      var enhet = requireFeedKey_(req.feedKey);
      // En enhet med egen nyckel har ett eget tak, så att en kompis telefon inte äter upp familjens.
      if (enhet) feedRateLimit_('e:' + enhet.hash.slice(0, 12), feedMaxPerHour_()); else feedRateLimit_();
      return json_({ ok: true, data: feedSummary_(req.params, enhet && enhet.delar) });
    }
    if (action === 'parkoppla') {
      // Ny telefon utan nyckel anmäler sig till Mobilkontroll (Mobil.js). Får inget tillbaka förrän ägaren godkänt den.
      feedRateLimit_('parkoppla', 900);
      return json_({ ok: true, data: feedParkoppla_(req) });
    }
    if (action === 'ronnykoppling') {
      // Ronnys backend frågar om plattans kod är godkänd i Mobilkontroll (Mobil.js). Svarar bara ja eller nej.
      feedRateLimit_('ronnykoppling', 200);
      return json_({ ok: true, data: feedRonnyKoppling_(req) });
    }
    if (action === 'ronnypin') {
      // Ronnys backend frågar om det var hubben som bad om PIN-koden (Fjarrhjalp.js). Svarar bara ja eller nej.
      feedRateLimit_('ronnypin', 200);
      return json_({ ok: true, data: feedRonnyPin_(req) });
    }
    if (action === 'fjarrhjalp') {
      // Hjälpappen på Ronnys platta (Fjarrhjalp.js). Får inget förrän ägaren godkänt enheten, och uppdragen är signerade.
      return json_({ ok: true, data: fjarrhjalp_(req) });
    }
    if (action === 'datorvakt') {
      // Vakten på byggdatorn (Dator.js, Niklas 2026-12-30) med sin egen hemlighet. Läser bara den beställda nedstängningen och berättar läget.
      return json_({ ok: true, data: feedDatorvakt_(req) });
    }
    if (action === 'ronnyrapport') {
      // Ronnyhub säger till att Ronny rapporterat ett fel (Felrapport.js). Tar inte emot något innehåll.
      return json_({ ok: true, data: rapportVack_() });
    }
    if (action === 'jobb') {
      // Jobbposter från launcherns att göra-lista till arket "Att göra – jobb" (Jobb.js). Skriver bara där.
      requireFeedKey_(req.feedKey, 'jobb');
      feedRateLimit_();
      return json_({ ok: true, data: feedJobb_(req.params) });
    }
    if (action === 'overtid') {
      // Egen övertid från launchern till fliken "Övertid – jobb" (Jobb.js). Skriver bara där. Eget tak, så att
      // flödets uppdateringar inte äter upp det.
      requireFeedKey_(req.feedKey, 'jobb');
      feedRateLimit_('overtid', 60);
      return json_({ ok: true, data: feedOvertid_(req.params) });
    }
    if (action === 'recept' && req.feedKey) {
      // Launcherns receptwidget (Niklas 2026-12-18): sparade recept i arket "Recept" (Recept.js).
      // Bara med feednyckel: webbens flik Recept skickar enhetsnyckeln och går via OWNER_ACTIONS_.recept nedan.
      // (Utan villkoret fick webben 401 "Fel nyckel" här och loggades ut direkt efter inloggningen.)
      requireFeedKey_(req.feedKey, 'recept');
      // Eget tak för recepten (inte flödets 60/h): 300 anrop i timmen, varav sökningar högst 60 (de hämtar många sidor).
      feedRateLimit_('recept', 300);
      if (req.params && req.params.op === 'sok') feedRateLimit_('receptsok', 60);
      if ((prop_('FEED_RECEPT') || '1') !== '1') throw httpError_(403, 'Recept i launchern är avstängda (FEED_RECEPT)');
      return json_({ ok: true, data: feedRecept_(req.params) });
    }

    if (action === 'paket') {
      // Launcherns paketkort (Niklas 2026-12-20): spårningsnummer för hand och dölja paket (Paket.js).
      requireFeedKey_(req.feedKey, 'paket');
      feedRateLimit_('paket', 120);
      return json_({ ok: true, data: feedPaketAndra_(req.params) });
    }
    if (action === 'luftHistorik') {
      // Launcherns historikkort för luften (Niklas 2026-12-20): samma cachade Airthings-historik som webben. Bara läsning.
      requireFeedKey_(req.feedKey, 'luft');
      feedRateLimit_('luft', 120);
      return json_({ ok: true, data: apiAirthingsHistorik_(req.params) });
    }
    if (action === 'pollen' && req.feedKey) {
      // Launcherns väderprognos (Niklas 2026-12-27): samma cachade pollenprognos som avdelningen Experiment (Pollen.js). Bara läsning.
      // Bara med feednyckel: webben går via OWNER_ACTIONS_.pollen nedan. Hemortens läge skickas aldrig med, bara mätstationens namn.
      requireFeedKey_(req.feedKey);
      feedRateLimit_('pollen', 120);
      return json_({ ok: true, data: apiPollen_() });
    }
    if (action === 'kameraBildUpp') {
      // Plattans förhandsbilder för kamerorna (Kamerabild.js). Skriver bara data/kameror/<id>.b64.
      requireFeedKey_(req.feedKey, 'kameror');
      feedRateLimit_('kamerabild', 120);
      return json_({ ok: true, data: feedKameraBildUpp_(req.params) });
    }
    if (action === 'kamera') {
      // Launcherns kamerawidget: tillfällig videoadress för en ikryssad kamera (Nedis.js, feedKamera_).
      requireFeedKey_(req.feedKey, 'kameror');
      return json_({ ok: true, data: feedKamera_(req.params) });
    }
    if (action === 'enheter') {
      // Launcherns widget Enheter (Enheter.js). Bara en enhet där delen är ikryssad. Bara läsning.
      var fragar = requireFeedKey_(req.feedKey, 'enheter');
      feedRateLimit_('enheter:' + fragar.hash.slice(0, 12), 120);
      return json_({ ok: true, data: feedEnheterStatus_(fragar.id) });
    }
    if (action === 'delat') {
      // Vad som är nytt bland det familjens launchers delar, och anmälan till push (Delat.js). Bara nummer, inget innehåll.
      var delare = requireFeedKey_(req.feedKey);
      feedRateLimit_('delat', 3000);
      return json_({ ok: true, data: feedDelat_(req.params, delare) });
    }
    if (action === 'lappar') {
      // Lappar till varandra (Lappar.js, Niklas 2026-12-29). Läser och skriver bara data/delat/lappar.json.
      var lappar = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('lappar', 600);
      return json_({ ok: true, data: feedLappar_(req.params, lappar) });
    }
    if (action === 'tema') {
      // Temat följer kontot (Tema.js, Niklas 2026-12-30). Skriver bara data/delat/tema.json. Delen lappar = familjens egna enheter.
      var temat = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('tema', 300);
      return json_({ ok: true, data: feedTema_(req.params, temat) });
    }
    if (action === 'favoriter') {
      // Favoriterna i Smarta hem, och högtalarna bland dem (Favoriter.js, Niklas 2027-01-02). Skriver data/delat/favoriter.json, och hogtalare.json från ägarens enheter.
      var valjer = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('favoriter', 600);
      return json_({ ok: true, data: feedFavoriter_(req.params, valjer) });
    }
    if (action === 'nyhetLast') {
      // Lästa nyheter följer personen mellan enheterna (Nyheter.js, Niklas 2027-01-01). Skriver bara data/delat/last<person>.json.
      var laser = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('nyhetlast', 600);
      return json_({ ok: true, data: feedNyhetLast_(req.params, laser) });
    }
    if (action === 'missade') {
      // Niklas missade samtal till hans konto på plattan (Missade.js, Niklas 2027-01-01). Namn, kategori och tid, aldrig numret.
      var ringd = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('missade', 300);
      return json_({ ok: true, data: feedMissade_(req.params, ringd) });
    }
    if (action === 'kontaktListor') {
      // Niklas kontaktlistor i appen Samtal, genom launchern (Kontakter.js, Niklas 2027-01-01). Bara listornas namn och Googles id, aldrig namn eller nummer.
      var listor = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('kontaktlistor', 300);
      return json_({ ok: true, data: feedKontaktListor_(req.params, listor) });
    }
    if (action === 'musik') {
      // Telefonen styr plattans musik direkt över wifi (Musik.js, Niklas 2026-12-31). Här byts bara adress och nyckel. Delen lappar = familjens egna enheter.
      var spelare = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('musik', 300);
      return json_({ ok: true, data: feedMusik_(req.params, spelare) });
    }
    if (action === 'hogtalare' && req.feedKey) {
      // Plattan lämnar högtalarnas läge och hämtar det som ska ändras (Hogtalare.js, Niklas 2027-01-01). Hubbens sida går via OWNER_ACTIONS_.hogtalare nedan.
      requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('hogtalare', 600);
      return json_({ ok: true, data: feedHogtalare_(req.params) });
    }
    if (action === 'samtalval' && req.feedKey) {
      // Launchern bär inställningarna mellan hubben och Samtal (Samtalval.js, Niklas 2027-01-01). Hubbens sida går via OWNER_ACTIONS_.samtalval nedan.
      var ringer = requireFeedKey_(req.feedKey, 'lappar');
      feedRateLimit_('samtalval', 300);
      return json_({ ok: true, data: feedSamtalval_(req.params, ringer) });
    }
    if (action === 'kalenderDela') {
      // Jessis jobbkalender och Niklas egna kalendrar från hans telefon (Kalender.js, Niklas 2026-12-30 och 31). Skriver bara data/delat/kalender.json och kalenderegna.json.
      var delarKal = requireFeedKey_(req.feedKey, 'kalender');
      feedRateLimit_('kalenderdela', 120);
      return json_({ ok: true, data: feedKalenderDela_(req.params, delarKal) });
    }
    if (action === 'bujowidget') {
      // Launcherns widget Bujjo (Bujon.js, Niklas 2026-12-29). Enhetens nyckel räcker inte: widgeten har en egen nyckel till en enda bok.
      requireFeedKey_(req.feedKey);
      return json_({ ok: true, data: feedBujo_(req.params) });
    }
    if (action === 'inkop' && req.feedKey) {
      // Den gemensamma inköpslistan (Niklas 2026-12-29, Inkop.js). Hubbens sida går via OWNER_ACTIONS_.inkop nedan. Skriver bara data/delat/inkop.json. Enheterna frågar ofta medan listan
      // syns, men får nästan alltid bara veta att inget är nytt. Eget tak per enhet, de äldre med gemensam nyckel delar ett.
      var handlar = requireFeedKey_(req.feedKey, 'inkop');
      feedRateLimit_('inkop:' + (handlar ? handlar.hash.slice(0, 12) : 'alla'), handlar ? 1200 : 3000);
      return json_({ ok: true, data: feedInkop_(req.params, handlar ? handlar.id : String(req.params && req.params.enhet || '')) });
    }
    if (action === 'styr') {
      // Launcherns Styrning-widget (Niklas 2026-12-18): samma regler som nedisSet, bara ikryssade enheter.
      requireFeedKey_(req.feedKey, 'hemmet');
      return json_({ ok: true, data: feedStyr_(req.params) });
    }

    var session = verifySession_(req.token);
    if (!Object.prototype.hasOwnProperty.call(OWNER_ACTIONS_, action)) {
      throw httpError_(400, 'Okänd åtgärd');
    }
    var data = OWNER_ACTIONS_[action](req.params || {}, session, req);
    return json_({ ok: true, data: data });
  } catch (err) {
    var status = err.status || 500;
    if (status >= 500) console.error(err && err.stack ? err.stack : err);
    return json_({ ok: false, status: status, error: status >= 500 && !err.status ? 'Internt fel' : err.message });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
