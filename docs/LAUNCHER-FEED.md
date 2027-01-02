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

Två skilda anläggningar som **aldrig blandas**:
- **Gården**: mäts av Tibber (`today`, `yesterday`, `month`, `price`).
- **Victron**: en liten fristående solcellsinstallation (`victron`). Den driver aldrig hela gården,
  så dess sol, batteri och last räknas aldrig in i gårdens förbrukning eller kostnad.

```jsonc
{
  "v": 1,
  "version": "a1b2c3d4e5f6",                // kort hash av innehållet
  "asOf": "2026-12-16T18:40:00.000Z",       // när Victrons nu-läge hämtades
  "stale": false,                           // true om nu-läget är äldre än 10 min (VRM nere)
  "price": {
    "currency": "SEK", "unit": "kr/kWh", "stepMin": 15,
    "now":  { "t": "2026-12-16T19:30:00+01:00", "p": 1.234, "l": "EXPENSIVE" },   // l: Tibbers nivå, men under 1 kr alltid CHEAP eller VERY_CHEAP
    "today":    [ { "t": "…", "p": 0.91, "l": "NORMAL" } ],
    "tomorrow": [ ],                        // tom före ca 13:00
    "cheapest": { "1h": { "start": "…", "avgPrice": 0.41 }, "3h": { "start": "…", "avgPrice": 0.48 } },
    "dayAvg": 0.97, "dayMin": 0.38, "dayMax": 2.10
  },
  "today": {             // gården, bara Tibber. Tibber rapporterar ofta först nästa dag: null under dagen är normalt.
    "usedKwh": 12.8, "costKr": 9.85, "soldKwh": 0.3, "profitKr": 0.12,
    "hours": [ { "h": "00", "kwh": 0.6, "kr": 0.55 } ]   // bara med include "hours"
  },
  "yesterday": { "usedKwh": 14.1, "costKr": 12.4 },
  "month": {             // gården, bara med include "month"
    "usedKwh": 310.2, "costKr": 285.5,
    "days": [ { "d": "2026-12-01", "used": 15.0, "kr": 13.2 } ]
  },
  "victron": {
    "name": "Solcellsinstallationen",
    "now": { "soc": 87, "batteryW": -420, "pvW": 230, "loadW": 150, "gridW": 0 },   // null om VRM inte svarar
    "today": {           // från VRM, uppdateras varje timme
      "solarKwh": 1.2, "loadKwh": 3.7,
      "fromSolarKwh": 0.9, "fromBatteryKwh": 2.1, "fromGridKwh": 0.7,
      "selfPct": 81      // (sol + batteri) / last för Victron-anläggningen
    },
    "yesterday": { … samma fält … },
    "month": { "solarKwh": 30.1, "loadKwh": 110.0, "days": [ { "d": "2026-12-01", "solar": 1.0, "load": 3.6 } ] }  // med include "month"
  },
  "alerts": [           // alltid med (litet). Tom lista = inga larm. Viktigast först.
    { "id": "victron.lowSoc", "level": "bad", "text": "Solcellsbatteriet är 14 % och laddar ur med 200 W", "since": "…" }
  ],                     // id: victron.lowSoc | victron.offline | ronny.rapport (fler kan komma), level: bad | warn | info
  "errors": {            // null = OK. Annars { code, msg }, code: "auth" | "rate_limited" | "unavailable" | "no_data"
    "vrm": null,
    "tibber": { "code": "auth", "msg": "Tibber-token godtas inte" }
  }
}
```

v1 reviderades 2026-12-16, innan någon klient använde den: `now` flyttades till `victron.now`, och sol och
självförsörjning flyttades från `today` till `victron.today`.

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
  inga id eller inställningar), sparad av nu-triggern. `vrm.diagAt` = när. `hubTemp` är temperaturen vid batteriet, från den enhet som skickar den (`vrmBatTemp_`).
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

### include "prognos" (2026-12-16)

Månadsprognos för gårdens el (bara Tibber, aldrig Victron). `null`-fält när data saknas.

```json
"prognos": {
  "manad": "2026-12", "dagar": 31, "dagarGatt": 16, "helaDagar": 15,
  "hittillsKr": 1850, "hittillsKwh": 1120,
  "prognosKr": 3900, "prognosKwh": 2350, "snittKrDag": 128.4,
  "dagKr": [120.5, 131.2],
  "ifjol": { "kr": 4200, "kwh": 2500, "hittillsKr": 2010, "hittillsKwh": 1200, "dagKr": [140.1] }
}
```

Prognosen = hela dagar hittills + snittet för de senaste (upp till 7) hela dagarna × återstående dagar. `ifjol` är samma månad året innan (från arkivet), `null` om färre än 20 dagar finns sparade. `hittillsKr` i `ifjol` räknas till och med samma datum, för en rättvis jämförelse.

`rakning` (2026-12-27, `backend/Elrakning.js`) är hela elräkningen: elen från Tibber plus elnätet. Skickas bara till enheter som får delen `ekonomi`, och inte alls med FEED_EKONOMI=0. `natKr` är `null` när ingen betald nätavgift finns i ekonomin, då är `kr` bara elen.

```json
"rakning": { "kr": 5000, "elKr": 3000, "natKr": 2000, "hittillsKr": 2500,
  "forra": { "manad": "2026-11", "kr": 5200, "betald": true },
  "ifjol": { "manad": "2025-12", "kr": 4800, "betald": true } }
```

`betald` = summan av de betalda räkningarna, annars räknad ur dagsdatan. `forra` och `ifjol` är `null` när underlag saknas.

## include "ronny" (2026-12-17)

Ronnys användning av plattan, ur fliken Analys i Ronnyhubs ark (bara läsning, Ronnyhub ändras aldrig). Cachas 5 min.

```json
"ronny": {
  "sek": 1820, "handelser": 34, "oppnat": 9, "senast": 1796731210323,
  "timmar": [0, 0, ..., 312],                // senaste 24 timmarna, äldst först, sekunder
  "saker": [{ "namn": "Meddelanden", "sek": 540, "ggr": 6, "mest": "" }],
  "reakt": [{ "t": 1796542387839, "text": "Tack till Jessi" }],
  "klar":  [{ "t": 1796542437879, "text": "Quiz: Resa" }],
  "vecka": [{ "d": "2026-12-11", "sek": 900 }]
}
```
`null` om arket inte hittas. `{ "tom": true }` om analysen är tom.

## Jobbposter: action `jobb` (2026-12-18)

Launcherns att göra-lista skickar sina **Jobb**-poster hit så att Bonway Fordonshantering kan göra felrapporter av dem.
Samma FEED_KEY och takt som `summary`. Hubben skriver bara i arket **"Att göra – jobb"** (id i Script Property `JOBB_ARK`).

```json
{ "action": "jobb", "feedKey": "…", "params": { "rader": [
  { "id": "1766066400000", "skapad": 1766066400000, "text": "Byt lampa", "regnr": "ABC123",
    "fel": "Belysning", "lampa": "H7", "odo": "123 456", "klar": 0, "borttagen": false } ] } }
```

Svar: `{ "ark": "<arkets id>", "antal": 1 }`. Högst 40 rader per anrop; samma id uppdaterar raden.
Kolumner: ID, SKAPAD (ÅÅÅÅ-MM-DD TT:MM), TEXT, REGNR, FEL, LAMPA, MÄTARSTÄLLNING, KLAR, STATUS (Öppen/Klar/Borttagen), ÄNDRAD.

## Egen övertid: action `overtid` (2026-12-23)

Övertidspass från launcherns att göra-lista (todo/Overtid.kt), som Bonway Fordonshantering läser. FEED_KEY, eget tak på 60 anrop
i timmen. Hubben skriver bara i fliken **"Övertid – jobb"** i arket "Att göra – jobb"; jobbposterna ligger kvar i första fliken.

```json
{ "action": "overtid", "feedKey": "…", "params": { "rader": [
  { "id": "1766500000000", "datum": "2026-12-23", "in": "16:00", "ut": "18:30", "lunch": "", "komp": "",
    "text": "Jour", "status": "Klar", "andrad": "2026-12-23 18:31" } ] } }
```

Svar: `{ "ark": "<arkets id>", "antal": 1 }`. Högst 40 rader per anrop; samma id uppdaterar raden.
Kolumner: ID, DATUM, IN, UT (TT:MM), LUNCH (tagna minuter, tomt = vanlig lunch, 0 = ingen), KOMP (uttagen komp TT:MM),
TEXT (högst 200 tecken), STATUS (Pågående/Klar/Borttagen), ÄNDRAD (telefonens tid ÅÅÅÅ-MM-DD TT:MM). Borttagna pass ligger kvar i fliken.
Bara KOMP, utan IN och UT = uttagen komp den dagen.
Pågående (2026-12-28) skickas vid instämplingen: IN, tom UT. Ändrad in-tid och utstämpling (UT, Klar) uppdaterar samma ID, ångrad
instämpling blir Borttagen. En rad som är Klar eller Borttagen blir aldrig Pågående igen. Ogiltiga datum eller tider ger 400 och inget i anropet skrivs.

## include "nedis" och action "styr" (2026-12-18)

`include: ["nedis"]` ger `nedis` (eller null om Smart Life inte är inloggat):
`{ enheter: [{ id, name, typ: lampa|uttag|kamera|brand|annat, rum, rumOrdning, online, styr, onKod, on, dim: {code,min,max,value}|null, w?, idagKwh?, manadKwh?, arKwh?, larm?, batt? }], total: { w, idagKwh, manadKwh, arKwh }, dagar: [{ d, kwh }], sedan, manad }`.
Brandvarnare har `typ: "brand"`, `larm` (true vid rök) och `batt` (procent, om enheten anger det). Bara läsning.
Bara läsning. `styr` är sant bara för enheter som ägaren kryssat i under Styrning i hubben.

`{ action: "styr", feedKey, params: { id, commands: [{ code, value }], confirm? } }` styr EN ikryssad enhet.
Bara `switch_led`, `switch`, `switch_1..4`, `bright_value`, `bright_value_v2`. En stickpropp stängs bara av med
`confirm: true`. Högst 60 kommandon per 10 min. Script Property `FEED_STYR=0` stänger av vägen helt.

`{ action: "kamera", feedKey, params: { id, type: "hls"|"rtsp" } }` ger `{ url, type, name }`, en tillfällig adress till
livebilden. Bara kameror som är ikryssade under Bild i hubben (`NEDIS_KAMEROR`, i feeden `typ: "kamera", bild: true`).
Högst 40 per 10 min. `FEED_KAMERA=0` stänger av.

## Recept: action `recept` (2026-12-18)

Launcherns receptwidget (surfplattan och telefonen). `{ action: "recept", feedKey, params: { op, ... } }`, Recept.js.
- `op: "lista"` → `{ recept: [{ id, namn, url, bild, minuter, portioner, ingredienser: [..], steg: [..], taggar, kalla, sparad, favorit }] }` (nyast först).
- `op: "sok", ingredienser: ["kyckling","ris"] | "kyckling, ris", kallor?: ["ica","arla","koket","s56kilo","tasteline","zeta"], lchf?: true` (2026-12-19, fler källor och LCHF 2026-12-20) söker på ICA, Arla, Köket, 56kilo, Tasteline och Zeta, läser högst 18 träffar (24 med `lchf`; då sorteras recept med pasta, ris, potatis, bröd, socker eller mjöl bort och svaret har `lchf: true`) och svarar `{ traffar: [{ namn, url, bild, minuter, portioner, ingredienser, steg, taggar, kalla, kategori, matchar: [..], antal, sparad }], ingredienser, fel: [..] }`, flest matchande ingredienser först. Sparar ingenting; Spara = `op: "spara", url`.
- `op: "kategori", id, kategori` sätter kategori (en av `kategorier` i listsvaret: Middag, Soppa, Sallad, Förrätt & smårätt, Frukost, Bakning, Efterrätt, Sås & tillbehör, Dryck, Övrigt). `lista` ger varje recept `kategori` (gissad från receptets recipeCategory om den inte är vald).
- `op: "spara", url` hämtar sidan (bara https, högst 3 MB) och läser schema.org Recipe (JSON-LD). Samma url igen = uppdateras. Eget recept: `namn, ingredienser, steg, minuter?, portioner?, taggar?`.
- `op: "favorit", id, on` och `op: "ta_bort", id`.
Skriver bara i arket "Recept" (Script Property RECEPT_ARK). Delar feedens takt. `FEED_RECEPT=0` stänger av.

## include "paket" och action "paket" (2026-12-20)

`include: ["paket"]` ger `paket: { lista: [...], fel }` (null om FEED_PAKET=0). Varje paket:
`id, nr, bolag, lank, handlare, namn, status (idag|hamta|pavag|info|levererad), datum, kod, rubrik, tid, kalla (mejl|manuell), manuell`.
Utplockat ur fraktbolagens aviseringsmejl (Gmail, bara läsning, cache 15 min). Mejltexten sparas aldrig.
Levererade visas i två dygn.

`action: "paket"` (FEED_KEY): `params.op` = `lagg` (`nr`, `namn`, `bolag`), `tabort` (`nr`), `dolj` (`id`) eller `fran` (`fran` = "idag" eller antal dagar; blocket svarar med `fran` = "t:<ms>" | "d:<n>"). Svarar med nya `paket`-blocket.
Kräver att ägaren godkänt Gmail-läsrätten: kör `paketGodkannGmail` i skripteditorn en gång efter uppdateringen.
## include "sol" (2026-12-20)

Plattans flik Sol, bara solcellsinstallationen (Victron), aldrig gårdens el.
`sol: { now: { pvW, batteryW, soc, loadW, dcW, dcTodayKwh, at }, days: [{ d, solar, load, own, grid, price, saved, dc, dcMaxW }] (60 dagar),
month: { solar, own, saved, dc }, year: { solar, own, saved, best: { d, solar } } }`.
`own` = last från sol + batteri, `saved` = own × timpriset lasten annars hade kostat (kr). Historiken cachas 10 min.

## include "luft" (2026-12-20)

Airthings-mätarna (Airthings.js, samma svar som webbens action "airthings", cache 5 min):
`luft: { konfigurerad, t, gammal?, fel?, enheter: [{ sn, namn, typ, v: { <sensorType>: { v, u } }, matt, batteri }] }`.
sensorType t.ex. radonShortTermAvg, temp, humidity, co2, voc, pressure, pm1, pm25.

`{ action: "luftHistorik", feedKey, params: { sn, period: dygn|vecka|manad|ar } }` ger
`{ sn, period, upplosning, t: [ms…], serier: { temp|radonShortTermAvg|humidity|co2: [tal|null…] }, units, hamtad }`.
Bara läsning, cachas 10 min–6 h per period, högst 120 anrop i timmen.

## action "pollen" (2026-12-27)

`{ action: "pollen", feedKey }` ger `{ t, station, text, slut, dagar: [{ d, pollen: [{ namn, niva, ord }] }] }` eller
`{ saknarPlats: true }`. Samma svar som webbens action (Pollen.js, cache 2 h). `slut` = säsongen är över. Källan ska visas,
och text och värden får inte ändras (CC BY-ND). Högst 120 anrop i timmen.

## include "nyheter" (2026-12-20)

Rubriker från SVT Nyheter (`svt`) och Norrtelje Tidning (`nt`) via deras RSS (backend/Nyheter.js, cache 15 min).
`nyheter: { t, kallor: [{ id, namn, antal, fel }], lista: [{ id, k, titel, text, lank, bild, t }] }`, nyast först,
högst 40. `bild` och `lank` är alltid https eller null. `FEED_NYHETER=0` ger `nyheter: null`.
Webben läser samma data med action `nyheter` (alla inloggade).

## include "matlista" (2026-12-25)

Ronnys lunch och middag, idag och sex dagar framåt (backend/Matlista.js, sparas i 3 h). Hämtas från samma
öppna menysida (menugo.se) som Ronnys hub använder; Ronnyhub läses aldrig.
`matlista: { dagar: [{ d: "2026-12-25", ratter: [{ mal: "Lunch"|"Middag"|"", namn }] }], fel }`, äldst dag först, dagar utan
meny utelämnas. `fel` är en text när menysidan inte svarar (då visas den sparade listan). `FEED_MATLISTA=0` ger `matlista: null`.

## include "kalender" (2026-12-25)

Händelser ur en Google-kalender som telefonen inte får via sin egen synk (backend/Kalender.js, cache 10 min). Läses från
kalenderns hemliga iCal-adress (`KALENDER_ICS`, Inställningar → Nycklar). Två dagar bakåt och 32 framåt, högst 300.
`kalender: { kalendrar: [{ namn, handelser: [{ b, e, h, titel, plats }] }], fel }`, eller null när ingen adress är satt.
`b`/`e` är ms sedan 1970. `h` = heldag, då är `b`/`e` midnatt i UTC som i Androids kalender. Launchern visar bara dessa när
telefonens egen kalender med samma namn saknar händelser, så inget visas dubbelt.

Kalendern kan också komma från en telefon som synkar den (2026-12-30): action `kalenderDela`, kräver `feedKey` med delen `kalender`.
`{ enhet, gor: "spara", namn, egenBujjo, handelser: [{ b, e, h, titel, plats }] }` ersätter det som delats förut, `{ enhet, gor: "bort" }` tar bort det.
Launchern skickar när något ändrats och minst var tolfte timme. Efter två dygns tystnad sätts `fel`. Finns samma namn i iCal gäller den.

Niklas egna kalendrar (2026-12-31) skickas med samma action: `{ enhet, gor: "egna", kalendrar: [{ namn, min, jessi, handelser }] }` ersätter det som
fanns, tom lista tar bort allt. Högst 500 händelser sammanlagt. `min` = visas i Niklas Bujjo, `jessi` = delad till Jessis. De ligger i en egen fil och
kommer aldrig med i `kalender` i flödet eller i kortet Dagen. Hubbens kort Din dag (åtgärden `dinDag`) läser dem med samma regler som Bujjo.

## Delade listor: action `delat` (2026-12-29)

Vägen för sådant som familjens launchers delar med varandra (Delat.js, launcherns sync/Delat.kt). Varje ämne har ett nummer som höjs vid
varje ändring, och enheten hämtar innehållet med ämnets egen action bara när numret är nytt.

`{action:"delat", feedKey, params:{enhet, amnen:["lappar"], f, k}}` ger `{v:{lappar:3}, push?}`. `enhet` = enhetens id (UUID), `f` =
adressen för push (får vara tom), `k` = vilka push-värden enheten redan har. Tom `amnen` avanmäler. `push` finns när
google-services.json i hubbens Inställningar har med `se.grutek.launcher`. Pushen är `{typ:"delat", amne, v}`, aldrig innehåll.
Högst 3000 anrop i timmen.

Nytt ämne: en rad i `DELAT_AMNEN_`, en egen action som ändrar med `delatAndra_(amne, enhet, fn, lugn)`, och ett `Delat.Amne` i launchern.

## Lappar till varandra: action `lappar` (2026-12-29)

`{action:"lappar", feedKey, params:{enhet, gor, ...}}`, delen `lappar`. `gor` = `las`, `skriv` (`id` 16 hexsiffror från enheten, `fran`
niklas|jessi, `text` högst 240 tecken, `farg` 0-7), `svara` (`id` lappen, `sid` svarets 16 hexsiffror, `fran`,
`text`), `last` (`ids`, `antal` svar man sett) eller `bort` (`id`). Svarar alltid med
`{v, lappar:[{id, fran, text, farg, t, last, svar:[{id, fran, text, t}]}]}`, senast skrivet först, tider i ms, `last` = null när den är oläst. Samma `id` igen ändrar inget,
så en lapp kan skickas om. `svar: 1` = enheten kan visa svar, annars kommer det senaste svaret som lappens text. Högst 40 olästa, och de 150 senast lästa sparas som arkiv. Högst 600 anrop i timmen.

Hubbens Översikt använder i stället `hubbLappar` med inloggningen. Ge aldrig en webbåtgärd samma namn som en feed-åtgärd: en äldre backend svarar
då 401 "Fel nyckel" och webben loggar ut.

## Temat följer kontot: action `tema` (2026-12-30)

`{action:"tema", feedKey, params:{enhet, vem, gor, tema, farger}}`, delen `lappar` (familjens egna enheter). `vem` = niklas|jessi, `gor` = `las` eller
`satt` (`tema` = grafit|skiffer|jessi|jessi2|dyn2, de som finns både i launchern och hubben). Svarar `{v, val:{vem, t, n, f}}`. `n` höjs bara när just den
personens tema byts, och är 0 med `t` = null innan någon valt. Samma tema igen ändrar inget. `farger` = fem "#RRGGBB" för Dynamisk 2.0+, `f` i svaret när de är ändrade. Högst 300 anrop i timmen.
Hubben använder `hubbTema` med inloggningen, och får valet i `tema` i svaren från `me` och `sync`.

## Gemensam inköpslista: action `inkop` (2026-12-29)

`{action:"inkop", feedKey, params:{enhet, v, andra:[{gor:"ny"|"klar"|"angra"|"bort", id, t}]}}` (Inkop.js, delen `inkop`). `v` = listan enheten
redan har, `andra` = enhetens ändringar i ordning, högst 100. `id` hittar enheten på (8–40 tecken, helst en UUID). Samma ändring får skickas igen.
Svar: `{notModified:true, v}` eller `{v, lista:[{id,t}], klara:[{id,t}], vanliga:[text]}`, där `klara` är avbockat senaste dygnet och `vanliga`
det som köps oftast. Högst 300 saker i listan. Ämnet `inkop` ingår i `delat`.
`lista` är sorterad i den valda butikens ordning och varje vara har `a`, avdelningens id (InkopOrdning.js, 2027-01-02). `avd: [{id, n}]` är avdelningarna i
samma ordning, till rubriker. `butiker: [{id, n, o}]` och `butik` (vald). Enheten ska alltså behålla ordningen som den kommer. `{gor:"valj", id}` byter butik och
`{gor:"avd", t, a}` flyttar en vara till en annan avdelning för gott.

## Enheternas status: action `enheter` (2026-12-27)

`{action:"enheter", feedKey, params:{}}`, bara läsning, för widgeten Enheter på telefonen. Kräver enhetens egen nyckel och att
delen `enheter` är ikryssad för den i Mobilkontroll. FEED_KEY och enheter som får "allt" får 403 (`MOBIL_VALJS_` i Mobil.js).
Svar: `{asOf, enheter:[{namn, modell, platta, egen, kanal, senast, uppeTill, batteri, laddar, bygge, vantar, senaste, ronnyhub,
hjalp, hjalpVantar, android, kopia, obs, ring, ringText}]}`. Tider i ms. `egen` = enheten som frågar, `uppeTill` = så länge den
räknas som uppkopplad, `ring` = `styrs`, `adb` eller saknas. Launcherns lista läses om högst var tionde minut (Enheter.js).
Högst 120 anrop i timmen per enhet.

## Koppla en ny telefon: action `parkoppla` (2026-12-25)

Utan nyckel, för en launcher som ännu inte är kopplad. `{action:"parkoppla", id, hemlig, modell, platta, bygge}` där
`hemlig` är 64 hextecken som telefonen slumpat. Svar: `{status:"vantar"|"nekad"}`, eller efter att ägaren godkänt raden i
Mobilkontroll `{status:"godkand", adminUrl, adminKey}`. Telefonen kvitterar med `{hemlig, klar:true}`, då glöms anmälan.
Koden som visas på båda ställena räknas fram ur hemlighetens SHA-256 (`parKod_`, `Parkoppling.kt`).

Ronnys platta skickar samma anmälan med `typ:"ronny"` och får bara en status tillbaka, aldrig några nycklar. `gammal` = godkändes för
mer än en timme sedan. Ronnys backend (Koppla.gs i Ronnyhub) skickar `{action:"ronnykoppling", hemlig}` och får `{godkand, modell}`.

### Egen nyckel och urval per enhet

En enhet som kopplats så har en egen `feedKey`. Den fungerar som FEED_KEY men bara för delarna ägaren valt (`FEED_DEL_` i
Feed.js, `MOBIL_DELAR_` i Mobil.js). I `summary` saknas bortvalda block helt, även ur `cards`, `alerts` och `errors`.
En ny del läggs även sist i `MOBIL_NYA_` (Mobil.js). Då slås den på av sig själv på ägarens enheter med eget urval nästa gång Mobilkontroll öppnas.
Övriga actions svarar 403 när delen inte är vald. `v: 1` krävs. En indragen nyckel ger 401.

## include "fodda" (2026-12-31)

Familjens födelsedagar ur kontona på Ronnys sida, till Din dag. Frågas bara från ägarens telefon.
`fodda: [{ namn, man, d, ar }]`, `ar` är null när året saknas eller inte kan stämma. Cache 6 h. Inga namn eller datum får stå i repot.

## Styra musiken på en annan enhet: action `musik` (2026-12-31)

`{action:"musik", feedKey, params:{enhet, gor, namn, adress, port, nyckel}}`, delen `lappar` (familjens egna enheter). `gor` = `las`, `satt`
(enheten går att styra på `adress`:`port` i hemmets nät, `nyckel` = 64 hexsiffror som enheten själv slumpat) eller `bort`. Svarar med
`{v, enheter:[{id, namn, adress, port, nyckel}]}`, utan den som frågar. Själva styrningen går direkt mellan enheterna över wifi, krypterad med nyckeln.
