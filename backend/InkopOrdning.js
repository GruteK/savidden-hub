/**
 * Inköpslistan i butikens ordning (Niklas 2027-01-02: "automatiskt lägga innehållet i rättordning (enligt hur affären har det placerat)").
 * Varje vara får en avdelning och listan sorteras efter den valda butiken redan i svaret (inkopSvar_ i Inkop.js), så att launcherns widget,
 * hubben och appen visar samma ordning utan att kunna något om den. Redigeraren är kortet Butikens ordning (web/inkop.js).
 *
 * Ändringar i "andra", utöver dem i Inkop.js. Alla tål att skickas igen:
 *   { gor: 'avd', t, a }              varan t hör till avdelningen a. Gäller från och med nu, oavsett mängd ("2 l mjölk" = "Mjölk").
 *   { gor: 'butik', id, n, o }        ny eller ändrad butik: namn och avdelningarnas id i den ordning man går
 *   { gor: 'butikbort', id }          den sista butiken går inte att ta bort
 *   { gor: 'valj', id }               butiken listan sorteras efter, samma för alla
 *   { gor: 'avdelning', id, n }       ny avdelning eller nytt namn
 *   { gor: 'avdelningbort', id }      dess varor hamnar i Övrigt
 *
 * I inkop.json: butiker [{ id, n, o }], butik (vald), avdNamn [[id, namn]] (nya och omdöpta), avdBort [id], varor [[vara, avdelning]].
 * Avdelningarna är desamma i alla butiker, bara ordningen skiljer. Inget av det finns förrän någon ändrat något.
 */
var INKOP_BUTIKER_ = 12, INKOP_AVD_MAX_ = 60, INKOP_VAROR_ = 600, INKOP_OVRIGT_ = 'ovrigt';

/** Avdelningarna från början, i en vanlig butiks ordning: id, namn, ord. Ett ord träffar även böjt och sist eller först i ett sammansatt ord. */
var INKOP_AVD_ = Object.freeze([
  ['frukt', 'Frukt och grönt', 'frukt,grönsak,äpple,äpplen,päron,banan,apelsin,clementin,klementin,mandarin,satsuma,citron,lime,grapefrukt,vindruv,druv,melon,mango,ananas,kiwi,avokado,persika,persikor,nektarin,plommon,granatäpple,fikon,jordgubb,hallon,blåbär,björnbär,tomat,gurka,gurkor,sallad,isberg,ruccola,rucola,spenat,babyspenat,mangold,grönkål,vitkål,rödkål,blomkål,brysselkål,kål,broccoli,lök,vitlök,purjolök,purjo,salladslök,schalottenlök,potatis,sötpotatis,morot,morötter,palsternack,rotselleri,selleri,kålrot,rödbet,rotfrukt,rädis,paprika,paprikor,chili,jalapeno,zucchini,squash,aubergine,pumpa,pumpor,svamp,champinjon,kantarell,sparris,haricots verts,sockerärt,majskolv,fänkål,ingefära,gurkmeja,basilika,persilja,dill,koriander,mynta,timjan,rosmarin,gräslök,oregano,salvia,dragon,örter,groddar,rabarber,pak choi,edamame,blommor,tulpan'],
  ['brod', 'Bröd', 'bröd,limpa,limpor,fralla,frallor,baguett,ciabatta,toast,rostbröd,pitabröd,pita,bagel,bagels,bull,kanelbull,croissant,kaka,kakor,tårta,tårtor,muffin,muffins,wienerbröd,tunnbröd,polarbröd,levain,focaccia,semla,semlor,lussekatt'],
  ['kott', 'Kött och fågel', 'kött,köttfärs,nötfärs,blandfärs,fläskfärs,kycklingfärs,färs,kyckling,kycklingfilé,kycklinglår,kalkon,anka,biff,entrecote,entrecôte,oxfilé,ryggbiff,fläsk,fläskfilé,fläskkarré,karré,kotlett,högrev,grytbit,stek,rostbiff,lamm,revben,revbensspjäll,nötkött,älg,vilt,hamburgare,burgare,kassler,pulled pork'],
  ['chark', 'Chark och pålägg', 'korv,falukorv,prinskorv,grillkorv,chorizo,salami,skinka,skinkor,bacon,sidfläsk,pålägg,leverpastej,pastej,paté,prosciutto,pancetta,pepperoni,köttbull,medvurst,salsiccia,rökt kalkon,julskinka,sylta,isterband,bresaola'],
  ['fisk', 'Fisk och skaldjur', 'fisk,lax,laxfilé,torsk,torskfilé,sej,kolja,rödspätta,makrill,strömming,böckling,räkor,räka,kräftor,krabba,mussla,musslor,skaldjur,bläckfisk,röding,rom,löjrom,stenbitsrom,sill,matjessill,ansjovis,kaviar,gravlax,crabsticks,surimi'],
  ['ost', 'Ost', 'ost,hushållsost,västerbotten,västerbottensost,parmesan,parmesanost,mozzarella,fetaost,feta,halloumi,cheddar,brie,camembert,gorgonzola,ädelost,getost,cream cheese,färskost,philadelphia,riven ost,herrgård,prästost,gouda,ricotta,mascarpone,burrata,mjukost,smältost'],
  ['mejeri', 'Mejeri och ägg', 'mjölk,mellanmjölk,lättmjölk,havredryck,havremjölk,sojamjölk,grädde,vispgrädde,matlagningsgrädde,gräddfil,creme fraiche,crème fraiche,crème fraîche,fraiche,yoghurt,turkisk yoghurt,filmjölk,fil,kefir,kvarg,keso,smör,margarin,bregott,lätta,smörgåsmargarin,ägg,jäst,kesella,risifrutti,pudding,chokladmjölk,iskaffe,smoothie'],
  ['kyl', 'Färdigmat och vegetariskt', 'färdigmat,färdigrätt,tofu,quorn,vegofärs,sojafärs,vegokorv,vegobull,vegoburgare,falafel,hummus,pizzadeg,smördeg,pajdeg,potatissallad,tzatziki,guacamole,färsk pasta,soppa,soppor,pannkak,blodpudding,tempeh,röror,skagenröra'],
  ['skafferi', 'Pasta, ris och konserver', 'pasta,spaghetti,spagetti,makaroner,makaron,penne,fusilli,tagliatelle,lasagneplattor,lasagne,gnocchi,ris,basmatiris,jasminris,risotto,risottoris,arborioris,bulgur,couscous,quinoa,matvete,linser,lins,bönor,böna,kikärt,kikärtor,krossade tomater,hela tomater,finkrossade tomater,passerade tomater,körsbärstomater på burk,tomatpuré,tomatpure,soltorkade tomater,majs,konserv,tonfisk,oliver,oliv,kapris,inlagd gurka,smörgåsgurka,ättiksgurka,saltgurka,inlagda rödbetor,kronärtskock,potatismos,pulvermos,ärtsoppa,gula ärtor,pizzasås,pastasås,pesto,sardiner,ananas på burk'],
  ['varlden', 'Tacos och asiatiskt', 'taco,tacos,tacokrydda,tacosås,tacoskal,tortilla,tortillabröd,tortillas,salsa,nachos,nachochips,tortillachips,nudlar,äggnudlar,risnudlar,nudel,kokosmjölk,kokosgrädde,soja,sojasås,fisksås,ostronsås,hoisin,sweet chili,sriracha,currypasta,curry pasta,sambal,wasabi,nori,rispapper,wok,woksås,teriyaki,sesamolja,tahini,bambuskott,wontonplåtar,naan,naanbröd'],
  ['krydda', 'Kryddor, såser och oljor', 'krydda,kryddor,kryddmix,salt,flingsalt,peppar,svartpeppar,vitpeppar,kryddpeppar,cayennepeppar,chiliflakes,chilipulver,paprikapulver,lökpulver,vitlökspulver,pulver,curry,spiskummin,kummin,kardemumma,kanel,nejlika,nejlikor,lagerblad,muskot,saffran,buljong,fond,sås,ketchup,senap,majonnäs,majonäs,bearnaise,bearnaisesås,dressing,olja,olivolja,rapsolja,solrosolja,vinäger,balsamico,balsamvinäger,ättika,ättiksprit,marinad,grillolja,tabasco,worcestersås,worcestershiresås,sambal oelek,aioli,remoulad,piri piri'],
  ['bak', 'Bakning', 'mjöl,vetemjöl,rågmjöl,dinkelmjöl,grahamsmjöl,mandelmjöl,majsmjöl,maizena,maizenamjöl,potatismjöl,socker,strösocker,farinsocker,florsocker,pärlsocker,vaniljsocker,vanilj,vaniljstång,bakpulver,bikarbonat,torrjäst,sirap,kakao,bakchoklad,blockchoklad,mandelmassa,marsipan,kokosflingor,gelatin,strössel,kristyr,ströbröd,mandelspån,russin,torkade aprikoser,dadlar,sötströ,valnöt,valnötter,pinjenötter,mandel,pumpakärn,pumpakärnor,solroskärn,solroskärnor,sesamfrö,linfrö,chiafrö,frön,vaniljsås,muffinsform,bakform'],
  ['flingor', 'Frukost och knäckebröd', 'flingor,müsli,musli,granola,havregryn,gryn,mannagryn,cornflakes,gröt,knäckebröd,knäcke,skorpa,skorpor,sylt,marmelad,honung,jordnötssmör,nutella,kex,mariekex,digestive,riskakor,majskakor,äppelmos,mos,hallonsylt,lingonsylt,lingon,välling'],
  ['kaffe', 'Kaffe och te', 'kaffe,bryggkaffe,snabbkaffe,espresso,kaffebönor,kaffekapslar,kapslar,te,tepåsar,o\'boy,oboy,chokladdryck,varm choklad,kaffefilter,filter'],
  ['snacks', 'Godis och snacks', 'godis,choklad,chokladkaka,chokladkakor,mjölkchoklad,lakrits,tuggummi,chips,ostbågar,popcorn,jordnötter,jordnöt,cashew,cashewnötter,pistage,pistagenötter,pistaschnötter,nötter,snacks,dipp,dippmix,salta pinnar,saltgodis,lösgodis,halstablett,proteinbar,chokladpudding,pralin,marshmallow,marshmallows'],
  ['dryck', 'Dryck', 'dryck,läsk,cola,coca cola,pepsi,fanta,sprite,loka,ramlösa,mineralvatten,bubbelvatten,vatten,kolsyrat vatten,juice,apelsinjuice,äppeljuice,must,äppelmust,julmust,påskmust,saft,cider,öl,folköl,lättöl,alkoholfri öl,vin,rödvin,vitvin,glögg,energidryck,redbull,red bull,nocco,tonic,ginger ale,zero'],
  ['frys', 'Fryst', 'glass,glasspinn,glasspinnar,glasstrut,fryst,frysta,djupfryst,djupfrysta,pommes,pommes frites,fiskpinnar,fiskpinne,frysgrönsaker,wokgrönsaker,ärtor,gröna ärtor,frysbär,bärmix,fryspizza,pizza,piroger,pirog,vårrullar,is,isbitar,potatisbullar,klyftpotatis,sorbet,panpizza'],
  ['hygien', 'Hygien och apotek', 'tvål,schampo,shampo,balsam,duschkräm,duschtvål,tandkräm,tandborste,tandborstar,tandtråd,munskölj,deodorant,deo,hudkräm,kräm,handkräm,rakhyvel,rakhyvlar,rakblad,raklödder,bindor,tamponger,trosskydd,bomull,bomullspads,tops,plåster,alvedon,ipren,nässpray,vitamin,d-vitamin,handsprit,hårfärg,hårspray,solkräm,kondomer,näsdukar,pappersnäsdukar,servett,våtservetter,tablett'],
  ['stad', 'Städ, papper och hushåll', 'toapapper,toalettpapper,hushållspapper,papper,tvättmedel,sköljmedel,diskmedel,maskindiskmedel,disktablett,disktabletter,maskindisktabletter,spolglans,allrengöring,rengöring,såpa,klorin,fönsterputs,disktrasa,disktrasor,trasa,trasor,svamp till disk,disksvamp,disksvampar,diskborste,soppåse,soppåsar,sopsäck,sopsäckar,påse,påsar,fryspåsar,plastpåsar,plastfolie,folie,aluminiumfolie,bakplåtspapper,smörpapper,servetter,ljus,värmeljus,stearinljus,batteri,batterier,lampa,lampor,glödlampa,glödlampor,tändstickor,tändare,avkalkning,propplösare,fläckborttagning,kalkborttagning,engångstallrikar,tejp,grillkol,tändvätska'],
  ['barn', 'Barn', 'blöj,blöja,blöjor,barnmat,ersättning,modersmjölksersättning,napp,nappar,klämmis,klämmisar,barngröt'],
  ['djur', 'Djur', 'kaninmat,kaninfoder,hö,halm,spån,kutterspån,pellets,kattmat,hundmat,kattsand,katt,hund,hundgodis,kattgodis,djurmat,foder,fågelfrö,fågelmat,talgboll,talgbollar,tuggben,bajspåsar,hundbajspåsar'],
  [INKOP_OVRIGT_, 'Övrigt', '']
]);
var INKOP_MANGD_ = /^(g|gr|gram|kg|kilo|hg|mg|dl|cl|ml|l|liter|msk|tsk|krm|st|stycken|pkt|paket|förp|burk|burkar|flaska|flaskor|ask|askar|klyfta|klyftor|knippe|knippa|kruka|nypa|näve|skiva|skivor|bit|bitar|x|ca|cirka|à|stor|stora|liten|litet|små|färsk|färskt|färska|eko|ekologisk|ekologiska|ekologiskt|gärna|extra)$/;
var INKOP_BOJNING_ = /^(s|n|en|et|t|a|e|r|er|ar|or|na|arna|erna|orna|ens|ets)$/;
var inkopOrd_ = null;

/** Varans namn utan mängd: "2 l Mjölk" och "mjölk 1,5 %" blir "mjölk". Orden delas av mellanslag. */
function inkopNyckel_(t) {
  var hel = String(t).toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-zà-öø-ÿ'-]+/g, ' ').trim();
  return hel.split(' ').filter(function (o) { return /[a-zà-öø-ÿ]/.test(o) && !INKOP_MANGD_.test(o); }).join(' ').slice(0, 80) || String(t).toLowerCase().slice(0, 80);
}

/** Hur bra ordet passar varan: helt ord går före slutet av ett sammansatt (vaniljglass = glass), som går före början (laxrygg = lax). 0 = inte alls. */
function inkopTraff_(vara, ord) {
  var b = 0, i = vara.indexOf(ord);
  for (; i >= 0; i = vara.indexOf(ord, i + 1)) {
    var efter = vara.slice(i + ord.length).split(' ')[0], borjar = i === 0 || vara.charAt(i - 1) === ' ';
    var slut = !efter || ord.length > 2 && INKOP_BOJNING_.test(efter), p = 0;
    if (borjar && slut) p = 3000; else if (slut && ord.length > 2) p = 2000; else if (borjar && ord.length > 3) p = 1000;
    if (p) b = Math.max(b, p + ord.length * 10 - efter.length);
  }
  return b;
}

/** Avdelningens id. Det någon själv har flyttat går före orden i INKOP_AVD_. */
function inkopAvdAv_(t, varor) {
  var n = inkopNyckel_(t), bast = 0, svar = INKOP_OVRIGT_;
  if (varor['#' + n]) return varor['#' + n];
  if (/(^| )(djup)?fryst[ae]?( |$)/.test(n)) return 'frys';
  if (!inkopOrd_) {
    inkopOrd_ = [];
    INKOP_AVD_.forEach(function (a) { a[2].split(',').forEach(function (o) { if (o) inkopOrd_.push([o, a[0]]); }); });
  }
  inkopOrd_.forEach(function (o) { var p = inkopTraff_(n, o[0]); if (p > bast) { bast = p; svar = o[1]; } });
  return svar === 'frukt' && /(^| )torkad[et]?( |$)/.test(n) ? 'krydda' : svar;
}

/** Avdelningarna som finns, { id, n }, i grundordning. */
function inkopAvd_(d) {
  var namn = {}, bort = {}, ut = [], egna = d.avdNamn || [];
  egna.forEach(function (x) { namn['#' + x[0]] = x[1]; });
  (d.avdBort || []).forEach(function (x) { bort['#' + x] = 1; });
  INKOP_AVD_.forEach(function (a) { if (!bort['#' + a[0]]) ut.push({ id: a[0], n: namn['#' + a[0]] || a[1] }); delete namn['#' + a[0]]; });
  egna.forEach(function (x) { if (namn['#' + x[0]]) ut.splice(ut.length - 1, 0, { id: x[0], n: x[1] }); });
  return ut;
}

/** Butikens ordning med alla avdelningar som finns, var och en en gång. De som saknas läggs före Övrigt, eller sist. */
function inkopRad_(o, avd) {
  var kvar = {}, ut = [];
  avd.forEach(function (a) { kvar['#' + a.id] = 1; });
  (Array.isArray(o) ? o : []).forEach(function (id) { if (kvar['#' + id]) { ut.push(String(id)); delete kvar['#' + id]; } });
  avd.forEach(function (a) {
    if (!kvar['#' + a.id]) return;
    if (a.id !== INKOP_OVRIGT_ && ut[ut.length - 1] === INKOP_OVRIGT_) ut.splice(ut.length - 1, 0, a.id); else ut.push(a.id);
  });
  return ut;
}

function inkopButiker_(d, avd) {
  return (d.butiker && d.butiker.length ? d.butiker : [{ id: 'butik', n: 'Butiken', o: [] }]).map(function (b) { return { id: b.id, n: b.n, o: inkopRad_(b.o, avd) }; });
}

/** Ändringarna som rör ordningen. null = inte en sådan, annars om något blev annorlunda. */
function inkopOrdna_(d, a) {
  if (['avd', 'butik', 'butikbort', 'valj', 'avdelning', 'avdelningbort'].indexOf(a && a.gor) < 0) return null;
  var fore = JSON.stringify([d.butiker, d.butik, d.avdNamn, d.avdBort, d.varor]), avd = inkopAvd_(d), id = String(a.id || ''), namn = inkopText_(a.n).slice(0, 40);
  function finns(x) { return avd.some(function (y) { return y.id === x; }); }
  if (a.gor === 'avd') {
    var vara = inkopNyckel_(inkopText_(a.t));
    if (!vara || !finns(a.a)) return false;
    d.varor = [[vara, a.a]].concat((d.varor || []).filter(function (v) { return v[0] !== vara; })).slice(0, INKOP_VAROR_);
  } else if (!/^[\w-]{1,40}$/.test(id)) return false;
  else if (a.gor === 'avdelning') {
    if (!namn || !finns(id) && avd.length >= INKOP_AVD_MAX_) return false;
    d.avdNamn = (d.avdNamn || []).filter(function (x) { return x[0] !== id; }).concat([[id, namn]]);
    d.avdBort = (d.avdBort || []).filter(function (x) { return x !== id; });
  } else if (a.gor === 'avdelningbort') {
    if (id === INKOP_OVRIGT_ || !finns(id)) return false;
    d.avdNamn = (d.avdNamn || []).filter(function (x) { return x[0] !== id; });
    if (INKOP_AVD_.some(function (x) { return x[0] === id; })) d.avdBort = (d.avdBort || []).concat([id]);
    d.varor = (d.varor || []).filter(function (v) { return v[1] !== id; });
  } else {
    var b = inkopButiker_(d, avd), i = b.map(function (x) { return x.id; }).indexOf(id);
    if (a.gor === 'butik') {
      if (i < 0 && (!namn || b.length >= INKOP_BUTIKER_)) return false;
      if (i < 0) b.push({ id: id, n: namn, o: inkopRad_(a.o, avd) });
      else { if (namn) b[i].n = namn; if (Array.isArray(a.o)) b[i].o = inkopRad_(a.o, avd); }
    } else if (i < 0) return false;
    else if (a.gor === 'valj') { if ((d.butik || b[0].id) === id) return false; d.butik = id; }
    else { if (b.length < 2) return false; b.splice(i, 1); if (d.butik === id) d.butik = b[0].id; }
    d.butiker = b;
  }
  return JSON.stringify([d.butiker, d.butik, d.avdNamn, d.avdBort, d.varor]) !== fore;
}

/** Till svaret: listan i den valda butikens ordning, varje vara med avdelningens id (a). Inom en avdelning som den skrevs. */
function inkopSorterad_(d, lista) {
  var avd = inkopAvd_(d), butiker = inkopButiker_(d, avd), varor = {}, plats = {}, namn = {};
  var vald = butiker.filter(function (b) { return b.id === d.butik; })[0] || butiker[0];
  (d.varor || []).forEach(function (v) { varor['#' + v[0]] = v[1]; });
  avd.forEach(function (a) { namn['#' + a.id] = a; });
  vald.o.forEach(function (id, i) { plats['#' + id] = i; });
  lista = lista.map(function (p, i) { var a = inkopAvdAv_(p.t, varor); if (!namn['#' + a]) a = INKOP_OVRIGT_; return { id: p.id, t: p.t, a: a, i: i }; })
    .sort(function (x, y) { return plats['#' + x.a] - plats['#' + y.a] || x.i - y.i; });
  lista.forEach(function (p) { delete p.i; });
  return { lista: lista, avd: vald.o.map(function (id) { return namn['#' + id]; }), butiker: butiker, butik: vald.id };
}
