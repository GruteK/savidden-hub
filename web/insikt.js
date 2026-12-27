/* Savidden Hub – analyskorten "Insikter" på fliken El (läget nu) och dess underflik Analys (elpris, historik, analys).
 * Går igenom sidans data med enkla regler och visar de viktigaste observationerna, ett diagram och en kommentar.
 * Räknar bara på data som redan finns i webbläsaren. Styr ingenting.
 */
(function () {
  'use strict';

  var C;
  function $(id) { return document.getElementById(id); }

  /* ---------- Hjälp ---------- */
  function dayKey(d) { return new Date(d).toLocaleDateString('sv-SE'); }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function sum(a, k) { return a.reduce(function (s, r) { return s + (Number(k ? r[k] : r) || 0); }, 0); }
  function avg(a) { return a.length ? sum(a) / a.length : null; }
  function pct(v, d) { return C.nf(d || 0).format(Math.abs(v) * 100) + ' %'; }
  function ore(p) { return C.ore(p) + ' öre'; }
  function hh(h) { return String(h).padStart(2, '0'); }
  function mer(v) { return v > 0 ? 'mer' : 'mindre'; }
  function dyrare(v) { return v > 0 ? 'dyrare' : 'billigare'; }

  /** Pris per hel timme för ett dygn: { h: pris } (snitt av kvartspriser). */
  function hourPrices(slots, key) {
    var acc = {};
    slots.forEach(function (s) { if (dayKey(s.t) === key) { var h = new Date(s.t).getHours(); (acc[h] = acc[h] || []).push(s.p); } });
    var out = {};
    Object.keys(acc).forEach(function (h) { out[h] = avg(acc[h]); });
    return out;
  }

  /** Observation: ton = bra | varning | info, vikt = sortering (högst först). */
  function obs(list, ton, vikt, text, detalj) { list.push({ ton: ton, vikt: vikt, text: text, detalj: detalj || '' }); }

  /* ---------- Läget nu ---------- */
  function laget() {
    var list = [], slots = C.prices(), cur = C.currentSlot(slots), today = dayKey(new Date());
    var todaySlots = slots.filter(function (s) { return dayKey(s.t) === today; });
    var todayAvg = avg(todaySlots.map(function (s) { return s.p; }));
    if (cur && todayAvg) {
      var d = cur.p / todayAvg - 1;
      if (Math.abs(d) >= 0.15) obs(list, d <= 0 ? 'bra' : cur.p < C.BILLIGT ? 'info' : 'varning', 9, 'Elpriset just nu är ' + pct(d) + ' ' + (d > 0 ? 'över' : 'under') + ' dagens snitt (' + ore(cur.p) + ' mot ' + ore(todayAvg) + ').',
        d > 0 && cur.p < C.BILLIGT ? 'Elen är ändå billig, under en krona.' : d > 0 ? 'Vänta med tvätt, disk och laddning om det går.' : 'Bra läge att köra det som kan flyttas.');
    }
    // Nästa billiga period inom 12 timmar
    var future = slots.filter(function (s) { var t = Date.parse(s.t); return t > Date.now() && t < Date.now() + 12 * 3600000; });
    if (cur && future.length) {
      var min = future.reduce(function (a, s) { return s.p < a.p ? s : a; }, future[0]);
      if (min.p < cur.p * 0.75) obs(list, 'info', 7, 'Priset sjunker till ' + ore(min.p) + ' kl. ' + C.hhmm(min.t) + (dayKey(min.t) !== today ? ' i natt' : '') + '.',
        'Det är ' + pct(1 - min.p / cur.p) + ' billigare än nu.');
    }
    // Imorgon mot idag
    var tom = dayKey(addDays(new Date(), 1));
    var tomAvg = avg(slots.filter(function (s) { return dayKey(s.t) === tom; }).map(function (s) { return s.p; }));
    if (tomAvg && todayAvg) {
      var dt = tomAvg / todayAvg - 1;
      obs(list, Math.abs(dt) < 0.1 || (dt > 0 && tomAvg < C.BILLIGT) ? 'info' : dt > 0 ? 'varning' : 'bra', Math.abs(dt) >= 0.2 ? 8 : 4,
        'Imorgon är elen i snitt ' + (Math.abs(dt) < 0.05 ? 'ungefär lika dyr som idag' : pct(dt) + ' ' + dyrare(dt) + ' än idag') + ' (' + ore(tomAvg) + ').');
    } else if (new Date().getHours() >= 14) {
      obs(list, 'info', 2, 'Morgondagens priser har inte kommit än. De brukar komma strax efter 13.');
    }
    // Gårdens förbrukning igår mot vanligt
    var hourly = C.hourlyRows();
    var byDay = {};
    hourly.forEach(function (r) { if (r.kwh != null) { var k = dayKey(r.from); (byDay[k] = byDay[k] || { kwh: 0, cost: 0, n: 0 }); byDay[k].kwh += r.kwh; byDay[k].cost += r.cost || 0; byDay[k].n++; } });
    var yk = dayKey(addDays(new Date(), -1)), y = byDay[yk];
    var others = Object.keys(byDay).filter(function (k) { return k !== yk && k !== today && byDay[k].n >= 22; });
    if (y && y.n >= 22 && others.length >= 4) {
      var normal = avg(others.map(function (k) { return byDay[k].kwh; })), dy = y.kwh / normal - 1;
      if (Math.abs(dy) >= 0.15) obs(list, dy > 0 ? 'varning' : 'bra', 6, 'Gården köpte ' + pct(dy) + ' ' + mer(dy) + ' el igår än vanligt (' + C.kwh(y.kwh, 0) + ' mot ' + C.kwh(normal, 0) + ').',
        'Kostnad igår ' + C.kr(y.cost) + '.');
    }
    // Ösystemet just nu
    var now = C.now && C.now(), v = now && now.vrm;
    if (v) {
      if (v.batterySoc != null && v.batterySoc < 30) obs(list, 'varning', 10, 'Batteriet i ösystemet är nere på ' + Math.round(v.batterySoc) + ' %.', 'Håll koll på det om det fortsätter sjunka.');
      if (v.pvPower != null && v.consumptionPower) {
        var cov = v.pvPower / v.consumptionPower;
        if (v.pvPower > 50) obs(list, cov >= 1 ? 'bra' : 'info', 5, 'Solen ger ' + C.nf(1).format(v.pvPower / 1000) + ' kW och täcker ' + (cov >= 1 ? 'hela' : pct(cov)) + ' av egenförbrukningen just nu.');
      }
      if (v.batteryPower != null && v.batteryPower < -50 && v.batterySoc != null && v.batterySoc < 60) {
        obs(list, 'info', 3, 'Batteriet laddar ur med ' + C.nf(1).format(-v.batteryPower / 1000) + ' kW.');
      }
    }
    // Diagram: priset kommande 12 timmar
    var chart = slots.filter(function (s) { var t = Date.parse(s.t); return t + 3600000 > Date.now() && t < Date.now() + 12 * 3600000; });
    return {
      list: list,
      diagram: chart.length ? { rubrik: 'Elpris kommande 12 timmar, öre/kWh', items: chart.map(function (s, i) {
        var d = new Date(s.t);
        return { v: s.p * 100, cls: s === cur ? 'cur ' + lv(s.p, todayAvg) : lv(s.p, todayAvg), label: d.getMinutes() === 0 && d.getHours() % 3 === 0 ? C.hhmm(s.t) : '', title: C.hhmm(s.t) + ': ' + ore(s.p) };
      }) } : null
    };
  }
  function lv(p, mean) { return !mean ? '' : p < C.BILLIGT || p < mean * 0.85 ? 'lv-cheap' : p > mean * 1.15 ? 'lv-exp' : 'lv-normal'; }

  /* ---------- Elpris ---------- */
  function elpris() {
    var list = [], slots = C.prices(), today = dayKey(new Date());
    var tp = hourPrices(slots, today), hours = Object.keys(tp).map(Number);
    var vals = hours.map(function (h) { return tp[h]; });
    // Jämför med senaste 14 dagarnas timpriser från Tibber
    var hist = {};
    C.hourlyRows().forEach(function (r) { if (r.unitPrice != null && dayKey(r.from) !== today) { var h = new Date(r.from).getHours(); (hist[h] = hist[h] || []).push(r.unitPrice); } });
    var histAvg = avg(Object.keys(hist).map(function (h) { return avg(hist[h]); }));
    if (vals.length >= 20) {
      var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals), mean = avg(vals);
      var hMin = hours[vals.indexOf(mn)], hMax = hours[vals.indexOf(mx)];
      obs(list, 'info', 8, 'Idag skiljer det ' + C.nf(0).format((mx - mn) * 100) + ' öre mellan billigaste (kl. ' + hh(hMin) + ', ' + ore(mn) + ') och dyraste timmen (kl. ' + hh(hMax) + ', ' + ore(mx) + ').',
        mx > mn * 2 ? 'Stor skillnad: det lönar sig att flytta förbrukning.' : 'Liten skillnad: det spelar mindre roll när du kör.');
      if (histAvg) {
        var d = mean / histAvg - 1;
        if (Math.abs(d) >= 0.1) obs(list, d <= 0 ? 'bra' : mean < C.BILLIGT ? 'info' : 'varning', 7, 'Dagens snittpris ' + ore(mean) + ' är ' + pct(d) + ' ' + (d > 0 ? 'högre' : 'lägre') + ' än de senaste två veckorna (' + ore(histAvg) + ').');
        else obs(list, 'info', 3, 'Dagens snittpris ' + ore(mean) + ' ligger nära de senaste två veckornas (' + ore(histAvg) + ').');
      }
      // Kvällstopp mot natt
      var kvall = avg([17, 18, 19, 20].map(function (h) { return tp[h]; }).filter(isFinite));
      var natt = avg([1, 2, 3, 4].map(function (h) { return tp[h]; }).filter(isFinite));
      if (kvall && natt && kvall > natt * 1.3) obs(list, 'info', 5, 'Kvällstimmarna 17–21 kostar i snitt ' + C.nf(0).format((kvall - natt) * 100) + ' öre mer per kWh än natten 01–05.');
      // Antal billiga timmar kvar idag
      var kvar = hours.filter(function (h) { return h >= new Date().getHours(); });
      var left = kvar.filter(function (h) { return tp[h] < C.BILLIGT || tp[h] < mean * 0.85; });
      if (left.length > 1 && left.length === kvar.length && left.every(function (h) { return tp[h] < C.BILLIGT; })) obs(list, 'bra', 4, 'Elen är billig resten av dagen, under en krona varje timme.');
      else if (left.length) obs(list, 'bra', 4, left.length + ' billiga timmar kvar idag: ' + left.map(hh).join(', ') + '.');
    }
    var tom = dayKey(addDays(new Date(), 1)), tq = hourPrices(slots, tom), tv = Object.keys(tq).map(function (h) { return tq[h]; });
    if (tv.length >= 20) {
      var tmin = Math.min.apply(null, tv), th = Object.keys(tq).filter(function (h) { return tq[h] === tmin; })[0];
      obs(list, 'info', 6, 'Imorgon är billigaste timmen kl. ' + hh(th) + ' (' + ore(tmin) + '), snitt ' + ore(avg(tv)) + '.');
      var neg = tv.filter(function (p) { return p <= 0.05; }).length;
      if (neg) obs(list, 'bra', 9, 'Imorgon har ' + neg + ' timmar nästan gratis el (under 5 öre).');
    }
    if (slots.some(function (s) { return s.p > 3; })) obs(list, 'varning', 10, 'Det finns timmar över 3 kr/kWh idag eller imorgon. Undvik stora laster då.');
    // Diagram: dagens pris mot snittet senaste 14 dagarna, per timme (skillnad i öre)
    var items = [];
    for (var h = 0; h < 24; h++) {
      if (tp[h] == null || !hist[h]) continue;
      var diff = (tp[h] - avg(hist[h])) * 100;
      items.push({ v: Math.abs(diff), cls: diff > 0 ? 'lv-exp' : 'lv-cheap', label: h % 3 === 0 ? hh(h) : '', title: 'kl. ' + hh(h) + ': idag ' + ore(tp[h]) + ', vanligt ' + ore(avg(hist[h])) + ' (' + (diff > 0 ? '+' : '−') + C.nf(0).format(Math.abs(diff)) + ' öre)' });
    }
    return { list: list, diagram: items.length ? { rubrik: 'Idag mot vanligt per timme, öre (orange = dyrare, turkos = billigare)', items: items } : null };
  }

  /* ---------- Historik ---------- */
  function historik() {
    var list = [], btn = document.querySelector('#history-range button.active');
    var days = btn ? Number(btn.dataset.days) || 30 : 30;
    var since = dayKey(addDays(new Date(), -days)), prevSince = dayKey(addDays(new Date(), -2 * days));
    var all = C.dailyRows().filter(function (r) { return r.kwh != null && r.date < dayKey(new Date()); });
    var rows = all.filter(function (r) { return r.date >= since; });
    var prev = all.filter(function (r) { return r.date >= prevSince && r.date < since; });
    if (!rows.length) return { list: [], diagram: null };
    var cost = sum(rows, 'cost'), kwh = sum(rows, 'kwh');
    if (prev.length >= rows.length * 0.8) {
      // Dela upp kostnadsändringen i förbrukning och pris (per dag, så olika antal dagar inte stör)
      var n1 = rows.length, n0 = prev.length;
      var k1 = kwh / n1, k0 = sum(prev, 'kwh') / n0, p1 = cost / kwh, p0 = sum(prev, 'cost') / sum(prev, 'kwh');
      var dc = k1 * p1 - k0 * p0, fromUse = (k1 - k0) * p0, fromPrice = k1 * (p1 - p0);
      if (Math.abs(dc) > 0.5) {
        var big = Math.abs(fromPrice) > Math.abs(fromUse) ? 'priset' : 'förbrukningen';
        obs(list, dc > 0 ? 'varning' : 'bra', 9, 'Kostnaden per dag ' + (dc > 0 ? 'ökade' : 'minskade') + ' med ' + C.kr(Math.abs(dc)) + ' mot perioden innan (' + C.kr(k1 * p1) + ' mot ' + C.kr(k0 * p0) + ').',
          'Mest på grund av ' + big + ': förbrukningen gav ' + (fromUse >= 0 ? '+' : '−') + C.kr(Math.abs(fromUse)) + ' och priset ' + (fromPrice >= 0 ? '+' : '−') + C.kr(Math.abs(fromPrice)) + ' per dag.');
      }
    }
    // Dyraste dagen och varför
    var max = rows.reduce(function (a, r) { return (r.cost || 0) > (a.cost || 0) ? r : a; }, rows[0]);
    var mk = kwh / rows.length, mp = cost / kwh;
    if (max && rows.length >= 5 && max.cost > cost / rows.length * 1.1) {
      var why = max.kwh > mk * 1.2 && max.cost / max.kwh > mp * 1.2 ? 'både hög förbrukning och högt pris'
        : max.kwh > mk * 1.2 ? 'hög förbrukning (' + C.kwh(max.kwh, 0) + ' mot snitt ' + C.kwh(mk, 0) + ')'
        : max.cost / max.kwh > mp * 1.2 ? 'högt pris (' + ore(max.cost / max.kwh) + ' mot snitt ' + ore(mp) + ')' : 'lite högre förbrukning och pris';
      obs(list, 'info', 7, 'Dyraste dagen var ' + C.dayName(max.date + 'T12:00') + ' med ' + C.kr(max.cost) + '.', 'Orsak: ' + why + '.');
    }
    // Vardag mot helg
    var wd = rows.filter(function (r) { var d = new Date(r.date + 'T12:00').getDay(); return d > 0 && d < 6; });
    var we = rows.filter(function (r) { var d = new Date(r.date + 'T12:00').getDay(); return d === 0 || d === 6; });
    if (wd.length >= 3 && we.length >= 2) {
      var dw = avg(we.map(function (r) { return r.kwh; })) / avg(wd.map(function (r) { return r.kwh; })) - 1;
      if (Math.abs(dw) >= 0.08) obs(list, 'info', 5, 'Helgdagar förbrukar gården ' + pct(dw) + ' ' + mer(dw) + ' el än vardagar.');
    }
    // Trend inom perioden: första halvan mot andra
    if (rows.length >= 10) {
      var half = Math.floor(rows.length / 2), a = avg(rows.slice(0, half).map(function (r) { return r.kwh; })), b = avg(rows.slice(half).map(function (r) { return r.kwh; }));
      var dtr = b / a - 1;
      if (Math.abs(dtr) >= 0.1) obs(list, dtr > 0 ? 'varning' : 'bra', 6, 'Förbrukningen ' + (dtr > 0 ? 'ökar' : 'minskar') + ' under perioden: ' + pct(dtr) + ' ' + (dtr > 0 ? 'mer' : 'mindre') + ' per dag i andra halvan.',
        dtr > 0 && new Date().getMonth() >= 9 ? 'Troligen kylan, det blir mer uppvärmning mot vintern.' : '');
    }
    // Ösystemets kostnad
    var isl = rows.filter(function (r) { return r.islandCost != null; });
    if (isl.length >= 3) obs(list, 'info', 4, 'Egenförbrukningen hade kostat ' + C.kr(sum(isl, 'islandCost') / isl.length) + ' per dag på gårdens el.', 'Det är ' + pct(sum(isl, 'islandCost') / isl.length / (cost / rows.length)) + ' av gårdens egen elkostnad.');
    // Diagram: snittkostnad per veckodag
    var names = ['sön', 'mån', 'tis', 'ons', 'tors', 'fre', 'lör'], by = [[], [], [], [], [], [], []];
    rows.forEach(function (r) { by[new Date(r.date + 'T12:00').getDay()].push(r.cost || 0); });
    var order = [1, 2, 3, 4, 5, 6, 0].filter(function (d) { return by[d].length; });
    return {
      list: list,
      diagram: order.length >= 5 ? { rubrik: 'Snittkostnad per veckodag', items: order.map(function (d) {
        return { v: avg(by[d]), cls: d === 0 || d === 6 ? 'lv-exp' : '', label: names[d], title: names[d] + ': ' + C.kr(avg(by[d])) + ' i snitt (' + by[d].length + ' dagar)' };
      }) } : null
    };
  }

  /* ---------- Analys ---------- */
  function analys() {
    var list = [], now = new Date(), ym = dayKey(now).slice(0, 7);
    var daily = C.dailyRows().filter(function (r) { return r.kwh != null && r.date < dayKey(now); });
    var cur = daily.filter(function (r) { return r.date.slice(0, 7) === ym; });
    var prevYm = dayKey(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7);
    var prev = daily.filter(function (r) { return r.date.slice(0, 7) === prevYm; });
    if (cur.length) {
      var recent = daily.slice(-7), perDay = sum(recent, 'cost') / recent.length;
      var dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
      var fc = sum(cur, 'cost') + (dim - cur.length) * perDay;
      if (prev.length >= 25) {
        var d = fc / sum(prev, 'cost') - 1;
        obs(list, d > 0.05 ? 'varning' : d < -0.05 ? 'bra' : 'info', 9, 'Månaden ser ut att landa på ' + C.nf(0).format(fc) + ' kr, ' + (Math.abs(d) < 0.05 ? 'ungefär som' : pct(d) + ' ' + (d > 0 ? 'mer än' : 'mindre än')) + ' förra månaden (' + C.nf(0).format(sum(prev, 'cost')) + ' kr).');
      } else obs(list, 'info', 8, 'Månaden ser ut att landa på ' + C.nf(0).format(fc) + ' kr i nuvarande takt.');
    }
    // Prisfångst senaste 14 dagarna
    var hourly = C.hourlyRows().filter(function (r) { return r.kwh != null && r.unitPrice != null && dayKey(r.from) !== dayKey(now); });
    var byDay = {};
    hourly.forEach(function (r) { var k = dayKey(r.from); (byDay[k] = byDay[k] || []).push(r); });
    var paid = 0, flat = 0, topShare = [];
    Object.keys(byDay).forEach(function (k) {
      var h = byDay[k]; if (h.length < 20) return;
      var mean = avg(h.map(function (r) { return r.unitPrice; }));
      paid += sum(h, 'cost'); flat += sum(h, 'kwh') * mean;
      var sorted = h.slice().sort(function (a, b) { return b.unitPrice - a.unitPrice; }).slice(0, 4);
      topShare.push(sum(sorted, 'kwh') / sum(h, 'kwh'));
    });
    if (flat) {
      var cap = paid / flat - 1;
      obs(list, cap <= 0 ? 'bra' : 'varning', 7, cap <= 0 ? 'Gården betalar ' + pct(cap, 1) + ' under dygnens medelpris. Förbrukningen ligger redan bra i tid.'
        : 'Gården betalar ' + pct(cap, 1) + ' över dygnens medelpris, alltså förbrukar mer när det är dyrt.', 'Senaste ' + Object.keys(byDay).length + ' dagarna.');
    }
    if (topShare.length >= 5) {
      var ts = avg(topShare);
      if (ts > 4 / 24 * 1.25) obs(list, 'varning', 6, pct(ts) + ' av gårdens el köps under dygnets 4 dyraste timmar (jämnt fördelat vore 17 %).', 'Där finns mest att spara genom att flytta förbrukning.');
    }
    // Ösystemets kostnad trend
    var isl = daily.filter(function (r) { return r.islandCost != null; });
    if (isl.length >= 10) {
      var a = avg(isl.slice(-7).map(function (r) { return r.islandCost; })), b = avg(isl.slice(-14, -7).map(function (r) { return r.islandCost; }));
      if (b) {
        var di = a / b - 1;
        obs(list, Math.abs(di) < 0.1 ? 'info' : di > 0 ? 'varning' : 'bra', 5, 'Egenförbrukning: ' + C.kr(a) + ' per dag senaste veckan' + (Math.abs(di) >= 0.1 ? ', ' + pct(di) + ' ' + mer(di) + ' än veckan innan.' : ', samma nivå som veckan innan.'));
      }
    }
    // Sol i ösystemet denna månad mot förra året samma månad
    var solCur = sum(cur, 'solar'), ly = daily.filter(function (r) { return r.date.slice(0, 7) === (now.getFullYear() - 1) + ym.slice(4); });
    if (cur.length && ly.length >= 25 && sum(ly, 'solar') > 1) {
      var solPerDay = solCur / cur.length, lyPer = sum(ly, 'solar') / ly.length, ds = solPerDay / lyPer - 1;
      if (Math.abs(ds) >= 0.15) obs(list, ds > 0 ? 'bra' : 'info', 4, 'Solen ger ' + pct(ds) + ' ' + mer(ds) + ' per dag än samma månad i fjol.');
    }
    // Diagram: kostnad per vecka, senaste 8 veckorna
    var weeks = {};
    daily.forEach(function (r) {
      var d = new Date(r.date + 'T12:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      var k = dayKey(d); (weeks[k] = weeks[k] || { cost: 0, n: 0 }); weeks[k].cost += r.cost || 0; weeks[k].n++;
    });
    var wk = Object.keys(weeks).sort().slice(-8);
    return {
      list: list,
      diagram: wk.length >= 3 ? { rubrik: 'Gårdens kostnad per vecka', items: wk.map(function (k, i) {
        var w = weeks[k];
        return { v: w.cost, cls: w.n < 7 ? 'lv-normal' : '', label: 'v' + isoWeek(k), title: 'Vecka ' + isoWeek(k) + ': ' + C.kr(w.cost) + (w.n < 7 ? ' (' + w.n + ' dagar)' : '') };
      }) } : null
    };
  }
  function isoWeek(key) {
    var d = new Date(key + 'T12:00'); d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
    var w1 = new Date(d.getFullYear(), 0, 4);
    return 1 + Math.round(((d - w1) / 86400000 - 3 + ((w1.getDay() + 6) % 7)) / 7);
  }

  /* ---------- Rita kortet ---------- */
  var KORT = { 'insikt': laget, 'insikt-pris': elpris, 'insikt-hist': historik, 'insikt-analys': analys };   // data-id på El och El > Analys
  var TON = { bra: 'Bra', varning: 'Obs', info: 'Info' };

  function rita(id) {
    var kort = HubKort.visad(id === 'insikt' ? 'el' : 'elanalys', id);
    if (!kort) return;
    var host = kort.querySelector('.insikt');
    var res = KORT[id]();
    var list = res.list.sort(function (a, b) { return b.vikt - a.vikt; });
    var storlek = kort.dataset.storlek || (kort.classList.contains('liten') ? 'liten' : '');
    var max = storlek === 'liten' ? 1 : storlek === 'bred' ? 3 : 6;
    // Visning i kugghjulet: Auto | Lista | Växlande | Diagram | Nyckeltal (web/visning.js)
    if (window.HubVisning) {
      var obsAntal = list.filter(function (o) { return o.ton === 'varning'; }).length;
      var top = res.diagram ? Math.max.apply(null, res.diagram.items.map(function (i) { return i.v || 0; })) : 0;
      var m = { varde: String(list.length), under: (list.length === 1 ? 'observation' : 'observationer') + (obsAntal ? ' · ' + obsAntal + ' att se upp med' : ''),
        rader: list.map(function (o) { return { cls: 'ins-' + o.ton, tagg: TON[o.ton], text: o.text, detalj: o.detalj }; }),
        graf: res.diagram ? res.diagram.items : null, fmt: function (x) { return C.nf(top < 5 ? 1 : 0).format(x); } };
      if (HubVisning.rita(host, m)) return;
    }
    var nodes = [];
    if (!list.length) nodes.push(C.el('p', 'dov', 'Inga särskilda observationer just nu. Mer syns när det finns några dagars data.'));
    var ul = C.el('ul', 'insikt-lista');
    list.slice(0, max).forEach(function (o) {
      var li = C.el('li', 'ins-' + o.ton);
      li.appendChild(C.el('span', 'ins-tag', TON[o.ton]));
      var t = C.el('div', 'ins-text');
      t.appendChild(C.el('div', null, o.text));
      if (o.detalj && storlek !== 'liten') t.appendChild(C.el('div', 'ins-detalj', o.detalj));
      li.appendChild(t);
      ul.appendChild(li);
    });
    if (list.length) nodes.push(ul);
    var visaDiagram = res.diagram && storlek !== 'liten' && storlek !== 'bred';
    if (visaDiagram) {
      nodes.push(C.el('div', 'ins-rub', res.diagram.rubrik));
      var ch = C.el('div', 'chart ins-chart');
      ch.id = 'chart-' + id;
      nodes.push(ch);
    }
    if (list.length > max) nodes.push(C.el('p', 'dov small', '+ ' + (list.length - max) + ' till. Gör kortet större för att se alla.'));
    host.replaceChildren.apply(host, nodes);
    if (visaDiagram) {
      var top = Math.max.apply(null, res.diagram.items.map(function (i) { return i.v || 0; }));
      C.barChart('chart-' + id, res.diagram.items, { fmt: function (x) { return C.nf(top < 5 ? 1 : 0).format(x); }, title: res.diagram.rubrik });
    }
  }

  window.HubInsikt = {
    render: function (core) {
      C = core;
      Object.keys(KORT).forEach(function (id) { try { rita(id); } catch (err) { console.warn('Insikter:', err); } });
    }
  };
})();
