/* Fjärrhjälp (Niklas 2026-12-26), egen underflik i Mobilkontroll. Ronnys platta och våra enheter visas var för sig.
 * Avdelningarna är egna kort i en stapel (Niklas 2026-12-27): Fjärrhjälp, Ring och meddela, Felsök, Status, Appar, batteri och utrymme och
 * Säkerhetskopior. Kortet Vald enhet ligger ovanför och har läget, lösenfrasen, nya enheter och rapporterna från Ronny.
 * Servern är backend/Fjarrhjalp.js, appen ligger i hjalpapp/.
 * Uppdragen signeras här. Signeringsnyckeln ligger krypterad i hubben och öppnas med ägarens lösenfras, bara i webbläsaren:
 * lösenfrasen skickas och sparas aldrig. Den öppnade nyckeln ligger kvar i den här webbläsaren i tolv timmar (Niklas 2026-12-26) som en
 * CryptoKey som inte går att läsa ut, bara använda. Text som skrivs på enheten krypteras med enhetens egen nyckel. */
(function () {
  'use strict';
  var VARV = 600000, OPPEN_MS = 12 * 3600000;
  var RONNY = 'se.ronnyhub.launcher', GK = 'se.grutek.launcher', JAG = 'se.grutek.hjalp', GRUPPER = [['ronny', 'Ronny'], ['vara', 'Våra enheter'], ['ovriga', 'Övriga enheter']];
  var C = null, D = null, KOPIOR = null, RAPPORTER = null, APPAR = null, timer = null, synlig = false, upptagen = false;
  var privat = null, oppenTill = 0, kanal = null, lasTimer = null, vald = '', vackt = '', bild = null, svar = '', fraga = '', versioner = null, versionTid = 0, egenTid = 0, egen = null, korning = 0, sistaN = 0, jobb = null, jobbTimer = null, launchern = {}, visaFraga = false, borjat = false;
  var apparD = '', apparOppen = {};
  var namnPa = {}, kommando = '', grupp = 'ronny', rapport = null, rapportBort = '', valda = {};
  /* Uppdrag från 1.19 som inte är fjärrstyrning: remsan visas inte på enheten. */
  var EGET = { ring: 1, medd: 1, halsa: 1, drar: 1 }, meddText = '', drar = null;
  /* Reglagen: senast lästa värden, det som ställs just nu, rutan Alla (null = inte rörd) och vad som hände senast. */
  var REG = null, regVal = {}, regAlla = null, regText = null;
  /* Färdiga kommandon. Aldrig "pm clear", inte ens med --cache-only: den hänger sig, och på Android 11 och 12 raderar den all data i appen. */
  function starta(app) { return 'am force-stop ' + app + '; am start -W -a android.intent.action.MAIN -c android.intent.category.HOME'; }
  /* Svaret med Kopiera överst, så att en lång logg inte behöver markeras för hand. */
  /* tekniskt: det långa, ihopfällt under texten. Kopiera tar alltid med allt. */
  function svarsruta(text, rubrik, tekniskt) {
    var pre = C.el('pre', 'hj-svar', text), mer = tekniskt ? nod('details', 'hj-teknisk', [C.el('summary', 'small', 'Teknisk logg'), C.el('pre', 'hj-svar', tekniskt)]) : null;
    var allt = nod('div', null, [pre, mer]);
    var b = knapp('Kopiera', null, function () {
      var klar = function () { b.textContent = 'Kopierat'; setTimeout(function () { b.textContent = 'Kopiera'; }, 2000); };
      var markera = function () {
        var val = window.getSelection(), r = document.createRange();
        if (mer) mer.open = true;
        r.selectNodeContents(allt); val.removeAllRanges(); val.addRange(r);
        var gick = false; try { gick = document.execCommand('copy'); } catch (e) { }
        if (gick) { val.removeAllRanges(); klar(); } else not('Texten är markerad. Kopiera den med Ctrl+C eller Dela.', true);
      };
      if (navigator.clipboard) navigator.clipboard.writeText(tekniskt ? text + '\n\nTeknisk logg\n\n' + tekniskt : text).then(klar, markera); else markera();
    });
    return nod('div', null, [nod('div', 'adm-knappar hj-rad', [rubrik ? C.el('strong', 'small', rubrik) : null, b]), allt]);
  }
  /* Bara appens egna varningar och fel, och hjälpappens. Äldre Android kan inte filtrera på app, då söks raderna fram. */
  function applogg(app) {
    return "U=$(pm list packages -U " + app + " | grep -F 'package:" + app + " ' | sed 's/.*uid://'); { logcat -d -t 300 --uid=$U '*:W' 2>/dev/null || logcat -d -t 5000 '*:W' | grep -F -e " + app + " -e AndroidRuntime -e chromium; logcat -d -t 50 -s Fjarrhjalp; } | grep -v '^--------- '; true";
  }
  /* Stänger appen ($A) och tar fram den igen i det aktiva kontot ($U). Är appen inte enhetens startsida öppnas den direkt. */
  function oppnaIgen(namn) {
    return [
      "if ! pm path --user $U $A >/dev/null 2>&1; then echo '" + namn + " finns inte på enheten.'; exit 1; fi",
      "nummer() { ps -A -o USER,PID,NAME | grep \"^u${U}_\" | grep \" $A\\$\" | sed 's/^[^ ]* *\\([0-9]*\\) .*/\\1/'; }",   // bara det aktiva kontots, så att Jessis launcher får vara i fred
      "P=$(nummer); am force-stop --user $U $A; sleep 1; [ -n \"$P\" ] && [ \"$(nummer)\" = \"$P\" ] && { echo '" + namn + " gick inte att stänga.'; F=1; }",
      "H=$(cmd package resolve-activity --user $U --brief -a android.intent.action.MAIN -c android.intent.category.HOME | tail -1)",
      "case \"$H\" in $A/*) am start -W -a android.intent.action.MAIN -c android.intent.category.HOME;; *) am start -W -n \"$(cmd package resolve-activity --user $U --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER $A | tail -1)\";; esac >/dev/null 2>&1",
      // Låsskärmen kan ligga över fast appen är främst (sett på plattan 2026-12-27). Utan PIN-kod går den att ta bort härifrån.
      "akt() { dumpsys activity activities 2>/dev/null; }; last() { D=$(akt); echo \"$D\" | grep -q 'KeyguardShowing=true' && ! echo \"$D\" | grep -q 'Occluded=true'; }",
      "sleep 2; last && { input keyevent 224; wm dismiss-keyguard; sleep 2; }",
      "if [ -z \"$(nummer)\" ] || ! akt | grep 'ResumedActivity' | grep -q \" $A/\"; then echo '" + namn + " syns inte på skärmen. Tryck på Visa skärmen och titta.'; F=1; elif last; then echo '" + namn + " är igång, men låsskärmen ligger över.'; F=1; else echo '" + namn + " är igång och syns på skärmen.'; fi"
    ].join('\n');
  }
  /* Gör som vanligt (Niklas 2026-12-26): väcker skärmen, höjer ljudet till minst 60 %, ställer ljusstyrkan, startar om appen och går till
   * startsidan. Tar inte bort något. Varje rad i svaret säger vad som faktiskt gjordes. Är appen inte enhetens startsida öppnas den direkt. */
  function somVanligt(app, namn) {
    return [
      "F=0; U=$(am get-current-user); A=" + app,
      "ljud() { cmd media_session volume --stream 3 --get 2>&1 | sed -n 's/.*volume is \\([0-9]*\\) in range \\[[0-9]*\\.\\.\\([0-9]*\\)\\].*/\\1 \\2/p' | tail -1; }",
      "input keyevent 224; sleep 1; if dumpsys power 2>/dev/null | grep -q 'mWakefulness=Awake'; then echo 'Skärmen är tänd.'; else echo 'Skärmen gick inte att tända.'; F=1; fi",
      "V=$(ljud); N=${V% *}; M=${V#* }",
      // "cmd media_session volume --set" svarar utan fel men höjer inget på vare sig plattan eller telefonen (provat 2026-12-26). Volymknappen fungerar.
      "if [ -z \"$V\" ]; then echo 'Medieljudet gick inte att läsa.'; F=1; else L=$(((M * 6 + 9) / 10)); if [ $N -ge $L ]; then echo \"Medieljudet var redan bra, $N av $M.\"; else B=$N; for i in 1 2 3 4; do input keyevent $(yes 24 | head -n $((L - N))); sleep 1; V=$(ljud); V=${V% *}; [ \"${V:-0}\" -gt $N ] || break; N=$V; [ $N -ge $L ] && break; done; if [ $N -ge $L ]; then echo \"Medieljudet är höjt från $B till $N av $M.\"; else echo \"Medieljudet gick inte att höja hela vägen, det är $N av $M.\"; F=1; fi; fi; fi",
      // OnePlus svarar utan fel men ändrar inget (provat på plattan 2026-12-26)
      "B=$(settings get system screen_brightness); cmd display set-brightness 0.4 >/dev/null 2>&1; sleep 1; if [ \"$(settings get system screen_brightness)\" != \"$B\" ]; then echo 'Ljusstyrkan är ändrad till en lagom nivå.'; else echo 'Ljusstyrkan är oförändrad. Är skärmen för mörk får den höjas på enheten.'; fi",
      oppnaIgen(namn),
      "exit $F"
    ].join('\n');
  }
  /* ---------- Ljud, ljus och text (Niklas 2026-12-27). Vanliga adb-uppdrag, så det fungerar med alla versioner av Fjärrhjälp. ----------
   * Efter varje ändring läses enhetens verkliga värden och skickas sist i svaret, efter "@@". Reglagen visar dem, så de studsar inte. */
  var LAS = [
    "U=$(am get-current-user); F=0",
    "v() { cmd media_session volume --stream 3 --get 2>&1 | sed -n 's/.*volume is \\([0-9]*\\) in range \\[[0-9]*\\.\\.\\([0-9]*\\)\\].*/\\1 \\2/p' | tail -1; }",
    "s() { settings get --user $U system $1; }",
    "las() { echo \"@@$(v)|$(s screen_brightness)|$(s screen_brightness_mode)|$(s font_scale)|$(settings get global zen_mode)|$(settings get global mode_ringer)|$U|$(dumpsys display | sed -n 's/.*mScreenBrightnessRangeMaximum=//p' | tail -1)|$(dumpsys window windows | grep -o 'sbrt=[0-9.]*' | head -1)\"; }",
    "trap las EXIT"
  ].join('\n');
  var LJUD = 'am broadcast --user 0 --include-stopped-packages --receiver-foreground -n ' + JAG + '/.Ljud --ei ';
  var STALL = {
    // Från Fjärrhjälp 1.21 ställer appen ljudet (Ljud.java). Annars volymknapparna, för Android nekar adb att sätta det direkt. På en del enheter
    // gör knapparna inget med släckt skärm, så den tänds om första försöket inte räckte.
    ljud: function (n) { return LJUD + "ljud " + n + " >/dev/null 2>&1; for i in 1 2 3 4; do V=$(v); [ -n \"$V\" ] || break; D=$((" + n + " - ${V% *})); [ $D = 0 ] && break; [ $i = 2 ] && { input keyevent 224; sleep 1; }; K=24; [ $D -lt 0 ] && { K=25; D=$((0 - D)); }; input keyevent $(yes $K | head -n $D); sleep 1; done"; },
    ljus: function (n) { return "settings put --user $U system screen_brightness_mode 0; settings put --user $U system screen_brightness " + n + "; sleep 1"; },
    sjalv: function () { return "settings put --user $U system screen_brightness_mode 1; sleep 1"; },
    text: function (n) { return "settings put --user $U system font_scale " + n / 100 + "; sleep 1"; },
    storej: function () { return "cmd notification set_dnd off; sleep 1"; },
    ljudlost: function () { return "cmd notification allow_dnd " + JAG + "; " + LJUD + "lage 2 >/dev/null 2>&1; sleep 1; cmd notification disallow_dnd " + JAG; }
  };
  function oppnaApp(e) { return e.grupp === 'ronny' ? [RONNY, 'Ronnys sida'] : [GK, 'Launchern']; }
  /* vad: { ljud: 9, ljus: 120, text: 100, … , om: true }. Tomt = bara läsa av. */
  function stall(e, vad) {
    var a = oppnaApp(e);
    skicka(e, 'adb', { cmd: [LAS].concat(Object.keys(STALL).filter(function (k) { return vad[k] != null && vad[k] !== false; }).map(function (k) { return STALL[k](vad[k]); }), vad.om ? ['A=' + a[0], oppnaIgen(a[1])] : [], 'exit $F').join('\n'), sek: 60 }, 10, 0, 'reglage', vad);
  }
  var SNABB = {
    ronny: [['Gör som vanligt', somVanligt(RONNY, 'Ronnys sida')], ['Starta om Ronnys sida', starta(RONNY)], ['Appens logg', applogg(RONNY)]],
    vara: [['Gör som vanligt', somVanligt(GK, 'Launchern')], ['Starta om launchern', starta(GK)], ['Appens logg', applogg(GK)]]
  };
  var ALLA = [
    ['Senaste krascherna', "logcat -b crash -d -t 200 | grep -v '^--------- '; true"],
    ['Hela loggen', 'logcat -d -t 400 *:W'],
    ['Minne och lagring', 'grep Mem /proc/meminfo; df -h /data; uptime']
  ];
  /* Svaret hinner fram innan enheten startar om. */
  var OMSTART = "(nohup sh -c 'sleep 4; svc power reboot' >/dev/null 2>&1 &); echo Startar om";

  SNABB.ovriga = SNABB.vara;   // någon annans telefon med launchern (Niklas 2026-12-27). Reglerna för gruppen ligger i backend/Fjarrhjalp.js
  function gruppNamn(g) { return (GRUPPER.filter(function (x) { return x[0] === g; })[0] || GRUPPER[1])[1]; }
  function $(id) { return document.getElementById(id); }
  function nod(tag, cls, barn) {
    var e = C.el(tag, cls);
    [].concat(barn || []).forEach(function (b) { if (b != null && b !== false) e.appendChild(typeof b === 'string' ? document.createTextNode(b) : b); });
    return e;
  }
  function knapp(text, cls, fn, av) {
    var b = C.el('button', 'knapp' + (cls ? ' ' + cls : ''), text);
    b.type = 'button'; b.disabled = !!av || upptagen;
    b.addEventListener('click', fn);
    return b;
  }
  function falt(typ, etikett, plats) { var i = C.el('input'); i.type = typ; i.placeholder = plats || etikett; i.setAttribute('aria-label', etikett); i.disabled = upptagen; return i; }
  function del(rubrik, barn) { return nod('section', 'mk-del hel', [C.el('h3', 'adm-grupp', rubrik)].concat(barn)); }
  function sedan(ms) {
    if (!ms) return 'aldrig';
    var m = Math.round((Date.now() - ms) / 60000);
    return m < 2 ? 'nyss' : m < 60 ? m + ' min sedan' : m < 2160 ? Math.round(m / 60) + ' tim sedan' : Math.round(m / 1440) + ' dagar sedan';
  }
  function not(t, fel) { [$('hj-not'), pop && pop.not].forEach(function (n) { if (n) { n.textContent = t || ''; n.className = 'small ' + (fel ? 'bad' : 'muted'); } }); }

  /* ---------- Kryptering ---------- */
  function b64(buf) { var s = ''; new Uint8Array(buf).forEach(function (x) { s += String.fromCharCode(x); }); return btoa(s); }
  function bytes(s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); }
  function utf8(s) { return new TextEncoder().encode(s); }
  function frasNyckel(fras, salt, varv) {
    return crypto.subtle.importKey('raw', utf8(fras.normalize('NFC')), 'PBKDF2', false, ['deriveKey']).then(function (k) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salt, iterations: varv }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    });
  }
  function skapaNyckel(fras) {
    var salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), par;
    return crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']).then(function (p) {
      par = p;
      return Promise.all([crypto.subtle.exportKey('spki', p.publicKey), crypto.subtle.exportKey('pkcs8', p.privateKey), frasNyckel(fras, salt, VARV)]);
    }).then(function (r) {
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, r[2], r[1]).then(function (d) {
        return { publik: b64(r[0]), salt: b64(salt), iv: b64(iv), data: b64(d), varv: VARV };
      });
    });
  }
  function lasUpp(fras) {
    var n = D.nyckel;
    return frasNyckel(fras, bytes(n.salt), n.varv).then(function (k) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(n.iv) }, k, bytes(n.data)); })
      .catch(function () { throw new Error('Fel lösenfras'); })
      .then(function (d) { return crypto.subtle.importKey('pkcs8', d, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']); })
      .then(function (k) { oppna(k, Date.now() + OPPEN_MS); return minne({ nyckel: k, publik: n.publik, till: oppenTill }).catch(function () {}); });
  }
  /* Den öppnade nyckeln i webbläsaren: utan argument läses den, med null tas den bort. */
  function minne(v) {
    return new Promise(function (ok, fel) {
      var q = indexedDB.open('hub-hjalp', 1);
      q.onupgradeneeded = function () { q.result.createObjectStore('n'); };
      q.onerror = function () { fel(q.error); };
      q.onsuccess = function () {
        var db = q.result, t = db.transaction('n', v === undefined ? 'readonly' : 'readwrite'), o = t.objectStore('n');
        var r = v === undefined ? o.get('oppen') : v ? o.put(v, 'oppen') : o.delete('oppen');
        t.oncomplete = function () { db.close(); ok(r.result); };
        t.onerror = t.onabort = function () { db.close(); fel(t.error); };
      };
    });
  }
  function oppna(k, till) {
    privat = k; oppenTill = till; clearTimeout(lasTimer);
    lasTimer = setTimeout(function () { las(); if (synlig) { not('Låst efter tolv timmar.'); rita(); } }, Math.max(0, till - Date.now()));
  }
  function minns() {
    if (privat || !D || !D.nyckel) return Promise.resolve();
    return minne().then(function (v) {
      if (!v || privat) return;
      if (v.till > Date.now() && v.till <= Date.now() + OPPEN_MS && v.publik === D.nyckel.publik) oppna(v.nyckel, v.till); else return minne(null);
    }).catch(function () {});
  }
  function slapp() { fbStang(); stangPop(); REG = null; privat = null; oppenTill = 0; bild = null; svar = ''; clearTimeout(lasTimer); }
  /* Låser i alla flikar i webbläsaren. */
  function las() { slapp(); minne(null).catch(function () {}); if (kanal) kanal.postMessage('las'); }
  function avtryck(publik) {
    return crypto.subtle.digest('SHA-256', utf8(publik)).then(function (d) { return Array.from(new Uint8Array(d)).map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join('').slice(0, 12); });
  }

  /* ---------- Snabbvägen via Firebase (Niklas 2026-12-27) ----------
   * Uppdraget är samma signerade text som annars, men läggs direkt i en låst databas som enheten lyssnar på. Kvitterar enheten inte inom ett
   * par sekunder skickas samma uppdrag via Apps Script. Enheten kör det aldrig två gånger. Appar uppdateras och tas bort alltid via hubben,
   * som för bok över det. Inloggningen gäller den här sidan, i högst en timme, och sparas inte. */
  var KVITTO_MS = 2500, VIA_HUBBEN = /^(uppdatera|taBort)$/;
  var fb = null, senastVia = null, hinder = '', orsak = '', efter = null;   // hinder: varför Firebase inte går att nå, orsak: varför det senaste uppdraget tog reserven
  function kanSnabbt(e) { var l = e && e.lage; return !!(window.EventSource && D && D.vag && D.vag.redo && D.vag.val === 'firebase' && l && l.wifi && l.appar && l.appar[JAG] >= 22 && !e.av); }
  function fbStang() { if (fb) { if (fb.es) fb.es.close(); clearTimeout(fb.slut); fb = null; } }
  function fbAdress(f, del) { return f.url + '/fh/' + f.id + (del ? '/' + del : '') + '.json?auth=' + encodeURIComponent(f.auth); }
  function fbSkriv(f, del, v) {
    return fetch(fbAdress(f, del) + '&print=silent', v === null ? { method: 'DELETE' } : { method: 'PUT', body: JSON.stringify(v) }).then(function (r) { if (!r.ok) throw new Error('Firebase svarade ' + r.status); });
  }
  function fbOppna(e) {
    if (!kanSnabbt(e)) { fbStang(); return; }
    if (fb && fb.id === e.id) return;
    fbStang();
    var f = fb = { id: e.id, kv: 0, vantar: {} };
    function bort() { if (fb === f) fbStang(); }
    C.api('hjalpAgare', { gor: 'snabb', id: e.id }).then(function (s) {
      if (fb !== f) return null;
      if (!s.snabb) { bort(); return null; }
      f.url = s.snabb.url;
      return fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=' + encodeURIComponent(s.snabb.nyckel), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: s.snabb.token, returnSecureToken: true }) })
        .then(function (r) { if (!r.ok) throw new Error('Firebase nekade inloggningen (' + r.status + ')'); return r.json(); }, function () { throw new Error('webbläsaren kom inte fram till Firebase'); });
    }).then(function (r) {
      if (!r || fb !== f) return;
      f.auth = r.idToken;
      f.slut = setTimeout(bort, 50 * 60000);   // nästa uppdrag öppnar en ny
      var es = f.es = new EventSource(fbAdress(f, ''));
      function ny(h) {
        hinder = '';
        var m = JSON.parse(h.data), alla = m.path === '/' ? m.data || {} : {};
        if (m.path !== '/') alla[m.path.slice(1)] = m.data;
        if ('kv' in alla || m.path === '/' && h.type === 'put') f.kv = alla.kv || 0;
        var v = f.vantar[f.kv];
        if (v) v.kvitto();
        if (alla.ut) {
          var svaret = null;
          try { svaret = JSON.parse(alla.ut); } catch (x) { return; }
          v = f.vantar[svaret.n];
          fbSkriv(f, 'ut', null).catch(function () {});   // läst, så det ska inte ligga kvar
          svaret.tid = Date.now(); svaret.text = String(svaret.text || '');
          if (v && !v.fick) { v.fick = true; v.svar(svaret); }
          else if (efter && efter.n === svaret.n) efter.ta(svaret);   // skärmen ändrades efter den första bilden
        }
      }
      es.addEventListener('put', ny); es.addEventListener('patch', ny);
      es.addEventListener('cancel', bort); es.addEventListener('auth_revoked', bort);
      es.onerror = function () { if (!f.kv) hinder = 'webbläsaren kom inte fram till databasen'; if (es.readyState === 2) bort(); };   // annars ansluter webbläsaren själv igen
    }).catch(function (x) { if (fb === f) hinder = x.message; bort(); });
  }
  /* Skickar uppdraget den snabbaste vägen som svarar. Löftet är klart när enheten har det (Firebase) eller hubben (reserven). */
  function sand(e, n, typ, p) {
    return crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privat, utf8(p)).then(function (sig) {
      var s = b64(sig), f = fb, provat = false;
      function hubben() { return C.api('hjalpAgare', { gor: 'skicka', id: e.id, p: p, s: s, reserv: provat }).then(function () { return null; }); }
      if (!f || f.id !== e.id || !f.kv || VIA_HUBBEN.test(typ) || !kanSnabbt(e)) {
        orsak = VIA_HUBBEN.test(typ) || !kanSnabbt(e) ? '' : hinder || 'enheten hade inte hunnit ansluta till Firebase';
        if (!f) fbOppna(e);
        return hubben();
      }
      var v = f.vantar[n] = {}, kvitto = new Promise(function (ok) { v.kvitto = function () { v.fram = v.fram || Date.now(); ok(true); }; });
      v.klart = new Promise(function (ok) { v.svar = function (r) { v.kvitto(); ok(r); }; });
      provat = true;
      C.api('hjalpAgare', { gor: 'skickat', id: e.id, n: n, typ: typ }).catch(function () {});   // håller hjälpen öppen och skriver i loggen
      return Promise.race([fbSkriv(f, 'in', JSON.stringify({ p: p, s: s })).then(function () { return kvitto; }, function () { return false; }), new Promise(function (ok) { setTimeout(ok, KVITTO_MS, false); })])
        .then(function (gick) { if (gick) return v; f.kv = 0; orsak = 'enheten kvitterade inte i tid'; return hubben().then(function () { return v; }); });   // ett sent svar den vägen duger också
    });
  }

  /* ---------- Uppdrag ---------- */
  function skicka(e, typ, a, minuter, start, plats, vad) {
    if (upptagen || !privat) return;
    if (Date.now() > oppenTill) { las(); not('Låst efter tolv timmar.'); rita(); return; }
    var reglage = plats === 'reglage';
    if (reglage) regText = null;
    if (SKARMEN.test(typ)) oppnaPop();
    var n = sistaN = Math.max(Date.now(), sistaN + 1), min = minuter || 10, denna = ++korning;
    var p = JSON.stringify({ v: 1, e: e.id, n: n, t: n + min * 60000, typ: typ, a: a || {} });
    upptagen = true; svar = '';
    jobb = { id: e.id, typ: typ, plats: plats || (typ === 'uppdatera' ? a.paket : typ === 'adb' ? 'felsok' : typ === 'taBort' ? 'appar' + (a.konto || 0) : { ring: 'ring', medd: 'medd', halsa: 'halsa', drar: 'drar', slut: 'slut' }[typ] || 'skarm'), steg: start ? 1 : 0, start: start || Date.now(), klar: false, ok: true, text: '' };
    not(''); rita();
    efter = { n: n, ta: function (r) {
      if (denna !== korning || !synlig || !r.bild || !bild || bild.id !== e.id) return;
      var i = document.querySelector('img.hj-skarm'), lika = bild.b === r.b && bild.h === r.h;
      bild = { id: e.id, src: 'data:image/jpeg;base64,' + r.bild, b: r.b, h: r.h };
      if (i && lika) i.src = bild.src; else rita();   // samma ruta, så att ett tryck som pågår inte tappas
    } };
    sand(e, n, typ, p)
      .then(function (v) { if (denna !== korning) throw new Error('Avbrutet.'); jobb.steg = 1; rita(); return vanta(e, n, Date.now() + Math.min(min, 6) * 60000, denna, n + min * 60000, v); })
      .then(function (r) {
        if (denna !== korning) return;
        e.sedd = Date.now();
        if (typ === 'slut') e.styr = ''; else if (typ !== 'adb' && typ !== 'uppdatera' && !EGET[typ]) e.styr = 'hjalp';   // som appen: hjälpen är igång tills den avslutas
        if (r.bild) bild = { id: e.id, src: 'data:image/jpeg;base64,' + r.bild, b: r.b, h: r.h };
        if (typ === 'drar' && r.ok) { try { drar = { id: e.id, tid: r.tid, d: JSON.parse(r.text) }; r.text = ''; } catch (x) { r.ok = false; r.text = 'Svaret gick inte att läsa.'; } }
        var eget = typ === 'uppdatera' || typ === 'taBort' || !!EGET[typ];   // svaret visas vid knappen
        if (reglage) { taReglage(e, r, vad); jobbKlart(r.ok, ''); not(''); return; }
        if (typ === 'slut' && r.ok) { bild = null; stangPop(); }
        svar = eget ? '' : r.text || (r.bild ? '' : 'Inget att visa.');
        jobbKlart(r.ok, eget ? r.text : '');
        if (eget) { if (typ === 'medd' && r.ok && a.text) meddText = ''; not(''); return C.api('hjalpAgare', { gor: 'las' }).then(ta, function () {}); }   // den nya versionen ska stå på raden
        not(namnet(e) + ': ' + (r.ok ? (r.bild ? 'skärmen ' + new Date(r.tid).toLocaleTimeString('sv-SE') : 'klart.') : r.bild || svar.length > 160 ? 'gick inte.' : 'gick inte: ' + svar), !r.ok);
      })
      .catch(function (x) { if (denna === korning) { jobbKlart(false, x.message); not(x.message, true); } })
      .then(function () {
        if (denna === korning) {
          upptagen = false; if (reglage) regVal = {}; if (synlig) rita();
          if (reglage && regText && bild && popOppen()) skicka(e, 'skarm');   // bilden i popupen ska visa hur det blev
        }
        if (typ === 'taBort') apparKalla(e, { gor: 'appar' });   // loggen över borttagna
      });
  }
  /* Länken till launcherns APK gäller bara i fem minuter, så enheten ska vara vaken innan den hämtas. */
  function installeraLauncher(e, kod) {
    if (upptagen || !privat) return;
    var denna = ++korning, start = Date.now();
    upptagen = true; svar = ''; jobb = { id: e.id, typ: 'uppdatera', plats: GK, steg: 1, start: start, text: '' };
    not(''); rita();
    var lank = null, lankTid = 0;
    function hamtaLank() {   // först, så att ett fel syns direkt, och igen om enheten dröjt: GitHubs länk gäller i fem minuter
      return C.api('mobil', { gor: 'apk', versionCode: kod, hjalp: app(e, JAG) }).then(function (s) { lank = s; lankTid = Date.now(); return s; }, function (x) {
        throw /Okänd åtgärd/.test(x.message) ? new Error('Hubben uppdaterar sig själv just nu. Prova igen om några minuter.') : x;
      });
    }
    hamtaLank().then(function vakna() {
      return C.api('hjalpAgare', { gor: 'oppna', id: e.id }).then(function (s) {
        if (denna !== korning) return null;
        var nu = s.enheter.filter(function (x) { return x.id === e.id; })[0];
        if (nu && nu.sedd > start) return Date.now() - lankTid > 120000 ? hamtaLank() : lank;
        if (nu) e.lage = nu.lage;
        if (Date.now() - start > 6 * 60000) throw new Error('Enheten har inte svarat, så inget installerades. Den sover troligen. Tänd skärmen på den och prova igen.');
        return new Promise(function (ok) { setTimeout(ok, 3000); }).then(function () { return denna === korning ? vakna() : null; });
      });
    }).then(function (s) {
      if (!s || denna !== korning) return;
      upptagen = false; e.sedd = Date.now();
      skicka(e, 'uppdatera', { paket: GK, url: s.apk.url, sha256: s.apk.sha256 }, 5, start);
    }).catch(function (x) {
      if (denna !== korning) return;
      jobbKlart(false, x.message);
      upptagen = false; if (synlig) rita();
    });
  }
  /* Ett uppdrag från guiden Byt till ny telefon (bytmobil.js). Svaret går dit och ritas inte här. */
  function utfor(e, typ, a) {
    if (upptagen) return Promise.reject(new Error('Ett annat uppdrag pågår. Prova igen om en stund.'));
    if (!privat || Date.now() > oppenTill) { las(); return Promise.reject(new Error('Lås upp med lösenfrasen igen.')); }
    var n = sistaN = Math.max(Date.now(), sistaN + 1), denna = ++korning, t = n + 5 * 60000, p = JSON.stringify({ v: 1, e: e.id, n: n, t: t, typ: typ, a: a });
    upptagen = true;
    function klart() { if (denna === korning) upptagen = false; }
    return sand(e, n, typ, p)
      .then(function (v) { return vanta(e, n, t + 150000, denna, t, v); }).then(function (r) { klart(); return r; }, function (x) { klart(); throw x; });
  }
  /* v: väntan på Firebase, null när uppdraget bara gick till hubben. Hubben frågas ändå, men senare: dit skickar enheten svaret om Firebase inte tar emot det. */
  function vanta(e, n, slut, denna, giltig, v) {
    var start = Date.now(), klart = false, via = v && fb && fb.kv === n ? fb : null;
    function steg2() { if (denna === korning && jobb && jobb.steg === 1) { jobb.steg = 2; jobb.text = ''; if (synlig) rita(); } }
    if (via) steg2();
    return new Promise(function (ok, fel) {
      if (v) v.klart.then(function (r) { if (klart) return; klart = true; senastVia = { id: e.id, vag: 'Firebase', ms: Date.now() - n, fram: v.fram - n, enhet: r.ms }; ok(r); });
      setTimeout(function igen() {
        if (klart) return;
        if (denna !== korning) return fel(new Error('Avbrutet.'));
        if (Date.now() > slut) return fel(new Error('Enheten har inte svarat, den sover troligen. Uppdraget ligger kvar till ' + new Date(giltig).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }) + ' och körs när den hör av sig.'));
        C.api('hjalpAgare', { gor: 'svar', id: e.id, n: n }).then(function (s) {
          if (klart) return;
          if (s.svar) { klart = true; senastVia = { id: e.id, vag: 'Apps Script', ms: Date.now() - n, orsak: orsak }; return ok(s.svar); }
          if (s.hamtad) steg2();
          setTimeout(igen, via && Date.now() - start < 60000 ? 4000 : 1200);
        }, function () { setTimeout(igen, 4000); });
      }, via ? 8000 : 0);
    }).then(function (r) { if (fb) delete fb.vantar[n]; return r; }, function (x) { if (fb) delete fb.vantar[n]; throw x; });
  }
  function avbryt(e) {
    korning++; upptagen = false; jobb = null; not('Avbrutet.');
    if (fb && fb.auth && fb.id === e.id) fbSkriv(fb, 'in', null).catch(function () {});
    C.api('hjalpAgare', { gor: 'avbryt', id: e.id }).then(ta).catch(function (x) { not(x.message, true); }).then(rita);
  }
  function skrivText(e, text) {
    if (utf8(text).length > 180) { not('Högst 180 tecken åt gången.', true); return; }
    crypto.subtle.importKey('spki', bytes(e.rsa), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'])
      .then(function (k) { return crypto.subtle.encrypt({ name: 'RSA-OAEP' }, k, utf8(text)); })
      .then(function (c) { skicka(e, 'text', { c: b64(c) }); }).catch(function (x) { not(x.message, true); });
  }

  function ta(s) { if (s && s.enheter) D = s; if (s && s.kopior) KOPIOR = s.kopior; if (s && s.rapporter) RAPPORTER = s.rapporter; if (s && s.applista) APPAR = s.applista; return s; }
  function gor(params, klart) {
    if (upptagen) return;
    upptagen = true; not('Sparar…'); rita();
    return C.api('hjalpAgare', params).then(function (s) { ta(s); not(s.text ? 'Återställt: ' + s.text + '.' : klart || ''); return true; }).catch(function (x) { not(x.message, true); })
      .then(function (gick) { upptagen = false; rita(); return gick; });
  }

  /* ---------- Förlopp vid det man tryckte på (Niklas 2026-12-26). Bara steg som går att läsa av, inga påhittade procent. ---------- */
  function jobbKlart(ok, text) {
    if (!jobb) return;
    jobb.klar = true; jobb.ok = !!ok; jobb.text = text || ''; jobb.tog = Date.now() - jobb.start;
  }
  function tidText(ms) { var s = Math.round(ms / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + s % 60 + ' s'; }
  function ritaForlopp(e, plats) {
    if (!jobb || jobb.id !== e.id || jobb.plats !== plats || jobb.klar && jobb.ok && !jobb.text) return null;   // en skärmbild eller ett svar talar för sig självt
    if (jobb.klar) return nod('div', 'hj-forlopp klar', [C.el('span', 'small ' + (jobb.ok ? 'good' : 'bad'), (jobb.ok ? 'Klart efter ' : 'Gick inte efter ') + tidText(jobb.tog) + '. ' + jobb.text)]);
    var namn = ['Skickar', 'Väntar på att ' + namnet(e) + ' hämtar', jobb.typ === 'uppdatera' ? 'Laddar ner och installerar' : namnet(e) + ' arbetar'];
    var tid = C.el('span', 'muted small'); tid.id = 'hj-tid';
    var rad = nod('div', 'hj-steg', namn.map(function (t, i) { return C.el('span', i < jobb.steg ? 'gjort' : i === jobb.steg ? 'nu' : '', t); }));
    var stapel = nod('div', 'hj-stapel', namn.map(function (t, i) { return C.el('i', i < jobb.steg ? 'gjort' : i === jobb.steg ? 'nu' : ''); }));
    stapel.setAttribute('aria-hidden', 'true');
    var vantar = C.el('span', 'muted small'); tickar(tid, vantar, e);
    return nod('div', 'hj-forlopp', [stapel, rad, nod('div', 'hj-vantar', [nod('span', null, [tid, jobb.text ? C.el('span', 'muted small', ' · ' + jobb.text) : null, vantar]), avbrytKnapp(e)])]);
  }
  /* När enheten väntas höra av sig: senaste frågan plus tiden hubben gav den. */
  function vantaText(e) {
    var l = e.lage; if (!l || !l.nasta || l.nasta < 30) return '';
    var kvar = l.tid + l.nasta * 1000 - Date.now();
    return kvar > 0 ? ' · Hör av sig om cirka ' + tidText(kvar) : kvar > -20000 ? ' · Hör av sig strax' : ' · Sover troligen, och då kan wifi vara av. Den svarar oftast direkt om någon tänder skärmen';
  }
  function tickar(n, v, e) {
    clearInterval(jobbTimer);
    function skriv() { if (!jobb || jobb.klar) { clearInterval(jobbTimer); return; } n.textContent = tidText(Date.now() - jobb.start); v.textContent = jobb.steg === 1 ? vantaText(e) : ''; }
    skriv(); jobbTimer = setInterval(skriv, 1000);
  }

  /* ---------- Rita ---------- */
  function ritaNyckel() {
    if (!D.nyckel) {
      var a = falt('password', 'Ny lösenfras', 'Ny lösenfras, minst 12 tecken'), b = falt('password', 'Lösenfrasen igen'); a.autocomplete = b.autocomplete = 'new-password';
      return del('Skapa en lösenfras', [
        C.el('p', 'muted small', 'Alla uppdrag till plattan signeras med en nyckel som bara lösenfrasen öppnar. Spara den i din lösenordshanterare: den går inte att återskapa, och utan den måste hjälpappen installeras om på plats.'),
        nod('div', 'adm-knappar hj-rad', [a, b, knapp('Skapa', 'prim', function () {
          if (a.value.length < 12) return not('Lösenfrasen behöver minst 12 tecken.', true);
          if (a.value !== b.value) return not('Lösenfraserna är olika.', true);
          var fras = a.value; not('Skapar nyckeln…');
          skapaNyckel(fras).then(function (n) { return gor({ gor: 'nyckel', nyckel: n }, 'Lösenfrasen är skapad. Lås upp med den för att hjälpa.'); }).catch(function (x) { not(x.message, true); });
        })])
      ]);
    }
    if (privat) return null;
    var f = falt('password', 'Lösenfras'); f.autocomplete = 'current-password';
    function upp() { not('Öppnar…'); lasUpp(f.value).then(function () { not('Olåst.'); }).catch(function (x) { not(x.message, true); }).then(rita); }
    f.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') upp(); });
    return del('Lås upp för att hjälpa', [nod('div', 'adm-knappar hj-rad', [f, knapp('Lås upp', 'prim', upp)])]);
  }

  /* Godkänner eller flyttar. En hubb som inte har hunnit uppdatera sig känner inte till Övriga enheter och lägger enheten bland våra. */
  function laggI(e, namn, g, klart) {
    return gor({ gor: 'godkann', id: e.id, namn: namn, grupp: g }, klart).then(function (gick) {
      if (!gick) return;
      var nu = D.enheter.filter(function (x) { return x.id === e.id && x.status === 'godkand'; })[0];
      if (!nu) return;
      grupp = nu.grupp; vald = e.id;
      if (nu.grupp !== g) not('Hubben uppdaterar sig själv just nu, så enheten ligger under ' + gruppNamn(nu.grupp) + '. Flytta den om några minuter.', true);
      rita();
    });
  }
  function ritaNy(e) {
    var i = falt('text', 'Namn på enheten', 'Namn, t.ex. Ronnys platta'); i.maxLength = 40; i.value = namnPa[e.id] || ''; i.addEventListener('input', function () { namnPa[e.id] = i.value; });
    if (fraga === e.id) return nod('div', 'mk-ny', [
      nod('div', null, [C.el('div', 'mk-kod', e.kod), C.el('div', null, 'Står samma kod i Fjärrhjälp på enheten? Godkänn den genom att välja var den ska ligga.')]),
      nod('div', 'adm-knappar', GRUPPER.map(function (g) {
        return knapp(g[1], null, function () { fraga = ''; laggI(e, namnPa[e.id] || e.modell, g[0], 'Godkänd. Jämför nyckeln under Status med den som visas i appen inom en halv minut.'); });
      }).concat(knapp('Avbryt', null, function () { fraga = ''; rita(); })))
    ]);
    return nod('div', 'mk-ny', [
      nod('div', null, [C.el('div', 'mk-kod', e.kod), C.el('div', 'muted small', e.modell + ' · sågs ' + sedan(e.sedd))]),
      nod('div', 'adm-knappar', [i, knapp('Godkänn', 'prim', function () { fraga = e.id; rita(); }, !D.nyckel), knapp('Neka', 'fara', function () { gor({ gor: 'taBort', id: e.id }, 'Nekad.'); })])
    ]);
  }

  function brist(e) {
    var l = e.lage;
    if (!l) return '';
    if (!l.behorig) return 'Behörigheten saknas på enheten. Den ges från datorn vid installationen.';
    if (l.sovNat) return 'Enheten stänger av wifi när den vilar, och då går den inte att nå. Slå av "Optimering i vänteläge under sömn" på den, troligen under Inställningar, Batteri, Fler inställningar.';
    if (l.adbFel) return 'ADB fungerade inte ' + sedan(l.adbKollad) + ': ' + l.adbFel;
    if (l.batteriUndantag === false) return 'Enheten får stänga Fjärrhjälp för att spara batteri. Ändra under Inställningar, Appar, Fjärrhjälp, Batterianvändning.';
    return l.remsa ? '' : 'Remsan "Niklas hjälper till" får inte visas på enheten. Rätten ges från datorn.';
  }

  function namnet(e) { return e.namn || e.modell; }
  function byt() { REG = null; regVal = {}; regAlla = null; regText = null; stangPop(); meddText = ''; drar = null; jobb = null; bild = null; svar = ''; fraga = ''; kommando = ''; valda = {}; }
  function valjEnhet(g, id) { if (upptagen) return; grupp = g; vald = id; byt(); not(''); rita(); }
  /* Mushjulet över enhetsvalet går till nästa eller föregående enhet, runt utan slut (Niklas 2026-12-26). */
  function allaEnheter() { return GRUPPER.reduce(function (l, g) { return l.concat(godkanda(g[0]).map(function (e) { return { g: g[0], id: e.id }; })); }, []); }
  if (window.HubStapel) window.HubStapel.hjul($('hj-val'), function (at) {
    var l = allaEnheter(), i = l.findIndex(function (x) { return x.g === grupp && x.id === vald; });
    var ny = l[i < 0 ? 0 : (i + at + l.length) % l.length];
    valjEnhet(ny.g, ny.id);
  }, function () { return synlig && !upptagen && D && allaEnheter().length > 1; });
  /* Enheten väljs överst på sidan, i en egen lista per grupp (Niklas 2026-12-27). Den valda enhetens namn står alltid på sin knapp.
   * Medan ett uppdrag pågår går det inte att byta. */
  var oppenVal = '';
  function oppnaVal(g, fokus) {
    oppenVal = g; ritaVal();
    var m = g && fokus && document.querySelector('#hj-val [role=menu]');
    if (m) (m.querySelector('.aktiv') || m.firstChild).focus();
  }
  function ritaVal() {
    var ruta = $('hj-val'), fokus = ruta.contains(document.activeElement) ? document.activeElement.dataset.nyckel : '';
    if (upptagen || !synlig) oppenVal = '';
    C.fill('hj-val', GRUPPER.map(function (g) {
      var alla = godkanda(g[0]), har = grupp === g[0], e = har && alla.filter(function (x) { return x.id === vald; })[0], oppen = oppenVal === g[0];
      var ringar = alla.map(ring).filter(Boolean), r = ringar.filter(function (x) { return x[0] === 'styrs'; })[0] || ringar[0];
      var b = nod('button', 'hj-valj' + (har ? ' aktiv' : '') + (r ? ' ring-' + r[0] : ''), [C.el('span', 'hj-valgrupp', g[1]), har ? C.el('span', 'hj-valnamn', e ? namnet(e) : 'Ingen enhet') : null]);
      b.type = 'button'; b.disabled = upptagen; b.dataset.nyckel = g[0]; if (r) b.title = r[1];
      b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', String(oppen));
      b.addEventListener('click', function (ev) { oppnaVal(oppen ? '' : g[0], !ev.detail); });
      b.addEventListener('keydown', function (ev) { if (ev.key === 'ArrowDown') { ev.preventDefault(); oppnaVal(g[0], true); } });
      var meny = !oppen ? null : nod('div', 'hj-lista', (alla.length ? alla : [null]).map(function (x) {
        var id = x ? x.id : '', pa = har && vald === id, rx = x && ring(x);
        var under = !x ? '' : x.av ? 'avstängd' : rx ? rx[1] : brist(x) ? 'behöver ses över' : x.lage ? 'hördes av ' + sedan(x.lage.tid) : 'har inte hörts av på länge';
        var k = nod('button', (pa ? 'aktiv' : '') + (rx ? ' ring-' + rx[0] : ''), [C.el('span', 'hj-valnamn', x ? namnet(x) : 'Ingen enhet'), under ? C.el('span', 'hj-valinfo' + (x.av ? '' : rx || brist(x) ? ' warn' : ''), under) : null]);
        k.type = 'button'; k.dataset.nyckel = g[0] + ':' + id; k.setAttribute('role', 'menuitemradio'); k.setAttribute('aria-checked', String(pa));
        k.addEventListener('click', function () { oppenVal = ''; if (pa) ritaVal(); else valjEnhet(g[0], id); });
        return k;
      }));
      if (meny) {
        meny.setAttribute('role', 'menu'); meny.setAttribute('aria-label', g[1]);
        meny.addEventListener('keydown', function (ev) {
          var steg = { ArrowDown: 1, ArrowUp: -1 }[ev.key], l = Array.from(meny.children);
          if (steg) { ev.preventDefault(); l[(l.indexOf(document.activeElement) + steg + l.length) % l.length].focus(); }
        });
      }
      return nod('div', 'hj-grupp', [b, meny]);
    }));
    ruta.hidden = !synlig;
    var kvar = fokus && Array.from(ruta.querySelectorAll('button')).filter(function (x) { return x.dataset.nyckel === (oppenVal ? fokus : fokus.split(':')[0]); })[0];
    if (kvar) kvar.focus({ preventScroll: true });
    var lista = ruta.querySelector('.hj-lista');
    if (lista) { var ut = lista.getBoundingClientRect().right - document.documentElement.clientWidth + 10; if (ut > 0) lista.style.left = -ut + 'px'; }   // håll listan på skärmen
  }
  document.addEventListener('pointerdown', function (ev) { if (oppenVal && !$('hj-val').contains(ev.target)) oppnaVal(''); });
  $('hj-val').addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && oppenVal) { ev.stopPropagation(); oppnaVal(''); } });
  /* Orange ring när trådlös felsökning är på, röd när någon styr enheten (Niklas 2026-12-26). */
  function ring(e) {
    if (e.styr) return ['styrs', e.styr === 'dator' ? 'Datorn arbetar på enheten' : 'Fjärrstyrs från hubben'];
    var l = e.lage;
    return l && l.adb && Date.now() - l.tid < (l.nasta || 180) * 1000 + 180000 ? ['adb', 'ADB är på'] : null;
  }
  function godkanda(g) { return D.enheter.filter(function (e) { return e.status === 'godkand' && e.grupp === g; }); }
  function app(e, paket) { return (e.lage && e.lage.appar || {})[paket] || 0; }
  /* Enhetens namn överst i varje kort: ett uppdrag har gått till fel enhet förut. */
  function enhetsrad(e) { return nod('div', 'hj-enhet', C.el('strong', null, namnet(e))); }
  function olastTill() { return new Date(oppenTill).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }
  function lasKnapp() { return knapp('Lås', null, function () { las(); not('Låst.'); rita(); }); }
  function lasRad() { return privat ? nod('div', 'adm-knappar hj-las', [C.el('span', 'muted small', 'Olåst till ' + olastTill()), lasKnapp()]) : null; }
  /* PIN-koden till inställningarna i Ronnys Hub, på alla enheter som har den (Niklas 2026-12-27). Den byts varje vecka och hämtas därför om
   varannan minut. Finns bara i minnet medan fliken är framme. */
  var PIN = null;
  function pinkod(e) {
    if (e.grupp !== 'ronny' && !app(e, RONNY)) return null;
    if (!PIN || PIN.id !== e.id || Date.now() - PIN.tid > (PIN.fel ? 60000 : 120000)) {
      var ny = PIN = { id: e.id, tid: Date.now(), pin: PIN && PIN.id === e.id ? PIN.pin : '', test: PIN && PIN.test };
      C.api('hjalpAgare', { gor: 'pin', id: e.id }).then(function (s) { ny.pin = s.pin; ny.test = s.test; }, function () { ny.pin = ''; ny.fel = true; })
        .then(function () { if (PIN === ny && synlig && !upptagen) rita(); });
    }
    return { finns: !!PIN.pin, varde: PIN.pin || (PIN.fel ? '–' : '…'), under: PIN.fel ? 'saknas just nu' : PIN.pin && PIN.test && e.grupp === 'ronny' ? 'testplattans' : '' };
  }
  function ritaEnhet(e) {
    // Enheten ombeds fråga oftare först när det går att hjälpa
    if (privat && !e.av && vackt !== e.id) { vackt = e.id; C.api('hjalpAgare', { gor: 'oppna', id: e.id }).catch(function () { vackt = ''; }); }
    if (privat) fbOppna(e);
    hamtaVersioner();
    var b = brist(e), info = window.HubMobil.enhetsinfo(C, e, D.enheter, egen, privat && olastTill(), pinkod(e));
    // Syns här vilken avdelning man än har framme, så länge hjälpen pågår (Niklas 2026-12-27)
    if (privat) info.push(nod('div', 'hj-knappar', [!e.av && e.styr === 'hjalp' ? avslutaKnapp(e) : null, lasKnapp()]));
    var delar = [nod('div', 'hj-info', nod('div', null, info)), ritaForlopp(e, 'slut'), b ? C.el('p', 'warn small', b) : null];
    if (e.av) delar.push(del('Avstängd', [nod('div', 'mk-sida', [C.el('span', 'muted small', 'Enheten får inga uppdrag. När du slår på igen kan det dröja en kvart innan den svarar.'),
      knapp('Slå på', 'prim', function () { gor({ gor: 'av', id: e.id, av: false }, 'Påslagen.'); })])]));
    return delar.filter(Boolean);
  }
  /* Korten i stapeln. hjalp: delarna som skickar uppdrag och därför kräver lösenfrasen, alltid: de som syns ändå. */
  function ritaKort(id, e, hjalp, alltid) {
    var delar = [];
    if (!e) delar.push(C.el('p', 'muted small', 'Ingen enhet här än.'));
    else {
      delar.push(enhetsrad(e));
      if (e.av) { if (!alltid) delar.push(C.el('p', 'muted small', 'Enheten är avstängd. Slå på den i kortet Vald enhet.')); }
      else if (privat) delar = delar.concat(hjalp(e));
      else delar.push(C.el('p', 'muted small', D.nyckel ? 'Lås upp med lösenfrasen i kortet Vald enhet för att hjälpa.' : 'Skapa lösenfrasen i kortet Vald enhet först.'));
      if (alltid) delar = delar.concat(alltid(e));
    }
    C.fill(id, delar.filter(Boolean));
  }
  /* En rad knappar som hör ihop, med en liten rubrik. */
  function knappgrupp(rubrik, knappar) {
    knappar = knappar.filter(Boolean);
    return knappar.length ? nod('div', 'hj-kgrupp', [C.el('h4', 'hj-under', rubrik), nod('div', 'adm-knappar hj-rad', knappar)]) : null;
  }
  /* Svaret visas i kortet där man tryckte. */
  function svarFran(e, plats) { return svar && !bild && jobb && jobb.id === e.id && jobb.plats === plats ? svarsruta(svar, 'Svar från ' + namnet(e)) : null; }
  function avslutaKnapp(e) { return knapp('Avsluta hjälpen', e.styr === 'hjalp' ? 'neon' : null, function () { bild = null; skicka(e, 'slut'); }); }
  /* Uppdrag som svarar med en bild av skärmen. Den visas alltid i popupen. */
  var SKARMEN = /^(skarm|tryck|svep|knapp|text|play)$/, pop = null;
  function tangent(e, namn, k) { return knapp(namn, null, function () { skicka(e, 'knapp', { k: k }); }); }
  function playKnapp(e) { return e.grupp === 'ronny' && app(e, JAG) >= 8 ? knapp('Öppna Play Butik', null, function () { skicka(e, 'play', { pa: true }); }) : null; }
  function ritaSkarm(e) {
    return [
      knappgrupp('Skärmen', [knapp('Visa skärmen', 'prim', function () { skicka(e, 'skarm'); }), tangent(e, 'Väck', 224), playKnapp(e),
        app(e, JAG) >= 3 ? avslutaKnapp(e) : null]),   // finns från Fjärrhjälp 1.3
      popOppen() ? null : ritaForlopp(e, 'skarm'), popOppen() ? null : svarFran(e, 'skarm'), ritaReglage(e)
    ];
  }

  /* ---------- Skärmen i en popup som täcker nästan hela sidan, med kontrollerna vid sidan (Niklas 2026-12-27) ---------- */
  function popOppen() { return !!pop && pop.dlg.open; }
  function stangPop() { if (popOppen()) pop.dlg.close(); }
  function oppnaPop() {
    if (!pop) {
      var dlg = C.el('dialog', 'rc-dlg mk-dlg hj-dlg'), x = C.el('button', 'kp-stang', '×');
      pop = { dlg: dlg, namn: C.el('h2', 'hj-popnamn'), not: C.el('p', 'muted small'), scen: C.el('div', 'hj-scen'), sida: C.el('div', 'hj-sida') };
      pop.namn.id = 'hj-popnamn'; dlg.setAttribute('aria-labelledby', 'hj-popnamn'); pop.not.setAttribute('role', 'status');
      x.type = 'button'; x.setAttribute('aria-label', 'Stäng');
      x.addEventListener('click', stangPop);
      dlg.append(nod('div', 'mk-dlg-topp', [pop.namn, x, pop.not]), nod('div', 'hj-popkropp', [pop.scen, pop.sida]));
      // Hjälpen fortsätter tills den avslutas eller fem minuter har gått: popupen är bara det som syns här
      dlg.addEventListener('close', function () { bild = null; svar = ''; if (synlig) rita(); });
      document.body.appendChild(dlg);
    }
    if (!pop.dlg.open) { pop.dlg.showModal(); pop.sida.scrollTop = 0; }
  }
  /* Ringens röda färg läses ur skärmbilden, så att Avsluta hjälpen växer ihop med den (Niklas 2026-12-28). Ringen är lite genomskinlig, så färgen
   * skiftar med det som ligger under. Syns ingen röd ring i bilden behålls den senaste färgen, först den i styles.css. */
  function ringfarg(img) {
    try {
      var c = document.createElement('canvas'), k = c.getContext('2d'), b = img.naturalWidth, r = 0, g = 0, bl = 0, i, d;
      c.width = 8; c.height = 1;
      k.drawImage(img, b * 0.25, Math.round(img.naturalHeight * 0.002), b * 0.5, 2, 0, 0, 8, 1);
      d = k.getImageData(0, 0, 8, 1).data;
      for (i = 0; i < 32; i += 4) { r += d[i] / 8; g += d[i + 1] / 8; bl += d[i + 2] / 8; }
      if (r > 150 && g < r / 2 && bl < r / 2) pop.scen.style.setProperty('--ring', 'rgb(' + [r, g, bl].map(Math.round).join() + ')');
    } catch (x) { /* bilden gick inte att läsa */ }
  }
  function ritaPop(e) {
    if (!popOppen()) return;
    if (!e || !privat || e.av) { stangPop(); return; }
    var y = pop.sida.scrollTop, egen = bild && bild.id === e.id;
    pop.namn.textContent = namnet(e);
    // Knappen ligger mitt på överkanten och täcker remsan "Niklas hjälper till", som bara Ronny behöver se
    var av = app(e, JAG) >= 3 ? knapp('Avsluta hjälpen', 'hj-avsluta', function () { skicka(e, 'slut'); }) : null;
    var skarm = egen ? ritaBild(e) : null;
    if (skarm) skarm.addEventListener('load', function () { ringfarg(skarm); });
    pop.scen.replaceChildren(egen ? nod('div', 'hj-ram' + (bild.h > bild.b ? ' staende' : ''), [skarm, av]) : C.el('p', 'muted small', upptagen ? 'Hämtar skärmen…' : 'Ingen bild av skärmen.'));
    pop.sida.replaceChildren.apply(pop.sida, [
      ritaForlopp(e, 'skarm'), ritaForlopp(e, 'slut'), svarFran(e, 'skarm'),
      knappgrupp('Skärmen', [knapp('Uppdatera', 'prim', function () { skicka(e, 'skarm'); }), tangent(e, 'Väck', 224), tangent(e, 'Hem', 3), tangent(e, 'Tillbaka', 4), playKnapp(e)]),
      egen ? nod('div', 'hj-kgrupp', [C.el('h4', 'hj-under', 'Skriv'), ritaText(e), nod('div', 'adm-knappar hj-rad', [tangent(e, 'Enter', 66), tangent(e, 'Radera tecken', 67)])]) : null,
      ritaReglage(e)
    ].filter(Boolean));
    pop.sida.scrollTop = y;
  }

  /* ---------- Reglagen ---------- */
  function taReglage(e, r, vad) {
    var delar = String(r.text).split('@@'), m = (delar[1] || '').split('\n')[0].split('|'), ljud = (m[0] || '').split(' ');
    if (m.length < 9) { regText = [r.text || 'Enheten svarade inte med sina värden.', false]; return; }
    var tal = function (v, annars) { var x = parseFloat(v); return isNaN(x) ? annars : x; };
    var n = REG = { id: e.id, tid: r.tid, ljud: tal(ljud[0], -1), ljudMax: tal(ljud[1], 0), ljus: tal(m[1], -1), sjalv: m[2] === '1' ? 1 : 0, text: Math.round(tal(m[3], 1) * 100), storej: tal(m[4], 0) > 0, ringer: tal(m[5], 2), konto: tal(m[6], 0), eget: m[8] ? Math.round(tal(m[8].slice(5), 0) * 100) : 0 };
    n.ljusMax = tal(m[7], 0) || (n.ljus > 255 ? 4095 : 255);   // OnePlus säger själv sin skala (2047 på plattan), andra använder 255
    n.ljus = Math.min(n.ljus, n.ljusMax);
    var fel = [];
    if (vad.ljud != null && n.ljud !== vad.ljud) fel.push('Ljudet gick inte att ställa.');
    if (vad.ljus != null && (n.sjalv || Math.abs(n.ljus - vad.ljus) > n.ljusMax / 50) || vad.sjalv && !n.sjalv) fel.push('Ljusstyrkan gick inte att ställa.');
    if (vad.text != null && n.text !== vad.text) fel.push('Textstorleken gick inte att ställa.');
    if (vad.storej && n.storej) fel.push('Stör ej gick inte att stänga av.');
    if (vad.ljudlost && n.ringer !== 2) fel.push('Ljudlöst gick inte att stänga av.' + (app(e, JAG) < 21 ? ' Det kräver Fjärrhjälp 1.21, som enheten hämtar själv.' : ''));
    if (vad.om) fel.push(delar[0].trim());
    regText = Object.keys(vad).length ? [fel.join(' ') || 'Klart.', r.ok && fel.length === (vad.om ? 1 : 0)] : null;
  }
  function procent(v, max) { return max > 0 ? Math.round(v / max * 100) : 0; }
  function reglageText(v) { return 'ljud ' + procent(v.ljud, v.ljudMax) + ' %, ' + (v.sjalv ? 'automatisk ljusstyrka' : 'ljusstyrka ' + procent(v.ljus, v.ljusMax) + ' %') + ', text ' + v.text + ' %'; }
  /* Skickas när reglaget släpps, med en kort väntan så att flera steg med piltangenterna blir ett uppdrag. */
  function reglage(e, k, etikett, min, max, steg, nu, visa, vardet) {
    var i = C.el('input', 'smh-reglage'), t = C.el('span', 'hj-regtal'), vanta = null;
    i.type = 'range'; i.min = min; i.max = max; i.step = steg; i.value = regVal[k] != null ? regVal[k] : nu; i.disabled = upptagen; i.setAttribute('aria-label', etikett);
    function fyll() { var v = visa(Number(i.value)); t.textContent = v; i.setAttribute('aria-valuetext', v); i.style.setProperty('--p', (i.value - min) / (max - min) * 100 + '%'); }
    i.addEventListener('input', function () { clearTimeout(vanta); regVal[k] = Number(i.value); fyll(); });
    i.addEventListener('change', function () { clearTimeout(vanta); vanta = setTimeout(function () { var vad = {}; vad[k] = vardet(Number(i.value)); if (vad[k] !== nu || k === 'ljus') stall(e, vad); }, 500); });
    fyll();
    return [i, t];
  }
  function regrad(namn, mitt, knappar) { return nod('div', 'hj-reg', [C.el('span', null, namn)].concat(mitt, nod('div', 'adm-knappar', knappar || []))); }
  function ritaReglage(e) {
    var n = REG && REG.id === e.id ? REG : null, m = e.normal, alla = regAlla == null ? !!m : regAlla, sida = oppnaApp(e)[1], delar = [];
    var ruta = C.el('input'); ruta.type = 'checkbox'; ruta.checked = alla; ruta.disabled = upptagen;
    ruta.addEventListener('change', function () { regAlla = ruta.checked; if (!regAlla && !n) stall(e, {}); else rita(); });
    delar.push(nod('div', 'adm-knappar hj-rad', [
      knapp('Gör allt normalt igen', 'prim', function () { stall(e, { ljud: m.ljud, ljus: m.sjalv ? null : m.ljus, sjalv: m.sjalv ? true : null, text: m.text, storej: true, ljudlost: true, om: true }); }, !m || !alla),
      nod('label', 'small', [ruta, 'Alla'])]));
    delar.push(C.el('p', 'muted small', !m ? 'Ställ reglagen som de ska vara och tryck Spara som normalt. Sedan räcker det med den här knappen.'
      : alla ? 'Ställer ' + reglageText(m) + ', stänger av Stör ej och ljudlöst och öppnar ' + sida + ' på nytt. Ta bort bocken för att ändra en sak i taget.' : 'Normalt är ' + reglageText(m) + '.'));
    if (n && alla) delar.push(C.el('p', 'small', 'Nu: ' + reglageText(n) + (n.storej ? ', Stör ej är på' : '') + (n.ringer !== 2 ? ', ' + LJUDLAGE[n.ringer] : '') + '.'));
    if (!n && !alla) delar.push(nod('div', 'adm-knappar hj-rad', knapp('Läs av enheten', m ? 'prim' : null, function () { stall(e, {}); })));
    if (n && !alla) {
      var ater = function (k, v, lika) { return m && !lika ? knapp('Normalt', null, function () { var vad = {}; vad[k] = v; stall(e, vad); }) : null; };
      delar.push(nod('div', 'hj-reglage', [
        n.ljudMax ? regrad('Ljud', reglage(e, 'ljud', 'Ljud', 0, n.ljudMax, 1, n.ljud, function (v) { return procent(v, n.ljudMax) + ' %'; }, Number), [m && ater('ljud', m.ljud, m.ljud === n.ljud)]) : null,
        regrad('Ljusstyrka', reglage(e, 'ljus', 'Ljusstyrka', 1, 100, 1, Math.max(1, procent(n.ljus, n.ljusMax)), function (v) { return n.sjalv && regVal.ljus == null ? 'auto' : v + ' %'; }, function (v) { return Math.max(1, Math.round(v / 100 * n.ljusMax)); }),
          [n.sjalv ? null : knapp('Automatisk', null, function () { stall(e, { sjalv: true }); }), m && !m.sjalv ? ater('ljus', m.ljus, !n.sjalv && m.ljus === n.ljus) : null]),
        regrad('Text i appar', reglage(e, 'text', 'Textstorlek i appar', Math.min(85, n.text), Math.max(200, n.text), 5, n.text, function (v) { return v + ' %'; }, Number), [m && ater('text', m.text, m.text === n.text)]),
        regrad('Stör ej', C.el('span', n.storej ? 'warn' : 'muted', n.storej ? 'På, stoppar ljud och aviseringar' : 'Av'), [n.storej ? knapp('Stäng av', null, function () { stall(e, { storej: true }); }) : null]),
        regrad('Ljudlöst', C.el('span', n.ringer !== 2 ? 'warn' : 'muted', n.ringer !== 2 ? 'På, ' + LJUDLAGE[n.ringer] : 'Av'), [n.ringer !== 2 ? knapp('Stäng av', null, function () { stall(e, { ljudlost: true }); }) : null]),
        regrad(sida, [], [knapp('Öppna på nytt', null, function () { stall(e, { om: true }); })])
      ]));
      delar.push(nod('div', 'adm-knappar hj-rad', [
        knapp('Spara som normalt', m ? null : 'prim', function () { regAlla = false; gor({ gor: 'normal', id: e.id, v: { ljud: n.ljud, ljudMax: n.ljudMax, ljus: n.ljus, ljusMax: n.ljusMax, sjalv: n.sjalv, text: n.text } }, 'Sparat som normalt för ' + namnet(e) + '.'); }),
        knapp('Läs av igen', null, function () { stall(e, {}); })]));
      if (e.grupp === 'ronny') delar.push(C.el('p', 'muted small', 'Text i appar gäller hela plattan utom Ronnys sida, som har en egen storlek i PIN-menyn under Text och ljud. Lägsta ljudvolym på familjens sida höjer ljudet igen om det ställs under den.'));
    }
    if (n && n.eget) delar.push(C.el('p', 'warn small', 'Appen på skärmen har en egen ljusstyrka, ' + n.eget + ' %, så reglaget märks först när den stängs.' + (e.grupp === 'ronny' ? ' För Ronnys sida ändras den på familjens sida under Launcher.' : '')));
    if (n && n.konto) delar.push(C.el('p', 'warn small', 'Ett annat konto används på enheten just nu. Ljusstyrka och text gäller det.'));
    if (n && !alla && e.lage && e.lage.halsa) delar.push(C.el('p', 'muted small', 'Hälsokollen är på och lägger i natt tillbaka textstorleken och höjer ljud och ljus till sitt sparade läge. Spara om det i kortet Status om det nya ska gälla.'));
    if (regText) delar.push(C.el('p', (regText[1] ? 'good' : 'bad') + ' small', regText[0]));
    return nod('div', 'hj-kgrupp', [C.el('h4', 'hj-under', 'Ljud, ljus och text')].concat(delar, ritaForlopp(e, 'reglage')));
  }
  var LJUDLAGE = ['ljudlöst', 'bara vibration', ''];
  function ritaFelsok(e) {
    function k(s, prim) { return knapp(s[0], prim ? 'prim' : null, function () { bild = null; skicka(e, 'adb', { cmd: s[1], sek: 40 }); }); }
    var S = SNABB[e.grupp];
    return [
      knappgrupp('Rätta till', [k(S[0], true), k(S[1]), omstartKnapp(e)]),
      knappgrupp('Läsa av', [k(S[2])].concat(ALLA.map(function (s) { return k(s); }))),
      nod('div', 'hj-kgrupp', [C.el('h4', 'hj-under', 'Eget kommando'), ritaKommando(e)]),
      ritaForlopp(e, 'felsok'), svarFran(e, 'felsok')
    ];
  }
  /* Firebase är standard, Apps Script går att välja (Niklas 2026-12-27). Gäller alla enheter, och kräver ingen ny app. */
  function ritaVag(e) {
    if (!D.vag) return null;
    var apps = D.vag.val === 'apps', namn = 'hj-vag', lage = apps ? 'Alla uppdrag går via Apps Script, som före Firebase.'
      : !D.vag.redo ? 'Hubben har inte fått klartecken från Firebase än, så allt går via Apps Script.'
      : app(e, JAG) < 22 ? namnet(e) + ' behöver Fjärrhjälp 1.22 för Firebase. Till dess går allt via Apps Script.'
      : 'Svarar inte Firebase går uppdraget via Apps Script av sig själv.';
    function val(v, text) {
      var i = C.el('input'), l = nod('label', 'hj-alla', [i, C.el('span', null, text)]);
      i.type = 'radio'; i.name = namn; i.checked = (v === 'apps') === apps; i.disabled = upptagen;
      i.addEventListener('change', function () { fbStang(); gor({ gor: 'vag', vag: v }, v === 'apps' ? 'Alla uppdrag går via Apps Script nu.' : 'Uppdragen går via Firebase nu.'); });
      return l;
    }
    return del('Vägen till enheterna', [nod('div', 'adm-knappar hj-rad', [val('firebase', 'Firebase, snabbast'), val('apps', 'Apps Script, reserven')]), C.el('p', 'muted small', lage + ' Gäller alla enheter.'),
      senastVia && senastVia.id === e.id ? C.el('p', 'muted small', viaText(e)) : null]);
  }
  function viaText(e) {
    var v = senastVia, s = function (ms) { return (Math.max(0, ms) / 1000).toFixed(1).replace('.', ','); }, t = 'Senaste uppdraget till ' + namnet(e) + ': ' + v.vag + ', ' + s(v.ms) + ' sekunder.';
    if (v.fram >= 0 && v.enhet >= 0) t += ' Dit ' + s(v.fram) + ', på enheten ' + s(v.enhet) + ', tillbaka ' + s(v.ms - v.fram - v.enhet) + '.';
    return t + (v.orsak && D.vag.val !== 'apps' ? ' Firebase användes inte: ' + v.orsak + '.' : '');
  }
  function ritaStatus(e) { return [ritaVersioner(e), ritaVag(e), e.grupp === 'ronny' && app(e, JAG) >= 19 ? ritaHalsa(e, (e.lage || {}).halsa) : null]; }
  function ritaKoppling(e) {
    var ny = C.el('span', 'muted small'), andra = GRUPPER.filter(function (g) { return g[0] !== e.grupp; });
    if (D.nyckel) avtryck(D.nyckel.publik).then(function (a) { ny.textContent = 'Nyckel ' + a + '. Samma ska stå i Fjärrhjälp på enheten.'; });
    return [del('Koppling', [nod('div', 'mk-sida', [C.el('span', 'muted small', 'Ligger under ' + gruppNamn(e.grupp) + '.' + (e.grupp === 'ovriga' ? ' För någon annans telefon: bara stabila byggen, inga besked om nya appar, och den visas inte bland våra enheter på telefonerna.' : '')),
      nod('div', 'adm-knappar', andra.map(function (g) { return knapp('Flytta till ' + g[1], null, function () { byt(); laggI(e, e.namn || e.modell, g[0], 'Flyttad till ' + g[1] + '.'); }); }))]),
    nod('p', null, ny),
    nod('div', 'mk-sida', [C.el('span', 'muted small', 'Kopplas den från får den inga fler uppdrag och måste godkännas igen.'),
      fraga === 'bort' + e.id ? nod('div', 'adm-knappar', [knapp('Ja, koppla från', 'fara', function () { byt(); gor({ gor: 'taBort', id: e.id }, 'Frånkopplad. Enheten får inga fler uppdrag.'); }), knapp('Avbryt', null, function () { fraga = ''; rita(); })])
        : knapp('Koppla från…', 'fara', function () { fraga = 'bort' + e.id; rita(); })])])];
  }
  /* ---------- Ring, meddela, hälsokoll, batteri och utrymme (Niklas 2026-12-27), från Fjärrhjälp 1.19 ---------- */
  function platta(e) { return e.grupp === 'ronny' || /OPD|\bpad\b|\btab\b|\bSM-[XTP]/i.test(e.modell); }
  function klocka(ms) { var d = new Date(Number(ms)); return (d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' }) + ' ') + 'kl. ' + d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' }); }
  function ringText(v) {
    var d = String(v || '').split(':');
    return { pa: ['Den ringer nu.', 'good'], hittad: ['Någon stängde av ljudet på skärmen ' + klocka(d[2]) + '.', 'good'], stoppad: ['Stoppad ' + klocka(d[2]) + '.', 'muted'],
      slut: ['Tystnade av sig själv ' + klocka(d[2]) + ', ingen tryckte på skärmen.', 'warn'] }[d[1]] || null;
  }
  /* Numret är tiden då meddelandet skickades. */
  function meddLage(v) {
    var d = String(v || '').split(':'), fran = 'Meddelandet från ' + klocka(d[0]);
    return { visas: [fran + ' ligger på skärmen, inte läst än.', 'warn'], last: [fran + ' är läst ' + klocka(d[2]) + '.', 'good'], borta: [fran + ' togs bort efter tolv timmar utan att någon tryckte OK.', 'bad'], taget: [fran + ' är borttaget från skärmen.', 'muted'] }[d[1]] || null;
  }
  function lagesrad(l) { return l ? C.el('p', l[1] + ' small', l[0]) : null; }
  function ritaNara(e) {
    var l = e.lage || {}, ronny = e.grupp === 'ronny', namn = platta(e) ? 'plattan' : 'telefonen';
    if (app(e, JAG) < 19) return [del(ronny ? 'Ring plattan' : 'Hitta ' + namn, [C.el('p', 'muted small', 'Kräver Fjärrhjälp 1.19, som enheten hämtar själv.')])];
    var ringer = /:pa$/.test(l.ring || '') && Date.now() - Number(l.ring.split(':')[0]) < 30 * 60000;
    var rader = [nod('div', 'adm-knappar hj-rad', [knapp(ronny ? 'Ring plattan' : 'Hitta ' + namn, 'prim', function () { skicka(e, 'ring', { pa: true }, 20); }), ringer ? knapp('Sluta ringa', null, function () { skicka(e, 'ring', { pa: false }, 20); }) : null]),
      C.el('p', 'muted small', 'En hög signal och tänd skärm i högst två minuter, även om ljudet är av. Den stoppas på skärmen eller härifrån, och ljudet blir sedan som förut. Har enheten inte fått det på 20 minuter ringer den inte.'), lagesrad(ringText(l.ring))], medd = [];
    if (ronny) {
      var f = falt('text', 'Meddelande', 'T.ex. Vi ringer om fem minuter'); f.maxLength = 200; f.value = meddText;
      f.addEventListener('input', function () { meddText = f.value; });
      var sand = function () { if (meddText.trim()) skicka(e, 'medd', { text: meddText.trim() }, 60); };
      f.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') sand(); });
      medd.push(nod('div', 'adm-knappar hj-rad', [f, knapp('Visa på skärmen', 'prim', sand), /:visas:/.test(l.medd || '') ? knapp('Ta bort från skärmen', null, function () { skicka(e, 'medd', { text: '' }, 60); }) : null]),
        C.el('p', 'muted small', 'Visas stort tills någon trycker OK, och då syns det här. Skärmen tänds, och ett kort pling hörs om ljudet är på.'), lagesrad(meddLage(l.medd)));
    }
    return [del(ronny ? 'Ring plattan' : 'Hitta ' + namn, rader.concat(ritaForlopp(e, 'ring'))), ronny ? del('Meddelande på skärmen', medd.concat(ritaForlopp(e, 'medd'))) : null];
  }
  function ritaHalsa(e, h) {
    var pa = !!h, spara = function () { skicka(e, 'halsa', { pa: true }, 60); };
    return del('Hälsokoll varje natt', [
      C.el('p', 'muted small', pa ? 'Rätt läge: ' + h.mal + '.' : 'Ställ in ljud, ljusstyrka och textstorlek som de ska vara på plattan och spara sedan läget.'),
      C.el('p', 'muted small', 'Mellan kl. 2 och 5, med släckt skärm, höjs ljud och ljusstyrka om de har blivit lägre. De sänks aldrig. Textstorleken blir den sparade. Inget hörs och skärmen tänds inte.'),
      pa ? C.el('p', 'small', h.tid ? 'Kollades senast ' + klocka(h.tid) + '.' + (h.logg.length ? '' : ' Inget har behövt ändras.') : 'Inte kollad än. Första gången är i natt.') : null,
      pa && h.logg.length ? nod('ul', 'hj-halsa small', h.logg.map(function (r) { return C.el('li', null, klocka(r.t) + ': ' + r.vad + '.'); })) : null,
      nod('div', 'adm-knappar hj-rad', [knapp(pa ? 'Spara läget som det är nu' : 'Spara läget och slå på', pa ? null : 'prim', spara), pa ? knapp('Stäng av', null, function () { skicka(e, 'halsa', { pa: false }, 60); }) : null]),
      ritaForlopp(e, 'halsa')]);
  }
  function storlek(b) { return b >= 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.round(b / 1e6) + ' MB'; }
  function staplar(rader) {
    var mest = Math.max.apply(null, rader.map(function (r) { return r[1]; }).concat(0.001));
    return nod('div', 'hj-drar', rader.map(function (r) {
      var s = C.el('i'); s.style.width = Math.max(1, r[1] / mest * 100) + '%';
      return nod('div', null, [C.el('span', null, r[0]), C.el('span', 'muted', r[2]), nod('b', null, s)]);
    }));
  }
  /* Visar bara. Inget på enheten tas bort eller ändras. */
  function ritaDrar(e) {
    if (app(e, JAG) < 19) return del('Batteri och utrymme', [C.el('p', 'muted small', 'Kräver Fjärrhjälp 1.19, som enheten hämtar själv.')]);
    var v = drar && drar.id === e.id ? drar.d : null, delar = [
      C.el('p', 'muted small', 'Hämtas från enheten när du trycker och sparas inte. Inget tas bort.'),
      nod('div', 'adm-knappar hj-rad', knapp(v ? 'Hämta igen' : 'Visa batteri och utrymme', v ? null : 'prim', function () { skicka(e, 'drar'); })), ritaForlopp(e, 'drar')];
    if (v) {
      v.fel.forEach(function (t) { delar.push(C.el('p', 'warn small', t)); });
      if (v.batteri) {
        var m = v.batteri.tid, tid = m >= 60 ? Math.floor(m / 60) + ' tim ' + m % 60 + ' min' : m + ' min';
        delar.push(C.el('h4', 'hj-under', 'Batteri'), C.el('p', 'muted small', 'Andel av det apparna har dragit under ' + tid + ' på batteri sedan enheten senast var fulladdad.'),
          staplar(v.batteri.appar.filter(function (a) { return a[1] > 0; }).map(function (a) { var p = a[1] / (v.batteri.total || 1) * 100; return [a[0], a[1], p < 1 ? 'under 1 %' : Math.round(p) + ' %']; })));
      }
      var p = v.plats, namn = { bilder: 'bilder', filmer: 'filmer', ljud: 'musik och ljud', hamtat: 'hämtade filer' };
      delar.push(C.el('h4', 'hj-under', 'Utrymme'), C.el('p', 'small', storlek(p.ledigt) + ' ledigt av ' + storlek(p.totalt) + '.' + (p.sorter ? ' ' + Object.keys(namn).filter(function (k) { return p.sorter[k] > 1e8; }).map(function (k) { return storlek(p.sorter[k]) + ' ' + namn[k]; }).join(', ') : '')));
      if (p.appar) delar.push(staplar(p.appar.map(function (a) { return [a[0], a[1] + a[2], storlek(a[1] + a[2]) + (a[3] > 1e8 ? ', varav ' + storlek(a[3]) + ' cache' : '')]; })), C.el('p', 'muted small', 'Android räknar ihop appstorlekarna en gång per dygn.'));
    }
    return del('Batteri och utrymme', delar);
  }
  function omstartKnapp(e) {
    var id = 'start' + e.id;
    if (fraga !== id) return knapp('Starta om enheten…', 'fara', function () { fraga = id; rita(); });
    return nod('div', 'adm-knappar', [C.el('span', 'small', 'Har enheten skärmlås med kod måste någon låsa upp den efteråt, annars svarar den inte.'),
      knapp('Ja, starta om', 'fara', function () { fraga = ''; bild = null; skicka(e, 'adb', { cmd: OMSTART }); }), knapp('Avbryt', null, function () { fraga = ''; rita(); })]);
  }
  function avbrytKnapp(e) { var a = C.el('button', 'knapp', 'Avbryt'); a.type = 'button'; a.addEventListener('click', function () { avbryt(e); }); return a; }

  /* Tryck = tryck, dra = svep, håll inne = långtryck. Punkten räknas om till enhetens egna bildpunkter. */
  function ritaBild(e) {
    var i = C.el('img', 'hj-skarm'), start = null; i.src = bild.src; i.alt = 'Skärmen på ' + namnet(e) + '. Tryck eller svep på bilden.'; i.draggable = false;
    function punkt(ev) { var r = i.getBoundingClientRect(); return { x: Math.max(0, Math.min(bild.b - 1, Math.round((ev.clientX - r.left) / r.width * bild.b))), y: Math.max(0, Math.min(bild.h - 1, Math.round((ev.clientY - r.top) / r.height * bild.h))) }; }
    i.addEventListener('pointerdown', function (ev) { if (upptagen) return; start = punkt(ev); start.t = Date.now(); i.setPointerCapture(ev.pointerId); ev.preventDefault(); });
    i.addEventListener('pointercancel', function () { start = null; });
    i.addEventListener('pointerup', function (ev) {
      if (!start) return;
      var s = start, p = punkt(ev); start = null;
      if (Math.hypot(p.x - s.x, p.y - s.y) > bild.b * 0.03) skicka(e, 'svep', { x: s.x, y: s.y, x2: p.x, y2: p.y });
      else skicka(e, 'tryck', { x: s.x, y: s.y, lang: Date.now() - s.t > 600 });
    });
    if (upptagen) i.classList.add('vantar');
    return i;
  }
  function ritaText(e) {
    var f = falt('password', 'Text att skriva på enheten', 'Text eller lösenord'), v = C.el('input'); v.type = 'checkbox';
    f.autocomplete = 'off'; f.setAttribute('data-1p-ignore', ''); v.addEventListener('change', function () { f.type = v.checked ? 'text' : 'password'; });
    return nod('div', null, [
      nod('div', 'adm-knappar hj-rad', [f, nod('label', 'small', [v, ' Visa']), knapp('Skriv', null, function () { var t = f.value; f.value = ''; if (t) skrivText(e, t); })]),
      C.el('p', 'muted small', 'Tryck först i fältet på skärmbilden. Texten krypteras här och kan bara läsas av enheten.')
    ]);
  }
  function ritaKommando(e) {
    var f = falt('text', 'ADB-kommando', 'ADB-kommando, t.ex. dumpsys battery'); f.value = kommando; f.spellcheck = false; f.autocapitalize = 'none';
    f.addEventListener('input', function () { kommando = f.value; });
    function kor() { if (kommando.trim()) { bild = null; skicka(e, 'adb', { cmd: kommando.trim(), sek: 60 }); } }
    f.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') kor(); });
    return nod('div', 'adm-knappar hj-rad', [f, knapp('Kör', null, kor)]);
  }

  /* ---------- Versioner: Ronnys Hub från GitHubs releaser, hjälpappen härifrån ---------- */
  function hamtaVersioner() {
    var e = D.enheter.filter(function (x) { return x.id === vald; })[0];
    if (e && e.grupp !== 'ronny' && !launchern[e.id]) {
      launchern[e.id] = {};
      window.HubMobil.uppdatering(C, e).then(function (u) { launchern[e.id] = u; if (synlig && !upptagen) rita(); }).catch(function () { delete launchern[e.id]; });
    }
    hamtaRonny(function () { if (synlig && !upptagen) rita(); });
    if (Date.now() - egenTid < 600000) return;
    egenTid = Date.now();
    fetch('hjalp/version.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (v) { egen = v; if (synlig && !upptagen) rita(); }).catch(function () {});
  }
  /* Ronnys Hubs versioner, nyaste först. Delas med Mobilkontroll, som visar om plattan har rätt version. */
  function hamtaRonny(klart, nu) {
    if (Date.now() - versionTid < (nu ? 120000 : 600000)) return;   // GitHub tillåter 60 frågor i timmen
    versionTid = Date.now();
    fetch('https://api.github.com/repos/GruteK/Ronnyhub/releases?per_page=20').then(function (r) { if (!r.ok) throw new Error(); return r.json(); }).then(function (l) {
      versioner = l.map(function (r) {
        var m = /^launcher-1\.0\.(\d+)$/.exec(r.tag_name), a = (r.assets || []).filter(function (x) { return x.name === 'RonnysLauncher.apk'; })[0], s = a && /^sha256:([0-9a-f]{64})$/.exec(a.digest || '');
        return m && s ? { kod: Number(m[1]), pre: r.prerelease, url: a.browser_download_url, sha256: s[1], tid: r.published_at } : null;
      }).filter(Boolean).sort(function (a, b) { return b.kod - a.kod; });
      klart();
    }).catch(function () {});
  }
  /* Appen uppdaterar sig själv från 1.15 (Niklas 2026-12-27). När Ronnys platta får en version avgör hubben (hjalpNy_). */
  function sjalv(e, har) {
    if (har < 15) return 'Uppdatera en gång till, sedan sköter den det själv.';
    if (e.lage.autoFel && egen.kod > har) return 'Uppdaterade inte sig själv. ' + e.lage.autoFel;
    if (e.kanal === 'beta' && e.grupp === 'ronny') return 'Uppdaterar sig själv direkt.';
    return e.grupp !== 'vara' ? 'Uppdaterar sig själv när versionen har fungerat ett dygn på våra enheter.' : 'Uppdaterar sig själv.';
  }
  /* Väljs bara här och syns inte på plattan (Niklas 2026-12-27). Beta är för när någon sitter vid den och felsöker. */
  function ritaKanal(e) {
    var v = C.el('select'), beta = e.kanal === 'beta';
    [['stabil', 'Stabil'], ['beta', 'Beta']].forEach(function (x) { var o = C.el('option', null, x[1]); o.value = x[0]; v.appendChild(o); });
    v.value = e.kanal; v.disabled = upptagen; v.setAttribute('aria-label', 'Versioner till ' + namnet(e));
    v.addEventListener('change', function () { gor({ gor: 'kanal', id: e.id, kanal: v.value }, v.value === 'beta' ? 'Beta är på. Plattan tar varje ny version direkt.' : 'Stabil. Plattan ligger kvar på sin version tills en nyare stabil finns.'); });
    return nod('div', 'mk-sida', [nod('div', null, [C.el('span', null, 'Versioner'), C.el('div', 'muted small', beta ? 'Varje ny version läggs in direkt, även när skärmen är tänd. Gå tillbaka till Stabil när felet är löst.'
      : 'Ronnys Hub uppdateras på fredagar från kl. 20, när skärmen är släckt.')]), v]);
  }
  /* Betan provas på våra egna enheter. Ronnys platta får den bara om kanalen är satt till Beta här i hubben. */
  function ronnyMal(e) { return versioner && versioner.filter(function (v) { return !v.pre || e.grupp === 'vara' || e.grupp === 'ronny' && e.kanal === 'beta'; })[0] || null; }
  function ritaVersioner(e) {
    var har = e.lage && e.lage.appar || {}, rader = [];
    if (e.grupp !== 'ronny' && har[GK]) {
      var u = launchern[e.id] || {};
      rader.push(nod('div', 'mk-sida', [nod('div', null, [C.el('span', null, 'GK Launcher b' + har[GK] + (u.mal > har[GK] ? ', b' + u.mal + ' finns' : u.mal || u.bra ? ', senaste' : '')), !u.mal && !u.bra && u.text ? C.el('div', 'muted small', u.text + '.') : null, har[JAG] >= 15 && u.stabil !== undefined ? C.el('div', 'muted small', u.stabil ? 'Stabila byggen läggs in av sig själva på fredagar från kl. 20. Stabilt nu: b' + u.stabil + '.' : 'Inget bygge är stabilt än, så inget läggs in av sig självt.') : null]),
        u.mal > har[GK] ? bytKnapp(e, 'gk', 'Installera b' + u.mal, null, function () { installeraLauncher(e, u.mal); }, 'Launchern startar om. Gäller alla konton på enheten.') : null]), ritaForlopp(e, GK));
    }
    if (har[RONNY]) {
      var nu = har[RONNY], ny = ronnyMal(e);
      rader.push(nod('div', 'mk-sida', [C.el('span', null, 'Ronnys Hub 1.0.' + nu + (ny ? ny.kod > nu ? ', 1.0.' + ny.kod + (ny.pre ? ' beta' : '') + ' finns' : ny.pre && ny.kod === nu ? ' beta, senaste' : ', senaste' : '')),
        ny && ny.kod >= nu ? bytKnapp(e, 'ronny', ny.kod > nu ? 'Installera senaste' : 'Installera om', { paket: RONNY, url: ny.url, sha256: ny.sha256, om: ny.kod === nu }) : C.el('span', 'muted small', versioner ? '' : 'Kan inte läsa versionerna från GitHub')]), ritaForlopp(e, RONNY));
    } else if (e.grupp === 'ronny') rader.push(C.el('p', 'muted small', 'Ronnys Hub finns inte på enheten.'));
    if (e.grupp === 'ronny' && e.kanal) rader.unshift(ritaKanal(e));
    if (egen && har[JAG]) rader.push(nod('div', 'mk-sida', [nod('div', null, [C.el('span', null, 'Fjärrhjälp 1.' + har[JAG] + (egen.kod > har[JAG] ? ', 1.' + egen.kod + ' finns' : ', senaste')), C.el('div', 'muted small', sjalv(e, har[JAG]))]),
      egen.kod > har[JAG] ? bytKnapp(e, 'jag', 'Uppdatera', { paket: JAG, url: new URL('hjalp/Fjarrhjalp-' + egen.kod + '.apk', location.href.split('#')[0]).href, sha256: egen.sha256 }) : null]), ritaForlopp(e, JAG));
    return del('Våra appar', rader);
  }
  function bytKnapp(e, vad, text, a, fn, info) {
    var id = 'byt' + vad + e.id;
    if (fraga !== id) return knapp(text + '…', null, function () { fraga = id; rita(); });
    return nod('div', 'adm-knappar hj-fraga', [C.el('span', 'small', (info || 'Appen startar om.') + ' Fortsätta?'), knapp('Ja, installera', 'prim', function () { fraga = ''; bild = null; if (fn) fn(); else skicka(e, 'uppdatera', a, 24 * 60); }), knapp('Avbryt', null, function () { fraga = ''; rita(); })]);
  }

  /* ---------- Säkerhetskopior av Ronnys data ---------- */
  /* ---------- Rapporter från Ronny (Niklas 2026-12-26): vad han tryckt och skrivit, plattans felkoder och Fjärrhjälps logg ---------- */
  function tidpunkt(ms) { return new Date(ms).toLocaleString('sv-SE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  /* Fjärrhjälps logg i klartext (Niklas 2026-12-26: rapporten var tung att läsa). Det som inte går att utläsa sägs rakt ut, aldrig "inga". */
  var EGNA = { 'se.ronnyhub.launcher': 'Ronnys Hub', 'se.grutek.launcher': 'GK Launcher', 'se.grutek.hjalp': 'Fjärrhjälp', 'se.grutek.telefon': 'Samtal' };
  var KANDA = { 'com.facebook.katana': 'Facebook', 'com.facebook.orca': 'Messenger', 'com.facebook.lite': 'Facebook Lite', 'com.whatsapp': 'WhatsApp', 'com.instagram.android': 'Instagram',
    'com.google.android.webview.beta': 'WebView Beta', 'com.google.android.webview': 'WebView', 'com.android.chrome': 'Chrome', 'com.google.android.youtube': 'YouTube',
    'com.google.android.apps.messaging': 'Google Messages', 'com.anthropic.claude': 'Claude', 'com.spotify.music': 'Spotify' };
  function stoppOrsak(nr, text, vikt) {
    if (nr === 16 || /pkg removed|installPackage/.test(text)) return 'uppdaterad';
    if (nr === 10) return 'tvångsstoppad, från Inställningar, Fjärrhjälp eller datorn';
    if (nr === 13 || nr === 14) return vikt >= 400 ? 'stängd av Android i bakgrunden, det är normalt' : 'stängd av Android';
    return { 1: 'avslutade sig själv', 2: 'avslutad av systemet', 3: 'stängd för att minnet tog slut', 4: 'kraschade', 5: 'kraschade', 6: 'svarade inte och stängdes', 7: 'kunde inte starta',
      8: 'omstartad efter ändrad behörighet', 9: 'stängd för att den drog för mycket', 11: 'stängd av Android när användaren byttes', 12: 'stängd för att något den behöver stängdes', 15: 'ändrad eller avstängd' }[nr] || 'okänd orsak';
  }
  function loggDelar(logg) {
    var ut = {}, nu = null;
    logg.split('\n').forEach(function (rad) {
      var m = /^== (.+) ==$/.exec(rad);
      if (m) nu = ut[m[1]] = []; else if (nu) nu.push(rad);
    });
    return ut;
  }
  function appDel(rader, namn) {
    var fran = rader.indexOf('-- ' + namn);
    if (fran < 0) return null;
    var resten = rader.slice(fran + 1), till = resten.findIndex(function (x) { return /^-- (Varningar och fel|Krascher|Varför appen stängts)$/.test(x); });
    return (till < 0 ? resten : resten.slice(0, till)).filter(function (x) { return x.trim(); });
  }
  function stopp(rader, app) {
    var lista = [];
    rader.join('\n').split(/(?=timestamp=)/).forEach(function (b) {
      var tid = /timestamp=(\d{4}-\d\d-\d\d \d\d:\d\d)/.exec(b), process = /process=(\S+)/.exec(b), nr = /reason=(\d+)/.exec(b), vikt = /importance=(\d+)/.exec(b);
      if (tid && nr && process && process[1] === app) lista.push({ tid: tid[1], nr: +nr[1], orsak: stoppOrsak(+nr[1], b, vikt ? +vikt[1] : 0) });
    });
    return lista.sort(function (x, y) { return x.tid < y.tid ? 1 : -1; });
  }
  function rapportKort(r) {
    var ut = ['Fel på Ronnys sida senaste dygnet: ' + (r.fel ? r.fel.trim().split('\n').length + ' st, se Teknisk logg' : 'inga')];
    if (!r.logg) return ut.concat('Plattans logg: har inte kommit');
    var delar = loggDelar(r.logg), krascher = [], stoppade = [], lasta = 0;
    Object.keys(EGNA).forEach(function (app) {
      var d = delar[app]; if (!d) return;
      var k = appDel(d, 'Krascher'), s = appDel(d, 'Varför appen stängts');
      if (k && s) lasta++;
      var lista = stopp(s || [], app), fall = lista.filter(function (x) { return x.nr >= 4 && x.nr <= 6; })[0];
      if (fall) krascher.push(EGNA[app] + ' ' + fall.orsak + ' ' + fall.tid); else if (k && k.length) krascher.push(EGNA[app] + ', se Teknisk logg');
      if (lista.length) stoppade.push('  ' + EGNA[app] + ': ' + lista[0].tid + ', ' + lista[0].orsak);
    });
    ut.push('Krascher: ' + (krascher.length ? krascher.join('. ') : lasta ? 'inga i loggen' : 'gick inte att läsa'));
    var minne = /Ledigt minne (\d+) av (\d+) MB( \(lågt\))?, ledig lagring (\d+) av (\d+) GB/.exec(r.logg);
    if (minne) {
      var gb = function (mb) { return (mb / 1024).toFixed(1).replace('.', ','); };
      ut.push('Minne: ' + gb(minne[1]) + ' av ' + gb(minne[2]) + ' GB ledigt' + (minne[3] ? ', det är lågt' : ''), 'Lagring: ' + minne[4] + ' av ' + minne[5] + ' GB ledigt' + (+minne[4] < 5 ? ', det är lite' : ''));
    }
    var nya = delar['Tillagda appar den senaste månaden'];
    if (nya) {
      var webb = 0, namn = [];
      nya.forEach(function (rad) {
        var m = /^(\d{4}-\d\d-\d\d) (\S+)$/.exec(rad); if (!m || EGNA[m[2]]) return;
        if (m[2].indexOf('org.chromium.webapk.') === 0) webb++; else namn.push((KANDA[m[2]] || m[2]) + ' (' + m[1].slice(5) + ')');
      });
      if (webb) namn.push(webb + (webb === 1 ? ' webbsida sparad som app' : ' webbsidor sparade som appar'));
      ut.push('Nya appar senaste månaden: ' + (namn.length ? namn.join(', ') : nya.join('').trim().replace('(inget)', '') && !/^\d{4}-/m.test(nya.join('\n')) ? 'gick inte att läsa' : 'inga utom våra egna'));
    }
    return stoppade.length ? ut.concat('Stängdes senast:', stoppade) : ut;
  }
  function rapportText(r) {
    return ['Felrapport från Ronny, ' + new Date(r.tid).toLocaleString('sv-SE') + (r.beta ? ' (från betasidan)' : ''), '', 'Han tryckte på:', r.val || '(inget)', '', 'Han skrev:', r.text || '(inget)', '', 'Kort om plattan:']
      .concat(rapportKort(r)).join('\n');
  }
  function rapportTeknisk(r) {
    var namn = { modell: 'Modell', app: 'Ronnys Hub', webview: 'WebView', batteri: 'Batteri', internet: 'Internet', webbFel: 'Tom sida', skarm: 'Skärm', webblasare: 'Webbläsare' };
    return ['Om plattan:'].concat(Object.keys(namn).filter(function (k) { return r.info[k]; }).map(function (k) { return namn[k] + ': ' + r.info[k]; }))
      .concat(['', 'Felkoder från Ronnys sida, senaste dygnet:', r.fel || '(inga)', '', 'Logg från Fjärrhjälp' + (r.loggTid ? ', ' + new Date(r.loggTid).toLocaleString('sv-SE') : '') + ':', r.logg || '(ingen logg)']).join('\n');
  }
  /* En åt gången: knapparna är låsta tills svaret kommit, annars väntar flera borttagningar på varandra i hubben. */
  function rapportKalla(params) {
    if (upptagen) return;
    upptagen = true; not(params.gor === 'rapportBort' ? 'Tar bort…' : 'Hämtar…'); rita();
    C.api('hjalpAgare', params).then(function (s) { ta(s); if (s.rapport) rapport = s.rapport; not(''); }).catch(function (x) { not(x.message, true); })
      .then(function () { upptagen = false; if (synlig) rita(); });
  }
  function ritaRapporter() {
    if (!RAPPORTER || !RAPPORTER.length) { C.fill('hj-rapporter', []); return; }
    var logg = { klar: 'Loggen har kommit.', vantar: 'Väntar på loggen från Fjärrhjälp, som frågar var tredje minut.', ingen: 'Ingen logg från Fjärrhjälp.' };
    C.fill('hj-rapporter', [del('Rapporter från Ronny', RAPPORTER.map(function (r) {
      var oppen = rapport && rapport.id === r.id, bort = rapportBort === r.id;
      return nod('div', 'hj-rapport' + (r.last ? '' : ' ny'), [
        nod('div', 'mk-kopia', [
          nod('div', null, [C.el('strong', null, (r.val || r.text).split('\n').join(', ')), r.val && r.text ? C.el('p', null, r.text) : null,
            C.el('p', 'muted small', (r.last ? '' : 'Ny. ') + tidpunkt(r.tid) + (r.beta ? ', från betasidan' : '') + (r.enhet ? ', ' + r.enhet : '') + '. ' + logg[r.logg])]),
          nod('div', 'adm-knappar', bort ? [knapp('Ja, ta bort', 'fara', function () { rapportBort = ''; if (oppen) rapport = null; rapportKalla({ gor: 'rapportBort', rid: r.id }); }), knapp('Avbryt', null, function () { rapportBort = ''; rita(); })]
            : [oppen ? knapp('Stäng', null, function () { rapport = null; rita(); }) : knapp('Öppna', null, function () { rapportKalla({ gor: 'rapport', rid: r.id }); }), knapp('Ta bort…', 'fara', function () { rapportBort = r.id; rita(); })])
        ]),
        oppen ? svarsruta(rapportText(rapport), null, rapportTeknisk(rapport)) : null
      ]);
    }))]);
  }
  /* Hämtas igen när det kommit något nytt eller när en logg är på väg. */
  function kollaRapporter() {
    if (grupp !== 'ronny' || rapport || rapportBort) return;
    var ny = (RAPPORTER || []).filter(function (r) { return !r.last; }).length;
    if (D.nya === ny && !(RAPPORTER || []).some(function (r) { return r.logg === 'vantar'; })) return;
    return C.api('hjalpAgare', { gor: 'rapporter' }).then(ta);
  }

  /* ---------- Apparna på enheten (Niklas 2026-12-26). Listan kommer från Fjärrhjälp 1.8, hubben märker nya på Ronnys. ---------- */
  var KALLA = { '': 'okänd källa', 'com.android.vending': 'Play Butik', 'com.android.shell': 'datorn', 'com.android.chrome': 'Chrome', 'com.google.android.packageinstaller': 'en nedladdad fil', 'com.android.packageinstaller': 'en nedladdad fil', 'com.heytap.market': 'OnePlus appbutik', 'se.ronnyhub.launcher': 'Ronnys Hub' };
  var RATT = { over: 'får visas ovanpå andra appar', admin: 'är enhetsadministratör', tillg: 'har tillgänglighetstjänst och kan läsa och styra skärmen', notis: 'läser notiser', inst: 'får installera andra appar' };
  /* Delar av Android som ligger som vanliga appar. De går inte att välja, men bara när de kommer från Play Butik: vem som helst kan ta ett liknande namn. */
  var ANDROID = /^com\.google\.android\.(webview(\.(beta|dev|canary))?|trichromelibrary(_\d+)?|verifier|safetycore|contactkeys|gms|gsf|tts|marvin\.talkback|inputmethod\.latin|permissioncontroller|packageinstaller)$/;
  /* valda: { konto: { paket: namn } }, konto 0 är ägarens. */
  function apparRad(e, l, a, kan) {
    var system = a.v === 'com.android.vending' && ANDROID.test(a.p), v = valda[l.konto] || {};
    var info = a.vara ? 'Vår egen app' : (system ? 'Hör till Android och går inte att ta bort härifrån. ' : '') + 'Kom ' + new Date(a.t).toLocaleDateString('sv-SE') + ' från ' + (/^org\.chromium\.webapk\./.test(a.p) ? 'webben, är en genväg till en sida' : KALLA[a.v] || a.v);
    var kryss = null;
    if (!a.vara && !system && kan) {
      kryss = C.el('input'); kryss.type = 'checkbox'; kryss.checked = !!v[a.p]; kryss.disabled = upptagen; kryss.setAttribute('aria-label', 'Välj ' + a.n);
      kryss.addEventListener('change', function () { if (kryss.checked) v[a.p] = a.n; else delete v[a.p]; valda[l.konto] = v; fraga = ''; rita(); });
    }
    return nod('label', 'hj-app' + (a.ny ? ' ny' : ''), [kryss || C.el('span', 'hj-tomt'), nod('div', null, [C.el('strong', null, a.n || a.p), a.ny ? C.el('span', 'warn small', ' Ny') : null,
      C.el('div', 'muted small', info + '. ' + a.p), a.r.length && !a.vara ? C.el('div', 'warn small', 'Appen ' + a.r.map(function (r) { return RATT[r]; }).join(', ') + '.') : null])]);
  }
  function apparKalla(e, params) {
    params.id = e.id;
    return C.api('hjalpAgare', params).then(function (s) { ta(s); if (synlig && vald === e.id) rita(); }).catch(function (x) { APPAR = { id: e.id, listor: [], fel: x.message }; if (synlig) rita(); });
  }
  function ritaAppar(e) {
    if (!e || e.status !== 'godkand') { C.fill('hj-appar', []); return; }
    var d = e.applista && e.applista.d || e.applista || '', har = (e.lage && e.lage.appar || {})[JAG] || 0, ut;
    if (d && (!APPAR || APPAR.id !== e.id || apparD !== d)) { apparD = d; apparKalla(e, { gor: 'appar' }); }
    if (!d) ut = C.el('p', 'muted small', har < 8 ? 'Listan kräver Fjärrhjälp 1.8 på enheten.' : 'Listan kommer när enheten hör av sig nästa gång.');
    else if (!APPAR || APPAR.id !== e.id) ut = C.el('p', 'muted small', 'Hämtar…');
    else if (APPAR.fel) ut = C.el('p', 'bad small', APPAR.fel);
    if (ut) { C.fill('hj-appar', [del('Appar på enheten', [ut, ritaForlopp(e, 'appar0')])]); return; }
    // Innan hubben har uppdaterat sig svarar den med en enda lista
    C.fill('hj-appar', (APPAR.listor || [Object.assign({ konto: 0, vakta: true }, APPAR)]).map(function (l) { return ritaApplista(e, l, har); }));
  }
  function ritaApplista(e, l, har) {
    var delar = [], nya = l.appar.filter(function (a) { return a.ny; }), gamla = l.appar.filter(function (a) { return !a.ny; });
    var valt = valda[l.konto] || {}, v = Object.keys(valt), kan = !!privat && !e.av && har >= 10, id = 'apparBort' + l.konto + e.id;
    if (nya.length) delar.push(nod('div', 'mk-sida', [C.el('span', 'warn small', nya.length === 1 ? 'En app är ny eller har fått en ny rätt.' : nya.length + ' appar är nya eller har fått en ny rätt.'),
      knapp(nya.length === 1 ? 'Den är okej' : 'Alla är okej', null, function () { apparKalla(e, { gor: 'apparOk', konto: l.konto, paket: nya.map(function (a) { return a.p; }) }); })]));
    if (nya.length) delar.push(nod('div', 'hj-applista', nya.map(function (a) { return apparRad(e, l, a, kan); })));
    var mer = C.el('details', 'hj-fler'); mer.open = !!apparOppen[l.konto]; mer.addEventListener('toggle', function () { apparOppen[l.konto] = mer.open; });
    mer.appendChild(C.el('summary', 'small', (l.vakta ? 'Alla kända appar (' : 'Alla appar (') + gamla.length + ')')); mer.appendChild(nod('div', 'hj-applista', gamla.map(function (a) { return apparRad(e, l, a, kan); }))); delar.push(mer);
    if (v.length) {
      delar.push(fraga === id
        ? nod('div', 'mk-sida hj-fraga', [C.el('span', 'small', 'Ta bort ' + v.map(function (p) { return valt[p]; }).join(', ') + (l.konto ? ' från kontot ' + kontoNamn(l) : '') + '? Det som finns sparat i ' + (v.length === 1 ? 'appen' : 'apparna') + ' försvinner och går inte att få tillbaka. Andra konton på enheten berörs inte.'),
          nod('div', 'adm-knappar', [knapp('Ja, ta bort', 'fara', function () {
            fraga = ''; valda = {}; bild = null; skicka(e, 'taBort', l.konto ? { paket: v, konto: l.konto, namn: v.map(function (p) { return valt[p]; }) } : { paket: v });
          }), knapp('Avbryt', null, function () { fraga = ''; rita(); })])])
        : nod('div', 'adm-knappar hj-rad', [knapp('Ta bort ' + (v.length === 1 ? valt[v[0]] : v.length + ' appar') + '…', 'fara', function () { fraga = id; rita(); }), knapp('Avmarkera', null, function () { delete valda[l.konto]; rita(); })]));
    } else if (!kan && !e.av) delar.push(C.el('p', 'muted small', har < 10 ? 'Fjärrhjälp 1.10 behövs på enheten för att ta bort appar, så att andra konton på den inte berörs.' : 'Lås upp med lösenfrasen för att kunna ta bort appar.'));
    delar.push(ritaBorttagna(l));
    delar.push(C.el('p', 'muted small', 'Listan ändrades ' + sedan(l.tid) + '. Appar som följde med enheten visas inte.' + (l.konto ? ' Kontot läses var sjätte timme och efter en borttagning, när det är igång på enheten.' : '')));
    if (!l.konto && APPAR.listor) delar.push(nod('div', 'mk-sida', [C.el('span', 'muted small', l.vakta ? 'Hubben säger till när en ny app dyker upp.' : 'Hubben säger inte till om nya appar här.'),
      knapp(l.vakta ? 'Säg inte till' : 'Säg till om nya appar', null, function () { apparKalla(e, { gor: 'apparVakta', pa: !l.vakta }); })]));
    delar.push(ritaForlopp(e, 'appar' + l.konto));
    return del(l.konto ? 'Appar i kontot ' + kontoNamn(l) : 'Appar på enheten', delar);
  }
  /* Loggen: det som tagits bort härifrån, och det som försvunnit på annat sätt (l.borta), så att något som blev fel går att hitta igen. */
  function ritaBorttagna(l) {
    var logg = l.logg || [], DYGN = 24 * 3600000;
    var ovriga = l.borta.filter(function (b) { return !logg.some(function (r) { return r.p === b.p && r.s === 'borta' && b.tid >= r.tid && b.tid - r.tid < DYGN; }); }).map(function (b) { return { p: b.p, n: b.n, v: b.v, tid: b.tid, s: 'annat' }; });
    var alla = logg.concat(ovriga).sort(function (a, b) { return b.tid - a.tid; });
    if (!alla.length) return null;
    var ruta = C.el('details', 'hj-fler'), oppen = 'bort' + l.konto; ruta.open = !!apparOppen[oppen]; ruta.addEventListener('toggle', function () { apparOppen[oppen] = ruta.open; });
    ruta.appendChild(C.el('summary', 'small', 'Borttagna appar (' + alla.length + ')'));
    ruta.appendChild(C.el('p', 'muted small', 'Installerar du en app igen från Play Butik kommer appen tillbaka, men inte det som bara fanns sparat i den.'));
    ruta.appendChild(nod('div', 'hj-applista', alla.map(function (r) {
      var nar = new Date(r.tid).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' });
      var vad = { borta: 'Borttagen via Fjärrhjälp ', redan: 'Var redan borta ', vantar: 'Skickat, inget svar än, ', kvar: 'Blev inte borttagen ', oklart: 'Oklart om den togs bort ', annat: 'Försvann från listan ' }[r.s] + nar + '.';
      var rad = [C.el('strong', null, r.n || r.p), C.el('div', (r.s === 'kvar' || r.s === 'oklart' ? 'warn' : 'muted') + ' small', vad + (r.igen ? ' Finns på enheten igen.' : '') + (r.text ? ' ' + r.text : '')),
        C.el('div', 'muted small', (r.t ? 'Kom ' + new Date(r.t).toLocaleDateString('sv-SE') + ' från ' + (KALLA[r.v] || r.v) + '. ' : '') + r.p)];
      if (r.v === 'com.android.vending' && !r.igen && r.s !== 'kvar' && r.s !== 'vantar') {
        var a = C.el('a', 'small', 'Visa i Play Butik'); a.href = 'https://play.google.com/store/apps/details?id=' + encodeURIComponent(r.p); a.target = '_blank'; a.rel = 'noopener noreferrer'; rad.push(a);
      }
      return nod('div', 'hj-app', [nod('div', null, rad)]);
    })));
    return ruta;
  }
  function kontoNamn(l) { return l.namn || 'nummer ' + l.konto; }
  function ritaKopior() {
    var delar = [C.el('p', 'muted small', 'Quiz, meddelanden, bildspel och statistik kopieras varje natt. De 14 senaste sparas, och en per månad i ett år. Användare och launcherns inställningar ingår inte.'),
      nod('div', 'adm-knappar hj-rad', [knapp('Ta kopia nu', null, function () { gor({ gor: 'kopiera' }, 'Kopian är klar.'); })])];
    if (!KOPIOR) delar.push(C.el('p', 'muted small', 'Hämtar…'));
    else if (!KOPIOR.length) delar.push(C.el('p', 'muted small', 'Ingen kopia än.'));
    (KOPIOR || []).slice(0, 30).forEach(function (k) {
      var a = C.el('a', 'knapp', 'Öppna'); a.href = k.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      delar.push(nod('div', 'mk-kopia', [
        nod('div', null, [C.el('strong', null, k.tid.replace('.', ':')), C.el('span', 'muted small', ' ' + ({ natt: '', hand: 'tagen för hand' }[k.sort] || k.sort)),
          fraga === k.id ? C.el('p', 'warn small', 'Allt på Ronnys sida blir som i kopian. Det som tillkommit sedan dess försvinner från sidan, men en kopia av nuläget tas först.') : null]),
        nod('div', 'adm-knappar', fraga === k.id ? [knapp('Ja, återställ', 'fara', function () { fraga = ''; gor({ gor: 'aterstall', kopia: k.id }); }), knapp('Avbryt', null, function () { fraga = ''; rita(); })]
          : [a, knapp('Återställ…', 'fara', function () { fraga = k.id; rita(); })])
      ]));
    });
    C.fill('hj-kopior', [del('Ronnys data', delar)]);
  }

  /* Det som syns utan att något görs: svaren från hubben, och minuten eftersom tiderna står som "3 min sedan". */
  var ritat = '';
  function lage() { return JSON.stringify([Math.floor(Date.now() / 60000), D, RAPPORTER, APPAR, KOPIOR]); }
  function rita() {
    if (!D) return;
    ritat = lage();
    $('hj-rapporter').hidden = grupp !== 'ronny';   // bara Ronnys
    $('hj-kopior').closest('.kort').toggleAttribute('data-dold', grupp !== 'ronny');
    if (!borjat) {   // öppna på en grupp som har en enhet
      borjat = true;
      if (!godkanda(grupp).length && allaEnheter().length) grupp = allaEnheter()[0].g;
    }
    var delar = [], nyckel = ritaNyckel(), vantar = D.enheter.filter(function (e) { return e.status === 'vantar'; }), klara = godkanda(grupp);
    vantar.forEach(function (e) { delar.push(ritaNy(e)); });
    if (nyckel) delar.push(nyckel);
    var e = klara.filter(function (x) { return x.id === vald; })[0] || klara[0];
    vald = e ? e.id : '';
    if (e) delar = delar.concat(ritaEnhet(e));
    else if (privat) delar.push(lasRad());
    if (!klara.length && !vantar.length) delar.push(C.el('p', 'muted small', 'Ingen enhet här än. Installera Fjärrhjälp på enheten och öppna den, så syns den här.'));
    C.fill('hj-enheter', delar);
    ritaKort('hj-skarm', e, ritaSkarm); ritaPop(e);
    ritaKort('hj-ring', e, ritaNara, function () { return [nod('section', 'mk-del hj-plats', [C.el('h3', 'adm-grupp', 'Senaste position')].concat(window.HubMobil.position(C, e, D.enheter)))]; });
    ritaKort('hj-felsok', e, ritaFelsok);
    ritaKort('hj-status', e, ritaStatus, ritaKoppling);
    ritaKort('hj-drar', e, function () { return [ritaDrar(e)]; });
    ritaVal();
    ritaRapporter();
    ritaAppar(e);
    ritaKopior();
    var ja = visaFraga && $('hj-status').querySelector('.hj-fraga');
    if (ja) {
      visaFraga = false; window.HubKort.framfor('fjarrhjalp', 'hj5');
      requestAnimationFrame(function () { requestAnimationFrame(function () { ja.scrollIntoView({ block: 'center' }); }); });   // stapeln tar kortets höjd i nästa bildruta
    }
  }

  function kolla() {
    clearTimeout(timer);
    if (!synlig) return;
    timer = setTimeout(function () {
      var i = document.activeElement, skriver = i.matches('.kort[data-hem="fjarrhjalp"] input:not([type=checkbox])') || Array.from(document.querySelectorAll('.kort[data-hem="fjarrhjalp"] input[type=password]')).some(function (x) { return x.value; });
      if (document.hidden || upptagen || skriver || bild || svar || fraga || rapport) { kolla(); return; }
      C.api('hjalpAgare', { gor: 'las' }).then(function (s) { ta(s); return kollaRapporter(); }).then(function () { if (!upptagen && lage() !== ritat) rita(); }).catch(function () {}).then(kolla);
    }, 20000);
  }

  if (window.BroadcastChannel) {
    kanal = new BroadcastChannel('hub-hjalp');
    kanal.onmessage = function () { if (privat) { slapp(); if (synlig) { not('Låst.'); rita(); } } };
  }

  window.HubHjalp = {
    /* Till Mobilkontroll: vad som saknas på enheten, och att öppna fliken på rätt enhet. */
    brist: brist, ring: ring,
    /* Till guiden Byt till ny telefon: öppen = lösenfrasen är redan angiven i den här webbläsaren. */
    oppen: function (core) { C = core; return C.api('hjalpAgare', { gor: 'las' }).then(ta).then(minns).then(function () { return !!privat; }); },
    olast: function () { return !!privat && Date.now() < oppenTill; },
    lasUpp: function (fras) { return D && D.nyckel ? lasUpp(fras) : Promise.reject(new Error('Skapa lösenfrasen i fliken Fjärrhjälp först.')); },
    utfor: utfor, slappUtfor: function () { korning++; upptagen = false; },
    android: function (a) { return a.v === 'com.android.vending' && ANDROID.test(a.p); },
    /* Versionen av Ronnys Hub som enheten ska ha enligt sin kanal, null tills listan är hämtad. */
    ronnyMal: ronnyMal, hamtaRonny: hamtaRonny,
    visa: function (e, vad) {
      if (e.status === 'godkand') { grupp = e.grupp; vald = e.id; borjat = true; byt(); launchern = {}; if (vad) { fraga = 'byt' + vad + e.id; visaFraga = true; } }
      location.hash = 'fjarrhjalp';
    },
    load: function (core) {
      C = core; synlig = true; launchern = {};
      window.HubMobil.hamtaListan(function () { if (synlig && !upptagen) rita(); });   // modellernas namn
      C.api('hjalpAgare', { gor: 'las' }).then(function (s) { ta(s); return minns(); }).then(rita).catch(function (e) { not(e.message, true); }).then(kolla);
      C.api('hjalpAgare', { gor: 'rapporter', hamta: true }).then(function (s) { ta(s); if (D && !upptagen) ritaRapporter(); }).catch(function () {});
      C.api('hjalpAgare', { gor: 'kopior' }).then(function (s) { ta(s); if (D && !upptagen) ritaKopior(); }).catch(function () {});
    },
    /* Lämnar man fliken avbryts väntan och skärmbilden glöms. Nyckeln är öppen tills tiden går ut, man låser eller loggar ut. */
    stang: function () { synlig = false; stangPop(); PIN = null; $('hj-val').hidden = true; clearTimeout(timer); korning++; upptagen = false; jobb = null; bild = null; svar = ''; vackt = ''; rapport = null; rapportBort = ''; },
    las: las
  };
})();
