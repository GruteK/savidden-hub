/**
 * Automation (Niklas 2026-12-18): egna regler av typen "om det här, gör det där" för Smart Life-enheterna,
 * t.ex. "När TV:n startar och elpriset är under 180 öre: slå på stereon".
 *
 * En regel = NÄR (utlösare) + OM (villkor, alla måste stämma) + GÖR (slå på/av enheter).
 *   Utlösare: enhet slås på/av, enhetens effekt går över/under X W, elpriset går under/över X öre, klockan blir HH:MM.
 *   Villkor:  elpriset under/över X öre, tid mellan HH:MM–HH:MM, enhet är på/av.
 *   Brand:    "en brandvarnare larmar" (en vald eller vilken som helst, Niklas 2026-12-19).
 *   Gör:      slå på/av en enhet, eller BLINKA lampor (en vald eller alla styrbara lampor) så länge larmet
 *             pågår, högst 30 min. Därefter, och när larmet upphör, lyser lamporna. Bara lampor kan blinka.
 *   Gör:      slå på/av en enhet. "Gör tvärtom när utlösaren upphör" (aterstall) stänger t.ex. av stereon
 *             när TV:n stängs av, men bara om regeln själv slog på den.
 * Regeln körs när utlösaren GÅR från falsk till sann (en kant), inte hela tiden medan den är sann.
 *
 * Säkerhet: allt går genom nedisSet_ (bara ikryssade enheter, bara av/på för stickproppar). Att en regel får
 * stänga AV en stickpropp/brytare kräver att ägaren uttryckligen kryssat i "får stänga av" (tillatAv) för just
 * den enheten i just den regeln, eftersom proppar kan sitta på frysar och värme. Högst REGLER_MAX_TIMME_
 * kommandon per timme, högst en körning per regel och minut. Allt loggas.
 *
 * Elpriset = Tibbers totalpris (spot + påslag + moms, utan nätavgift), samma som på Elpris-fliken.
 * Script Properties: REGLER (reglerna, JSON), REGLER_STATE (senaste läget), REGLER_LOGG (senaste händelserna).
 * Trigger jobRegler finns bara när minst en regel är aktiv (reglerSchema_), var REGLER_MIN:e minut, eller när någon telefon har brandlarmet på (Brand.js).
 */

var REGLER_MAX_ = 20;
var REGLER_MAX_TIMME_ = 40;
var REGLER_NAR_ = ['pa', 'av', 'effekt_over', 'effekt_under', 'pris_under', 'pris_over', 'klockan', 'brand'];
var REGLER_ALLA_LAMPOR_ = '*lampor'; // GÖR-mål: alla lampor som är ikryssade som styrbara
var REGLER_GRUPP_RE_ = /^g:[a-z0-9]{4,20}$/; // egen grupp (kortet Grupper), t.ex. g:gk3x9a
var REGLER_MAX_GRUPPER_ = 20, REGLER_MAX_I_GRUPP_ = 40;
var REGLER_BLINK_MAX_MS_ = 30 * 60000; // blinkar högst 30 min per larm, sedan lyser lamporna
var REGLER_BLINK_KORNING_MS_ = 270000; // en körning blinkar högst 4,5 min (Apps Script stoppar vid 6)
var REGLER_OM_ = ['pris_under', 'pris_over', 'tid_mellan', 'enhet_pa', 'enhet_av', 'effekt_over', 'effekt_under', 'dagar'];
var REGLER_DAGNAMN_ = ['', 'mån', 'tis', 'ons', 'tor', 'fre', 'lör', 'sön'];
var REGLER_ID_RE_ = /^[A-Za-z0-9]{6,40}$/;
var REGLER_TID_RE_ = /^([01]\d|2[0-3]):[0-5]\d$/;

/* ---------- Lagring ---------- */

function reglerLas_() {
  try { return JSON.parse(prop_('REGLER') || '[]') || []; } catch (e) { return []; }
}
function reglerState_() {
  try { return JSON.parse(prop_('REGLER_STATE') || 'null') || { regel: {}, akt: [] }; } catch (e) { return { regel: {}, akt: [] }; }
}
function reglerSparaState_(st) {
  PropertiesService.getScriptProperties().setProperty('REGLER_STATE', JSON.stringify(st));
}
function reglerLogg_(text, regel) {
  var props = PropertiesService.getScriptProperties(), logg = [];
  try { logg = JSON.parse(props.getProperty('REGLER_LOGG') || '[]') || []; } catch (e) { logg = []; }
  logg.unshift({ t: Date.now(), r: regel ? regel.namn : null, text: String(text).slice(0, 160) });
  props.setProperty('REGLER_LOGG', JSON.stringify(logg.slice(0, 30)));
  logJob_('regler', 'KÖR', (regel ? regel.namn + ': ' : '') + text);
}

/* ---------- Egna grupper (Niklas 2026-12-20) ----------
 * Kortet Grupper i Automation: ägaren samlar enheter i grupper (t.ex. "Alla lampor nere") som kan väljas
 * i NÄR, OM och GÖR, bredvid de enskilda enheterna. Script Property REGLER_GRUPPER: [{ id, namn, enheter }].
 * I en regel skrivs gruppen som "g:<id>". Betydelse: NÄR/OM "på" = någon i gruppen är på, "av" = alla är av,
 * effekt = summan av gruppens effekt, brand = någon av gruppens brandvarnare larmar. GÖR gäller varje enhet i
 * gruppen som är ikryssad som styrbar (andra hoppas över), med samma kontroller som en enskild enhet.
 */
var REGLER_GRUPPER_CACHE_ = null;
function reglerGrupper_() {
  if (REGLER_GRUPPER_CACHE_) return REGLER_GRUPPER_CACHE_;
  try { REGLER_GRUPPER_CACHE_ = JSON.parse(prop_('REGLER_GRUPPER') || '[]') || []; } catch (e) { REGLER_GRUPPER_CACHE_ = []; }
  return REGLER_GRUPPER_CACHE_;
}
function reglerGrupp_(ref) {
  var id = String(ref || '').slice(2);
  return reglerGrupper_().filter(function (g) { return g.id === id; })[0] || null;
}
function reglerArGrupp_(ref) { return REGLER_GRUPP_RE_.test(String(ref || '')); }
/** Gruppens enheter som finns i enhetslistan just nu. */
function reglerMedlemmar_(ref, enheter) {
  var g = reglerGrupp_(ref);
  return g ? g.enheter.map(function (id) { return enheter[id]; }).filter(Boolean) : [];
}

/** Sparar HELA grupplistan. params: { grupper: [{ id, namn, enheter: [...] }] }. */
function reglerSparaGrupper_(params, session) {
  var in_ = Array.isArray(params.grupper) ? params.grupper : null;
  if (!in_ || in_.length > REGLER_MAX_GRUPPER_) throw httpError_(400, 'Högst ' + REGLER_MAX_GRUPPER_ + ' grupper');
  var finns = {};
  nedisDevices_().forEach(function (d) { finns[d.id] = d; });
  var sedda = {};
  var grupper = in_.map(function (g) {
    g = g || {};
    var id = String(g.id || '');
    if (!/^[a-z0-9]{4,20}$/.test(id) || sedda[id]) throw httpError_(400, 'Ogiltigt grupp-id');
    sedda[id] = 1;
    var namn = String(g.namn || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
    if (!namn) throw httpError_(400, 'Ge gruppen ett namn');
    var ids = (Array.isArray(g.enheter) ? g.enheter : []).map(String).filter(function (x, i, a) { return a.indexOf(x) === i; });
    if (!ids.length) throw httpError_(400, namn + ': välj minst en enhet');
    if (ids.length > REGLER_MAX_I_GRUPP_) throw httpError_(400, namn + ': högst ' + REGLER_MAX_I_GRUPP_ + ' enheter');
    ids.forEach(function (x) { if (!REGLER_ID_RE_.test(x) || !finns[x]) throw httpError_(400, namn + ': en enhet finns inte längre'); });
    return { id: id, namn: namn, enheter: ids };
  });
  // En grupp som används i en regel får inte tas bort
  var kvar = {};
  grupper.forEach(function (g) { kvar['g:' + g.id] = 1; });
  reglerLas_().forEach(function (r) {
    var refs = [r.nar.enhet].concat(r.om.map(function (o) { return o.enhet; }), r.gor.map(function (g) { return g.enhet; }));
    refs.forEach(function (ref) {
      if (reglerArGrupp_(ref) && !kvar[ref]) throw httpError_(409, 'Gruppen används i regeln "' + r.namn + '". Ändra regeln först.');
    });
  });
  var text = JSON.stringify(grupper);
  if (text.length > 8500) throw httpError_(413, 'Grupperna tar för mycket plats, ta bort någon');
  PropertiesService.getScriptProperties().setProperty('REGLER_GRUPPER', text);
  REGLER_GRUPPER_CACHE_ = grupper;
  logJob_('regler', 'GRUPPER', session.user + ': ' + grupper.map(function (g) { return g.namn + ' (' + g.enheter.length + ')'; }).join(', '));
  return reglerLista_();
}

/* ---------- API (bara ägaren, se Main.js) ---------- */

/** Reglerna, senaste händelserna, elpriset nu och vilka enheter som kan användas. */
function reglerLista_() {
  var st = reglerState_(), logg = [];
  try { logg = JSON.parse(prop_('REGLER_LOGG') || '[]') || []; } catch (e) { logg = []; }
  var pris = reglerPrisNu_();
  return {
    regler: reglerLas_(), grupper: reglerGrupper_(), logg: logg, prisOre: pris == null ? null : Math.round(pris * 1000) / 10,
    senast: st.t || null, intervallMin: settingNum_('REGLER_MIN', 1, 1, 5),
    status: Object.keys(st.regel || {}).reduce(function (o, id) {
      var r = st.regel[id]; o[id] = { korde: r.korde || null, aktiverad: !!r.aktiverad }; return o;
    }, {})
  };
}

/** Sparar HELA listan. params: { regler: [...] }. Kontrollerar varje regel. */
function reglerSpara_(params, session) {
  var in_ = Array.isArray(params.regler) ? params.regler : null;
  if (!in_ || in_.length > REGLER_MAX_) throw httpError_(400, 'Högst ' + REGLER_MAX_ + ' regler');
  var finns = {};
  nedisDevices_().forEach(function (d) { finns[d.id] = d; });
  var ids = {};
  var regler = in_.map(function (r) {
    var ren = reglerKontrollera_(r, finns);
    if (ids[ren.id]) throw httpError_(400, 'Två regler har samma id');
    ids[ren.id] = 1;
    return ren;
  });
  var text = JSON.stringify(regler);
  if (text.length > 8500) throw httpError_(413, 'Reglerna tar för mycket plats, ta bort någon');
  var fore = reglerLas_();
  PropertiesService.getScriptProperties().setProperty('REGLER', text);
  // Ändrade regler börjar om från ett nytt utgångsläge (ingen kant direkt efter sparning)
  var st = reglerState_();
  var kvar = {};
  regler.forEach(function (r) {
    var gammal = fore.filter(function (x) { return x.id === r.id; })[0];
    if (gammal && JSON.stringify(gammal.nar) === JSON.stringify(r.nar) && st.regel[r.id]) kvar[r.id] = st.regel[r.id];
  });
  st.regel = kvar;
  reglerSparaState_(st);
  var schema = reglerSchema_();
  logJob_('regler', 'SPARAT', session.user + ': ' + regler.length + ' regler, ' +
    regler.filter(function (r) { return r.aktiv; }).length + ' aktiva (' + schema + ')');
  return reglerLista_();
}

/** Kör en regels GÖR-del direkt (knappen Testa), utan att titta på NÄR och OM. */
function reglerTesta_(params, session) {
  var r = reglerLas_().filter(function (x) { return x.id === String(params.id || ''); })[0];
  if (!r) throw httpError_(404, 'Regeln finns inte');
  var ut = reglerGor_(r, false, true);
  reglerLogg_('testad av ' + session.user + ': ' + (ut.join(', ') || 'inget att göra'), r);
  return { gjort: ut };
}

function reglerKontrollera_(r, finns) {
  if (!r || typeof r !== 'object') throw httpError_(400, 'Ogiltig regel');
  var id = String(r.id || '');
  if (!/^[a-z0-9]{4,20}$/.test(id)) throw httpError_(400, 'Ogiltigt regel-id');
  var namn = String(r.namn || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 50) || 'Regel';
  var enhet = function (eid, maste) {
    eid = String(eid || '');
    if (reglerArGrupp_(eid)) {
      var gr = reglerGrupp_(eid);
      if (!gr) throw httpError_(400, namn + ': gruppen finns inte');
      if (maste && !reglerMedlemmar_(eid, finns).some(function (d) { return d.controllable; })) {
        throw httpError_(403, namn + ': ingen enhet i gruppen ' + gr.namn + ' är ikryssad som styrbar (Smarta hem > Inställningar)');
      }
      return eid;
    }
    if (!REGLER_ID_RE_.test(eid) || !finns[eid]) throw httpError_(400, namn + ': enheten finns inte');
    if (maste && !finns[eid].controllable) throw httpError_(403, namn + ': ' + finns[eid].name + ' är inte ikryssad som styrbar (Smarta hem > Inställningar)');
    return eid;
  };
  var ore = function (v) {
    var n = Number(v);
    if (!isFinite(n) || n < -500 || n > 2000) throw httpError_(400, namn + ': elpriset ska vara −500 till 2000 öre');
    return Math.round(n * 10) / 10;
  };
  var tid = function (v) { v = String(v || ''); if (!REGLER_TID_RE_.test(v)) throw httpError_(400, namn + ': ange tid som TT:MM'); return v; };

  var n = r.nar || {};
  if (REGLER_NAR_.indexOf(n.typ) === -1) throw httpError_(400, namn + ': okänd utlösare');
  var nar = { typ: n.typ };
  if (/^(pa|av|effekt_over|effekt_under)$/.test(n.typ)) nar.enhet = enhet(n.enhet, false);
  var watt = function (ref, v) {
    var w = Number(v);
    if (!isFinite(w) || w < 0 || w > 4000) throw httpError_(400, namn + ': effekten ska vara 0–4000 W');
    if (reglerArGrupp_(ref)) {
      if (!reglerMedlemmar_(ref, finns).some(function (d) { return d.powerW !== undefined; })) throw httpError_(400, namn + ': ingen enhet i gruppen mäter effekt');
    } else if (finns[ref].powerW === undefined) throw httpError_(400, namn + ': ' + finns[ref].name + ' mäter inte effekt');
    return Math.round(w);
  };
  if (/^effekt_/.test(n.typ)) nar.w = watt(nar.enhet, n.w);
  // "i minst N minuter" (Niklas 2026-12-20: TV-proppen av när den legat under 10 W i 20 min)
  if (/^(pa|av|effekt_over|effekt_under)$/.test(n.typ) && Number(n.min) > 0) {
    var min = Math.round(Number(n.min));
    if (!(min >= 1 && min <= 240)) throw httpError_(400, namn + ': tiden ska vara 1–240 minuter');
    nar.min = min;
  }
  if (/^pris_/.test(n.typ)) nar.ore = ore(n.ore);
  if (n.typ === 'klockan') nar.tid = tid(n.tid);
  if (n.typ === 'brand') {
    if (n.enhet) {
      nar.enhet = enhet(n.enhet, false);
      if (reglerArGrupp_(nar.enhet)) {
        if (!reglerMedlemmar_(nar.enhet, finns).some(reglerArBrand_)) throw httpError_(400, namn + ': gruppen har ingen brandvarnare');
      } else if (!reglerArBrand_(finns[nar.enhet])) throw httpError_(400, namn + ': ' + finns[nar.enhet].name + ' är ingen brandvarnare');
    } else nar.enhet = ''; // vilken brandvarnare som helst
  }

  var om = (Array.isArray(r.om) ? r.om : []).slice(0, 4).map(function (o) {
    o = o || {};
    if (REGLER_OM_.indexOf(o.typ) === -1) throw httpError_(400, namn + ': okänt villkor');
    var v = { typ: o.typ };
    if (/^pris_/.test(o.typ)) v.ore = ore(o.ore);
    if (o.typ === 'tid_mellan') { v.fran = tid(o.fran); v.till = tid(o.till); }
    if (o.typ === 'dagar') { // veckodagar 1 = måndag … 7 = söndag (Niklas 2026-12-20: bara helger)
      var dg = (Array.isArray(o.dagar) ? o.dagar : []).map(Number)
        .filter(function (x, i, a) { return x >= 1 && x <= 7 && Math.floor(x) === x && a.indexOf(x) === i; }).sort();
      if (!dg.length) throw httpError_(400, namn + ': välj minst en veckodag');
      v.dagar = dg;
    }
    if (/^(enhet_|effekt_)/.test(o.typ)) v.enhet = enhet(o.enhet, false);
    if (/^effekt_/.test(o.typ)) v.w = watt(v.enhet, o.w);
    return v;
  });

  var gor = (Array.isArray(r.gor) ? r.gor : []).slice(0, 4).map(function (g) {
    g = g || {};
    var till = g.till === 'av' ? 'av' : g.till === 'blinka' ? 'blinka' : 'pa';
    if (g.enhet === REGLER_ALLA_LAMPOR_) {
      if (till === 'av') throw httpError_(400, namn + ': "alla lampor" kan bara slås på eller blinka');
      return { enhet: REGLER_ALLA_LAMPOR_, till: till };
    }
    var v = { enhet: enhet(g.enhet, true), till: till };
    if (till === 'blinka' && reglerArGrupp_(v.enhet) && !reglerMedlemmar_(v.enhet, finns).some(function (d) { return d.controllable && !reglerArUttag_(d); })) {
      throw httpError_(400, namn + ': gruppen har ingen styrbar lampa att blinka');
    }
    if (till === 'blinka' && !reglerArGrupp_(v.enhet) && reglerArUttag_(finns[v.enhet])) throw httpError_(400, namn + ': bara lampor kan blinka, inte ' + finns[v.enhet].name);
    if (g.tillatAv === true) v.tillatAv = true;
    return v;
  });
  if (!gor.length) throw httpError_(400, namn + ': lägg till minst en sak att göra');
  var aterstall = r.aterstall === true && /^(pa|av|effekt_over|effekt_under|pris_under|pris_over)$/.test(nar.typ);
  // En stickpropp som regeln kan stänga av kräver ägarens uttryckliga kryss
  var blinkar = gor.some(function (g) { return g.till === 'blinka'; });
  if (blinkar) aterstall = false; // blinkande lampor lyser när utlösaren upphör
  gor.forEach(function (g) {
    if (g.enhet === REGLER_ALLA_LAMPOR_) return;
    var stangs = g.till === 'av' || aterstall;
    if (stangs && reglerArGrupp_(g.enhet) && !g.tillatAv) {
      var proppar = reglerMedlemmar_(g.enhet, finns).filter(function (d) { return d.controllable && reglerArUttag_(d); });
      if (proppar.length) throw httpError_(400, namn + ': kryssa i att regeln får stänga av ' + proppar.map(function (d) { return d.name; }).join(', ') + ' i gruppen (kan sitta på frysar eller värme)');
      return;
    }
    if (stangs && reglerArUttag_(finns[g.enhet]) && !g.tillatAv) {
      throw httpError_(400, namn + ': kryssa i att regeln får stänga av ' + finns[g.enhet].name + ' (kan sitta på frysar eller värme)');
    }
  });
  return { id: id, namn: namn, aktiv: r.aktiv !== false, nar: nar, om: om, gor: gor, aterstall: aterstall };
}

function reglerArUttag_(d) { return !!d && NEDIS_LAMP_CATEGORIES_.indexOf(d.category) === -1; }
function reglerArBrand_(d) {
  var s = d && d.status || {};
  return !!d && (d.category === 'ywbj' || 'smoke_sensor_status' in s || 'smoke_sensor_state' in s);
}
function reglerBrandLarm_(d) {
  var s = d && d.status || {};
  return s.smoke_sensor_status === 'alarm' || s.smoke_sensor_state === '1' || s.smoke_sensor_state === 'alarm';
}

/** Skapar eller tar bort triggern jobRegler. Returnerar en kort text. */
function reglerSchema_() {
  var aktiva = reglerLas_().some(function (r) { return r.aktiv; }), brand = brandPa_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'jobRegler') ScriptApp.deleteTrigger(t);
  });
  if (!aktiva && !brand) return 'automation av';
  var min = !brand && settingNum_('REGLER_MIN', 1, 1, 5) >= 5 ? 5 : 1;   // brandlarmet kollas alltid varje minut
  ScriptApp.newTrigger('jobRegler').timeBased().everyMinutes(min).create();
  return 'automation var ' + min + ':e minut';
}

/* ---------- Körning ---------- */

/** Trigger. Hämtar enheterna från Tuya bara när någon regel behöver dem just nu. */
function jobRegler() {
  var farska = brandVakt_();   // brandlarmet först, utan att vänta på andra jobb (Brand.js)
  var regler = reglerLas_().filter(function (r) { return r.aktiv; });
  if (!regler.length) { if (!brandPa_()) reglerSchema_(); return; }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return; // ett annat jobb kör, nästa minut går bra
  LOCK_HELD_ = true;
  try {
    reglerKor_(regler, farska);
  } catch (err) {
    console.error('Regler: ' + err.message);
    try { logJob_('regler', 'FEL', err.message); } catch (e) { /* ignorera */ }
  } finally {
    LOCK_HELD_ = false;
    lock.releaseLock();
  }
}

function reglerPrisNu_() {
  try {
    var p = readPart_('prices');
    var cur = p ? currentPrice_(p) : null;
    return cur && typeof cur.p === 'number' ? cur.p : null; // kr/kWh
  } catch (e) { return null; }
}

function reglerMinut_(d) {
  var hm = Utilities.formatDate(d, 'Europe/Stockholm', 'HH:mm').split(':');
  return Number(hm[0]) * 60 + Number(hm[1]);
}
/** Veckodag i Sverige, 1 = måndag … 7 = söndag. */
function reglerVeckodag_(d) { return Number(Utilities.formatDate(d, 'Europe/Stockholm', 'u')); }
function reglerDagText_(dagar) {
  var k = dagar.join(',');
  if (k === '6,7') return 'helger';
  if (k === '1,2,3,4,5') return 'vardagar';
  return dagar.map(function (x) { return REGLER_DAGNAMN_[x]; }).join(', ');
}

function reglerTidTal_(s) { var p = s.split(':'); return Number(p[0]) * 60 + Number(p[1]); }

function reglerPa_(d) {
  var s = d && d.status || {};
  var k = ['switch_led', 'switch', 'switch_1'].filter(function (x) { return typeof s[x] === 'boolean'; })[0];
  return k ? { kod: k, pa: s[k] } : null;
}

/** Är utlösaren sann just nu? null = vet inte (enheten okänd eller ej hämtad). */
function reglerNarSant_(nar, ctx) {
  if (/^pris_/.test(nar.typ)) {
    if (ctx.pris == null) return null;
    return nar.typ === 'pris_under' ? ctx.pris * 100 < nar.ore : ctx.pris * 100 > nar.ore;
  }
  if (nar.typ === 'klockan') return ctx.minut >= reglerTidTal_(nar.tid);
  if (!ctx.enheter) return null;
  if (nar.typ === 'brand') {
    // Larm räknas även om varnaren just tappat nätet (den kan ha brunnit). Vald varnare eller alla.
    var varnare = Object.keys(ctx.enheter).map(function (k) { return ctx.enheter[k]; })
      .filter(function (d) { return reglerArBrand_(d) && (!nar.enhet || d.id === nar.enhet || reglerIGrupp_(nar.enhet, d.id)); });
    if (!varnare.length) return null;
    return varnare.some(reglerBrandLarm_);
  }
  if (reglerArGrupp_(nar.enhet)) return reglerGruppSant_(nar, reglerMedlemmar_(nar.enhet, ctx.enheter));
  var d = ctx.enheter[nar.enhet];
  // Avstängd eller offline: "av" stämmer, effekt över/under stämmer inte (då kan "under X W" utlösa igen nästa gång den slås på)
  if (!d || !d.online) return nar.typ === 'av' ? (d ? true : null) : (d ? false : null);
  if (nar.typ === 'pa' || nar.typ === 'av') {
    var s = reglerPa_(d);
    if (!s) return null;
    return nar.typ === 'pa' ? s.pa : !s.pa;
  }
  var w = typeof d.powerW === 'number' ? d.powerW : null;
  if (w == null) return null;
  var paAv = reglerPa_(d);
  if (paAv && !paAv.pa) return false;
  return nar.typ === 'effekt_over' ? w > nar.w : w < nar.w;
}

function reglerIGrupp_(ref, id) {
  var g = reglerArGrupp_(ref) && reglerGrupp_(ref);
  return !!g && g.enheter.indexOf(id) !== -1;
}

/** NÄR för en grupp: på = någon är på, av = alla av, effekt = summan. null = ingen i gruppen kan svara. */
function reglerGruppSant_(nar, medl) {
  if (nar.typ === 'pa' || nar.typ === 'av') {
    var med = medl.filter(function (d) { return reglerPa_(d); });
    if (!med.length) return null;
    var nagonPa = med.some(function (d) { return d.online && reglerPa_(d).pa; });
    return nar.typ === 'pa' ? nagonPa : !nagonPa;
  }
  var matare = medl.filter(function (d) { return typeof d.powerW === 'number'; });
  if (!matare.length) return null;
  var paslagna = matare.filter(function (d) { var s = reglerPa_(d); return d.online && (!s || s.pa); });
  if (!paslagna.length) return false; // allt avstängt: varken över eller under
  var w = paslagna.reduce(function (a, d) { return a + d.powerW; }, 0);
  return nar.typ === 'effekt_over' ? w > nar.w : w < nar.w;
}

function reglerOmSant_(om, ctx) {
  return om.every(function (o) {
    if (/^pris_/.test(o.typ)) {
      if (ctx.pris == null) return false; // okänt pris: gör ingenting
      return o.typ === 'pris_under' ? ctx.pris * 100 < o.ore : ctx.pris * 100 > o.ore;
    }
    if (o.typ === 'dagar') return o.dagar.indexOf(ctx.veckodag || reglerVeckodag_(new Date())) !== -1;
    if (o.typ === 'tid_mellan') {
      var f = reglerTidTal_(o.fran), t = reglerTidTal_(o.till), m = ctx.minut;
      return f <= t ? m >= f && m < t : m >= f || m < t; // över midnatt
    }
    if (/^effekt_/.test(o.typ)) return ctx.enheter ? reglerNarSant_({ typ: o.typ, enhet: o.enhet, w: o.w }, ctx) === true : false;
    if (reglerArGrupp_(o.enhet)) {
      var g = ctx.enheter ? reglerGruppSant_({ typ: o.typ === 'enhet_pa' ? 'pa' : 'av' }, reglerMedlemmar_(o.enhet, ctx.enheter)) : null;
      return g === true;
    }
    var d = ctx.enheter && ctx.enheter[o.enhet], s = d && d.online ? reglerPa_(d) : null;
    if (!s) return o.typ === 'enhet_av' && d && !d.online;
    return o.typ === 'enhet_pa' ? s.pa : !s.pa;
  });
}

/** Utan enheter: kan villkoren alls bli sanna nu? (Pris och tid går att avgöra utan Tuya.) */
function reglerOmKanske_(om, ctx) {
  return om.every(function (o) { return /^(enhet_|effekt_)/.test(o.typ) || reglerOmSant_([o], ctx); });
}

function reglerBehoverEnhet_(r) {
  return /^(pa|av|effekt_|brand)/.test(r.nar.typ);
}

function reglerKor_(regler, farska) {
  var st = reglerState_();
  var nu = new Date();
  var ctx = { pris: reglerPrisNu_(), minut: reglerMinut_(nu), enheter: null };
  var dag = Utilities.formatDate(nu, 'Europe/Stockholm', 'yyyy-MM-dd');
  if (st.dag !== dag) { // ny dag: klock-utlösare börjar om
    regler.forEach(function (r) { if (r.nar.typ === 'klockan' && st.regel[r.id]) st.regel[r.id].sant = false; });
    st.dag = dag;
  }
  // Behövs Tuya just nu? Bara om en enhetsutlösare kan leda till något (villkoren kan stämma, eller ett tvärtom väntar)
  var behov = regler.some(function (r) {
    var rs = st.regel[r.id] || {};
    if (reglerBehoverEnhet_(r)) return rs.aktiverad || reglerOmKanske_(r.om, ctx);
    return false;
  });
  // Pris/klocka som just slog om behöver också enheterna för att kunna verkställa
  var narUtanEnhet = regler.filter(function (r) { return !reglerBehoverEnhet_(r); });
  narUtanEnhet.forEach(function (r) {
    var rs = st.regel[r.id] || {}, sant = reglerNarSant_(r.nar, ctx);
    if (sant !== null && rs.sant === false && sant) behov = true;
    if (sant === false && rs.sant && rs.aktiverad && r.aterstall) behov = true;
  });
  if (behov) {
    if (!farska) CacheService.getScriptCache().remove('nedis:devices');
    ctx.enheter = {};
    (farska || nedisDevices_()).forEach(function (d) { ctx.enheter[d.id] = d; });
  }

  var gjorda = 0;
  regler.forEach(function (r) {
    var rs = st.regel[r.id] || (st.regel[r.id] = {});
    var sant = reglerNarSant_(r.nar, ctx);
    if (r.nar.min) { // utlösaren måste ha stämt hela tiden i minst min minuter
      if (sant === true) { rs.sedan = rs.sedan || Date.now(); sant = Date.now() - rs.sedan >= r.nar.min * 60000 - 20000; }
      else rs.sedan = null;
    }
    if (sant === null) {
      // Okänt läge (enheterna hämtades inte): glöm utgångsläget så att vi inte reagerar på gamla ändringar
      if (reglerBehoverEnhet_(r) && !ctx.enheter) rs.sant = null;
      return;
    }
    var fore = rs.sant;
    rs.sant = sant;
    // Blinkande regel vars larm upphört: lamporna tänds och blinkandet slutar
    if (rs.blinkar && !sant) {
      rs.blinkar = null;
      try { reglerBlinkSlut_(r, ctx.enheter); reglerLogg_('larmet upphörde, lamporna lyser', r); } catch (e) { reglerLogg_('FEL: ' + e.message, r); }
    }
    // Brandlarm som redan pågår när regeln börjar bevakas ska också utlösa (inget utgångsläge behövs)
    if (fore !== true && fore !== false && r.nar.typ === 'brand' && sant && !rs.blinkar && !rs.korde) fore = false;
    if (fore !== true && fore !== false) return; // första mätningen = utgångsläge
    try {
      if (!fore && sant) {
        if (rs.korde && Date.now() - rs.korde < 55000) return;
        if (!reglerOmSant_(r.om, ctx)) return;
        if (!reglerKvot_(st, r.gor.length)) return;
        var ut = reglerGor_(r, false, false, ctx.enheter);
        if (r.gor.some(function (g) { return g.till === 'blinka'; })) { rs.blinkar = Date.now(); }
        rs.korde = Date.now();
        rs.aktiverad = r.aterstall && ut.some(function (x) { return !/redan/.test(x); });
        gjorda += ut.length;
        if (ut.length) reglerLogg_(reglerNarText_(r, ctx) + ': ' + ut.join(', '), r);
      } else if (fore && !sant && r.aterstall && rs.aktiverad) {
        if (!reglerKvot_(st, r.gor.length)) return;
        var ut2 = reglerGor_(r, true, false, ctx.enheter);
        rs.aktiverad = false;
        rs.korde = Date.now();
        gjorda += ut2.length;
        if (ut2.length) reglerLogg_('utlösaren upphörde, tvärtom: ' + ut2.join(', '), r);
      }
    } catch (err) {
      reglerLogg_('FEL: ' + err.message, r);
    }
  });
  // Blinka så länge larmet pågår (fortsätter i nästa körning, högst REGLER_BLINK_MAX_MS_ totalt)
  var blink = regler.filter(function (r) { var rs = st.regel[r.id]; return rs && rs.blinkar && rs.sant; });
  if (blink.length) {
    st.t = Date.now();
    reglerSparaState_(st); // spara innan vi blinkar en lång stund
    blink.forEach(function (r) {
      var rs = st.regel[r.id];
      if (Date.now() - rs.blinkar > REGLER_BLINK_MAX_MS_) {
        rs.blinkar = null;
        reglerBlinkSlut_(r, ctx.enheter);
        reglerLogg_('har blinkat i 30 minuter, lamporna lyser nu', r);
      }
    });
    blink = blink.filter(function (r) { return st.regel[r.id].blinkar; });
    if (blink.length) reglerBlinka_(blink, ctx);
  }
  // Rensa läge för borttagna regler
  var finns = {};
  reglerLas_().forEach(function (r) { finns[r.id] = 1; });
  Object.keys(st.regel).forEach(function (id) { if (!finns[id]) delete st.regel[id]; });
  st.t = Date.now();
  reglerSparaState_(st);
  return gjorda;
}

/** Högst REGLER_MAX_TIMME_ kommandon per rullande timme, så att två regler aldrig kan slå av och på i en loop. */
function reglerKvot_(st, n) {
  var tim = Date.now() - 3600000;
  st.akt = (st.akt || []).filter(function (t) { return t > tim; });
  if (st.akt.length + n > REGLER_MAX_TIMME_) {
    if (!st.pausLoggad || st.pausLoggad < tim) { reglerLogg_('för många kommandon senaste timmen, reglerna väntar'); st.pausLoggad = Date.now(); }
    return false;
  }
  for (var i = 0; i < n; i++) st.akt.push(Date.now());
  return true;
}

/** Utför GÖR (eller tvärtom). Hoppar över enheter som redan är i rätt läge. Returnerar texter för loggen. */
function reglerGor_(r, tvartom, test, enheter) {
  if (!enheter) {
    enheter = {};
    nedisDevices_().forEach(function (d) { enheter[d.id] = d; });
  }
  var ut = [];
  reglerMal_(r, enheter).forEach(function (g) {
    if (g.till === 'blinka') {
      var vad = g.enhet === REGLER_ALLA_LAMPOR_ ? 'alla lampor' : reglerArGrupp_(g.enhet) ? (reglerGrupp_(g.enhet) || { namn: 'gruppen' }).namn : (enheter[g.enhet] || {}).name;
      if (test) { // Testa: tre snabba blinkningar, sedan tänt
        var lampor = reglerBlinkLampor_({ gor: [g] }, enheter);
        for (var i = 0; i < 6; i++) {
          lampor.forEach(function (l) { nedisCall_('POST', '/v1.1/m/thing/' + l.id + '/commands', null, { commands: [{ code: l.kod, value: i % 2 === 1 }] }); });
          Utilities.sleep(300);
        }
        CacheService.getScriptCache().remove('nedis:devices');
        ut.push('blinkade ' + vad + ' (' + lampor.length + ' st) tre gånger');
      } else ut.push('blinkar ' + vad);
      return;
    }
    var d = enheter[g.enhet];
    if (!d) { ut.push('enheten finns inte längre'); return; }
    var pa = (g.till === 'pa') !== !!tvartom;
    var s = reglerPa_(d);
    if (!s) { ut.push(d.name + ' kan inte slås av/på'); return; }
    if (!d.online) { ut.push(d.name + ' är offline'); return; }
    if (s.pa === pa) { ut.push(d.name + ' redan ' + (pa ? 'på' : 'av')); return; }
    if (!pa && reglerArUttag_(d) && !g.tillatAv) { ut.push(d.name + ' får inte stängas av av regeln'); return; }
    nedisSet_({ id: d.id, commands: [{ code: s.kod, value: pa }], confirm: !pa && g.tillatAv === true });
    s.pa = pa; d.status[s.kod] = pa;
    ut.push((pa ? 'slog på ' : 'stängde av ') + d.name);
  });
  return ut;
}

/** GÖR-listan med "alla lampor" utbytt mot varje styrbar lampa (blinka behålls som en rad för loggen). */
function reglerMal_(r, enheter) {
  var ut = [];
  var sedda = {};
  r.gor.forEach(function (g) {
    if (g.till === 'blinka') { ut.push(g); return; }
    var lista = g.enhet === REGLER_ALLA_LAMPOR_ ? reglerLampor_(enheter)
      : reglerArGrupp_(g.enhet) ? reglerMedlemmar_(g.enhet, enheter).filter(function (d) { return d.controllable && reglerPa_(d); })
      : null;
    if (!lista) { ut.push(g); return; }
    lista.forEach(function (d) {
      if (sedda[d.id]) return;
      sedda[d.id] = 1;
      var m = { enhet: d.id, till: g.till };
      if (g.tillatAv) m.tillatAv = true;
      ut.push(m);
    });
  });
  return ut;
}

/** Styrbara lampor (ikryssade, lampkategori, med av/på) online. */
function reglerLampor_(enheter) {
  return Object.keys(enheter).map(function (k) { return enheter[k]; }).filter(function (d) {
    return d.controllable && d.online && NEDIS_LAMP_CATEGORIES_.indexOf(d.category) !== -1 && reglerPa_(d);
  });
}

/** Lamporna som en blinkande regel ska blinka. Samma kontroller som nedisSet_ (ikryssad + lampkategori). */
function reglerBlinkLampor_(r, enheter) {
  var ids = {}, ut = [];
  r.gor.forEach(function (g) {
    if (g.till !== 'blinka') return;
    var lista = g.enhet === REGLER_ALLA_LAMPOR_ ? reglerLampor_(enheter)
      : reglerArGrupp_(g.enhet) ? reglerMedlemmar_(g.enhet, enheter) : [enheter[g.enhet]];
    lista.forEach(function (d) {
      if (!d || ids[d.id] || !d.controllable || !d.online || NEDIS_LAMP_CATEGORIES_.indexOf(d.category) === -1) return;
      var s = reglerPa_(d);
      if (!s) return;
      ids[d.id] = 1;
      ut.push({ id: d.id, name: d.name, kod: s.kod });
    });
  });
  return ut;
}

/**
 * Blinkar lamporna av/på så snabbt Tuya hinner (ett kommando per lampa och växling), i högst
 * REGLER_BLINK_KORNING_MS_. Kollar larmet var 20:e sekund och slutar direkt när det upphört.
 * Nästa körning (en minut senare) fortsätter om larmet pågår. Lamporna lämnas alltid tända.
 */
function reglerBlinka_(regler, ctx) {
  var slut = Date.now() + REGLER_BLINK_KORNING_MS_, kollad = Date.now(), pa = false;
  var lampor = {};
  regler.forEach(function (r) { reglerBlinkLampor_(r, ctx.enheter).forEach(function (l) { lampor[l.id] = l; }); });
  var lista = Object.keys(lampor).map(function (k) { return lampor[k]; });
  if (!lista.length) return;
  var skicka = function (l, v) {
    try { nedisCall_('POST', '/v1.1/m/thing/' + l.id + '/commands', null, { commands: [{ code: l.kod, value: v }] }); } catch (e) { /* nästa växling försöker igen */ }
  };
  while (Date.now() < slut) {
    lista.forEach(function (l) { skicka(l, pa); });
    pa = !pa;
    Utilities.sleep(300);
    if (Date.now() - kollad > 20000) {
      kollad = Date.now();
      CacheService.getScriptCache().remove('nedis:devices');
      var e = {};
      nedisDevices_().forEach(function (d) { e[d.id] = d; });
      var pagar = regler.some(function (r) { return reglerNarSant_(r.nar, { enheter: e }) === true; });
      if (!pagar) break; // nästa körning ser att larmet upphört och loggar det
    }
  }
  lista.forEach(function (l) { skicka(l, true); });
  CacheService.getScriptCache().remove('nedis:devices');
}

/** När blinkandet slutar: alla regelns lampor tänds. */
function reglerBlinkSlut_(r, enheter) {
  if (!enheter) { enheter = {}; nedisDevices_().forEach(function (d) { enheter[d.id] = d; }); }
  reglerBlinkLampor_(r, enheter).forEach(function (l) {
    nedisCall_('POST', '/v1.1/m/thing/' + l.id + '/commands', null, { commands: [{ code: l.kod, value: true }] });
  });
  CacheService.getScriptCache().remove('nedis:devices');
}

function reglerNarText_(r, ctx) {
  var n = r.nar, d = ctx.enheter && n.enhet ? ctx.enheter[n.enhet] : null, namn = d ? d.name : 'enheten';
  if (reglerArGrupp_(n.enhet)) namn = (reglerGrupp_(n.enhet) || { namn: 'gruppen' }).namn;
  if (n.typ === 'pa') return namn + ' slogs på' + (n.min ? ' (' + n.min + ' min)' : '');
  if (n.typ === 'av') return namn + ' stängdes av' + (n.min ? ' (' + n.min + ' min)' : '');
  if (n.typ === 'effekt_over') return namn + ' drar över ' + n.w + ' W' + (n.min ? ' i ' + n.min + ' min' : '');
  if (n.typ === 'effekt_under') return namn + ' drar under ' + n.w + ' W' + (n.min ? ' i ' + n.min + ' min' : '');
  if (n.typ === 'brand') return (n.enhet ? namn : 'en brandvarnare') + ' larmar';
  if (n.typ === 'pris_under') return 'elpriset under ' + n.ore + ' öre';
  if (n.typ === 'pris_over') return 'elpriset över ' + n.ore + ' öre';
  return 'klockan ' + n.tid;
}

/* ---------- Varför står regeln still? (Niklas 2026-12-20) ----------
 * "Stereon ska starta när TV:n startar, om inte elpriset är för högt": när TV:n är på men elpriset för högt
 * ska Smart hem visa på stereon att den hålls av och varför. Räknas fram vid läsning (ingen lagring):
 * aktiva regler vars utlösare är sann just nu men där ett OM-villkor stoppar, och målenheten inte redan
 * är i rätt läge. Klockslag räknas bara 30 min efter tiden. Blinkregler visas inte.
 * Returnerar { enhetsId: [{ regel, text }] }.
 */
function reglerStopp_(lista) {
  var regler = reglerLas_().filter(function (r) { return r.aktiv; });
  if (!regler.length || !lista || !lista.length) return {};
  var enheter = {};
  lista.forEach(function (d) { enheter[d.id] = d; });
  var ctx = { pris: reglerPrisNu_(), minut: reglerMinut_(new Date()), enheter: enheter };
  var ut = {};
  regler.forEach(function (r) {
    if (r.gor.some(function (g) { return g.till === 'blinka'; })) return;
    if (r.nar.typ === 'klockan') {
      var efter = ctx.minut - reglerTidTal_(r.nar.tid);
      if (efter < 0 || efter > 30) return;
    }
    if (reglerNarSant_(r.nar, ctx) !== true) return;
    var stopp = r.om.filter(function (o) { return !reglerOmSant_([o], ctx); }).map(function (o) { return reglerOmVarfor_(o, ctx); });
    if (!stopp.length) return;
    reglerMal_(r, enheter).forEach(function (g) {
      var d = enheter[g.enhet], s = d && reglerPa_(d);
      if (!s || s.pa === (g.till === 'pa')) return;
      (ut[d.id] = ut[d.id] || []).push({
        regel: r.namn,
        text: (g.till === 'pa' ? 'Startas inte: ' : 'Stängs inte av: ') + stopp.join(', ')
      });
    });
  });
  return ut;
}

/** Kort text om varför ett OM-villkor inte stämmer nu. */
function reglerOmVarfor_(o, ctx) {
  var ore = ctx.pris == null ? null : Math.round(ctx.pris * 100);
  if (o.typ === 'pris_under') return ore == null ? 'elpriset okänt' : 'elpriset för högt (' + ore + ' öre, gräns ' + o.ore + ')';
  if (o.typ === 'pris_over') return ore == null ? 'elpriset okänt' : 'elpriset för lågt (' + ore + ' öre, gräns ' + o.ore + ')';
  if (o.typ === 'tid_mellan') return 'bara ' + o.fran + '–' + o.till;
  if (o.typ === 'dagar') return 'bara ' + reglerDagText_(o.dagar);
  if (/^effekt_/.test(o.typ)) {
    var en = reglerArGrupp_(o.enhet) ? (reglerGrupp_(o.enhet) || { namn: 'gruppen' }).namn : ((ctx.enheter && ctx.enheter[o.enhet]) || { name: 'enheten' }).name;
    return en + (o.typ === 'effekt_over' ? ' drar inte över ' : ' drar inte under ') + o.w + ' W';
  }
  if (reglerArGrupp_(o.enhet)) {
    var gn = (reglerGrupp_(o.enhet) || { namn: 'gruppen' }).namn;
    return o.typ === 'enhet_pa' ? 'allt i ' + gn + ' är av' : 'något i ' + gn + ' är på';
  }
  var d = ctx.enheter && ctx.enheter[o.enhet], namn = d ? d.name : 'en enhet';
  return namn + (o.typ === 'enhet_pa' ? ' är av' : ' är på');
}

/** Lägger till d.automation (lista med texter) på enheterna. Fel här får aldrig stoppa enhetslistan. */
function reglerMarkera_(lista) {
  try {
    var st = reglerStopp_(lista);
    lista.forEach(function (d) { if (st[d.id]) d.automation = st[d.id]; else delete d.automation; });
  } catch (e) { console.warn('reglerMarkera_: ' + e.message); }
  return lista;
}
