# Launcher-feeden (`summary`) – kontrakt v1 (förslag)

Status: **överenskommet med API-tråden 2026-12-16** (felobjekt, hash-version, ingen synkron hämtning). Dagens `apiSummary_` (backend/Api.js) är en första version med platta fält.
Det här dokumentet är det gemensamma avtalet mellan **savidden-hub** (servern) och **gk-launcher** (klienten).
Ändringar i kontraktet görs här först, sedan i båda repona.

## Varför

GK Launcher hämtar i dag Tibber och Victron VRM direkt från telefonen med egna token
(`sync/Tibber.kt`, `sync/Vrm.kt`). En VRM-token med full behörighet kan i princip användas för att styra
växelriktaren, och token följer med i telefonens tema till admin-backend. Med hubben som enda källa:

- ligger Tibber- och VRM-token bara i hubbens Script Properties,
- telefonen har bara en **FEED_KEY** som enbart kan läsa aggregat,
- en stulen telefon eller läckt nyckel ger aldrig styrning, bara siffror (och nyckeln byts på ett ställe).

## Anrop

```
POST <hubbens Apps Script-URL>          (följ 302-redirect, Content-Type: text/plain)
{ "action": "summary", "feedKey": "<FEED_KEY>", "params": { "v": 1, "include": ["month","hours"], "since": "<version>" } }
```

- `params.v`: kontraktsversion klienten förstår. Saknas = dagens platta format (bakåtkompatibelt).
- `params.include`: valfria tunga block. Standard (utan include) = `now`, `price`, `today`, `yesterday`.
  - `"month"` lägger till `month` (dagar i innevarande månad).
  - `"hours"` lägger till `today.hours` (förbrukning per timme i dag).
  - `"cards"` lägger till `cards`: generiska kort som launchern ritar rakt av (se nedan).
  - `"vrm"`, `"tibber"`, `"history"`: detaljblock för GK Launchers befintliga widgets (se nedan).
- `params.since`: senaste `version` klienten har. Om inget ändrats svarar servern `{ "notModified": true, "version": … }`.
  `version` är en kort hash av svarets innehåll (inte en tidsstämpel), så den byts bara när siffrorna ändras.

Apps Script svarar alltid HTTP 200. Fel på toppnivå ligger i kroppen: `{ ok:false, status:401|403|429|500, error:"…" }`.
Fel hos Tibber eller VRM ger **aldrig** `ok:false`, bara `errors.tibber`/`errors.vrm` (se nedan) och `null` i de fält som saknas.
- 403 = feeden avstängd (FEED_KEY saknas). 401 = fel nyckel. 429 = för många anrop.

## Svar (`data`) för v=1

```jsonc
{
  "v": 1,
  "version": "a1b2c3d4e5f6",                // kort hash av innehållet
  "asOf": "2026-12-16T18:40:00.000Z",       // när nu-läget hämtades
  "stale": false,                           // true om nu-läget är äldre än 10 min (VRM nere)
  "now": {                                  // null om VRM inte svarar
    "soc": 87,            // batteri %
    "batteryW": -420,     // + laddar, − laddar ur
    "pvW": 2310,
    "loadW": 1450,
    "gridW": -440         // + köper, − säljer
  },
  "price": {
    "currency": "SEK", "unit": "kr/kWh", "stepMin": 15,
    "now":  { "t": "2026-12-16T19:30:00+01:00", "p": 1.234, "l": "EXPENSIVE" },
    "today":    [ { "t": "…", "p": 0.91, "l": "NORMAL" } ],
    "tomorrow": [ ],                        // tom före ca 13:00
    "cheapest": { "1h": { "start": "…", "avgPrice": 0.41 }, "3h": { "start": "…", "avgPrice": 0.48 } },
    "dayAvg": 0.97, "dayMin": 0.38, "dayMax": 2.10
  },
  "today": {             // kWh och kr, null där data saknas än. Energi räknas från VRM (nästan realtid),
                         // kostnaden från Tibber, som ofta kommer först nästa dag: costKr kan vara null under dagen.
    "solarKwh": 4.2, "usedKwh": 12.8, "gridKwh": 7.1, "soldKwh": 0.3,
    "usedSource": "tibber",  // "tibber" = husets mätare, "victron" = bara Victrons AC-last (tidig siffra innan Tibber rapporterat)
    "costKr": 9.85, "profitKr": 0.12,
    "selfPct": 45,       // (sol+batteri till huset) / (Tibbers köpta kWh + sol+batteri), null utan Tibber-data
    "hours": [ { "h": "00", "kwh": 0.6, "kr": 0.55 } ]   // bara med include "hours"
  },
  "yesterday": { "solarKwh": 6.0, "usedKwh": 14.1, "costKr": 12.4 },
  "month": {             // bara med include "month"
    "usedKwh": 310.2, "costKr": 285.5, "solarKwh": 72.0,
    "days": [ { "d": "2026-12-01", "solar": 3.1, "used": 15.0, "kr": 13.2 } ]
  },
  "errors": {            // null = OK. Annars { code, msg }, code: "auth" | "rate_limited" | "unavailable" | "no_data"
    "vrm": null,
    "tibber": { "code": "auth", "msg": "Tibber-token godtas inte" }
  }
}
```

`cheapest` räknar bara fönster som börjar nu eller senare (ett påbörjat kvarts- eller timpris räknas inte).

Avrundning: effekter heltal W, energi 0,1 kWh, pris 3 decimaler, kronor 2 decimaler.

## Generiska kort (`include: ["cards"]`)

Hubben bestämmer innehållet. Launchern visar varje kort i Mitt Flöde utan att känna till tjänsten,
så en ny tjänst i hubben syns i launchern utan ny launcher-version.

```jsonc
"cards": [ {
  "id": "hub.price",            // stabilt id, prefix = tjänst
  "title": "Elpris nu", "value": "84 öre/kWh", "sub": "Billigaste 3 h från 02:00",   // sub kan vara null
  "level": "good",              // good | info | warn | bad
  "icon": "bolt",               // samma ikonnamn som launcherns FeedCard (bolt, sun, battery, home, chart, clock …)
  "chart": [84, 80, 77],        // valfri minikurva
  "chartLabel": "Pris idag (öre/kWh)",
  "details": [["Snitt idag", "97 öre"]]   // valfria rader i det öppnade kortet
} ]
```

## Detaljblock för GK Launchers widgets

För att launcherns befintliga widgets (Sol, Elpris, Energi, Eltips, analyser) ska kunna byta källa utan att
skrivas om har blocken **samma form som Tibbers och VRM:s egna svar**:

- `vrm.diag`: `[{ "c": "bs", "r": 87.2, "f": "87.2 %" }]`, en allowlist av VRM-diagnostikkoder (bara mätvärden,
  inga id eller inställningar), sparad av nu-triggern. `vrm.diagAt` = när.
- `vrm.hours` / `vrm.days`: `{ "Pc": [[ms, kWh], …], "Pb", "Pg", "Gc", "Gb", "Bc", "Bg", "kwh" }` som VRM:s stats-records.
  `hours` = i dag per timme, `days` = från månadens början men minst 7 dagar bakåt.
- `tibber.quarter` (kvartspriser) och `tibber.home`: som Tibbers GraphQL-hem
  (`currentSubscription.priceInfo.{current,today,tomorrow}`, `hourly.nodes` sedan i går, `daily.nodes` denna månad).
- `history`: `[{ "total": 0.91, "startsAt": "…" }]`, timpriser 14 dygn bakåt. Tyngst, hämta högst en gång i timmen.

## Regler (gäller alla versioner)

1. **Bara läsning.** `summary` får aldrig ta emot något som styr en enhet. Inga nya fält i anropet utöver `v`, `include`, `since`.
2. **Bara aggregat.** Inga token, inget VRM site-id, inga adresser, inga namn, ingen historik äldre än innevarande månad
   (undantag: `yesterday`, som den 1:a ligger i förra månaden).
3. **Liten.** Standardsvaret ska hålla sig under ~10 kB (96+96 kvartspriser är den största delen).
4. **Hastighet.** Launchern frågar högst var 5:e minut i förgrunden och var 15:e i bakgrunden.
   Feeden läser bara det sparade nu-läget, som triggern håller högst cirka 5 min gammalt. Den hämtar aldrig från VRM eller Tibber i själva anropet.
   Servern begränsar till 60 anrop/timme per nyckel och svarar 429 över det.
5. **Nyckeln.** FEED_KEY är minst 32 slumpade tecken, sparas bara i telefonens lokala inställningar
   (inte i temat som synkas till admin-backend) och byts genom att ändra Script Property FEED_KEY.
6. **Framåtkompatibelt.** Klienten ignorerar okända fält. Servern tar aldrig bort eller byter typ på ett fält inom samma `v`.

## Framtid: surfplatte-launcher

Surfplattan bäddar in hubbens surfplatteläge (GitHub Pages) i en WebView. Google-inloggning fungerar inte i WebView,
så den loggar in med hubbens lösenord/enhetsnyckel. Lampstyrning blir en **separat** åtgärd med allowlist av lampor,
aldrig via `summary`, och det kommer aldrig att finnas någon åtgärd som styr växelriktaren.
