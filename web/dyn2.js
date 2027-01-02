/* Dynamisk 2.0+ (Niklas 2027-01-02: "helt egna supertydliga animationer", bakgrund som skiftar mellan fem färger man kan byta ut, "räkna med att
 * användaren har resurser"). Hämtas av tema.js först när temat väljs, på hubbens sidor och i Savidden-appen.
 *
 * Bakgrunden: strömmande ljus i WebGL, räknat i en fjärdedel till halva skärmens upplösning och uppskalat. Den svarar på tryck och flikbyten.
 * Färgvågen: var tjugonde sekund sveper en ring över skärmen med nästa färg. Varje kort byter färg när ringen når det.
 * Korten: ljus som alltid går runt kanten på korten som syns, och de lutar mot musen.
 * Gnistor: vid tryck och flikbyten, i en egen duk som bara finns medan de lever.
 *
 * Hinner enheten inte med (Niklas: "min bärbara ... tvekade en del") tas det tyngsta bort i steg, se KRAFT. Steget minns enheten. Utan WebGL gäller Dynamisks vanliga bakgrund. Med minskad rörelse, eller Rörligt ljus av i
 * appen, ritas en stilla bild. Inget rör sig när sidan är dold. */
(function () {
  'use strict';
  var rot = document.documentElement, app = !!window.HubAppen;
  var VARV = 20000, VAG = 2200, KORT = '.kort';
  var igang = false, ror = false, f = [], steg = 0, klocka = null, raf = 0;
  var duk = null, gl = null, prog = null, U = {}, trasig = false;
  var start = performance.now(), vag = null, ringar = [], mus = [0, 0], musMal = [0, 0], drag = 0, dragMal = 0;

  /* ---------- KRAFT: hur mycket enheten orkar ----------
   * 0 allt. 1 grövre bakgrund. 2 dessutom står ljuset runt korten still utom under musen, korten lutar inte, färre gnistor, enklare flikbyte.
   * 3 dessutom grövst bakgrund som ritas mer sällan. Färgvågen, ringarna och färgskiftet finns alltid kvar. */
  var NYCKEL = 'hubb-dyn2-kraft', DAGAR = 3, SKALA = app ? [.3, .24, .18, .14] : [.42, .3, .2, .14];
  var kraft = (function () {
    try {
      var s = JSON.parse(localStorage.getItem(NYCKEL) || 'null');
      // efter några dagar provas ett steg upp igen, ifall det bara var något annat som tog kraften just då
      if (s && s.k >= 0 && s.k <= 3) {
        if (s.k && Date.now() - s.t > DAGAR * 864e5) localStorage.setItem(NYCKEL, JSON.stringify(s = { k: s.k - 1, t: Date.now() }));
        return s.k;
      }
    } catch (e) { /* utan lager börjar den om varje gång */ }
    return (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4 ? 1 : 0;
  })(), skala = SKALA[kraft];
  function sattKraft(k) {
    kraft = k; skala = SKALA[k]; rot.setAttribute('data-d2kraft', k);
    if (k > 1) slapp();
    try { localStorage.setItem(NYCKEL, JSON.stringify({ k: k, t: Date.now() })); } catch (e) { /* gäller sidan ut */ }
    matt();
  }
  /* Nittio bilder i taget. Två hackiga omgångar i rad, eller en riktigt hackig, sänker ett steg. De första sekunderna räknas inte, då hämtar sidan sitt innehåll. */
  var forra = 0, sega = 0, raknade = 0, hackiga = 0, matFran = 0;
  function mat(nu) {
    var dt = nu - forra; forra = nu;
    if (kraft > 2 || nu < matFran || dt <= 0 || dt > 400) return;
    raknade++; if (dt > 30) sega++;
    if (raknade < 90) return;
    var del = sega / raknade; raknade = sega = 0;
    hackiga = del > .22 ? hackiga + (del > .6 ? 2 : 1) : 0;
    if (hackiga > 1) { hackiga = 0; matFran = nu + 1500; sattKraft(kraft + 1); }
  }

  /* ---------- Färgerna ---------- */
  function rgb(h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16) / 255; }); }
  function ljushet(c) { return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }
  /** Samma färg, så ljus att text och linjer syns på de mörka korten. */
  function laslig(c) { for (var i = 0; i < 12 && ljushet(c) < .44; i++) c = c.map(function (x) { return x + (1 - x) * .12; }); return c; }
  function tre(c) { return c.map(function (x) { return Math.round(x * 255); }).join(' '); }
  function accent(i) { return tre(laslig(f[i % 5])); }
  function satsRot() {
    ['--ka', '--kb'].forEach(function (p, i) { rot.style.setProperty(p, accent(steg + i)); });
    ['--dA', '--dB', '--dC'].forEach(function (p, i) { rot.style.setProperty(p, window.HubTema.farger2()[(steg + i) % 5]); });
  }
  function lasFarger() {
    f = window.HubTema.farger2().map(rgb);
    f.forEach(function (c, i) { rot.style.setProperty('--d2-' + (i + 1), 'rgb(' + tre(laslig(c)) + ')'); });
    satsRot();
  }

  /* ---------- Bakgrunden ---------- */
  var VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  var FS = ['precision highp float;',
    'uniform vec2 R,K,O;uniform float T,V,D;uniform vec3 A,B,C,N;uniform vec3 P[4];',
    'float h(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}',
    'float n(vec2 p){vec2 i=floor(p),g=fract(p);g=g*g*g*(g*(g*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),g.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),g.x),g.y);}',
    'float fb(vec2 p){float s=0.,a=.5;for(int i=0;i<3;i++){s+=a*n(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}',
    'void main(){',
    ' float m=min(R.x,R.y);vec2 u=(gl_FragCoord.xy-.5*R)/m,o=u;',
    ' float gl=0.;',
    ' for(int i=0;i<4;i++){vec2 d=u-P[i].xy;float l=length(d)+1e-4,a=P[i].z;float w=exp(-64.*(l-a*.95)*(l-a*.95))*exp(-a*2.2)*step(.001,a);u+=d/l*w*.09;gl+=w;}',
    // färgvågen: en ring (kvadraten skrivs ut: pow av ett negativt tal är odefinierat och blir svart på en del grafikkretsar) från O, innanför är de nya färgerna
    ' float dv=length(o-O),rv=V*2.9,band=exp(-49.*(dv-rv)*(dv-rv))*step(.0001,V)*(1.-smoothstep(.82,1.,V));',
    ' float ny=V>0.?smoothstep(.05,-.05,dv-rv):0.;u+=normalize(o-O+1e-4)*band*.12;',
    ' vec3 c1=mix(A,B,ny),c2=mix(B,C,ny),c3=mix(C,N,ny);',
    ' u+=K*.05;u.x+=D*.35;',
    ' float t=T*.055;vec2 q=vec2(fb(u*1.15+vec2(t,-t*.7)),fb(u*1.15+vec2(5.2-t*.8,1.3+t)));',
    ' vec2 r=vec2(fb(u*1.05+2.1*q+vec2(1.7,9.2)+t*1.3),fb(u*1.05+2.1*q+vec2(8.3,2.8)-t));',
    ' float g=fb(u*.95+2.3*r);',
    ' vec3 col=c1*.05+vec3(.008,.008,.02);',
    ' float m2=pow(smoothstep(.45,.85,q.x),1.3),m3=pow(smoothstep(.5,.85,r.y),1.6);',
    // färgerna tränger undan varandra, annars blir orange och turkos en grumlig beige
    ' col+=c1*pow(smoothstep(.22,.85,g),1.5)*.95*(1.-.85*m2)*(1.-.8*m3)+c2*m2*.8*(1.-.7*m3)+c3*m3*.7;',
    // ljusa trådar som följer strömmen
    ' float s1=abs(sin((g*5.+q.y*2.6+t*.9)*3.1416)),s2=abs(sin((r.x*6.-q.x*2.+t*.7)*3.1416));',
    ' float l1=pow(1.-s1,13.),l2=pow(1.-s2,18.);',
    ' col+=mix(c1,vec3(1.),.35)*l1*smoothstep(.3,.7,g)*.55+mix(c2,vec3(1.),.3)*l2*smoothstep(.35,.7,r.y)*.42;',
    ' col+=mix(c1,vec3(1.),.55)*band*1.15+mix(c1,vec3(1.),.4)*gl*.75;',
    ' col*=1.-.42*dot(o,o)*min(R.x,R.y)/max(R.x,R.y);',
    ' col=max(mix(vec3(dot(col,vec3(.21,.72,.07))),col,1.28),0.);col=1.-exp(-col*1.35);col+=(h(gl_FragCoord.xy+fract(T)*61.)-.5)*.014;',
    ' gl_FragColor=vec4(col,1.);}'].join('\n');

  function byggGl() {
    if (duk || trasig) return !trasig;
    duk = document.createElement('canvas'); duk.className = 'd2-duk'; duk.setAttribute('aria-hidden', 'true');
    gl = duk.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) { trasig = true; duk = null; return false; }
    duk.addEventListener('webglcontextlost', function (e) { e.preventDefault(); prog = null; });
    duk.addEventListener('webglcontextrestored', function () { if (igang) { kompilera(); matt(); vakna(); } });
    if (!kompilera()) { trasig = true; duk = gl = null; return false; }
    return true;
  }
  function kompilera() {
    function sk(typ, kod) { var s = gl.createShader(typ); gl.shaderSource(s, kod); gl.compileShader(s); return s; }
    prog = gl.createProgram();
    var v = sk(gl.VERTEX_SHADER, VS), s = sk(gl.FRAGMENT_SHADER, FS);
    gl.attachShader(prog, v); gl.attachShader(prog, s); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { if (!gl.isContextLost()) console.warn('Dynamisk 2.0+', gl.getShaderInfoLog(s)); prog = null; return false; }
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var p = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
    ['R', 'K', 'O', 'T', 'V', 'D', 'A', 'B', 'C', 'N', 'P'].forEach(function (k) { U[k] = gl.getUniformLocation(prog, k); });
    return true;
  }
  function matt() {
    if (!duk) return;
    var w = Math.max(2, Math.round(innerWidth * skala)), h = Math.max(2, Math.round(innerHeight * skala));
    if (duk.width !== w || duk.height !== h) { duk.width = w; duk.height = h; }
    if (!ror) rita(performance.now());
  }
  /** Skärmens punkt i bakgrundens mått: mitten är 0, kortaste sidan är 1. */
  function punkt(x, y) { var m = Math.min(innerWidth, innerHeight); return [(x - innerWidth / 2) / m, (innerHeight / 2 - y) / m]; }
  function rita(nu) {
    if (!prog || gl.isContextLost()) return;
    var i, p = new Float32Array(12);
    ringar = ringar.filter(function (r) { return nu - r.t < 2200; });
    for (i = 0; i < 4 && i < ringar.length; i++) { p[i * 3] = ringar[i].p[0]; p[i * 3 + 1] = ringar[i].p[1]; p[i * 3 + 2] = Math.max(.002, (nu - ringar[i].t) / 1000); }
    gl.viewport(0, 0, duk.width, duk.height);
    gl.uniform2f(U.R, duk.width, duk.height); gl.uniform2f(U.K, mus[0], mus[1]); gl.uniform2f(U.O, vag ? vag.p[0] : 0, vag ? vag.p[1] : 0);
    gl.uniform1f(U.T, ((nu - start) / 1000 + 40) % 7200); gl.uniform1f(U.V, vag ? vagDel(nu) : 0); gl.uniform1f(U.D, drag);
    ['A', 'B', 'C', 'N'].forEach(function (k, j) { gl.uniform3fv(U[k], f[(steg + j) % 5]); });
    gl.uniform3fv(U.P, p);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function vagDel(nu) { var x = Math.min(1, Math.max(0, (nu - vag.t) / VAG)); return 1 - Math.pow(1 - x, 1.7); }

  /* Trettio bilder i sekunden när bakgrunden bara strömmar (femton på det lägsta steget), alla när något händer. */
  var senast = 0;
  function bild(nu) {
    raf = 0;
    if (!igang || !ror || document.hidden) return;
    raf = requestAnimationFrame(bild);
    mat(nu);
    var livligt = vag || ringar.length || Math.abs(drag - dragMal) > .002;
    if (!livligt && nu - senast < (kraft > 2 ? 64 : 31)) return;
    senast = nu;
    mus[0] += (musMal[0] - mus[0]) * .07; mus[1] += (musMal[1] - mus[1]) * .07; drag += (dragMal - drag) * .09;
    if (vag && nu - vag.t >= VAG) klarVag();
    rita(nu);
  }
  function vakna() { if (igang && ror && !raf && !document.hidden) { forra = performance.now(); raknade = sega = 0; matFran = Math.max(matFran, forra + 1000); raf = requestAnimationFrame(bild); } }

  /* ---------- Färgvågen ---------- */
  function startaVag(x, y) {
    if (vag || !igang) return;
    if (!ror || document.hidden) { if (ror) return; steg = (steg + 1) % 5; satsRot(); rita(performance.now()); return; }
    if (x == null) { x = innerWidth * (.1 + .8 * Math.random()); y = Math.random() < .5 ? 0 : innerHeight; }
    vag = { p: punkt(x, y), t: performance.now(), tider: [] };
    var ny = [accent(steg + 1), accent(steg + 2)], m = Math.min(innerWidth, innerHeight), denna = vag;
    synliga().forEach(function (k) {
      var r = k.getBoundingClientRect(), a = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y) / m / 2.9;
      // tiden då ringen når kortets mitt, vagDel baklänges
      var ms = VAG * (1 - Math.pow(1 - Math.min(.95, a), 1 / 1.7));
      denna.tider.push(setTimeout(function () {
        k.style.setProperty('--ka', ny[0]); k.style.setProperty('--kb', ny[1]); traff(k);
      }, ms));
    });
    vakna();
  }
  function klarVag() {
    if (!vag) return;
    vag.tider.forEach(clearTimeout); vag = null;
    steg = (steg + 1) % 5; satsRot();
    document.querySelectorAll(KORT).forEach(function (k) { k.style.removeProperty('--ka'); k.style.removeProperty('--kb'); });
  }
  /** Ringen går genom kortet: det lyfter till och blixtrar. */
  function traff(k) {
    if (!k.animate || k.matches('.flyttas, .andras')) return;
    k.animate({ scale: ['1', '1.035', '.992', '1'] }, { duration: 760, easing: 'cubic-bezier(.2,.8,.3,1)' });
    var u = k.querySelector(':scope > .d2-kant > u');
    if (u) u.animate({ opacity: [0, .5, 0], transform: ['translateX(-70%)', 'translateX(70%)'] }, { duration: 760, easing: 'ease-out' });
  }

  /* ---------- Ljuset runt korten ---------- */
  var syn = null, syns = new Set(), sok = null;
  function synliga() { return Array.from(syns).filter(function (k) { return k.isConnected && k.offsetParent; }); }
  function kant(k) {
    if (k.querySelector(':scope > .d2-kant')) return;
    var d = Math.ceil(Math.hypot(k.offsetWidth, k.offsetHeight)), h = document.createElement('div');
    if (!d || d > 2400) return;
    h.className = 'd2-kant'; h._utanHojd = true; h.setAttribute('aria-hidden', 'true');   // kortets höjd ändras inte, se kort.js
    var i = document.createElement('i'), b = document.createElement('b');
    b.style.width = b.style.height = d + 'px'; b.style.margin = -d / 2 + 'px';
    b.style.animationDelay = -(d % 9) + 's';   // korten ska inte gå i takt
    i.append(b); h.append(i, document.createElement('u'));
    k.append(h);
  }
  function borta(k) { var h = k.querySelector(':scope > .d2-kant'); if (h) h.remove(); }
  function startaKanter() {
    if (!window.IntersectionObserver) return;
    syn = new IntersectionObserver(function (l) {
      l.forEach(function (e) { if (e.isIntersecting && ror) { syns.add(e.target); kant(e.target); } else { syns.delete(e.target); borta(e.target); } });
    }, { rootMargin: '40px' });
    leta();
    sok = setInterval(leta, 2000);
  }
  function leta() {   // nya kort, och kort som ritats om inifrån
    if (document.hidden) return;
    document.querySelectorAll(KORT).forEach(function (k) { if (!k._d2) { k._d2 = true; syn.observe(k); } else if (syns.has(k) && ror) kant(k); });
  }
  function stoppaKanter() {
    clearInterval(sok); if (syn) syn.disconnect(); syn = null; syns.clear();
    document.querySelectorAll(KORT).forEach(function (k) { k._d2 = false; borta(k); luta(k); });
  }

  /* ---------- Korten lutar mot musen ---------- */
  var lutat = null;
  function luta(k, x, y) {
    if (x == null) { k.style.transform = ''; k.classList.remove('d2-lutar'); return; }
    var r = k.getBoundingClientRect(), a = (x - r.left) / r.width - .5, b = (y - r.top) / r.height - .5, g = Math.min(5, 1500 / Math.max(r.width, r.height));
    k.classList.add('d2-lutar');
    k.style.transform = 'perspective(1100px) rotateX(' + (-b * g).toFixed(2) + 'deg) rotateY(' + (a * g).toFixed(2) + 'deg)';
  }
  function slapp() { if (lutat) { luta(lutat); lutat = null; } }
  function musen(h) {
    if (!igang || !ror || h.pointerType !== 'mouse') return;
    musMal = punkt(h.clientX, h.clientY);
    var k = h.target.closest && h.target.closest('.view.rut > .kort:not(.flyttas, .andras)');
    if (h.buttons || document.body.classList.contains('kort-drar')) { slapp(); return; }
    if (k !== lutat) { slapp(); lutat = k; }
    if (k && kraft < 2) luta(k, h.clientX, h.clientY);
  }

  /* ---------- Gnistor ---------- */
  var gd = null, gc = null, gnistor = [], cirklar = [], graf = 0, gtid = 0;
  function gnista(x, y, antal, kraft, rikt) {
    if (!igang || !ror) return;
    if (kraft > 1) antal = Math.ceil(antal * .45);
    for (var i = 0; i < antal && gnistor.length < 420; i++) {
      var v = rikt == null ? Math.random() * 6.283 : rikt + (Math.random() - .5) * 1.5, s = kraft * (.25 + Math.random());
      gnistor.push({ x: x, y: y, vx: Math.cos(v) * s, vy: Math.sin(v) * s, l: 1, d: .9 + Math.random() * 1.3, b: 1 + Math.random() * 2.2, f: i % 5 });
    }
    if (!gd) { gd = document.createElement('canvas'); gd.className = 'd2-gnistor'; gd.setAttribute('aria-hidden', 'true'); gd.width = innerWidth; gd.height = innerHeight; gc = gd.getContext('2d'); document.body.append(gd); }
    if (!graf) { gtid = performance.now(); graf = requestAnimationFrame(ritaGnistor); }
  }
  function ritaGnistor(nu) {
    var dt = Math.max(0, Math.min(.05, (nu - gtid) / 1000)); gtid = nu; graf = 0;   // första bilden kan ha en tid före trycket
    gc.globalCompositeOperation = 'source-over'; gc.clearRect(0, 0, gd.width, gd.height); gc.globalCompositeOperation = 'lighter'; gc.lineCap = 'round';
    gnistor = gnistor.filter(function (g) { g.l -= dt * g.d; return g.l > 0; });
    cirklar = cirklar.filter(function (c) { c.l -= dt * 1.7; return c.l > 0; });
    for (var k = 0; k < 5; k++) {
      var c = tre(laslig(f[k])).split(' ').join(',');
      gnistor.forEach(function (g) {
        if (g.f !== k) return;
        g.vx *= 1 - 2.2 * dt; g.vy = g.vy * (1 - 2.2 * dt) + 420 * dt; g.x += g.vx * dt; g.y += g.vy * dt;
        gc.lineWidth = g.b * 3.4; gc.strokeStyle = 'rgba(' + c + ',' + g.l * .28 + ')'; streck(g);
        gc.lineWidth = g.b; gc.strokeStyle = 'rgba(' + c + ',' + g.l + ')'; streck(g);
      });
      cirklar.forEach(function (o) {
        if (o.f !== k) return;
        gc.lineWidth = 1 + o.l * 5; gc.strokeStyle = 'rgba(' + c + ',' + o.l * .9 + ')'; gc.beginPath(); gc.arc(o.x, o.y, (1 - o.l * o.l) * o.r, 0, 6.284); gc.stroke();
      });
    }
    if (gnistor.length || cirklar.length) graf = requestAnimationFrame(ritaGnistor); else { gd.remove(); gd = gc = null; }
  }
  function streck(g) { gc.beginPath(); gc.moveTo(g.x, g.y); gc.lineTo(g.x - g.vx * .035, g.y - g.vy * .035); gc.stroke(); }

  function tryck(h) {
    if (!igang || !ror || !h.isPrimary || h.button) return;
    slapp();
    ringar.unshift({ p: punkt(h.clientX, h.clientY), t: performance.now() }); ringar.length = Math.min(4, ringar.length);
    cirklar.push({ x: h.clientX, y: h.clientY, r: 74, l: 1, f: steg }, { x: h.clientX, y: h.clientY, r: 118, l: 1, f: (steg + 1) % 5 });
    gnista(h.clientX, h.clientY, h.target.closest && h.target.closest('button, a, [role="button"], label') ? 22 : 9, 330);
    vakna();
  }

  /* ---------- Av och på ---------- */
  function synlig() { if (!document.hidden) { matt(); vakna(); } }
  function pa() {
    if (!document.body) { document.addEventListener('DOMContentLoaded', pa, { once: true }); return; }
    if (!rot.hasAttribute('data-dyn2')) return;
    lasFarger();
    var nyRor = window.HubTema.ror();
    if (igang && nyRor === ror) { if (!ror) rita(performance.now()); return; }
    if (igang) av(true);
    igang = true; ror = nyRor; matFran = performance.now() + 5000;
    rot.setAttribute('data-d2kraft', kraft);
    rot.toggleAttribute('data-d2ror', ror);
    if (byggGl()) { document.body.prepend(duk); rot.setAttribute('data-d2gl', ''); matt(); }
    if (ror) startaKanter();
    clearInterval(klocka); klocka = setInterval(function () { startaVag(); }, VARV);   // färgen byts även när inget rör sig, då utan våg
    addEventListener('resize', matt); document.addEventListener('visibilitychange', synlig);
    addEventListener('pointermove', musen, { passive: true }); addEventListener('pointerdown', tryck, { passive: true }); document.addEventListener('pointerleave', slapp);
    vakna();
  }
  function av(kort) {
    if (!igang) return;
    igang = false; clearInterval(klocka); cancelAnimationFrame(raf); raf = 0;
    if (vag) { vag.tider.forEach(clearTimeout); vag = null; }
    slapp(); stoppaKanter();
    removeEventListener('resize', matt); document.removeEventListener('visibilitychange', synlig);
    removeEventListener('pointermove', musen); removeEventListener('pointerdown', tryck); document.removeEventListener('pointerleave', slapp);
    rot.removeAttribute('data-d2gl'); rot.removeAttribute('data-d2ror'); rot.removeAttribute('data-d2kraft');
    if (duk) duk.remove();
    if (kort === true) return;
    ['--ka', '--kb', '--d2-1', '--d2-2', '--d2-3', '--d2-4', '--d2-5'].forEach(function (p) { rot.style.removeProperty(p); });
    document.querySelectorAll(KORT).forEach(function (k) { k.style.removeProperty('--ka'); k.style.removeProperty('--kb'); });
  }

  window.HubDyn2 = {
    pa: pa, av: av,
    farger: function () { if (igang) { lasFarger(); if (!ror) rita(performance.now()); } },
    vag: startaVag,
    /** Flikbytet: bakgrunden dras med åt sidan och gnistor slår upp ur skarven eller där man klickade. */
    byte: function (r, x, y) {
      if (!igang || !ror) return;
      dragMal += r; vakna();
      if (x == null) return;
      gnista(x, y, 60, 760); cirklar.push({ x: x, y: y, r: 260, l: 1, f: (steg + 2) % 5 });
    },
    /** Hur mycket sidorna ska backa mitt i ett byte */
    DJUP: .13
  };
  pa();
})();
