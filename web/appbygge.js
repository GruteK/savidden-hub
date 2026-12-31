/**
 * Pågående bygge av Savidden-appen (Niklas 2026-12-30): egen rad i kortet Bygge och backend.
 * Appen byggs inte av GitHub Actions utan för hand (app/README.md), så läget läses ur ändringsförslaget på GitHub, som är öppet för alla:
 *   utkast = byggs, öppet = byggd, sammanslaget = läggs ut, tills app/version.json på sidan har numret. Titeln ska innehålla "app 1.N".
 * Bara ägaren. GitHub tillåter 60 frågor i timmen utan inloggning, därför var tredje minut i vila och ett svar som delas mellan flikarna.
 */
(function () {
  'use strict';
  var REPO = 'GruteK/savidden-hub', API = 'https://api.github.com/repos/' + REPO, NYCKEL = 'hub:appbygge', MIN = 60000;
  var pa = false, vidByte = null, timer = null, igang = false, sett = 0, S = { t: 0, pr: null, live: 0, kor: null, korT: 0 };
  try { S = Object.assign(S, JSON.parse(localStorage.getItem(NYCKEL) || '{}')); } catch (e) { /* börja om */ }

  function gh(vag) {
    return fetch(API + vag, { headers: { Accept: 'application/vnd.github+json' } }).then(function (r) {
      if (!r.ok) throw new Error('GitHub svarade ' + r.status);
      return r.json();
    });
  }
  function tid(s) { return Date.parse(s || '') || 0; }
  /* Det högsta appnumret bland förslagen från vårt eget repo. Vem som helst kan lämna ett förslag, så andras räknas inte. */
  function hitta(lista) {
    var b = null;
    lista.forEach(function (p) {
      var m = /\bapp 1\.(\d{1,4})\b/i.exec(p.title || '');
      if (!m || !(p.head && p.head.repo && p.head.repo.full_name === REPO) || p.state === 'closed' && !p.merged_at) return;
      if (!b || Number(m[1]) > b.kod) b = { kod: Number(m[1]), utkast: !!p.draft, start: tid(p.created_at), ute: tid(p.merged_at), url: p.html_url };
    });
    return b;
  }
  /* Appen har inget eget mått på hur långt den har kommit, så procenten uppskattas ur tiden: bygget är 0–75 %, utläggningen 75–99 %.
     Den saktar in mot slutet i stället för att stå still, och blir aldrig 100 % förrän appen ligger ute. */
  function andel(ms, vanligt) { return 1 - Math.exp(-2 * Math.max(0, ms) / vanligt); }
  /** Läget nu, eller null när inget byggs: { kod, steg: 'bygger' | 'byggd' | 'ut' | 'fel' | 'klar', varde, text, url, pct }. pct finns för bygger och ut. */
  function lage() {
    var p = S.pr, nu = Date.now();
    if (!pa || !p || !S.live) return null;
    var ut = { kod: p.kod, url: p.url };
    if (S.live >= p.kod) {
      if (sett !== p.kod || nu - S.klar > 2 * MIN) return null;
      return Object.assign(ut, { steg: 'klar', varde: '1.' + p.kod + ' klar', text: 'utlagd, enheterna kan hämta den' });
    }
    if (p.ute) {
      var k = S.kor && S.kor.t >= p.ute - MIN ? S.kor : null, lange = nu - p.ute;
      if (k && k.s === 'completed' && k.c !== 'success' && k.c !== 'cancelled') return Object.assign(ut, { steg: 'fel', varde: 'Lades inte ut', text: '1.' + p.kod + ' är byggd, men publiceringen på GitHub misslyckades', url: k.url });
      return Object.assign(ut, { steg: 'ut', pct: 75 + 24 * andel(lange, 3 * MIN), varde: 'Läggs ut 1.' + p.kod, text: (k && k.s === 'queued' ? 'byggd, i kö hos GitHub' : 'byggd, på väg ut') + ' · ' + langd(lange) });
    }
    var gatt = nu - p.start;
    if (!p.utkast) return Object.assign(ut, { steg: 'byggd', varde: '1.' + p.kod + ' byggd', text: 'väntar på att läggas ut' });
    return Object.assign(ut, { steg: 'bygger', pct: 75 * andel(gatt, 5 * MIN), varde: 'Bygger 1.' + p.kod, text: gatt < 60 * MIN ? langd(gatt) + ' gått' : 'påbörjat ' + new Date(p.start).toLocaleString('sv-SE').slice(0, 16) + ', inte klart än' });
  }
  function langd(ms) { var s = Math.max(0, Math.round(ms / 1000)); return s < 3600 ? Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2) : Math.floor(s / 3600) + ' tim ' + Math.floor(s % 3600 / 60) + ' min'; }
  function vila() {
    var l = lage(), nu = Date.now();
    return !l ? 3 * MIN : l.steg === 'bygger' && nu - S.pr.start < 20 * MIN || l.steg === 'klar' ? MIN : 2 * MIN;
  }
  function hamta(genast) {
    clearTimeout(timer); timer = null;
    if (!pa || igang) return Promise.resolve(true);
    if (document.hidden) return Promise.resolve(true);   // fortsätter när sidan syns igen
    if (!genast) {   // en annan flik kan ha frågat nyss
      try { var d = JSON.parse(localStorage.getItem(NYCKEL) || '{}'); if (d.t > S.t) S = Object.assign(S, d); } catch (e) { /* fråga själv */ }
      if (Date.now() - S.t < vila() - 5000) { klart(); return Promise.resolve(true); }
    }
    igang = true;
    return Promise.all([
      gh('/pulls?state=all&sort=updated&direction=desc&per_page=20').then(hitta),
      fetch('app/version.json', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('version.json ' + r.status); return r.json(); })
    ]).then(function (svar) {
      var forr = S.live;
      // Har mycket annat ändrats sedan dess ryms förslaget inte i listan. Det gäller ändå tills numret ligger ute.
      if (svar[0] || !S.pr || !S.pr.ute || S.pr.kod <= Number(svar[1].kod)) S.pr = svar[0];
      S.live = Number(svar[1].kod) || S.live;
      if (S.live !== forr) S.klar = Date.now();
      if (S.pr && S.pr.ute && S.live < S.pr.kod && Date.now() - S.korT > 5 * MIN - 5000) {
        S.korT = Date.now();
        return gh('/actions/workflows/pages.yml/runs?branch=main&per_page=1').then(function (d) {
          var r = (d.workflow_runs || [])[0];
          S.kor = r ? { s: r.status, c: r.conclusion, t: tid(r.created_at), url: r.html_url } : null;
        }).catch(function () { /* utan köläget */ });
      }
    }).then(function () { return true; }, function () { return false; }).then(function (ok) {
      igang = false;
      S.t = Date.now();   // även efter ett fel, så att frågorna inte kommer tätare när GitHub säger nej
      if (S.pr && S.live && S.live < S.pr.kod) sett = S.pr.kod;
      try { localStorage.setItem(NYCKEL, JSON.stringify(S)); } catch (e) { /* fullt */ }
      klart();
      return ok;
    });
  }
  function klart() {
    if (S.pr && S.live && S.live < S.pr.kod) sett = S.pr.kod;
    clearTimeout(timer); timer = setTimeout(hamta, Math.max(5000, vila() - (Date.now() - S.t)));
    if (vidByte) vidByte();
  }
  document.addEventListener('visibilitychange', function () { if (pa && !document.hidden) hamta(); });

  window.HubAppBygge = {
    lage: lage,
    hamta: hamta,
    /** Slås på när ägaren är inloggad. fn körs efter varje svar. */
    satt: function (agare, fn) {
      vidByte = fn;
      if (pa === !!agare) return;
      pa = !!agare;
      if (pa) hamta(); else { clearTimeout(timer); timer = null; fn(); }
    }
  };
})();
