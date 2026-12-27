/* Savidden Hub – elanalyserna på fliken El och dess underflik Analys. Räknar bara på data som redan finns lokalt i webbläsaren. */
(function () {
  'use strict';

  var ui = { trendMetric: 'cost', solarRange: 'month', islandRange: '30', bound: false };
  var C; // hjälpfunktioner från app.js

  /* ---------- Datum och summor ---------- */
  function dayKey(d) { return new Date(d).toLocaleDateString('sv-SE'); } // ÅÅÅÅ-MM-DD lokal tid
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function sum(rows, k) { return rows.reduce(function (a, r) { return a + (Number(r[k]) || 0); }, 0); }
  function avg(arr) { return arr.length ? arr.reduce(function (a, b) { return a + b; }, 0) / arr.length : null; }
  function pct(v) { return v == null || !isFinite(v) ? '–' : C.nf(0).format(v * 100) + ' %'; }
  function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }
  function monthName(ym) {
    var p = ym.split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, 1).toLocaleDateString('sv-SE', { month: 'long', year: 'numeric' });
  }
  function shortMonth(ym) {
    var p = ym.split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, 1).toLocaleDateString('sv-SE', { month: 'short' }).replace('.', '');
  }
  function signed(v, fmt) { return v == null ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v)); }

  /** Elpris per hel timme (snitt av kvartspriser om sådana finns). { "ÅÅÅÅ-MM-DD|HH": pris } */
  function hourlyPrices(slots) {
    var acc = {};
    slots.forEach(function (s) {
      var d = new Date(s.t), k = dayKey(d) + '|' + d.getHours();
      (acc[k] = acc[k] || []).push(s.p);
    });
    var out = {};
    Object.keys(acc).forEach(function (k) { out[k] = avg(acc[k]); });
    return out;
  }

  /**
   * Typisk köpt el per timme på dygnet, separat för vardag och helg, från de senaste 14 dagarna.
   * Faller tillbaka på alla dagar om en grupp har för lite data.
   */
  function usageProfile(hourly) {
    var g = { all: [], wd: [], we: [] };
    for (var h = 0; h < 24; h++) { g.all[h] = []; g.wd[h] = []; g.we[h] = []; }
    var today = dayKey(new Date());
    hourly.forEach(function (r) {
      if (r.kwh == null) return;
      var d = new Date(r.from);
      if (dayKey(d) === today) return; // dagens timmar är ofullständiga
      var h = d.getHours(), we = d.getDay() === 0 || d.getDay() === 6;
      g.all[h].push(r.kwh); (we ? g.we : g.wd)[h].push(r.kwh);
    });
    function pick(group, h) { return group[h].length >= 2 ? avg(group[h]) : avg(g.all[h]); }
    return {
      days: Math.round(g.all.reduce(function (a, x) { return a + x.length; }, 0) / 24),
      kwhAt: function (date, h) {
        var day = new Date(date).getDay();
        return pick(day === 0 || day === 6 ? g.we : g.wd, h);
      }
    };
  }

  /** Kostnad för ett dygn: verkliga timmar från Tibber, resten prognos = typisk förbrukning × timpris. */
  function dayEstimate(date, hourly, hp, profile) {
    var key = dayKey(date), actual = {};
    hourly.forEach(function (r) { if (dayKey(r.from) === key && r.kwh != null) actual[new Date(r.from).getHours()] = r; });
    var hours = [], cost = 0, kwh = 0, actualCost = 0, actualKwh = 0, missingPrice = 0;
    for (var h = 0; h < 24; h++) {
      var a = actual[h], price = hp[key + '|' + h];
      if (a) {
        cost += a.cost || 0; kwh += a.kwh; actualCost += a.cost || 0; actualKwh += a.kwh;
        hours.push({ h: h, kwh: a.kwh, cost: a.cost, price: a.unitPrice, actual: true });
      } else {
        var k = profile.kwhAt(date, h);
        if (price == null || k == null) { missingPrice++; hours.push({ h: h, kwh: k, cost: null, price: price, actual: false }); continue; }
        cost += k * price; kwh += k;
        hours.push({ h: h, kwh: k, cost: k * price, price: price, actual: false });
      }
    }
    return {
      key: key, cost: cost, kwh: kwh, actualCost: actualCost, actualKwh: actualKwh,
      actualHours: Object.keys(actual).length, complete: missingPrice === 0, hours: hours
    };
  }

  /* ---------- Idag och imorgon ---------- */
  function renderDay() {
    var hourly = C.hourlyRows(), slots = C.prices(), hp = hourlyPrices(slots), profile = usageProfile(hourly);
    var now = new Date(), tomorrow = addDays(now, 1);
    var hasTomorrow = slots.some(function (s) { return dayKey(s.t) === dayKey(tomorrow); });
    var t = dayEstimate(now, hourly, hp, profile);
    var m = hasTomorrow ? dayEstimate(tomorrow, hourly, hp, profile) : null;
    var yRows = hourly.filter(function (r) { return dayKey(r.from) === dayKey(addDays(now, -1)); });

    if (!profile.days) {
      C.fill('an-day-cards', [C.card('Prognos', '–', 'Behöver några dagars timdata från Tibber')]);
      C.fill('an-day-chart', []); $('an-day-note').textContent = '';
      return;
    }
    C.fill('an-day-cards', [
      C.card('Idag, prognos', C.kr(t.cost), C.kwh(t.kwh) + (t.actualHours ? ' · ' + C.kr(t.actualCost) + ' hittills' : '')),
      C.card('Imorgon, prognos', m ? C.kr(m.cost) : '–', m ? C.kwh(m.kwh) + ' · snittpris ' + C.ore(m.kwh ? m.cost / m.kwh : null) + ' öre' : 'Priserna kommer ca 13:00'),
      C.card('Igår', yRows.length ? C.kr(sum(yRows, 'cost')) : '–', yRows.length ? C.kwh(sum(yRows, 'kwh')) + ' (' + yRows.length + ' timmar)' : 'Ingen timdata ännu'),
      C.card('Typiskt dygn', C.kwh(t.kwh, 0), 'köpt el, snitt av ' + profile.days + ' dagar')
    ]);

    var items = [];
    [t, m].filter(Boolean).forEach(function (d, di) {
      d.hours.forEach(function (x) {
        items.push({
          v: x.cost || 0, cls: x.actual ? 'actual' : 'forecast', sep: di > 0 && x.h === 0,
          label: x.h % (document.documentElement.dataset.mode === 'mobile' ? 6 : 3) === 0 ? String(x.h).padStart(2, '0') : '',
          title: (di ? 'Imorgon ' : 'Idag ') + String(x.h).padStart(2, '0') + ':00 – ' + (x.actual ? 'verklig' : 'prognos') +
            ': ' + C.kr(x.cost) + ', ' + C.kwh(x.kwh, 2) + ' à ' + C.ore(x.price) + ' öre'
        });
      });
    });
    C.barChart('an-day-chart', items, { fmt: function (v) { return C.nf(1).format(v); }, title: 'Kostnad per timme idag och imorgon' });
    $('an-day-note').textContent = 'Blå staplar är verklig förbrukning från Tibber, grå är prognos. ' +
      (t.actualHours ? '' : 'Tibber har inte fått dagens mätvärden ännu, så hela idag är prognos. ') +
      'Gäller gårdens el via Tibber (solcellsinstallationen ingår inte).';
  }

  /* ---------- Månaden ---------- */
  function renderMonth() {
    var rows = C.dailyRows().filter(function (r) { return r.kwh != null; });
    var now = new Date(), ym = dayKey(now).slice(0, 7), y = now.getFullYear(), mo = now.getMonth();
    var prevYm = dayKey(new Date(y, mo - 1, 1)).slice(0, 7), lastYearYm = (y - 1) + ym.slice(4);
    var cur = rows.filter(function (r) { return r.date.slice(0, 7) === ym; });
    var prev = rows.filter(function (r) { return r.date.slice(0, 7) === prevYm; });
    var ly = rows.filter(function (r) { return r.date.slice(0, 7) === lastYearYm; });
    $('an-month-title').textContent = monthName(ym);
    if (!cur.length) { C.fill('an-month-cards', [C.card('Månaden', '–', 'Ingen dagsdata ännu')]); return; }

    var lastDate = cur[cur.length - 1].date, dayNo = Number(lastDate.slice(8));
    var dim = daysInMonth(y, mo), remaining = dim - dayNo;
    var recent = rows.slice(-7), perDay = sum(recent, 'cost') / recent.length;
    var costSoFar = sum(cur, 'cost'), forecast = costSoFar + remaining * perDay;
    var prevSamePeriod = prev.filter(function (r) { return Number(r.date.slice(8)) <= dayNo; });
    var diffPrev = prevSamePeriod.length ? costSoFar - sum(prevSamePeriod, 'cost') : null;

    C.fill('an-month-cards', [
      C.card('Hittills', C.kr(costSoFar), C.kwh(sum(cur, 'kwh'), 0) + ' köpt t.o.m. ' + Number(lastDate.slice(8)) + ' ' + ['januari','februari','mars','april','maj','juni','juli','augusti','september','oktober','november','december'][Number(lastDate.slice(5, 7)) - 1]),
      C.card('Prognos hela månaden', C.kr(forecast), remaining ? 'Köpt el från Tibber, utan nätavgift. Resterande ' + remaining + ' dagar à ' + C.kr(perDay) + ' (snitt senaste 7 dagarna)' : 'Månaden är klar'),
      C.card('Mot förra månaden', diffPrev == null ? '–' : signed(diffPrev, C.kr),
        prev.length ? 'Samma datum. Hela ' + shortMonth(prevYm) + ': ' + C.kr(sum(prev, 'cost')) : 'Ingen data', diffPrev == null ? '' : diffPrev > 0 ? 'bad' : 'good'),
      C.card('Samma månad i fjol', ly.length ? C.kr(sum(ly, 'cost')) : '–',
        ly.length ? C.kwh(sum(ly, 'kwh'), 0) + ', prognos ' + signed(forecast - sum(ly, 'cost'), C.kr) : 'Ingen data från ' + monthName(lastYearYm)),
      C.card('Snittpris köpt', C.ore(sum(cur, 'kwh') ? costSoFar / sum(cur, 'kwh') : null) + ' öre',
        prev.length && sum(prev, 'kwh') ? 'Förra månaden ' + C.ore(sum(prev, 'cost') / sum(prev, 'kwh')) + ' öre' : 'per kWh')
    ]);
  }

  /* ---------- Trend 13 månader ---------- */
  function monthAgg(rows) {
    var map = {};
    rows.forEach(function (r) {
      var m = r.date.slice(0, 7), a = map[m] = map[m] || { m: m, cost: 0, kwh: 0, solar: 0, island: 0, sold: 0, profit: 0, gridToBattery: 0, vrm: false };
      a.cost += r.cost || 0; a.kwh += r.kwh || 0; a.solar += r.solar || 0;
      a.sold += r.soldKwh || 0; a.profit += r.profit || 0; a.gridToBattery += r.gridToBattery || 0;
      if (r.solar != null) a.vrm = true;
      a.island += (r.solarToHouse || 0) + (r.batteryToHouse || 0) + (r.gridToHouse || 0);
    });
    return Object.keys(map).sort().map(function (k) { return map[k]; });
  }

  function renderTrend() {
    var months = monthAgg(C.dailyRows()), metric = ui.trendMetric;
    var def = {
      cost: { v: function (a) { return a.cost; }, f: C.kr, axis: function (x) { return C.nf(0).format(x); } },
      kwh: { v: function (a) { return a.kwh; }, f: function (x) { return C.kwh(x, 0); }, axis: function (x) { return C.nf(0).format(x); } },
      solar: { v: function (a) { return a.solar; }, f: function (x) { return C.kwh(x, 0); }, axis: function (x) { return C.nf(0).format(x); }, cls: 'solar' },
      island: { v: function (a) { return a.island; }, f: function (x) { return C.kwh(x, 0); }, axis: function (x) { return C.nf(0).format(x); }, cls: 'battery' }
    }[metric];
    var thisYm = dayKey(new Date()).slice(0, 7);
    C.barChart('an-trend-chart', months.map(function (a, i) {
      var v = def.v(a);
      return {
        v: v, cls: (def.cls || '') + (a.m === thisYm ? ' now' : ''),
        label: document.documentElement.dataset.mode === 'mobile' && (months.length - 1 - i) % 3 ? '' :
          shortMonth(a.m) + (i === 0 || a.m.slice(5) === '01' ? ' ' + a.m.slice(2, 4) : ''),
        title: monthName(a.m) + ': ' + def.f(v) + (a.m === thisYm ? ' (hittills)' : '')
      };
    }), { fmt: def.axis, title: 'Trend per månad' });
  }

  /* ---------- Ösystemet (Victron) ----------
   * Victron är en fristående solcellsinstallation, helt skild från gårdens el via Tibber.
   * Värdet räknas därför som vad ösystemets egen last hade kostat på gårdens el (Tibbers snittpris den dagen).
   * Inget av det påverkar Tibbers förbrukning, och överskott av sol kan inte säljas.
   */
  function renderSolar() {
    var rows = C.dailyRows(), today = new Date(), since;
    if (ui.solarRange === 'month') since = dayKey(today).slice(0, 7) + '-01';
    else since = dayKey(addDays(today, -Number(ui.solarRange)));
    rows = rows.filter(function (r) { return r.date >= since; });
    var vrmRows = rows.filter(function (r) { return r.solar != null; });
    if (!vrmRows.length) { C.fill('an-solar-cards', [C.card('Ösystemet', '–', 'Ingen data från VRM för perioden')]); return; }

    var periodPrice = sum(rows, 'kwh') ? sum(rows, 'cost') / sum(rows, 'kwh') : null;
    var value = 0;
    vrmRows.forEach(function (r) {
      var price = r.kwh ? r.cost / r.kwh : periodPrice;
      if (price != null) value += islandOwn(r) * price;
    });
    var solar = sum(vrmRows, 'solar'), toLoad = sum(vrmRows, 'solarToHouse'), toBatt = sum(vrmRows, 'solarToBattery');
    var battLoad = sum(vrmRows, 'batteryToHouse'), extLoad = sum(vrmRows, 'gridToHouse'), extBatt = sum(vrmRows, 'gridToBattery');
    var load = toLoad + battLoad + extLoad, nDays = vrmRows.length;
    var cards = [
      C.card('Värde av ösystemet', C.kr(value), 'vad lasten hade kostat på gårdens el (' + C.ore(periodPrice) + ' öre/kWh i snitt)', 'good'),
      C.card('Egenförbrukning', C.kwh(load, 0), C.kwh(load / nDays, 1) + ' per dag i snitt'),
      C.card('Solproduktion', C.kwh(solar, 0), 'Direkt till last ' + C.kwh(toLoad, 0) + ', till batteri ' + C.kwh(toBatt, 0)),
      C.card('Täckt av sol och batteri', pct(load ? (toLoad + battLoad) / load : null), extLoad ? 'Resten, ' + C.kwh(extLoad, 0) + ', från extern källa' : 'av ösystemets förbrukning')
    ];
    if (extLoad + extBatt > 0.5) cards.push(C.card('Extern laddning', C.kwh(extLoad + extBatt, 0), 'in via AC-ingången (t.ex. elverk eller laddare)'));
    C.fill('an-solar-cards', cards);
  }
  /** Ösystemets last som täcktes av sol eller batteri (batteriladdning utifrån räknas bort). */
  function islandOwn(r) {
    return (r.solarToHouse || 0) + Math.max(0, (r.batteryToHouse || 0) - (r.gridToBattery || 0));
  }

  /* ---------- Kostnad för egenförbrukningen ----------
   * Per dag: ösystemets last (VRM "house") × gårdens elpris samma timme.
   *  1. islandCost från servern (räknad med sparade kvartspriser eller Tibbers timpris)
   *  2. annars från lokala timrader (idag: dagens kvartspriser, annars Tibbers timpris)
   *  3. annars uppskattning: dygnets last × gårdens snittpris den dagen
   */
  function islandLoad(r) {
    if (r.house != null) return r.house;
    if (r.solar == null && r.gridToHouse == null) return null;
    return (r.solarToHouse || 0) + (r.batteryToHouse || 0) + (r.gridToHouse || 0);
  }
  function islandDays(sinceKey) {
    var daily = {}, byDay = {}, hp = hourlyPrices(C.prices()), todayKey = dayKey(new Date());
    C.dailyRows().forEach(function (r) { if (r.date >= sinceKey) daily[r.date] = r; });
    C.hourlyRows().forEach(function (r) {
      var k = dayKey(r.from);
      if (k >= sinceKey) (byDay[k] = byDay[k] || []).push(r);
    });
    var keys = Object.keys(daily).concat(Object.keys(byDay)).filter(function (k, i, a) { return a.indexOf(k) === i; }).sort();
    return keys.map(function (k) {
      var d = daily[k] || {}, hrs = byDay[k] || [];
      var own = (d.solarToHouse || 0) + (d.batteryToHouse || 0), load = islandLoad(d);
      var out = { date: k, today: k === todayKey, ownShare: load ? own / load : null };
      if (d.islandCost != null && d.islandHours >= 20 && k !== todayKey) {
        out.kwh = d.islandKwh; out.cost = d.islandCost; out.how = d.islandQuarterHours >= 12 ? 'kvart' : 'timme';
        return out;
      }
      var kwh = 0, cost = 0, n = 0;
      hrs.forEach(function (r) {
        if (r.house == null) return;
        var h = new Date(r.from).getHours(), price = hp[k + '|' + h];
        if (price == null) price = r.unitPrice;
        if (price == null) return;
        kwh += r.house; cost += r.house * price; n++;
      });
      if (n >= 20 || (k === todayKey && n)) { out.kwh = kwh; out.cost = cost; out.how = k === todayKey ? 'idag' : 'timme'; out.hours = n; return out; }
      var price = d.kwh ? d.cost / d.kwh : null;
      if (load != null && price != null) { out.kwh = load; out.cost = load * price; out.how = 'uppskattad'; return out; }
      return null;
    }).filter(Boolean);
  }

  function renderIsland() {
    var range = Number(ui.islandRange), today = new Date();
    var all = islandDays(dayKey(addDays(today, -Math.max(range, 62))));
    var days = all.filter(function (d) { return d.date >= dayKey(addDays(today, -range)); });
    var done = days.filter(function (d) { return !d.today; });
    if (!days.length) {
      C.fill('an-island-cards', [C.card('Kostnad per dag', '–', 'Ingen data från VRM ännu')]);
      C.fill('an-island-chart', []);
      return;
    }
    var perDay = done.length ? sum(done, 'cost') / done.length : null;
    var kwhDay = done.length ? sum(done, 'kwh') / done.length : null;
    var yest = all.filter(function (d) { return d.date === dayKey(addDays(today, -1)); })[0];
    var tdy = all.filter(function (d) { return d.today; })[0];
    var ym = dayKey(today).slice(0, 7), month = all.filter(function (d) { return d.date.slice(0, 7) === ym; });
    var monthDone = month.filter(function (d) { return !d.today; });
    var dim = daysInMonth(today.getFullYear(), today.getMonth());
    var monthForecast = perDay == null ? null : sum(monthDone, 'cost') + (dim - monthDone.length) * perDay;
    var est = days.filter(function (d) { return d.how === 'uppskattad'; }).length;
    C.fill('an-island-cards', [
      C.card('Igår', yest ? C.kr(yest.cost) : '–', yest ? C.kwh(yest.kwh) + ' · ' + C.ore(yest.kwh ? yest.cost / yest.kwh : null) + ' öre/kWh' + (yest.how === 'uppskattad' ? ' (uppskattat)' : '') : 'Ingen data'),
      C.card('Idag hittills', tdy ? C.kr(tdy.cost) : '–', tdy ? C.kwh(tdy.kwh) + (tdy.hours ? ' på ' + tdy.hours + ' timmar' : '') : 'Väntar på timdata'),
      C.card('Snitt per dag', C.kr(perDay), C.kwh(kwhDay) + ' per dag, ' + done.length + ' dagar' + (est ? ' (' + est + ' uppskattade)' : '')),
      C.card(monthName(ym), monthForecast == null ? '–' : C.nf(0).format(monthForecast) + ' kr', 'prognos, hittills ' + C.kr(sum(monthDone, 'cost'))),
      C.card('Per år i nuvarande takt', perDay == null ? '–' : C.nf(0).format(perDay * 365) + ' kr', 'snitt per dag × 365')
    ]);

    var items;
    if (range <= 31) {
      items = days.map(function (d, i) {
        return {
          v: d.cost, cls: d.today ? 'now' : d.how === 'uppskattad' ? 'forecast' : 'battery',
          label: i % (document.documentElement.dataset.mode === 'mobile' ? 7 : 3) === 0 ? Number(d.date.slice(8)) + ' ' + ['januari','februari','mars','april','maj','juni','juli','augusti','september','oktober','november','december'][Number(d.date.slice(5, 7)) - 1].slice(0, 3) : '',
          title: d.date + ': ' + C.kr(d.cost) + ', ' + C.kwh(d.kwh) + ' (' + ({ kvart: 'kvartspriser', timme: 'timpriser', idag: 'hittills idag', uppskattad: 'uppskattat med dagens snittpris' })[d.how] + ')' +
            (d.ownShare != null ? ', sol/batteri täckte ' + pct(d.ownShare) : '')
        };
      });
    } else {
      var months = {};
      days.forEach(function (d) { var m = d.date.slice(0, 7); var a = months[m] = months[m] || { cost: 0, kwh: 0, n: 0 }; a.cost += d.cost; a.kwh += d.kwh; a.n++; });
      items = Object.keys(months).sort().map(function (m, i, arr) {
        var a = months[m];
        return {
          v: a.cost / a.n, cls: m === ym ? 'now' : 'battery',
          label: document.documentElement.dataset.mode === 'mobile' && (arr.length - 1 - i) % 3 ? '' : shortMonth(m),
          title: monthName(m) + ': ' + C.kr(a.cost / a.n) + ' per dag i snitt, totalt ' + C.kr(a.cost) + ', ' + C.kwh(a.kwh, 0)
        };
      });
    }
    C.barChart('an-island-chart', items, { fmt: function (v) { return C.nf(range <= 31 ? 1 : 0).format(v); }, title: range <= 31 ? 'Kostnad per dag' : 'Snittkostnad per dag och månad' });
  }

  /* ---------- Dygnsprofil och prisfångst ---------- */
  function renderProfile() {
    var hourly = C.hourlyRows().filter(function (r) { return r.kwh != null && dayKey(r.from) !== dayKey(new Date()); });
    if (!hourly.length) { C.fill('an-profile-chart', []); C.fill('an-profile-cards', [C.card('Dygnsprofil', '–', 'Ingen timdata ännu')]); return; }
    var byH = [];
    for (var h = 0; h < 24; h++) byH[h] = { kwh: [], price: [], cost: 0 };
    var days = {};
    hourly.forEach(function (r) {
      var x = byH[new Date(r.from).getHours()];
      x.kwh.push(r.kwh); if (r.unitPrice != null) x.price.push(r.unitPrice); x.cost += r.cost || 0;
      var d = days[dayKey(r.from)] = days[dayKey(r.from)] || { kwh: 0, cost: 0, prices: [] };
      d.kwh += r.kwh; d.cost += r.cost || 0; if (r.unitPrice != null) d.prices.push(r.unitPrice);
    });
    var totalCost = byH.reduce(function (a, x) { return a + x.cost; }, 0);
    C.barChart('an-profile-chart', byH.map(function (x, h) {
      var k = avg(x.kwh), p = avg(x.price);
      return {
        v: k, label: h % (document.documentElement.dataset.mode === 'mobile' ? 6 : 3) === 0 ? String(h).padStart(2, '0') : '',
        cls: p != null && p > avgAll(byH) * 1.15 ? 'now' : '',
        title: String(h).padStart(2, '0') + ':00 – ' + C.kwh(k, 2) + ' i snitt, ' + C.ore(p) + ' öre/kWh, ' +
          pct(totalCost ? x.cost / totalCost : null) + ' av kostnaden'
      };
    }), { fmt: function (v) { return C.nf(1).format(v); }, title: 'Köpt el per timme på dygnet' });

    // Prisfångst: ert förbrukningsvägda pris mot dygnets rena medelpris
    var paid = 0, kwhAll = 0, flat = 0;
    Object.keys(days).forEach(function (k) {
      var d = days[k];
      if (!d.prices.length || !d.kwh) return;
      paid += d.cost; kwhAll += d.kwh; flat += avg(d.prices) * d.kwh;
    });
    var capture = flat ? paid / flat - 1 : null;
    // Möjlig besparing: om förbrukningen under dygnets 4 dyraste timmar kostat dygnets medelpris
    var shift = 0;
    Object.keys(days).forEach(function (k) {
      var hrs = hourly.filter(function (r) { return dayKey(r.from) === k && r.unitPrice != null; });
      if (hrs.length < 20) return;
      var mean = avg(hrs.map(function (r) { return r.unitPrice; }));
      hrs.slice().sort(function (a, b) { return b.unitPrice - a.unitPrice; }).slice(0, 4)
        .forEach(function (r) { shift += r.kwh * (r.unitPrice - mean); });
    });
    var top = byH.map(function (x, h) { return { h: h, cost: x.cost }; }).sort(function (a, b) { return b.cost - a.cost; }).slice(0, 3);
    var nDays = Object.keys(days).length;
    C.fill('an-profile-cards', [
      C.card('Prisfångst', capture == null ? '–' : signed(capture * 100, function (v) { return C.nf(1).format(v) + ' %'; }),
        capture == null ? '' : capture <= 0 ? 'Ni betalar mindre än dygnets medelpris – bra!' : 'Ni betalar mer än dygnets medelpris',
        capture == null ? '' : capture <= 0 ? 'good' : 'bad'),
      C.card('Snittpris ni betalat', C.ore(kwhAll ? paid / kwhAll : null) + ' öre', 'dygnens medelpris ' + C.ore(kwhAll ? flat / kwhAll : null) + ' öre'),
      C.card('Dyraste timmarna för er', top.map(function (x) { return String(x.h).padStart(2, '0'); }).join(', '),
        'Står för ' + pct(totalCost ? top.reduce(function (a, x) { return a + x.cost; }, 0) / totalCost : null) + ' av kostnaden'),
      C.card('Flytta från topptimmar', C.kr(nDays ? shift / nDays * 30 : null), 'per månad, om dygnets 4 dyraste timmar kostat medelpris')
    ]);
  }
  function avgAll(byH) { return avg(byH.map(function (x) { return avg(x.price); }).filter(function (v) { return v != null; })) || 0; }

  /* ---------- När ska jag köra? ---------- */
  function renderCalc() {
    var kwh = Number($('an-calc-kwh').value), hours = Number($('an-calc-hours').value);
    var slots = C.prices(), cur = C.currentSlot(slots);
    var future = slots.filter(function (s) { return s === cur || Date.parse(s.t) > Date.now(); });
    if (!(kwh > 0) || !(hours > 0) || future.length < 2) { C.fill('an-calc-cards', [C.card('Bästa start', '–', 'Ingen kommande prisdata')]); return; }
    var step = (Date.parse(future[1].t) - Date.parse(future[0].t)) / 60000 || 60;
    var n = Math.max(1, Math.round(hours * 60 / step));
    if (n > future.length) { C.fill('an-calc-cards', [C.card('Bästa start', '–', 'Det finns bara priser ' + Math.round(future.length * step / 60) + ' timmar framåt')]); return; }
    var avgAt = function (i) { var s = 0; for (var j = i; j < i + n; j++) s += future[j].p; return s / n; };
    var best = 0, worst = 0;
    for (var i = 0; i + n <= future.length; i++) {
      if (avgAt(i) < avgAt(best)) best = i;
      if (avgAt(i) > avgAt(worst)) worst = i;
    }
    var nowCost = kwh * avgAt(0), bestCost = kwh * avgAt(best), worstCost = kwh * avgAt(worst);
    var end = Date.parse(future[best + n - 1].t) + step * 60000;
    C.fill('an-calc-cards', [
      C.card('Bästa start', C.hhmm(future[best].t), C.dayName(future[best].t) + ', klar ' + C.hhmm(end) + ' · ' + C.kr(bestCost), 'good'),
      C.card('Starta nu', C.kr(nowCost), 'snitt ' + C.ore(avgAt(0)) + ' öre/kWh'),
      C.card('Du sparar', C.kr(nowCost - bestCost), 'mot att starta nu'),
      C.card('Sämsta start', C.hhmm(future[worst].t), C.dayName(future[worst].t) + ' · ' + C.kr(worstCost), 'bad')
    ]);
  }

  /* ---------- Knappar och formulär ---------- */
  function $(id) { return document.getElementById(id); }
  function seg(id, attr, key, fn) {
    $(id).addEventListener('click', function (e) {
      var b = e.target.closest('button[data-' + attr + ']');
      if (!b) return;
      ui[key] = b.dataset[attr];
      $(id).querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); });
      fn();
    });
  }
  function bind() {
    if (ui.bound) return;
    ui.bound = true;
    seg('an-trend-metric', 'metric', 'trendMetric', renderTrend);
    seg('an-solar-range', 'range', 'solarRange', renderSolar);
    seg('an-island-range', 'range', 'islandRange', renderIsland);
    $('an-calc-preset').addEventListener('change', function (e) {
      if (!e.target.value) { $('an-calc-kwh').focus(); return; }
      var p = e.target.value.split('|');
      $('an-calc-kwh').value = p[0]; $('an-calc-hours').value = p[1];
      renderCalc();
    });
    $('an-calc').addEventListener('input', function (e) {
      if (e.target.tagName === 'INPUT') $('an-calc-preset').value = '';
      renderCalc();
    });
    $('an-calc').addEventListener('submit', function (e) { e.preventDefault(); });
  }

  function safe(fn) { try { fn(); } catch (err) { console.warn('Analys:', err); } }

  window.HubAnalys = {
    /** del: 'nu' = korten på fliken El, 'analys' = korten på underfliken Analys. */
    render: function (core, del) {
      C = core;
      bind();
      (del === 'nu' ? [renderDay, renderCalc] : [renderMonth, renderTrend, renderSolar, renderIsland, renderProfile]).forEach(safe);
    },
    // Exponeras för test
    _usageProfile: usageProfile, _hourlyPrices: hourlyPrices
  };
})();
