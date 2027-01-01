/* Underfliken Solceller på El (Niklas 2027-01-01): Victrons instrumentpanel (VRM) i hubbens design. Energiflödet ritas med egna bilder av
 * enheterna (MultiPlus-II, MPPT 150/100, Lynx Distributor, SmartShunt, Cerbo GX, batterierna och panelerna), och prickar går längs ledningarna åt det håll elen går.
 * Uppgifterna kommer från hubbens action solNu (Vrm.js), högst en gång i minuten och bara medan något av korten syns. Bara läsning.
 * REGEL: allt som rör sig ligger i .so-ror ovanpå bilden och ändrar bara transform eller opacity, så att bilden under aldrig ritas om.
 * Bilden ritas om bara när en uppgift har ändrats eller när kortet går mellan bred och smal. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg', MINUT = 60000, TYST = 30 * MINUT, SOL_TOPP = 1080;   // sex paneler på 180 W (Niklas 2027-01-01)
  var C = null, data = null, hamtad = 0, fel = null, hamtar = false, forsokt = 0, timer = null;
  var LAGE = { 0: 'Av', 1: 'Lågeffektläge', 2: 'Fel', 3: 'Bulk', 4: 'Absorption', 5: 'Float', 6: 'Förvaring', 7: 'Utjämning', 8: 'Släpper igenom', 9: 'Växelriktar', 10: 'Effektstöd', 11: 'Strömförsörjning', 244: 'Batterivård', 252: 'Extern styrning' };
  var FORKLARING = { 3: 'laddar med full ström', 4: 'fyller på det sista', 5: 'håller batteriet fullt', 6: 'håller batteriet fullt med lägre spänning' };
  var lugn = window.matchMedia('(prefers-reduced-motion: reduce)');

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function s(tag, a, text) { var e = document.createElementNS(NS, tag); Object.keys(a || {}).forEach(function (k) { e.setAttribute(k, a[k]); }); if (text != null) e.textContent = text; return e; }
  function finns(v) { return v !== null && v !== undefined; }
  function tal(v, dec) { return v.toLocaleString('sv-SE', { maximumFractionDigits: dec || 0, minimumFractionDigits: dec || 0 }); }
  function watt(v) { return !finns(v) ? '–' : Math.abs(v) >= 9950 ? tal(v / 1000, 1) + ' kW' : tal(Math.round(v) || 0) + ' W'; }
  function enhet(v, e, dec) { return finns(v) ? tal(v, dec) + ' ' + e : '–'; }
  function kl(t) { return new Date(t).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }
  function kort(id) { var k = HubKort.visad('solceller', id); return k && k.querySelector('.so'); }
  function behovs() { return !!C && !document.hidden && HubKort.syns('solceller'); }

  /* ---------- Uppgifterna ---------- */
  function hamta() {
    clearTimeout(timer); timer = null;
    if (!behovs()) return;
    var kvar = Math.max(hamtad, forsokt) + MINUT - Date.now();
    if (hamtar) return;
    if (kvar > 0) { timer = setTimeout(hamta, kvar + 200); return; }
    hamtar = true; forsokt = Date.now();
    C.api('solNu').then(function (d) { data = d; hamtad = Date.now(); fel = null; }, function (e) { fel = e && e.message || 'Hubben svarar inte'; })
      .then(function () { hamtar = false; rita(); hamta(); });
  }
  /** Sidans uppgifter, eller hubbens vanliga nu-läge (var femte minut) tills de har kommit eller när det är nyare. */
  function lage() {
    var nu = C.now(), nv = nu && nu.vrm, d = data || {}, v = d.vrm || null;
    if (nv && (!v || Date.parse(nv.updatedAt) > Date.parse(v.updatedAt))) v = nv;
    var vx = d.vaxel || {}, la = d.laddare || {}, ba = d.batteri || {}, m = { finns: !!v, vx: vx, la: la, ba: ba };
    v = v || {};
    m.nat = finns(v.gridPower) ? Math.max(0, v.gridPower) : v.gridPower;   // ingen el skickas ut på nätet (Niklas 2027-01-01)
    m.gen = d.genW; m.last = v.consumptionPower; m.dc = v.dcLoadPower; m.bat = v.batteryPower; m.soc = v.batterySoc;
    m.sol = finns(v.pvPower) ? v.pvPower : la.w;
    // Växelriktarens likströmssida: över noll laddar den batteriet. Saknas värdet räknas det ut, men då drar växelriktaren själv några watt
    m.vdc = finns(vx.dcW) ? vx.dcW : finns(m.last) ? (m.nat || 0) + (m.gen || 0) - m.last : null;
    if (!finns(vx.dcW) && Math.abs(m.vdc) < 25) m.vdc = 0;
    m.t = Date.parse(v.dataAt || v.updatedAt) || 0;
    m.fel = fel || !data && nu && nu.vrmError || null;
    return m;
  }
  function status(m) {
    if (m.vx.lage === 2) return ['fel', 'Fel på växelriktaren'];
    if (m.la.lage === 2 || m.la.fel) return ['fel', 'Fel på solcellsladdaren' + (m.la.fel ? ' (' + m.la.fel + ')' : '')];
    if (!m.finns) return m.fel ? ['fel', 'Ingen kontakt'] : ['', 'Hämtar'];
    if (m.t && Date.now() - m.t > TYST) return ['obs', 'Rapporterar inte'];
    return m.fel ? ['obs', 'Senaste hämtningen misslyckades'] : ['bra', 'OK'];
  }
  function batText(m) { return !finns(m.bat) ? '–' : Math.abs(m.bat) < 10 ? 'Vilar' : m.bat > 0 ? 'Laddar' : 'Laddar ur'; }
  function idag() { var d = new Date().toLocaleDateString('sv-SE'); if (data && data.idag && data.idag.date === d) return data.idag; return C.dailyRows().filter(function (r) { return r.date === d; })[0] || null; }

  /* ---------- Energiflödet ---------- */
  // Platserna i bred och smal bild. Ledningarna är punkter. Växelströmmen: nl och ll. Likströmmen ritas som röda och svarta kablar (Niklas 2027-01-01):
  // vr/vs Lynx till växelriktaren, br/bs batteriet, lr/ls solcellsladdaren till Lynx undersida, pr/ps panelerna. Minus (svart) går genom shunten, plus (röd) förbi den.
  // Enheterna är [x, y, skala]. Likströmmen går ihop i Lynx Distributor, och batteriet är kopplat dit genom SmartShunten.
  // Cerbon går på 12 V från Lynx. Den har ingen egen mätare, 12 W är snittet Niklas har sett när allt annat är avstängt (2027-01-01).
  var CERBO_W = 12;
  var BRED = {
    b: 1100, h: 572, nat: [10, 46, 240, 88], vx: [430, 6, 1], vt: [586, 150], last: [850, 46, 240, 88], ce: [282, 196, .7], ck: [[452, 356], [452, 312], [365, 312], [365, 250]], cl: [[[388, 225], [680, 225], [680, 330]], [[335, 252], [335, 388]]], cn: [[430, 225], [680, 328], [335, 388]], ds: [294, 178, 0], ct: [374, 290], dt: [314, 180], bat: [10, 284, 240, 234], bs2: [109, 315, .43], bsr: [[134, 356], [134, 383]], bss: [[120, 356], [120, 390]], bt: [167, 337], sh: [281, 374, .72], ly: [416, 352, .95], la: [640, 326, .95], lt: [733, 312, 'middle'], sol: [880, 292, 210, 186], solt: [985, 508, 'middle'], dc: [290, 482, 170, 84],
    nl: [[250, 90], [430, 90]], ll: [[570, 90], [850, 90]], dl: [[481, 447], [481, 520], [460, 520]],
    vr: [[491, 264], [491, 356]], vs: [[509, 264], [509, 356]], br: [[157.4, 386], [157.4, 368], [421, 368]], bs: [[214.6, 393], [214.6, 378], [264, 378], [264, 427], [421, 427]],
    lr: [[547, 447], [547, 490], [712, 490], [712, 466]], ls: [[533, 447], [533, 501], [725.5, 501], [725.5, 466]], pr: [[752, 466], [752, 488], [846, 488], [846, 395], [884, 395]], ps: [[738.8, 466], [738.8, 499], [857, 499], [857, 406], [884, 406]]
  };
  var SMAL = {
    b: 380, h: 742, nat: [6, 6, 172, 74], vx: [41, 104, .72], vt: [102, 311], last: [202, 6, 172, 74], ce: [241, 94, .62], ck: [[150, 340], [200, 340], [200, 135], [243, 135]], cl: [[[289, 144], [289, 174]], [[243, 118], [14, 118], [14, 462], [62, 462]]], cn: [[289, 173], [142, 118], [61, 462]], ds: [350, 119, 90], ct: [297, 164], bat: [6, 508, 172, 226], bs2: [54, 660, .32], bsr: [[60, 664], [34, 664], [34, 612]], bss: [[72, 664], [72, 612]], bt: [99, 676], sh: [45, 434, .62], ly: [28, 324, .72], la: [209, 172, .82], lt: [378, 322, 'end'], sol: [204, 494, 170, 160], solt: [289, 688, 'middle'], dc: [180, 400, 106, 76],
    nl: [[92, 80], [92, 106]], ll: [[141, 152], [189, 152], [189, 43], [202, 43]], dl: [[114, 395], [114, 418], [180, 418]],
    vr: [[86, 288], [86, 328]], vs: [[98, 288], [98, 328]], br: [[146, 510], [146, 428], [102, 428], [102, 390]], bs: [[98, 510], [98, 480], [74, 480], [74, 394]],
    lr: [[131, 395], [131, 403], [164, 403], [164, 362], [271.3, 362], [271.3, 294]], ls: [[122, 395], [122, 411], [172, 411], [172, 370], [282.8, 370], [282.8, 294]], pr: [[305.8, 294], [305.8, 528]], ps: [[294.3, 294], [294.3, 528]]
  };
  var IK = {
    nat: 'M12 2 7 21M12 2l5 19M4 8h16M6 13h12M9.500 11.500l6.500 9.500M14.500 11.500 8 21',  last: 'M3 11 12 4l9 7M5 10v10h14V10M12.700 11 10 15h3l-.700 3', bat: 'M2 7h17v10H2zM22 11v2M6 10v4M10 10v4', dc: 'M13 2 4 14h7l-1 8 9-12h-7z'
  };
  function text(g, x, y, cls, t, ankare) { var e = s('text', { x: x, y: y, 'class': cls }, t); if (ankare) e.setAttribute('text-anchor', ankare); g.appendChild(e); return e; }
  function ikon(g, n, x, y, skala, cls) { g.appendChild(s('path', { d: IK[n], transform: 'translate(' + x + ' ' + y + ') scale(' + skala + ')', 'class': 'so-ik ' + cls })); }
  /** Uppmätt ström. Inget räknas fram ur watt och volt, för vid låga effekter stämmer det dåligt. */
  function amp(a) { return finns(a) ? enhet(Math.abs(a), 'A', Math.abs(a) < 1 ? 2 : 1) : ''; }
  /** matt: [volt, ampere] från växelriktaren. Då står under uppe till höger i den breda bilden. */
  function ruta(svg, p, cls, n, namn, varde, under, matt) {
    var g = s('g', { 'class': 'so-nod ' + cls }), x = p[0], y = p[1];
    g.appendChild(s('rect', { x: x, y: y, width: p[2], height: p[3], rx: 16, 'class': 'so-ruta' })); R(g, x + 4.5, y + 14, 3, p[3] - 28, 1.5, 'currentColor', 'so-kant');
    ikon(g, n, x + 12, y + 11, .8, cls);
    text(g, x + 38, y + 25.5, 'so-namn', namn);
    if (varde) text(g, x + 13, y + p[3] - 18, 'so-v', varde);
    var volt = matt && finns(matt[0]) ? enhet(matt[0], 'V', 0) : '', strom = matt ? amp(matt[1]) : '', hx = x + p[2] - 13, hy = y + p[3] - 18;
    if (under) text(g, hx, volt || strom ? y + 25.5 : hy, 'so-u', under, 'end');
    if (under || !volt || !strom) text(g, hx, hy, 'so-u', [volt, strom].filter(Boolean).join(' · '), 'end');
    else { text(g, hx, hy - 10, 'so-u', volt, 'end'); text(g, hx, hy + 8, 'so-u', strom, 'end'); }
    svg.appendChild(g);
    return g;
  }
  function tona(defs, id, f, lodrat) {
    var g = s('linearGradient', lodrat ? { id: id, x1: 0, y1: 0, x2: 0, y2: 1 } : { id: id, x1: 0, y1: 0, x2: 1, y2: 1 });
    f.forEach(function (c, i) { g.appendChild(s('stop', { offset: i / (f.length - 1), 'stop-color': c })); });
    defs.appendChild(g);
  }
  function tonaVagrat(defs, id, l) {
    var g = s('linearGradient', { id: id });
    l.forEach(function (c) { g.appendChild(s('stop', { offset: c[0], 'stop-color': c[1] })); });
    defs.appendChild(g);
  }
  function R(g, x, y, b, h, rx, fyll, cls) { var e = s('rect', { x: x, y: y, width: b, height: h, rx: rx, fill: fyll }); if (cls) e.setAttribute('class', cls); g.appendChild(e); return e; }
  function kortNamn(t) { return String(t || '').replace(/\s+rev.*$/i, '').replace(/^.*?(MultiPlus)/i, '$1'); }

  function toningar(defs) {
    tona(defs, 'so-bla', ['#4fa0e8', '#2e86d6', '#2270b8']); tona(defs, 'so-gra', ['#353e48', '#20272e']); tona(defs, 'so-horn', ['#3b424a', '#15191d'], true); tona(defs, 'so-rod', ['#d0443c', '#8c2420']); tona(defs, 'so-cell', ['#2c5f9e', '#12305a']);
    tonaVagrat(defs, 'so-rund', [[0, 'rgba(255,255,255,.32)'], [.032, 'rgba(255,255,255,.32)'], [.033, 'rgba(255,255,255,.07)'], [.6, 'rgba(255,255,255,0)'], [.967, 'rgba(0,0,0,.05)'], [.968, 'rgba(0,0,0,.3)'], [1, 'rgba(0,0,0,.3)']]); tonaVagrat(defs, 'so-massing', [[0, '#8a6a35'], [.5, '#e3c688'], [1, '#9c7a40']]);
  }
  /* ---------- Enheterna ---------- */
  // Ritade efter de riktiga (Niklas bilder 2027-01-01), samma teckningar och mått som i launcherns ui/VictronRit.kt. Inga bilder från Victron.
  // Måtten: växelriktaren 140 × 262, laddaren 196 × 156, Lynx 176 × 104, shunten 150 × 88, Cerbo 156 × 84.
  /** En enhet i sina egna mått, flyttad och skalad till p = [x, y, skala]. L tänder en lampa och lägger skenet i det rörliga lagret. */
  function enhetPa(svg, ror, p) {
    var g = s('g', { transform: 'translate(' + p[0] + ' ' + p[1] + ') scale(' + p[2] + ')' });
    svg.appendChild(g);
    return { g: g, L: function (x, y, pa, farg, blinkar) { lampa(g, ror, x, y, pa, farg, blinkar, p); } };
  }
  function T(g, x, y, px, t, a) {
    var e = text(g, x, y + px * .35, 'so-etikett' + (a && a.fet ? ' fet' : ''), t, a && a.ankare); e.style.fontSize = px + 'px'; if (a && a.op) e.style.opacity = a.op;
    return e;
  }
  function D(g, d, fyll) { g.appendChild(s('path', { d: d, fill: fyll })); }
  function O(g, x, y, r, fyll) { g.appendChild(s('circle', { cx: x, cy: y, r: r, fill: fyll })); }
  /** MultiPlus-II: högt blått skal, mörka hörnskydd, mörk fot och lamporna i två rader. */
  function ritaVaxel(svg, ror, p, m) {
    var e = enhetPa(svg, ror, p), g = knapp(e.g, 'vaxel', 'växelriktaren'), L = m.vx.lage, i, namn = kortNamn(m.vx.modell) || 'MultiPlus-II 12/3000/120', del = namn.split(' ');
    R(g, 5, 6, 134, 256, 3, 'rgba(0,0,0,.28)'); R(g, 2, 2, 136, 250, 1.5, 'url(#so-bla)', 'so-skal'); R(g, 2, 2, 136, 218, 1, 'url(#so-rund)');
    D(g, 'M0 26V3L3 0H32L25 11H11V20ZM140 26V3L137 0H108L115 11H129V20Z', 'url(#so-horn)');
    T(g, 17, 99, 19, del[0], { fet: 1 }); T(g, 17, 117, 11.5, del.slice(1).join(' ').split(/[\/-]/).slice(0, 3).join(' | '), { op: .85 }); R(g, 17, 127, 106, 3, 1, '#f08a24');
    R(g, 14, 138, 66, 64, 1, 'rgba(4,22,48,.2)'); T(g, 18, 146, 7.5, 'Laddare', { op: .9 }); T(g, 52, 146, 7.5, 'Växel', { op: .9 });
    var lag = finns(m.soc) && m.soc <= 30, gul = '#ffd34d', gron = '#4dff8f', rod = '#ff5a4d';
    var v = [[(m.nat || 0) > 5 || (m.gen || 0) > 5, gron], [L === 3, gul], [L === 4, gul], [L >= 5 && L <= 7, gul]], h = [[L === 9 || L === 10 || L === 244 || L !== 0 && L !== 2 && (m.vdc || 0) < -15, gron], [false, rod], [lag, rod], [L === 2, rod]];
    for (i = 0; i < 4; i++) { e.L(24, 158 + i * 12, v[i][0], v[i][1], i === 1); R(g, 31, 157 + i * 12, 13, 2, 1, 'rgba(255,255,255,.35)'); e.L(57, 158 + i * 12, h[i][0], h[i][1]); R(g, 64, 157 + i * 12, 11, 2, 1, 'rgba(255,255,255,.35)'); }
    g.appendChild(s('path', { d: 'M94 146h22v26H94zM94 172l22-26M98 138v8M105 138v8M112 138v8M98 172v9M105 172v9M112 172v9', 'class': 'so-schema' }));
    for (i = 0; i < 4; i++) R(g, 90, 188 + i * 5, i === 3 ? 22 : 34, 1.6, .8, 'rgba(255,255,255,.22)');
    D(g, 'M0 223L7 218H133L140 223V251L135 256H5L0 251Z', 'url(#so-horn)'); R(g, 10, 219, 120, 1.4, .7, 'rgba(255,255,255,.16)');
  }
  /** SmartSolar MPPT 150/100-Tr: mörka fästen på sidorna, blått skal med lucka, orange rand, tre lampor och plintarna nertill. */
  function ritaLaddare(svg, ror, p, m) {
    var e = enhetPa(svg, ror, p), g = knapp(e.g, 'laddare', 'solcellsladdaren'), L = m.la.lage, namn = String(m.la.modell || ''), i;
    var typ = (/mppt.*?(\d{2,3})\s*[\/|]\s*(\d{2,3})/i.exec(namn) || [0, 150, 100]), serie = (/(smart|blue)solar/i.exec(namn) || ['SmartSolar'])[0];
    R(g, 6, 10, 186, 144, 3, 'rgba(0,0,0,.26)'); R(g, 0, 12, 24, 134, 1, 'url(#so-gra)'); R(g, 172, 12, 24, 134, 1, 'url(#so-gra)');
    [3.5, 187.5].forEach(function (x) { R(g, x, 40, 5, 12, 2.5, '#0a0d10'); R(g, x, 112, 5, 9, 2.5, '#0a0d10'); });
    var skal = s('path', { d: 'M15 0H181L186 5V143L181 148H15L10 143V5Z', fill: 'url(#so-bla)', 'class': 'so-skal' }); g.appendChild(skal); D(g, 'M15 0H181L186 5V143L181 148H15L10 143V5Z', 'url(#so-rund)'); D(g, 'M24 0H172L166 14H30Z', 'rgba(255,255,255,.13)');
    R(g, 24, 0, 1, 148, 0, 'rgba(0,0,0,.2)'); R(g, 171, 0, 1, 148, 0, 'rgba(0,0,0,.2)');
    R(g, 70, 25, 54, 22, 1, 'url(#so-horn)'); O(g, 75, 36, 2, '#5b6672'); O(g, 119, 36, 2, '#5b6672'); O(g, 51, 32, 2, '#16385f'); O(g, 142, 32, 2, '#16385f');
    T(g, 44, 62, 12.5, serie, { fet: 1 }); T(g, 44, 78, 16, 'MPPT ' + typ[1] + ' | ' + typ[2], { fet: 1 }); R(g, 43, 88, 108, 5, .8, '#f08a24');
    [['B', L === 3, '#4db8ff'], ['A', L === 4, '#ffd34d'], ['F', L === 5 || L === 6, '#4dff8f']].forEach(function (d, n) { e.L(23 + n * 13, 127, d[1], d[2], L === 3); T(g, 23 + n * 13, 115, 8.5, d[0], { ankare: 'middle', op: .9 }); });
    R(g, 66, 110, 62, 42, 1.5, 'url(#so-horn)'); T(g, 81.5, 117, 5.5, 'BATTERI', { ankare: 'middle', op: .8 }); T(g, 112.5, 117, 5.5, 'SOL', { ankare: 'middle', op: .8 });
    for (i = 0; i < 4; i++) { O(g, 76 + i * 14, 129, 5.4, '#2e6b45'); O(g, 76 + i * 14, 129, 3.9, '#8a949e'); R(g, 73 + i * 14, 128.4, 6, 1.2, .4, '#2b3138'); T(g, 76 + i * 14, 142, 8.5, i === 0 || i === 3 ? '+' : '−', { ankare: 'middle', op: .85 }); }
    R(g, 146, 147, 24, 7, .5, '#14181c');
  }
  /** Lynx Distributor: här går likströmmen ihop. Den lämnar inga mätvärden till VRM och har därför inga siffror. */
  function ritaLynx(svg, ror, p, m) {
    var e = enhetPa(svg, ror, p), g = e.g;
    R(g, 4, 6, 170, 97, 2, 'rgba(0,0,0,.26)'); R(g, 0, 12, 24, 21, .8, 'url(#so-rod)'); R(g, 0, 62, 24, 21, .8, 'url(#so-gra)');
    D(g, 'M50 74H88V99L84 103H54L50 99ZM112 74H148V99L144 103H116L112 99Z', '#2270b8'); R(g, 86, 76, 28, 23, 2, '#1b4f85');
    D(g, 'M20 6L33 1H161L174 6L176 18V74L173 88L160 92H34L21 88L18 74V18Z', 'url(#so-bla)'); D(g, 'M18 18L20 6L33 1V92L21 88L18 74Z', 'rgba(255,255,255,.1)'); D(g, 'M176 18L174 6L161 1V92L173 88L176 74Z', 'rgba(0,0,0,.2)'); D(g, 'M33 1H161V12H33Z', 'rgba(255,255,255,.14)');
    O(g, 26, 48, 2.6, '#0e2a48'); O(g, 168, 48, 2.6, '#0e2a48'); R(g, 38, 38, 118, 5, .6, '#f08a24'); [50, 68, 126, 144].forEach(function (x) { O(g, x, 50, 2, '#4a5560'); });
    e.L(97, 50, m.finns, '#4dff8f'); T(g, 42, 66, 14.5, 'Lynx Distributor', { fet: 1 }); T(g, 42, 81, 11, '1000 DC', { op: .85 });
  }
  /** SmartShunten, batterimätaren mellan batterierna och Lynx: mörk sockel, blått skal och två mässingsbultar. */
  function ritaShunt(svg, ror, p, m) {
    var e = enhetPa(svg, ror, p), g = knapp(e.g, 'bat', 'batterimätaren');
    R(g, 0, 70, 150, 17, .8, 'url(#so-gra)'); [32, 106].forEach(function (x) { R(g, x + 2, 11, 23, 13, .5, '#a9a294'); R(g, x, 0, 28, 12, 1, 'url(#so-massing)'); });
    R(g, 24, 20, 102, 67, 1, 'url(#so-bla)', 'so-skal'); R(g, 24, 20, 15, 67, .5, 'rgba(255,255,255,.1)'); R(g, 111, 20, 15, 67, .5, 'rgba(0,0,0,.2)'); R(g, 39, 20, 72, 9, 0, 'rgba(255,255,255,.14)');
    O(g, 80, 30, 3.4, '#1b2026'); e.L(91, 30, finns(m.soc), '#4db8ff'); T(g, 75, 47, 13, 'SmartShunt', { ankare: 'middle', fet: 1 }); R(g, 45, 56, 60, 4.5, .6, '#f08a24'); T(g, 75, 71, 10, '500A/50mV', { ankare: 'middle', op: .85 });
  }
  /** Smart Battery Sense sitter direkt på batteriet (Niklas 2027-01-01). Den skickar spänning och temperatur till solcellsladdaren med Bluetooth.
   *  Temperaturen visas i batterirutan om den når VRM (vrmBatTemp_ i Vrm.js). */
  function ritaSense(svg, ror, p, m) {
    var g = enhetPa(svg, ror, p).g;
    R(g, 3, 5, 100, 100, 3, 'rgba(0,0,0,.26)'); D(g, 'M5 0H95L100 5V95L95 100H5L0 95V5Z', 'url(#so-bla)'); D(g, 'M5 0H95L90 9H10Z', 'rgba(255,255,255,.16)'); D(g, 'M100 5L95 0V100L100 95Z', 'rgba(0,0,0,.2)');
    T(g, 11, 30, 21, 'Battery', { fet: 1 }); T(g, 11, 52, 21, 'Sense', { fet: 1 }); R(g, 11, 66, 78, 5, .8, '#f08a24');
    O(g, 16, 84, 4, '#3a1512'); O(g, 30, 84, 4, '#4db8ff');
    g.appendChild(s('title', {}, 'Smart Battery Sense: skickar batteriets spänning och temperatur till solcellsladdaren med Bluetooth'));
  }
  /** Sändmärket: tre bågar och en punkt. */
  function sander(svg, p, skala, titel) {
    var g = s('g', { transform: 'translate(' + p[0] + ' ' + p[1] + ') rotate(' + p[2] + ') scale(' + skala + ')', 'class': 'so-sand' });
    g.append(s('title', {}, titel), s('path', { d: 'M-4.5 -4.5a6.4 6.4 0 0 1 9 0M-8.5 -8.5a12 12 0 0 1 17 0M-12.5 -12.5a17.7 17.7 0 0 1 25 0' }), s('circle', { r: 2.2 })); svg.appendChild(g);
  }
  /** Blåtandsmärket vid Smart Battery Sense. Regulatorn har inget eget märke, dess data går i kabel till Cerbon (Niklas 2027-01-01). */
  function blatand(svg, p) {
    var g = s('g', { transform: 'translate(' + p[0] + ' ' + p[1] + ')', 'class': 'so-sand' });
    g.append(s('title', {}, 'Bluetooth till solcellsladdaren'), s('path', { d: 'M-4.5 -4.5L4.5 4.5L0 9V-9L4.5 -4.5L-4.5 4.5' })); svg.appendChild(g);
  }
  /** Cerbo GX, som läser av enheterna och skickar värdena till VRM. Utan skärm, för någon sådan finns inte. */
  function ritaCerbo(svg, ror, p, m) {
    var e = enhetPa(svg, ror, p), g = e.g, k;
    R(g, 3, 10, 152, 72, 2, 'rgba(0,0,0,.26)'); [8, 61].forEach(function (y) { R(g, 0, y, 156, 15, 1, 'url(#so-gra)'); O(g, 5, y + 7.5, 2.2, '#0a0d10'); O(g, 151, y + 7.5, 2.2, '#0a0d10'); });
    for (k = 0; k < 5; k++) { R(g, 24 + k * 23, 0, 16, 8, .5, '#2b3138'); R(g, 24 + k * 23, 76, 16, 7, .5, '#2b3138'); }
    R(g, 12, 4, 132, 76, 1, 'url(#so-bla)', 'so-skal'); R(g, 12, 4, 4, 76, .5, 'rgba(255,255,255,.22)'); R(g, 140, 4, 4, 76, .5, 'rgba(0,0,0,.22)'); R(g, 16, 4, 124, 11, 0, 'rgba(255,255,255,.14)'); T(g, 24, 32, 19, 'Cerbo GX', { fet: 1 }); R(g, 24, 47, 108, 5, .8, '#f08a24');
    e.L(128, 32, m.finns && !(m.t && Date.now() - m.t > TYST), '#4dff8f'); R(g, 24, 59, 62, 2, 1, 'rgba(255,255,255,.35)'); R(g, 24, 65, 40, 2, 1, 'rgba(255,255,255,.35)');
  }
  function lampa(g, ror, x, y, pa, farg, blinkar, p) {
    g.appendChild(s('circle', { cx: x, cy: y, r: 4.2, fill: pa ? farg : '#2a323b', stroke: 'rgba(0,0,0,.5)' }));
    if (!pa) return;
    var e = el('i', 'so-sken'), r = 11 * Math.max(.7, p[2]); plats(e, p[0] + x * p[2] - r, p[1] + y * p[2] - r, r * 2, r * 2); e.style.setProperty('--f', farg); ror.appendChild(e);
    rorlig(e, [{ opacity: 1 }, { opacity: blinkar ? .1 : .5 }, { opacity: 1 }], blinkar ? 1400 : 3600);
  }
  /** De sex panelerna (180 W var), ljusare ju mer de ger, med en reflex som drar över. Solen tonar fram med effekten, annars månen. */
  function ritaPanel(svg, ror, p, m) {
    var x = p[0], y = p[1], b = p[2], h = p[3], g = knapp(s('g'), 'sol', 'solcellerna'), w = m.sol || 0, kraft = Math.sqrt(Math.max(0, Math.min(1, w / SOL_TOPP))), pa = w >= 3, r, k, n;
    var ty = y + 34, ph = h - 46, pb = (b - 8) / 3, hh = (ph - 4) / 2, cb = (pb - 4) / 3, ch = (hh - 4) / 4;
    if (pa) {
      var sk = el('i', 'so-sol'); plats(sk, x + b - 78, y - 38, 96, 96); ror.appendChild(sk);
      sk.style.opacity = .45 + kraft * .55;
      var str = s('g', { 'class': 'so-stralar' }), cx = x + b - 30, cy = y + 10;
      for (r = 0; r < 8; r++) str.appendChild(s('path', { d: 'M' + [cx + Math.cos(r * Math.PI / 4) * 16, cy + Math.sin(r * Math.PI / 4) * 16] + 'L' + [cx + Math.cos(r * Math.PI / 4) * 21, cy + Math.sin(r * Math.PI / 4) * 21] }));
      g.appendChild(str); g.appendChild(s('circle', { cx: cx, cy: cy, r: 11, 'class': 'so-solen' }));
    } else g.appendChild(s('path', { d: 'M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z', transform: 'translate(' + (x + b - 44) + ' ' + (y - 6) + ') scale(1.300)', 'class': 'so-mane' }));
    R(g, x + b / 2 - 4, ty + ph - 2, 8, 12, 0, '#5b6672'); R(g, x + b / 2 - 32, ty + ph + 8, 64, 4, 2, '#5b6672');
    for (n = 0; n < 6; n++) {
      var px = x + n % 3 * (pb + 4), py = ty + Math.floor(n / 3) * (hh + 4);
      R(g, px, py, pb, hh, .8, '#aab6c2', 'so-ramen');
      for (r = 0; r < 4; r++) for (k = 0; k < 3; k++) R(g, px + 2 + k * cb + .5, py + 2 + r * ch + .5, cb - 1, ch - 1, 0, 'url(#so-cell)');
      R(g, px + 2, py + 2, pb - 4, hh - 4, 1, 'rgba(255,255,255,' + (kraft * .16).toFixed(2) + ')');
    }
    svg.appendChild(g);
    if (pa) {
      var f = el('div', 'so-fonster'), i = el('i', 'so-reflex'); plats(f, x + 5, ty + 4, b - 10, ph - 8); f.appendChild(i); ror.appendChild(f);
      rorlig(i, [{ transform: 'translateX(-60px) skewX(-20deg)' }, { transform: 'translateX(' + (b + 40) + 'px) skewX(-20deg)', offset: .45 }, { transform: 'translateX(' + (b + 40) + 'px) skewX(-20deg)' }], 5200);
    }
  }
  /** Batterierna: två AGM-batterier parallellt, fyllda efter laddningen. */
  function ritaBatteri(svg, ror, p, m) {
    var g = knapp(ruta(svg, p, 'battery', 'bat', 'Batteri', null, null), 'bat', 'batteriet'), x = p[0], y = p[1], b = p[2], n = (b - 36) / 2, del = finns(m.soc) ? Math.max(0, Math.min(1, m.soc / 100)) : 0, lag = finns(m.soc) && m.soc <= 30;
    text(g, x + 13, y + 72, 'so-v stor', socText(m));
    text(g, x + b - 13, y + 25.500, 'so-u', batText(m), 'end');
    if (finns(m.ba.temp)) text(g, x + b - 13, y + 48, 'so-u', enhet(m.ba.temp, '°C'), 'end');
    text(g, x + b - 13, y + 72, 'so-u', finns(m.bat) && Math.abs(m.bat) >= 10 ? watt(Math.abs(m.bat)) : '', 'end');
    text(g, x + b / 2, y + 216, 'so-u', b > 200 ? '2 × AGM 150 Ah, parallellt' : '2 × AGM 150 Ah', 'middle');
    R(g, x + 13 + n * .22, y + 97, n + 10, 4, 2, '#c0392b'); R(g, x + 13 + n * .78, y + 104, n + 10, 4, 2, '#1b2026');   // kablarna mellan polerna
    [0, 1].forEach(function (i) {
      var bx = x + 13 + i * (n + 10), by = y + 112, k;
      R(g, bx + n * .22 - 7, by - 9, 14, 11, 2, '#8a949e'); R(g, bx + n * .78 - 7, by - 9, 14, 11, 2, '#8a949e');
      R(g, bx, by, n, 86, 2, 'url(#so-gra)', 'so-skal'); R(g, bx, by, n, 15, 1.5, '#3a444f');
      text(g, bx + n * .22, by + 11.500, 'so-plint', '+', 'middle'); text(g, bx + n * .78, by + 11.500, 'so-plint', '−', 'middle');
      for (k = 0; k < 5; k++) {
        var tand = del * 5 - k, cy = by + 72 - k * 12.500;
        R(g, bx + 9, cy, n - 18, 9.500, 1, 'rgba(255,255,255,.08)');
        if (tand > .02) R(g, bx + 9, cy, (n - 18) * Math.min(1, tand), 9.500, 1, 'currentColor', lag ? 'so-cell lag' : 'so-cell');
      }
      if ((m.bat || 0) >= 10 && del < 1) {
        var e = el('i', 'so-pafyll'); plats(e, bx + 9, by + 72 - Math.floor(del * 5) * 12.500, n - 18, 9.500); ror.appendChild(e);
        rorlig(e, [{ opacity: 0 }, { opacity: .8 }, { opacity: 0 }], 1800);
      }
    });
  }
  function plats(e, x, y, b, h) { e.style.left = x + 'px'; e.style.top = y + 'px'; e.style.width = b + 'px'; e.style.height = h + 'px'; }
  /** Evig rörelse. Starttiden är sidans, så att inget hoppar när bilden ritas om. */
  function rorlig(e, steg, ms, skjut) {
    if (lugn.matches || !e.animate) return;
    e.animate(steg, { duration: ms, iterations: Infinity }).startTime = -(skjut || 0);
  }
  /** En likströmskabel med rundade böjar. slag: rod eller svart. */
  function kabel(g, p, slag, w) {
    var d = 'M' + p[0].join(' '), i;
    for (i = 1; i < p.length; i++) {
      var a = p[i - 1], q = p[i], n = p[i + 1];
      if (!n) { d += 'L' + q.join(' '); break; }
      var l1 = Math.hypot(q[0] - a[0], q[1] - a[1]), l2 = Math.hypot(n[0] - q[0], n[1] - q[1]), r = Math.min(8, l1 / 2, l2 / 2);
      d += 'L' + (q[0] - (q[0] - a[0]) / l1 * r) + ' ' + (q[1] - (q[1] - a[1]) / l1 * r) + 'Q' + q.join(' ') + ' ' + (q[0] + (n[0] - q[0]) / l2 * r) + ' ' + (q[1] + (n[1] - q[1]) / l2 * r);
    }
    ['kant', 'karna', 'glans'].forEach(function (del, k) { var e = s('path', { d: d, 'class': 'so-kabel ' + slag + ' ' + del }); e.style.strokeWidth = [w + 1.6, w, w * .28][k]; g.appendChild(e); });
  }
  /** Samma väg flyttad d åt sidan, för de tunna paren. Vägen har bara räta vinklar. */
  function bredvid(p, d) {
    var nr = p.slice(1).map(function (q, i) { var a = p[i]; return [-Math.sign(q[1] - a[1]) * d, Math.sign(q[0] - a[0]) * d]; });
    return p.map(function (q, i) { var a = nr[i - 1] || [0, 0], c = nr[i] || [0, 0]; return [q[0] + a[0] + c[0], q[1] + a[1] + c[1]]; });
  }
  /** En ledning. Utan bana ritas bara prickarna, för då ligger en kabel under. w över noll går från första punkten till sista, under noll åt andra hållet. */
  function ledning(bana, strom, ror, p, w, cls, minst) {
    var d = 'M' + p.map(function (x) { return x.join(' '); }).join('L');
    if (bana) bana.appendChild(s('path', { d: d, 'class': 'so-bana' }));
    if (!finns(w) || Math.abs(w) < minst) return;
    if (bana) strom.appendChild(s('path', { d: d, 'class': 'so-strom ' + cls }));
    if (w < 0) p = p.slice().reverse();
    var langd = [0], i;
    for (i = 1; i < p.length; i++) langd.push(langd[i - 1] + Math.abs(p[i][0] - p[i - 1][0]) + Math.abs(p[i][1] - p[i - 1][1]));
    var L = langd[p.length - 1], fart = 26 + 26 * Math.log10(Math.max(1, Math.abs(w))), ms = Math.round(L / fart * 1000), n = Math.max(1, Math.round(L / 75));
    if (lugn.matches) {   // stilla pil i stället för prickar
      var a = p[p.length - 2], b = p[p.length - 1], v = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
      strom.appendChild(s('path', { d: 'M-7 -6 5 0-7 6z', transform: 'translate(' + (a[0] + b[0]) / 2 + ' ' + (a[1] + b[1]) / 2 + ') rotate(' + v + ')', 'class': 'so-pil ' + cls })); return;
    }
    var steg = p.map(function (x, k) { return { transform: 'translate(' + x[0] + 'px,' + x[1] + 'px)', offset: langd[k] / L }; });
    for (i = 0; i < n; i++) { var e = el('i', 'so-prick ' + cls); ror.appendChild(e); rorlig(e, steg, ms, ms * i / n); }
  }
  /** Ritar flödet i h, på sidan Solceller och som visningen Systemet i Översiktens kort. h._so minns vad som är ritat där. */
  function ritaFlode(h, m, litet) {
    var scen = h.querySelector('.so-scen'), M = h._so;
    if (!scen) {
      h.replaceChildren(el('div', 'so-topp'), scen = el('div', 'so-scen'));
      scen.addEventListener('click', tryck); scen.addEventListener('keydown', tryck);
      if (M) M.vakt.disconnect();
      M = h._so = { ritat: '', vakt: new ResizeObserver(function () { if (h.querySelector('.so-scen')) ritaFlode(h, lage(), litet); else M.vakt.disconnect(); }) }; M.vakt.observe(h);
    }
    var bredd = h.clientWidth;
    if (!bredd) return;
    var P = bredd < 700 ? SMAL : BRED, st = status(m), topp = h.firstChild;
    var skala = Math.min(bredd, P === SMAL ? 480 : 1320) / P.b, nyckel = JSON.stringify([P.b, m, st, lugn.matches]);
    scen.style.width = P.b * skala + 'px'; scen.style.height = P.h * skala + 'px'; topp.hidden = !!litet && st[0] === 'bra';
    if (nyckel !== M.ritat) {
      M.ritat = nyckel;
      var lapp = el('span', 'so-status' + (st[0] ? ' ' + st[0] : ''), st[1]);
      topp.replaceChildren(lapp, el('span', 'dov small', m.t ? 'Anläggningen rapporterade ' + HubKortInfo.nar(m.t) : m.fel || ''));
      var svg = s('svg', { viewBox: '0 0 ' + P.b + ' ' + P.h, 'class': 'so-bild', role: 'group', 'aria-label': 'Energiflödet i solcellsinstallationen' }), defs = s('defs'), bana = s('g'), strom = s('g'), ror = el('div', 'so-ror');
      toningar(defs);
      svg.append(defs, bana, strom);
      // Växelriktaren har en växelströmsingång: nätet, eller en generator om VRM rapporterar en som går
      var gen = m.gen > 5 && !(m.nat > 5), nat = gen ? m.gen : m.nat, sol = m.sol || 0, urladdar = (m.bat || 0) < -10;
      // Lasten får färgen av det som ger mest just nu
      var fran = (nat || 0) > 15 ? 'grid' : sol > Math.abs(Math.min(0, m.bat || 0)) ? 'solar' : 'battery', likstrom = sol >= 3 && !urladdar ? 'solar' : urladdar ? 'battery' : 'grid';
      var batF = m.bat > 0 ? (sol > Math.max(0, m.vdc || 0) ? 'solar' : 'grid') : 'battery', ut = finns(m.bat) ? -m.bat : null;
      // Datakablarna, där går ingen el. Cerbon läser av växelriktaren, laddaren och shunten. Lynx har ingen datakoppling. En kabel kan gå bakom växelriktaren.
      P.cl.forEach(function (k) { bana.appendChild(s('path', { d: 'M' + k.map(function (q) { return q.join(' '); }).join('L'), 'class': 'so-data' })); });
      ledning(bana, strom, ror, P.nl, nat, 'grid', 5);
      ledning(bana, strom, ror, P.ll, m.last, fran, 5);
      knapp(ruta(svg, P.nat, 'grid', 'nat', gen ? 'Generator' : 'Nät', watt(nat), P === BRED ? 'växelström' : '', [m.vx.inV, m.vx.inA]), 'nat', 'nätet');
      knapp(ruta(svg, P.last, 'house', 'last', 'Egenförbrukning', watt(m.last), P === BRED ? 'växelström' : '', [m.vx.utV, m.vx.utA]), 'last', 'förbrukningen');
      ruta(svg, P.dc, 'house', 'dc', P === BRED ? 'DC-effekt' : 'DC', watt(m.dc), P === BRED ? 'likström' : '');
      ritaBatteri(svg, ror, P.bat, m);
      var kab = s('g'), w = P === BRED ? 5 : 3.6, tunn = w * .6, sida = w * .45; svg.appendChild(kab);
      kabel(kab, P.vs, 'svart', w); kabel(kab, P.vr, 'rod', w); kabel(kab, P.bs, 'svart', w); kabel(kab, P.br, 'rod', w); kabel(kab, P.ls, 'svart', w); kabel(kab, P.lr, 'rod', w);
      kabel(kab, P.ps, 'svart', tunn); kabel(kab, P.pr, 'rod', tunn);
      var cr = bredvid(P.ck, -sida), dr = bredvid(P.dl, -sida);
      kabel(kab, bredvid(P.ck, sida), 'svart', tunn); kabel(kab, cr, 'rod', tunn); kabel(kab, bredvid(P.dl, sida), 'svart', tunn); kabel(kab, dr, 'rod', tunn);
      // Energin visas i pluskablarna
      ledning(null, kab, ror, P.vr, m.vdc, m.vdc > 0 ? 'grid' : likstrom, 5);
      ledning(null, kab, ror, P.br, ut, batF, 10);
      ledning(null, kab, ror, P.lr, -sol, 'solar', 3); ledning(null, kab, ror, P.pr, -sol, 'solar', 3);
      ledning(null, kab, ror, cr, m.finns ? CERBO_W : 0, sol >= 3 ? 'solar' : likstrom, 3);   // solens första watt går till Cerbon (Niklas 2027-01-01)
      ledning(null, kab, ror, dr, m.dc > 0 ? m.dc : 0, likstrom, 5);
      kabel(kab, P.bss, 'svart', tunn * .7); kabel(kab, P.bsr, 'rod', tunn * .7); ritaSense(svg, ror, P.bs2, m);
      ritaCerbo(svg, ror, P.ce, m); ritaLynx(svg, ror, P.ly, m); ritaShunt(svg, ror, P.sh, m); ritaVaxel(svg, ror, P.vx, m); ritaLaddare(svg, ror, P.la, m); ritaPanel(svg, ror, P.sol, m);
      P.cn.forEach(function (q) { R(svg, q[0] - 3.5, q[1] - 3.5, 7, 7, 1.5, 'currentColor', 'so-datand'); });
      sander(svg, P.ds, 1, 'Cerbon samlar in data från enheterna och skickar den till VRM'); blatand(svg, P.bt);
      if (m.finns) text(svg, P.ct[0], P.ct[1], 'so-u', 'ca ' + CERBO_W + ' W');
      if (P.dt) text(svg, P.dt[0], P.dt[1], 'so-u', 'Datalänk');
      // Lägena står bredvid enheterna, för på de riktiga syns de bara som lampor
      if (finns(m.vx.lage)) text(svg, P.vt[0], P.vt[1], 'so-u', LAGE[m.vx.lage] || 'Läge ' + m.vx.lage);
      if (finns(m.la.lage)) text(svg, P.lt[0], P.lt[1], 'so-u', LAGE[m.la.lage] || 'Läge ' + m.la.lage, P.lt[2]);
      text(svg, P.solt[0], P.solt[1], 'so-v', watt(m.sol), P.solt[2]);
      text(svg, P.solt[0], P.solt[1] + 22, 'so-namn', '6 paneler, ' + tal(SOL_TOPP) + ' W', 'middle');
      scen.replaceChildren(svg, ror);
    }
    scen.lastChild.style.transform = 'scale(' + skala + ')';
  }

  /** Gör en del av bilden till en knapp som öppnar sin ruta (solruta.js). */
  function knapp(g, id, namn) {
    g.setAttribute('role', 'button'); g.setAttribute('tabindex', '0'); g.setAttribute('aria-label', 'Visa mer om ' + namn); g.setAttribute('data-ruta', id); g.classList.add('so-tryck');
    return g;
  }
  function oppna(id) { window.HubSolRuta.oppna(id, HJALP); }
  function tryck(e) {
    var g = e.target.closest('[data-ruta]');
    if (!g || e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault(); oppna(g.getAttribute('data-ruta'));
  }

  /* ---------- De andra korten ---------- */
  function kvar(sek) { var h = Math.floor(sek / 3600); return h >= 48 ? Math.round(h / 24) + ' dygn' : h ? h + ' h ' + Math.round(sek % 3600 / 60) + ' min' : Math.round(sek / 60) + ' min'; }
  /* Korten i samma formspråk som launcherns nya kort (Niklas 2027-01-01: "alla kort i det nya flashiga temat"): mätare av streck där det sista
     lyser, rutor med sken i sin färg och enheten själv ritad i sitt kort. I teman utan nya kort är samma delar lugna (solceller.css). */
  /** Mätare av streck i tre fjärdedels varv. andel 0–1, text i mitten. */
  function matare(andel, cls, stort, litet, namn) {
    var v = s('svg', { viewBox: '0 0 200 184', 'class': 'so-mat ' + cls, role: 'img', 'aria-label': namn + ' ' + stort + ', ' + litet }), N = 54, n = finns(andel) ? Math.round(Math.max(0, Math.min(1, andel)) * N) : 0, i;
    if (!n && andel > 0) n = 1;   // på vintern ger panelerna några watt, det ska synas
    for (i = 0; i < N; i++) {
      var a = (135 + 270 * i / (N - 1)) * Math.PI / 180, c = Math.cos(a), d = Math.sin(a), sist = i === n - 1, r0 = sist ? 70 : 76, st = s('path', { d: 'M' + (100 + c * r0).toFixed(1) + ' ' + (100 + d * r0).toFixed(1) + 'L' + (100 + c * 93).toFixed(1) + ' ' + (100 + d * 93).toFixed(1), 'class': i < n ? sist ? 'sist' : 'pa' : '' });
      if (i < n && !sist) st.style.opacity = .4 + .6 * i / n;
      v.appendChild(st);
    }
    var t = s('text', { x: 100, y: 112, 'text-anchor': 'middle', 'class': 'so-mat-v' }, stort); if (stort.length > 6) t.style.fontSize = '36px';
    v.append(t, s('text', { x: 100, y: 136, 'text-anchor': 'middle', 'class': 'so-mat-u' }, litet));
    return v;
  }
  /** Rutor med siffror: [namn, värde, färg]. null hoppas över. */
  function brickor(l) {
    var d = el('div', 'so-brickor');
    l.forEach(function (x) { if (!x || x[1] === '–') return; var b = el('div', 'so-bricka ' + (x[2] || 'house')); b.append(el('span', null, x[0]), el('b', null, x[1])); d.appendChild(b); });
    return d;
  }
  /** Lägena som en rad där det aktiva lyser: [namn, aktivt]. */
  function steg(l, cls) { var d = el('div', 'so-steg ' + cls); l.forEach(function (x) { d.appendChild(el('span', x[1] ? 'pa' : '', x[0])); }); return d; }
  /** En enhet för sig, med lampor som lyser. */
  function bild(rita, b, h, m) {
    var ut = el('div', 'so-fig'), svg = s('svg', { viewBox: '-4 -4 ' + (b + 8) + ' ' + (h + 8), 'class': 'so-bild', 'aria-hidden': 'true' }), defs = s('defs'), ror = el('div', 'so-ror');
    toningar(defs); svg.appendChild(defs); rita(svg, ror, [0, 0, 1], m);
    Array.prototype.forEach.call(svg.querySelectorAll('[role]'), function (g) { ['role', 'tabindex', 'aria-label', 'data-ruta'].forEach(function (a) { g.removeAttribute(a); }); g.classList.remove('so-tryck'); });
    ut.style.aspectRatio = (b + 8) + ' / ' + (h + 8); ut.append(svg, ror);
    var sk = function () { var W = ut.clientWidth, H = ut.clientHeight, k = Math.min(W / (b + 8), H / (h + 8));
      if (k) ror.style.transform = 'translate(' + (W - b * k) / 2 + 'px,' + (H - h * k) / 2 + 'px) scale(' + k + ')'; };
    new ResizeObserver(sk).observe(ut);
    return ut;
  }
  function kortet(h, delar) { var d = el('div', 'so-kort'); d.append.apply(d, delar.filter(Boolean)); h.replaceChildren(d); }
  /** Ritas bara om när något i kortet har ändrats, så att lamporna inte börjar om. */
  function nytt(h, v) { var k = JSON.stringify(v); if (h._nyckel === k && h.firstChild) return false; h._nyckel = k; return true; }
  function ritaBat(h, m) {
    var lag = finns(m.soc) && m.soc <= 30;
    if (finns(m.soc)) HubTema.krans(h.closest('.kort'), m.soc / 100);
    if (!nytt(h, [m.soc, m.bat, m.ba])) return;
    kortet(h, [matare(finns(m.soc) ? m.soc / 100 : null, lag ? 'lag' : 'battery', socText(m), batText(m), 'Batteriet'),
      brickor([[m.bat > 10 ? 'Laddar med' : m.bat < -10 ? 'Laddar ur med' : 'Effekt', finns(m.bat) ? watt(Math.abs(m.bat)) : '–', 'battery'], ['Spänning', enhet(m.ba.v, 'V', 2), 'battery'], ['Ström', enhet(m.ba.a, 'A', 1), 'battery'],
        m.ba.kvarS > 0 && m.bat < -10 ? ['Räcker ungefär', kvar(m.ba.kvarS), lag ? 'lag' : 'battery'] : null, finns(m.ba.temp) ? ['Temperatur', enhet(m.ba.temp, '°C'), 'battery'] : null, ['Batterier', '2 × 150 Ah', 'battery']])]);
  }
  function ritaDag(h, m) {
    var r = idag() || {}, las = function (a, b) { return finns(r[a]) || finns(r[b]) ? (r[a] || 0) + (r[b] || 0) : null; }, now = C.now(), dc = data && data.vrm && data.vrm.dcTodayKwh;
    if (!finns(dc)) dc = now && now.vrm && now.vrm.dcTodayKwh;
    var sol = finns(m.la.idagKwh) ? m.la.idagKwh : r.solar, rut = el('div', 'so-summor');
    var delar = [['solar', 'Solen', r.solarToHouse || 0], ['battery', 'Batteriet', r.batteryToHouse || 0], ['grid', 'Nätet', r.gridToHouse || 0]], anv = finns(r.gridToHouse) || finns(r.solarToHouse) ? summa(delar) : null;
    var lista = [['grid', 'Från nät', las('gridToHouse', 'gridToBattery'), 'nat'], ['solar', 'Solceller', sol, 'sol'], ['house', 'Egenförbrukning', anv, 'last'], ['battery', 'Från batteriet', r.batteryToHouse, 'bat'], finns(dc) ? ['house', 'Likström', dc] : null].filter(Boolean);
    if (!nytt(h, [lista, delar])) return;
    var storst = Math.max.apply(null, lista.map(function (x) { return x[2] || 0; }).concat(.01));
    lista.forEach(function (x) {
      var d = el(x[3] ? 'button' : 'div', 'so-summa ' + x[0]), rad = el('i', 'so-rad'), f = el('i'); if (x[3]) { d.type = 'button'; d.dataset.ruta = x[3]; }
      f.style.width = (x[2] > 0 ? Math.max(4, x[2] / storst * 100) : 0) + '%'; rad.appendChild(f);
      d.append(el('span', null, x[1]), el('b', null, finns(x[2]) ? kwhText(x[2]) : '–'), rad); rut.appendChild(d);
    });
    var egen = anv > .005 ? (delar[0][2] + delar[1][2]) / anv : null, mix = null;
    if (finns(egen)) {
      mix = el('div', 'so-mix'); var topp = el('div', 'so-mix-topp'), band = el('div', 'so-mix-band'); topp.append(el('span', null, 'Egen el i förbrukningen'), el('b', null, Math.round(egen * 100) + ' %'));
      delar.forEach(function (x) { if (x[2] <= 0) return; var b = el('i', x[0]); b.style.flexGrow = x[2]; b.title = x[1] + ' ' + kwhText(x[2]); band.appendChild(b); });
      mix.append(topp, band);
    }
    h.replaceChildren.apply(h, [mix, rut].filter(Boolean));
    if (!h._tryck) { h._tryck = true; h.addEventListener('click', tryck); }
  }
  function summa(l) { return l.reduce(function (a, x) { return a + x[2]; }, 0); }
  /**
   * Energi: Wh när det inte finns en hel kWh att visa, annars kWh (Niklas 2027-01-01). Solcellsladdaren räknar i steg om 10 Wh, så finare visas inte.
   */
  function kwhText(v) { return !finns(v) ? '–' : v >= .995 ? tal(v, v >= 100 ? 0 : 1) + ' kWh' : v > 0 && v < .005 ? 'under 10 Wh' : tal(Math.round(v * 100) * 10) + ' Wh'; }
  /** Solens senaste två veckor, dagens sist. Dagar utan uppgift är null. */
  function solDagar(m) {
    var per = {}, ut = [], r = idag(), nu = new Date(), i, d, k;
    C.dailyRows().forEach(function (x) { if (finns(x.solar)) per[x.date] = x.solar; });
    for (i = 14; i >= 0; i--) { d = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate() - i); k = d.toLocaleDateString('sv-SE'); ut.push({ d: d, v: i ? finns(per[k]) ? per[k] : i === 1 && finns(m.la.igarKwh) ? m.la.igarKwh : null : finns(m.la.idagKwh) ? m.la.idagKwh : r && finns(r.solar) ? r.solar : null }); }
    return ut;
  }
  function veckan(l) { return l.length === 7 && l.every(function (x) { return x.v !== null; }) ? l.reduce(function (a, x) { return a + x.v; }, 0) : null; }
  function motForut(nu, da, vad) { var s = nu - da; return Math.abs(s) < .005 ? 'lika mycket som ' + vad : kwhText(Math.abs(s)) + (s > 0 ? ' mer än ' : ' mindre än ') + vad; }
  /** Solen per dag, så att det syns när det vänder och ger mer och mer (Niklas 2027-01-01). Alla staplar har samma enhet. */
  function solPerDag(m) {
    var l = solDagar(m), max = Math.max.apply(null, l.map(function (x) { return x.v || 0; })), wh = max < .995, box = el('div', 'so-dagar'), rad = el('div', 'so-dagar-rad');
    if (l.filter(function (x) { return x.v !== null; }).length < 2) return null;
    l.slice(1).forEach(function (x, i, a) {
      var s = el('div', i === a.length - 1 ? 'nu' : ''), st = el('i'); st.style.height = (x.v > 0 ? Math.max(3, x.v / max * 100) : 0) + '%';
      var yta = el('u'); yta.appendChild(st); s.title = x.d.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' }) + ': ' + (x.v === null ? 'uppgift saknas' : kwhText(x.v));
      s.append(el('b', null, x.v === null ? '–' : wh ? tal(Math.round(x.v * 100) * 10) : tal(x.v, 1)), yta, el('span', null, String(x.d.getDate()))); rad.appendChild(s);
    });
    var v1 = veckan(l.slice(7, 14)), v0 = veckan(l.slice(0, 7)), t = [];
    if (v1 !== null) t.push('De senaste sju hela dagarna gav ' + kwhText(v1) + (v0 !== null ? ', ' + motForut(v1, v0, 'veckan före') : '') + '.');
    if (l[13].v !== null && l[12].v !== null) t.push('I går kom ' + kwhText(l[13].v) + ', ' + motForut(l[13].v, l[12].v, 'dagen före') + '.');
    box.append(el('h3', null, 'Solen per dag, ' + (wh ? 'Wh' : 'kWh')), rad, el('p', 'dov small', t.join(' ')));
    return box;
  }
  function lageText(L) { return finns(L) ? LAGE[L] || 'Läge ' + L : '–'; }
  function laddKort(m) {
    var a = m.la, L = a.lage, d = el('div', 'so-kort enhet');
    var hoger = el('div', 'so-hoger'); hoger.append(steg([['Bulk', L === 3], ['Absorption', L === 4], ['Float', L === 5 || L === 6]], 'solar'), el('p', 'dov small', finns(L) ? L === 2 ? 'Fel' + (a.fel ? ' ' + a.fel : '') : lageText(L) + (FORKLARING[L] ? ', ' + FORKLARING[L] : '') : 'Läget hämtas när sidan Solceller är öppen'),
      brickor([['Panelernas spänning', enhet(a.pvV, 'V', 1), 'solar'], ['Laddström', enhet(a.ut, 'A', 1), 'solar'], ['Högst i dag', watt(a.toppW), 'solar'], ['I dag', kwhText(a.idagKwh), 'solar'], ['I går', kwhText(a.igarKwh), 'solar'], ['Paneler', '6 × 180 W', 'solar']]));
    var v = el('div', 'so-vanster'); v.append(bild(ritaLaddare, 196, 156, m), matare(finns(m.sol) ? m.sol / SOL_TOPP : null, 'solar', watt(m.sol), 'av ' + tal(SOL_TOPP) + ' W', 'Solcellerna'));
    d.append.apply(d, [v, hoger, solPerDag(m), el('p', 'dov small so-modellrad', a.modell || 'SmartSolar MPPT 150/100')].filter(Boolean));
    return d;
  }
  function vxKort(m) {
    var a = m.vx, L = a.lage, ut = finns(a.utW) ? a.utW : m.last, d = el('div', 'so-kort enhet'), hoger = el('div', 'so-hoger'), v = el('div', 'so-vanster');
    hoger.append(steg([['Från nätet', (m.nat || 0) > 5], ['Laddar', L >= 3 && L <= 7], ['Växelriktar', L === 9 || L === 10 || L === 244]], 'battery'), el('p', 'dov small' + (L === 2 ? ' bad' : ''), finns(L) ? lageText(L) + (FORKLARING[L] ? ', ' + FORKLARING[L] : '') : 'Läget hämtas när sidan Solceller är öppen'),
      brickor([['Spänning ut', enhet(a.utV, 'V', 0), 'house'], finns(a.utA) ? ['Ström ut', amp(a.utA), 'house'] : null, ['Spänning in', enhet(a.inV, 'V', 0), 'grid'], finns(a.inA) ? ['Ström in', amp(a.inA), 'grid'] : null, ['Frekvens in', enhet(a.inHz, 'Hz', 1), 'grid'], ['Från nätet', watt(m.nat), 'grid'], finns(a.dcW) ? [a.dcW >= 0 ? 'Till batteriet' : 'Från batteriet', watt(Math.abs(a.dcW)), 'battery'] : null]));
    v.append(bild(ritaVaxel, 140, 262, m), matare(finns(ut) ? ut / 2400 : null, 'house', watt(ut), 'av 2 400 W', 'Växelriktaren lämnar'));
    d.append(v, hoger, el('p', 'dov small so-modellrad', a.modell || 'MultiPlus-II 12/3000/120-32'));
    return d;
  }
  function ritaLadd(h, m) { if (nytt(h, [m.la, m.sol, solDagar(m)])) h.replaceChildren(laddKort(m)); }
  function ritaVx(h, m) { if (nytt(h, [m.vx, m.last, m.nat, m.vdc, m.soc])) h.replaceChildren(vxKort(m)); }
  function socText(m) { return finns(m.soc) ? tal(m.soc, m.soc % 1 ? 1 : 0) + ' %' : '–'; }
  var HJALP = { api: function (a) { return C.api(a); }, lage: lage, watt: watt, enhet: enhet, batText: batText, soc: socText, laddare: laddKort, vaxel: vxKort };

  function rita() {
    if (!C) return;
    var m = lage();
    [['flode', ritaFlode], ['batteri', ritaBat], ['summor', ritaDag], ['laddare', ritaLadd], ['vaxel', ritaVx]].forEach(function (x) { var h = kort(x[0]); if (h) x[1](h, m); });
  }
  function info() {
    var m = lage(), st = status(m), k = HubKortInfo.kalla('Victron VRM', m.t, m.fel);
    if (k.ton === 'bra') k.text = 'Svarar, anläggningen rapporterade ' + HubKortInfo.nar(m.t); else if (k.ton === 'obs') k.text = 'Anläggningen rapporterade senast ' + HubKortInfo.nar(m.t);
    return {
      tal: m.finns ? [[finns(m.soc) ? tal(m.soc) + ' %' : '–', 'batteri', m.soc <= 30 ? 'obs' : ''], [watt(m.sol), 'sol just nu'], [watt(m.last), 'förbrukas']] : [],
      rader: [['Status', st[1], st[0]], ['Växelriktaren', LAGE[m.vx.lage] || '–'], ['Solcellsladdaren', LAGE[m.la.lage] || '–'], ['Batteriet', batText(m)]], kallor: [k]
    };
  }
  HubKortInfo.reg(['flode', 'batteri', 'summor', 'laddare', 'vaxel'].map(function (x) { return 'solceller.' + x; }), info);
  document.addEventListener('visibilitychange', hamta);
  window.HubSolceller = {
    render: function (core) { C = core; rita(); hamta(); if (window.HubElnat) window.HubElnat.render(core); },
    /** Byggstenarna till andra kort på sidan (elnat.js). */
    delar: { matare: matare, brickor: brickor },
    /** Hela flödet i ett annat kort, ur det som redan är hämtat. */
    system: function (h, core) { C = C || core; ritaFlode(h, lage(), true); }
  };
})();
